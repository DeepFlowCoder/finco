// app-local-huecos.test — el paso «Confirmar un dato» de Tu registro, ex «Los Huecos» (D-8, recibo 0319; FIC-100, recibo 0460).
//
// LO QUE ESTE ARCHIVO EXISTE PARA MEDIR: que ninguna función que «Los Huecos» tenía en su puerto se
// perdió al mudarse a la app. Cada prueba lleva la etiqueta de su renglón del INVENTARIO (§H-1 …
// §H-30, la tabla del recibo 0319) y se mide por el MISMO camino que usa el capitán: el despacho de
// la app (`manejar`), apretando los formularios que la página dibuja. Lo nuevo de la app también se
// mide: simular no escribe, guardar exige el token de lo simulado, y la pantalla habla en tú y con
// nombres de persona.
//
// NADA REAL SE TOCA: libro, store, perfiles y estados de cuenta viven en `mkdtemp` y se borran al
// salir. Etiquetas y montos son inventados.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { openLedger, leerGastosFijos, leerTarjetas, leerPrestamos, leerVerificaciones } from "./ledger.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, RUTAS_DE_ENTRADA, ENTIDADES_DE_FICHA, PASO_CONFIRMAR_UN_DATO, PASOS_DE_HUECOS, VIAS_DE_HUECO, ESTADOS_DE_PANEL, validarEstado } from "./app-local/contrato.mjs";
import { VIAS, huecos as actoHuecos } from "./acciones/huecos.mjs";
import { ESTADOS_DE_CONFIANZA } from "./verificacion.mjs";
import { huellaDeArchivo } from "./verificar-receptor.mjs";
import { nombreDeCampo } from "./nombres-del-hogar.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";
import { sembrarHogar, HOY as HOY_TABLERO } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { assertStopsBelowTheBar } from "../../tests/herramientas/stop-below-the-bar.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIFICAR = join(RAIZ, "scripts", "verificar.mjs");
const HOY = "2026-10-09";

// The exact age in §H-7/§H-8 depends on the local day. Freeze the app here and the CLI
// children via NODE_OPTIONS; the imports above do not read the clock during module loading.
const RELOJ = join(RAIZ, "tests", "herramientas", "reloj-fijo.mjs");
process.env.FC_RELOJ_FIJO = `${HOY}T17:00:00Z`;
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
await import(pathToFileURL(RELOJ).href);

let TMP, DB, STORE, ESTADOS, DOC, ALTERNO, PERFILES;

const mantener = (...args) => execFileSync(process.execPath, [MANTENIMIENTO, ...args, "--db", DB, "--store", STORE], {
  cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
});
const marcar = (...args) => execFileSync(process.execPath, [VERIFICAR, "marcar", ...args, "--db", DB], {
  cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
});

const ctx = (extra = {}) => ({
  rutas: {
    db: DB, local: join(TMP, "local.json"), store: join(TMP, "recl.json"), sesion: join(TMP, "ses.json"),
    taxonomia: join(RAIZ, "taxonomy.json"), sesiones: STORE, estados: ESTADOS, perfiles: PERFILES,
  },
  hoy: HOY, apagar() {}, ...extra,
});
const pedir = (metodo, ruta, { consulta = {}, cuerpo = {}, ...extra } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx: ctx(extra) });

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#124;": "|" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|#124);/g, (m) => DESESC[m]);

/** Los formularios POST de una página, con sus ocultos (como los manda el navegador). */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action, dentro,
    // Lo que el navegador manda sin que nadie toque nada: los ocultos y los textos con su valor puesto.
    ocultos: Object.fromEntries([
      ...[...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]),
      ...[...dentro.matchAll(/<input type="text" name="([^"]+)"[^>]*value="([^"]+)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]),
    ]),
  }));
}
/** El formulario de UN dato (por su identidad) hacia `action`. */
function formDe(html, action, { entidad, etiqueta, campo } = {}) {
  const f = formularios(html).find((x) => x.action === action
    && (entidad == null || (x.ocultos.entidad === entidad && x.ocultos.etiqueta === etiqueta && x.ocultos.campo === campo)));
  assert.ok(f, `no hay formulario ${action} para ${entidad}|${etiqueta}|${campo}`);
  return f;
}
const enviar = (form, extra = {}, opts = {}) => pedir("POST", form.action, { cuerpo: { ...form.ocultos, ...extra }, ...opts });

/** La lista entera de huecos, como la dibuja la app. */
const lista = async (consulta = {}) => pedir("GET", RUTAS.registro, { consulta });

/** Lo que una persona LEE (sin estilos, sin atributos que no se dicen). */
const leido = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, "\n");

function marcasDe(entidad, etiqueta) {
  const db = openLedger(DB);
  try {
    return leerVerificaciones(db).filter((v) => v.entidad === entidad && v.etiqueta === etiqueta)
      .map((v) => ({ campo: v.campo, fuente: v.fuente, verificado_en: v.verificado_en }));
  } finally { db.close(); }
}
const fila = (leer, etiqueta) => { const db = openLedger(DB); try { return leer(db).find((x) => x.etiqueta === etiqueta) ?? null; } finally { db.close(); } };
const datoAbierto = async (entidad, etiqueta, campo) => (await lista()).cuerpo.includes(`data-dato="${entidad}|${etiqueta}|${campo}"`);

