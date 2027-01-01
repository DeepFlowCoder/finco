// Intent: the card of a payment draft the CFO left reads as Spanish for every kind of payment («pago del mínimo», never
// «pago de el mínimo»). Fixture: sealed synthetic drafts in a temp audit folder with a throwaway key. Layer: the cards module
// over its real disk reader; the phone's door is covered by `tarjetas-cfo.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abrirPreparados } from "./asesor/preparados-disco.mjs";
import { sellarPreparado } from "./asesor/preparados.mjs";
import { tarjetasPreparadas } from "./app-local/preparados.mjs";

const CLAVE = "a".repeat(64);
const AHORA = new Date("2031-04-10T10:00:00-06:00");

test("a payment draft's card says «Preparó tu CFO» once and joins «pago» to each kind of payment as written Spanish", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "preparados-tarjetas-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "clave"), `${CLAVE}\n`, { mode: 0o600 });
  const tienda = abrirPreparados({ dir });
  const tipos = [["minimo", null], ["pngi", null], ["previsto", null], ["otro", "1234.50"]];
  tipos.forEach(([tipo, monto], i) => {
    const campos = { entidad: "tarjeta", etiqueta: "alias-sintetico-alpha", tipo, fecha: "2031-04-09", monto };
    tienda.escribirNueva(sellarPreparado({ acto: "pago-hecho", campos }, { id: `q-2031-04-10-000${i + 1}`, creado_en: "2031-04-10T09:00:00-06:00", clave: CLAVE }));
  });
  const tarjetas = tarjetasPreparadas({ bitacora: dir }, AHORA);
  const detalles = tarjetas.map((c) => c.detalle.match(/^Tu CFO entendió: (.*) hecho el 2031-04-09\./)?.[1]);
  assert.deepEqual(detalles, ["pago de $1,234.5", "pago de lo previsto", "pago para no generar intereses", "pago del mínimo"], "newest first");
  assert.deepEqual(tarjetas.map((c) => [c.etiqueta, c.juez]), Array(4).fill(["Te espera", "Preparó tu CFO"]), "the state tag names the state; only the judge line says who prepared it");
});
