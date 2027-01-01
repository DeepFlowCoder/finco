// Tests de la APP LOCAL, PR 2 (SPEC-app-local§1, §3, §5, §6, §7, §11): el portero, el contrato, la
// vista y el despacho de P1 (categorizar), sin abrir un puerto. Lo que sólo se mide en vivo —la
// cookie que viaja, el 403 por HTTP, el apagado— está en `ops-app.test.mjs` y en
// `tests/herramientas/falsar-app-local.sh`.
//
// LA PRUEBA QUE VALE es la de las acciones (PR 1), un paso más arriba: DOS GEMELOS sobre el MISMO
// ledger sintético, uno movido por la TERMINAL (el CLI alimentado por tubería, como lo contesta el
// capitán) y otro por la PANTALLA (los formularios que dibuja la app, enviados como los enviaría el
// navegador: los campos ocultos más el botón apretado). Los BYTES de lo que queda escrito tienen que
// ser los mismos. Además: simular no escribe, un token que no es el del plan se niega con 409, el
// robo pide el segundo «sí», la vista no juzga ni trae nada de afuera, y cada hueco se dibuja con
// glifo y palabra DENTRO de su bloque.
//
// Ledgers SINTÉTICOS de descarte (`tests/fixtures/categorizacion/ledgers-sinteticos.mjs`); ningún
// test lee `data/`.
//
// Correr: node --test scripts/lib/app-local.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

import { juzgar, leerCookies, cabeceraDeSesion, mismoAleatorio, MOTIVOS_DE_PORTERO, COOKIE } from "./app-local/portero.mjs";
import { validarEstado, CLASES_DE_HUECO, VERSION_APP, PAGINAS, RUTAS, RUTAS_RETIRADAS, glifoDeHueco } from "./app-local/contrato.mjs";
import { REFERENTE_DE_PORTERO } from "./pagina-local.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";
import { manejar, GLOSAS_DEL_DESPACHO, filaVista } from "./app-local/app.mjs";
import { paginaGrupos, menuPorTipo } from "./app-local/pantallas/grupos.mjs";
import { paginaCola } from "./app-local/pantallas/colas.mjs";
import { paginaVivienda } from "./app-local/pantallas/vivienda.mjs";
import { paginaPortada } from "./app-local/pantallas/portada.mjs";
import { paginaPropuestas } from "./app-local/pantallas/propuestas.mjs";
import { GLOSAS_DE_ACCION, armarInsumos, leerLedger } from "./acciones/comun.mjs";
import { grupos } from "./acciones/grupos.mjs";
import { propuestas } from "./acciones/propuestas.mjs";
import { COLAS } from "./acciones/reclasificar.mjs";
import { textoDeJson } from "./acciones/json-privado.mjs";
import { localVacio } from "./categorizacion-local.mjs";
import { menuDeCategorias, sesionVacia } from "./grupos-residuo.mjs";
import { openLedger } from "./ledger.mjs";
import { auditarImports } from "./onboarding-privacy.mjs";
import { sembrarLedger, lineaHashDe, CENTINELA, TAR, OTRA_TARJETA } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIB = join(ROOT, "scripts", "lib", "app-local");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
/** El menú como lo recibe la vista: cada categoría con su CLASE (necesidad de un gasto, o su tipo; recibo 0369). */
const conClase = (menu) => menu.map((m) => {
  const c = tax.categorias.find((x) => x.id === m.id);
  return { ...m, clase: c.tipo === "gasto" ? c.necesidad : c.tipo };
});
const HOY = "2026-10-06";
const N = (menu, id, lado = "cargo") => String(menu[lado].find((m) => m.id === id).n);
const CATS = [tax.sin_categoria, ...tax.categorias.map((c) => c.id)];
const P = 8096;
const HEX = (c) => c.repeat(64);

// ─────────────────────────────────────────────────────────────────────────────────────────
// Material: gemelos sobre el MISMO ledger sintético, y un navegador de mentira que envía los
// formularios que la página dibuja.
// ─────────────────────────────────────────────────────────────────────────────────────────

async function gemelos(tipo) {
  const dir = mkdtempSync(join(tmpdir(), "app-local-"));
  const semilla = join(dir, "semilla.sqlite");
  await sembrarLedger(tipo, semilla, { raiz: ROOT });
  const lado = (nombre) => {
    const d = join(dir, nombre);
    mkdirSync(d);
    copyFileSync(semilla, join(d, "l.sqlite"));
    return { dir: d, db: join(d, "l.sqlite"), local: join(d, "local.json"), store: join(d, "recl.json"), sesion: join(d, "ses.json") };
  };
  return { dir, cli: lado("cli"), app: lado("app") };
}

const ctxDe = (r) => ({
  rutas: { db: r.db, local: r.local, store: r.store, sesion: r.sesion, taxonomia: join(ROOT, "taxonomy.json") },
  hoy: HOY, apagar: () => {},
});
const pedir = (r, metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx: ctxDe(r) });

// Los insumos de un lado del gemelo (la composición de HOY, la MISMA que la terminal congela al
// empezar): para saber el NÚMERO de una categoría en el menú ordenado por uso de ESTE ledger.
function insumosDe(r) {
  const db = openLedger(r.db);
  try {
    return armarInsumos({ tax, local: localVacio(), store: null, sesion: sesionVacia(), ledger: leerLedger(db), rutas: {}, shas: {}, hoy: HOY });
  } finally { db.close(); }
}

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);

/** Los formularios POST de una página: acción, campos ocultos y botones (con su nombre y valor). */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action,
    dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
    botones: [...dentro.matchAll(/<button([^>]*)>/g)].map(([, attrs]) => ({
      name: attrs.match(/ name="([^"]+)"/)?.[1] ?? null,
      value: desescapar(attrs.match(/ value="([^"]*)"/)?.[1] ?? ""),
    })),
  }));
}

/** Envía un formulario como el navegador: sus ocultos, lo elegido y el botón apretado. */
function enviar(r, form, { boton = null, extra = {} } = {}) {
  const cuerpo = { ...form.ocultos, ...extra };
  if (boton?.name) cuerpo[boton.name] = boton.value;
  return pedir(r, "POST", form.action, { cuerpo });
}

const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));
const bytes = (ruta) => (existsSync(ruta) ? readFileSync(ruta, "utf8") : null);
const salida = (x) => `${x.stdout}${x.stderr}`;
const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });

function huellaDelArbol(dir) {
  const h = createHash("sha256");
  const recorrer = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, n.name);
      if (n.isDirectory()) recorrer(p);
      else { h.update(p); h.update(readFileSync(p)); }
    }
  };
  recorrer(dir);
  return h.digest("hex");
}

// Una línea por pregunta, como en una terminal: el modo REVISAR de `reclasificar` pregunta con
// `rl.question`, que pierde lo que llega antes de preguntar (defecto preexistente, recibo 0254).
function dialogo(args, lineas) {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, args, { cwd: ROOT });
    const pendientes = [...lineas];
    let out = "", err = "";
    hijo.stdout.on("data", (d) => {
      out += d;
      if (/: $/.test(out)) {
        if (pendientes.length) hijo.stdin.write(`${pendientes.shift()}\n`);
        else hijo.stdin.end();
      }
    });
    hijo.stderr.on("data", (d) => { err += d; });
    hijo.on("close", (status) => resolver({ status, stdout: out, stderr: err }));
  });
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// 1 · EL PORTERO (PURO): Host · Origin · la cookie sembrada por una entrada de un solo uso
// ─────────────────────────────────────────────────────────────────────────────────────────

const SESION = HEX("a");
const ENTRADA = { token: HEX("b"), vence: 2000 };
const local = (extra = {}) => ({ host: `127.0.0.1:${P}`, ...extra });
const estadoPuerta = (extra = {}) => ({ puerto: P, entrada: ENTRADA, sesiones: new Set([SESION]), ahora: 1000, ...extra });

test("§PORTERO-1 · sin cookie, 403 `sin-sesion` en TODA ruta: también la portada, el favicon y el botón de apagar", () => {
  for (const [metodo, ruta] of [["GET", "/"], ["GET", "/grupos"], ["GET", "/historial"], ["GET", "/favicon.ico"], ["POST", "/apagar"], ["POST", "/grupos/guardar"], ["GET", "/no-existe"]]) {
    assert.deepEqual(juzgar({ metodo, ruta, ...local() }, estadoPuerta()), { ok: false, codigo: 403, motivo: "sin-sesion" }, `${metodo} ${ruta}`);
  }
  // Una cookie que no es la de una sesión viva tampoco: ni otra, ni una con otra forma.
  for (const cookie of [`${COOKIE}=${HEX("c")}`, `${COOKIE}=hola`, `otra=${SESION}`, `${COOKIE}=`]) {
    assert.equal(juzgar({ metodo: "GET", ruta: "/", ...local({ cookie }) }, estadoPuerta()).motivo, "sin-sesion", cookie);
  }
});

test("§PORTERO-2 · con la cookie viva, despacha; con OTRAS cookies alrededor, también", () => {
  assert.deepEqual(juzgar({ metodo: "GET", ruta: "/", ...local({ cookie: `${COOKIE}=${SESION}` }) }, estadoPuerta()), { ok: true, accion: "despachar", sesion: SESION });
  assert.equal(juzgar({ metodo: "POST", ruta: "/grupos/guardar", ...local({ cookie: `x=1; ${COOKIE}=${SESION}; y=2` }) }, estadoPuerta()).accion, "despachar");
});