before(() => {
  TMP = mkdtempSync(join(tmpdir(), "app-huecos-"));
  DB = join(TMP, "ledger.sqlite");
  STORE = join(TMP, "sesiones.jsonl");
  mantener("set-prestamo", "--etiqueta", "Presta uno", "--monto", "77777.77");
  mantener("set-prestamo", "--etiqueta", "Presta dos", "--monto", "66666.66");
  mantener("set-gasto-fijo", "--etiqueta", "Renta prueba", "--monto", "8888.88");
  mantener("set-gasto-fijo", "--etiqueta", "Luz prueba", "--monto", "555.55");
  mantener("set-evento", "--etiqueta", "Viaje prueba", "--deadline", "2027-03");
  // El carril de SEÑALAR, con un documento de verdad (el MISMO generador de `huecos-app.test`).
  mantener("set-tarjeta", "--etiqueta", "Tarjeta doc", "--saldo", "100.00", "--institucion", "bancoinventado");
  // Una tarjeta de un banco SIN carpeta: su documento no se puede buscar, y la puerta es su ficha.
  mantener("set-tarjeta", "--etiqueta", "Tarjeta suelta", "--saldo", "200.00", "--institucion", "bancoausente");
  ESTADOS = join(TMP, "estados");
  PERFILES = join(TMP, "perfiles.json");
  writeFileSync(PERFILES, '{"version":1,"emisores":{}}');
  mkdirSync(join(ESTADOS, "bancoinventado"), { recursive: true });
  DOC = join(ESTADOS, "bancoinventado", "2026-07-inventado.pdf");
  ALTERNO = join(TMP, "alterno.pdf");
  const fixture = join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-ocr-sintetico.xhtml");
  const alterno = join(TMP, "alterno.xhtml");
  writeFileSync(alterno, readFileSync(fixture, "utf8").replace("45.50%", "12.34%"));
  const generar = (entrada, salida) => execFileSync(process.execPath,
    [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), entrada, salida],
    { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  generar(fixture, DOC);
  generar(alterno, ALTERNO);
  // Un préstamo con plazo marcado hace mucho: su cuenta regresiva está AGOTADA (§H-8).
  // (I5, recibo 0400: el plazo se resuelve entre fuentes; un papel con SU fecha entra en un acto, y un
  // `marcar` más viejo que el vigente quedaría como historia.)
  mantener("set-prestamo", "--etiqueta", "Presta viejo", "--monto", "1000.00", "--fuente", "contrato");
  mantener("set-prestamo", "--etiqueta", "Presta viejo", "--plazo", "12", "--fuente", "contrato", "--fecha", "2023-01-01");
  // Un saldo de tarjeta marcado hace 60 días: VENCIDO, con su marca y su edad (§H-7).
  marcar("--entidad", "tarjeta", "--etiqueta", "Tarjeta suelta", "--campo", "saldo", "--fuente", "estado-de-cuenta", "--fecha", "2026-08-10");
});

after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

// ── el contrato ─────────────────────────────────────────────────────────────────────────────────

test("§H-0 · los vocabularios repetidos en el contrato son los MISMOS del motor", () => {
  assert.deepEqual([...VIAS_DE_HUECO].sort(), [...VIAS].sort());
  assert.deepEqual([...ESTADOS_DE_PANEL].sort(), [...ESTADOS_DE_CONFIANZA].sort());
  assert.deepEqual(PASOS_DE_HUECOS, ["documento", "candidatos", "simulacion"]);
  assert.ok(!RUTAS_DE_ENTRADA.includes(RUTAS.huecos), "`/huecos` ya no es un destino de entrada: el paso vive en Tu registro");
  assert.ok(validarEstado({ version: 1, pagina: "huecos", huecos: [], paso: "simulacion", tablero: "", hueco: null }).length > 0, "fail-closed: sin dato no se dibuja");
});

// ── la LISTA ────────────────────────────────────────────────────────────────────────────────────

test("§H-1 · ¿en qué puedo confiar hoy?: un renglón por panel, con NOMBRE, glifo y palabra; sin datos ≠ confiable", async () => {
  const r = await lista();
  assert.equal(r.codigo, 200);
  const html = r.cuerpo;
  assert.match(html, /<span title="tablero:vida">Gastos fijos del mes<\/span>/, "el panel por su nombre, con su id en title=");
  assert.match(html, /<span title="tablero:patrimonio">Lo que tienes en cuentas<\/span><\/a><\/span><span class="hx-est sin-datos">⊘ sin datos/, "sin cuentas: ⊘ sin datos, jamás confiable");
  assert.match(html, /hx-est no-confiable">⚠ no confiable/);
  assert.match(html, /\d+ de \d+ datos verificados · faltan: /, "la barra dice cuántos de cuántos y de qué clase faltan");
  assert.match(html, /sin datos no es un visto bueno/);
});

test("§H-2 · filtrar por panel es un ENLACE y deja sólo sus datos; uno desconocido se DICE y muestra todos", async () => {
  const todos = await lista();
  assert.ok(todos.cuerpo.includes(`href="${PASO_CONFIRMAR_UN_DATO.replace("#", "?tablero=tablero%3Avida#")}"`));
  const vida = await lista({ tablero: "tablero:vida" });
  assert.ok(vida.cuerpo.includes('data-dato="gasto_fijo|Renta prueba|monto"'));
  assert.ok(!vida.cuerpo.includes('data-dato="prestamo|'), "sólo los datos que ese panel usa");
  assert.match(vida.cuerpo, /En «Gastos fijos del mes»: <b>\d+<\/b> por verificar/, "las cifras dicen su alcance");
  const raro = await lista({ tablero: "tablero:inventado" });
  assert.match(raro.cuerpo, /No existe un panel llamado «tablero:inventado»/);
  assert.ok(raro.cuerpo.includes('data-dato="prestamo|Presta uno|monto"'), "y se muestran TODOS");
});

test("§H-3 · el CAJÓN de lo que ningún panel usa: su renglón con conteo, y su filtro trae exactamente esos", async () => {
  const r = await lista();
  assert.match(r.cuerpo, /<span class="hx-n mudo">\d+<\/span><span><a href="\/registro\?tablero=\(sin%20tablero\)#confirmar-un-dato"><span title="\(sin tablero\)">Ningún panel lo usa<\/span>/);
  const cajon = await lista({ tablero: "(sin tablero)" });
  assert.ok(cajon.cuerpo.includes('data-dato="evento|Viaje prueba|deadline"'), "el compromiso con fecha no lo usa ningún panel");
  assert.ok(!cajon.cuerpo.includes('data-dato="gasto_fijo|'), "y los que sí sostienen un panel no salen ahí");
});

test("§H-4 · la leyenda de los cuatro estados va siempre, con glifo, palabra y glosa", async () => {
  const html = (await lista()).cuerpo;
  for (const [g, p] of [["✓", "verificado"], ["⏰", "vencido"], ["~", "sólo declarado"], ["·", "nunca verificado"]]) {
    assert.ok(html.includes(`${g} ${p}</span> — `), `${g} ${p}`);
  }
});

test("§H-5 · los datos van agrupados por cosa, y cada formulario lleva la IDENTIDAD entera, jamás el número", async () => {
  const html = (await lista()).cuerpo;
  assert.match(html, /<h3>Presta uno <span class="meta">· Préstamo · \d+ datos<\/span><\/h3>/);
  const f = formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta uno", campo: "tasa" });
  assert.deepEqual(Object.keys(f.ocultos).sort(), ["campo", "entidad", "etiqueta", "tablero", "via"]);
  assert.equal(f.ocultos.via, "teclear");
});

test("§H-6 · ordenados por la marca más vieja primero (el criterio se dice)", async () => {
  const html = (await lista()).cuerpo;
  assert.match(html, /ordenados por la marca más vieja primero/);
  // La tarjeta con su saldo vencido (marcado hace 60 días) va antes que los que nunca se marcaron.
  assert.ok(html.indexOf('data-dato="tarjeta|Tarjeta suelta|saldo"') < html.indexOf('data-dato="prestamo|Presta uno|monto"'));
});

test("§H-7 · la marca vieja dice su papel, su fecha y su edad, y su riel la dibuja", async () => {
  const html = (await lista()).cuerpo;
  const dato = html.slice(html.indexOf('data-dato="tarjeta|Tarjeta suelta|saldo"'));
  assert.match(dato, /⏰ vencido/);
  assert.match(dato, /papel: Estado de cuenta · marcado el 10 ago · hace 60 días · caduca a los 35 días/);
  assert.match(dato, /<div class="hx-vida pasado"><i style="width:100%"><\/i><span[^>]*>hoy · 60 días · caducó a los 35<\/span>/);
});

test("§H-8 · un dato que decrece solo dice su cuenta regresiva, y AGOTADO lleva su sello", async () => {
  // Un verificado no es un hueco: el plazo agotado sale en la zona de verificados con su clase.
  const html = (await lista()).cuerpo;
  assert.match(html, /cuenta regresiva — AGOTADO/);
});

test("§H-9 · lo que hay guardado cuando no sirve (un límite en CERO) se dice junto a la vía", async () => {
  mantener("set-tarjeta", "--etiqueta", "Tarjeta cero", "--saldo", "10.00", "--limite", "0", "--institucion", "bancoausente");
  const html = (await lista()).cuerpo;
  const dato = html.slice(html.indexOf('data-dato="tarjeta|Tarjeta cero|limite"'));
  assert.match(dato, /falta el valor: escríbelo[\s\S]*?lo que hay guardado — LIMITE-EN-CERO/);
});

test("§H-10 · por qué se pide y qué paneles sostiene (o «Ningún panel lo usa»), con nombres", async () => {
  const html = (await lista()).cuerpo;
  const dato = html.slice(html.indexOf('data-dato="prestamo|Presta uno|tasa"'), html.indexOf("</form>", html.indexOf('data-dato="prestamo|Presta uno|tasa"')));
  assert.match(dato, /sin él, el plan no sabe en qué lugar del orden de pago va/);
  assert.match(dato, /<li><span title="tablero:prestamos">Préstamos<\/span><\/li>/);
  const ev = html.slice(html.indexOf('data-dato="evento|Viaje prueba|deadline"'));
  assert.match(ev, /<li title="\(sin tablero\)">Ningún panel lo usa<\/li>/);
});

// ── cerrar: ATESTIGUAR · TECLEAR · SEÑALAR, cada uno SIMULADO antes de guardar ─────────────────

test("§H-11 · ATESTIGUAR: el valor se VE, no hay campo para reteclearlo, y se escribe SÓLO la marca", async () => {
  const html = (await lista()).cuerpo;
  const dato = html.slice(html.indexOf('data-dato="gasto_fijo|Renta prueba|monto"'));
  assert.match(dato, /<p class="hx-valor">\$8888\.88<\/p>/);
  const f = formDe(html, RUTAS.huecosSimular, { entidad: "gasto_fijo", etiqueta: "Renta prueba", campo: "monto" });
  assert.doesNotMatch(f.dentro, /name="valor"/, "atestiguar no es reteclear");
  const antes = fila(leerGastosFijos, "Renta prueba").monto_centavos;
  const sim = await enviar(f, { fuente: "contrato" });
  assert.equal(sim.codigo, 200);
  // D-R3: monto es POR PAGO, también puede ser anual; el nombre lo dicta su tabla única.
  const nombre = nombreDeCampo("gasto_fijo", "monto");
  assert.ok(sim.cuerpo.includes(`Se escribe SÓLO la marca de «${nombre}» con el papel «Contrato», fechada hoy.`));
  assert.match(sim.cuerpo, /El valor guardado \(\$8888\.88\) no se toca\./);
  assert.deepEqual(marcasDe("gasto_fijo", "Renta prueba"), [], "SIMULAR NO ESCRIBE");
  const ok = await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.equal(ok.codigo, 200);
  assert.ok(ok.cuerpo.includes(`✓ «${nombre}» de Renta prueba: verificado con el papel «Contrato».`));
  assert.equal(fila(leerGastosFijos, "Renta prueba").monto_centavos, antes, "el valor NO se tocó");
  assert.deepEqual(marcasDe("gasto_fijo", "Renta prueba").map((m) => [m.campo, m.fuente, m.verificado_en]), [["monto", "contrato", HOY]]);
});

test("§H-12 · TECLEAR escribe por el MISMO carril que la terminal (set-* con su papel) y el dato se cierra", async () => {
  const html = (await lista()).cuerpo;
  const sim = await enviar(formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta uno", campo: "tasa" }), { valor: "18.51", fuente: "contrato" });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /Se guarda «Interés» = 18\.51, con el papel «Contrato»\./);
  assert.equal(fila(leerPrestamos, "Presta uno").tasa, null, "simular no escribe");
  const ok = await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.equal(String(fila(leerPrestamos, "Presta uno").tasa), "18.51");
  assert.deepEqual(marcasDe("prestamo", "Presta uno").map((m) => [m.campo, m.fuente]), [["tasa", "contrato"]]);
  assert.equal(await datoAbierto("prestamo", "Presta uno", "tasa"), false, "y deja la lista");
  assert.match(ok.cuerpo, /data-dato="prestamo\|Presta uno\|monto"/, "la lista vuelve, releída");
});

test("§H-13 · el papel no tiene default: sin papel, o con uno que ESE dato no admite, no se guarda nada", async () => {
  const html = (await lista()).cuerpo;
  const f = formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta dos", campo: "tasa" });
  assert.match(f.dentro, /<option value="">— elige \(no hay uno por defecto\) —<\/option>/);
  const sin = await enviar(f, { valor: "10" });
  assert.equal(sin.codigo, 400);
  assert.match(sin.cuerpo, /✗ no se guarda<\/span> — falta decir de dónde salió el valor/);
  assert.match(sin.cuerpo, /name="valor"[^>]*value="10"/, "lo tecleado no se pierde");
  const ajeno = await enviar(f, { valor: "10", fuente: "recibo-nomina" });
  assert.match(ajeno.cuerpo, /esa fuente no puede confirmar ese campo/);
  assert.equal(fila(leerPrestamos, "Presta dos").tasa, null, "nada se escribió");
  // La tarjeta también admite la app bancaria: hay que elegir, nunca se oculta un default.
  const bancaria = formDe(html, RUTAS.huecosSimular, { entidad: "tarjeta", etiqueta: "Tarjeta suelta", campo: "saldo" });
  assert.equal(bancaria.ocultos.fuente, undefined);
  assert.match(bancaria.dentro, /<option value="portal"[^>]*>App o portal del banco<\/option>/);
  assert.doesNotMatch(bancaria.dentro, /<option[^>]* selected/);
});

test("§H-14 · «De memoria» registra y NO verifica: la simulación y el acuse lo DICEN, y el dato sigue abierto", async () => {
  const html = (await lista()).cuerpo;
  const f = formDe(html, RUTAS.huecosSimular, { entidad: "evento", etiqueta: "Viaje prueba", campo: "deadline" });
  assert.match(f.dentro, /De memoria — se registra y NO lo verifica/);
  const sim = await enviar(f, { fuente: "declarado" });
  assert.match(sim.cuerpo, /«De memoria» lo registra y NO lo verifica: el dato seguiría por verificar\./);
  const ok = await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.match(ok.cuerpo, /guardado con el papel «De memoria», que lo registra y no lo verifica/);
  assert.match(ok.cuerpo, /Ese dato <b>sigue por verificar<\/b>/);
  assert.equal(await datoAbierto("evento", "Viaje prueba", "deadline"), true);
});

test("§H-15 · un CAT sin su letra chica NO llega al carril: se niega en la simulación", async () => {
  const pedido = { entidad: "tarjeta", etiqueta: "Tarjeta doc", campo: "cat", via: "señalar", archivo: DOC, indice: "1", emisor: "bancoinventado", huella: huellaDeArchivo(DOC).huella, tablero: "" };
  const r = await pedir("POST", RUTAS.huecosSimular, { cuerpo: pedido, ejecutar: async () => { throw new Error("no debería ejecutarse"); } });
  assert.equal(r.codigo, 400);
  assert.match(r.cuerpo, /este campo no se puede escribir solo: falta el dato que lo acompaña/);
  // Y la lista lo anuncia ANTES, con su nombre.
  assert.match((await lista()).cuerpo, /en el mismo acto va también «Lo que dice el banco junto al CAT»/);
});

test("§H-16 · SEÑALAR, paso 1: los PDFs de su carpeta (el último marcado); sin carpeta, el motivo y su PUERTA", async () => {
  const html = (await lista()).cuerpo;
  const doc = await enviar(formDe(html, RUTAS.huecosDocumento, { entidad: "tarjeta", etiqueta: "Tarjeta doc", campo: "tasa" }));
  assert.equal(doc.codigo, 200);
  assert.match(doc.cuerpo, /¿En qué estado de cuenta\?/);
  assert.match(doc.cuerpo, /<input type="radio" name="archivo" value="[^"]+2026-07-inventado\.pdf" checked><span>2026-07-inventado\.pdf<\/span>/);
  const suelta = await enviar(formDe(html, RUTAS.huecosDocumento, { entidad: "tarjeta", etiqueta: "Tarjeta suelta", campo: "tasa" }));
  assert.match(suelta.cuerpo, /no encuentro la carpeta de estados de cuenta de su banco/);
  const ficha = formDe(suelta.cuerpo, RUTAS.registroFicha);
  assert.deepEqual(ficha.ocultos, { entidad: "tarjeta", modo: "editar", etiqueta: "Tarjeta suelta", campo: "institucion" }, "la puerta es su ficha");
});

test("§H-17 · SEÑALAR, paso 2 y 3: los renglones del documento con su HUELLA oculta; elegir, simular y guardar escribe lo que se VIO", async () => {
  const html = (await lista()).cuerpo;
  const doc = await enviar(formDe(html, RUTAS.huecosDocumento, { entidad: "tarjeta", etiqueta: "Tarjeta doc", campo: "tasa" }));
  const fdoc = formDe(doc.cuerpo, RUTAS.huecosCandidatos);
  const cand = await enviar(fdoc, { archivo: DOC });
  assert.equal(cand.codigo, 200, cand.cuerpo);
  const f = formDe(cand.cuerpo, RUTAS.huecosSimular);
  assert.equal(f.ocultos.huella, huellaDeArchivo(DOC).huella, "la huella de ESE documento viaja oculta");
  assert.match(cand.cuerpo, /<input type="radio" name="indice" value="1"><span><b>45\.50%<\/b>/);
  assert.match(cand.cuerpo, /name="emisor"[^>]*value="bancoinventado"/, "el banco viene sugerido y se puede editar");
  const sim = await enviar(f, { indice: "1" });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /el renglón que elegiste \(45\.50%\)/);
  assert.equal(fila(leerTarjetas, "Tarjeta doc").tasa, null, "simular no escribe");
  await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.equal(String(fila(leerTarjetas, "Tarjeta doc").tasa), "45.5", "el valor que el capitán VIO es el que quedó");
  assert.equal(await datoAbierto("tarjeta", "Tarjeta doc", "tasa"), false);
});

test("§H-18 · el documento CAMBIA entre simular y guardar ⇒ 409 documento-cambio, y el ledger no se toca", async () => {
  mantener("set-tarjeta", "--etiqueta", "Tarjeta doc2", "--saldo", "100.00", "--institucion", "bancoinventado");
  const respaldo = join(TMP, "respaldo.pdf");
  copyFileSync(DOC, respaldo);
  try {
    const pedido = { entidad: "tarjeta", etiqueta: "Tarjeta doc2", campo: "tasa", via: "señalar", archivo: DOC, indice: "1", emisor: "bancoinventado", huella: huellaDeArchivo(DOC).huella, tablero: "" };
    const sim = await pedir("POST", RUTAS.huecosSimular, { cuerpo: pedido });
    assert.equal(sim.codigo, 200, sim.cuerpo);
    copyFileSync(ALTERNO, DOC);
    const r = await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /el documento cambió desde que elegiste/);
    assert.equal(fila(leerTarjetas, "Tarjeta doc2").tasa, null, "nada se escribió");
  } finally { copyFileSync(respaldo, DOC); }
});

test("§H-19 · sin la huella del documento no se escribe: la ausencia es el default inseguro", async () => {
  const pedido = { entidad: "tarjeta", etiqueta: "Tarjeta doc2", campo: "tasa", via: "señalar", archivo: DOC, indice: "1", emisor: "bancoinventado", tablero: "" };
  const r = await pedir("POST", RUTAS.huecosSimular, { cuerpo: pedido });
  assert.match(r.cuerpo, /falta la huella del documento/);
});

test("§H-20 · una pantalla VIEJA (un dato ya cerrado, o que cambió de camino) recibe 409 nombrado, jamás el cierre de otro", async () => {
  const cerrado = await pedir("POST", RUTAS.huecosSimular, { cuerpo: { entidad: "prestamo", etiqueta: "Presta uno", campo: "tasa", via: "teclear", valor: "1", fuente: "contrato" } });
  assert.equal(cerrado.codigo, 409);
  assert.match(cerrado.cuerpo, /data-hueco="hueco-no-esta-abierto"/);
  const via = await pedir("POST", RUTAS.huecosSimular, { cuerpo: { entidad: "prestamo", etiqueta: "Presta dos", campo: "monto", via: "teclear", valor: "1", fuente: "contrato" } });
  assert.equal(via.codigo, 409);
  assert.match(via.cuerpo, /data-hueco="via-cambio"/);
});

test("§H-21 · guardar sin la simulación que se vio (otro token, o el libro cambió en el medio) ⇒ simulacion-caducada, nada escrito", async () => {
  const html = (await lista()).cuerpo;
  const sim = await enviar(formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta dos", campo: "tasa" }), { valor: "22", fuente: "contrato" });
  const g = formDe(sim.cuerpo, RUTAS.huecosGuardar);
  const falso = await enviar(g, { token: "0".repeat(64) });
  assert.equal(falso.codigo, 409);
  assert.match(falso.cuerpo, /data-hueco="simulacion-caducada"/);
  // El libro cambia entre simular y guardar: otra cosa se escribe por la terminal.
  mantener("set-gasto-fijo", "--etiqueta", "Agua prueba", "--monto", "100.00");
  const viejo = await enviar(g);
  assert.equal(viejo.codigo, 409);
  assert.equal(fila(leerPrestamos, "Presta dos").tasa, null, "nada se escribió");
  const sinToken = await enviar(g, { token: "" });
  assert.equal(sinToken.codigo, 400);
});

test("§H-22 · el acuse MIDE antes/después releyendo el ledger, no lo simula", async () => {
  const html = (await lista()).cuerpo;
  const sim = await enviar(formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta dos", campo: "tasa" }), { valor: "22", fuente: "contrato" });
  const antes = Number(sim.cuerpo.match(/<td>datos verificados<\/td><td class="num">(\d+) de/)[1]);
  const ok = await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.match(ok.cuerpo, new RegExp(`verificados: ${antes} → <b>${antes + 1}</b>`));
});

test("§H-23 · el cero tiene varias caras: sin modelo, panel sin datos, panel confiable", async () => {
  const sinDatos = await lista({ tablero: "tablero:patrimonio" });
  assert.match(sinDatos.cuerpo, /⊘ sin datos: tu registro todavía no tiene ninguna de las cosas que «Lo que tienes en cuentas» necesita/);
  const vacio = mkdtempSync(join(tmpdir(), "app-huecos-vacio-"));
  try {
    const db = join(vacio, "l.sqlite");
    execFileSync(process.execPath, [MANTENIMIENTO, "set-gasto-fijo", "--etiqueta", "X", "--monto", "1", "--db", db, "--store", join(vacio, "s.jsonl")], { cwd: RAIZ, stdio: "ignore" });
    const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: { tablero: "tablero:deuda-tarjetas" }, cuerpo: {}, ctx: { ...ctx(), rutas: { ...ctx().rutas, db } } });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /⊘ sin datos/);
  } finally { rmSync(vacio, { recursive: true, force: true }); }
});

