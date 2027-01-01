// «Te esperan» and «Ratos libres», the two lanes of «Tus tarjetas» (the captain's ask of FINC-369, part ratos-libres). Every
// household here is the invented one of tests/fixtures/tablero-hogar in a temp folder. Intents:
//   · what is dated or blocks waits (payments, notices, the newest missing statement of each account); what has no date is a
//     free moment (uncategorized expenses, groups of one merchant, older missing statements); the switch counts each lane;
//   · the suggested category is the ledger's memory only; a merchant it does not know says «Comercio nuevo», offers the
//     categories and preselects none;
//   · one tap simulates through today's acts and saving writes; «Deshacer» in «Hechas» takes the answer back, a lone
//     expense's override or the rule a merchant's group wrote;
//   · a lone expense gets its card wherever the pending queue's weight puts its row (heavier rows with no card do not hide it);
//   · the row's marks use the existing labels through `etiquetasSimular/Guardar`, both dimensions kept;
//   · «Saltar» sends the card to the end and writes nothing; a missing statement is the administrator's only;
//   · the lane shows its progress (FINC-397): what the person resolved today out of that plus what is left, counted past the
//     deck's cap, today's answers by name, and the end of the lane; an answer comes back to the lane; nothing is stored for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { conHogar, desescapar } from "../../tests/herramientas/board-household.mjs";
import { HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerInsumos } from "./app-local/insumos.mjs";
import { agruparPorTarea } from "./puesta-a-punto.mjs";
import { reclasificar, filtrosDeCola } from "./acciones/reclasificar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { leerHechas } from "./tarjetas-hechas.mjs";
import { dirDelHogar } from "./acciones/aparatos.mjs";
import { repartir, rotar, tarjetasDeEstados, tarjetasDeClasificar, paraElRol, cuantasHayEnRatos, avanceDelRato } from "./app-local/ratos-libres.mjs";
import { openLedger, insertEstado, insertTransacciones } from "./ledger.mjs";

const tarjetasDe = (html) => [...html.matchAll(/<article class="tj-tarjeta" data-tarjeta="([^"]*)"[\s\S]*?<\/article>/g)].map((m) => ({ id: desescapar(m[1]), html: m[0] }));
const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [desescapar(m[1]), desescapar(m[2])]));
const formas = (html) => [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ accion: m[1], campos: ocultos(m[2]), html: m[2] }));
const ratos = { vista: "lista", c: "ratos" };
const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);

/** The pending rows of the invented household, heaviest first, as the queue lists them. */
const pendientes = (rutas) => reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes")).cola;

