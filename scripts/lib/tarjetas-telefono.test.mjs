// «Tus tarjetas», the phone's entry page (the captain's ask of FINC-369, part inicio-tarjetas). Every household here is the
// invented one of tests/fixtures/tablero-hogar in a temp folder. Intents:
//   · the page lists every matter the board's judges compose, uncapped, due dates first, then «Decide tú», then notices;
//   · each card says its state, judge and whom it waits for (the declared holder of its account, or «Cuenta del hogar»);
//   · one card at a time with «1 de N», or a list, with no script; the board's headline arrives as a notice;
//   · the read role sees the cards without buttons; an act simulates then saves through today's route and says who did it;
//   · the phone enters on the page, the Mac keeps entering on the board, and no page loses its way back.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { conHogar, desescapar } from "../../tests/herramientas/board-household.mjs";
import { countFilledButtons } from "../../tests/herramientas/arnes-reglas.mjs";
import { RUTAS, RUTAS_DE_ENTRADA, RUTA_DE_ENTRADA, RUTA_DE_ENTRADA_TELEFONO } from "./app-local/contrato.mjs";
import { destinoDeEntrada, leerInsumos, leerTablero } from "./app-local/insumos.mjs";
import { LECTURA_PARA_TARJETAS } from "./app-local/rutas/por-decidir.mjs";
import { TOPE_DE_TARJETAS } from "./app-local/por-decidir.mjs";
import { textoDeEspera, ordenarTarjetas, conEspera, mapaDeTitulares, componerHechas } from "./app-local/tarjetas.mjs";
import { titularDeDato } from "./pendientes-datos.mjs";
import { reclasificar, filtrosDeCola } from "./acciones/reclasificar.mjs";
import { openLedger, abrirLedgerLectura, leerTarjetas, leerPrestamos, leerParticipantes } from "./ledger.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { leerHechas } from "./tarjetas-hechas.mjs";
import { dirDelHogar } from "./acciones/aparatos.mjs";
import { manejar } from "./app-local/app.mjs";
import { ledgerDePagosEnDisco, marcarDirecto, HOY_SINT } from "./pago-hecho-sintetico.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const tarjetasDe = (html) => [...html.matchAll(/<article class="tj-tarjeta" data-tarjeta="([^"]*)"[\s\S]*?<\/article>/g)].map((m) => ({ id: desescapar(m[1]), html: m[0] }));
const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [desescapar(m[1]), desescapar(m[2])]));
const formas = (html) => [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ accion: m[1], campos: ocultos(m[2]) }));
const lista = { vista: "lista" };
const ratos = { vista: "lista", c: "ratos" };

function confirmarDosPendientes(rutas) {
  const est = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes"));
  const plan = reclasificar.simular(est, est.cola.slice(0, 2).map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
  assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
}

test("the page lists every open matter with no cap of 3 across its two lanes: dated first, then notices; the doubtful category is a free moment", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const r = app()("GET", RUTAS.tarjetas, {}, lista);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    const esperan = tarjetasDe(r.cuerpo);
    const libres = tarjetasDe(app()("GET", RUTAS.tarjetas, {}, ratos).cuerpo);
    assert.ok(esperan.length > TOPE_DE_TARJETAS, `the sample home has more than ${TOPE_DE_TARJETAS} waiting cards, the lane shows ${esperan.length}`);
    const estados = esperan.map((x) => /data-estado="([^"]+)"/.exec(x.html)[1]);
    const ultimaDeAccion = estados.findLastIndex((e) => e !== "aviso");
    assert.ok(estados.indexOf("aviso") > ultimaDeAccion, "every notice comes after every card that asks for something");
    const vence = esperan.findIndex((x) => /Paga /.test(x.html));
    assert.ok(vence >= 0 && esperan.slice(0, vence).every((x) => /Paga /.test(x.html)), "due payments come first");
    assert.ok(libres.some((x) => /data-estado="rato"/.test(x.html)), "the doubtful category waits in «Ratos libres»");
    assert.ok(!esperan.some((x) => /data-estado="rato"/.test(x.html)), "and not in «Te esperan»");
    assert.deepEqual(r.cuerpo.match(/<script[^>]*>/g), ['<script src="/tarjetas.js" defer>'], "the only script is the message box's, loaded by src");
  });
});