test("§H-24 · lo verificado va PLEGADO con su conteo y su alcance", async () => {
  const html = (await lista()).cuerpo;
  assert.match(html, /<details class="caja"><summary>\d+ dato\(s\) ya verificado\(s\)<\/summary>/);
  assert.match((await lista({ tablero: "tablero:vida" })).cuerpo, /<summary>\d+ dato\(s\) ya verificado\(s\) en «Gastos fijos del mes»<\/summary>/);
});

test("§H-25 · lo dado de baja se DICE, con su fecha y su motivo", async () => {
  mantener("set-prestamo", "--etiqueta", "Presta baja", "--monto", "10.00");
  execFileSync(process.execPath, [MANTENIMIENTO, "retirar", "--entidad", "prestamo", "--etiqueta", "Presta baja", "--motivo", "liquidado", "--db", DB, "--store", STORE], { cwd: RAIZ, stdio: "ignore" });
  const html = (await lista()).cuerpo;
  assert.match(html, /<h3>Dadas de baja<\/h3>[\s\S]*Presta baja · Préstamo — retirada el [^·]+ · motivo: liquidado/);
});

test("§H-26 · las cifras de arriba dicen su alcance: tus deudas, todo tu registro y el panel puesto", async () => {
  const html = (await lista()).cuerpo;
  assert.match(html, /De tus deudas \(tarjetas y préstamos\): <b>\d+<\/b> de <b>\d+<\/b> datos verificados/);
  assert.match(html, /De todo tu registro: <b>\d+<\/b> de <b>\d+<\/b> · <b>\d+<\/b> por verificar/);
});