/** Confirms two of the household's three identical pending rows, so the memory knows the merchant and suggests for the third. */
function confirmarDos(rutas) {
  const est = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes"));
  const plan = reclasificar.simular(est, est.cola.slice(0, 2).map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
  assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
}

const conEtiquetas = (dir, rutas, app, extra = {}) => app({ rutas: { ...rutas, etiquetas: join(dir, "etiquetas.json") }, ...extra });

test("a merchant the memory does not know is «Comercio nuevo»: its categories are offered and none is preselected or filled", async () => {
  await conHogar(({ app }) => {
    const [c] = tarjetasDe(app()("GET", RUTAS.tarjetas, {}, ratos).cuerpo);
    assert.ok(c, "the group of three identical rows is one card");
    assert.match(c.html, /class="tj-estado">Comercio nuevo</);
    assert.match(c.html, /<details class="tj-otras" open>/, "the categories are open, there is nothing to confirm");
    assert.doesNotMatch(c.html, /k-boton is-filled/, "no filled «Sí» button: nobody suggests anything");
    assert.doesNotMatch(c.html, /Sí, es /);
    const categorias = formas(c.html).filter((f) => f.accion === RUTAS.decidirSimular);
    assert.ok(categorias.length > 10, "the household's categories are the buttons");
    assert.ok(categorias.every((f) => f.campos.tipo === "grupo" && f.campos.desde === "tarjetas"));
  });
});

test("a suggestion comes from the ledger's memory only, is a button and is never applied without the tap", async () => {
  await conHogar(({ dir, rutas, app }) => {
    confirmarDos(rutas);
    const antes = sha(rutas.store);
    const [fila] = pendientes(rutas);
    const html = app()("GET", RUTAS.tarjetas, {}, ratos).cuerpo;
    const c = tarjetasDe(html).find((x) => x.id === `categoria|${fila.linea_hash}`);
    assert.ok(c, "the last pending row has its own card");
    assert.match(c.html, /Sí, es Compras/);
    assert.match(c.html, /class="tj-estado">Rato libre</);
    assert.equal(sha(rutas.store), antes, "drawing the card writes nothing");
    assert.equal(leerHechas(dirDelHogar({ raiz: dir })).hechas.length, 0);
  });
});

test("one tap on a merchant's group saves a rule through today's acts, and «Deshacer» in «Hechas» takes that rule back", async () => {
  await conHogar(({ dir, rutas, app }) => {
    const p = app({ quien: "titular:mac" });
    const antes = sha(rutas.local);
    const reglas = () => (existsSync(rutas.local) ? JSON.parse(readFileSync(rutas.local, "utf8")).reglas.length : 0);
    const reglasAntes = reglas();
    const [acto] = formas(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular);
    const sim = p("POST", RUTAS.decidirSimular, { ...acto.campos, categoria: "gasto.compras" });
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.match(sim.cuerpo, /Antes de guardar/);
    assert.match(sim.cuerpo, /3 movimientos pasan de/);
    assert.equal(sha(rutas.local), antes, "simulating writes nothing");
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const g = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    assert.notEqual(sha(rutas.local), antes, "saving writes the rule");
    assert.equal(reglas(), reglasAntes + 1);
    assert.equal(tarjetasDe(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).length, 0, "the group is no longer open");
    const [hecha] = leerHechas(dirDelHogar({ raiz: dir })).hechas;
    assert.equal(hecha.persona, "titular");
    const deshacer = formas(p("GET", RUTAS.tarjetas, {}, { hechas: "1" }).cuerpo).find((f) => f.campos.tipo === "quitar-grupo");
    assert.ok(deshacer, "the group's answer has its «Deshacer», like a single expense's");
    assert.equal(deshacer.campos.grupo, acto.campos.grupo);
    const simDeshacer = p("POST", RUTAS.decidirSimular, deshacer.campos);
    assert.equal(simDeshacer.codigo, 200, simDeshacer.cuerpo.slice(0, 300));
    assert.match(simDeshacer.cuerpo, /3 movimientos pasan de <span title="gasto.compras">Compras<\/span> a <span title="sin-categoria">Sin categoría<\/span>/, "the undo is simulated over the ledger before it is saved");
    assert.equal(reglas(), reglasAntes + 1, "simulating the undo writes nothing");
    const [guardarDeshacer] = formas(simDeshacer.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const r = p("POST", RUTAS.decidirGuardar, guardarDeshacer.campos);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.match(r.cuerpo, /Quedó como estaba/);
    assert.equal(reglas(), reglasAntes, "the rule the card wrote is gone");
    assert.equal(tarjetasDe(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).length, 1, "the group's card is back");
    assert.equal(leerHechas(dirDelHogar({ raiz: dir })).hechas.length, 0, "and «Hechas» no longer lists it");
  });
});

test("«Deshacer» in «Hechas» takes a single row's answer back and the card returns", async () => {
  await conHogar(({ dir, rutas, app }) => {
    confirmarDos(rutas);
    const p = app({ quien: "titular:mac" });
    const [fila] = pendientes(rutas);
    const acto = formas(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).find((f) => f.accion === RUTAS.decidirSimular && f.campos.linea_hash === fila.linea_hash);
    const g = p("POST", RUTAS.decidirGuardar, { ...acto.campos, token: /name="token" value="([0-9a-f]{64})"/.exec(p("POST", RUTAS.decidirSimular, acto.campos).cuerpo)[1] });
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    assert.equal(pendientes(rutas).length, 0);
    const hechas = p("GET", RUTAS.tarjetas, {}, { hechas: "1" }).cuerpo;
    const deshacer = formas(hechas).find((f) => f.campos.tipo === "quitar-categoria");
    assert.equal(deshacer.campos.linea_hash, fila.linea_hash);
    const sim = p("POST", RUTAS.decidirSimular, deshacer.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.match(sim.cuerpo, /Antes de guardar/);
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const r = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.equal(pendientes(rutas).length, 1, "the row is pending again");
    assert.equal(leerHechas(dirDelHogar({ raiz: dir })).hechas.length, 0, "and «Hechas» no longer lists it");
  });
});

test("a lone expense past the pending queue's first page gets its card when heavier transfers fill that page, and it saves", async () => {
  await conHogar(({ rutas, app }) => {
    const db = openLedger(rutas.db);
    const huella = "e".repeat(64);
    const e = insertEstado(db, { institucion: "bbva", periodo: "2026-06", archivo: "2026-06.pdf", origen_sha256: huella, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    // Thirty-one transfers with no merchant in their text and one repeated amount: a group by amount, which has no card.
    const transferencias = Array.from({ length: 31 }, (_, i) => ({ fecha: `2026-06-${String((i % 28) + 1).padStart(2, "0")}`, descripcion: `0042 ${String(i).padStart(4, "0")}`, monto_centavos: -500000, moneda: "MXN" }));
    insertTransacciones(db, e, [...transferencias, { fecha: "2026-06-29", descripcion: "ZOKALO SINT", monto_centavos: -1000, moneda: "MXN" }], huella);
    db.close();
    const sola = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, { ...filtrosDeCola("pendientes"), limite: 100 }).cola.find((f) => f.descripcion === "ZOKALO SINT");
    assert.ok(sola && !pendientes(rutas).some((f) => f.linea_hash === sola.linea_hash), "the expense sits past the queue's first page");
    const p = app({ quien: "titular:mac" });
    const html = p("GET", RUTAS.tarjetas, {}, ratos).cuerpo;
    assert.match(html, /aria-current="page">Ratos libres <b>2<\/b>/, "the household's group and the lone expense");
    const carta = tarjetasDe(html).find((t) => t.id === `categoria|${sola.linea_hash}`);
    assert.ok(carta, "the lone expense has its card, so the deck holds what the count says");
    assert.equal(tarjetasDe(html).length, 2);
    const acto = formas(carta.html).find((f) => f.accion === RUTAS.decidirSimular && f.campos.categoria === "gasto.compras");
    const sim = p("POST", RUTAS.decidirSimular, acto.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const g = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    assert.match(g.cuerpo, /aria-current="page">Ratos libres <b>1<\/b>/, "its answer saves and the count goes down");
  });
});

test("the row's marks use the existing labels through the labels act, keep both dimensions and leave the category alone", async () => {
  await conHogar(({ dir, rutas, app }) => {
    confirmarDos(rutas);
    const p = conEtiquetas(dir, rutas, app, { quien: "titular:mac" });
    const [fila] = pendientes(rutas);
    const html = p("GET", RUTAS.tarjetas, {}, ratos).cuerpo;
    const marcas = formas(html).filter((f) => f.accion === RUTAS.etiquetasSimular);
    assert.equal(marcas.length, 2);
    assert.match(html, />Para mis padres</);
    assert.match(html, />Lo hizo mi hermano</);
    const [padres, hermano] = marcas;
    const sim = p("POST", RUTAS.etiquetasSimular, padres.campos);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 300));
    assert.match(sim.cuerpo, /Antes de guardar/);
    assert.match(sim.cuerpo, /Para mis padres/);
    assert.match(sim.cuerpo, /<b>\d+ de \d+<\/b>/, "the answer is drawn on «Tus tarjetas»");
    const [guardar] = formas(sim.cuerpo).filter((f) => f.accion === RUTAS.etiquetasGuardar);
    const antesCategoria = sha(rutas.store);
    const g = p("POST", RUTAS.etiquetasGuardar, guardar.campos);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    assert.match(g.cuerpo, /✓ Marca guardada/);
    assert.match(g.cuerpo, /data-tarjetas data-carril="ratos"/, "the mark's answer stays on «Ratos libres», beside its card");
    assert.equal(sha(rutas.store), antesCategoria, "the category store is untouched");
    const guardado = JSON.parse(readFileSync(join(dir, "etiquetas.json"), "utf8")).marcas.find((m) => m.linea_hash === fila.linea_hash);
    assert.equal(guardado.beneficiario, "padres");
    // The second mark is drawn from what was saved: it keeps «padres» and adds the brother.
    const despues = formas(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).filter((f) => f.accion === RUTAS.etiquetasSimular);
    assert.equal(despues[1].campos[`b.${fila.linea_hash}`], "1");
    assert.equal(despues[1].campos[`a.${fila.linea_hash}`], "hermano");
    assert.equal(hermano.campos[`a.${fila.linea_hash}`], "hermano");
    assert.match(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo, /aria-pressed="true">Para mis padres</);
  });
});

test("«Saltar» sends the card to the end of «Ratos libres» and writes nothing; the switch counts each lane", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDos(rutas);
    const p = app();
    const estado = () => [sha(rutas.db), sha(rutas.store), sha(rutas.local), sha(rutas.sesion)];
    const antes = estado();
    const html = p("GET", RUTAS.tarjetas, {}, { c: "ratos" }).cuerpo;
    assert.match(html, /data-carril="esperan"[^>]*>Te esperan <b>8<\/b>/);
    assert.match(html, /data-carril="ratos"[^>]*aria-current="page">Ratos libres <b>1<\/b>/);
    const saltar = /href="([^"]+)">Saltar</.exec(html)[1];
    assert.equal(desescapar(saltar), "/tarjetas?c=ratos&r=1");
    const [mismo, otra] = [p("GET", RUTAS.tarjetas, {}, { c: "ratos", r: "1" }), p("GET", RUTAS.tarjetas, {}, ratos)];
    assert.equal(tarjetasDe(mismo.cuerpo).length, 1, "with one card the lane wraps onto it");
    assert.equal(tarjetasDe(otra.cuerpo).length, 1);
    assert.deepEqual(estado(), antes, "nothing was written");
  });
});

