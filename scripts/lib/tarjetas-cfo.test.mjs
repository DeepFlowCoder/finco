// tanda: lenta
// FINC-376 (part cfo-en-el-telefono of FINC-369's plan, answer cfo_telefono = capitan): the CFO answers a question typed in the
// phone's message box, for the person who administers the household and nobody else. Every household is invented, the household
// door is the real one, and the model is the stand-in Claude of `arnes-consulta-cfo.mjs` (it runs the real MCP transmitter and
// counts its own starts): no test here calls a real model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { REFUSALS } from "./app-local/pantallas/cfo-words.mjs";
import { TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { sembrarHogar } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { paginaTarjetas } from "./app-local/pantallas/tarjetas.mjs";
import { RAIZ, entorno, sembrarSobres, lineasDe as leerLineas } from "../../tests/herramientas/arnes-consulta-cfo.mjs";

const PAREJA = "pareja@ejemplo.invalid";
const HIJO = "hijo@ejemplo.invalid";
const personas = (rolPareja) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol: rolPareja },
  { login: HIJO, persona: "hijo", nombre: "Hijo sintético", rol: "lectura" }];
/** What the message box's catalog offers, typed here on purpose: the view's own function is not the judge of itself. */
const CATALOGO = [["Anota un gasto", RUTAS.anotar], ["Ya lo pagué", RUTAS.pagos], ["Tu gasto", RUTAS.gasto], ["Plan", RUTAS.presupuesto],
  ["Tus estados de cuenta", RUTAS.estados], ["Tu registro", RUTAS.registro], ["Tu semana", RUTAS.semana], ["Tablero del hogar", RUTAS.tablero]];
const botonesVistos = (html) => [...html.matchAll(/<a class="k-boton" href="([^"]+)">Abrir «([^»]+)»<\/a>/g)].map((m) => [m[2], m[1]]);
const lineasDe = (dir) => leerLineas(dir) ?? [];
const PREGUNTA = "¿Cómo voy con las deudas este mes?";
const unaVez = (html, re) => (html.match(re) ?? []).length;
/** Reads the header and the opened body apart: a search over the whole page cannot tell that the earlier turns fell outside the control. */
const hiloDelCfo = (html) => {
  const m = html.match(/<details class="tj-previas" data-cfo-previas><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/);
  assert.ok(m, "the last answer is a control that opens the earlier turns");
  return { resumen: m[1], abierto: m[2] };
};
const textoDe = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");


/** The household door over the stand-in model; `arrancadas()` is how many times the stand-in Claude was started. */
async function puerta(t, { llamadas = ["deuda-total", "proximos-cortes"], modo, extra = "", destinos, rolPareja = "escritura", variante, carpetaDeEstados = false } = {}) {
  const e = entorno();
  t.after(() => e.limpiar());
  const config = configuracionHogar({ hogar: true, raiz: e.dir, "tailnet-host": NOMBRE_SINT, bitacora: e.bitacora });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ, variante });
  if (carpetaDeEstados) mkdirSync(config.rutas.estados, { mode: 0o700 });
  guardarPersonas(config.dir, personas(rolPareja));
  // The door reads the month of the envelopes with its own clock, and the stand-in transmitter stamps them with the real one.
  const ahora = new Date();
  let login = CUENTA_SINT;
  let sesion = "a";
  const consultaCFO = { env: e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(llamadas), FINCO_PRUEBA_EXTRA: extra, ...(destinos ? { FINCO_PRUEBA_DESTINOS: JSON.stringify(destinos) } : {}), ...(modo ? { FINCO_PRUEBA_MODO: modo } : {}) }) };
  const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => new Date(), quienEs: () => ({ id: "nodo-sint", login }),
    despachar: (p) => manejar({ ...p, ctx: { ...p.ctx, consultaCFO } }) });
  const cookies = {};
  const cabeceras = () => ({ host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": login, "x-forwarded-for": "100.64.0.2", cookie: cookies[`${login}#${sesion}`] });
  const pedir = (p) => manejador({ consulta: {}, cuerpo: {}, remoto: "127.0.0.1", ...p, cabeceras: cabeceras() });
  // A second `sesion` of the same person is another browser: it enrols again and gets its own cookie.
  const como = async (quien, otraSesion = "a") => {
    login = { pareja: PAREJA, hijo: HIJO }[quien] ?? CUENTA_SINT;
    sesion = otraSesion;
    if (!cookies[`${login}#${sesion}`]) {
      abrirEnrolamiento(config.dir, quien, "CODIGO-SINT", ahora);
      const r = await pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINT" } });
      assert.equal(r.codigo, 303);
      cookies[`${login}#${sesion}`] = r.cabeceras["set-cookie"].split(";")[0];
    }
  };
  const arrancadas = () => (existsSync(e.log + ".starts") ? readFileSync(e.log + ".starts", "utf8").length : 0);
  return { e, como, pedir, arrancadas, modo: (m) => { consultaCFO.env.FINCO_PRUEBA_MODO = m; }, tarjetas: async () => (await pedir({ metodo: "GET", ruta: RUTAS.tarjetas })).cuerpo,
    mensaje: (texto, accion) => pedir({ metodo: "POST", ruta: RUTAS.tarjetasMensaje, cuerpo: { texto, ...(accion ? { accion } : {}) } }),
    preguntar: (cuerpo) => pedir({ metodo: "POST", ruta: RUTAS.semanaPreguntar, cuerpo }) };
}

/** The hidden fields the notice card's own «Preguntar» form carries, read from the served page like a browser would. */
function formaDePreguntar(html) {
  const f = [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find((m) => m[1] === RUTAS.semanaPreguntar && m[2].includes("Preguntar</button>"));
  assert.ok(f, "the notice card has its own «Preguntar» form");
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2].replace(/&amp;/g, "&")]));
}