// ── la voz y la identidad de la app ─────────────────────────────────────────────────────────────

test("§H-27 · la pantalla habla como una persona: en tú y sin ids de panel, cosa, dato ni papel", async () => {
  const paginas = [(await lista()).cuerpo, (await lista({ tablero: "tablero:vida" })).cuerpo];
  const html = paginas[0];
  paginas.push((await enviar(formDe(html, RUTAS.huecosSimular, { entidad: "prestamo", etiqueta: "Presta dos", campo: "monto" }), { fuente: "contrato" })).cuerpo);
  const VOSEO = /\b(recargá|volvé|elegí|marcá|cerralo|confirmalo|escribilo|elegilo|tocá|encendé|abrila|vos|sabés|podés|tenés|teclealo|mirá|corré|dejalo|arreglá|reabrí|entrá|debés)\b/i;
  const ID = /\b(tablero:[a-z-]+|pagos:[a-z]+|estrategia-deuda:[a-z-]+|calendario-pagos|cortes-de-pago|gasto_fijo|pago_minimo|estado-de-cuenta)\b/;
  for (const p of paginas) {
    const l = leido(p);
    assert.doesNotMatch(l, VOSEO, "voseo en lo que se lee");
    assert.doesNotMatch(l, ID, "un id en lo que se lee");
    assert.doesNotMatch(p.replace(ETIQUETAS_DE_APP, ""), /<script|<link|\ssrc=|url\(/, "nada de afuera, cero JavaScript");
  }
});

test("§H-28 · la página viste la identidad de la app: su cabeza (portada · Tu registro · apagar) y sus tokens", async () => {
  const html = (await lista()).cuerpo;
  assert.match(html, /<a class="marca" href="\/" title="a la portada">finco<\/a>/);
  assert.match(html, /<a class="destino" href="\/registro" aria-current="page"><svg[\s\S]*?<\/svg><span>Tu registro<\/span><\/a>/);
  assert.match(html, /<form method="post" action="\/apagar">/, "se apaga desde la pantalla, como antes");
  assert.match(html, /--t-acento/, "los colores del diseño (TOKENS_DE_COLOR)");
});

test("§H-29 · se entra por la puesta a punto y desde el tablero, con un enlace (no con un comando)", async () => {
  // I2 (recibo 0385): la portada ya no la ofrece como decisión de entrada; lleva a la puesta a punto.
  const portada = await pedir("GET", RUTAS.portada);
  assert.doesNotMatch(portada.cuerpo, /<a href="\/huecos">/);
  assert.match(portada.cuerpo, /<a href="\/registro"><span class="por-que">Puesta a punto/);
  assert.doesNotMatch(portada.cuerpo, /ops\/huecos\.sh/);
  const tablero = await pedir("GET", RUTAS.tablero, { raiz: TMP });
  assert.equal(tablero.codigo, 200, tablero.cuerpo.slice(0, 400));
  // I10: el chip abre el pendiente I1. «Salud de tus datos» ya no es pantalla (FIC-48 pregunta 2): /salud lleva a Tu registro.
  assert.match(tablero.cuerpo, /<form method="post" action="\/registro">[^]*?name="pendiente" value="p-[a-f0-9]{64}"><button type="submit"><b class="n">\d+<\/b><span class="t">de \d+ campos del registro sin verificar →<\/span>/);
  const salud = await pedir("GET", RUTAS.salud, { raiz: TMP });
  assert.equal(salud.codigo, 303);
  assert.equal(salud.cabeceras.location, RUTAS.registro);
  assert.doesNotMatch(tablero.cuerpo, /ops\/huecos\.sh/);
});

// ── lo que medía `huecos-app.test.mjs` (el servidor retirado) y ahora se mide acá ──────────────

test("§H-30 · cerrar por la app deja EXACTAMENTE lo mismo que cerrar con ops/verificar.sh", async () => {
  mantener("set-prestamo", "--etiqueta", "Gemelo guion", "--monto", "5000.00");
  mantener("set-prestamo", "--etiqueta", "Gemelo app", "--monto", "5000.00");
  const n = actoHuecos.ver({ db: DB }, { hoy: HOY }).modelo.huecos.find((h) => h.etiqueta === "Gemelo guion" && h.campo === "tasa").n;
  execFileSync("sh", [join(RAIZ, "ops", "verificar.sh"), String(n), "18.51"], {
    cwd: RAIZ, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], input: "1\ns\n", env: { ...process.env, FC_DB: DB, FC_STORE: STORE },
  });
  const sim = await pedir("POST", RUTAS.huecosSimular, { cuerpo: { entidad: "prestamo", etiqueta: "Gemelo app", campo: "tasa", via: "teclear", valor: "18.51", fuente: "contrato", tablero: "" } });
  await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar));
  assert.equal(fila(leerPrestamos, "Gemelo app").tasa, fila(leerPrestamos, "Gemelo guion").tasa);
  assert.ok(fila(leerPrestamos, "Gemelo app").tasa != null);
  assert.deepEqual(marcasDe("prestamo", "Gemelo app").map((m) => [m.campo, m.fuente, m.verificado_en]),
    marcasDe("prestamo", "Gemelo guion").map((m) => [m.campo, m.fuente, m.verificado_en]), "la MARCA es idéntica por los dos caminos");
});

