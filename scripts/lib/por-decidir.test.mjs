// «Por decidir»: cards above the household board (the captain's ask, RS6 changed). All synthetic: the
// `tests/fixtures/tablero-hogar` home in a temp dir, invented people and a fake whois.
//   · the matters are those of `componerAsuntos` (no new judge or list): up to 3, in order, with «Ver todo»;
//   · a doubtful-category card runs the SAME act as the pending queue (same token and store);
//   · a stale token writes nothing and the card is shown again; the plan asks for the second «sí»;
//   · window actions are `finco-ventana:` links, absent for a phone and hidden outside the window;
//   · a role without permission gets no act card; without matters the block is not drawn.
// The tests that open Chrome live in por-decidir-chrome.test.mjs: this file starts no process, so the fast batch that
// runs on every pull request keeps it (scripts/lib/tandas.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, copyFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { conHogar, desescapar, tarjetas } from "../../tests/herramientas/board-household.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { pesos } from "./pesos.mjs";
import { origenDeCifra } from "./nombres-del-hogar.mjs";
import { glosaDeMotivo } from "./pagos-modelo.mjs";
import { componerTarjetas, TOPE_DE_TARJETAS, DIAS_DE_LO_QUE_FALTA } from "./app-local/por-decidir.mjs";
import { bloqueDeDecidir } from "./app-local/pantallas/por-decidir.mjs";
import { semana } from "./acciones/semana.mjs";
import { abiertos } from "./asuntos-cfo.mjs";
import { leerInsumos, leerTablero } from "./app-local/insumos.mjs";
import { LECTURA_PARA_TARJETAS } from "./app-local/rutas/por-decidir.mjs";
import { componerSobreLectura } from "./acciones/semana.mjs";
import { reclasificar, filtrosDeCola } from "./acciones/reclasificar.mjs";
import { openLedger } from "./ledger.mjs";
import { compareWithClosedList, CLOSED_LIST_PAGES, checkPage, countFilledButtons } from "../../tests/herramientas/arnes-reglas.mjs";
import { juzgarPagina, textoVisible } from "./lenguaje-claro.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { armarPlan, aplicarPlan } from "./acciones/comun.mjs";
import { escribirJsonPrivado, shaDeArchivo } from "./acciones/json-privado.mjs";
import { ponerOverride, storeVacio } from "./reclasificacion.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [desescapar(m[1]), desescapar(m[2])]));
const formas = (html) => [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ accion: m[1], campos: ocultos(m[2]), html: m[2] }));
const titulo = (t) => desescapar(/<h3>([\s\S]*?)<\/h3>/.exec(t)[1].replace(/ · <span title="\d{1,2} de [a-záéíóú]+ de \d{4}">[^<]*<\/span>$/, "").replace(/<[^>]+>/g, ""));
// The words a person reads: the block without its `title=` tooltips, which keep the id and the full date by design.
const bloque = (html) => html.slice(html.indexOf("data-por-decidir "), html.indexOf("</section>", html.indexOf("data-por-decidir "))).replace(/ title="[^"]*"/g, "");
const bytes = (ruta) => readFileSync(ruta);

/** No fixture variant has income alone: this adds the guided start's first step to the empty one. */
function registrarIngreso(rutas) {
  const db = openLedger(rutas.db);
  try { db.prepare("INSERT INTO ingreso (etiqueta) VALUES (?)").run("Ingreso sintético"); }
  finally { db.close(); }
}

