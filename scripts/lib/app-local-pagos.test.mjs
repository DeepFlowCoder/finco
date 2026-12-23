// Tests de P6 «Pagos hechos» de la app local (SPEC-finanzas§pago-hecho-4), sobre ledgers SINTÉTICOS:
//   · simular NO escribe y enseña el antes/después con su TOKEN;
//   · guardar re-simula, compara el token y escribe por el CLI HIJO — con el monto por STDIN, jamás
//     en el argv del hijo;
//   · IDENTIDAD terminal↔app (criterio 6): la MISMA marca por las dos puertas deja los MISMOS bytes en
//     `pago_hecho` (salvo `id`), también la que toma el monto del modelo y también el retiro;
//   · un ledger que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado } from "./app-local/contrato.mjs";
import { openLedger, leerPagosHechos } from "./ledger.mjs";
import { ledgerDePagosEnDisco, marcarDirecto, estadoConMovimientos, HOY_SINT } from "./pago-hecho-sintetico.mjs";
import { argumentosDelHijo } from "./acciones/pagos-hechos.mjs";
import { correr } from "./verificar-receptor.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { fechaConAnio } from "./fecha-palabras.mjs";
import { sembrarHogar, HOY as HOY_HOGAR } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { efectosDePagos } from "./pago-hecho.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const HOY = hoyLocal();
const AYER = (() => { const f = new Date(); f.setDate(f.getDate() - 1); return hoyLocal(f); })();

function app(opts) {
  const { dir, ruta } = ledgerDePagosEnDisco(opts);
  const aux = mkdtempSync(join(tmpdir(), "app-pagos-"));
  const ctx = (extra = {}) => ({
    rutas: { db: ruta, local: join(aux, "local.json"), store: join(aux, "store.json"), sesion: join(aux, "sesion.json"), taxonomia: join(ROOT, "taxonomy.json") },
    raiz: null,
    hoy: HOY, apagar: () => {}, ...extra,
  });
  const pedir = (metodo, r, cuerpo = {}, extra = {}) => manejar({ metodo, ruta: r, cuerpo, ctx: ctx(extra) });
  return { ruta, pedir, limpiar: () => { rmSync(dir, { recursive: true, force: true }); rmSync(aux, { recursive: true, force: true }); } };
}
const filas = (ruta) => { const db = openLedger(ruta); try { return leerPagosHechos(db); } finally { db.close(); } };
/** Los BYTES de una marca, salvo el `id` (que depende del orden de inserción de cada ledger). */
const bytes = (f) => JSON.stringify([f.entidad, f.etiqueta, f.fecha, f.centavos, f.tipo, f.fuente, f.declarado_en, f.retirado_en, f.retiro_motivo]);
const token = (html) => html.match(/name="token" value="([0-9a-f]{64})"/)?.[1] ?? null;

test("P6 · ver: la lista de lo por pagar (la MISMA de la terminal), cero JavaScript, y cada deuda con su formulario de simular", () => {
  const a = app();
  try {
    const r = a.pedir("GET", RUTAS.pagos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.doesNotMatch(r.cuerpo, /<script|\bon[a-z]+=|:\/\//i);
    assert.equal((r.cuerpo.match(new RegExp(`action="${RUTAS.pagosSimular}"`, "g")) ?? []).length, 6, "tarjeta · préstamo · gasto fijo, cada uno con su formulario de botones y el de «Otro monto»");
    assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.pagosGuardar}"`), "un botón de guardar sin simulación no existe");
  } finally { a.limpiar(); }
});

const sinMarcado = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
/** The Antes and Después cells of one row of the preview table, as the person reads them. */
const celdasDe = (html, rotulo) => {
  assert.match(html, /<thead><tr><th><\/th><th[^>]*>Antes<\/th><th[^>]*>Después<\/th><\/tr><\/thead>/, "the columns read Antes then Después");
  const fila = html.match(new RegExp(`<tr><td>${rotulo}</td><td[^>]*>([^<]*)</td><td[^>]*>([^<]*)</td></tr>`));
  return fila ? [fila[1], fila[2]] : null;
};
/** The receipt of the last act and one refusal notice, as the person reads them. */
const acuseDe = (html) => decodificar(html.match(/<div class="acuse">([^<]*)<\/div>/)?.[1] ?? "");
const avisoDe = (html, clase) => decodificar((html.match(new RegExp(`<div class="marca-hueco" data-hueco="${clase}">([\\s\\S]*?)</div>`))?.[1] ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const decodificar = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The forms of one page with their controls, as a browser would read them. */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, accion, dentro]) => ({
    accion, dentro,
    controles: [...dentro.matchAll(/<input\b([^>]*)>|<button\b([^>]*)>([^<]*)<\/button>/g)].map(([, i, b, texto]) => {
      const attrs = i ?? b;
      return {
        boton: b != null, texto: texto ?? "", tipo: /\btype="([^"]+)"/.exec(attrs)?.[1] ?? (b != null ? "submit" : "text"),
        nombre: /\bname="([^"]*)"/.exec(attrs)?.[1] ?? null, valor: decodificar(/\bvalue="([^"]*)"/.exec(attrs)?.[1] ?? ""), apagado: /\bdisabled\b/.test(attrs),
      };
    }),
  }));
}
/** What a browser sends: every named, enabled field and the pressed button; Enter in a field presses the form's first button. */
function envio(form, { boton = null, escribe = {} } = {}) {
  const botones = form.controles.filter((c) => c.boton && c.tipo === "submit" && !c.apagado);
  const pulsado = boton == null ? botones[0] : botones.find((c) => c.texto === boton);
  assert.ok(pulsado, `no hay botón «${boton ?? "(el primero)"}» activo en el formulario`);
  const cuerpo = {};
  for (const c of form.controles) if (!c.boton && c.nombre && !c.apagado) cuerpo[c.nombre] = c.nombre in escribe ? escribe[c.nombre] : c.valor;
  for (const [, nombre, primera] of form.dentro.matchAll(/<select name="([^"]+)"><option value="([^"]*)"/g)) cuerpo[nombre] = nombre in escribe ? escribe[nombre] : primera;
  if (pulsado.nombre) cuerpo[pulsado.nombre] = pulsado.valor;
  return cuerpo;
}
const renglon = (html, etiqueta) => formularios(html.split(/<div class="mq-pago"[^>]*>/).find((t) => t.startsWith(`<div><b>${etiqueta}</b>`)) ?? "");
const formDe = (html, accion) => formularios(html).find((f) => f.accion === accion);
/** simulate → save with what the page itself offers, as a person would do. */
async function marcarComoPersona(a, etiqueta, { boton, forma = 0, escribe = {}, ejecutar } = {}) {
  const inicio = a.pedir("GET", RUTAS.pagos);
  const form = renglon(inicio.cuerpo, etiqueta)[forma];
  const pedido = envio(form, { boton, escribe });
  const sim = a.pedir("POST", form.accion, pedido);
  assert.equal(sim.codigo, 200, sinMarcado(sim.cuerpo));
  const antes = filas(a.ruta).length;
  const guardar = formDe(sim.cuerpo, RUTAS.pagosGuardar);
  assert.ok(guardar, "tras ver qué cambiaría hay un botón de guardar");
  const g = await a.pedir("POST", RUTAS.pagosGuardar, envio(guardar), ejecutar ? { ejecutar } : {});
  return { pedido, sim, antes, g };
}