test("§PORTERO-3 · la ENTRADA vale UNA vez, dentro de su vigencia, sólo por GET y sólo la de esta corrida", () => {
  const entrar = (t, extra = {}, metodo = "GET") => juzgar({ metodo, ruta: RUTAS.entrar, consulta: { t }, ...local() }, estadoPuerta(extra));
  assert.deepEqual(entrar(ENTRADA.token), { ok: true, accion: "entrar" });
  assert.equal(entrar(HEX("c")).motivo, "entrada-invalida", "una entrada ajena");
  assert.equal(entrar(ENTRADA.token, { entrada: null }).motivo, "entrada-invalida", "ya consumida (el receptor la pone en null al usarla)");
  assert.equal(entrar(ENTRADA.token, { ahora: 2000 }).motivo, "entrada-invalida", "vencida");
  assert.equal(entrar("").motivo, "entrada-invalida");
  assert.equal(entrar(ENTRADA.token, {}, "POST").motivo, "metodo-no-admitido");
  // La entrada NO es una cookie: entrar no pide sesión, y una sesión no abre `/entrar` sin entrada.
  assert.equal(juzgar({ metodo: "GET", ruta: RUTAS.entrar, consulta: {}, ...local({ cookie: `${COOKIE}=${SESION}` }) }, estadoPuerta()).motivo, "entrada-invalida");
});

test("§PORTERO-4 · el Host ajeno y el Origin foráneo se niegan ANTES de mirar la cookie (con una cookie viva)", () => {
  const cookie = `${COOKIE}=${SESION}`;
  assert.equal(juzgar({ metodo: "GET", ruta: "/", host: `evil.example:${P}`, cookie }, estadoPuerta()).motivo, "host-no-local");
  assert.equal(juzgar({ metodo: "GET", ruta: "/", host: "127.0.0.1", cookie }, estadoPuerta()).motivo, "host-no-local", "sin puerto el navegador habló al 80");
  assert.equal(juzgar({ metodo: "GET", ruta: "/", cookie }, estadoPuerta()).motivo, "host-ausente");
  assert.equal(juzgar({ metodo: "POST", ruta: "/grupos/guardar", ...local({ origin: "https://evil.example", cookie }) }, estadoPuerta()).motivo, "origen-foraneo");
  // `null` es FORÁNEO a pleno (un iframe con sandbox, una página con `no-referrer`): por eso la app
  // usa `same-origin` (REFERENTE_DE_PORTERO), y el guard no se aflojó para acomodarla.
  assert.equal(juzgar({ metodo: "POST", ruta: "/grupos/guardar", ...local({ origin: "null", cookie }) }, estadoPuerta()).motivo, "origen-foraneo");
  assert.equal(juzgar({ metodo: "POST", ruta: "/grupos/guardar", ...local({ origin: `http://127.0.0.1:${P}`, cookie }) }, estadoPuerta()).ok, true);
  // También en la ENTRADA: un `/entrar` con Host ajeno no consume nada.
  assert.equal(juzgar({ metodo: "GET", ruta: RUTAS.entrar, consulta: { t: ENTRADA.token }, host: `evil.example:${P}` }, estadoPuerta()).motivo, "host-no-local");
});

test("§PORTERO-5 · la cookie: HttpOnly, SameSite=Strict, Path=/, sin vencimiento propio ni dominio", () => {
  const c = cabeceraDeSesion(SESION);
  assert.equal(c, `${COOKIE}=${SESION}; HttpOnly; SameSite=Strict; Path=/`);
  assert.doesNotMatch(c, /Max-Age|Expires|Domain/i, "muere con el navegador y no se ofrece a otro nombre");
  assert.equal(leerCookies(`a=1; ${COOKIE}=${SESION}; ${COOKIE}=${HEX("c")}`).get(COOKIE), SESION, "la primera gana, sin mezclar");
  assert.equal(mismoAleatorio(SESION, SESION), true);
  assert.equal(mismoAleatorio(SESION, HEX("c")), false);
  assert.equal(mismoAleatorio("abc", "abc"), false, "lo que no tiene forma de aleatorio nuestro ni se compara");
});

test("§PORTERO-6 · todo motivo que emite vive en su vocabulario CERRADO, con glosa", () => {
  const casos = [
    [{ metodo: "GET", ruta: "/", ...local() }, {}],
    [{ metodo: "GET", ruta: "/", host: `evil.example:${P}` }, {}],
    [{ metodo: "GET", ruta: "/" }, {}],
    [{ metodo: "POST", ruta: "/", ...local({ origin: "https://x.example" }) }, {}],
    [{ metodo: "GET", ruta: RUTAS.entrar, consulta: { t: "x" }, ...local() }, {}],
    [{ metodo: "POST", ruta: RUTAS.entrar, ...local() }, {}],
  ];
  for (const [p, e] of casos) {
    const v = juzgar(p, estadoPuerta(e));
    assert.equal(v.ok, false);
    assert.equal(v.codigo, 403);
    assert.ok(Object.hasOwn(MOTIVOS_DE_PORTERO, v.motivo) && MOTIVOS_DE_PORTERO[v.motivo].length > 10, v.motivo);
  }
});

