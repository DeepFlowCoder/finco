// «Por decidir» (encargo del capitán: tarjetas arriba del Tablero del hogar, RS6 cambiada). Todo sintético:
// el hogar de `tests/fixtures/tablero-hogar` en un temporal, personas inventadas y un whois falso.
//   · los asuntos son los de `componerAsuntos` (sin juez ni lista nuevos): hasta 3, en su orden, con «Ver todo»;
//   · la tarjeta de una categoría dudosa corre el MISMO acto que la cola de pendientes (token y store iguales);
//   · un token vencido no escribe y la tarjeta vuelve a mostrarse; el segundo «sí» lo exige el plan;
//   · las acciones de la ventana son `finco-ventana:` y no existen para un teléfono;
//   · un rol sin permiso no recibe la tarjeta de acto; sin asuntos no se dibuja el bloque.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, copyFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { componerTarjetas, TOPE_DE_TARJETAS, DIAS_DE_LO_QUE_FALTA } from "./app-local/por-decidir.mjs";
import { bloqueDeDecidir } from "./app-local/pantallas/por-decidir.mjs";
import { semana } from "./acciones/semana.mjs";
import { abiertos } from "./asuntos-cfo.mjs";
import { leerInsumos } from "./app-local/insumos.mjs";
import { reclasificar, filtrosDeCola } from "./acciones/reclasificar.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { armarPlan, aplicarPlan } from "./acciones/comun.mjs";
import { escribirJsonPrivado, shaDeArchivo } from "./acciones/json-privado.mjs";
import { ponerOverride, storeVacio } from "./reclasificacion.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [desescapar(m[1]), desescapar(m[2])]));
const formas = (html) => [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ accion: m[1], campos: ocultos(m[2]), html: m[2] }));
const tarjetas = (html) => [...html.matchAll(/<article class="pd-tarjeta" data-por-decidir-tarjeta[\s\S]*?<\/article>/g)].map((m) => m[0]);
const titulo = (t) => desescapar(/<h3>([\s\S]*?)<\/h3>/.exec(t)[1]);
const bytes = (ruta) => readFileSync(ruta);