test("FINC-61 · «Ya lo pagué» shows one row per payment with its date in words, its buttons and nothing chosen beforehand", () => {
  const a = app();
  try {
    const r = a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT });
    assert.equal(r.codigo, 200, r.cuerpo);
    const botones = (etiqueta) => renglon(r.cuerpo, etiqueta).flatMap((f) => [...f.dentro.matchAll(/<(?:button|summary)[^>]*>([^<]*)</g)].map((b) => b[1]));
    assert.deepEqual(botones("Azul"), ["Pagué el total", "El mínimo", "Cambiar el día", "Otro monto", "Ver qué cambiaría"]);
    assert.deepEqual(botones("Auto"), ["Pagué lo previsto", "Cambiar el día", "Otro monto", "Ver qué cambiaría"]);
    assert.deepEqual(botones("Renta"), ["Pagué lo previsto", "Cambiar el día", "Otro monto", "Ver qué cambiaría"]);
    assert.match(r.cuerpo, /<small>Tarjeta · vence el \d{1,2} (?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)<\/small>/);
    assert.match(r.cuerpo, /\$10,000<\/span><small>no vigente<\/small>[\s\S]*?para no generar intereses · el mínimo \$500/, "el total, antes que el mínimo, y su vigencia dicha");
    assert.doesNotMatch(r.cuerpo, /<select name="tipo"|selected|checked/, "ningún tipo llega elegido");
    assert.doesNotMatch(r.cuerpo.replace(/<select name="motivo">[\s\S]*?<\/select>/g, ""), /<option/, "sin marcas no hay otra lista que elegir");
    assert.doesNotMatch(sinMarcado(r.cuerpo), /gasto_fijo|\(del modelo\)|simular|2026-1\d-\d\d/);
    assert.match(sinMarcado(r.cuerpo), /Te queda para pagar/);
    assert.match(sinMarcado(r.cuerpo), /Ya pagaste[\s\S]*ya descontó de lo que tenías \(una mensualidad ya descontada no se resta dos veces\); sin gastos fijos ni traspasos/, "the base says what was left out of the figure");
    assert.match(sinMarcado(r.cuerpo), /el mínimo \$500 \(~ declarado\)/, "a declared minimum never reads as a documented one");
    assert.match(sinMarcado(r.cuerpo), /los datos de esta tarjeta aún no están verificados con su estado de cuenta/, "the card's closed gate is said beside its amounts");
  } finally { a.limpiar(); }
});

