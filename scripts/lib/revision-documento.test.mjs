// La espera durable de «Corregir un mes» (I3, recibo 0389): el registro PURO y su armado en disco.
// Material sintético; ningún test lee `data/`.
//
// Correr: node --test scripts/lib/revision-documento.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ESTADOS_DE_REVISION, INTENTOS_DE_REVISION, CAMBIOS_DE_LECTURA, BASES_DE_REVISION,
  errorDeCorreccion, validarRegistro, registroVacio, ponerRevision, quitarRevision, revisionDe,
  revisionesDeOtroArchivo, vigenciaDeRevision, resumenDeEsperas,
} from "./revision-documento.mjs";
import { leerRevisiones, mutarRevisiones } from "./revision-documento-disco.mjs";
import { ESTADOS_DE_REVISION_APP, INTENTOS_DE_REVISION_APP, CAMBIOS_DE_LECTURA_APP, BASES_DE_LECTURA_APP } from "./app-local/contrato.mjs";
import { BASES_DE_LECTURA } from "./acciones/recorte.mjs";

const SHA = "a".repeat(64);
const OTRO = "b".repeat(64);
const LIBRO = "c".repeat(64);
const DOC = { sha: SHA, institucion: "santander", periodo: "2026-01", carpeta: "_cuentas/santander", base: "produccion", lectura: "0123456789abcdef" };
const IMPORTE = { modo: "importe-mal-leido", ref: "p2:4", importe: "2300.00" };
const AHORA = "2026-11-23T18:00:00.000Z";
const poner = (reg, extra = {}) => ponerRevision(reg, { ...DOC, libro: LIBRO, correcciones: [IMPORTE], revVista: 0, ahora: AHORA, quien: "titular:mac", ...extra });

test("I3 · los vocabularios cerrados del contrato son los de la revisión", () => {
  assert.deepEqual(ESTADOS_DE_REVISION_APP, ESTADOS_DE_REVISION);
  assert.deepEqual(INTENTOS_DE_REVISION_APP, INTENTOS_DE_REVISION);
  assert.deepEqual(CAMBIOS_DE_LECTURA_APP, CAMBIOS_DE_LECTURA);
  assert.deepEqual([...BASES_DE_REVISION], [...BASES_DE_LECTURA]);
  assert.deepEqual([...BASES_DE_REVISION], [...BASES_DE_LECTURA_APP]);
});

test("I3 · una corrección tiene exactamente los campos de su causa (los de `correccionDeFormulario`)", () => {
  assert.equal(errorDeCorreccion(IMPORTE), null);
  assert.equal(errorDeCorreccion({ modo: "direccion-mal-leida", ref: "p1:1" }), null);
  assert.equal(errorDeCorreccion({ modo: "fila-ausente", fecha: "2026-01-20", descripcion: "X", importe: "1.00", direccion: "cargo" }), null);
  assert.equal(errorDeCorreccion({ modo: "sin-asercion", campo: "cargos", valor: "1.00" }), null);
  assert.equal(errorDeCorreccion({ modo: "inventada" }), "correccion-causa-desconocida");
  assert.equal(errorDeCorreccion({ ...IMPORTE, archivo: "/etc/passwd" }), "correccion-campos-de-otra-causa");
  assert.equal(errorDeCorreccion({ ...IMPORTE, ref: "../x" }), "correccion-ref-invalida");
  assert.equal(errorDeCorreccion({ ...IMPORTE, importe: 2300 }), "correccion-campo-no-texto");
  assert.equal(errorDeCorreccion({ ...IMPORTE, importe: "9".repeat(201) }), "correccion-campo-no-texto");
  assert.equal(errorDeCorreccion({ modo: "sin-asercion", campo: "otro", valor: "1" }), "correccion-componente-desconocido");
});

test("I3 · una revisión por documento: crear da rev 1, cada escritura sube la rev y conserva su nacimiento", () => {
  const a = poner(registroVacio());
  assert.equal(a.ok, true);
  assert.equal(a.revision.rev, 1);
  assert.equal(a.revision.estado, "en-revision");
  assert.equal(validarRegistro(a.registro).ok, true);
  const b = poner(a.registro, { revVista: 1, estado: "pausada", ahora: "2026-11-24T10:00:00.000Z" });
  assert.equal(b.ok, true);
  assert.equal(b.registro.revisiones.length, 1, "dos revisiones para el mismo documento");
  assert.equal(b.revision.rev, 2);
  assert.equal(b.revision.creada_en, AHORA);
  assert.equal(b.revision.estado, "pausada");
});

test("I3 · DOS PESTAÑAS: una escritura con la rev de antes se niega y el registro no cambia", () => {
  const a = poner(registroVacio());
  const pestanaB = poner(a.registro, { revVista: 0, correcciones: [{ modo: "direccion-mal-leida", ref: "p2:2" }] });
  assert.deepEqual(pestanaB, { ok: false, motivo: "revision-cambio", rev: 1 });
  assert.deepEqual(revisionDe(a.registro, SHA).correcciones, [IMPORTE]);
  assert.deepEqual(quitarRevision(a.registro, { sha: SHA, revVista: 7 }), { ok: false, motivo: "revision-cambio", rev: 1 });
  assert.equal(quitarRevision(a.registro, { sha: SHA, revVista: 1 }).registro.revisiones.length, 0);
  assert.equal(quitarRevision(registroVacio(), { sha: SHA }).motivo, "revision-documento-no-esta");
});