test("§H-31 · un archivo que la pantalla NO ofreció jamás llega al extractor (ni uno ilegible)", async () => {
  let llamado = false;
  const ejecutar = async () => { llamado = true; return { ok: true, salida: "" }; };
  const base = { entidad: "tarjeta", etiqueta: "Tarjeta doc2", campo: "tasa", via: "señalar", tablero: "" };
  const fuera = await pedir("POST", RUTAS.huecosCandidatos, { cuerpo: { ...base, archivo: join(RAIZ, "AGENTS.md") }, ejecutar });
  assert.match(fuera.cuerpo, /data-hueco="archivo-fuera-de-la-carpeta"/);
  assert.equal(llamado, false, "el extractor no se llamó");
  const ilegible = await pedir("POST", RUTAS.huecosSimular, { cuerpo: { ...base, archivo: join(TMP, "no-existe.pdf"), indice: "1", emisor: "bancoinventado", huella: "a".repeat(64) } });
  assert.match(ilegible.cuerpo, /no se pudo leer ese archivo para medir su huella/);
});

test("§H-32 · el supuesto tecleado del CAT llega al comando REAL de `señalar` (y no otra puerta)", async () => {
  let args = null;
  const pedido = { entidad: "tarjeta", etiqueta: "Tarjeta doc2", campo: "cat", via: "señalar", archivo: DOC, indice: "1", emisor: "bancoinventado", huella: huellaDeArchivo(DOC).huella, acompanante: "sin IVA, al corte de agosto", tablero: "" };
  const sim = await pedir("POST", RUTAS.huecosSimular, { cuerpo: pedido });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  await enviar(formDe(sim.cuerpo, RUTAS.huecosGuardar), {}, { ejecutar: async (a) => { args = a; return { ok: true, salida: "" }; } });
  const i = args.indexOf("--acompanante");
  assert.equal(args[i + 1], "sin IVA, al corte de agosto");
  assert.match(args[0], /señalar\.mjs$/);
});