test("§PORTERO-7 · el juez es PURO: sin red, sin reloj, sin azar, sin disco", () => {
  const fuente = readFileSync(join(LIB, "portero.mjs"), "utf8");
  assert.deepEqual(auditarImports(fuente).violaciones, []);
  assert.doesNotMatch(codigoDe(join(LIB, "portero.mjs")), /Date\.now|new Date\b|Math\.random|randomBytes|from "node:fs"|from "node:child_process"/);
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 2 · EL CONTRATO: fail-closed y con vocabulario cerrado
// ─────────────────────────────────────────────────────────────────────────────────────────

const FILA = Object.freeze({ linea_hash: HEX("d").slice(0, 16), fecha: "2026-03-10", hora: null, monto_centavos: -150000, descripcion: `PAGO SINTETICO ${CENTINELA}`, institucion: "_cuentas/banco-sintetico/cheques", categoria: "sin-categoria", origen: null });

test("§CONTRATO-1 · validarEstado es FAIL-CLOSED: página, versión, clase de hueco, glosa, fila y token", () => {
  assert.deepEqual(validarEstado({ version: VERSION_APP, pagina: "apagada", huecos: [] }), []);
  assert.ok(validarEstado(null).length);
  assert.ok(validarEstado({ version: 99, pagina: "apagada" }).includes("version-desconocida"));
  assert.ok(validarEstado({ version: VERSION_APP, pagina: "otra" })[0].startsWith("pagina-desconocida"));
  assert.ok(validarEstado({ version: VERSION_APP, pagina: "rechazo", huecos: [{ clase: "inventada", glosa: "una glosa larga" }] })[0].includes("clase-desconocida"));
  assert.ok(validarEstado({ version: VERSION_APP, pagina: "rechazo", huecos: [{ clase: "robo" }] })[0].includes("hueco-sin-glosa"));
  const { hora, ...sinHora } = FILA;
  void hora;
  const cola = (filas, simulacion = null) => ({ version: VERSION_APP, pagina: "cola", cola: "sueltas", filas, simulacion, huecos: [] });
  assert.deepEqual(validarEstado(cola([FILA])), []);
  assert.ok(validarEstado(cola([sinHora])).some((e) => e.includes("fila-sin-hora")), "una fila sin la clave `hora` no se dibuja: se dice «sin hora», no un blanco");
  assert.ok(validarEstado(cola([{ ...FILA, monto_centavos: "12.5" }])).some((e) => e.includes("monto-no-entero")));
  assert.ok(validarEstado(cola([FILA], { ok: true, token: "corto" })).some((e) => e.includes("sin-token")), "un formulario que escribe sin su token no existe");
  assert.ok(validarEstado({ version: VERSION_APP, pagina: "cola", cola: "otra", filas: [], huecos: [] }).some((e) => e.includes("cola-desconocida")));
});

test("§CONTRATO-2 · las clases de hueco son las negativas de las acciones + las del despacho + el robo: todas con glosa", () => {
  for (const k of Object.keys(GLOSAS_DE_ACCION)) assert.ok(CLASES_DE_HUECO.includes(k), `la acción niega con «${k}» y la pantalla no la sabría dibujar`);
  for (const k of Object.keys(GLOSAS_DEL_DESPACHO)) assert.ok(CLASES_DE_HUECO.includes(k), `el despacho niega con «${k}» y no está en el contrato`);
  assert.ok(CLASES_DE_HUECO.includes("robo"));
  for (const c of CLASES_DE_HUECO) {
    if (c === "robo") continue;
    assert.ok(GLOSAS_DE_ACCION[c] || GLOSAS_DEL_DESPACHO[c], `«${c}» no tiene glosa en ninguna tabla`);
  }
  assert.equal(glifoDeHueco("robo"), "⚠");
  assert.equal(glifoDeHueco("cualquier-otra"), "✗", "lo que no tiene glifo propio se dibuja como negativa");
});

test("§CONTRATO-3 · el contrato no importa nada, y las páginas que existen son las que el despacho dibuja", () => {
  const fuente = readFileSync(join(LIB, "contrato.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.deepEqual([...fuente.matchAll(/^import .*from "([^"]+)"/gm)].map((m) => m[1]), ["./contrato-cfo.mjs", "./contrato-puesta.mjs", "./contrato-limites.mjs", "./contrato-linea.mjs", "./contrato-aparatos.mjs", "./contrato-agentes.mjs", "./contrato-contador.mjs", "./contrato-tarjetas.mjs", "./contrato-comun.mjs", "./contrato-piezas.mjs", "./contrato-huecos.mjs", "./contrato-refinanciar.mjs", "./contrato-gasto.mjs", "./contrato-suscripciones.mjs", "./contrato-escenario.mjs", "./contrato-reglas.mjs", "./contrato-corregir.mjs", "./contrato-estados.mjs", "./contrato-presupuesto.mjs", "./contrato-salud.mjs"]);
  for (const parte of ["contrato-cfo.mjs", "contrato-puesta.mjs", "contrato-limites.mjs", "contrato-linea.mjs", "contrato-aparatos.mjs", "contrato-agentes.mjs", "contrato-contador.mjs", "contrato-tarjetas.mjs"]) assert.doesNotMatch(readFileSync(join(LIB, parte), "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""), /\bimport\b/, parte);
  // The parts split off later share their common pieces through `contrato-comun.mjs`, which takes the gap classes of aparatos and agentes.
  for (const [parte, de] of [["contrato-comun.mjs", ["./contrato-aparatos.mjs", "./contrato-agentes.mjs"]], ...["contrato-piezas.mjs", "contrato-huecos.mjs", "contrato-refinanciar.mjs", "contrato-gasto.mjs", "contrato-suscripciones.mjs", "contrato-escenario.mjs", "contrato-reglas.mjs", "contrato-corregir.mjs", "contrato-estados.mjs", "contrato-presupuesto.mjs", "contrato-salud.mjs"].map((p) => [p, ["./contrato-comun.mjs"]])]) assert.deepEqual([...readFileSync(join(LIB, parte), "utf8").matchAll(/^import[\s\S]*?from "([^"]+)";/gm)].map((m) => m[1]), de, parte);
  assert.deepEqual([...PAGINAS].sort(), ["actividad", "anotar", "apagada", "aparatos", "aplicar", "asesor-propuestas", "baja", "buscar", "cfo", "cola", "confirmar", "contador", "corregir", "datos", "escenario", "estados", "etiquetas", "ficha", "gasto", "grupos", "historial", "hogares", "huecos", "ingreso", "libro", "novedades", "ordenarCompras", "pagos", "portada", "presupuesto", "propuestas", "rechazo", "refinanciar", "registro", "reglas", "saldoHoy", "semana", "suscripciones", "tablero", "tarjetas", "vivienda"]);
  // La política del referente ya no vive en el contrato: es UNA para las tres superficies con portero.
  assert.equal(REFERENTE_DE_PORTERO, "same-origin");
});

test("§CONTRATO-PRESUPUESTO · «Tu presupuesto» exige su forma: montos enteros o null, motivos glosados, dirección cerrada", () => {
  const P = (extra = {}) => ({
    version: VERSION_APP, pagina: "presupuesto", acuse: null, huecos: [],
    glosas: {
      "gasto-no-medido": "glosa larga de prueba del motivo",
      "sin-nivel": "glosa larga de prueba del motivo",
      "sin-raiz": "glosa larga de prueba del motivo",
      "ingreso-incompleto": "glosa larga de prueba del motivo",
    },
    presupuesto: {
      nivel: { nombre: "moderado", pct: 75, fuente: "por-defecto" },
      tope: { ok: true, centavos: 1000, motivo: null },
      diario: { minimo: 10, maximo: 20, tope_quincena: 500 },
      a_deuda: { ok: true, centavos: 500, libre_en: "2027-01", motivo: null },
      capacidad: { ok: false, motivo: "gasto-no-medido" },
      por_categoria: { ok: false, motivo: "sin-nivel" },
      cobertura: { pct: null, hasta: null, motivo: "sin-raiz" },
      apartados_centavos: null,
    },
    ...extra,
  });
  assert.deepEqual(validarEstado(P()), []);
  // Un monto roto (flotante) se niega, aunque el bloque diga ok.
  const roto = P().presupuesto;
  assert.ok(validarEstado(P({ presupuesto: { ...roto, tope: { ok: true, centavos: 1.5, motivo: null } } })).some((e) => e.includes("tope:centavos")));
  // Un motivo sin su glosa se niega: la vista no inventa la explicación.
  assert.ok(validarEstado(P({ presupuesto: { ...roto, capacidad: { ok: false, motivo: "motivo-sin-glosa-asi" } } })).some((e) => e.includes("motivo-sin-glosa")));
  // La dirección de una categoría es vocabulario cerrado.
  const pc = {
    ok: true,
    comparado: { mes: "2026-11", tipo: "en-curso", n_filas: 3, provisional: false, a_medio_ingerir: false },
    libres: [{ categoria: "gasto.compras", cubeta: "discrecional", gastado_centavos: 1, referencia_centavos: 2, direccion: "arriba" }],
    sin_categoria: { categoria: "sin-categoria", cubeta: "sin-categoria", gastado_centavos: 0, referencia_centavos: 0, direccion: "dentro", proporcion: { mes: 1, ventana: 2, difieren: false } },
    no_recorta: [],
  };
  assert.ok(validarEstado(P({ presupuesto: { ...roto, por_categoria: pc } })).some((e) => e.includes("direccion:arriba")));
});

test("§CONTRATO-SUG · la sugerencia de la tarjeta se valida FAIL-CLOSED: su categoría TIENE que estar en el menú", () => {
  const conSug = { ...ROBO(), tarjeta: { ...ROBO().tarjeta, sugerencia: { categoria: "gasto.compras", similitud: 1, vecinos: 2, delCapitan: 1 } } };
  assert.deepEqual(validarEstado(conSug), []);
  // Una categoría que no está en el menú (una de abono en un menú de cargo) se rechaza.
  const fuera = { ...conSug, tarjeta: { ...conSug.tarjeta, sugerencia: { ...conSug.tarjeta.sugerencia, categoria: "ingreso.nomina" } } };
  assert.ok(validarEstado(fuera).some((e) => e.includes("sugerencia-fuera-del-menu")));
  // Sin la evidencia (similitud/conteos), también se rechaza.
  const incompleta = { ...conSug, tarjeta: { ...conSug.tarjeta, sugerencia: { categoria: "gasto.compras" } } };
  assert.ok(validarEstado(incompleta).some((e) => e.includes("sugerencia-sin-similitud")));
  // El motivo de la abstención, si viene, es texto.
  const motivoMalo = { ...ROBO(), tarjeta: { ...ROBO().tarjeta, sugerenciaMotivo: 7 } };
  assert.ok(validarEstado(motivoMalo).some((e) => e.includes("sugerencia-motivo-no-texto")));
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 3 · LA VISTA NO JUZGA, NO TRAE NADA DE AFUERA Y DIBUJA POR CELDA
// ─────────────────────────────────────────────────────────────────────────────────────────

const MODULOS = [
  "contrato.mjs", "contrato-cfo.mjs", "contrato-puesta.mjs", "contrato-limites.mjs", "contrato-linea.mjs", "contrato-aparatos.mjs", "contrato-agentes.mjs", "contrato-contador.mjs", "pantallas/ingreso.mjs", "portero.mjs", "insumos.mjs", "app.mjs",
  "contrato-comun.mjs", "contrato-piezas.mjs", "contrato-huecos.mjs", "contrato-refinanciar.mjs", "contrato-gasto.mjs", "contrato-suscripciones.mjs", "contrato-escenario.mjs", "contrato-reglas.mjs", "contrato-corregir.mjs", "contrato-estados.mjs", "contrato-presupuesto.mjs", "contrato-salud.mjs",
  // «¿Quién eres?» en la Mac (recibo 0396): el juez PURO y su pantalla.
  "quien-mac.mjs", "pantallas/quien.mjs",
  // D-GASTO 2026-11-11: el JS ACOTADO de «Tu gasto», exportado como TEXTO (la única excepción de D6).
  "gasto-cliente.mjs",
  "pantallas/marco.mjs", "pantallas/portada.mjs", "pantallas/grupos.mjs", "pantallas/colas.mjs", "pantallas/propuestas.mjs", "pantallas/propuestas-asesor.mjs",
  "pantallas/vivienda.mjs", "pantallas/reglas.mjs", "pantallas/aplicar.mjs", "pantallas/corregir.mjs", "pantallas/bandeja.mjs", "pantallas/estados.mjs",
  "pantallas/tablero.mjs", "pantallas/montos-ocultos.mjs", "montos-ocultos.mjs",
  "pantallas/pagos.mjs",
  "pantallas/registro.mjs", "pantallas/ficha.mjs", "pantallas/baja.mjs", "pantallas/refinanciar.mjs", "pantallas/contador.mjs", "pantallas/salidas.mjs", "salidas-de-la-mac.mjs",
  "pantallas/huecos.mjs",
  "pantallas/escenario.mjs",
  "pantallas/gasto.mjs", "pantallas/suscripciones.mjs", "pantallas/presupuesto.mjs", "pantallas/semana.mjs", "pantallas/cfo.mjs", "pantallas/cfo-words.mjs", "pantallas/cfo-telefono.mjs", "pantallas/cfo-mark.mjs", "pantallas/actividad.mjs",
  "pantallas/saldo-hoy.mjs", "pantallas/anotar.mjs", "pantallas/confirmar.mjs", "pantallas/buscar.mjs",
  "pantallas/etiquetas.mjs",
  "pantallas/salud-bloques.mjs",
  "pantallas/historial.mjs",
  "pantallas/hogares-mac.mjs", "pantallas/novedades.mjs", "pantallas/aparatos.mjs", "pantallas/agentes.mjs", "pantallas/por-decidir.mjs", "pantallas/inicio.mjs", "por-decidir.mjs", "contrato-tarjetas.mjs", "hogar-de-tarjetas.mjs", "ratos-libres.mjs", "preparados.mjs", "tarjetas.mjs", "pantallas/tarjetas.mjs", "mensaje.mjs", "tarjetas-cliente.mjs", "pdf-recibido.mjs", "puente-tarjetas.mjs", "libro-linea.mjs", "libro-tarjetas.mjs", "pantallas/libro.mjs",
  ...readdirSync(join(LIB, "rutas")).filter((f) => f.endsWith(".mjs")).map((f) => `rutas/${f}`), // el despacho, partido por pantalla
];
// EL CÓDIGO SIN LA PROSA: las cabeceras NOMBRAN lo prohibido para explicar por qué no está (el
// tropiezo de `includes("node:http")` en `huecos-app.test.mjs`). Se juzga lo que corre.
const codigoDe = (ruta) => readFileSync(ruta, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
const importsDe = (rel) => [...readFileSync(join(LIB, rel), "utf8").matchAll(/^import[\s\S]*?from "([^"]+)";/gm)].map((m) => m[1]);

test("§VISTA-1 · ningún módulo de la app toca la red: el socket sigue siendo del receptor exento", () => {
  for (const rel of MODULOS) assert.deepEqual(auditarImports(readFileSync(join(LIB, rel), "utf8")).violaciones, [], rel);
  // Y el árbol de `app-local/` no tiene módulos que esta lista no conozca (uno nuevo entra acá o no entra).
  const enDisco = [...readdirSync(LIB).filter((f) => f.endsWith(".mjs")), ...readdirSync(join(LIB, "pantallas")).map((f) => `pantallas/${f}`), ...readdirSync(join(LIB, "rutas")).map((f) => `rutas/${f}`)];
  assert.deepEqual(enDisco.sort(), [...MODULOS].sort());
});

test("§VISTA-3 · el despacho y sus rutas no definen jueces: deciden por las acciones y no abren el ledger por su cuenta", () => {
  for (const rel of ["app.mjs", ...readdirSync(join(LIB, "rutas")).map((f) => `rutas/${f}`)]) {
    // Un módulo de rutas/ vive un nivel más abajo: `../X` es app-local, `../../X` es lib/ y `./X` es su hermano.
    const aLaRaizDeApp = (de) => (rel.startsWith("rutas/") ? (de.startsWith("./") ? `./rutas/${de.slice(2)}` : de.startsWith("../../") ? de.slice(3) : de.startsWith("../") ? `./${de.slice(3)}` : de) : de);
    for (const de of importsDe(rel)) {
      assert.ok(/^\.\/(contrato|contrato-linea|insumos|gasto-cliente|por-decidir|hogar-de-tarjetas|ratos-libres|preparados|tarjetas|mensaje|tarjetas-cliente|pdf-recibido|puente-tarjetas|libro-tarjetas|libro-linea|montos-ocultos|salidas-de-la-mac|quien-mac|pantallas\/[a-z-]+|rutas\/[a-z-]+)\.mjs$|^node:url$|^\.\.\/acciones\/[a-z-]+\.mjs$|^\.\.\/vivienda-mensual\.mjs$|^\.\.\/tablero-hogar-pantalla\.mjs$|^\.\.\/(pagina-local|fecha-local|fecha-palabras|nombres-del-hogar|pagos-palabras|etiquetas|escritura-real|paso-confirmar|identidad-entidad|identidad-instalable|instalaciones-hogar|hogares-mac|hogar-nuevo|libro-juez|agentes-glosas|agentes-texto)\.mjs$/.test(aLaRaizDeApp(de)), `${rel} importa ${de}`);
    }
    assert.doesNotMatch(codigoDe(join(LIB, rel)), /DatabaseSync|openLedger|writeFileSync|escribirJsonPrivado|reglaCasa|validarOverride|efectoDeRegla|categorizarLedger/, `${rel}: el despacho no escribe ni juzga: llama a \`aplicar\``);
  }
  // Y nada de la app imprime: la terminal la escribe el receptor (método · ruta · código).
  for (const rel of MODULOS) assert.doesNotMatch(readFileSync(join(LIB, rel), "utf8"), /console\./, rel);
  // La app no abre `DatabaseSync` en ningún módulo (SPEC-privacy-finanzas§4).
  for (const rel of MODULOS) assert.doesNotMatch(readFileSync(join(LIB, rel), "utf8"), /new DatabaseSync\(/, rel);
});

const ROBO = (huecos = [{ clase: "robo", glosa: GLOSAS_DE_ACCION["falta-segundo-si"] }]) => ({
  version: VERSION_APP, pagina: "grupos", huecos: [], acuse: null, todos: false,
  cobertura: { cargos: 50, abonos: null }, pendientes: 3, saltados: 1, sueltas: 2,
  colas: [{ nombre: "sueltas", n: 2 }, { nombre: "boda", n: 0 }], vivienda: { declarada: false, ambiguos: null },
  tarjeta: {
    grupo: { id: "t|cargo|zorvex", via: "cabeza", lado: "cargo", clave: "zorvex", importe_centavos: null, institucion: null, filas: 2, meses: 1,
      instituciones: ["banco-sintetico/tarjeta"], peso_centavos: 41000, partible: true, pct_de_lo_que_falta: 40, pts_del_lado: 12.5, indice: 1 },
    ejemplos: [FILA, { ...FILA, hora: "10:11:12", linea_hash: HEX("e").slice(0, 16) }],
    mas: 0,
    propuesta: { texto: "zorvex", lado: "cargo", carpetas: 1, con_importe: false },
    motivo_sin_regla: null, glosa_sin_regla: GLOSAS_DE_ACCION["sin-regla"],
    vista: { capturadas: 3, delGrupo: 2, deOtrosGrupos: 0, roba: [{ categoria: "gasto.compras", n: 1 }], fueraDelTexto: 0, otros: [], robo: [{ ...FILA, categoria: "gasto.compras", origen: "local", regla: "local:2" }] },
    menu: conClase(menuDeCategorias(tax, "cargo")),
    saltar: { token: HEX("1") }, partir: { token: HEX("2") },
    simulacion: { ok: true, categoria: "gasto.salud", numero: 3, token: HEX("3"),
      efecto: { ganadas: 2, perdidas: 0, robadas: [{ categoria: "gasto.compras", n: 1 }], cargos: { antes: 50, despues: 60 }, abonos: { antes: null, despues: null } },
      huecos },
  },
});

test("§VISTA-4 · SIN NADA DE AFUERA y sin JavaScript: ninguna página trae script, link, src=, url( ni ://", () => {
  const paginas = [
    paginaGrupos(ROBO()),
    paginaCola({ version: VERSION_APP, pagina: "cola", cola: "sueltas", modo: "revisar", destino: null, objetivo: "sin-categoria", total: 1, filtros: {}, cats: CATS, filas: [FILA], simulacion: null, huecos: [] }),
    paginaCola({ version: VERSION_APP, pagina: "cola", cola: "boda", modo: "marcar", destino: "gasto.boda", objetivo: "sin-categoria", total: 1, filtros: { desde: "2026-01", texto: "acotar" }, cats: [], filas: [FILA], simulacion: null, huecos: [] }),
    paginaVivienda({ version: VERSION_APP, pagina: "vivienda", mes: "2026-02", candidatas: [FILA], simulacion: { ok: true, token: HEX("4"), linea_hash: FILA.linea_hash, linea: "2026-02 resuelto" }, huecos: [] }),
    paginaPortada({ version: VERSION_APP, pagina: "portada", huecos: [], grupos: { pendientes: 1, saltados: 0, sueltas: 0 }, colas: [{ nombre: "sueltas", n: 1 }], vivienda: { declarada: false, ambiguos: null }, reglas: 0 }),
  ];
  for (const html of paginas) {
    assert.ok(html.includes(ETIQUETAS_DE_APP), "la identidad de app va en la cabeza"); for (const prohibido of [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i]) assert.doesNotMatch(html.replace(ETIQUETAS_DE_APP, ""), prohibido);
    assert.match(html, /<meta name="referrer" content="same-origin">/, "la política del referente de la app es la suya");
  }
});

test("§VISTA-5 · POR CELDA: el robo se dibuja con glifo y PALABRA dentro de SU bloque, con la glosa", () => {
  const html = paginaGrupos(ROBO());
  const bloque = html.match(/<div class="marca-hueco" data-hueco="robo">[\s\S]*?<\/div>/);
  assert.ok(bloque, "el robo no tiene su bloque");
  assert.match(bloque[0], /⚠ Falta tu sí/, "glifo y palabra, juntos y dentro del bloque");
  assert.ok(bloque[0].includes("segundo «sí»"), "la glosa de la acción, no una redactada acá");
  // La fila que se llevaría, con su PROCEDENCIA (categoría de hoy · origen) dicha para personas; los
  // ids internos quedan en `title=` (recibo 0306).
  assert.ok(html.includes('<span title="gasto.compras">Compras</span> <span class="origen" title="local:2">tu regla #2</span>'), "procedencia con nombre y regla");
});

test("§VISTA-6 · una fila sin hora dice «sin hora» en SU celda, jamás un blanco; un origen nulo dice «sin regla»", () => {
  const html = paginaGrupos(ROBO());
  // Las filas de grupos son LISTA (recibo 0307): la celda de la hora es su `<span class="m-hora">`.
  const celdas = [...html.matchAll(/<span class="m-hora">((?:<span class="sin">sin hora<\/span>)|[^<]*)<\/span>/g)].map((m) => m[1]);
  assert.ok(celdas.length >= 2, "las filas de ejemplo dibujan su hora");
  assert.ok(celdas.includes('<span class="sin">sin hora</span>'), "la fila sin hora quedó en blanco");
  assert.ok(celdas.includes("10:11:12"));
  assert.ok(celdas.every((c) => c.trim() !== ""), "ninguna celda de hora en blanco");
  assert.ok(html.includes('<span title="sin-categoria">Sin categoría</span> <span class="origen">sin regla</span>'), "un origen nulo se dice «sin regla»");
});

test("§VISTA-7 · el sistema no sugiere: las categorías son botones sin preselección, y un select arranca en «sin cambio»", () => {
  const html = paginaGrupos({ ...ROBO(), tarjeta: { ...ROBO().tarjeta, simulacion: null } });
  const menu = formDe(html, RUTAS.gruposSimular);
  assert.ok(menu, "el menú de categorías");
  // El menú es el de la acción, AGRUPADO POR TIPO (recibo 0369): las mismas categorías, ninguna de
  // más ni de menos, y dentro de cada tipo en el orden del menú (su número crece).
  const delMenu = conClase(menuDeCategorias(tax, "cargo"));
  assert.deepEqual(menu.botones.map((b) => b.value), menuPorTipo(delMenu).flatMap((g) => g.opciones.map((m) => m.id)), "el menú se dibuja por tipo");
  assert.deepEqual(menu.botones.map((b) => b.value).sort(), delMenu.map((m) => m.id).sort(), "las mismas categorías que la acción");
  for (const g of menuPorTipo(delMenu)) assert.deepEqual(g.opciones.map((m) => m.n), [...g.opciones.map((m) => m.n)].sort((a, b) => a - b), `${g.nombre}: en el orden del menú`);
  assert.deepEqual(menuPorTipo(delMenu).map((g) => g.nombre), ["Necesario", "Recortable", "Mixto", "Movimientos de dinero"], "los tipos del mockup, en su orden");
  assert.ok(menuPorTipo(delMenu).find((g) => g.id === "dinero").opciones.some((m) => m.id === "mecanica.traspaso-propio"), "una mecánica es movimiento de dinero");
  assert.doesNotMatch(menu.dentro, /checked|selected|autofocus/);
  const cola = paginaCola({ version: VERSION_APP, pagina: "cola", cola: "sueltas", modo: "revisar", destino: null, objetivo: "sin-categoria", total: 1, filtros: {}, cats: CATS, filas: [{ ...FILA, respuesta: null }], simulacion: null, huecos: [] });
  assert.doesNotMatch(cola, / selected/, "sin respuesta del capitán, ninguna opción viene elegida");
  assert.match(cola, /<option value="">— sin cambio —<\/option>/);
});

test("§VISTA-SUG · la sugerida VA PRIMERO y MARCADA con su evidencia; sin sugerencia se dice POR QUÉ no", () => {
  const conSug = { ...ROBO(), tarjeta: { ...ROBO().tarjeta, simulacion: null, sugerencia: { categoria: "gasto.compras", similitud: 1, vecinos: 2, delCapitan: 1 }, sugerenciaMotivo: null } };
  const html = paginaGrupos(conSug);
  const menu = formDe(html, RUTAS.gruposSimular);
  const botones = [...menu.dentro.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.match(botones[0][0], /class="[^"]*\bsugerida\b/, "la sugerida no está marcada");
  assert.match(botones[0][2], /✓/, "la sugerida no lleva su ✓");
  assert.match(botones[0][2], /gasto\.compras/);
  // El PRIMER botón es el sugerido; el resto sigue en el orden del menú.
  assert.equal([...menu.dentro.matchAll(/<button[^>]*value="([^"]+)"/g)][0][1], "gasto.compras");
  assert.ok(menu.dentro.includes('≈ 2 movimientos que ya confirmaste como <span title="gasto.compras">Compras</span> (1 tuyo) · similitud 1'), "la evidencia nombra la categoría para personas");
  // Sin sugerencia, se dice por qué no (el motivo del modelo, no un literal genérico).
  const sinSug = paginaGrupos({ ...ROBO(), tarjeta: { ...ROBO().tarjeta, simulacion: null, sugerencia: null, sugerenciaMotivo: "nuevo" } });
  assert.match(sinSug, /El sistema no sugiere ninguna: nadie lo confirmó antes/);
});

test("§VISTA-8 · NINGÚN BOTÓN DE GUARDAR SIN SIMULACIÓN: todo formulario que escribe lleva su token; con robo, el único es el del segundo «sí»", () => {
  const sinSim = paginaGrupos({ ...ROBO(), tarjeta: { ...ROBO().tarjeta, simulacion: null } });
  const guardar = formularios(sinSim).filter((f) => f.action === RUTAS.gruposGuardar);
  assert.deepEqual(guardar.map((f) => f.ocultos.accion).sort(), ["partir", "saltar"], "sin simulación sólo existen saltar y partir (planes simulados al dibujar)");
  for (const f of guardar) assert.match(f.ocultos.token, /^[0-9a-f]{64}$/);
  const conRobo = paginaGrupos(ROBO());
  const regla = formDe(conRobo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria");
  assert.equal(regla.ocultos.token, HEX("3"));
  assert.deepEqual(regla.botones, [{ name: "segundo_si", value: "1" }], "con robo no hay un «guardar» a secas");
  const sinRobo = paginaGrupos(ROBO([]));
  assert.deepEqual(formDe(sinRobo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria").botones, [{ name: null, value: "" }]);
});

test("§VISTA-MESA · «La mesa» (recibo 0307): la cifra contesta «¿qué pasa si guardo?», la elegida se marca sin preseleccionar y el pie pliega la sesión", () => {
  const sinSim = paginaGrupos({ ...ROBO(), tarjeta: { ...ROBO().tarjeta, simulacion: null } });
  const conRobo = paginaGrupos(ROBO());
  // (a) la cifra grande: sin simulación, la cobertura de HOY; con ella, antes → después y el segmento nuevo.
  assert.match(sinSim, /<span class="cat-cifra">50\.0%<\/span>/);
  assert.match(conRobo, /<span class="cat-cifra">50\.0% <span class="flecha">→<\/span> <span class="despues">60\.0%<\/span><\/span>/);
  assert.match(conRobo, /<i style="width:50\.0%"><\/i><i class="delta" style="width:10\.0%"><\/i>/, "el segmento nuevo mide lo que se gana");
  // (b) ninguna preselección: sin simular, nadie marcado; simulada, la elegida se marca con una CLASE, jamás con checked.
  assert.doesNotMatch(formDe(sinSim, RUTAS.gruposSimular).dentro, /elegida|checked|selected|autofocus/);
  const menu = formDe(conRobo, RUTAS.gruposSimular);
  assert.deepEqual([...menu.dentro.matchAll(/<button[^>]*class="elegida"[^>]*value="([^"]+)"|<button[^>]*value="([^"]+)"[^>]*class="elegida"/g)].map((m) => m[1] ?? m[2]), ["gasto.salud"]);
  assert.doesNotMatch(conRobo, /checked|selected|autofocus/);
  // (c) el único botón con robo NOMBRA a quién le quita, en tú.
  assert.match(formDe(conRobo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria").dentro, /<button type="submit" name="segundo_si" value="1">Sí, quitárselo a Compras y guardar<\/button>/);
  // (d) «Cuando termines»: aplicar al libro es su pantalla (PR 3, recibo 0335), y la sesión y las colas PLEGADAS.
  const pie = conRobo.slice(conRobo.indexOf("Cuando termines"));
  assert.ok(pie.includes(`<a class="cat-chip" href="${RUTAS.aplicar}">Aplicar al libro →</a>`));
  assert.ok(!pie.includes("sh ops/categorias.sh aplicar"), "el pie todavía manda a la terminal");
  const plegado = pie.match(/<details class="cat-mas"><summary>La sesión y otras colas · 3 grupos · 1 saltados · 2 sueltos<\/summary>[\s\S]*?<\/details>/);
  assert.ok(plegado, "la sesión y las colas van plegadas al pie");
  assert.match(plegado[0], /<a class="cat-chip" href="\/cola\?c=sueltas"><b>2<\/b> sueltos, de a uno<\/a>/);
  // (e) la voz es «tú»: nada de «vos» en lo que dibuja esta pantalla.
  for (const html of [sinSim, conRobo]) assert.doesNotMatch(html, /(?<!\p{L})(elegí|tocá|podés|preferís|volvé|mirá|fijate)(?!\p{L})/u);
  // (f) el contrato pide los conteos de las colas, fail-closed.
  const { colas, ...sinColas } = ROBO();
  assert.ok(colas.length);
  assert.ok(validarEstado(sinColas).includes("grupos:colas-no-lista"));
  assert.ok(validarEstado({ ...ROBO(), colas: [{ nombre: "inventada", n: 1 }] }).includes("grupos:cola#0:forma"));
});

test("§VISTA-9 · LA PORTADA NO LLEVA CIFRAS: conteos, y nada de un movimiento", async () => {
  const { dir, app } = await gemelos("grupos");
  try {
    const r = pedir(app, "GET", "/");
    assert.equal(r.codigo, 200);
    const cuerpo = r.cuerpo.slice(r.cuerpo.indexOf("<body>"));
    assert.doesNotMatch(cuerpo, /\$\s?\d|\d[.,]\d\d\b/, "un importe en la portada");
    for (const s of [CENTINELA, "PLATAFX", "ZORVEX", "QZX"]) assert.ok(!r.cuerpo.includes(s), `la portada nombra «${s}»`);
    // PP2: la clasificación se encuentra dentro de Tu gasto, sin tareas en portada.
    assert.doesNotMatch(r.cuerpo, /Grupos pendientes|La sesión de grupos/);
    assert.match(r.cuerpo, /href="\/gasto"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 4 · EL DESPACHO: simular no escribe, el token manda, y lo que cambió debajo es 409
// ─────────────────────────────────────────────────────────────────────────────────────────

/** La primera tarjeta: el formulario del menú y su grupo. */
function menuDeLaTarjeta(html) {
  const f = formDe(html, RUTAS.gruposSimular);
  assert.ok(f, "la tarjeta no dibujó su menú");
  return f;
}

test("§DESPACHO-1 · SIMULAR NO ESCRIBE: grupos, colas y vivienda dejan el árbol igual", async () => {
  const g = await gemelos("grupos");
  try {
    const antes = huellaDelArbol(g.app.dir);
    const menu = menuDeLaTarjeta(pedir(g.app, "GET", "/grupos").cuerpo);
    assert.equal(enviar(g.app, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") }).codigo, 200);
    const cola = pedir(g.app, "GET", "/cola", { consulta: { c: "sueltas" } });
    const f = formDe(cola.cuerpo, RUTAS.colaSimular);
    const primera = [...f.dentro.matchAll(/name="(r\.[0-9a-f]+)"/g)][0][1];
    assert.equal(enviar(g.app, f, { extra: { [primera]: "gasto.compras" } }).codigo, 200);
    assert.equal(huellaDelArbol(g.app.dir), antes, "simular escribió algo");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-2 · UN TOKEN QUE NO ES EL DEL PLAN SE NIEGA (409) y no escribe; lo que cambió debajo, también", async () => {
  const g = await gemelos("grupos");
  try {
    const menu = menuDeLaTarjeta(pedir(g.app, "GET", "/grupos").cuerpo);
    const sim = enviar(g.app, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") });
    const guardar = formDe(sim.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria");
    // (a) el token de OTRO plan: el de compras, pidiendo salud.
    const otro = enviar(g.app, guardar, { extra: { categoria: "gasto.salud" } });
    assert.equal(otro.codigo, 409);
    assert.match(otro.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(existsSync(g.app.local), false, "con el token de otro plan se escribió una regla");
    // (b) el archivo de reglas cambió entre simular y guardar (otra terminal, otra pestaña).
    writeFileSync(g.app.local, textoDeJson({ version: 1, reglas: [] }));
    const antes = bytes(g.app.local);
    const caducado = enviar(g.app, guardar);
    assert.equal(caducado.codigo, 409);
    assert.match(caducado.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(bytes(g.app.local), antes, "se escribió sobre un archivo que cambió después de simular");
    // (c) el token que se mostró, sobre lo que hay: escribe, y el acuse lo dice.
    const menu2 = menuDeLaTarjeta(pedir(g.app, "GET", "/grupos").cuerpo);
    const sim2 = enviar(g.app, menu2, { boton: menu2.botones.find((b) => b.value === "gasto.compras") });
    const ok = enviar(g.app, formDe(sim2.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria"));
    assert.equal(ok.codigo, 200);
    assert.match(ok.cuerpo, /<div class="acuse" role="status">✓ Guardaste la regla #1 → Compras/);
    assert.match(bytes(g.app.local), /"categoria": "gasto\.compras"/);
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-3 · un grupo que ya no está es 409 `grupo-cambio`; una categoría fuera del menú es 400; nada se escribe", async () => {
  const g = await gemelos("grupos");
  try {
    const menu = menuDeLaTarjeta(pedir(g.app, "GET", "/grupos").cuerpo);
    const viejo = enviar(g.app, menu, { boton: { name: "categoria", value: "gasto.compras" }, extra: { grupo: "t|cargo|no-existe" } });
    assert.equal(viejo.codigo, 409);
    assert.match(viejo.cuerpo, /data-hueco="grupo-cambio"/);
    const fuera = enviar(g.app, menu, { boton: { name: "categoria", value: "ingreso.nomina" } });
    assert.equal(fuera.codigo, 400);
    assert.match(fuera.cuerpo, /data-hueco="categoria-fuera-del-menu"/);
    assert.deepEqual(readdirSync(g.app.dir).sort(), ["l.sqlite"], "algo se escribió");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-4 · rutas: 404 nombrado, 405 por método, cola desconocida 404, insumos ilegibles 500 — y nada escrito", async () => {
  const g = await gemelos("grupos");
  try {
    assert.equal(pedir(g.app, "GET", "/no-existe").codigo, 404);
    assert.equal(pedir(g.app, "GET", RUTAS.gruposGuardar).codigo, 405);
    assert.equal(pedir(g.app, "GET", RUTAS.apagar).codigo, 405);
    assert.equal(pedir(g.app, "GET", "/cola", { consulta: { c: "otra" } }).codigo, 404);
    writeFileSync(g.app.local, "{ roto");
    const r = pedir(g.app, "GET", "/");
    assert.equal(r.codigo, 500);
    assert.match(r.cuerpo, /data-hueco="insumos-invalidos"/);
    assert.match(r.cuerpo, /local-ilegible/);
    assert.equal(bytes(g.app.local), "{ roto");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-5 · el botón de apagar contesta su página y DESPUÉS apaga (y no se apaga por GET)", async () => {
  const g = await gemelos("grupos");
  try {
    let apagada = null;
    const r = manejar({ metodo: "POST", ruta: RUTAS.apagar, ctx: { ...ctxDe(g.app), apagar: (m) => { apagada = m; } } });
    assert.equal(r.codigo, 200);
    assert.equal(apagada, null, "se apagó antes de contestar");
    r.despues();
    assert.equal(apagada, "botón de la pantalla");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-5b · el botón de apagar SE VE en la portada y en el tablero: el icono «finco» no tiene otra vía sin terminal (recibo 0298)", async () => {
  const g = await gemelos("grupos");
  try {
    for (const ruta of [RUTAS.portada, RUTAS.tablero]) {
      const r = pedir(g.app, "GET", ruta);
      assert.equal(r.codigo, 200, `${ruta} contesta`);
      const apagar = formularios(r.cuerpo).filter((f) => f.action === RUTAS.apagar);
      assert.equal(apagar.length, 1, `${ruta} lleva UN formulario POST a ${RUTAS.apagar}`);
      assert.match(apagar[0].dentro, /<button[^>]*type="submit"[^>]*>apagar la app<\/button>/, `${ruta}: el botón dice qué hace`);
    }
    // La página de «apagada» es la única sin el botón: ya no hay a quién apagar.
    const r = manejar({ metodo: "POST", ruta: RUTAS.apagar, ctx: ctxDe(g.app) });
    assert.ok(!r.cuerpo.includes(`action="${RUTAS.apagar}"`));
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§DESPACHO-6 · una fila de la pantalla es la del ledger con su hora y su procedencia", () => {
  const f = filaVista({ id: 1, linea_hash: "x", fecha: "2026-01-02", descripcion: "PAGO TRANSF 13:40 ALGO", monto_centavos: -5, institucion: "i", categoria: "gasto.x", origen: "local", regla: "local:4" });
  assert.deepEqual(f, { linea_hash: "x", fecha: "2026-01-02", hora: "13:40", monto_centavos: -5, descripcion: "PAGO TRANSF 13:40 ALGO", institucion: "i", categoria: "gasto.x", origen: "local", regla: "local:4" });
  assert.equal(filaVista({ fecha: "2026-01-02", descripcion: "COMPRA", monto_centavos: 1 }).hora, null);
});

test("§GRAFICAS-RETIRADA · `/graficas` se retiró (recibo 0318): un GET lleva al tablero (303), sin dibujar ni leer nada", async () => {
  assert.equal(Object.values(RUTAS).includes("/graficas"), false, "la ruta sigue en el contrato");
  assert.equal(RUTAS_RETIRADAS["/graficas"], RUTAS.tablero);
  // Sin ledger: la redirección no lee insumos (un marcador viejo llega aunque el libro no esté).
  const ctx = { rutas: { db: "/no/existe.sqlite", local: "/no", store: "/no", sesion: "/no", taxonomia: "/no" }, apagar() {} };
  const r = manejar({ metodo: "GET", ruta: "/graficas", ctx });
  assert.equal(r.codigo, 303);
  assert.deepEqual(r.cabeceras, { location: RUTAS.tablero });
  assert.equal(r.cuerpo, "");
  assert.equal(manejar({ metodo: "POST", ruta: "/graficas", ctx }).codigo, 405, "una ruta retirada no es 404 con otro método");
  const g = await gemelos("grupos");
  try {
    assert.doesNotMatch(pedir(g.app, "GET", RUTAS.portada).cuerpo, /graficas|gráficas/, "la portada sigue enlazando la página retirada");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 5 · IDENTIDAD terminal ↔ pantalla: los mismos bytes, contestando lo mismo
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§ID-1 · grupos: una regla, saltar y partir por la PANTALLA dejan los MISMOS bytes que la terminal", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    const menuTerminal = grupos.ver(insumosDe(cli)).menu;
    const t = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: `${N(menuTerminal, "gasto.compras")}\n\nx\nq\n` });
    assert.equal(t.status, 0, salida(t));

    const menu = menuDeLaTarjeta(pedir(app, "GET", "/grupos").cuerpo);
    const sim = enviar(app, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") });
    let r = enviar(app, formDe(sim.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria"));
    assert.equal(r.codigo, 200);
    r = enviar(app, formDe(r.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar"));
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /· Saltaste el grupo/);
    r = enviar(app, formDe(r.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "partir"));
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /· Partiste el grupo/);
    assert.equal(bytes(app.local), bytes(cli.local), "la regla escrita por la pantalla no es la de la terminal");
    assert.equal(bytes(app.sesion), bytes(cli.sesion), "la sesión escrita por la pantalla no es la de la terminal");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-2 · grupos con ROBO: sin el segundo «sí» la pantalla se niega (400) y no escribe; con él, los bytes de la terminal", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    const menuTerminal = grupos.ver(insumosDe(cli)).menu;
    const t = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: `\n${N(menuTerminal, "gasto.compras")}\ns\nq\n` });
    assert.equal(t.status, 0, salida(t));

    let r = pedir(app, "GET", "/grupos");
    r = enviar(app, formDe(r.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar"));
    const menu = menuDeLaTarjeta(r.cuerpo);
    assert.match(menu.ocultos.grupo, /platafx/);
    const sim = enviar(app, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") });
    assert.match(sim.cuerpo, /data-hueco="robo"/, "el robo no se dibujó");
    const guardar = formDe(sim.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria");
    const sinSi = enviar(app, guardar);
    assert.equal(sinSi.codigo, 400);
    assert.match(sinSi.cuerpo, /data-hueco="falta-segundo-si"/);
    assert.equal(existsSync(app.local), false, "sin el segundo sí se escribió la regla");
    const conSi = enviar(app, guardar, { boton: guardar.botones[0] });
    assert.equal(conSi.codigo, 200);
    assert.equal(bytes(app.local), bytes(cli.local));
    assert.equal(bytes(app.sesion), bytes(cli.sesion));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-MENU · el ORDEN del menú es el MISMO por la terminal y por la app: por uso, con el empate de la taxonomía", async () => {
  const g = await gemelos("grupos");
  try {
    const delMenu = conClase(grupos.ver(insumosDe(g.app)).menu.cargo);
    const terminal = delMenu.map((m) => m.id);
    const html = pedir(g.app, "GET", "/grupos").cuerpo;
    const menu = menuDeLaTarjeta(html);
    // La pantalla AGRUPA el menú de la terminal por tipo (recibo 0369): dentro de cada tipo, el
    // orden de uso de la terminal, tal cual.
    assert.deepEqual(menu.botones.map((b) => b.value), menuPorTipo(delMenu).flatMap((x) => x.opciones.map((m) => m.id)), "la app no dibuja el menú de la terminal");
    assert.deepEqual(menu.botones.map((b) => b.value).sort(), [...terminal].sort());
    assert.equal(terminal[0], "gasto.efectivo", "el más usado va primero (por uso, no por la taxonomía)");
    assert.equal(menuPorTipo(delMenu).find((x) => x.id === "mixto").opciones[0].id, "gasto.efectivo", "y encabeza su tipo");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

test("§ID-3 · la cola de SUELTAS: las mismas respuestas por la pantalla dejan el MISMO store que la terminal", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    const c = COLAS.sueltas;
    const t = await dialogo(["scripts/reclasificar.mjs", "--db", cli.db, "--store", cli.store, "--local", cli.local, "--hoy", HOY,
      "--lado", c.lado, "--convencion", c.convencion, "--limite", String(c.limite)],
    [String(CATS.indexOf("gasto.compras")), "", "99", String(CATS.indexOf("gasto.salud")), "q"]);
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /2 corrección\(es\) guardada\(s\)/);

    const pagina = pedir(app, "GET", "/cola", { consulta: { c: "sueltas" } });
    const f = formDe(pagina.cuerpo, RUTAS.colaSimular);
    const filas = [...f.dentro.matchAll(/name="(r\.[0-9a-f]+)"/g)].map((m) => m[1]);
    const antes = huellaDelArbol(app.dir);
    const sim = enviar(app, f, { extra: { [filas[0]]: "gasto.compras", [filas[3]]: "gasto.salud" } });
    assert.equal(sim.codigo, 200);
    assert.equal(huellaDelArbol(app.dir), antes, "simular no escribe nada");
    const r = enviar(app, formDe(sim.cuerpo, RUTAS.colaGuardar));
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /✓ 2 corrección\(es\) guardada\(s\)/);
    assert.equal(bytes(app.store), bytes(cli.store));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-4 · la BODA (marcar, ventana y texto por POST): el MISMO store que `sh ops/categorias.sh boda`", async () => {
  const { dir, cli, app } = await gemelos("boda");
  try {
    const c = COLAS.boda;
    const t = node(["scripts/reclasificar.mjs", "--db", cli.db, "--local", cli.local, "--store", cli.store, "--hoy", HOY,
      "--marcar", c.marcar, "--lado", c.lado, "--limite", String(c.limite), "--categoria", c.categoria,
      "--desde", "2026-01", "--hasta", "2026-03"], { input: "s\n\ns\n" });
    assert.equal(t.status, 0, salida(t));

    const pagina = pedir(app, "POST", "/cola", { cuerpo: { c: "boda", desde: "2026-01", hasta: "2026-03" } });
    assert.equal(pagina.codigo, 200);
    const f = formDe(pagina.cuerpo, RUTAS.colaSimular);
    assert.deepEqual([f.ocultos.desde, f.ocultos.hasta], ["2026-01", "2026-03"], "la ventana viaja en el formulario");
    const filas = [...f.dentro.matchAll(/name="(s\.[0-9a-f]+)"/g)].map((m) => m[1]);
    assert.equal(filas.length, 3, "el abono «boda» o el mes de abril entraron a la cola");
    const sim = enviar(app, f, { extra: { [filas[0]]: "1", [filas[2]]: "1" } });
    const r = enviar(app, formDe(sim.cuerpo, RUTAS.colaGuardar));
    assert.equal(r.codigo, 200);
    assert.equal(bytes(app.store), bytes(cli.store));
    // Una respuesta a una fila que ya no está en la cola NO se pierde en silencio: 409.
    const vieja = enviar(app, f, { extra: { [`s.${"f".repeat(16)}`]: "1" } });
    assert.equal(vieja.codigo, 409);
    assert.match(vieja.cuerpo, /data-hueco="fila-no-esta"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-5 · el mes AMBIGUO de vivienda: elegir la candidata por la pantalla deja el MISMO store que la terminal", async () => {
  const { dir, cli, app } = await gemelos("vivienda");
  try {
    for (const r of [cli, app]) {
      assert.equal(node(["scripts/categorizacion-local.mjs", "vivienda", "--db", r.db, "--local", r.local, "--hoy", HOY, "--debito", "--confirmar"], { input: "9000\n100\n" }).status, 0);
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "11:30", { raiz: ROOT }), categoria: "mecanica.traspaso-propio", fecha: "2026-10-05" }] }));
    }
    const t = node(["scripts/reclasificar.mjs", "--db", cli.db, "--store", cli.store, "--local", cli.local, "--hoy", HOY, "--vivienda", "--mes", "2026-02"], { input: "2\n" });
    assert.equal(t.status, 0, salida(t));

    const lista = pedir(app, "GET", "/vivienda");
    assert.match(lista.cuerpo, /href="\/vivienda\?mes=2026-02"/, "el mes ambiguo no se ofrece");
    const mes = pedir(app, "GET", "/vivienda", { consulta: { mes: "2026-02" } });
    const f = formDe(mes.cuerpo, RUTAS.viviendaSimular);
    const candidatas = [...f.dentro.matchAll(/name="linea_hash" value="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(candidatas.length, 2);
    assert.match(mes.cuerpo, /<span class="m-hora">09:10<\/span>[\s\S]*<span class="m-hora">10:20<\/span>/, "las candidatas, con su hora, en orden");
    const sim = enviar(app, f, { extra: { linea_hash: candidatas[1] } });
    assert.equal(sim.codigo, 200);
    const r = enviar(app, formDe(sim.cuerpo, RUTAS.viviendaGuardar));
    assert.equal(r.codigo, 200);
    assert.equal(bytes(app.store), bytes(cli.store));
    assert.equal(pedir(app, "GET", "/vivienda", { consulta: { mes: "2026-02" } }).codigo, 409, "un mes ya resuelto no se vuelve a ofrecer");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-SUG · grupos con sugerencia: Enter en la terminal y el botón marcado en la pantalla dejan los MISMOS bytes", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    for (const r of [cli, app]) {
      const hash = await lineaHashDe(r.db, "QUIMBAMEDIA", { raiz: ROOT });
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-06" }] }));
    }
    // Terminal: saltar importe · zorvex · centinela; Enter acepta la sugerencia en platafx; s = segundo sí.
    const t = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: "\n\n\n\ns\nq\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /✓ sugiere gasto\.compras/);

    // Pantalla: saltar ×3, y el botón SUGERIDO (marcado, primero) simula y guarda con su segundo sí.
    let r = pedir(app, "GET", "/grupos");
    for (let i = 0; i < 3; i++) {
      r = enviar(app, formDe(r.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar"));
      assert.equal(r.codigo, 200);
    }
    const menu = formDe(r.cuerpo, RUTAS.gruposSimular);
    assert.match(menu.dentro, /class="sugerida"/, "el botón sugerido no está marcado");
    assert.equal([...menu.dentro.matchAll(/<button[^>]*value="([^"]+)"/g)][0][1], "gasto.compras", "la sugerida no va primera");
    const sim = enviar(app, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") });
    assert.equal(sim.codigo, 200);
    const guardar = formDe(sim.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria");
    const conSi = enviar(app, guardar, { boton: guardar.botones[0] });
    assert.equal(conSi.codigo, 200);
    assert.equal(bytes(app.local), bytes(cli.local), "la regla escrita por la pantalla no es la de la terminal");
    assert.equal(bytes(app.sesion), bytes(cli.sesion), "la sesión escrita por la pantalla no es la de la terminal");
    assert.match(readFileSync(app.local, "utf8"), /sugerida-aceptada/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ID-PROP · las PROPUESTAS (paso 5, D2): la terminal y la pantalla dejan el MISMO archivo local (ampliar con robo + convertir)", async () => {
  const { dir, cli, app } = await gemelos("propuestas");
  try {
    for (const r of [cli, app]) {
      writeFileSync(r.local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }] }));
      const h1 = await lineaHashDe(r.db, "ZORVEX VELMONTE", { raiz: ROOT });
      const h2 = await lineaHashDe(r.db, "ZORVEX NORTE", { raiz: ROOT });
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    }
    // Terminal: s (ampliar) · s (su segundo sí) · s (convertir) · q.
    const t = node(["scripts/propuestas.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--reclasificaciones", cli.store, "--hoy", HOY], { input: "s\ns\ns\nq\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /ampliar a otra tarjeta/);
    assert.match(t.stdout, /convertir correcciones en regla/);

    // Pantalla: la página lista las dos propuestas; cada una se SIMULA y se guarda con su token.
    const pagina = pedir(app, "GET", "/propuestas");
    assert.equal(pagina.codigo, 200);
    // Los mismos dos tipos que la terminal; la pantalla los titula en frase (recibo 0369).
    assert.match(pagina.cuerpo, /<h[23]>Ampliar a otra tarjeta<\/h[23]>/);
    assert.match(pagina.cuerpo, /<h[23]>Convertir correcciones en regla<\/h[23]>/);

    const ampliar = formDe(pagina.cuerpo, RUTAS.propuestasSimular, (f) => f.ocultos.propuesta.startsWith("a|0|"));
    const simA = enviar(app, ampliar);
    assert.equal(simA.codigo, 200);
    assert.match(simA.cuerpo, /data-hueco="robo"/, "el robo de ampliar no se dibujó");
    const guardarA = formDe(simA.cuerpo, RUTAS.propuestasGuardar);
    const sinSi = enviar(app, guardarA);
    assert.equal(sinSi.codigo, 400);
    assert.match(sinSi.cuerpo, /data-hueco="falta-segundo-si"/);
    const conSi = enviar(app, guardarA, { boton: guardarA.botones[0] });
    assert.equal(conSi.codigo, 200);
    assert.match(conSi.cuerpo, /✓ regla #1 → gasto\.compras/);

    const conv = formDe(conSi.cuerpo, RUTAS.propuestasSimular, (f) => f.ocultos.propuesta.startsWith("c|"));
    const simC = enviar(app, conv);
    assert.equal(simC.codigo, 200);
    const guardarC = formDe(simC.cuerpo, RUTAS.propuestasGuardar);
    const okC = enviar(app, guardarC);
    assert.equal(okC.codigo, 200);

    assert.equal(bytes(app.local), bytes(cli.local), "la pantalla no dejó el MISMO archivo local que la terminal");
    assert.match(readFileSync(app.local, "utf8"), /"zorvex"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VISTA-PROP · la página de propuestas no dibuja un botón de guardar sin su simulación; el texto de la regla y las carpetas salen, y sin propuestas se DICE", async () => {
  const { dir, cli, app } = await gemelos("propuestas");
  void cli;
  try {
    writeFileSync(app.local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }] }));
    const h1 = await lineaHashDe(app.db, "ZORVEX VELMONTE", { raiz: ROOT });
    const h2 = await lineaHashDe(app.db, "ZORVEX NORTE", { raiz: ROOT });
    writeFileSync(app.store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    const html = pedir(app, "GET", "/propuestas").cuerpo;
    // Sin simulación, ninguna propuesta dibuja un formulario de guardar (sólo el de simular).
    assert.deepEqual(formularios(html).filter((f) => f.action === RUTAS.propuestasGuardar), [], "sin simulación hay un botón de guardar");
    assert.ok(formularios(html).some((f) => f.action === RUTAS.propuestasSimular));
    for (const prohibido of [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//]) assert.doesNotMatch(html.replace(ETIQUETAS_DE_APP, ""), prohibido);
    assert.doesNotMatch(html.slice(html.indexOf("<body>")), /\$\s?\d|\d[.,]\d\d\b/, "la página de propuestas dibujó un importe");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 6 · LAS COLAS SON UNA SOLA DEFINICIÓN: la tabla de la acción y el guion de la terminal
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§COLAS · los filtros de cada cola son, bandera por bandera, los de `ops/categorias.sh`", () => {
  const guion = readFileSync(join(ROOT, "ops", "categorias.sh"), "utf8");
  const bloque = (nombre) => {
    const i = guion.indexOf(`\n  ${nombre})\n`);
    assert.ok(i > 0, `ops/categorias.sh no tiene la cola ${nombre}`);
    return guion.slice(i, guion.indexOf(";;", i));
  };
  const bandera = (texto, b) => texto.match(new RegExp(`--${b} "?([^"\\s]+)"?`))?.[1] ?? null;
  for (const [nombre, f] of Object.entries(COLAS)) {
    const b = bloque(nombre);
    for (const k of ["lado", "convencion", "limite", "categoria", "marcar"]) {
      assert.equal(bandera(b, k), f[k] == null ? null : String(f[k]), `${nombre}: --${k}`);
    }
  }
});

// ── §VISTA-NOMBRES · la app habla como una persona, no como el código (recibo 0306) ───────────
// TODA pantalla, dibujada con el hogar sintético (el MISMO volcado que mide `tests/herramientas/arnes-visual.mjs`),
// se lee sin un solo id interno: ni `gasto.x`, ni `mecanica.x`, ni `ingreso.x`, ni `local:n`, ni
// `sin-categoria`, ni `taxonomia`. El id vive sólo en atributos que no se leen (`title=`, `value=`,
// `data-*`); lo que se LEE —el texto y lo que un lector de pantalla dice (`aria-label`, `alt`,
// `placeholder`)— dice el nombre de `nombres-del-hogar`.
const ID_INTERNO = /\b(?:gasto|mecanica|ingreso)\.[a-z*-]+|\blocal:\d+|\bsin-categoria\b|\btaxonomia\b/g;

/** Lo que una persona lee de una página: el texto (sin `<style>`) y los atributos que se dicen. */
function loQueSeLee(html) {
  const sinEstilo = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const dichos = [...sinEstilo.matchAll(/\s(?:aria-label|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  return [sinEstilo.replace(/<[^>]*>/g, "\n"), ...dichos].join("\n");
}

test("§VISTA-NOMBRES · ninguna pantalla del hogar sintético muestra un id de categoría u origen fuera de un title=", () => {
  const dir = mkdtempSync(join(tmpdir(), "app-nombres-"));
  try {
    const r = spawnSync(process.execPath, [join(ROOT, "tests", "herramientas", "app-local-sintetica.mjs"), dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const paginas = readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
    assert.ok(paginas.length >= 20, `el volcado trae todas las pantallas (${paginas.length})`);
    const leidas = Object.fromEntries(paginas.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
    for (const [f, html] of Object.entries(leidas)) {
      assert.deepEqual([...new Set(loQueSeLee(html).match(ID_INTERNO) ?? [])], [], `${f} muestra ids internos`); assert.doesNotMatch(html, /(?:href|action)="\/bandeja/, `${f} apunta a /bandeja (ya no es pantalla, FIC-99)`); for (const [a] of html.matchAll(/<a\b[^>]*href="\/estados(?!#)[^>]*>/g)) assert.match(a, /data-guarda=/, `${f}: un enlace a elegir PDF sin guarda deja a la pareja en un callejón`);
      // La puerta del teléfono tiene su propia navegación; el volcado la incluye por separado.
      if (/^hogar-(entrada|rechazo)\.html$/.test(f)) {
        assert.ok(html.includes('action="/entrar"'), `${f}: sólo enrolamiento antes de la sesión`);
        assert.ok(!html.includes('<div class="cabeza">'), `${f}: no ofrece navegación antes de enrolar`);
      } else if (f === "mac-quien.html") {
        // «¿Quién eres?» (recibo 0396): antes de elegir no hay navegación, sólo la elección.
        assert.ok(html.includes('action="/quien"'), `${f}: sólo la elección antes de saber quién mira`);
        assert.ok(!html.includes('<div class="cabeza">'), `${f}: no ofrece navegación antes de elegir`);
      } else if (!/^(telefono-|gasto-telefono)/.test(f)) {
        assert.ok(html.includes('<div class="cabeza">'), `${f}: la barra está presente`);
        assert.equal([...html.matchAll(/<h1>/g)].length, 1, `${f}: un solo título de página`);
        assert.match(html, /<header class="k-cabeza"><div class="k-titulo">[\s\S]*?<p class="k-ceja">[^<]+<\/p><h1>/, `${f}: ceja antes del título`);
        const cabeza = html.match(/<div class="cabeza">([\s\S]*?)<\/nav>/)[1];
        assert.ok(!html.includes('class="tabbar"'), `${f}: la barra de abajo salió del teléfono (FINC-373)`);
        const destinos = [RUTAS.tablero, RUTAS.gasto, RUTAS.presupuesto, RUTAS.registro];
        if (!/^(hogar-|mac-tablero-pareja)/.test(f)) destinos.push(RUTAS.cfo);
        for (const nav of [cabeza]) {
          const enlaces = [...nav.matchAll(/<a (?:class="destino" )?href="([^"]+)"/g)].map((m) => m[1]);
          assert.deepEqual(enlaces.filter((r) => r !== RUTAS.portada), destinos, `${f}: authorized destinations in order`);
        }
        assert.doesNotMatch(html, /<p class="sub">|← [Tt]ablero del hogar|App local ·/, `${f}: sin subtítulo de sistema ni vuelta redundante`);
        if (/^(registro|ficha|baja)/.test(f)) {
          for (const nav of [cabeza]) assert.match(nav, /href="\/registro" aria-current="page"/, `${f}: Tu registro se marca`);
        }
      }
    }
    for (const f of ["grupos.html", "grupos-simulado.html", "grupos-robo.html", "grupos-guardado.html", "registro.html"]) {
      assert.ok(leidas[f]?.includes('<div class="cabeza">'), `${f}: la barra está presente`);
    }
    for (const [f, titulo] of [["presupuesto.html", "Plan · Presupuesto"], ["cola-sueltas.html", "Transferencias sueltas"], ["etiquetas.html", "Tus etiquetas"], ["pagos.html", "Ya lo pagué"]]) {
      assert.ok(leidas[f]?.includes(`<h1>${titulo}</h1>`), `${f}: título en frase`);
    }
    // No es vacuamente cierto: las pantallas SÍ dibujan categorías y orígenes, con su nombre y su id en `title=`.
    assert.ok(leidas["grupos.html"].includes('<span title="gasto.servicios">Luz, agua y gas</span>'), "el menú de grupos nombra");
    assert.match(leidas["grupos-robo.html"], /<span class="origen" title="taxonomia">regla general<\/span>/);
    assert.match(leidas["grupos.html"], /<span class="origen">sin regla<\/span>/);
    assert.match(leidas["cola-sueltas.html"], /<option value="mecanica\.pago-deuda" title="mecanica\.pago-deuda">Pago de tarjeta o préstamo<\/option>/);
    assert.match(leidas["cola-boda.html"], /<span title="sin-categoria,gasto\.\*,mecanica\.traspaso-propio">Sin categoría · todos los gastos · Traspaso entre tus cuentas<\/span>/);
    assert.match(leidas["grupos.html"], /<span class="m-fecha"><span title="\d{1,2} de marzo de 2026">\d{1,2} mar<\/span><\/span>/, "la fecha corta, con día, mes y año en palabras en title=");
    // El tablero, en «Presupuesto por categoría», con los MISMOS nombres.
    const presupuesto = leidas["tablero.html"].match(/<li data-categoria="gasto\.comisiones"[\s\S]*?<\/li>/);
    assert.ok(presupuesto, "el tablero sintético trae la categoría de comisiones");
    assert.match(presupuesto[0], /<b title="gasto\.comisiones">Comisiones del banco<\/b>/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