test("the lanes: dated and blocking cards wait, the newest missing statement of each account waits, older ones are free moments", () => {
  const pendiente = (etiqueta, alcance) => ({ clase: "estado", via: "portal", motivo: "falta-descargar", alcance, entidad: "tarjeta", etiqueta, etapa: "por-descargar", objeto: { entidad: "tarjeta", etiqueta }, clave: `p-${etiqueta}-${alcance}` });
  const tareas = agruparPorTarea([pendiente("alfa sint", "2026-07"), pendiente("alfa sint", "2026-09"), pendiente("alfa sint", "2026-08"), pendiente("beta sint", "2026-09")]);
  const nombres = new Map([["tarjeta|alfa sint", "Alfa sint"], ["tarjeta|beta sint", "Beta sint"]]);
  const estados = tarjetasDeEstados(tareas, nombres);
  assert.deepEqual(estados.map((t) => t.titulo), [
    "Falta el estado de Alfa sint de septiembre 2026", "Falta el estado de Alfa sint de agosto 2026", "Falta el estado de Alfa sint de julio 2026", "Falta el estado de Beta sint de septiembre 2026",
  ]);
  const pago = { id: "agenda|x", fuente: "asunto", etiqueta: "Te espera", titulo: "Paga Alfa sint", vence: "2026-10-09", acciones: [] };
  const aviso = { id: "tablero|titular", fuente: "tablero", etiqueta: "Aviso", aviso: true, titulo: "Aviso", acciones: [] };
  const rato = tarjetasDeClasificar({ menu: [{ id: "gasto.compras" }], gastos: new Map([["h1", { linea_hash: "h1", descripcion: "CAFE SINT 0423", fecha: "2026-10-02", monto_centavos: -18500, sugerencia: null, etiqueta: null }]]), grupos: [{ id: "t|cargo|cafe", clave: "cafe", via: "cabeza", peso: 18500, filas: ["h1"], sugerida: null }] });
  const lanes = repartir([pago, aviso, ...estados, ...rato]);
  assert.deepEqual(lanes.esperan.map((t) => t.titulo), ["Paga Alfa sint", "Aviso", "Falta el estado de Alfa sint de septiembre 2026", "Falta el estado de Beta sint de septiembre 2026"]);
  assert.deepEqual(lanes.ratos.map((t) => t.titulo), ["Falta el estado de Alfa sint de agosto 2026", "Falta el estado de Alfa sint de julio 2026", "«CAFE SINT 0423»"]);
  assert.ok(estados.every((t) => t.acciones[0].texto === "Subir el PDF" && t.acciones[0].href === RUTAS.estados && t.acciones[0].guarda === RUTAS.estadosRecibirGuardar));
});