/** The memory of what was confirmed, seeded through the queue's own act (not by hand): two confirmed rows name the third. */
function confirmarDosPendientes(rutas) {
  const est = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes"));
  const plan = reclasificar.simular(est, est.cola.slice(0, 2).map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
  assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
}

test("the board brings up to 3 cards: the first open ones of componerAsuntos, in order, with «Ver todo» and no counter", async () => {
  await conHogar(({ rutas, app }) => {
    const abiertas = abiertos(semana.ver(rutas, { hoy: HOY, bitacora: join(rutas.raiz, "asesor") }).asuntos);
    assert.ok(abiertas.length > TOPE_DE_TARJETAS, "the sample home has more matters than the cap");
    const r = app()("GET", RUTAS.tablero);
    assert.equal(r.codigo, 200);
    assert.deepEqual(tarjetas(r.cuerpo).map((t) => desescapar(/data-tarjeta="([^"]*)"/.exec(t)[1])), [...abiertas.filter((a) => !a.aviso), ...abiertas.filter((a) => a.aviso)].slice(0, TOPE_DE_TARJETAS).map((a) => a.id), "rows that ask for an act first, notices after");
    assert.match(r.cuerpo, new RegExp(`<a class="k-action" href="${RUTAS.semana}">Ver todo</a>`));
    assert.doesNotMatch(r.cuerpo.slice(r.cuerpo.indexOf("data-por-decidir "), r.cuerpo.indexOf("</section>", r.cuerpo.indexOf("data-por-decidir "))), /\b\d+\s+(?:asuntos|pendientes|por decidir)/i);
    assert.doesNotMatch(r.cuerpo, /<script/);
    assert.deepEqual(compareWithClosedList("app-completo.html", checkPage(r.cuerpo), CLOSED_LIST_PAGES).uncovered, []);
    assert.ok(r.cuerpo.indexOf("data-por-decidir ") < r.cuerpo.indexOf('class="tablero'), "the block sits above the board");
  });
});

test("the matters composed over the board's own reading are exactly those of «Tu semana» (semana.ver)", async () => {
  await conHogar(({ rutas }) => {
    const bitacora = join(rutas.raiz, "asesor");
    const lectura = leerTablero(rutas, { hoy: HOY, raiz: rutas.raiz, bitacora, ...LECTURA_PARA_TARJETAS(HOY) });
    assert.equal(lectura.ok, true);
    const sobre = componerSobreLectura({ ...lectura.porVentana[14], adicional: lectura.adicional }, { rutas, raiz: rutas.raiz, hoy: HOY, bitacora });
    const propios = semana.ver(rutas, { hoy: HOY, raiz: rutas.raiz, bitacora });
    assert.ok(propios.asuntos.length > 0);
    assert.deepEqual(sobre.asuntos, propios.asuntos);
  });
});

test("a matter whose answer does not fit in buttons leads to its usual door, with no form", async () => {
  await conHogar(({ app }) => {
    const r = app()("GET", RUTAS.tablero);
    const primera = tarjetas(r.cuerpo)[0];
    assert.match(primera, /<a class="k-boton[^"]*" href="\/[^"]+/);
    assert.doesNotMatch(primera, /<form/);
  });
});

test("with no matters, no doubtful category and no window sources the block is not drawn", () => {
  assert.deepEqual(componerTarjetas({ asuntos: [], hoy: HOY, enMac: true }), []);
  assert.deepEqual(componerTarjetas({ asuntos: null, hoy: HOY }), []);
  assert.equal(bloqueDeDecidir([]), "");
});

test("a matters source that could not be read (null) invents no cards and hides no others", () => {
  const t = componerTarjetas({ asuntos: null, version: "v9.9", hoy: HOY, enMac: true });
  assert.deepEqual(t.map((x) => x.fuente), ["version"]);
});

test("source order: one-tap sources first (bring your data, category, version), then the matters; a done matter is not a card", () => {
  const asunto = (id, estado) => ({ id, juez: "semanal", estado, titulo: id, destino: "/pagos", boton: "Abrir", nota: null });
  const categoria = { linea_hash: "a".repeat(64), descripcion: "TIENDA", fecha: "2026-09-01", categoria: "gasto.compras", nombre: "Compras" };
  const todo = componerTarjetas({ asuntos: [asunto("x1", "te-espera"), asunto("x2", "hecho"), asunto("x3", "despues")], categoria, version: "v2.0", vacio: true, hoy: HOY, enMac: true, importacion: null });
  assert.deepEqual(todo.map((t) => t.id), ["importar|trae", `categoria|${"a".repeat(64)}`, "version|v2.0"], "the cap cuts the excess, it does not reorder");
  const sinVacio = componerTarjetas({ asuntos: [asunto("x1", "te-espera")], categoria, version: "v2.0", hoy: HOY, enMac: true });
  assert.deepEqual(sinVacio.map((t) => t.fuente), ["categoria", "version", "asunto"]);
  assert.deepEqual(componerTarjetas({ asuntos: [asunto("x1", "te-espera"), asunto("x2", "hecho"), asunto("x3", "despues")], hoy: HOY }).map((t) => t.id), ["x1", "x3"], "without extra sources, the open matters in componerAsuntos order");
});

test("an import's «Lo que falta» is asked only while recent, and a phone sees no window sources", () => {
  const importacion = (dias) => ({ importado_en: new Date(Date.parse(`${HOY}T12:00:00Z`) - dias * 86400000).toISOString(), falta: ["Tus teléfonos: el acceso no viaja."] });
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: true, importacion: importacion(1) }).map((t) => t.titulo), ["Lo que falta"]);
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: true, importacion: importacion(DIAS_DE_LO_QUE_FALTA + 1) }), []);
  assert.deepEqual(componerTarjetas({ hoy: HOY, enMac: false, vacio: true, version: "v2.0", importacion: importacion(1) }), []);
});