test("I3 · la revisión se ata a documento, lectura y base; el libro sólo avisa", () => {
  const r = poner(registroVacio()).revision;
  assert.deepEqual(vigenciaDeRevision(r, { ...DOC, libro: LIBRO }), { vigente: true, cambios: [], libro_cambio: false });
  assert.deepEqual(vigenciaDeRevision(r, { ...DOC, libro: OTRO }), { vigente: true, cambios: [], libro_cambio: true });
  assert.deepEqual(vigenciaDeRevision(r, { ...DOC, lectura: "fedcba9876543210", libro: LIBRO }).cambios, ["lectura"]);
  assert.deepEqual(vigenciaDeRevision(r, { ...DOC, base: "refuerzo", libro: LIBRO }).cambios, ["base"]);
  assert.deepEqual(vigenciaDeRevision(r, { ...DOC, sha: OTRO, libro: LIBRO }).cambios, ["documento"]);
  // Otro archivo del mismo mes: su revisión se nombra, no se aplica.
  const reg = poner(registroVacio()).registro;
  assert.equal(revisionesDeOtroArchivo(reg, { ...DOC, sha: OTRO }).length, 1);
  assert.equal(revisionesDeOtroArchivo(reg, DOC).length, 0);
});

test("I3 · el registro es fail-closed: duplicada, clave de más, valor fuera de vocabulario o versión ajena lo niegan entero", () => {
  const r = poner(registroVacio()).revision;
  assert.equal(validarRegistro({ version: 1, revisiones: [r, r] }).ok, false);
  assert.equal(validarRegistro({ version: 1, revisiones: [{ ...r, token: "x" }] }).ok, false);
  assert.equal(validarRegistro({ version: 1, revisiones: [{ ...r, estado: "resuelta" }] }).ok, false);
  assert.equal(validarRegistro({ version: 1, revisiones: [{ ...r, carpeta: "../fuera" }] }).ok, false);
  assert.equal(validarRegistro({ version: 2, revisiones: [] }).ok, false);
  assert.equal(validarRegistro({ version: 1, revisiones: [], extra: 1 }).ok, false);
  assert.equal(poner(registroVacio(), { correcciones: [{ modo: "inventada" }] }).motivo, "revision-invalida");
});

test("I3 · la lista «En espera» dice identidad, estado y conteos, jamás lo tecleado", () => {
  const reg = poner(registroVacio(), { correcciones: [IMPORTE, { modo: "fila-ausente", fecha: "2026-01-20", descripcion: "CENTINELA", importe: "777.77", direccion: "cargo" }] }).registro;
  const [x] = resumenDeEsperas(reg);
  assert.equal(x.n_correcciones, 2);
  const texto = JSON.stringify(resumenDeEsperas(reg));
  for (const v of ["2300.00", "CENTINELA", "777.77", "2026-01-20", "p2:4"]) assert.equal(texto.includes(v), false, `la lista lleva «${v}»`);
});

test("I3 · disco: nace 0600, se relee igual, y un archivo ilegible NO se reescribe", () => {
  const dir = mkdtempSync(join(tmpdir(), "revisiones-"));
  try {
    const ruta = join(dir, "sub", "revisiones-documento.json");
    assert.deepEqual(leerRevisiones(ruta), { ok: true, registro: registroVacio(), sha: null });
    const w = mutarRevisiones(ruta, (reg) => poner(reg), { db: join(dir, "no-hay.sqlite"), quien: "titular:mac", acto: "corregir.borrador", entidad: "documento" });
    assert.equal(w.ok, true);
    assert.equal(statSync(ruta).mode & 0o777, 0o600);
    assert.equal(statSync(join(dir, "sub")).mode & 0o777, 0o700);
    assert.deepEqual(revisionDe(leerRevisiones(ruta).registro, SHA).correcciones, [IMPORTE]);
    // Una decisión negada no escribe nada.
    const antes = readFileSync(ruta);
    assert.equal(mutarRevisiones(ruta, (reg) => poner(reg, { revVista: 0 }), { db: join(dir, "no-hay.sqlite"), acto: "corregir.borrador" }).motivo, "revision-cambio");
    assert.deepEqual(readFileSync(ruta), antes);
    // Ilegible: se dice y se conserva (reescribirlo perdería lo que guarda).
    writeFileSync(ruta, "{ no es json");
    assert.deepEqual(leerRevisiones(ruta), { ok: false, motivo: "revisiones-ilegibles" });
    assert.equal(mutarRevisiones(ruta, (reg) => poner(reg), { db: join(dir, "no-hay.sqlite"), acto: "corregir.borrador" }).motivo, "revisiones-ilegibles");
    assert.equal(readFileSync(ruta, "utf8"), "{ no es json");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
