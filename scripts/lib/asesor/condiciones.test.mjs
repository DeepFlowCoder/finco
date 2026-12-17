// tanda: rapida
// Intent (FINC-50, piece cfo-condiciones): one constant owns the conditions text; a saved confirmation is trusted only when its date is
// well formed and its wording is today's. The judge of the record is pure, so it is tested on typed records.
import test from "node:test";
import assert from "node:assert/strict";
import { CONDICIONES_DE_SALIDA, ORDEN_DE_CONDICIONES, estadoDeLaConfirmacion, lineasDeCondiciones, registroDeConfirmacion } from "./condiciones.mjs";

test("the constant says who receives the totals, what they look like, both retention cases, the API key and that finco cannot read the setting", () => {
  assert.deepEqual([...ORDEN_DE_CONDICIONES].sort(), Object.keys(CONDICIONES_DE_SALIDA).sort());
  const todo = lineasDeCondiciones().join(" ");
  for (const parte of [/cuenta de Claude con la que iniciaste sesión en esta Mac/, /ligados a ella|quedan ligados/, /exactos, bajo nombres inventados como «tarjeta A»/,
    /apagado, Anthropic no entrena/, /30 días/, /encendido, Anthropic puede conservarlos hasta cinco años y entrenar/, /llave de API/, /términos comerciales/, /no puede leer ese ajuste/]) {
    assert.match(todo, parte);
  }
});

test("a record written now is confirmed with its date; another wording, a bad date or broken JSON are not", () => {
  assert.deepEqual(estadoDeLaConfirmacion(registroDeConfirmacion("2026-12-17")), { estado: "confirmada", fecha: "2026-12-17" });
  assert.deepEqual(estadoDeLaConfirmacion(null), { estado: "sin-confirmar", fecha: null });
  assert.deepEqual(estadoDeLaConfirmacion('{"fecha":"2026-01-02","version":"00000000"}'), { estado: "texto-nuevo", fecha: "2026-01-02" });
  for (const malo of ['{"fecha":"ayer","version":"00000000"}', '{"fecha":"2026-01-02"}', "no es json", "[]", "null"]) {
    assert.deepEqual(estadoDeLaConfirmacion(malo), { estado: "ilegible", fecha: null }, malo);
  }
});