test("bring your data and the new version are finco-ventana: links and the version travels in the link", () => {
  const html = bloqueDeDecidir(componerTarjetas({ hoy: HOY, enMac: true, vacio: true, version: "v2.0" }));
  assert.match(html, /href="finco-ventana:importar">Importar una carpeta o un \.zip<\/a>/);
  assert.match(html, /href="finco-ventana:instalar\?v=v2\.0">Actualizar a v2\.0<\/a>/);
  assert.doesNotMatch(html, /<form/);
  assert.deepEqual(juzgarPagina(html), []);
});

// FINC-62: with nothing done the guided start heads the board and «Trae tus datos» is its secondary link, so
// «Por decidir» does not draw a card that competes with the first step.
test("an empty home opens with the guided start, «Trae tus datos» as its link and no «Por decidir» card", async () => {
  await conHogar(({ app }) => {
    const r = app()("GET", RUTAS.tablero);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.match(r.cuerpo, /Tu tablero se arma con tres cosas/);
    assert.deepEqual(tarjetas(r.cuerpo), []);
    assert.match(r.cuerpo, /href="finco-ventana:importar">Trae tus datos</);
  }, { variante: "vacio" });
});

test("a doubtful-category card appears only when the memory names the row, and says which", async () => {
  await conHogar(({ rutas, app }) => {
    assert.doesNotMatch(app()("GET", RUTAS.tablero).cuerpo, /data-fuente="categoria"/);
    confirmarDosPendientes(rutas);
    const r = app()("GET", RUTAS.tablero);
    const t = tarjetas(r.cuerpo).filter((x) => x.includes('data-fuente="categoria"'));
    assert.equal(t.length, 1);
    assert.match(titulo(t[0]), /^¿«DESCRIPCION CENTINELA QZW» es Compras\?$/);
  });
});

test("the card button simulates with the SAME token as the queue and saves the SAME store; simulating writes nothing", async () => {
  const store = {};
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const antes = bytes(rutas.store);
    const [acto] = formas(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    assert.deepEqual(Object.keys(acto.campos).sort(), ["categoria", "linea_hash", "tipo"]);
    const sim = p("POST", RUTAS.decidirSimular, acto.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.deepEqual(bytes(rutas.store), antes, "simulating writes nothing");
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    assert.match(sim.cuerpo, /Antes de guardar/);
    // The same answer through the queue, over the same ledger: the same plan.
    const respuesta = { c: "pendientes", [`r.${acto.campos.linea_hash}`]: acto.campos.categoria };
    assert.equal(/name="token" value="([0-9a-f]{64})"/.exec(p("POST", RUTAS.colaSimular, respuesta).cuerpo)[1], guardar.campos.token, "the same plan, the same token");
    const g = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(g.codigo, 200);
    assert.match(g.cuerpo, /✓ Corrección guardada/);
    assert.doesNotMatch(g.cuerpo, /data-fuente="categoria"/, "it is no longer doubtful");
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
  assert.equal(store.tarjeta, store.cola, "the same override, byte by byte");
});

test("a stale token writes nothing: the card is shown again with the notice to simulate again", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const [acto] = formas(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    const [guardar] = formas(p("POST", RUTAS.decidirSimular, acto.campos).cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    // While the card waited, another session wrote another answer into the same corrections file.
    const insumos = leerInsumos(rutas, { hoy: HOY }).insumos;
    const otra = ponerOverride(insumos.store ?? storeVacio(), { linea_hash: "f".repeat(64), categoria: "gasto.salud", fecha: HOY });
    escribirJsonPrivado(rutas.store, otra);
    const despues = bytes(rutas.store);
    const r = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /Cambió mientras mirabas/);
    assert.ok(formas(r.cuerpo).some((f) => f.accion === RUTAS.decidirSimular), "the card is shown again, ready to simulate again");
    assert.deepEqual(bytes(rutas.store), despues, "a stale token writes nothing");
  });
});