test("FINC-61 · the read-only role sees every payment’s name, kind, day and amount, and no form", () => {
  const a = app();
  try {
    const html = a.pedir("GET", RUTAS.pagos).cuerpo;
    const lectura = caraDelHogar(html, { persona: { nombre: "Ana", rol: "lectura" }, clase: () => ({ ok: false, clase: "solo-capitan" }) });
    assert.doesNotMatch(lectura, /<form\b[^>]*action="\/pagos\//);
    const t = sinMarcado(lectura);
    for (const x of ["Azul", "Tarjeta · vence el", "$10,000", "Auto", "Préstamo", "$2,353.67", "Renta", "Gasto fijo", "$12,000"]) assert.ok(t.includes(x), `quien sólo lee no ve «${x}»`);
  } finally { a.limpiar(); }
});

test("FINC-61 · each button carries the model’s payment through to saving: total, minimum, a loan’s and a fixed cost’s planned amount", async () => {
  // The last field is the receipt after «· el <day>»: the card has a document that can see it, the loan and the fixed cost do not.
  const esperado = [["Azul", "Pagué el total", "pngi", 1000000, ["$10,000", "$0"], "· ~ declarado"], ["Azul", "El mínimo", "minimo", 50000, ["$10,000", "$9,500"], "· ~ declarado"], ["Auto", "Pagué lo previsto", "previsto", 235367, ["$2,353.67", "$0"], "· sin documento que lo vea"], ["Renta", "Pagué lo previsto", "previsto", 1200000, ["$12,000", "$0"], "· sin documento que lo vea"]];
  for (const [etiqueta, boton, tipo, centavos, porPagar, estado] of esperado) {
    const a = app();
    try {
      const { pedido, sim, antes, g } = await marcarComoPersona(a, etiqueta, { boton });
      assert.equal(pedido.tipo, tipo);
      assert.equal(antes, 0, "ver qué cambiaría no escribe");
      const visto = sinMarcado(sim.cuerpo);
      const cara = { Azul: "Tarjeta", Auto: "Préstamo", Renta: "Gasto fijo" }[etiqueta];
      assert.match(visto, new RegExp(`Qué cambiaría · ${cara} ${etiqueta}`));
      const monto = "\\$" + (centavos / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
      const clase = { pngi: "el total, para no generar intereses", minimo: "el mínimo", previsto: "lo previsto" }[tipo];
      assert.match(visto, new RegExp(`Pagado el\\s+${fechaConAnio(HOY)}\\s+·\\s+${monto}\\s+·\\s+${clase}`), "before confirming, the person sees the amount and kind of this button");
      assert.deepEqual(celdasDe(sim.cuerpo, "Por pagar de esta deuda"), porPagar, "the Antes and Después cells of this payment, whole");
      assert.equal(g.codigo, 200, sinMarcado(g.cuerpo));
      const [f] = filas(a.ruta);
      assert.deepEqual([f.etiqueta, f.tipo, f.centavos, f.fecha], [etiqueta, tipo, centavos, HOY]);
      assert.equal(acuseDe(g.cuerpo), `✓ Marcado: pago #1 · ${cara} ${etiqueta} · el ${fechaConAnio(HOY)} ${estado}`, "the receipt says the mark's state once, never «· ·»");
      assert.doesNotMatch(sinMarcado(g.cuerpo), /gasto_fijo|2026-\d\d-\d\d/, "el acuse habla en palabras");
    } finally { a.limpiar(); }
  }
});

test("FINC-61 · «Otro monto»: the typed amount wins, by the button and by Enter in the field", async () => {
  for (const boton of ["Ver qué cambiaría", null]) {
    const a = app();
    try {
      const { pedido, sim, antes, g } = await marcarComoPersona(a, "Azul", { forma: 1, boton, escribe: { monto: "1234.50", fecha: AYER } });
      assert.match(sinMarcado(sim.cuerpo), new RegExp(`Pagado el\\s+${fechaConAnio(AYER)}\\s+·\\s+\\$1,234\\.50`), "the typed day and amount reach the preview");
      assert.deepEqual(celdasDe(sim.cuerpo, "Por pagar de esta deuda"), ["$10,000", "$8,765.50"]);
      assert.deepEqual([pedido.tipo, pedido.monto], ["otro", "1234.50"]);
      assert.equal(antes, 0);
      assert.equal(g.codigo, 200, sinMarcado(g.cuerpo));
      const [f] = filas(a.ruta);
      assert.deepEqual([f.tipo, f.centavos, f.fecha], ["otro", 123450, AYER]);
    } finally { a.limpiar(); }
  }
});

test("FINC-61 · «Cambiar el día» travels with the planned-amount button: the mark lands on that day", async () => {
  const a = app();
  try {
    const { g } = await marcarComoPersona(a, "Renta", { boton: "Pagué lo previsto", escribe: { fecha: AYER } });
    assert.equal(g.codigo, 200, sinMarcado(g.cuerpo));
    assert.deepEqual([filas(a.ruta)[0].tipo, filas(a.ruta)[0].fecha], ["previsto", AYER]);
  } finally { a.limpiar(); }
});

test("FINC-61 · saving without the token of what was seen writes nothing and does not say «simular»", async () => {
  const a = app();
  try {
    const sim = a.pedir("POST", RUTAS.pagosSimular, envio(renglon(a.pedir("GET", RUTAS.pagos).cuerpo, "Renta")[0], { boton: "Pagué lo previsto" }));
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { ...envio(formDe(sim.cuerpo, RUTAS.pagosGuardar)), token: "0".repeat(64) });
    assert.equal(g.codigo, 409);
    assert.equal(filas(a.ruta).length, 0);
    const aviso = avisoDe(g.cuerpo, "simulacion-caducada");
    assert.match(aviso, /^↻ Cambió mientras mirabas: Algo cambió desde que viste este pago \(tus pagos o tus cuentas\), así que no se guardó nada\. \S/);
    assert.doesNotMatch(aviso, /\.\./, "each sentence of the notice ends once");
    assert.equal(aviso.match(/pulsa otra vez el botón/gi)?.length, 1, `the notice says once which button to press: ${aviso}`);
    assert.doesNotMatch(sinMarcado(g.cuerpo), /simul|simulacion-caducada/i);
  } finally { a.limpiar(); }
});

test("FINC-61 · an existing mark shows its year, its retirement speaks in words and the reason is the only list", async () => {
  const a = app();
  try {
    const { g } = await marcarComoPersona(a, "Renta", { boton: "Pagué lo previsto" });
    assert.equal(g.codigo, 200);
    const r = a.pedir("GET", RUTAS.pagos);
    assert.match(sinMarcado(r.cuerpo), /Gasto fijo Renta\s+· pagado el \d{1,2} \w{3} \d{4}/);
    assert.match(r.cuerpo, /<select name="motivo"><option value="error-de-captura">error de captura/);
    const retiro = formDe(r.cuerpo, RUTAS.pagosRetirarSimular);
    const sim = a.pedir("POST", RUTAS.pagosRetirarSimular, envio(retiro));
    const ret = await a.pedir("POST", RUTAS.pagosRetirarGuardar, envio(formDe(sim.cuerpo, RUTAS.pagosRetirarGuardar)));
    assert.equal(ret.codigo, 200, sinMarcado(ret.cuerpo));
    assert.match(sinMarcado(ret.cuerpo), /✓ Pago #1 retirado \(error de captura\): queda en tu historia/);
    assert.doesNotMatch(sinMarcado(ret.cuerpo), /error-de-captura/);
  } finally { a.limpiar(); }
});

test("receipt 0532 · in «Los pagos que marcaste» a retired payment says its sentence once, and a live mark keeps the line its effect adds", async () => {
  const dir = mkdtempSync(join(tmpdir(), "app-pagos-hogar-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: ROOT, variante: "completo" });
    const ctx = { rutas: { db, local: join(dir, "l.json"), store: join(dir, "s.json"), sesion: join(dir, "se.json"), taxonomia: join(ROOT, "taxonomy.json") }, raiz: dir, hoy: HOY_HOGAR, apagar: () => {} };
    const a = { ruta: db, pedir: (metodo, ruta, cuerpo = {}, extra = {}) => manejar({ metodo, ruta, cuerpo, ctx: { ...ctx, ...extra } }) };
    for (const etiqueta of ["Alfa sint", "Renta sint"]) {
      const { g } = await marcarComoPersona(a, etiqueta, { boton: "Ver qué cambiaría", forma: 1, escribe: { monto: "1234.50" } });
      assert.equal(g.codigo, 200, sinMarcado(g.cuerpo));
    }
    assert.equal((await marcarComoPersona(a, "Nomina sint", { boton: "Pagué lo previsto" })).g.codigo, 200);
    const lista = a.pedir("GET", RUTAS.pagos).cuerpo;
    for (const id of ["1", "2"]) {
      const sim = a.pedir("POST", RUTAS.pagosRetirarSimular, envio(formularios(lista).find((f) => f.accion === RUTAS.pagosRetirarSimular && f.dentro.includes(`name="id" value="${id}"`))));
      assert.equal((await a.pedir("POST", RUTAS.pagosRetirarGuardar, envio(formDe(sim.cuerpo, RUTAS.pagosRetirarGuardar)))).codigo, 200);
    }
    const r = a.pedir("GET", RUTAS.pagos).cuerpo;
    const caja = (id) => sinMarcado(r.match(new RegExp(`<div class="caja" data-marca="${id}"[^>]*>([\\s\\S]*?)</div>`))?.[1] ?? "");
    for (const [id, deuda] of [["1", "Tarjeta Alfa sint"], ["2", "Gasto fijo Renta sint"]]) {
      assert.match(caja(id), new RegExp(`#${id} ${deuda}`));
      assert.equal(caja(id).match(/la retiraste: se conserva como historia y no mueve ninguna cifra/g)?.length, 1, caja(id));
    }
    assert.match(caja("3"), /#3 Préstamo Nomina sint/);
    assert.match(caja("3"), /esta cifra es posterior al pago: ya lo trae, y restarlo otra vez sería contarlo dos veces/, "the effect line still shows when it says something the state does not");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("receipt 0533 · the preview's «Quedaría» line says once the sentence of a payment its statement contradicts, and keeps the line its effect adds", () => {
  const a = app();
  try {
    const db = openLedger(a.ruta);
    estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 650000, movimientos: [{ fecha: "2026-10-09", monto: 350000 }, { fecha: "2026-10-19", monto: -5000 }] });
    db.close();
    const inicio = a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT }).cuerpo;
    /** «Otro monto» filled in and «Ver qué cambiaría» pressed; the preview's line as the person reads it. */
    const quedaria = (etiqueta, escribe) => {
      const sim = a.pedir("POST", RUTAS.pagosSimular, envio(renglon(inicio, etiqueta)[1], { boton: "Ver qué cambiaría", escribe }), { hoy: HOY_SINT });
      assert.equal(sim.codigo, 200, sinMarcado(sim.cuerpo));
      return sinMarcado(sim.cuerpo.match(/<div class="sim">([\s\S]*?)<\/div>/)?.[1] ?? "");
    };
    const distinto = quedaria("Azul", { monto: "4000", fecha: "2026-10-08" });
    assert.match(distinto, /Quedaría\s+⚠ monto distinto/);
    assert.equal(distinto.match(/el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero de OTRO monto/g)?.length, 1, distinto);
    const ninguno = quedaria("Azul", { monto: "1200", fecha: "2026-10-01" });
    assert.match(ninguno, /Quedaría\s+⚠ no encontrado/);
    assert.equal(ninguno.match(/el estado de cuenta cubre esa fecha y no trae ningún pago en la ventana/g)?.length, 1, ninguno);
    assert.match(quedaria("Auto", { monto: "2500", fecha: "2026-09-10" }), /esta cifra es posterior al pago: ya lo trae, y restarlo otra vez sería contarlo dos veces/,
      "a loan payment older than the loan's checked balance keeps the line its effect adds");
  } finally { a.limpiar(); }
});

test("FINC-61 · the summary says what «Ya pagaste» counts and the model’s coverage", () => {
  const a = app();
  try {
    const t = sinMarcado(a.pedir("GET", RUTAS.pagos).cuerpo);
    assert.match(t, /Ya pagaste[\s\S]*?sin gastos fijos ni traspasos/);
    assert.match(t, /Te queda para pagar/);
    assert.match(t, /No puedo decir sobre cuántos documentos hablo/, "la cobertura del modelo se declara, también ciega");
  } finally { a.limpiar(); }
});

test("P6 · simular NO escribe: enseña el antes/después y el estado que la marca tendría, con su TOKEN", () => {
  const a = app();
  try {
    const r = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4000" });
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.ok(token(r.cuerpo));
    assert.match(r.cuerpo, /Quedaría <b>~ declarado<\/b>/);
    assert.match(r.cuerpo, /Lo que se debe, tras tus pagos<\/td><td class="num">\$10,000<\/td><td class="num">\$6,000</);
    assert.equal(filas(a.ruta).length, 0);
  } finally { a.limpiar(); }
});

test("P6 · guardar escribe por el HIJO con el monto por STDIN: el argv del hijo no lleva el monto", async () => {
  const a = app();
  try {
    const s = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17" });
    const llamadas = [];
    const ejecutar = (args, opts) => { llamadas.push({ args, entrada: opts.entrada }); return correr(args, opts); };
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17", token: token(s.cuerpo) }, { ejecutar });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(sinMarcado(g.cuerpo), /✓ Marcado: pago #1 · Tarjeta Azul · el \d{1,2} \w{3} \d{4}/);
    assert.equal(llamadas.length, 1);
    // The script path and the ledger sit under the checkout and temp folders, whose names can hold 4332
    // (a folder named after a task code); only the other arguments can carry the amount.
    const ownPaths = [CLI, a.ruta];
    assert.ok(!llamadas[0].args.filter((x) => !ownPaths.includes(x)).join(" ").includes("4332"), "the amount travelled in the child's argv");
    assert.equal(llamadas[0].entrada, "4332.17\n");
    assert.equal(filas(a.ruta)[0].centavos, 433217);
  } finally { a.limpiar(); }
});

test("P6 · CRITERIO 6, IDENTIDAD terminal↔app: la MISMA marca (tecleada, del modelo, y su retiro) deja los MISMOS bytes en `pago_hecho`", async () => {
  const term = ledgerDePagosEnDisco();
  const a = app();
  try {
    // terminal: las invocaciones que hace `ops/pagos.sh pague` / `desmarcar`
    const cli = (args, entrada = "") => spawnSync(process.execPath, [CLI, ...args, "--db", term.ruta], { encoding: "utf8", input: entrada });
    assert.equal(cli(["marcar-pago", "--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", AYER, "--tipo", "otro"], "4332.17\n").status, 0);
    assert.equal(cli(["marcar-pago", "--entidad", "gasto_fijo", "--etiqueta", "Renta", "--fecha", AYER, "--tipo", "previsto", "--del-modelo"]).status, 0);
    assert.equal(cli(["retirar-pago", "--id", "1", "--motivo", "duplicado"]).status, 0);
    // app: simular → guardar, con el token de lo simulado
    const otro = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17" };
    let s = a.pedir("POST", RUTAS.pagosSimular, otro);
    assert.equal((await a.pedir("POST", RUTAS.pagosGuardar, { ...otro, token: token(s.cuerpo) })).codigo, 200);
    const prev = { entidad: "gasto_fijo", etiqueta: "Renta", tipo: "previsto", fecha: AYER };
    s = a.pedir("POST", RUTAS.pagosSimular, prev);
    assert.match(s.cuerpo, /\$12,000\.00/, "el monto del modelo se VE en la simulación");
    assert.equal((await a.pedir("POST", RUTAS.pagosGuardar, { ...prev, token: token(s.cuerpo) })).codigo, 200);
    s = a.pedir("POST", RUTAS.pagosRetirarSimular, { id: "1", motivo: "duplicado" });
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.equal((await a.pedir("POST", RUTAS.pagosRetirarGuardar, { id: "1", motivo: "duplicado", token: token(s.cuerpo) })).codigo, 200);
    assert.deepEqual(filas(a.ruta).map(bytes), filas(term.ruta).map(bytes));
    assert.equal(filas(a.ruta).length, 2);
  } finally { rmSync(term.dir, { recursive: true, force: true }); a.limpiar(); }
});

test("P6 · un ledger que CAMBIÓ entre simular y guardar ⇒ 409 `simulacion-caducada`, y el hijo ni corre", async () => {
  const a = app();
  try {
    const pedido = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" };
    const s = a.pedir("POST", RUTAS.pagosSimular, pedido);
    const db = openLedger(a.ruta);
    marcarDirecto(db, { fecha: AYER, centavos: 777, declarado_en: HOY });
    db.close();
    let corrio = false;
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => { corrio = true; return { stdout: "" }; } });
    assert.equal(g.codigo, 409);
    assert.match(g.cuerpo, /simulacion-caducada/);
    assert.equal(corrio, false);
    assert.equal(filas(a.ruta).length, 1, "sólo la que entró por la otra vía");
  } finally { a.limpiar(); }
});

test("P6 · negativas NOMBRADAS: deuda que ya no está (409), tipo que no admite, monto vacío, marca duplicada (409) — nada escrito", () => {
  const a = app();
  try {
    const n = (cuerpo) => a.pedir("POST", RUTAS.pagosSimular, cuerpo);
    const r1 = n({ entidad: "tarjeta", etiqueta: "Nadie", tipo: "otro", fecha: AYER, monto: "1" });
    assert.equal(r1.codigo, 409);
    assert.match(r1.cuerpo, /deuda-cambio/);
    assert.match(n({ entidad: "prestamo", etiqueta: "Auto", tipo: "pngi", fecha: AYER }).cuerpo, /pago-rechazado/);
    assert.match(sinMarcado(n({ entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "" }).cuerpo), /el monto debe ser mayor que cero/);
    const db = openLedger(a.ruta);
    marcarDirecto(db, { fecha: AYER, centavos: 10000, declarado_en: HOY });
    db.close();
    const dup = n({ entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" });
    assert.equal(dup.codigo, 409);
    assert.match(dup.cuerpo, /marca-duplicada/);
    assert.match(sinMarcado(dup.cuerpo), /Ese mismo pago ya está marcado[^.]*\.[\s\S]*es el pago #1/, "the refusal names the mark it repeats, in the payment's words");
    assert.doesNotMatch(sinMarcado(dup.cuerpo), /marca viva/);
    assert.equal(filas(a.ruta).length, 1);
  } finally { a.limpiar(); }
});

test("FINC-61 · a refused payment speaks in payment words: no model, a busy lock, an invalid retire reason", async () => {
  const a = app();
  try {
    const roto = openLedger(a.ruta);
    roto.exec("DROP TABLE tarjeta");
    roto.close();
    const sinModelo = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "pngi" });
    assert.match(sinMarcado(sinModelo.cuerpo), /no se puede marcar ni retirar nada/);
    assert.doesNotMatch(sinMarcado(sinModelo.cuerpo), /simular/i);
    assert.match(sinMarcado(sinModelo.cuerpo), /finco no pudo leer tus deudas y gastos/, "the read cause is spoken in payment words, without claiming the household is empty");
    assert.doesNotMatch(sinMarcado(sinModelo.cuerpo), /sin-modelo-del-hogar|modelo-invalido|libro-ausente|todavía no hay deudas/);
  } finally { a.limpiar(); }
  const b = app();
  try {
    const pedido = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" };
    const s = b.pedir("POST", RUTAS.pagosSimular, pedido);
    let soltar;
    const espera = new Promise((ok) => { soltar = ok; });
    const primero = b.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => { await espera; return { stdout: "" }; } });
    const segundo = await b.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => ({ stdout: "" }) });
    soltar();
    await primero;
    assert.equal(segundo.codigo, 409);
    assert.match(sinMarcado(segundo.cuerpo), /Espera a que termine y vuelve a intentarlo/);
    assert.doesNotMatch(sinMarcado(segundo.cuerpo), /simular/i);
  } finally { b.limpiar(); }
  const c = app();
  try {
    const db = openLedger(c.ruta);
    marcarDirecto(db, { fecha: AYER, centavos: 10000, declarado_en: HOY });
    db.close();
    const r = c.pedir("POST", RUTAS.pagosRetirarSimular, { id: String(filas(c.ruta)[0].id), motivo: "inventado" });
    assert.match(sinMarcado(r.cuerpo), /el motivo del retiro no es uno de la lista/);
  } finally { c.limpiar(); }
});

