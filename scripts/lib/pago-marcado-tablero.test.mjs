// FINC-218, part pago-marcado: what a mark leaves on the board's «Por decidir», on «Ya lo pagué» and on «Tu semana» when it covers
// only part of a payment, or belongs to a period that has gone by. The full mark and its undo are the journey of
// `pago-marcado-recorrido.test.mjs`. Invented household only (tests/fixtures/tablero-hogar).
import test from "node:test";
import assert from "node:assert/strict";
import { conHogar, tarjetas } from "../../tests/herramientas/board-household.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";

const token = (html) => /name="token" value="([0-9a-f]{64})"/.exec(html)?.[1];
async function marcar(app, campos, extra) {
  const sim = await app(extra)("POST", RUTAS.pagosSimular, campos);
  const g = await app(extra)("POST", RUTAS.pagosGuardar, { ...campos, token: token(sim.cuerpo) });
  assert.equal(g.codigo, 200);
}
const filaDePagos = (html, etiqueta) => textoVisible(html.split('<div class="mq-pago"').find((f) => f.includes(`<b>${etiqueta}</b>`)) ?? "");

test("a partial mark keeps the rest of the payment due, with the amount left", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "3000" });
    const filas = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    const alfa = filas.find((t) => /Paga Alfa sint/.test(t));
    assert.ok(alfa, `Alfa deja de ofrecerse con un pago parcial: ${filas.join(" | ")}`);
    assert.match(alfa, /\$5,000/);
    assert.match(alfa, /ya marcaste \$3,000/);
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)), "un pago parcial no se da por hecho");
    const pagos = (await app()("GET", RUTAS.pagos)).cuerpo;
    assert.match(filaDePagos(pagos, "Alfa sint"), /Pagué el total/);
    assert.match(filaDePagos(pagos, "Alfa sint"), /ya marcaste \$3,000/);
    const semana = (await app()("GET", RUTAS.semana)).cuerpo;
    assert.match(textoVisible(semana), /Te espera Vence Tarjeta · Alfa sint/);
  });
});

test("a payment marked for one due date is offered again for the next one", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" });
    assert.doesNotMatch(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
    // The 9 Oct due date has gone by: the card's next payment is another period and nobody has marked it.
    const despues = (await app({ hoy: "2026-10-10" })("GET", RUTAS.pagos)).cuerpo;
    assert.match(filaDePagos(despues, "Alfa sint"), /vence el 9 nov/);
    assert.match(filaDePagos(despues, "Alfa sint"), /Pagué el total/);
  });
});