test("each card names its state, its judge and whom it waits for: the declared holder of its account, else the household", async () => {
  await conHogar(({ rutas, app }) => {
    const db = abrirLedgerLectura(rutas.db);
    let esperado;
    try { esperado = mapaDeTitulares({ tarjetas: leerTarjetas(db), prestamos: leerPrestamos(db), participantes: leerParticipantes(db) }); } finally { db.close(); }
    const pagos = tarjetasDe(app()("GET", RUTAS.tarjetas, {}, lista).cuerpo).filter((x) => /class="tj-juez">Agenda de pagos</.test(x.html) && /Paga /.test(x.html));
    assert.ok(pagos.length >= 2);
    for (const c of pagos) {
      assert.match(c.html, /class="tj-estado">Te espera</);
      assert.match(c.html, /class="tj-juez">Agenda de pagos</);
      const [, etiqueta] = /<h2 class="tj-titulo">Paga ([^<]+)<\/h2>/.exec(c.html);
      const dato = [...esperado].find(([k]) => k.endsWith(`|${etiqueta}`))?.[1];
      assert.ok(dato, `the ledger declares a holder for ${etiqueta}`);
      assert.match(c.html, new RegExp(`class="tj-espera"[^>]*>${textoDeEspera(dato).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}<`));
    }
  });
});

test("a holder is named only when the ledger declares one: shared accounts say «Cuenta del hogar», unknown ones say so", () => {
  const participantes = [{ id: 1, nombre: "Persona alfa" }, { id: 2, nombre: "Persona beta" }];
  const m = mapaDeTitulares({ tarjetas: [{ etiqueta: "A", participante_id: 1 }, { etiqueta: "B", titular: "mancomunada" }, { etiqueta: "C", participante_id: null }], prestamos: [], participantes });
  const base = (etiqueta) => ({ id: etiqueta, etiqueta: "Te espera", titulo: etiqueta, juez: "Agenda de pagos", acciones: [], cuenta: { entidad: "tarjeta", etiqueta } });
  const textos = conEspera(["A", "B", "C", "Z"].map(base), m).map((t) => textoDeEspera(t.espera));
  assert.deepEqual(textos, ["Espera a Persona alfa", "Cuenta del hogar", "Sin titular declarado", "Sin titular declarado"]);
  assert.equal(textoDeEspera(conEspera([{ ...base("Q"), cuenta: undefined }], m)[0].espera), "Cuenta del hogar");
  assert.deepEqual(titularDeDato({ participante_id: 2 }, participantes), { estado: "persona", persona: "Persona beta" });
});

test("one card at a time with «1 de N» and links, or a list; the board's headline arrives as a notice", async () => {
  await conHogar(({ app }) => {
    const p = app();
    const una = p("GET", RUTAS.tarjetas);
    const total = tarjetasDe(p("GET", RUTAS.tarjetas, {}, lista).cuerpo).length;
    assert.equal(tarjetasDe(una.cuerpo).length, 1);
    assert.match(una.cuerpo, new RegExp(`<b>1 de ${total}</b>`));
    assert.match(una.cuerpo, new RegExp(`rel="next" href="/tarjetas\\?n=2"`));
    const segunda = p("GET", RUTAS.tarjetas, {}, { n: "2" });
    assert.match(segunda.cuerpo, new RegExp(`<b>2 de ${total}</b>`));
    assert.notEqual(tarjetasDe(segunda.cuerpo)[0].id, tarjetasDe(una.cuerpo)[0].id);
    assert.match(p("GET", RUTAS.tarjetas, {}, { n: "999" }).cuerpo, new RegExp(`<b>${total} de ${total}</b>`), "a page number past the end lands on the last card");
    const avisoDelTablero = tarjetasDe(p("GET", RUTAS.tarjetas, {}, lista).cuerpo).find((x) => x.id === "tablero|titular");
    assert.ok(avisoDelTablero, "the board's headline is a card");
    assert.match(avisoDelTablero.html, /data-estado="aviso"/);
    assert.match(avisoDelTablero.html, /class="tj-juez">Tablero del hogar</);
    assert.match(avisoDelTablero.html, new RegExp(`href="${RUTAS.tablero}"`));
  });
});