test("P6 · el contrato de la página es FAIL-CLOSED: un estado sin glosa o con un estado de marca desconocido no se dibuja", () => {
  const base = { version: 1, pagina: "pagos", huecos: [], acuse: null, hoy: HOY, simulacion: null, veredicto: { mes: "2026-10" }, por_pagar: [], marcas: [] };
  assert.deepEqual(validarEstado(base), []);
  assert.ok(validarEstado({ ...base, marcas: [{ id: 1, entidad: "tarjeta", estado: "pagado", glosa: "una glosa larga", monto_centavos: 1 }] }).some((e) => /estado-desconocido/.test(e)));
  assert.ok(validarEstado({ ...base, simulacion: { ok: true, token: "x", antes: {}, despues: {} } }).some((e) => /sin-token/.test(e)));
  assert.deepEqual(argumentosDelHijo({ accion: "marcar", rutas: { db: "x" }, marca: { entidad: "tarjeta", etiqueta: "A", fecha: "2026-10-01", tipo: "otro", centavos: 5 } }).filter((x) => /^\d+(\.\d+)?$/.test(x)), [], "ningún número en el argv del hijo");
});

test("FINC-61 · the summary counts a loan payment in the month its due day pays, and says so in «Ya pagaste» and «Te queda para pagar»", () => {
  const resumen = (sql) => {
    const a = app();
    try {
      const db = openLedger(a.ruta);
      if (sql) db.exec(sql);
      marcarDirecto(db, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-18", centavos: 300000, tipo: "previsto", declarado_en: HOY_SINT });
      db.close();
      const t = sinMarcado(a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT }).cuerpo);
      return { pagaste: t.match(/Ya pagaste\s+(\S+)/)?.[1], queda: t.match(/Te queda para pagar\s+(\S+)/)?.[1] };
    } finally { a.limpiar(); }
  };
  const base = "UPDATE prestamo SET pago_mensual_centavos = 235367, dia_pago = ";
  assert.deepEqual(resumen(""), { pagaste: "$3,000", queda: "$27,000" }, "no due day: the whole payment is out of the $30,000 declared for October");
  assert.deepEqual(resumen(base + "25"), { pagaste: "$3,000", queda: "$27,000" }, "paid on the 18th for the due day of the 25th: October");
  assert.deepEqual(resumen(base + "5"), { pagaste: "$0", queda: "$30,000" }, "paid on the 18th after the due day of the 5th: it pays November, so October keeps its money");
});

