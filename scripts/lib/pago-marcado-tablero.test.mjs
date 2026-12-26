// FINC-218, part pago-marcado: what a mark leaves on the board's «Por decidir», on «Ya lo pagué» and on «Tu semana» when it
// covers only part of a payment, when the model cannot let it move the figure, when it belongs to a period that has gone by,
// and for each role. The full mark and its undo are the journey of `pago-marcado-recorrido.test.mjs`.
// Invented household only (tests/fixtures/tablero-hogar).
import test from "node:test";
import assert from "node:assert/strict";
import { conHogar, tarjetas } from "../../tests/herramientas/board-household.mjs";
import { textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { openLedger } from "./ledger.mjs";

const token = (html) => /name="token" value="([0-9a-f]{64})"/.exec(html)?.[1];
async function marcar(app, campos, extra) {
  const sim = await app(extra)("POST", RUTAS.pagosSimular, campos);
  const g = await app(extra)("POST", RUTAS.pagosGuardar, { ...campos, token: token(sim.cuerpo) });
  assert.equal(g.codigo, 200);
}
const filaDePagos = (html, etiqueta) => textoVisible(html.split('<div class="mq-pago"').find((f) => f.includes(`<b>${etiqueta}</b>`)) ?? "");

test("exactly half of a payment marked keeps the other half due, with the amount left", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "4000" });
    const filas = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    const alfa = filas.find((t) => /Paga Alfa sint/.test(t));
    assert.ok(alfa, `Alfa is gone after half was marked: ${filas.join(" | ")}`);
    assert.match(alfa, /\$4,000 mín\. \$0/);
    assert.match(alfa, /ya marcaste \$4,000/);
    assert.doesNotMatch(alfa, /del estado de cuenta de sep 2026/, "what is left is a calculated figure, not the statement's");
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)), "half a payment is not done");
    const pagos = (await app()("GET", RUTAS.pagos)).cuerpo;
    assert.match(filaDePagos(pagos, "Alfa sint"), /Pagué el total/);
    assert.match(filaDePagos(pagos, "Alfa sint"), /ya marcaste \$4,000/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Te espera Vence Tarjeta · Alfa sint/);
  });
});

test("a mark the model cannot let move the figure (a refinancing whose loan does not exist) offers nothing as paid", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    db.prepare("INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, declarado_en, traspaso_de) VALUES (?,?,?,?,?,?,?)")
      .run("tarjeta", "Alfa sint", "2026-10-06", 800000, "otro", "2026-10-06", "Prestamo inexistente sint");
    db.close();
    const filas = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    assert.ok(filas.some((t) => /Paga Alfa sint .*\$8,000/.test(t)), `the board hides Alfa for a mark that moves nothing: ${filas.join(" | ")}`);
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)));
    assert.match(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
  });
});

test("a payment marked for one due date is offered again for the next one, on both screens", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" });
    assert.doesNotMatch(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
    // The 9 Oct due date has gone by: the card's next payment is another period and nobody has marked it.
    const despues = app({ hoy: "2026-10-10" });
    const pagos = (await despues("GET", RUTAS.pagos)).cuerpo;
    assert.match(filaDePagos(pagos, "Alfa sint"), /vence el 9 nov/);
    assert.match(filaDePagos(pagos, "Alfa sint"), /Pagué el total/);
    const filas = tarjetas((await despues("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)), "the 9 Oct mark does not close the 9 Nov payment");
  });
});

const PAREJA = "pareja@ejemplo.invalid";
const personas = (rol) => [{ login: "titular@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];
const juezDe = (rol) => { const lista = personas(rol); return (m, r, c) => ({ ok: juzgarPermisoHogar({ login: PAREJA, metodo: m, ruta: r, cuerpo: c }, lista).ok, clase: claseDeRuta(m, r, c) }); };

test("«Deshacer» follows the role: a role that can write keeps it, a read-only role loses the row, on the phone and in the Mac's pair face", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" });
    const html = (await app()("GET", RUTAS.tablero)).cuerpo;
    for (const enLaMac of [false, true]) {
      const cara = (rol) => caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol }, clase: juezDe(rol), enLaMac });
      const escritura = tarjetas(cara("escritura")).map(textoVisible).find((t) => /Pagaste Alfa sint/.test(t));
      assert.match(escritura ?? "", /Deshacer/, `a writing role loses «Deshacer» (enLaMac ${enLaMac})`);
      assert.ok(!tarjetas(cara("lectura")).some((t) => /Pagaste Alfa sint/.test(textoVisible(t))), `a read-only role keeps the done row (enLaMac ${enLaMac})`);
    }
  });
});