test("the board's headline says what the board says: the day's free amount from the same reading", async () => {
  await conHogar(({ rutas, app }) => {
    const t = leerTablero(rutas, { hoy: HOY, raiz: rutas.raiz, bitacora: join(rutas.raiz, "asesor"), ...LECTURA_PARA_TARJETAS(HOY) }).tablero;
    const d = t.hoy_.diario;
    const aviso = tarjetasDe(app()("GET", RUTAS.tarjetas, {}, lista).cuerpo).find((x) => x.id === "tablero|titular").html;
    const dineros = (aviso.match(/\$[\d,]+/g) ?? []).map((s) => Number(s.slice(1).replaceAll(",", "")) * 100);
    for (const c of [d.minimo.centavos, d.maximo.centavos]) assert.ok(dineros.includes(Math.abs(Math.round(c / 100) * 100)), `${c} appears in the notice`);
  });
});

test("the read role sees the cards without buttons, not an empty page; the write role keeps them", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDosPendientes(rutas);
    const html = app()("GET", RUTAS.tarjetas, {}, ratos).cuerpo;
    const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja sintética", rol }];
    const clase = (rol) => (m, r, c) => ({ ok: juzgarPermisoHogar({ login: "pareja@ejemplo.invalid", metodo: m, ruta: r, cuerpo: c }, personas(rol)).ok, clase: claseDeRuta(m, r, c) });
    const lectura = caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol: "lectura" }, clase: clase("lectura") });
    const escritura = caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol: "escritura" }, clase: clase("escritura") });
    assert.equal(tarjetasDe(lectura).length, tarjetasDe(html).length, "every card stays for the read role");
    assert.equal(formas(lectura).length, 0, "and none of its act buttons");
    assert.match(lectura, /Estás en modo lectura/);
    assert.ok(formas(escritura).some((f) => f.accion === RUTAS.decidirSimular), "the write role keeps the category button");
  });
});