async function conHogar(fn, { variante = "completo" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fc-decidir-"));
  const rutas = { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), raiz: dir };
  try {
    await sembrarHogar(rutas.db, { raiz: RAIZ, variante });
    const app = (extra = {}) => {
      const ctx = { rutas, raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {}, ...extra };
      return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
    };
    await fn({ dir, rutas, app });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** La memoria de lo confirmado, sembrada por el acto de la cola (no a mano): dos filas confirmadas nombran a la tercera. */
function confirmarDosPendientes(rutas) {
  const est = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes"));
  const plan = reclasificar.simular(est, est.cola.slice(0, 2).map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
  assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
}

test("el tablero trae hasta 3 tarjetas, las primeras abiertas de componerAsuntos y en su orden, con «Ver todo» y sin contador", async () => {
  await conHogar(({ rutas, app }) => {
    const abiertas = abiertos(semana.ver(rutas, { hoy: HOY, bitacora: join(rutas.raiz, "asesor") }).asuntos);
    assert.ok(abiertas.length > TOPE_DE_TARJETAS, "el hogar de ejemplo tiene más asuntos que el tope");
    const r = app()("GET", RUTAS.tablero);
    assert.equal(r.codigo, 200);
    assert.deepEqual(tarjetas(r.cuerpo).map(titulo), abiertas.slice(0, TOPE_DE_TARJETAS).map((a) => a.titulo));
    assert.match(r.cuerpo, new RegExp(`<a class="k-action" href="${RUTAS.semana}">Ver todo</a>`));
    assert.doesNotMatch(r.cuerpo.slice(r.cuerpo.indexOf("data-por-decidir "), r.cuerpo.indexOf("</section>", r.cuerpo.indexOf("data-por-decidir "))), /\b\d+\s+(?:asuntos|pendientes|por decidir)/i);
    assert.doesNotMatch(r.cuerpo, /<script/);
    assert.deepEqual(juzgarPagina(r.cuerpo), []);
    assert.ok(r.cuerpo.indexOf("data-por-decidir ") < r.cuerpo.indexOf('class="tablero'), "el bloque va arriba del tablero");
  });
});

test("un asunto sin respuesta en botones lleva a su puerta de siempre, sin formulario", async () => {
  await conHogar(({ app }) => {
    const r = app()("GET", RUTAS.tablero);
    const primera = tarjetas(r.cuerpo)[0];
    assert.match(primera, /<a class="k-action" href="\/[^"]+/);
    assert.doesNotMatch(primera, /<form/);
  });
});

test("sin asuntos, sin categoría dudosa y sin fuentes de la ventana no se dibuja el bloque", () => {
  assert.deepEqual(componerTarjetas({ asuntos: [], hoy: HOY, enMac: true }), []);
  assert.deepEqual(componerTarjetas({ asuntos: null, hoy: HOY }), []);
  assert.equal(bloqueDeDecidir([]), "");
});

test("una fuente de asuntos que no se pudo leer (null) no inventa tarjetas ni oculta las otras", () => {
  const t = componerTarjetas({ asuntos: null, version: "v9.9", hoy: HOY, enMac: true });
  assert.deepEqual(t.map((x) => x.fuente), ["version"]);
});

test("el orden de las fuentes: lo de un toque primero (traer tus datos, categoría, versión) y luego los asuntos; un hecho no es tarjeta", () => {
  const asunto = (id, estado) => ({ id, juez: "semanal", estado, titulo: id, destino: "/pagos", boton: "Abrir", nota: null });
  const categoria = { linea_hash: "a".repeat(64), descripcion: "TIENDA", fecha: "2026-09-01", categoria: "gasto.compras", nombre: "Compras" };
  const todo = componerTarjetas({ asuntos: [asunto("x1", "te-espera"), asunto("x2", "hecho"), asunto("x3", "despues")], categoria, version: "v2.0", vacio: true, hoy: HOY, enMac: true, importacion: null });
  assert.deepEqual(todo.map((t) => t.id), ["importar|trae", `categoria|${"a".repeat(64)}`, "version|v2.0"], "el tope corta lo que sobra, no reordena");
  const sinVacio = componerTarjetas({ asuntos: [asunto("x1", "te-espera")], categoria, version: "v2.0", hoy: HOY, enMac: true });
  assert.deepEqual(sinVacio.map((t) => t.fuente), ["categoria", "version", "asunto"]);
  assert.deepEqual(componerTarjetas({ asuntos: [asunto("x1", "te-espera"), asunto("x2", "hecho"), asunto("x3", "despues")], hoy: HOY }).map((t) => t.id), ["x1", "x3"], "sin fuentes extra, los asuntos abiertos en el orden de componerAsuntos");
});

test("«Lo que falta» de una importación sólo se pide mientras es reciente, y un teléfono no ve fuentes de la ventana", () => {
  const importacion = (dias) => ({ importado_en: new Date(Date.parse(`${HOY}T12:00:00Z`) - dias * 86400000).toISOString(), falta: ["Tus teléfonos: el acceso no viaja."] });
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: true, importacion: importacion(1) }).map((t) => t.titulo), ["Lo que falta"]);
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: true, importacion: importacion(DIAS_DE_LO_QUE_FALTA + 1) }), []);
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: false, vacio: true, version: "v2.0", importacion: importacion(1) }), []);
});

test("traer tus datos y la versión nueva son enlaces finco-ventana: y la versión viaja en el enlace", () => {
  const html = bloqueDeDecidir(componerTarjetas({ hoy: HOY, enMac: true, vacio: true, version: "v2.0" }));
  assert.match(html, /href="finco-ventana:importar">Importar una carpeta o un \.zip<\/a>/);
  assert.match(html, /href="finco-ventana:instalar\?v=v2\.0">Actualizar a v2\.0<\/a>/);
  assert.doesNotMatch(html, /<form/);
  assert.deepEqual(juzgarPagina(html), []);
});

test("un hogar vacío abre con «Trae tus datos» y su libro vacío sigue dibujando el tablero", async () => {
  await conHogar(({ app }) => {
    const r = app()("GET", RUTAS.tablero);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.equal(titulo(tarjetas(r.cuerpo)[0]), "Trae tus datos");
    assert.match(r.cuerpo, /href="finco-ventana:importar"/);
  }, { variante: "vacio" });
});

test("la tarjeta de una categoría dudosa sólo sale cuando la memoria nombra la fila, y dice cuál", async () => {
  await conHogar(({ rutas, app }) => {
    assert.doesNotMatch(app()("GET", RUTAS.tablero).cuerpo, /data-fuente="categoria"/);
    confirmarDosPendientes(rutas);
    const r = app()("GET", RUTAS.tablero);
    const t = tarjetas(r.cuerpo).filter((x) => x.includes('data-fuente="categoria"'));
    assert.equal(t.length, 1);
    assert.match(titulo(t[0]), /^¿«DESCRIPCION CENTINELA QZW» es Compras\?$/);
  });
});