test("the captain reads the notice and the envelopes left, then «Preguntar» is the only press that sends; the answer comes back with its receipt", async (t) => {
  const p = await puerta(t, { extra: " Mira «Plan» y «Cuenta inventada»." });
  await p.como("titular");
  const caja = await p.tarjetas();
  assert.match(caja, /data-cfo="te quedan 150 de 150 sobres este mes"/, "the box knows the envelopes left before anything is typed");

  const aviso = await p.mensaje(PREGUNTA);
  assert.equal(aviso.codigo, 200, aviso.cuerpo.replace(/<style>[\s\S]*?<\/style>/, "").slice(0, 600));
  assert.match(aviso.cuerpo, /data-cfo-aviso/);
  assert.match(aviso.cuerpo, /salen a Anthropic mediante Claude Code, gastando de tus 150 sobres al mes/, "the exit notice shows before sending");
  assert.match(aviso.cuerpo, /data-condiciones-salida/);
  assert.match(aviso.cuerpo, /Un sobre por cada consulta con datos, hasta 8 por respuesta: te quedan 150 de 150 sobres este mes\./);
  assert.equal(p.arrancadas(), 0, "typing and «Enviar» send nothing to a model");
  const separado = await p.mensaje("blablá", "preguntar");
  assert.match(separado.cuerpo, /data-cfo-aviso/, "the separate box button leads to the same notice, not to the model");
  assert.equal(p.arrancadas(), 0);

  const enviada = await p.preguntar(formaDePreguntar(aviso.cuerpo));
  assert.equal(enviada.codigo, 303);
  assert.equal(enviada.cabeceras.location, RUTAS.tarjetas, "the answer is read on «Tus tarjetas», not on the Mac's tab");
  await enviada.fin;
  assert.equal(p.arrancadas(), 1);

  const html = await p.tarjetas();
  assert.match(html, /data-cfo="respuesta"/);
  assert.match(html, /Respuesta de prueba: 2 llamadas, 0 negadas\./);
  assert.match(html, /Qué consultó: tus deudas, tus próximos cortes y pagos\. Gastó 2 sobres \(tope de 8 por respuesta\); te quedan 148 de 150 sobres este mes\./);
  assert.match(html, /data-cfo="te quedan 148 de 150 sobres este mes"/);
  assert.deepEqual(lineasDe(p.e.bitacora).map((l) => [l.herramienta, l.resultado]), [["deuda-total", "emitido"], ["proximos-cortes", "emitido"]]);
  assert.equal(unaVez(html, new RegExp(`<a class="k-boton" href="${RUTAS.presupuesto}">Abrir «Plan»</a>`, "g")), 1, "a name in «» that is in the catalog becomes one button");
  assert.doesNotMatch(html, /Abrir «Cuenta inventada»/, "a name outside the catalog never becomes a button");

  const cerrada = await p.preguntar({ ...Object.fromEntries([...html.matchAll(/<input type="hidden" name="(hilo|revision)" value="([^"]*)">/g)].map((m) => [m[1], m[2]])), nuevo: "1" });
  assert.equal(cerrada.cabeceras.location, RUTAS.tarjetas);
  assert.doesNotMatch(await p.tarjetas(), /data-cfo="respuesta"/, "«Cerrar» forgets the conversation");
});

test("the write and read roles never ask: the door refuses the ask route, the notice has no «Preguntar» and nothing starts the model", async (t) => {
  for (const rol of ["escritura", "lectura"]) {
    const p = await puerta(t, { rolPareja: rol });
    await p.como("pareja");
    const r = await p.preguntar({ pregunta: PREGUNTA });
    assert.equal(r.codigo, 403, `${rol}: the door refuses POST ${RUTAS.semanaPreguntar}`);
    const aviso = await p.mensaje(PREGUNTA);
    assert.match(aviso.cuerpo, /Tu papel en este hogar no le pregunta al CFO/);
    assert.doesNotMatch(aviso.cuerpo, new RegExp(`action="${RUTAS.semanaPreguntar}"`));
    assert.doesNotMatch(aviso.cuerpo, /data-cfo-aviso|data-cfo="/, `${rol}: no CFO card and no envelopes line`);
    assert.equal(p.arrancadas(), 0);
  }
});

test("when the model does not answer or the month's envelopes are spent, the box says so and keeps guiding with the closed catalog", async (t) => {
  const falla = await puerta(t, { modo: "falla" });
  await falla.como("titular");
  const r = await falla.preguntar({ pregunta: PREGUNTA });
  await r.fin;
  const html = await falla.tarjetas();
  assert.match(html, /data-cfo="sin-modelo"/);
  assert.ok(html.includes(REFUSALS["claude-fallo"]), "says the program ended with an error");
  assert.match(html, /Sigo guiándote sin modelo/);
  assert.deepEqual(botonesVistos(html), CATALOGO, "one button per function of the catalog, with its route");

  const lleno = await puerta(t);
  sembrarSobres(lleno.e.bitacora, TOPE_SOBRES_POR_MES);
  await lleno.como("titular");
  assert.match(await lleno.tarjetas(), /data-cfo="te quedan 0 de 150 sobres este mes"/);
  const sin = await lleno.preguntar({ pregunta: PREGUNTA });
  await sin.fin;
  const agotado = await lleno.tarjetas();
  assert.ok(agotado.includes(REFUSALS["tope-del-mes"]));
  assert.match(agotado, /data-cfo="sin-modelo"/);
  assert.deepEqual(botonesVistos(agotado), CATALOGO);
  assert.equal(lleno.arrancadas(), 0, "with the cap spent the model is not started");
  assert.equal(lineasDe(lleno.e.bitacora).length, TOPE_SOBRES_POR_MES, "the cap is the one of FC-Entry 078, unchanged");
});

test("the phone asks one typed question and nothing else: a forged meeting, chip or empty question starts no model run", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  for (const forjado of [{ junta: "completa" }, { suggestion: PREGUNTA }, { junta: "completa", pregunta: "" }]) {
    const r = await p.preguntar(forjado);
    assert.equal(r.codigo, 303);
    await r.fin;
  }
  assert.equal(p.arrancadas(), 0);
  assert.equal(lineasDe(p.e.bitacora).length, 0, "no envelope was spent");
  assert.ok((await p.tarjetas()).includes(REFUSALS["pregunta-vacia"]));
});

test("a question of one phone session is invisible to another session of the same household", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  const r = await p.preguntar({ pregunta: PREGUNTA });
  await r.fin;
  assert.match(await p.tarjetas(), /data-cfo="respuesta"/);
  await p.como("titular", "b");
  assert.doesNotMatch(await p.tarjetas(), /data-cfo="respuesta"/, "another browser of the same person starts with an empty chat");
  await p.como("titular", "a");
  assert.match(await p.tarjetas(), /data-cfo="respuesta"/, "the first browser keeps its answer");
});

test("a question asks for at most 8 envelopes, the number the notice and the receipt promise", async (t) => {
  const p = await puerta(t, { llamadas: Array(9).fill("deuda-total") });
  await p.como("titular");
  const r = await p.preguntar({ pregunta: PREGUNTA });
  await r.fin;
  assert.equal(lineasDe(p.e.bitacora).filter((l) => l.resultado === "emitido").length, 8);
  const html = await p.tarjetas();
  assert.match(html, /Gastó 8 sobres \(tope de 8 por respuesta\); te quedan 142 de 150 sobres este mes\. Se alcanzó el tope de la respuesta\./);
});

test("an earlier turn stays reachable, and the notice says the thread travels with the next question", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  const uno = await p.preguntar({ pregunta: PREGUNTA });
  await uno.fin;
  const html = await p.tarjetas();
  const ligas = Object.fromEntries([...html.matchAll(/<input type="hidden" name="(hilo|revision)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  const dos = await p.preguntar({ ...ligas, pregunta: "¿Y los cortes de esta semana?" });
  await dos.fin;
  const despues = await p.tarjetas();
  const hilo = hiloDelCfo(despues);
  assert.match(textoDe(hilo.resumen), /Tú: ¿Y los cortes de esta semana\? Respuesta de prueba/, "the header holds the last question and its answer");
  assert.match(textoDe(hilo.abierto), /Vueltas anteriores \(1\).*Tú: ¿Cómo voy con las deudas este mes\?/, "the earlier turn sits inside what the control opens");
  assert.doesNotMatch(textoDe(hilo.resumen), /Cómo voy con las deudas/, "the earlier turn is not in the always-visible header");
  assert.doesNotMatch(despues, /http-equiv="refresh"/, "the page never reloads itself by a meta tag: the script does it on a clean page only");
  assert.match((await p.mensaje(PREGUNTA)).cuerpo, /data-cfo-hilo[^>]*>[^<]*vueltas anteriores viajan con tu pregunta[^<]*«Cerrar» las borra/);
});

test("a third member of the household (any id on the list) is judged by its own role, not taken for the owner", async (t) => {
  const p = await puerta(t);
  await p.como("hijo");
  const html = await p.tarjetas();
  assert.doesNotMatch(html, /data-cfo="/, "a reading member's box has no envelopes line and no ask");
  assert.equal((await p.preguntar({ pregunta: PREGUNTA })).codigo, 403);
  assert.match((await p.mensaje(PREGUNTA)).cuerpo, /Tu papel en este hogar no le pregunta al CFO/);
  const ambiguo = (await p.mensaje("blablá")).cuerpo;
  assert.match(ambiguo, /Prueba con el nombre de una función/, "an ambiguous line gets the local guidance");
  assert.doesNotMatch(ambiguo, /value="preguntar"|data-cfo="|te quedan \d+ de/, "and neither the ask control nor the envelopes line");
  assert.equal(p.arrancadas(), 0);
});

test("a session waiting for the model is never evicted by the sessions that come after it", async (t) => {
  const p = await puerta(t, { modo: "inspect-receipt" });
  await p.como("titular", "espera");
  const r = await p.preguntar({ pregunta: PREGUNTA });
  assert.equal(r.codigo, 303);
  for (let i = 0; i < 400 && !existsSync(p.e.log + ".ready"); i++) await new Promise((hecho) => setTimeout(hecho, 25));
  assert.ok(existsSync(p.e.log + ".ready"), "the stand-in is waiting for the model's answer");
  assert.match(await p.tarjetas(), /data-cfo="pendiente"[^>]* data-actualizar/, "a page read by GET reloads itself while the model works");
  assert.doesNotMatch((await p.mensaje("blablá")).cuerpo, /data-actualizar/, "the answer to a POST never reloads: it would lose the text or repeat the form");
  for (let i = 0; i < 25; i++) { await p.como("titular", `otra${i}`); await p.tarjetas(); }
  writeFileSync(p.e.log + ".continue", "");
  await r.fin;
  await p.como("titular", "espera");
  assert.match(await p.tarjetas(), /data-cfo="respuesta"/, "the busy session kept its state while 25 others came in");
});

test("a question that fails after spending keeps the earlier conversation openable and shows what the failed run spent", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  const ligas = async () => Object.fromEntries([...(await p.tarjetas()).matchAll(/<input type="hidden" name="(hilo|revision)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  await (await p.preguntar({ pregunta: PREGUNTA })).fin;
  await (await p.preguntar({ ...await ligas(), pregunta: "¿Y los cortes de esta semana?" })).fin;
  p.modo("falla-tras-llamadas");
  await (await p.preguntar({ ...await ligas(), pregunta: "¿Y el mes que viene?" })).fin;
  const html = await p.tarjetas();
  assert.match(html, /data-cfo="sin-modelo"/);
  assert.match(html, /Qué consultó: tus deudas, tus próximos cortes y pagos\. Gastó 2 sobres[^<]*te quedan 144 de 150 sobres este mes\./, "the spend of the failed run shows beside the guidance");
  const hiloKept = hiloDelCfo(html);
  assert.match(textoDe(hiloKept.resumen), /Tú: ¿Y los cortes de esta semana\? Respuesta de prueba/, "the last kept answer is the control");
  assert.match(textoDe(hiloKept.abierto), /Vueltas anteriores \(1\).*Tú: ¿Cómo voy con las deudas este mes\?/, "it opens the thread the next question will carry");
  assert.match((await p.mensaje(PREGUNTA)).cuerpo, /data-cfo-hilo/);
});

test("a pending answer reloads only when the page was read by GET: the same clean state without that origin has no reload mark", () => {
  const estado = (lectura) => ({ pagina: "tarjetas", acuse: null, huecos: [], tarjetas: { hogar: "Hogar sintético", rol: "capitan", vista: "una", indice: 0, abiertas: [], hechas: [],
    carril: "esperan", conteos: { esperan: 0, ratos: 0 }, saltadas: 0, verHechas: false, personasLegibles: true, lectura,
    cfo: { estado: "pendiente", frase: "te quedan 150 de 150 sobres este mes", pregunta: PREGUNTA, progreso: [], revision: "0", hilo: null, aviso: null } } });
  assert.match(paginaTarjetas(estado(true)), /data-cfo="pendiente"[^>]* data-actualizar/);
  assert.doesNotMatch(paginaTarjetas(estado(false)), /data-actualizar/);
});

test("a member who may not ask is never offered «Preguntar al CFO», with or without script", async (t) => {
  const p = await puerta(t, { rolPareja: "escritura" });
  await p.como("pareja");
  const caja = await p.tarjetas();
  assert.match(caja, /data-caja[^>]* data-sin-cfo|data-sin-cfo/, "the box tells the script this phone cannot ask");
  const ambiguo = await p.mensaje("blablá");
  assert.doesNotMatch(ambiguo.cuerpo, /Preguntar al CFO<\/button><\/form>|name="accion" value="preguntar"><button/, "no useless ask button after an ambiguous line");
  assert.doesNotMatch(ambiguo.cuerpo, /botón aparte/, "and no sentence that promises one");
  assert.match(ambiguo.cuerpo, /Prueba con el nombre de una función/, "it offers the local guidance this role can use");
  await p.como("titular");
  assert.match((await p.mensaje("blablá")).cuerpo, /value="preguntar"/, "the administrator keeps it");
});

// FINC-377 (part cfo-orquesta): the CFO sees the cards, names where to go and leaves drafts; only the administrator's tap saves.
// The door judges «today» with the real clock, so the date is three days before it, never a fixture day.
const AYER = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const PAGO_PREPARADO = [["tus-tarjetas", {}], ["preparar-acto", { acto: "pago-hecho", deuda: "tarjeta A", tipo: "minimo", fecha: AYER }]];
const formaDe = (html, ruta) => {
  const f = [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find((m) => m[1] === ruta);
  assert.ok(f, `no form posts to ${ruta}`);
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2].replace(/&amp;/g, "&")]));
};

/** The hidden fields of the page's form that posts to `ruta`, as a browser would send them. */
const camposDe = (html, ruta) => {
  const f = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find((m) => m[1] === ruta);
  assert.ok(f, `no form posts to ${ruta}`);
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2].replace(/&amp;/g, "&")]));
};

// FINC-402: a draft left at its simulation without saving used to be gone; it now waits until its payment is saved.
test("the CFO leaves a draft: it shows as «Preparó tu CFO» to the administrator alone, survives leaving its simulation, and is done once its payment is saved", async (t) => {
  const p = await puerta(t, { llamadas: PAGO_PREPARADO });
  await p.como("titular");
  const r = await p.preguntar({ pregunta: PREGUNTA });
  await r.fin;
  const html = await p.tarjetas();
  assert.match(html, /Qué consultó: tus tarjetas, un acto preparado\./);
  assert.match(html, /Qué preparó: 1 borrador/);
  assert.match(html, /Preparó tu CFO/);
  const abrir = formaDe(html, RUTAS.tarjetasPreparadoAbrir);
  assert.deepEqual(lineasDe(p.e.bitacora).map((l) => l.herramienta), ["tus-tarjetas", "preparar-acto"]);
  assert.ok(!JSON.stringify(lineasDe(p.e.bitacora)).includes(AYER), "the audit trail never carries the dictated date");

  await p.como("pareja");
  assert.doesNotMatch(await p.tarjetas(), /Preparó tu CFO/, "a write role sees no draft");
  assert.equal((await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir })).codigo, 403);

  await p.como("titular");
  const abierto = await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir });
  assert.equal(abierto.codigo, 200, abierto.cuerpo.replace(/<style>[\s\S]*?<\/style>/, "").slice(0, 500));
  assert.match(abierto.cuerpo, /Por pagar de esta deuda/, "the payment stops at its own simulation, the table of before and after");
  assert.match(abierto.cuerpo, new RegExp(`action="${RUTAS.pagosGuardar}"`), "and saves only through that page's own button");
  // The person leaves the simulation through «← Tus tarjetas» without saving: the draft still waits there, and opens again.
  assert.deepEqual(formaDe(await p.tarjetas(), RUTAS.tarjetasPreparadoAbrir), abrir, "leaving the simulation does not lose the draft");
  const otra = await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir });
  assert.equal(otra.codigo, 200, "the same draft opens its simulation again");

  const guardado = await p.pedir({ metodo: "POST", ruta: RUTAS.pagosGuardar, cuerpo: camposDe(otra.cuerpo, RUTAS.pagosGuardar) });
  assert.equal(guardado.codigo, 200, guardado.cuerpo.replace(/<style>[\s\S]*?<\/style>/, "").slice(0, 500));
  assert.match(guardado.cuerpo, /✓ Marcado: pago #\d+/);
  assert.doesNotMatch(await p.tarjetas(), /Preparó tu CFO/, "saving its payment settles the draft");
  const tarde = await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir });
  assert.equal(tarde.codigo, 409);
  assert.match(tarde.cuerpo, /Ese borrador ya se guardó, se descartó o caducó/);
});