test("a card's act simulates, then saves through the board's own route, comes back here and records who did it", async () => {
  await conHogar(({ dir, rutas, app }) => {
    confirmarDosPendientes(rutas);
    const p = app({ quien: "titular:mac" });
    const [acto] = formas(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    assert.equal(acto.campos.desde, "tarjetas", "the button asks for its answer on this page");
    const sim = p("POST", RUTAS.decidirSimular, acto.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.match(sim.cuerpo, /Antes de guardar/);
    assert.match(sim.cuerpo, /<b>\d+ de \d+<\/b>/, "the answer is drawn on «Tus tarjetas», not on the board");
    assert.doesNotMatch(sim.cuerpo, /class="tablero"/);
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    assert.equal(guardar.campos.desde, "tarjetas");
    const g = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    assert.match(g.cuerpo, /✓ Corrección guardada/);
    assert.ok(!tarjetasDe(g.cuerpo).some((x) => x.id === `categoria|${acto.campos.linea_hash}`), "it is no longer open");
    const dir2 = dirDelHogar({ raiz: dir });
    const hechas = leerHechas(dir2);
    assert.equal(hechas.ok, true);
    assert.equal(hechas.hechas.length, 1);
    assert.equal(hechas.hechas[0].tipo, "categoria");
    assert.equal(hechas.hechas[0].persona, "titular");
    const hechasPagina = p("GET", RUTAS.tarjetas, {}, { hechas: "1" }).cuerpo;
    assert.match(hechasPagina, new RegExp(`<small>${hechas.hechas[0].quien} · `));
    assert.match(hechasPagina, />Hechas 1</);
  });
});

test("a payment marked in full on «Ya lo pagué» appears in «Hechas» with who marked it, and undoing it takes the row away", async () => {
  await conHogar(async ({ dir, app }) => {
    const campos = { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" };
    const token = (h) => /name="token" value="([0-9a-f]{64})"/.exec(h)[1];
    const sim = await app({ quien: "titular:mac" })("POST", RUTAS.pagosSimular, campos);
    const g = await app({ quien: "titular:mac" })("POST", RUTAS.pagosGuardar, { ...campos, token: token(sim.cuerpo) });
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    const diario = leerHechas(dirDelHogar({ raiz: dir }));
    assert.equal(diario.hechas.length, 1);
    assert.equal(diario.hechas[0].titulo, "Pagaste Alfa sint");
    const pagina = (await app()("GET", RUTAS.tarjetas, {}, { hechas: "1" })).cuerpo;
    assert.match(pagina, /Pagaste Alfa sint/);
    assert.match(pagina, new RegExp(`<small>El titular · `), "the row says who marked it");
    assert.match(pagina, /Deshacer/);
    const marca = diario.hechas[0].marca;
    const campoRetiro = { id: String(marca), motivo: "error-de-captura" };
    const retiro = await app({ quien: "titular:mac" })("POST", RUTAS.pagosRetirarSimular, campoRetiro);
    const r = await app({ quien: "titular:mac" })("POST", RUTAS.pagosRetirarGuardar, { ...campoRetiro, token: token(retiro.cuerpo) });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.doesNotMatch((await app()("GET", RUTAS.tarjetas, {}, { hechas: "1" })).cuerpo, /Pagaste Alfa sint/, "a retired mark leaves «Hechas»");
  });
});

test("a payment mark nobody recorded says so; one the journal knows names the person; a damaged journal is not credited", () => {
  const asuntos = [{ id: "agenda|x", estado: "hecho", juez: "agenda", titulo: "Pagaste", nota: "marcado hoy", pagado: { centavos: 100, marca: 7, etiqueta: "Alfa sint", entidad: "tarjeta" } }];
  const hecha = { tipo: "pago", id: "pago|7", titulo: "Pagaste Alfa sint", quien: "Persona alfa", persona: "titular", en: "2026-10-06T18:00:00Z", dia: "2026-10-06", marca: 7 };
  assert.equal(componerHechas({ asuntos, diario: { ok: true, hechas: [hecha] } })[0].quien, "Persona alfa");
  assert.equal(componerHechas({ asuntos, diario: { ok: true, hechas: [] } })[0].quien, "No se registró quién");
  assert.match(componerHechas({ asuntos, diario: { ok: false } })[0].quien, /No se pudo leer/);
  assert.deepEqual(componerHechas({ asuntos, diario: { ok: true, hechas: [hecha] } })[0].deshacer, { marca: 7 });
});

test("ordering: due dates ascending, then what asks with no date, then «Decide tú», then notices", () => {
  const c = (id, extra) => ({ id, etiqueta: "Te espera", acciones: [], ...extra });
  const orden = ordenarTarjetas([
    c("aviso", { aviso: true }), c("decide", { etiqueta: "Decide tú" }), c("sin-fecha", {}),
    c("vence-15", { vence: "2026-10-15" }), c("vence-09", { vence: "2026-10-09" }),
  ]).map((t) => t.id);
  assert.deepEqual(orden, ["vence-09", "vence-15", "sin-fecha", "decide", "aviso"]);
});

test("the phone enters on «Tus tarjetas» and the Mac on the board; the entry list is closed and holds both", () => {
  assert.equal(RUTA_DE_ENTRADA_TELEFONO, RUTAS.tarjetas);
  assert.ok(RUTAS_DE_ENTRADA.includes(RUTAS.tarjetas) && RUTAS_DE_ENTRADA.includes(RUTAS.tablero));
  assert.equal(destinoDeEntrada("/inventada", "/no/hay/libro.sqlite", { telefono: true }), "/tarjetas");
  assert.equal(destinoDeEntrada("/inventada", "/no/hay/libro.sqlite"), RUTA_DE_ENTRADA);
  assert.equal(destinoDeEntrada("/tarjetas", "/no/hay/libro.sqlite"), "/tarjetas");
});

test("signing in on the phone's door lands on «Tus tarjetas»; «Tus hogares» lists the household's people and their roles", async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "fc-tarjetas-hogar-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ, variante: "completo" });
  const ahora = new Date(`${HOY}T18:00:00Z`);
  const PAREJA = "pareja@ejemplo.invalid";
  const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login: PAREJA }) });
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol: "lectura" }]);
  abrirEnrolamiento(config.dir, "pareja", "CODIGO-SINT", ahora);
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const entrada = await manejador({ metodo: "POST", ruta: "/entrar", consulta: {}, cuerpo: { codigo: "CODIGO-SINT" }, remoto: "127.0.0.1", cabeceras });
  assert.equal(entrada.codigo, 303);
  assert.equal(entrada.cabeceras.location, RUTA_DE_ENTRADA_TELEFONO);
  cabeceras.cookie = entrada.cabeceras["set-cookie"].split(";")[0];
  const pedir = (ruta, consulta = {}) => manejador({ metodo: "GET", ruta, consulta, cuerpo: {}, remoto: "127.0.0.1", cabeceras });
  const pagina = await pedir(RUTAS.tarjetas, lista);
  assert.equal(pagina.codigo, 200, pagina.cuerpo.slice(0, 300));
  assert.ok(tarjetasDe(pagina.cuerpo).length > 0, "the read role gets cards");
  assert.equal(formas(pagina.cuerpo).length, 0);
  assert.match(pagina.cuerpo, /Hogar de Capitán sintético/, "the top bar names the household");
  assert.match(pagina.cuerpo, /Solo lees este hogar/);
  const hogares = await pedir(RUTAS.hogares);
  assert.equal(hogares.codigo, 200, hogares.cuerpo.slice(0, 300));
  assert.match(hogares.cuerpo, /Capitán sintético<\/b><span class="tj-rol" data-rol="capitan">Administra</);
  assert.match(hogares.cuerpo, /Pareja sintética<\/b><span class="tj-rol" data-rol="lectura">Solo lee</);
});