test("el botón de la tarjeta simula con el MISMO token que la cola y guarda el MISMO store; no escribe al simular", async () => {
  const store = {};
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const antes = bytes(rutas.store);
    const [acto] = formas(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    assert.deepEqual(Object.keys(acto.campos).sort(), ["categoria", "linea_hash", "tipo"]);
    const sim = p("POST", RUTAS.decidirSimular, acto.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.deepEqual(bytes(rutas.store), antes, "simular no escribe");
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    assert.match(sim.cuerpo, /Antes de guardar/);
    // La misma respuesta por la cola, sobre el mismo libro: el mismo plan.
    const respuesta = { c: "pendientes", [`r.${acto.campos.linea_hash}`]: acto.campos.categoria };
    assert.equal(/name="token" value="([0-9a-f]{64})"/.exec(p("POST", RUTAS.colaSimular, respuesta).cuerpo)[1], guardar.campos.token, "el mismo plan, el mismo token");
    const g = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(g.codigo, 200);
    assert.match(g.cuerpo, /✓ Corrección guardada/);
    assert.doesNotMatch(g.cuerpo, /data-fuente="categoria"/, "ya no queda dudosa");
    store.tarjeta = bytes(rutas.store).toString();
  });
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const f = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes")).cola[0];
    assert.equal(f.sugerencia.categoria, "gasto.compras");
    const respuesta = { c: "pendientes", [`r.${f.linea_hash}`]: f.sugerencia.categoria };
    const token = /name="token" value="([0-9a-f]{64})"/.exec(p("POST", RUTAS.colaSimular, respuesta).cuerpo)[1];
    assert.equal(p("POST", RUTAS.colaGuardar, { ...respuesta, token }).codigo, 200);
    store.cola = bytes(rutas.store).toString();
  });
  assert.equal(store.tarjeta, store.cola, "el mismo override, byte a byte");
});

test("un token vencido no escribe: la tarjeta vuelve a mostrarse con el aviso de simular otra vez", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const [acto] = formas(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    const [guardar] = formas(p("POST", RUTAS.decidirSimular, acto.campos).cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    // Mientras la tarjeta esperaba, otra sesión escribió otra respuesta en el mismo archivo de correcciones.
    const insumos = leerInsumos(rutas, { hoy: HOY }).insumos;
    const otra = ponerOverride(insumos.store ?? storeVacio(), { linea_hash: "f".repeat(64), categoria: "gasto.salud", fecha: HOY });
    escribirJsonPrivado(rutas.store, otra);
    const despues = bytes(rutas.store);
    const r = p("POST", RUTAS.decidirGuardar, { ...guardar.campos, token: "0".repeat(64) });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /Cambió mientras mirabas/);
    assert.ok(formas(r.cuerpo).some((f) => f.accion === RUTAS.decidirSimular), "la tarjeta vuelve a mostrarse, lista para simular de nuevo");
    assert.deepEqual(bytes(rutas.store), despues, "un token vencido no escribe");
  });
});

test("una petición sin tipo conocido o sin token no escribe", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const antes = bytes(rutas.store);
    const campos = formas(p("GET", RUTAS.tablero).cuerpo).find((f) => f.accion === RUTAS.decidirSimular).campos;
    assert.equal(p("POST", RUTAS.decidirSimular, { ...campos, tipo: "borrar-todo" }).codigo, 400);
    assert.equal(p("POST", RUTAS.decidirGuardar, campos).codigo, 400);
    assert.deepEqual(bytes(rutas.store), antes);
  });
});

test("el plan que pide un segundo «sí» lo muestra en la tarjeta y sin él no escribe", async () => {
  await conHogar(({ dir, app }) => {
    const destino = join(dir, "borrar.json");
    writeFileSync(destino, "{\"viejo\":true}\n");
    // Un acto con la forma de los de la tabla: su plan, armado y aplicado por las funciones comunes, lleva el hueco que `aplicarPlan` ya exige.
    const acto = {
      pedido: (c) => ({ cosa: String(c.cosa) }),
      simular: () => armarPlan({ accion: "prueba.borrar", escrituras: [{ ruta: destino, sha_antes: shaDeArchivo(destino), valor: { nuevo: true } }], firma: {}, huecos: [{ clase: "robo", exige: "segundo-si" }], aceptadas: [{}], efecto: {} }),
      aplicar: (plan, e) => aplicarPlan(plan, e),
      id: (c) => `prueba|${c.cosa}`,
      frase: () => "Se borra todo.",
    };
    const p = app({ actosDeTarjeta: { borrar: acto } });
    const sim = p("POST", RUTAS.decidirSimular, { tipo: "borrar", cosa: "x" });
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 400));
    assert.match(sim.cuerpo, /name="segundo_si" value="1" required/);
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const sin = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(sin.codigo, 400);
    assert.match(sin.cuerpo, /segundo «sí»/);
    assert.match(sin.cuerpo, /name="segundo_si"/, "la tarjeta sigue a medias, pidiéndolo");
    assert.equal(readFileSync(destino, "utf8"), "{\"viejo\":true}\n", "sin el segundo «sí» no se escribe");
    const con = p("POST", RUTAS.decidirGuardar, { ...guardar.campos, segundo_si: "1" });
    assert.equal(con.codigo, 200, con.cuerpo.slice(0, 300));
    assert.deepEqual(JSON.parse(readFileSync(destino, "utf8")), { nuevo: true });
  });
});

