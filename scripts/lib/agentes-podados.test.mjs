// Fija el tope de tamaño de AGENTS.md (GO del capitán D5, 2026-10-07; tope por bytes y largo de
// línea, FIC-4 mejora 1): la memoria del proyecto se poda a reglas y punteros — una regla por
// lección, el porqué en una línea, la evidencia como puntero al recibo — y el detalle de cada
// área vive en docs/agentes/ con un renglón índice. Este test impide que vuelva a crecer sin
// límite. La narrativa de medición vive en el recibo, no acá.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const AGENTS = readFileSync(join(RAIZ, "AGENTS.md"), "utf8");

const LIMITE_BYTES = 48 * 1024;
const LIMITE_LINEA = 300;

test("AGENTS.md se mantiene bajo el tope de bytes (reglas y punteros, no narrativa)", () => {
  const bytes = Buffer.byteLength(AGENTS, "utf8");
  assert.ok(
    bytes <= LIMITE_BYTES,
    `AGENTS.md pesa ${bytes} bytes; el tope es ${LIMITE_BYTES} (48 KB). Podá: mudá el detalle de ` +
      "un área a docs/agentes/ y dejá su renglón índice (nada se borra, se muda)."
  );
});

test(`ninguna línea de AGENTS.md pasa de ${LIMITE_LINEA} caracteres`, () => {
  const largas = AGENTS.split("\n")
    .map((linea, i) => [i + 1, [...linea].length])
    .filter(([, n]) => n > LIMITE_LINEA);
  assert.deepEqual(
    largas,
    [],
    `líneas [número, caracteres] sobre el tope de ${LIMITE_LINEA}: ${JSON.stringify(largas)}. ` +
      "Partí el párrafo en renglones; el markdown lo muestra igual."
  );
});

test("cada detalle de docs/agentes/ tiene su renglón índice en AGENTS.md, y cada índice apunta a un archivo que existe", () => {
  const citados = [...new Set(AGENTS.match(/docs\/agentes\/[\w-]+\.md/g) ?? [])];
  const enDisco = readdirSync(join(RAIZ, "docs", "agentes"))
    .filter((n) => n.endsWith(".md"))
    .map((n) => `docs/agentes/${n}`);
  const rotos = citados.filter((ruta) => !existsSync(join(RAIZ, ruta)));
  assert.deepEqual(rotos, [], `el índice de AGENTS.md apunta a archivos que no existen: ${rotos.join(", ")}`);
  const sinIndice = enDisco.filter((ruta) => !citados.includes(ruta));
  assert.deepEqual(sinIndice, [], `detalle sin renglón índice en AGENTS.md: ${sinIndice.join(", ")}`);
});

// Tope en bytes de cada área de docs/agentes/ (FINC-79): el tamaño de hoy, sin tope hasta ahora.
// Sólo se achica: crecer un área exige podarla o partirla antes, y un archivo nuevo sin tope es rojo.
// Al achicar un área, se baja su tope en el mismo cambio.
const TOPES_AREAS = Object.freeze({
  "app-local.md": 63862,
  "categorizacion.md": 6540,
  "ingesta-y-estados.md": 9416,
  "lectores-pdf.md": 20037,
  "tablero-y-pagos.md": 22871,
  "volumen-cifrado.md": 2282,
});

test("cada área de docs/agentes/ tiene tope en bytes y no lo pasa", () => {
  const areas = readdirSync(join(RAIZ, "docs", "agentes")).filter((n) => n.endsWith(".md"));
  const sinTope = areas.filter((n) => !(n in TOPES_AREAS));
  assert.deepEqual(sinTope, [], `área de docs/agentes/ sin tope en bytes: ${sinTope.join(", ")}`);
  const pasados = areas
    .filter((n) => n in TOPES_AREAS)
    .map((n) => [n, Buffer.byteLength(readFileSync(join(RAIZ, "docs", "agentes", n), "utf8"), "utf8"), TOPES_AREAS[n]])
    .filter(([, bytes, tope]) => bytes > tope);
  assert.deepEqual(
    pasados,
    [],
    `áreas sobre su tope [archivo, bytes, tope]: ${JSON.stringify(pasados)}. Podá o partí el área; el tope no sube.`
  );
});