test("FINC-61 · a loan and a fixed cost show the due day the model knows, and the month only when it knows none", () => {
  const sin = app();
  const con = app();
  try {
    const tarjetas = (a) => sinMarcado(a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT }).cuerpo);
    assert.match(tarjetas(sin), /Auto\s+Préstamo · octubre/);
    assert.match(tarjetas(sin), /Renta\s+Gasto fijo · octubre/);
    const db = openLedger(con.ruta);
    db.exec("UPDATE prestamo SET dia_pago = 25, pago_mensual_centavos = 235367; UPDATE gasto_fijo SET dia_pago = 28");
    db.close();
    assert.match(tarjetas(con), /Auto\s+Préstamo · vence el 25 oct/);
    assert.match(tarjetas(con), /Renta\s+Gasto fijo · vence el 28 oct/);
  } finally { sin.limpiar(); con.limpiar(); }
});

test("FINC-61 · a zero amount shows its figure and why nothing can be marked, an absent one shows «sin dato» and the model's gloss", async () => {
  const { paginaPagos } = await import("./app-local/pantallas/pagos.mjs");
  const celda = (c) => ({ estado: "calculado", vigente: true, registrable: false, ...c });
  const fila = (etiqueta, pngi) => ({ entidad: "tarjeta", etiqueta, vence: null, tipos: ["pngi", "minimo"], mes: "2026-10", montos: { pngi, minimo: null }, ficha_abierta: true });
  const html = sinMarcado(paginaPagos({
    hoy: HOY_SINT, marcas: [], simulacion: null, cobertura: null,
    veredicto: { disponible_centavos: null, disponible_origen: "", pagado_centavos: 0, mes: "2026-10" },
    por_pagar: [fila("Cero", celda({ centavos: 0 })), fila("Ausente", celda({ centavos: null, glosa: "falta el estado de cuenta" }))],
  }));
  assert.match(html, /Cero[\s\S]*?\$0[\s\S]*?no hay un pago que marcar con este monto/);
  assert.match(html, /Ausente[\s\S]*?— sin dato[\s\S]*?falta el estado de cuenta/);
});