test("a cap draft cancelled with «No guardar» still waits, and saving that cap settles it", async (t) => {
  const p = await puerta(t, { llamadas: [["preparar-acto", { acto: "tope-de-categoria", categoria: "gasto.restaurantes", monto_pesos: 1500 }]] });
  await p.como("titular");
  await (await p.preguntar({ pregunta: PREGUNTA })).fin;
  const abrir = formaDe(await p.tarjetas(), RUTAS.tarjetasPreparadoAbrir);
  const simulado = await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir });
  assert.equal(simulado.codigo, 200, simulado.cuerpo.replace(/<style>[\s\S]*?<\/style>/, "").slice(0, 500));
  assert.match(simulado.cuerpo, new RegExp(`<a class="k-action" href="${RUTAS.presupuesto}">No guardar</a>`));
  assert.equal((await p.pedir({ metodo: "GET", ruta: RUTAS.presupuesto })).codigo, 200, "«No guardar» goes back to the plan");
  assert.deepEqual(formaDe(await p.tarjetas(), RUTAS.tarjetasPreparadoAbrir), abrir, "the cancelled draft still waits");

  const otra = await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: abrir });
  const guardado = await p.pedir({ metodo: "POST", ruta: RUTAS.presupuestoLimitesGuardar, cuerpo: camposDe(otra.cuerpo, RUTAS.presupuestoLimitesGuardar) });
  assert.equal(guardado.codigo, 200, guardado.cuerpo.replace(/<style>[\s\S]*?<\/style>/, "").slice(0, 500));
  assert.match(guardado.cuerpo, /✓ Tu límite de .+ ahora es \$1,500 al mes/);
  assert.doesNotMatch(await p.tarjetas(), /Preparó tu CFO/, "saving its cap settles the draft");
});