test("a request with no known type or no token writes nothing", async () => {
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

test("a plan that asks for the second «sí» shows it on the card and without it writes nothing", async () => {
  await conHogar(({ dir, app }) => {
    const destino = join(dir, "borrar.json");
    writeFileSync(destino, "{\"viejo\":true}\n");
    // An act shaped like the table's: its plan, built and applied by the common functions, carries the hole `aplicarPlan` already requires.
    const acto = {
      pedido: (c) => ({ cosa: String(c.cosa) }),
      simular: () => armarPlan({ accion: "prueba.borrar", escrituras: [{ ruta: destino, sha_antes: shaDeArchivo(destino), valor: { nuevo: true } }], firma: {}, huecos: [{ clase: "robo", exige: "segundo-si" }], aceptadas: [{}], efecto: {} }),
      aplicar: (plan, e) => aplicarPlan(plan, e),
      id: (c) => `prueba|${c.cosa}`,
      frase: () => "Se borra todo.",
      segundoSi: "Sí, confirmo que se borra todo.",
    };
    const p = app({ actosDeTarjeta: { borrar: acto } });
    const sim = p("POST", RUTAS.decidirSimular, { tipo: "borrar", cosa: "x" });
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 400));
    assert.match(sim.cuerpo, /name="segundo_si" value="1" required/);
    assert.match(sim.cuerpo, /Sí, confirmo que se borra todo\./, "the checkbox words come from the act, not from the category act");
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const sin = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(sin.codigo, 400);
    assert.match(sin.cuerpo, /segundo «sí»/);
    assert.match(sin.cuerpo, /name="segundo_si"/, "the card stays half answered, asking for it");
    assert.equal(readFileSync(destino, "utf8"), "{\"viejo\":true}\n", "without the second «sí» nothing is written");
    const con = p("POST", RUTAS.decidirGuardar, { ...guardar.campos, segundo_si: "1" });
    assert.equal(con.codigo, 200, con.cuerpo.slice(0, 300));
    assert.deepEqual(JSON.parse(readFileSync(destino, "utf8")), { nuevo: true });
  });
});

// ── roles and phone ───────────────────────────────────────────────────────────────────────────
const PAREJA = "pareja@ejemplo.invalid";
const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];

async function hogarRemoto(t, rol, variante = "completo") {
  const raiz = mkdtempSync(join(tmpdir(), "fc-decidir-hogar-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ, variante });
  if (variante === "completo") confirmarDosPendientes(config.rutas);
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

test("on the phone, a role that can answer in buttons gets the act card and a read-only role does not", async (t) => {
  const escritura = await (await hogarRemoto(t, "escritura"))("GET", RUTAS.tablero);
  const lectura = await (await hogarRemoto(t, "lectura"))("GET", RUTAS.tablero);
  assert.equal(escritura.codigo, 200);
  assert.equal(lectura.codigo, 200);
  assert.ok(formas(escritura.cuerpo).some((f) => f.accion === RUTAS.decidirSimular), "a write role answers with the button");
  assert.equal(formas(lectura.cuerpo).length, 0, "a read role gets no act button");
  assert.doesNotMatch(lectura.cuerpo, /data-fuente="categoria"/, "nor the card that carried it");
  // On the fixture's day every card in the top three asks for a write, so the read role gets no block here; which
  // cards a read role keeps is owned by «a role that can use no card action gets no block» below.
  assert.match(lectura.cuerpo, /class="tablero-pie"/, "the read role gets the board itself, not the door's entry page");
  for (const r of [escritura, lectura]) assert.doesNotMatch(r.cuerpo, /finco-ventana:/, "the Mac window does not exist for a phone");
});

const categoriaDeEjemplo = { linea_hash: "a".repeat(64), descripcion: "TIENDA", fecha: "2026-09-01", categoria: "gasto.compras", nombre: "Compras" };
const paginaCon = (tarjetasDelBloque) => `<div class="cabeza">\n</div>\n<main>\n${bloqueDeDecidir(tarjetasDelBloque)}</main>`;
const juezDe = (rol) => { const lista = personas(rol); return (m, r, c) => ({ ok: juzgarPermisoHogar({ login: PAREJA, metodo: m, ruta: r, cuerpo: c }, lista).ok, clase: claseDeRuta(m, r, c) }); };
const caraDe = (rol, html) => caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol }, clase: juezDe(rol) });
const asuntoDe = (extra) => ({ id: "x1", juez: "semanal", estado: "te-espera", titulo: "Revisa tu semana", destino: "/semana", boton: "Abrir el tablero", nota: null, ...extra });

