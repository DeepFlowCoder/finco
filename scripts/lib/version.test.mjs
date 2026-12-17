import { test } from "node:test";
import assert from "node:assert/strict";
import { siguienteVersion, compararVersiones, partesDeVersion, renderNotas, leerCabeceraDeVersion } from "./version.mjs";
import { parseReceipt, classifyReceipt } from "./self-audit.mjs";

const recibo = (novedad) => `---\nreceipt: 0001\nclauses: [SPEC-app-local§versiones]\ncode_sha: abcdefa\nverifier: code\n${novedad === undefined ? "" : `novedad: ${novedad}\n`}---\n## green\n\`test => PASS\`\n## note\nCanon: FC-Entry 046.\n`;

test("nombres numéricos, primera versión, minor, parche y mayor explícitos", () => {
  assert.equal(siguienteVersion(null), "v1.0");
  assert.equal(siguienteVersion("v1.9"), "v1.10");
  assert.equal(siguienteVersion("v1.9", "parche"), "v1.9.1");
  assert.equal(siguienteVersion("v1.9.2", "parche"), "v1.9.3");
  assert.equal(siguienteVersion("v1.9.2", "mayor"), "v2.0");
  assert.ok(compararVersiones("v1.10", "v1.9.2") > 0);
  for (const v of ["v0.1", "v01.2", "v1.02", "v1.2.0", "v1.2-beta", "../v1.2", "v1.2\n"]) assert.throws(() => partesDeVersion(v));
  assert.throws(() => siguienteVersion(null, "desconocido"));
});

test("self-audit admite recibos históricos y valida la novedad opcional sin revelar su valor", () => {
  assert.ok(classifyReceipt(parseReceipt(recibo())).valido);
  assert.ok(classifyReceipt(parseReceipt(recibo("El tablero te ayuda a revisar tus pendientes."))).valido);
  for (const valor of ["", "Tienes 42 pendientes", "Tu gasto creció veinte %", "|", "<script>", "x".repeat(241)]) {
    const c = classifyReceipt(parseReceipt(recibo(valor)));
    assert.equal(c.valido, false);
    assert.ok(c.motivos.every((m) => m.startsWith("novedad-")));
  }
  const doble = recibo("Una frase.").replace("novedad: Una frase.", "novedad: Una frase.\nnovedad: Otra frase.");
  assert.ok(classifyReceipt(parseReceipt(doble)).motivos.includes("novedad-repetida"));
  const multilinea = recibo("Una frase.").replace("novedad: Una frase.", "novedad: Una frase.\n  continuación");
  assert.ok(classifyReceipt(parseReceipt(multilinea)).motivos.includes("novedad-multilinea"));
  const secreto = "sk-" + "proj-" + "abcdefgh".repeat(6);
  assert.ok(classifyReceipt(parseReceipt(recibo(secreto))).motivos.includes("novedad-privacidad"));
});

test("notas: cada recibo una vez, novedades, arreglos e internos; sólo se exporta la novedad", () => {
  const meta = { version: "v1.0", desde: "inicio", hasta: "a".repeat(40), fecha: "2026-11-18" };
  const recibos = [
    { archivo: "0001-uno.md", texto: recibo("El tablero te explica sus cambios.") },
    { archivo: "0002-dos.md", texto: recibo("arreglo: Tu registro conserva el orden.") },
    { archivo: "0003-noRed.md", texto: recibo() + "Texto técnico que no debe publicarse.\n" },
  ];
  const texto = renderNotas({ ...meta, recibos });
  assert.deepEqual(leerCabeceraDeVersion(texto), meta);
  assert.match(texto, /## What's new\n\n- El tablero/);
  assert.match(texto, /## Fixes\n\n- Tu registro/);
  assert.match(texto, /Under the hood: 1 change you don't see\./);
  assert.match(texto, /FC-Entry 046/);
  assert.doesNotMatch(texto, /Texto técnico/);
  for (const r of recibos) assert.equal(texto.split(`../receipts/${r.archivo}`).length - 1, 1);
  assert.throws(() => renderNotas({ ...meta, recibos: [...recibos, recibos[0]] }), /identidad/);
  assert.throws(() => renderNotas({ ...meta, fecha: "2026-02-30", recibos }), /fecha/);
  assert.throws(() => renderNotas({ ...meta, recibos: [{ archivo: "0001-uno.md", texto: recibo("Tienes 42 pendientes") }] }), /novedad-invalida/);
});

test("self-audit juzga el español opcional de una novedad como el inglés, y su clase debe coincidir", () => {
  const con = (es) => recibo("Una frase.").replace("novedad: Una frase.", `novedad: Una frase.\nnovedad_es: ${es}`);
  assert.ok(classifyReceipt(parseReceipt(con("Otra frase."))).valido);
  for (const [es, motivo] of [["arreglo: Otra frase.", "novedad-es-clase-distinta"], ["Tienes 42 pendientes", "novedad-es-con-cifras"], ["", "novedad-es-forma"]]) {
    assert.ok(classifyReceipt(parseReceipt(con(es))).motivos.includes(motivo), es);
  }
});