test("a missing-statement card shows only to the administrator", () => {
  const [estado] = tarjetasDeEstados(agruparPorTarea([{ clase: "estado", via: "portal", alcance: "2026-09", entidad: "tarjeta", etiqueta: "alfa sint", etapa: "por-descargar", objeto: { entidad: "tarjeta", etiqueta: "alfa sint" }, clave: "p-a" }]));
  const pago = { id: "agenda|x", titulo: "Paga", acciones: [] };
  assert.deepEqual(paraElRol([estado, pago], "capitan").map((t) => t.id), [estado.id, pago.id]);
  for (const rol of ["escritura", "lectura"]) assert.deepEqual(paraElRol([estado, pago], rol).map((t) => t.id), [pago.id], rol);
});

test("a merchant with a suggestion and one without, a group of several rows and one by recipient or repeated amount", () => {
  const fila = (h, d, m, s) => [h, { linea_hash: h, descripcion: d, fecha: "2026-10-03", monto_centavos: m, sugerencia: s ? { categoria: s } : null, etiqueta: h === "h2" ? { beneficiario: "padres", atribucion: "hermano" } : null }];
  const lectura = {
    menu: [{ id: "gasto.restaurantes" }, { id: "gasto.compras" }],
    gastos: new Map([fila("h1", "CAFE SINT 0423", -18500, "gasto.restaurantes"), fila("h2", "TLAPALERIA SINT 0077", -64000, null)]),
    grupos: [
      { id: "t|cargo|gasolina", clave: "gasolina", via: "cabeza", peso: 120000, filas: ["a", "b", "c"], sugerida: "gasto.compras" },
      { id: "t|cargo|tlapaleria", clave: "tlapaleria", via: "cabeza", peso: 64000, filas: ["h2"], sugerida: null },
      { id: "t|cargo|cafe", clave: "cafe", via: "cabeza", peso: 18500, filas: ["h1"], sugerida: null },
      { id: "i|cargo|bbva|9900", clave: null, via: "importe", peso: 9900, filas: ["x", "y"], sugerida: null },
      { id: "d|cargo|alguien", clave: "alguien", via: "destinatario", peso: 5000, filas: ["z"], sugerida: null },
    ],
  };
  const [grupo, nuevo, conMemoria, ...resto] = tarjetasDeClasificar(lectura);
  assert.equal(resto.length, 0, "a group by recipient or by repeated amount has no card");
  assert.equal(grupo.titulo, "¿«gasolina» es Compras?");
  assert.equal(grupo.importe, 120000);
  assert.deepEqual(grupo.acciones[0].campos, { grupo: "t|cargo|gasolina", categoria: "gasto.compras" });
  assert.equal(grupo.clasificar.marcas, null, "a group is marked row by row, not here");
  assert.equal(nuevo.etiqueta, "Comercio nuevo");
  assert.deepEqual(nuevo.acciones, []);
  assert.deepEqual(nuevo.clasificar.marcas, { hash: "h2", mes: "2026-10", padres: true, atribucion: "hermano" });
  assert.equal(conMemoria.titulo, "¿«CAFE SINT 0423» es Restaurantes?");
  assert.equal(conMemoria.acciones[0].texto, "Sí, es Restaurantes");
  const muchos = tarjetasDeClasificar({ menu: lectura.menu, gastos: new Map(), grupos: Array.from({ length: 30 }, (_, i) => ({ id: `t|cargo|g${i}`, clave: `g${i}`, via: "cabeza", peso: 100 - i, filas: ["a", "b"], sugerida: null })) });
  assert.equal(muchos.length, 12);
  assert.deepEqual(rotar([1, 2, 3], 1), [2, 3, 1]);
  assert.deepEqual(rotar([1, 2, 3], 4), [2, 3, 1]);
  assert.deepEqual(rotar([], 3), []);
});

