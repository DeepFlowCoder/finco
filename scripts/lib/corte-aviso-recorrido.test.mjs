// tanda: lenta
// Journey of the cut-off notice (FINC-218, part corte-aviso): a card's cut-off is a notice, not a task. On the board the filled
// button goes to the first row that asks for an act, and on «Tu semana» the same row has no link. The real app runs on a
// loopback port over an invented household (tests/fixtures/tablero-hogar/sembrar.mjs). Invented data only.
import test from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { abrirInstalacionSembrada, asuntosDeSemana, textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";

test("journey · the cut-off is a notice on «Tu semana» and never takes the board's filled button", { timeout: 300000 }, async () => {
  const A = await abrirInstalacionSembrada();
  try {
    const semana = await A.web.get("/semana");
    assert.equal(semana.codigo, 200);
    const corte = asuntosDeSemana(semana.cuerpo).find((a) => /Corta Tarjeta · Alfa sint/.test(a.texto));
    assert.ok(corte, "«Tu semana» lists the cut-off");
    assert.match(corte.texto, /aviso: lo que compres desde hoy entra al siguiente estado/);
    assert.equal(corte.enlaces, 0, "the notice carries no link");
    assert.doesNotMatch(corte.texto, /Abrir/);
    const vence = asuntosDeSemana(semana.cuerpo).find((a) => /Vence Tarjeta · Alfa sint/.test(a.texto));
    assert.equal(vence.enlaces, 1, "a due payment keeps its link");

    const tablero = await A.web.get("/tablero");
    const filas = [...tablero.cuerpo.matchAll(/<article class="pd-tarjeta[\s\S]*?<\/article>/g)].map((m) => m[0]);
    assert.ok(filas.length > 0);
    assert.ok(!filas.some((f) => /Corta /.test(textoVisible(f)) && /<a |<button/.test(f)), "no cut-off row on the board carries a button");
    assert.ok(filas[0].includes("is-filled") && /Ya lo pagué/.test(filas[0]), "the filled button is on the first row with an act");
    assert.equal(filas.filter((f) => f.includes("is-filled")).length, 1);
    assert.deepEqual(A.intentosDeRed(), [], "nothing left the Mac");
  } finally { await A.cerrarApp(); rmSync(A.dir, { recursive: true, force: true }); }
});