test("a discarded draft is gone, and a forged id opens nothing", async (t) => {
  const p = await puerta(t, { llamadas: PAGO_PREPARADO });
  await p.como("titular");
  await (await p.preguntar({ pregunta: PREGUNTA })).fin;
  const descartar = formaDe(await p.tarjetas(), RUTAS.tarjetasPreparadoDescartar);
  assert.equal((await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: { id: "q-2031-04-10-9999" } })).codigo, 409);
  assert.equal((await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoDescartar, cuerpo: descartar })).codigo, 200);
  assert.doesNotMatch(await p.tarjetas(), /Preparó tu CFO/);
  assert.equal((await p.pedir({ metodo: "POST", ruta: RUTAS.tarjetasPreparadoAbrir, cuerpo: descartar })).codigo, 409);
});

test("the answer's destinations become «Ir a» buttons from a closed catalog; anything else is dropped", async (t) => {
  const p = await puerta(t, { destinos: ["funcion:pagos", "tarjeta:estado", "funcion:inventada", "tarjeta:preparado", "tarjeta:pago:tarjeta Z"] });
  await p.como("titular");
  await (await p.preguntar({ pregunta: PREGUNTA })).fin;
  const html = await p.tarjetas();
  const botones = [...html.matchAll(/<a class="k-boton" href="([^"]+)">Ir a «([^»]+)»<\/a>/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(botones, [["Ya lo pagué", RUTAS.pagos], ["Estados de cuenta", `${RUTAS.tarjetas}?ir=estado`], ["Preparó tu CFO", `${RUTAS.tarjetas}?ir=preparado`]]);
});