test("«Tus tarjetas» keeps one filled button, «Enviar» counted: in the list only the first card that asks for something fills it, and a reply's button takes it", async () => {
  await conHogar(({ app }) => {
    const p = app({ quien: "titular:mac" });
    for (const q of [{}, lista, { c: "ratos" }, ratos]) {
      const html = p("GET", RUTAS.tarjetas, {}, q).cuerpo;
      assert.ok(countFilledButtons(html) <= 1, `${JSON.stringify(q)}: ${countFilledButtons(html)} filled buttons`);
    }
    const cartas = tarjetasDe(p("GET", RUTAS.tarjetas, {}, lista).cuerpo);
    assert.deepEqual(cartas.filter((x) => x.html.includes("is-filled")).map((x) => x.id), [cartas[0].id], "the first card holds the page's main action");
    assert.match(cartas[1].html, /<a class="k-boton" href="[^"]*"[^>]*>Ya lo pagué<\/a>/, "a later card keeps its answer as a bordered button");
    const respuesta = p("POST", RUTAS.tarjetasMensaje, { texto: "¿cómo subo un estado de cuenta?" }).cuerpo;
    assert.equal(countFilledButtons(respuesta), 1);
    assert.match(respuesta, /<a class="k-boton is-filled" href="\/estados">Abrir «Tus estados de cuenta»<\/a>/);
  });
});

test("every page gains the way back to «Tus tarjetas», and the four-destination bottom bar is gone", async () => {
  await conHogar(({ app }) => {
    const p = app();
    for (const ruta of [RUTAS.tablero, RUTAS.gasto, RUTAS.presupuesto, RUTAS.registro, RUTAS.pagos, RUTAS.semana, RUTAS.hogares]) {
      const r = p("GET", ruta);
      assert.equal(r.codigo, 200, `${ruta}: ${r.cuerpo.slice(0, 200)}`);
      assert.match(r.cuerpo, new RegExp(`<a class="a-tarjetas" href="${RUTAS.tarjetas}">← Tus tarjetas</a>`), ruta);
      assert.doesNotMatch(r.cuerpo, /class="tabbar"/, ruta);
    }
    assert.doesNotMatch(p("GET", RUTAS.tarjetas).cuerpo, /class="a-tarjetas"/, "the page itself has nowhere to go back to");
  });
});