test("§H-33 · ops/verificar.sh y la pantalla escriben por los MISMOS CLI: una sola puerta de escritura", () => {
  const guion = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8");
  assert.match(guion, /verificador marcar \\/, "atestiguar → verificar marcar");
  assert.match(guion, /mantenimiento "\$SUB" \\/, "teclear → onboarding-mantenimiento set-*");
  const receptor = readFileSync(join(RAIZ, "scripts", "lib", "verificar-receptor.mjs"), "utf8");
  assert.match(receptor, /const CLI_DE_PASO = \{ marcar: CLI_VERIFICAR, escribir: CLI_MANTENIMIENTO, senalar: CLI_SENALAR \};/);
});

// ── FIC-48 pregunta 3 = juntar: «Los Huecos» deja de ser pantalla y vive en Tu registro (FIC-100) ──────────────────

test("§H-34 · GET /huecos da 303 a Tu registro y conserva el panel como filtro del paso; ya no es destino de entrada", async () => {
  const sin = await pedir("GET", RUTAS.huecos);
  assert.equal(sin.codigo, 303);
  assert.equal(sin.cabeceras.location, "/registro#confirmar-un-dato");
  const con = await pedir("GET", RUTAS.huecos, { consulta: { tablero: "tablero:vida" } });
  assert.equal(con.cabeceras.location, "/registro?tablero=tablero%3Avida#confirmar-un-dato");
  assert.ok(!RUTAS_DE_ENTRADA.includes(RUTAS.huecos));
  assert.equal((await pedir("POST", RUTAS.huecos)).codigo, 405, "una ruta retirada sólo se lee");
});