test("a phone never gets the window cards, even on an empty register that asks for «Trae tus datos»", async (t) => {
  const r = await (await hogarRemoto(t, "escritura", "vacio"))("GET", RUTAS.tablero);
  assert.equal(r.codigo, 200);
  assert.doesNotMatch(r.cuerpo, /finco-ventana:|Trae tus datos/);
});

test("a role that can use no card action gets no block: no title and no «Ver todo»", () => {
  const solo = componerTarjetas({ hoy: HOY, categoria: categoriaDeEjemplo });
  assert.equal(solo.length, 1);
  assert.match(caraDe("escritura", paginaCon(solo)), /data-por-decidir-tarjeta/);
  const lectura = caraDe("lectura", paginaCon(solo));
  assert.doesNotMatch(lectura, /data-por-decidir|Por decidir|Ver todo/);
  // A card that only leads to a read door stays for the read role.
  const conPuerta = componerTarjetas({ hoy: HOY, categoria: categoriaDeEjemplo, asuntos: [asuntoDe()] });
  assert.deepEqual(tarjetas(caraDe("lectura", paginaCon(conPuerta))).map(titulo), ["Revisa tu semana"]);
});

test("a statements card keeps FIC-99's data-guarda: a partner role does not get the captain's door", () => {
  const estados = componerTarjetas({ hoy: HOY, asuntos: [asuntoDe({ juez: "agenda", id: "e1", titulo: "Descarga tu estado", destino: RUTAS.estados, boton: "Elegir los PDF" })] });
  const html = paginaCon(estados);
  assert.match(html, new RegExp(`href="${RUTAS.estados}" data-guarda="${RUTAS.estadosRecibirGuardar}"`));
  assert.doesNotMatch(caraDe("escritura", html), /data-por-decidir/, "a partner cannot use the door, so the card and the block go");
});

test("window-only cards carry the marker that keeps them hidden outside the window; the others do not", () => {
  const todas = componerTarjetas({ hoy: HOY, enMac: true, vacio: true, categoria: categoriaDeEjemplo });
  const html = bloqueDeDecidir(todas);
  const marcadas = tarjetas(html).filter((t) => t.includes("data-solo-ventana")).map(titulo);
  assert.deepEqual(marcadas, ["Trae tus datos"]);
  const conVersion = componerTarjetas({ hoy: HOY, enMac: true, version: "v2.0" });
  assert.deepEqual(tarjetas(bloqueDeDecidir(conVersion)).filter((t) => t.includes("data-solo-ventana")).map(titulo), ["Hay una versión nueva: v2.0"], "the version card is window-only too");
});

test("the simulated and the refused card speak in words: category names and dates, no internal ids", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const [acto] = formas(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    const cartas = [p("GET", RUTAS.tablero), p("POST", RUTAS.decidirSimular, acto.campos), p("POST", RUTAS.decidirSimular, { ...acto.campos, categoria: "no.existe" })];
    assert.equal(cartas[1].codigo, 200);
    assert.notEqual(cartas[2].codigo, 200, "an answer the act rejects is refused");
    for (const r of cartas) {
      assert.deepEqual(compareWithClosedList("app-completo.html", checkPage(r.cuerpo), CLOSED_LIST_PAGES).uncovered, []);
      const visible = textoVisible(bloque(r.cuerpo));
      assert.doesNotMatch(visible, /sin-categoria|gasto\.[a-z]/, "no raw category id is visible");
      assert.doesNotMatch(visible, /\d{4}-\d{2}-\d{2}/, "no raw ISO date is visible");
    }
    assert.match(textoVisible(bloque(cartas[1].cuerpo)), /pasa de .* a Compras/);
  });
});

test("an agenda card keeps the date the source list shows", () => {
  const html = bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [asuntoDe({ juez: "agenda", titulo: "Vence tu tarjeta", fecha: "2026-10-12" })] }));
  assert.match(titulo(tarjetas(html)[0]), /^Vence tu tarjeta$/);
  assert.match(html, /<span title="12 de octubre de 2026">12 oct<\/span>/);
});

// ── Part «tablero-arriba» (FC-Entry 097): each matter is one compact row with its amount ──────────────

const pagoDe = (extra = {}) => asuntoDe({ juez: "agenda", id: "agenda|tarjeta|limite|Alfa sint|2026-10-09", fecha: "2026-10-09", titulo: "x", ref: { entidad: "tarjeta", clase: "limite", etiqueta: "Alfa sint" }, ...extra });
const cifraPago = (centavos) => pesos(centavos, { formato: "pago" });
/** The row's one line of context, as a person reads it. */
const contexto = (fila) => desescapar(/<div class="pd-que"><h3>[\s\S]*?<\/h3><small>([\s\S]*?)<\/small>/.exec(fila)[1]);