// ── roles y teléfono ───────────────────────────────────────────────────────────────────────────
const PAREJA = "pareja@ejemplo.invalid";
const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];

async function hogarRemoto(t, rol) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-decidir-hogar-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ });
  confirmarDosPendientes(config.rutas);
  const ahora = new Date(`${HOY}T18:00:00Z`);
  const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login: PAREJA }) });
  guardarPersonas(config.dir, personas(rol));
  abrirEnrolamiento(config.dir, "pareja", "CODIGO-SINT", ahora);
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const entrada = await manejador({ metodo: "POST", ruta: "/entrar", consulta: {}, cuerpo: { codigo: "CODIGO-SINT" }, remoto: "127.0.0.1", cabeceras });
  assert.equal(entrada.codigo, 303);
  cabeceras.cookie = entrada.cabeceras["set-cookie"].split(";")[0];
  return (metodo, ruta, cuerpo = {}) => manejador({ metodo, ruta, consulta: {}, cuerpo, remoto: "127.0.0.1", cabeceras });
}

test("en el teléfono, quien puede responder en botones recibe la tarjeta de acto y quien sólo lee no la recibe", async (t) => {
  const escritura = await (await hogarRemoto(t, "escritura"))("GET", RUTAS.tablero);
  const lectura = await (await hogarRemoto(t, "lectura"))("GET", RUTAS.tablero);
  assert.equal(escritura.codigo, 200);
  assert.equal(lectura.codigo, 200);
  assert.ok(formas(escritura.cuerpo).some((f) => f.accion === RUTAS.decidirSimular), "escritura responde con el botón");
  assert.equal(formas(lectura.cuerpo).length, 0, "lectura no recibe ningún botón de acto");
  assert.doesNotMatch(lectura.cuerpo, /data-fuente="categoria"/, "ni la tarjeta que lo traía");
  assert.ok(tarjetas(lectura.cuerpo).length > 0, "las tarjetas que llevan a una puerta de lectura sí llegan");
  for (const r of [escritura, lectura]) assert.doesNotMatch(r.cuerpo, /finco-ventana:/, "la ventana de la Mac no existe para un teléfono");
});

test("un rol que no puede usar ninguna acción de las tarjetas no recibe el bloque, ni su título ni «Ver todo»", () => {
  const categoria = { linea_hash: "a".repeat(64), descripcion: "TIENDA", fecha: "2026-09-01", categoria: "gasto.compras", nombre: "Compras" };
  const pagina = (tarjetasDelBloque) => `<div class="cabeza">\n</div>\n<main>\n${bloqueDeDecidir(tarjetasDelBloque)}</main>`;
  const juez = (rol) => { const lista = personas(rol); return (m, r, c) => ({ ok: juzgarPermisoHogar({ login: PAREJA, metodo: m, ruta: r, cuerpo: c }, lista).ok, clase: claseDeRuta(m, r, c) }); };
  const solo = componerTarjetas({ hoy: HOY, categoria });
  assert.equal(solo.length, 1);
  const cara = (rol, html) => caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol }, clase: juez(rol) });
  assert.match(cara("escritura", pagina(solo)), /data-por-decidir-tarjeta/);
  const lectura = cara("lectura", pagina(solo));
  assert.doesNotMatch(lectura, /data-por-decidir|Por decidir|Ver todo/);
  // Con una tarjeta que sólo lleva a una puerta de lectura, el rol de lectura la conserva.
  const conPuerta = componerTarjetas({ hoy: HOY, categoria, asuntos: [{ id: "x1", juez: "semanal", estado: "te-espera", titulo: "Revisa tu semana", destino: "/semana", boton: "Abrir la vista", nota: null }] });
  const vista = cara("lectura", pagina(conPuerta));
  assert.deepEqual(tarjetas(vista).map(titulo), ["Revisa tu semana"]);
});