test("the CFO starts on Opus, and the conversation names the model", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  await (await p.preguntar({ pregunta: PREGUNTA })).fin;
  const argv = JSON.parse(readFileSync(p.e.log, "utf8")).argv;
  assert.equal(argv[argv.indexOf("--model") + 1], "opus");
  assert.match(await p.tarjetas(), /Modelo: Opus/);
});

test("payment and statement cards gain «Preguntar» for the administrator only; classification cards never do", async (t) => {
  const p = await puerta(t);
  await p.como("titular");
  const html = await p.tarjetas();
  const tarjetas = [...html.matchAll(/<article class="tj-tarjeta"[^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0]);
  const conBoton = tarjetas.filter((x) => x.includes("data-preguntar"));
  assert.ok(conBoton.length > 0, "the household has a payment that waits: the test would measure nothing without it");
  const fuentes = tarjetas.map((x) => [x.match(/data-fuente="([^"]+)"/)?.[1], x.includes("data-preguntar")]);
  assert.deepEqual(fuentes.filter(([f, ask]) => ask && ["clasificar", "grupo"].includes(f)), [], "a classification card never asks: the merchant is the person's alone");
  assert.ok(fuentes.every(([f, ask]) => !ask || ["asunto", "estado-faltante"].includes(f)), JSON.stringify(fuentes));
  const forma = formaDe(conBoton[0], RUTAS.tarjetasMensaje);
  assert.equal(forma.accion, "preguntar");
  assert.doesNotMatch(forma.texto, /Alfa|Beta|sint/, "the question that leaves names no real label");
  await p.como("pareja");
  assert.doesNotMatch(await p.tarjetas(), /data-preguntar/, "a role that does not ask has no button");
});

// FINC-402: asked from the phone, `tus-tarjetas` used to be blind to the statement cards the same page draws.
test("asked from the phone, the CFO counts the statement cards the phone draws, read from the household's own folder, and never names the account", async (t) => {
  const p = await puerta(t, { llamadas: [["tus-tarjetas", {}]], variante: "metas", carpetaDeEstados: true });
  await p.como("titular");
  const html = (await p.pedir({ metodo: "GET", ruta: RUTAS.tarjetas, consulta: { vista: "lista" } })).cuerpo;
  const deEstado = [...html.matchAll(/<article class="tj-tarjeta"[^>]*data-fuente="estado-faltante"[^>]*>[\s\S]*?<\/article>/g)].map((m) => textoDe(m[0]));
  assert.equal(deEstado.length, 1, "the savings account of `metas` has no statement yet: one card");
  assert.match(deEstado[0], /Falta el primer estado de Ahorro sint/);
  await (await p.preguntar({ pregunta: "¿Qué estados de cuenta me faltan?" })).fin;
  const [respuesta] = JSON.parse(readFileSync(p.e.log + ".sobres", "utf8"));
  const texto = respuesta.content[0].text;
  const sobre = JSON.parse(texto);
  assert.deepEqual([sobre.n_estados_faltantes, sobre.n_estados_atrasados, sobre.n_estados_por_incorporar], [deEstado.length, 0, 0]);
  assert.deepEqual(sobre.cobertura, { nivel: "parcial", exigibles: 1, cargados: 0 });
  assert.doesNotMatch(texto, /ahorro|banco-sint/i, "the account and its institution stay on the phone");
});