test("a payment row shows the amount to avoid interest first and the minimum second, as «Próximos 7 días» reads them", async () => {
  await conHogar(({ rutas, app }) => {
    const lectura = leerTablero(rutas, { hoy: HOY, raiz: rutas.raiz, bitacora: join(rutas.raiz, "asesor") });
    const alfa = lectura.tablero.proximos.eventos.find((e) => e.clase === "limite" && e.etiqueta === "Alfa sint");
    assert.ok(Number.isInteger(alfa.pngi.centavos) && Number.isInteger(alfa.minimo.centavos), "the synthetic home knows both figures");
    const fila = tarjetas(app()("GET", RUTAS.tablero).cuerpo)[0];
    const monto = /<span class="pd-monto">([\s\S]*?)<\/span>/.exec(fila)[1];
    assert.equal(monto.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), `${cifraPago(alfa.pngi.centavos)} mín. ${cifraPago(alfa.minimo.centavos)}`);
    assert.ok(monto.indexOf(cifraPago(alfa.pngi.centavos)) < monto.indexOf("<small>"), "the minimum comes second and smaller");
    assert.equal(contexto(fila), `fecha límite · para no pagar intereses · ${origenDeCifra(alfa.pngi)}`, "the row names who says its amount");
  });
});

test("a payment row says who says its amount: the statement and its month, or why it is missing and the judge", () => {
  const minimo = { estado: "declarado", fuente: "modelo", centavos: 30000 };
  const conPngi = (pngi) => tarjetas(bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [pagoDe()], proximos: { eventos: [{ clase: "limite", etiqueta: "Alfa sint", fecha: "2026-10-09", pngi, monto: null, minimo }] } })))[0];
  const delEstado = conPngi({ estado: "medido", fuente: "estado-de-cuenta", periodo: "2026-09", centavos: 110000 });
  assert.equal(contexto(delEstado), "fecha límite · para no pagar intereses · del estado de cuenta de sep 2026");
  assert.match(delEstado, new RegExp(`<span class="pd-monto">${cifraPago(110000).replace(/[$.]/g, "\\$&")}<small>mín\\. ${cifraPago(30000).replace(/[$.]/g, "\\$&")}</small>`));
  const glosa = glosaDeMotivo("diferido-no-medido");
  const sinCifra = conPngi({ estado: "sin-dato", centavos: null, motivo: "diferido-no-medido", glosa, periodo: "2026-09" });
  assert.equal(contexto(sinCifra), `fecha límite · para no pagar intereses: ${glosa} · Lo dice: Agenda de pagos`);
  assert.match(sinCifra, /<span class="pd-monto"><span class="nd">—<\/span><small>mín\. /, "the unknown amount stays a gap, never a zero");
  assert.equal(contexto(tarjetas(bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [pagoDe()], proximos: { eventos: [] } })))[0]),
    "fecha límite · para no pagar intereses · Lo dice: Agenda de pagos", "a date «Próximos 7 días» does not reach names the judge");
});

test("a matter without a known amount shows the gap, never a zero", () => {
  const sinEvento = bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [pagoDe()], proximos: { eventos: [] } }));
  assert.match(sinEvento, /<span class="pd-monto"><span class="nd">—<\/span><small>mín\. <span class="nd">—<\/span><\/small><\/span>/);
  const sinDato = { estado: "sin-dato", motivo: "compuerta-cerrada" };
  const cerrada = bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [pagoDe()], proximos: { eventos: [{ clase: "limite", etiqueta: "Alfa sint", fecha: "2026-10-09", pngi: sinDato, monto: null, minimo: sinDato }] } }));
  assert.match(cerrada, /<span class="nd">—<\/span><small>mín\. <span class="nd">—<\/span>/);
  for (const html of [sinEvento, cerrada]) assert.doesNotMatch(textoVisible(html), /\$0\b/);
});

// FINC-218, part corte-aviso: a card's cut-off asks for nothing, so it is a notice (no amount gap, no button) after the rows that do.
const corteDe = (extra = {}) => pagoDe({ id: "agenda|tarjeta|corte|Alfa sint|2026-10-05", fecha: "2026-10-05", titulo: "Corta Tarjeta · Alfa sint", ref: { entidad: "tarjeta", clase: "corte", etiqueta: "Alfa sint" }, aviso: true, boton: null, ...extra });