test("§H-35 · la lista y las tres vías están en Tu registro, y la página no dice «Los Huecos»", async () => {
  const r = await lista();
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /<div id="confirmar-un-dato">[\s\S]*Confirmar un dato/);
  assert.match(r.cuerpo, /<details class="pap-filtro pap-confianza" id="confianza"><summary>¿En qué puedo confiar hoy\?<\/summary>/, "el resumen de confianza va plegado dentro de la puesta a punto");
  for (const via of ["atestiguar", "teclear", "señalar"]) assert.ok(r.cuerpo.includes(`name="via" value="${via}"`), `la vía ${via} se ofrece en la misma página`);
  assert.doesNotMatch(leido(r.cuerpo), /Los Huecos/);
  mantener("set-gasto-fijo", "--etiqueta", "Gas prueba", "--monto", "321.00");
  const filtrada = await lista({ tablero: "tablero:vida" });
  assert.match(filtrada.cuerpo, /<details class="pap-filtro pap-confianza" id="confianza" open>/, "el panel filtrado deja el resumen abierto");
  assert.ok(filtrada.cuerpo.includes('data-dato="gasto_fijo|Gas prueba|monto"') && !filtrada.cuerpo.includes('data-dato="prestamo|'));
});

test("§H-36 · los pasos de un dato dicen «Confirmar un dato», vuelven a Tu registro con su panel y no nombran Los Huecos", async () => {
  mantener("set-gasto-fijo", "--etiqueta", "Agua prueba", "--monto", "222.00");
  const html = (await lista({ tablero: "tablero:vida" })).cuerpo;
  const sim = await enviar(formDe(html, RUTAS.huecosSimular, { entidad: "gasto_fijo", etiqueta: "Agua prueba", campo: "monto" }), { valor: "9000", fuente: "contrato" });
  assert.equal(sim.codigo, 200);
  assert.match(sim.cuerpo, /<title>finco · confirmar un dato<\/title>/);
  assert.ok(sim.cuerpo.includes('href="/registro?tablero=tablero%3Avida#confirmar-un-dato"'), "volver conserva el panel");
  assert.doesNotMatch(leido(sim.cuerpo), /Los Huecos/);
  assert.deepEqual(validarEstado({ version: 1, pagina: "huecos", huecos: [], paso: "lista", tablero: "", hueco: null }), ["huecos:paso-desconocido:lista"], "la lista ya no es un paso de la página");
});

test("§H-37 · I10 (recibo 0416): lo que no tiene ficha (gasto fijo, ingreso) se responde y se GUARDA en el mismo paso, sin redirigir en bucle", async () => {
  mantener("set-ingreso", "--etiqueta", "Sueldo prueba", "--modalidad", "observado", "--neto", "1000");
  mantener("set-gasto-fijo", "--etiqueta", "Luz sin ficha", "--monto", "111.00");
  const pagina = await lista();
  assert.equal(pagina.codigo, 200, "Tu registro se sirve, no se redirige");
  const sinFicha = formularios(pagina.cuerpo).filter((x) => x.action === RUTAS.huecosSimular && !ENTIDADES_DE_FICHA.includes(x.ocultos.entidad));
  const sujetos = new Set(sinFicha.map((x) => `${x.ocultos.entidad}|${x.ocultos.etiqueta}`));
  for (const esperado of ["gasto_fijo|Luz sin ficha", "ingreso|Sueldo prueba"]) assert.ok(sujetos.has(esperado), `${esperado}: su formulario está en la misma página`);
  // El enlace de la puesta a punto es un ancla de ESTA página (la que acabamos de servir), jamás una ruta que rebota. (Un seguro creado con `set-seguro` no sale como hueco en este hogar sintético, así que no se cubre aquí.)
  assert.match(pagina.cuerpo, /<a class="pap-ir[^"]*" href="\/registro#confirmar-un-dato">Confirmar un dato<\/a>/);
  assert.ok(pagina.cuerpo.includes('id="confirmar-un-dato"'));
  for (const esperado of ["gasto_fijo|Luz sin ficha", "ingreso|Sueldo prueba"]) {
    const f = sinFicha.find((x) => `${x.ocultos.entidad}|${x.ocultos.etiqueta}` === esperado);
    const papel = [...f.dentro.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]).find((v) => v !== "");
    assert.ok(papel, `${esperado}: ofrece algún papel`);
    const sim = await enviar(f, f.ocultos.via === "teclear" ? { valor: "10", fuente: papel, acompanante: "" } : { fuente: papel, acompanante: "" });
    assert.ok(!sim.cabeceras?.location, `${esperado}: responder no redirige`);
    assert.equal(sim.codigo, 200, `${esperado}: la simulación se acepta`);
    const guardar = formularios(sim.cuerpo).find((x) => x.action === RUTAS.huecosGuardar);
    assert.ok(guardar, `${esperado}: la simulación ofrece guardar`);
    const g = await enviar(guardar);
    assert.equal(g.codigo, 200, `${esperado}: guardar responde en el mismo paso`);
    assert.ok(!g.cabeceras?.location, `${esperado}: guardar tampoco redirige`);
    const sigue = formularios((await lista()).cuerpo).some((x) => x.action === RUTAS.huecosSimular && x.ocultos.entidad === f.ocultos.entidad && x.ocultos.etiqueta === f.ocultos.etiqueta && x.ocultos.campo === f.ocultos.campo);
    assert.equal(sigue, false, `${esperado}: el dato quedó cerrado`);
  }
});

