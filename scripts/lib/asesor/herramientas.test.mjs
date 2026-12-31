import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  proximosCortes, alcanzaEsteMes, deudaTotal, gastoPorCategoria,
  porQueSubioLaDeuda, cuandoLibreDeDeudas, escenarioDeRecorte,
  queFaltaVerificar, NOMBRES_DE_HERRAMIENTA,
} from "./herramientas.mjs";

const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("../../../tests/fixtures/asesor/modelo-sintetico.json", import.meta.url)), "utf8"));
const crudos = fixture.tarjetas.concat(fixture.prestamos).map((x) => x.etiqueta);

function noFiltraEtiquetasCrudas(valor) {
  const texto = JSON.stringify(valor);
  for (const etiqueta of crudos) assert.equal(texto.includes(etiqueta), false, `se filtró ${etiqueta}`);
}

test("las trece herramientas están declaradas (las ocho de §asesor-A1, las tres de la entrevista de §asesor-A8 y las dos de las tarjetas, FC-Entry 116)", () => {
  assert.equal(NOMBRES_DE_HERRAMIENTA.length, 13);
  assert.equal(new Set(NOMBRES_DE_HERRAMIENTA).size, 13);
  for (const n of ["siguiente-pregunta", "proponer-cambio", "propuestas-pendientes", "tus-tarjetas", "preparar-acto"]) assert.equal(NOMBRES_DE_HERRAMIENTA.includes(n), true, n);
});

test("proximos-cortes compone el calendario y sólo emite mes/día", () => {
  const r = proximosCortes(fixture);
  assert.equal(r.cortes[0].deuda, "tarjeta A");
  assert.match(r.cortes[0].pago_mes, /^\d{4}-\d{2}$/);
  assert.equal("proximoPago" in r.cortes[0], false);
  noFiltraEtiquetasCrudas(r);
});

test("alcanza-este-mes usa la capacidad ya construida", () => {
  const r = alcanzaEsteMes(fixture, { nivel: "moderado" });
  assert.equal(r.veredicto, "alcanza");
  assert.equal(r.abono_disponible_centavos, 65000);
});

test("deuda-total compone totalDeuda y ordenPayoff", () => {
  const r = deudaTotal(fixture, { metodo: "avalancha" });
  assert.equal(r.deuda_centavos, 200000);
  assert.deepEqual(r.orden.map((x) => x.deuda), ["tarjeta A", "préstamo 1"]);
  noFiltraEtiquetasCrudas(r);
});

test("gasto-por-categoria agrega filas sintéticas por mes", () => {
  const r = gastoPorCategoria(fixture, { mes: "2031-03" });
  assert.equal(r.por_categoria["gasto.restaurantes"], 20000);
  assert.equal(r.por_necesidad.necesario, 90000);
});

test("por-que-subio-la-deuda declara que el ledger sólo permite atribución total", () => {
  const r = porQueSubioLaDeuda(fixture, { mes: "2031-03" });
  assert.equal(r.delta_total_centavos, 20000);
  assert.equal(r.direccion, "sube");
  assert.equal(r.atribucion, "no-disponible");
});

test("cuando-libre-de-deudas compone el motor y seudonimiza su desglose", () => {
  const r = cuandoLibreDeDeudas(fixture, { abonoMensualCentavos: 70000 });
  assert.match(r.saldado_todo_mes, /^\d{4}-\d{2}$/);
  assert.deepEqual(r.por_deuda.map((x) => x.deuda), ["tarjeta A", "préstamo 1"]);
  noFiltraEtiquetasCrudas(r);
});

test("escenario-de-recorte calcula el delta con capacidadDeAbono", () => {
  const r = escenarioDeRecorte(fixture, { categoria: "gasto.restaurantes", factor: 0.5 });
  assert.equal(r.factor_pct, 50);
  assert.equal(r.delta_abono_centavos, 12500);
});

test("que-falta-verificar devuelve sólo identidades genéricas", () => {
  const r = queFaltaVerificar(fixture);
  assert.equal(r.salidas.length, 4);
  assert.equal(r.salidas.every((x) => ["confiable", "sin-datos", "no-confiable"].includes(x.estado)), true);
  noFiltraEtiquetasCrudas(r);
});

test("las herramientas son puras sobre el fixture", () => {
  const antes = JSON.stringify(fixture);
  deudaTotal(fixture);
  gastoPorCategoria(fixture, { mes: "2031-03" });
  assert.equal(JSON.stringify(fixture), antes);
});