test("a cut-off row is a notice after the rows that ask for an act: date, title, its words, «sin pago», no button", () => {
  const html = bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [corteDe(), pagoDe({ id: "b", ref: { entidad: "tarjeta", clase: "limite", etiqueta: "Beta sint" } })] }));
  const filas = tarjetas(html);
  assert.equal(filas.length, 2);
  assert.match(filas[0], /Ya lo pagué/, "the row that asks for an act leads, though the cut-off comes first by date");
  assert.deepEqual(filas.map((f) => (f.match(/is-filled/g) ?? []).length), [1, 0], "the one filled button is on the first act");
  const aviso = filas[1];
  assert.match(textoVisible(aviso), /^5 oct Corta Tarjeta · Alfa sint aviso: lo que compres desde hoy entra al siguiente estado sin pago\b/);
  assert.doesNotMatch(aviso, /<a |<button|<form|class="botones"|sin monto|<span class="nd">/);
});

test("«Ya lo pagué» on the row is a link to that payment on its page; the board gains no form for it", async () => {
  await conHogar(({ app }) => {
    const p = app();
    const fila = tarjetas(p("GET", RUTAS.tablero).cuerpo)[0];
    const enlace = /<a class="k-boton[^"]*" href="([^"]+)" data-guarda="([^"]+)">Ya lo pagué<\/a>/.exec(fila);
    assert.ok(enlace, "the first synthetic matter is a due card");
    assert.doesNotMatch(fila, /<form/);
    const [ruta, ancla] = desescapar(enlace[1]).split("#");
    assert.equal(ruta, RUTAS.pagos);
    assert.equal(enlace[2], RUTAS.pagosSimular);
    const pagina = p("GET", RUTAS.pagos).cuerpo;
    assert.match(pagina, new RegExp(`id="${ancla}"><div><b>Alfa sint</b><small>Tarjeta ·`), "the link lands on that card's payment row");
  });
});