test("FINC-61 · when the writer finds the duplicate at saving, the page keeps the cause and the mark's number in payment words", async () => {
  const a = app();
  try {
    const pedido = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" };
    const s = a.pedir("POST", RUTAS.pagosSimular, pedido);
    const acuse = { version: 1, ok: false, accion: "marcar-pago", motivo: "marca-duplicada", errores: ["marca-duplicada"], id: 7 };
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => ({ stdout: JSON.stringify(acuse) }) });
    assert.equal(g.codigo, 409);
    assert.match(sinMarcado(g.cuerpo), /Ese mismo pago ya está marcado[^.]*\.[\s\S]*es el pago #7/);
    assert.doesNotMatch(sinMarcado(g.cuerpo), /marca-duplicada|pago-rechazado/);
    const sinLibro = await a.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => ({ stdout: JSON.stringify({ version: 1, ok: false, motivo: "sin-ledger", errores: ["sin-ledger"] }) }) });
    assert.match(sinMarcado(sinLibro.cuerpo), /no se encuentra tu libro/);
  } finally { a.limpiar(); }
});

test("FINC-61 · a loan payment above its monthly payment: «Ya pagaste» counts only the excess against calculated money, the whole payment once its due day is still ahead, and «Te queda para pagar» follows", async () => {
  const dir = mkdtempSync(join(tmpdir(), "app-pagos-hogar-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: ROOT, variante: "completo" });
    const ctx = { rutas: { db, local: join(dir, "l.json"), store: join(dir, "s.json"), sesion: join(dir, "se.json"), taxonomia: join(ROOT, "taxonomy.json") }, raiz: dir, hoy: HOY_HOGAR, apagar: () => {} };
    const leer = () => {
      const t = sinMarcado(manejar({ metodo: "GET", ruta: RUTAS.pagos, cuerpo: {}, ctx }).cuerpo);
      return { disponible: t.match(/Para pagar deudas este mes\s+(\S+)\s+(\S+)/)?.slice(1), pagaste: t.match(/Ya pagaste\s+(\S+)/)?.[1], queda: t.match(/Te queda para pagar\s+(\S+)/)?.[1] };
    };
    assert.deepEqual(leer(), { disponible: ["$42,237.24", "calculado"], pagaste: "$0", queda: "$42,237.24" }, "before any mark");
    const e = openLedger(db);
    try {
      marcarDirecto(e, { entidad: "prestamo", etiqueta: "Nomina sint", fecha: "2026-10-05", centavos: 300000, tipo: "otro", declarado_en: HOY_HOGAR });
      assert.deepEqual(leer(), { disponible: ["$42,237.24", "calculado"], pagaste: "$2,047.24", queda: "$40,190" }, "$3,000 paid on a monthly payment of $952.76 already discounted: only the $2,047.24 excess counts");
      e.exec("UPDATE prestamo SET dia_pago = 25 WHERE etiqueta = 'Nomina sint'");
      assert.deepEqual(leer(), { disponible: ["$43,190", "calculado"], pagaste: "$3,000", queda: "$40,190" }, "with the due day of the 25th still ahead the plan lists the $952.76 and gives it back to the calculated money ($43,190): the whole $3,000 counts, and the remainder is the same $40,190");
    } finally { e.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── FINC-106 idea 1 · the interest each payment costs this month, beside its button and in the «Otro monto» preview ──
// Invented card «Azul»: balance $10,000, declared minimum $500, rate 45.5 %. By hand, one month: ($10,000 − $500) × 45.5 % ÷ 12 = $360.21,
// with 16 % IVA $417.84; after a typed $2,000, ($10,000 − $2,000) × 45.5 % ÷ 12 = $303.33, with IVA $351.86.

const interesBajo = (html, tipo) => html.match(new RegExp(`data-interes="${tipo}">([^<]*)<`))?.[1] ?? null;

test("FINC-106 · each card button carries what it costs in interest this month; a loan and a fixed cost carry none", () => {
  const a = app();
  try {
    const r = a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT });
    assert.equal(r.codigo, 200, r.cuerpo);
    const azul = renglon(r.cuerpo, "Azul").map((f) => f.dentro).join("");
    assert.equal(interesBajo(azul, "minimo"), "Interés este mes: al menos $417.84 con IVA");
    assert.equal(interesBajo(azul, "pngi"), "Sin interés este mes", "paying all of «para no generar intereses» truly costs nothing");
    for (const etiqueta of ["Auto", "Renta"]) assert.doesNotMatch(renglon(r.cuerpo, etiqueta).map((f) => f.dentro).join(""), /data-interes/, `${etiqueta} has no interest to show`);
    assert.match(sinMarcado(r.cuerpo), /es un piso: el banco cobra sobre el saldo diario promedio/);
  } finally { a.limpiar(); }
});

test("FINC-106 · the interest never draws a zero for a missing number: it says what is missing", () => {
  const a = app({ minimo: null });
  try {
    const r = a.pedir("GET", RUTAS.pagos, {}, { hoy: HOY_SINT });
    const minimo = interesBajo(r.cuerpo, "minimo");
    assert.match(minimo, /^Interés este mes: sin dato \(.+\)$/);
    assert.doesNotMatch(minimo, /\$/, "no amount, not even $0");
    assert.equal(interesBajo(r.cuerpo, "pngi"), "Sin interés este mes", "the other button still has its own, true figure");
  } finally { a.limpiar(); }
});

test("FINC-106 · «Otro monto» previews the interest of the typed amount, and a button's preview its own", () => {
  const a = app();
  try {
    const dosMil = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", monto: "2000", fecha: HOY });
    assert.equal(dosMil.codigo, 200, sinMarcado(dosMil.cuerpo));
    assert.equal(interesBajo(dosMil.cuerpo, "preview"), "Interés este mes: al menos $351.86 con IVA");
    const todo = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", monto: "10000", fecha: HOY });
    assert.equal(interesBajo(todo.cuerpo, "preview"), "Sin interés este mes");
    const minimo = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "minimo", fecha: HOY });
    assert.equal(interesBajo(minimo.cuerpo, "preview"), "Interés este mes: al menos $417.84 con IVA", "the same figure as beside the button");
    const prestamo = a.pedir("POST", RUTAS.pagosSimular, { entidad: "prestamo", etiqueta: "Auto", tipo: "previsto", fecha: HOY });
    assert.equal(interesBajo(prestamo.cuerpo, "preview"), null, "a loan's preview has no interest line");
  } finally { a.limpiar(); }
});

test("FINC-106 · the interest counts only what is still unpaid after the payments already marked", async () => {
  const a = app();
  try {
    await marcarComoPersona(a, "Azul", { forma: 1, escribe: { monto: "2000", fecha: AYER } });
    const r = a.pedir("GET", RUTAS.pagos, {}, {});
    // ($10,000 − $2,000 − $500) × 45.5 % ÷ 12 = $284.38, with IVA $329.88.
    assert.equal(interesBajo(r.cuerpo, "minimo"), "Interés este mes: al menos $329.88 con IVA");
  } finally { a.limpiar(); }
});

test("FINC-106 · the interest changes nothing a button sends or records: same fields, same mark, same child arguments", async () => {
  const a = app();
  try {
    const r = a.pedir("GET", RUTAS.pagos, {}, {});
    const [botones, otro] = renglon(r.cuerpo, "Azul");
    assert.deepEqual(botones.controles.map((c) => [c.nombre, c.valor, c.boton]), [
      ["entidad", "tarjeta", false], ["etiqueta", "Azul", false],
      ["tipo", "pngi", true], ["tipo", "minimo", true], ["fecha", HOY, false],
    ]);
    assert.deepEqual(otro.controles.map((c) => [c.nombre, c.valor]).filter(([n]) => n !== "fecha"), [["entidad", "tarjeta"], ["etiqueta", "Azul"], ["tipo", "otro"], ["monto", ""], [null, ""]]);
    const { sim } = await marcarComoPersona(a, "Azul", { boton: "El mínimo" });
    const guardar = formDe(sim.cuerpo, RUTAS.pagosGuardar);
    assert.deepEqual(guardar.controles.filter((c) => !c.boton).map((c) => [c.nombre, c.valor]).filter(([n]) => n !== "token"), [["entidad", "tarjeta"], ["etiqueta", "Azul"], ["tipo", "minimo"], ["fecha", HOY]]);
    const [f] = filas(a.ruta);
    assert.deepEqual([f.entidad, f.etiqueta, f.tipo, f.centavos, f.fecha], ["tarjeta", "Azul", "minimo", 50000, HOY]);
    assert.deepEqual(argumentosDelHijo({ accion: "marcar", rutas: { db: "/x/l.sqlite" }, marca: { entidad: "tarjeta", etiqueta: "Azul", fecha: HOY, tipo: "minimo" } }).slice(1),
      ["marcar-pago", "--db", "/x/l.sqlite", "--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", HOY, "--tipo", "minimo", "--json"]);
  } finally { a.limpiar(); }
});
