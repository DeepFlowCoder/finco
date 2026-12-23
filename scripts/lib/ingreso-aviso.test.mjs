// ingreso-aviso.test — «Agregar ingreso» shows its «No se guardó» notice with the look the app gives it. The notice
// class `pap-aviso` was defined only in the registro sheet, so this page drew it unboxed (FINC-141 c). The rule now
// lives in the sheet every screen gets; this reads the page the route serves on a failed simulation.

import { test } from "node:test";
import assert from "node:assert/strict";

import { paginaIngreso } from "./app-local/pantallas/ingreso.mjs";

test("the failed-save notice of «Agregar ingreso» is drawn by a rule in the page's own stylesheet", () => {
  const html = paginaIngreso({
    tecleado: { etiqueta: "Sueldo", modalidad: "observado", neto: "" },
    simulacion: { ok: false, errores: [{ glosa: "Falta el neto mensual" }] },
  });
  assert.match(html, /<div class="pap-aviso" role="alert">/);
  const estilo = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  assert.match(estilo, /\.pap-aviso\{[^}]*border:1px solid var\(--t-ojo\)/);
});
