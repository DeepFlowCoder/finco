// contrato-app-puerta.test — the numbered contract between the iPhone app and the door (docs/iphone.md, «Versions»).
// Intent: a door keeps accepting a contract number for at least 90 days after the release that replaced it (a TestFlight
// build lasts 90 days), and the app works with the door of the previous release, so «Volver» on the Mac never locks phones out.
import { test } from "node:test";
import assert from "node:assert/strict";

import { IPHONE_APP, CONTRATO } from "./app-local/contrato-aparatos.mjs";

const DIA_MS = 86_400_000;
const dias = (desde, hasta) => (Date.parse(hasta) - Date.parse(desde)) / DIA_MS;

/** The rule, over any history: the reasons it is broken, or none. */
export function violacionesDeGracia(historial, gracia = CONTRATO.gracia) {
  const v = [];
  historial.forEach((e, i) => {
    if (e.numero !== i + 1) v.push(`el contrato ${e.numero} no sigue al ${i}`);
    const reemplazado = i < historial.length - 1;
    if (reemplazado && !e.reemplazadoEn) v.push(`el contrato ${e.numero} fue reemplazado y no dice cuándo`);
    if (!reemplazado && (e.reemplazadoEn || e.aceptadoHasta)) v.push(`el contrato ${e.numero} es el vigente y no puede tener fin`);
    if (e.aceptadoHasta && dias(e.reemplazadoEn, e.aceptadoHasta) < gracia) v.push(`el contrato ${e.numero} se deja de aceptar a ${dias(e.reemplazadoEn, e.aceptadoHasta)} días de su reemplazo; el mínimo es ${gracia}`);
  });
  // The door's oldest accepted number has no gaps: every number from it to the current one is accepted.
  const aceptados = historial.filter((e) => !e.aceptadoHasta).map((e) => e.numero);
  if (aceptados.length === 0 || aceptados.at(-1) !== historial.at(-1)?.numero) v.push("la puerta no acepta su propio contrato");
  if (aceptados.some((n, i) => i > 0 && n !== aceptados[i - 1] + 1)) v.push("la puerta acepta un contrato y no el siguiente");
  return v;
}

test("the door's real history keeps every number for at least 90 days after its replacement", () => {
  assert.deepEqual(violacionesDeGracia(CONTRATO.historial), []);
  assert.equal(CONTRATO.numero, CONTRATO.historial.at(-1).numero);
  assert.ok(CONTRATO.minimo <= CONTRATO.numero);
});

test("the rule fails when a number is dropped early", () => {
  const roto = [
    { numero: 1, desde: "v1.13", reemplazadoEn: "2027-03-01", aceptadoHasta: "2027-05-15" },
    { numero: 2, desde: "v1.20", reemplazadoEn: null, aceptadoHasta: null },
  ];
  assert.match(violacionesDeGracia(roto).join("\n"), /75 días/);
  assert.deepEqual(violacionesDeGracia([{ ...roto[0], aceptadoHasta: "2027-05-30" }, roto[1]]), []);
  assert.deepEqual(violacionesDeGracia([{ ...roto[0], aceptadoHasta: null }, roto[1]]), []);
});

test("the app works with the door of the previous release", () => {
  const anterior = Math.max(0, IPHONE_APP.contract - 1);
  assert.ok(IPHONE_APP.oldestDoor <= anterior, "an app that asks for a newer door than the previous release locks phones out after «Volver»");
  assert.equal(IPHONE_APP.contract, CONTRATO.numero, "the app of a commit speaks the contract of the door of that commit");
});