test("no route changes class: the acts the cards use stay everyday ones", () => {
  for (const [m, r, c] of [["POST", RUTAS.decidirSimular, { tipo: "grupo" }], ["POST", RUTAS.decidirGuardar, { tipo: "quitar-categoria" }], ["POST", RUTAS.etiquetasSimular, {}], ["POST", RUTAS.etiquetasGuardar, {}], ["POST", RUTAS.colaSimular, {}], ["POST", RUTAS.gruposSimular, {}]]) {
    assert.equal(claseDeRuta(m, r, c), "cotidiana", `${m} ${r}`);
  }
  assert.equal(claseDeRuta("POST", RUTAS.estadosRecibirGuardar, {}), "solo-capitan");
});

// ── FINC-397 · the lane's progress ─────────────────────────────────────────────────────────────────

const avanceDe = (html) => /<div class="tj-avance" data-avance="([^"]*)"([^>]*)>([\s\S]*?)<\/div>/.exec(html);
/** Answers the first lone expense of the lane (with `categoria`, or its first button), simulating then saving as the card's buttons do. */
function contestar(p, categoria = null) {
  const [acto] = formas(p("GET", RUTAS.tarjetas, {}, ratos).cuerpo).filter((f) => f.accion === RUTAS.decidirSimular && f.campos.tipo === "categoria" && (!categoria || f.campos.categoria === categoria));
  const [guardar] = formas(p("POST", RUTAS.decidirSimular, acto.campos).cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
  return { acto, respuesta: p("POST", RUTAS.decidirGuardar, guardar.campos) };
}

test("the lane counts what the person resolved today against what is left, stays on the lane after an answer and ends it", async () => {
  await conHogar(({ dir, rutas, app }) => {
    confirmarDos(rutas);
    const p = app({ quien: "titular:mac" });
    const antes = p("GET", RUTAS.tarjetas, {}, { c: "ratos" }).cuerpo;
    const [, cuenta0, terminado0, tira0] = avanceDe(antes);
    assert.equal(cuenta0, "0/1");
    assert.equal(terminado0, "", "one card is left");
    assert.match(tira0, /Hoy llevas <b class="tj-avance-n">0<\/b> de 1/);
    assert.match(tira0, /<progress value="0" max="1"/);
    assert.equal(leerHechas(dirDelHogar({ raiz: dir })).hechas.length, 0, "drawing the strip writes nothing");
    const { respuesta } = contestar(p, "gasto.compras");
    assert.equal(respuesta.codigo, 200, respuesta.cuerpo.slice(0, 300));
    assert.match(respuesta.cuerpo, /<section class="tj" data-tarjetas data-carril="ratos"/, "the answer comes back to «Ratos libres», not to «Te esperan»");
    const [, cuenta1, terminado1, tira1] = avanceDe(respuesta.cuerpo);
    assert.equal(cuenta1, "1/1");
    assert.equal(terminado1, " data-terminado");
    assert.match(tira1, /Terminaste tus ratos libres\.<\/b> Hoy resolviste 1 tarjeta\./);
    assert.match(tira1, /<li><span aria-hidden="true">✓<\/span> «DESCRIPCION CENTINELA QZW» quedó en Compras\.<\/li>/, "today's answer reads as done");
    assert.doesNotMatch(respuesta.cuerpo, /No hay ratos libres pendientes/, "the finished lane says so instead of «nothing pending»");
    assert.equal(leerHechas(dirDelHogar({ raiz: dir })).hechas[0].titulo, "«DESCRIPCION CENTINELA QZW» quedó en Compras.", "«Hechas» keeps the done wording");
  });
});

test("«Deshacer» takes today's answer off the count; whoever only reads gets no progress strip", async () => {
  await conHogar(({ rutas, app }) => {
    confirmarDos(rutas);
    const p = app({ quien: "titular:mac" });
    contestar(p);
    const deshacer = formas(p("GET", RUTAS.tarjetas, {}, { hechas: "1" }).cuerpo).find((f) => f.campos.tipo === "quitar-categoria");
    const [guardar] = formas(p("POST", RUTAS.decidirSimular, deshacer.campos).cuerpo).filter((f) => f.accion === RUTAS.decidirGuardar);
    const r = p("POST", RUTAS.decidirGuardar, guardar.campos);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.equal(avanceDe(r.cuerpo)[1], "0/1", "the card is back and today's count is zero again");
    const lee = app({ quien: "visita:d-7" })("GET", RUTAS.tarjetas, {}, { c: "ratos" }).cuerpo;
    assert.match(lee, /Solo lees este hogar/);
    assert.equal(avanceDe(lee), null);
  });
});

test("a lane longer than its deck counts every card left, and each answer makes the count go down", async () => {
  await conHogar(({ rutas, app }) => {
    const db = openLedger(rutas.db);
    const sha = "f".repeat(64);
    const e = insertEstado(db, { institucion: "bbva", periodo: "2026-06", archivo: "2026-06.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    // Fifteen merchants nobody categorized, one row each: with the household's own group they are sixteen cards for a deck of twelve.
    insertTransacciones(db, e, [..."ABCDEFGHIJKLMNO"].map((l, i) => ({ fecha: `2026-06-${String(i + 1).padStart(2, "0")}`, descripcion: `ZOK${l}IM SINT`, monto_centavos: -(20000 + i * 1000), moneda: "MXN" })), sha);
    db.close();
    const p = app({ quien: "titular:mac" });
    const html = p("GET", RUTAS.tarjetas, {}, { c: "ratos" }).cuerpo;
    assert.match(html, /aria-current="page">Ratos libres <b>16<\/b>/);
    assert.match(html, /<b>1 de 12<\/b>/);
    assert.match(html, /Ves 12 a la vez; al resolverlas llegan las que siguen\./);
    assert.equal(avanceDe(html)[1], "0/16");
    const { respuesta } = contestar(p);
    assert.match(respuesta.cuerpo, /aria-current="page">Ratos libres <b>15<\/b>/, "the answered card leaves the count although another fills the deck");
    assert.equal(avanceDe(respuesta.cuerpo)[1], "1/16");
  });
});

test("today's progress is the asking person's category answers of their local day; an unreadable journal is a gap, not zero", () => {
  const hecha = (persona, dia, tipo = "categoria", id = `categoria|${persona}${dia}`) => ({ tipo, id, titulo: `t ${id}`, quien: persona, persona, en: `${dia}T12:00:00Z`, dia });
  const diario = { ok: true, hechas: [hecha("titular", "2026-10-07"), hecha("pareja", "2026-10-07"), hecha("titular", "2026-10-06"), hecha("titular", "2026-10-07", "pago", "pago|x"), hecha("titular", "2026-10-07", "categoria", "grupo|t|cargo|cafe")] };
  const a = avanceDelRato({ diario, persona: "titular", hoy: "2026-10-07", quedan: 4 });
  assert.deepEqual(a, { legible: true, llevas: 2, quedan: 4, hechas: [{ id: "categoria|titular2026-10-07", titulo: "t categoria|titular2026-10-07" }, { id: "grupo|t|cargo|cafe", titulo: "t grupo|t|cargo|cafe" }] });
  assert.equal(avanceDelRato({ diario, persona: "pareja", hoy: "2026-10-07", quedan: 4 }).llevas, 1);
  assert.deepEqual(avanceDelRato({ diario: { ok: false }, persona: "titular", hoy: "2026-10-07", quedan: 4 }), { legible: false, quedan: 4 });
  const muchos = Array.from({ length: 30 }, (_, i) => ({ id: `t|cargo|g${i}`, clave: `g${i}`, via: "cabeza", peso: 100 - i, filas: ["a", "b"], sugerida: null }));
  const deck = tarjetasDeClasificar({ menu: [{ id: "gasto.compras" }], gastos: new Map(), grupos: muchos });
  const estadoViejo = { id: "estado|x", fuente: "estado-faltante", antiguo: true };
  assert.equal(cuantasHayEnRatos([estadoViejo, ...deck], deck, 30), 31, "the deck of twelve plus the eighteen it leaves out, plus the statement");
  assert.equal(cuantasHayEnRatos([estadoViejo, ...deck], deck, undefined), 13, "without the queue's total only the shown cards count");
});