test("§H-38 · si los datos por confirmar no se pueden leer, la página de Tu registro conserva el paso y lo DICE: no confunde «no se pudo leer» con «no falta nada»", async () => {
  const { leerRegistro, estadoDeRegistro } = await import("./app-local/rutas/registro.mjs");
  const { paginaRegistro } = await import("./app-local/pantallas/registro.mjs");
  const r = leerRegistro(ctx(), "2026-06-15");
  assert.ok(r.v, "el registro se lee");
  // `ver` falla pero `leer` no: el estado real de Tu registro con la lectura de huecos rota.
  const v = Object.create(r.v, { huecosEst: { value: { ok: false, motivo: "huecos-ilegible" } } });
  const e = estadoDeRegistro(v, {});
  assert.equal(e.confirmar.lista, null);
  assert.equal(e.confirmar.motivo, "huecos-ilegible");
  assert.deepEqual(validarEstado(e).filter((x) => x.startsWith("huecos:")), []);
  const html = paginaRegistro(e);
  const paso = html.slice(html.indexOf('id="confirmar-un-dato"'));
  assert.ok(html.includes('id="confirmar-un-dato"'), "el paso no desaparece");
  assert.match(paso, /No se pudieron leer tus datos por verificar/);
  assert.match(paso, /No es «no falta nada»/);
  assert.doesNotMatch(html, /Los Huecos/);
  assert.deepEqual(validarEstado({ ...e, confirmar: { tablero: "", lista: null } }).filter((x) => x.startsWith("huecos:")), ["huecos:sin-motivo"]);
});

test("§H-39 · ninguna pantalla de lectura nombra «Los Huecos» (FIC-48 pregunta 3: el nombre sale de las pantallas)", async () => {
  mantener("set-gasto-fijo", "--etiqueta", "Gas prueba", "--monto", "333.00");
  const pantallas = [RUTAS.portada, RUTAS.tablero, RUTAS.registro, RUTAS.ordenarCompras, RUTAS.novedades, RUTAS.semana, RUTAS.estados, RUTAS.presupuesto, RUTAS.pagos];
  for (const ruta of pantallas) {
    const r = await pedir("GET", ruta);
    assert.equal(r.codigo, 200, `${ruta} responde`);
    assert.doesNotMatch(leido(r.cuerpo), /Los Huecos/, `${ruta} dibuja «Los Huecos»`);
  }
});

test("§H-40 · el paso llega con cada cosa CERRADA, y abierta si llega filtrada, es la única o es la que se acaba de guardar (decisión del capitán: plegar por cosa)", async () => {
  mantener("set-gasto-fijo", "--etiqueta", "Plegable uno", "--monto", "10.00");
  mantener("set-prestamo", "--etiqueta", "Plegable prestamo", "--monto", "777.00");
  const grupos = (html) => [...html.matchAll(/<details class="caja hx-grupo"( open)?><summary><h3>([^<]*)/g)].map((m) => ({ abierto: Boolean(m[1]), nombre: m[2].trim() }));
  const html = (await lista()).cuerpo;
  const sin = grupos(html);
  assert.ok(sin.length >= 2, "hay varias cosas por confirmar");
  assert.deepEqual(sin.filter((g) => g.abierto), [], "sin filtro, todas cerradas");
  const filtrado = grupos((await lista({ tablero: "tablero:vida" })).cuerpo);
  assert.ok(filtrado.length > 0 && filtrado.every((g) => g.abierto), "filtrada, abiertas");
  // La cosa con VARIOS datos sigue por confirmar tras guardar uno: llega abierta; las demás, cerradas.
  const delPrestamo = formularios(html).filter((x) => x.action === RUTAS.huecosSimular && x.ocultos.etiqueta === "Plegable prestamo");
  assert.ok(delPrestamo.length >= 2, `el préstamo tiene varios datos por confirmar (${delPrestamo.length})`);
  const tasa = delPrestamo.find((x) => x.ocultos.campo === "tasa");
  assert.ok(tasa, "su tasa se puede teclear");
  const sim = await enviar(tasa, { valor: "12", fuente: "contrato", acompanante: "" });
  assert.equal(sim.codigo, 200, "la simulación se acepta");
  const g = await enviar(formularios(sim.cuerpo).find((x) => x.action === RUTAS.huecosGuardar));
  assert.equal(g.codigo, 200);
  const tras = grupos(g.cuerpo);
  const suyo = tras.filter((x) => x.nombre === "Plegable prestamo");
  assert.equal(suyo.length, 1, "la cosa guardada sigue con datos por confirmar");
  assert.equal(suyo[0].abierto, true, "y llega abierta");
  assert.deepEqual(tras.filter((x) => x.nombre !== "Plegable prestamo" && x.abierto), [], "las demás siguen cerradas");
});

test("§H-41 · si es la ÚNICA cosa por confirmar, llega abierta", async () => {
  const dir = mkdtempSync(join(tmpdir(), "huecos-unica-"));
  try {
    const db = join(dir, "l.sqlite"), store = join(dir, "s.jsonl");
    execFileSync(process.execPath, [MANTENIMIENTO, "set-gasto-fijo", "--etiqueta", "Unica cosa", "--monto", "5.00", "--db", db, "--store", store], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: {}, cuerpo: {}, ctx: { ...ctx(), rutas: { ...ctx().rutas, db, sesiones: store } } });
    assert.equal(r.codigo, 200);
    const g = [...r.cuerpo.matchAll(/<details class="caja hx-grupo"( open)?><summary><h3>([^<]*)/g)].map((m) => ({ abierto: Boolean(m[1]), nombre: m[2].trim() }));
    assert.deepEqual(g, [{ abierto: true, nombre: "Unica cosa" }]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// The ask: opening /registro#confirmar-un-dato stops with the heading «Confirmar un dato» visible below the fixed top bar,
// on the Mac and on the phone. The invented household of tests/fixtures/tablero-hogar makes the page long enough for the
// browser to bring the step to the window's top edge.
test("§H-42 · /registro#confirmar-un-dato stops with the heading «Confirmar un dato» below the fixed bar, in the Mac window and on the phone", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "huecos-barra-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
    const rutas = { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") };
    const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: {}, cuerpo: {}, ctx: { rutas, raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY_TABLERO, apagar() {} } });
    assert.equal(r.codigo, 200);
    const [ruta, ancla] = PASO_CONFIRMAR_UN_DATO.split("#");
    assert.equal(ruta, RUTAS.registro);
    await assertStopsBelowTheBar(t, { dir, page: r.cuerpo, fragment: ancla, nameSelector: "h2" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
