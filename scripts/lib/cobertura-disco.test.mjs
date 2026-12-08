// Tests de cobertura-disco — el armado de insumos, contra un árbol SINTÉTICO.
//
// Todo lo que se lee acá lo fabrica el propio test en un directorio temporal: carpetas
// inventadas, "PDFs" que son texto plano, y una base creada al vuelo. Ni un documento real ni
// la base del capitán entran — no pueden, porque la raíz es un parámetro y apunta al temporal.
//
// Lo que se fija:
//   1. El armado produce los MISMOS campos que la copia de `cargar.mjs` (cuenta, institución,
//      periodo, sha, legible, ruta). Es la razón de existir del módulo: una sola derivación.
//   2. `_bandeja` queda fuera del mapa y se cuenta aparte (no es cobertura de ninguna cuenta).
//   3. Un fallo NO revienta y NO devuelve un mapa a medias: devuelve null, que la declaración
//      traduce a ceguera. Ninguna página puede quedarse sin generar ni afirmar de más.
//   4. Quien no mide legibilidad no puede después decir "cero ilegibles".

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insumosDeCobertura, mapaDesdeDisco } from "./cobertura-disco.mjs";
import { declararCobertura } from "./cobertura-declarada.mjs";

function arbolSintetico() {
  const raiz = mkdtempSync(join(tmpdir(), "cobertura-disco-"));
  const est = join(raiz, "data", "estados_cuenta");
  const escribir = (rel, nombre) => {
    mkdirSync(join(est, rel), { recursive: true });
    writeFileSync(join(est, rel, nombre), `documento sintetico ${rel}/${nombre}\n`);
  };
  escribir("banco-uno", "2025-11.pdf");
  escribir("banco-uno", "2026-01.pdf");
  escribir("_cuentas/banco-dos/corriente", "2026-01.pdf");
  escribir("_bandeja", "sin-clasificar.pdf");
  escribir("banco-uno", "notas.txt"); // no es .pdf: no entra
  return { raiz, est };
}

test("el armado devuelve los campos que la cobertura y el plan necesitan, y sólo PDFs", () => {
  const { raiz } = arbolSintetico();
  try {
    const r = insumosDeCobertura({ raiz, medirLegibilidad: false });
    assert.equal(r.ok, true);
    assert.equal(r.archivos.length, 3, "entró algo que no es .pdf, o se coló la bandeja");
    for (const a of r.archivos) {
      for (const k of ["cuenta", "institucion", "ruta", "periodo", "sha", "legible"]) {
        assert.ok(k in a, `falta el campo ${k}`);
      }
      assert.match(a.sha, /^[0-9a-f]{64}$/, "el sha no tiene forma de sha256");
    }
    const cuentas = r.archivos.map((a) => a.cuenta).sort();
    assert.deepEqual(cuentas, ["_cuentas/banco-dos/corriente", "banco-uno", "banco-uno"]);
    assert.deepEqual([...new Set(r.archivos.map((a) => a.periodo))].sort(), ["2025-11", "2026-01"]);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("_bandeja NO cuenta como cobertura de ninguna cuenta: se cuenta aparte", () => {
  const { raiz } = arbolSintetico();
  try {
    const r = insumosDeCobertura({ raiz, medirLegibilidad: false });
    assert.equal(r.enBandeja, 1);
    assert.ok(!r.archivos.some((a) => a.ruta.includes("_bandeja")),
      "un PDF sin clasificar no se sabe de qué cuenta es: contarlo sería adivinar");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("sin ledger, todo lo que hay en disco cae a 'en-disco' — nada se da por cargado", () => {
  const { raiz } = arbolSintetico();
  try {
    const { cobertura } = mapaDesdeDisco({ raiz, dbPath: join(raiz, "no-existe.sqlite"), hoy: "2026-02-05", medirLegibilidad: false });
    assert.equal(cobertura.total.cargados, 0);
    assert.equal(cobertura.total.enDisco, 3);
    const d = declararCobertura({ cobertura });
    assert.equal(d.nivel, "parcial");
    assert.match(d.frase, /0 de \d+ estados de cuenta/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("sin directorio de estados: cobertura null (⇒ CIEGO), no una excepción ni un mapa vacío", () => {
  // Reventar dejaría la página sin generar; devolver un mapa vacío la dejaría diciendo
  // "cero exigibles" sobre un árbol que ni se miró. Ninguna de las dos.
  const raiz = mkdtempSync(join(tmpdir(), "cobertura-vacia-"));
  try {
    const r = mapaDesdeDisco({ raiz, hoy: "2026-02-05", medirLegibilidad: false });
    assert.equal(r.cobertura, null);
    assert.equal(r.motivo, "sin-directorio-de-estados");
    assert.equal(declararCobertura({ cobertura: r.cobertura }).nivel, "ciego");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("`hasta` es el último mes CERRADO: el mes en curso no es una deuda documental", () => {
  const { raiz } = arbolSintetico();
  try {
    assert.equal(mapaDesdeDisco({ raiz, hoy: "2026-03-20", medirLegibilidad: false }).hasta, "2026-02");
    assert.equal(mapaDesdeDisco({ raiz, hoy: "2026-01-02", medirLegibilidad: false }).hasta, "2025-12");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("quien NO mide legibilidad no puede decir 'cero ilegibles'", () => {
  const { raiz } = arbolSintetico();
  try {
    const r = mapaDesdeDisco({ raiz, hoy: "2026-02-05", medirLegibilidad: false });
    assert.equal(r.legibilidadMedida, false);
    assert.equal(declararCobertura({ cobertura: r.cobertura, legibilidadMedida: r.legibilidadMedida }).ilegibles, null);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