/** The words of the payment row a browser scrolls to: the FIRST element with that id, up to the next payment row. */
function filaDelAncla(pagina, ancla) {
  const desde = pagina.indexOf(` id="${ancla}"`);
  if (desde < 0) return null;
  const siguiente = pagina.indexOf(' id="pago-', desde + 1);
  const hasta = siguiente < 0 ? undefined : pagina.lastIndexOf("<", siguiente);
  return desescapar(pagina.slice(pagina.indexOf(">", desde) + 1, hasta).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

// Two cards whose labels differ only by an accent or a sign are two debts (`normalizarEtiqueta` keeps both); a fragment
// that folds accents or signs sends both links to the first card's row.
for (const [una, otra] of [["Río sint", "Rio sint"], ["Oro+ sint", "Oro sint"]]) {
  test(`«Ya lo pagué» on «${una}» and on «${otra}» each lands on its own debt's payment row`, async () => {
    await conHogar(({ rutas, app }) => {
      const db = openLedger(rutas.db);
      try {
        for (const [de, a] of [["Alfa sint", una], ["Beta sint", otra]]) {
          db.prepare("UPDATE tarjeta SET etiqueta = ? WHERE etiqueta = ?").run(a, de);
          db.prepare("UPDATE verificacion SET etiqueta = ? WHERE entidad = 'tarjeta' AND etiqueta = ?").run(a, de);
        }
      } finally { db.close(); }
      const p = app();
      const enlaces = tarjetas(p("GET", RUTAS.tablero).cuerpo).flatMap((fila) => {
        const e = /href="([^"]+)" data-guarda="[^"]+">Ya lo pagué<\/a>/.exec(fila);
        return e ? [{ titulo: titulo(fila), href: desescapar(e[1]) }] : [];
      });
      assert.deepEqual(enlaces.map((e) => e.titulo), [`Paga ${una}`, `Paga ${otra}`], "both cards are due and each row carries the link");
      const pagina = p("GET", RUTAS.pagos).cuerpo;
      for (const [{ href }, propia, ajena] of [[enlaces[0], una, otra], [enlaces[1], otra, una]]) {
        const [ruta, ancla] = href.split("#");
        assert.equal(ruta, RUTAS.pagos);
        const fila = filaDelAncla(pagina, ancla);
        assert.ok(fila?.includes(propia) && !fila.includes(ajena), `the link of «${propia}» lands on «${fila}»`);
      }
    });
  });
}

test("at most one filled button in the block, and it is on the first row", () => {
  const html = bloqueDeDecidir(componerTarjetas({ hoy: HOY, asuntos: [pagoDe(), pagoDe({ id: "b", ref: { entidad: "tarjeta", clase: "limite", etiqueta: "Beta sint" } }), asuntoDe({ id: "c" })], categoria: categoriaDeEjemplo }));
  const filas = tarjetas(html);
  assert.equal(filas.length, TOPE_DE_TARJETAS);
  assert.deepEqual(filas.map((f) => (f.match(/is-filled/g) ?? []).length), [1, 0, 0]);
});

for (const variant of ["completo", "vacio"]) {
  test(`only Save is emphasized during level confirmation (${variant} fixture)`, async () => {
    await conHogar(({ rutas, app }) => {
      // Income unlocks the level selector before the household has finished the guided start.
      if (variant === "vacio") registrarIngreso(rutas);
      const p = app();
      const board = p("GET", RUTAS.tablero, {}, { nivel: "agresivo" }).cuerpo;
      const form = board.match(new RegExp(`<form method="post" action="${RUTAS.nivelSimular}">(.*?)</form>`, "s"));
      assert.ok(form, "the board offers the level change");
      const { codigo, cuerpo } = p("POST", RUTAS.nivelSimular, ocultos(form[1]));
      assert.equal(codigo, 200);
      assert.equal(countFilledButtons(cuerpo), 1);
      const save = cuerpo.match(new RegExp(`<form method="post" action="${RUTAS.nivelGuardar}">(.*?)</form>`, "s"));
      assert.ok(save && countFilledButtons(save[1]) === 1, "the level confirmation owns the main action");
      assert.ok(tarjetas(board).length > 0);
      assert.deepEqual(tarjetas(cuerpo).map(titulo), tarjetas(board).map(titulo));
      if (variant === "vacio") assert.match(cuerpo, /Agregar una cuenta<\/button>/);
    }, { variante: variant });
  });
}

// A partly set-up household: the guided start's next step is the board's one main action, and every matter keeps its
// row and its control. Both households are invented: income alone, and accounts with statements but no income yet.
const seccionDeInicio = (html) => {
  const desde = html.indexOf('<section class="ini"');
  return desde < 0 ? "" : html.slice(desde, html.indexOf("</section>", desde));
};
for (const [nombre, variante, siguiente] of [["income only", "vacio", "Agregar una cuenta"], ["no income yet", "sin-ingreso", "Agregar ingreso"]]) {
  test(`only the next guided step is emphasized on a partly set-up board (${nombre})`, async () => {
    await conHogar(({ rutas, app }) => {
      if (variante === "vacio") registrarIngreso(rutas);
      const p = app();
      for (const consulta of [{}, { nivel: "agresivo" }]) {
        const { codigo, cuerpo } = p("GET", RUTAS.tablero, {}, consulta);
        assert.equal(codigo, 200);
        assert.equal(countFilledButtons(cuerpo), 1);
        assert.match(seccionDeInicio(cuerpo), new RegExp(`class="k-boton is-filled"[^>]*>${siguiente}<`), "the guided start owns the main action");
        const filas = tarjetas(cuerpo);
        assert.ok(filas.length > 0, "the matters are still drawn");
        for (const f of filas) assert.match(f, /class="k-boton"/, "each matter keeps its own control");
      }
    }, { variante });
  });
}

test("a decision preview on a partly set-up board leaves Save as the only emphasized button", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app();
    const [forma] = formas(p("GET", RUTAS.tablero).cuerpo);
    assert.ok(forma, "a matter on the board answers with a form");
    const { codigo, cuerpo } = p("POST", forma.accion, forma.campos);
    assert.equal(codigo, 200);
    assert.match(cuerpo, /data-por-decidir-simulada/);
    assert.equal(countFilledButtons(cuerpo), 1);
    assert.match(cuerpo, /<button class="k-boton is-filled" type="submit">Guardar<\/button>/);
    assert.match(seccionDeInicio(cuerpo), /class="k-boton"[^>]*>Agregar ingreso</, "the guided step stays available");
  }, { variante: "sin-ingreso" });
});

test("a payment row is delivered only to a role that can use the payment act", () => {
  const html = paginaCon(componerTarjetas({ hoy: HOY, asuntos: [pagoDe()], proximos: { eventos: [] } }));
  assert.match(caraDe("escritura", html), /Ya lo pagué/);
  assert.doesNotMatch(caraDe("lectura", html), /data-por-decidir|Ya lo pagué/, "a read-only role gets neither the row nor the block");
});
