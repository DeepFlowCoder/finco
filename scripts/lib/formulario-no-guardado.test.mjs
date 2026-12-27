// When the household is busy or moved, saving the form's draft is refused. The person gets the
// same form back with what they typed and a notice that it was NOT saved, never a bare error page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { borradorDeCuerpo } from "./formulario-nomina.mjs";
import { paginaFormulario } from "./formulario-nomina-paginas.mjs";

test("the form drawn after a refused save keeps what was typed and says it was not saved", () => {
  const tecleado = borradorDeCuerpo({ etiqueta: "pareja", "ingreso.monto": "12345.67" }, {}).valores;
  assert.ok(Object.keys(tecleado).length > 0, "the typed body yields values to hand back");
  const html = paginaFormulario({ etiqueta: "pareja", valores: tecleado, borrador: { tipo: "no-guardado" } });
  assert.match(html, /No se pudo guardar lo que escribiste/);
  assert.match(html, /12345.67/, "the typed value is still in the form");
  assert.doesNotMatch(html, /Guardado el/, "it never claims a save that did not happen");
});
