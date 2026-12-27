// tanda: rapida
// Intención: FIC-173, parte tsc-solo-en-ci (aprobada por el capitán: «tsc sólo en el CI»). tsc sólo
// juzga los archivos que abren con `// @ts-check` (checkJs va apagado en .github/tipos/tsconfig.json),
// así que la lista de lo verificado y esa marca son UN hecho: esta prueba lo ata, y niega las tres
// directivas que apagarían la verificación sin que el paso de CI se enterara.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Los archivos que tsc verifica. Crece con el GO de cada archivo nuevo. */
const VERIFICADOS = [
  "scripts/lib/ledger.mjs",
  // The ledger's topic modules: the ledger's code is checked by tsc wherever it lives.
  "scripts/lib/ledger/aprendizaje.mjs",
  "scripts/lib/ledger/aserciones-de-saldo.mjs",
  "scripts/lib/ledger/categorizacion.mjs",
  "scripts/lib/ledger/comun.mjs",
  "scripts/lib/ledger/declaraciones-del-capitan.mjs",
  "scripts/lib/ledger/entidades.mjs",
  "scripts/lib/ledger/estados.mjs",
  "scripts/lib/ledger/modelo.mjs",
  "scripts/lib/ledger/provisional.mjs",
  "scripts/lib/ledger/reconciliacion.mjs",
  "scripts/lib/ledger/registro-de-documentos.mjs",
  // The judges the Vision names: reconciliation, provenance and trust, the payment planner, the closed list of acts.
  "scripts/lib/reconciliar.mjs",
  "scripts/lib/verificacion.mjs",
  "scripts/lib/pagos-modelo.mjs",
  "scripts/lib/pagos-modelo-ahorro.mjs",
  "scripts/lib/pagos-modelo-celdas.mjs",
  "scripts/lib/cfo-actos.mjs",
  // The security chokepoints.
  "scripts/lib/app-local/portero.mjs",
  "scripts/lib/origen-local.mjs",
  "scripts/lib/confinamiento.mjs",
  "scripts/lib/permisos-hogar.mjs",
  "scripts/lib/rutas-hogar.mjs",
  "scripts/lib/personas-hogar.mjs",
  "scripts/lib/sesiones-disco.mjs",
  // The steps `scripts/ingesta-pdf.mjs` runs to read a statement and write it to the ledger.
  "scripts/lib/ingesta-pdf/anuncios.mjs",
  "scripts/lib/ingesta-pdf/argumentos.mjs",
  "scripts/lib/ingesta-pdf/carril-csv.mjs",
  "scripts/lib/ingesta-pdf/carril-dl.mjs",
  "scripts/lib/ingesta-pdf/carril-manual.mjs",
  "scripts/lib/ingesta-pdf/inspeccion.mjs",
  "scripts/lib/ingesta-pdf/lectura.mjs",
  "scripts/lib/ingesta-pdf/refuerzos.mjs",
  "scripts/lib/ingesta-pdf/sin-cuadrar.mjs",
  "scripts/lib/ingesta-pdf/terminaciones-y-pagos.mjs",
];

// tsc sólo respeta la marca entre los comentarios iniciales del archivo (shebang aparte).
const RE_TS_CHECK = /^(?:#![^\n]*\n)?(?:[ \t]*(?:\/\/[^\n]*)?\n)*[ \t]*\/\/[ \t]*@ts-check\b/;
const RE_DIRECTIVA_PROHIBIDA = /@ts-(ignore|nocheck|expect-error)\b/;

/** @param {{ruta:string, texto:string}[]} archivos  el código de scripts/ (sin pruebas) con su texto. */
function juzgar(archivos, verificados = VERIFICADOS) {
  const problemas = [];
  const conMarca = archivos.filter((a) => RE_TS_CHECK.test(a.texto)).map((a) => a.ruta);
  for (const ruta of verificados) {
    if (!archivos.some((a) => a.ruta === ruta)) problemas.push(`${ruta} está en VERIFICADOS pero no existe`);
    else if (!conMarca.includes(ruta)) problemas.push(`${ruta} está en VERIFICADOS pero no abre con // @ts-check`);
  }
  for (const ruta of conMarca) {
    if (!verificados.includes(ruta)) problemas.push(`${ruta} abre con // @ts-check y no está en VERIFICADOS`);
  }
  for (const a of archivos) {
    if (verificados.includes(a.ruta) && RE_DIRECTIVA_PROHIBIDA.test(a.texto)) {
      problemas.push(`${a.ruta} usa una directiva que apaga la verificación (@ts-ignore, @ts-nocheck o @ts-expect-error)`);
    }
  }
  return problemas;
}

const CABECERA = "// ledger — sink SQLite del ledger normalizado\n";
const marcado = (ruta, cuerpo = "export const x = 1;\n") => ({ ruta, texto: "// @ts-check\n" + CABECERA + cuerpo });
const sinMarca = (ruta) => ({ ruta, texto: CABECERA + "export const x = 1;\n" });

test("un archivo verificado con la marca y sin directivas no tiene problemas", () => {
  assert.deepEqual(juzgar([marcado("a.mjs"), sinMarca("b.mjs")], ["a.mjs"]), []);
});

test("una marca que no está en VERIFICADOS, o una entrada sin marca o sin archivo, se acusa", () => {
  assert.deepEqual(juzgar([marcado("a.mjs"), marcado("b.mjs")], ["a.mjs"]), ["b.mjs abre con // @ts-check y no está en VERIFICADOS"]);
  assert.deepEqual(juzgar([sinMarca("a.mjs")], ["a.mjs"]), ["a.mjs está en VERIFICADOS pero no abre con // @ts-check"]);
  assert.deepEqual(juzgar([], ["a.mjs"]), ["a.mjs está en VERIFICADOS pero no existe"]);
});

test("una marca bajo un import no cuenta: tsc la ignora y apagaría la verificación en silencio", () => {
  const tarde = { ruta: "a.mjs", texto: CABECERA + 'import { x } from "./x.mjs";\n// @ts-check\n' };
  assert.deepEqual(juzgar([tarde], ["a.mjs"]), ["a.mjs está en VERIFICADOS pero no abre con // @ts-check"]);
});

test("las tres directivas que apagan la verificación se niegan en un archivo verificado, no en uno que no lo es", () => {
  for (const directiva of ["@ts-ignore", "@ts-nocheck", "@ts-expect-error"]) {
    const a = marcado("a.mjs", `// ${directiva}\nexport const x = 1;\n`);
    assert.equal(juzgar([a], ["a.mjs"]).length, 1, directiva);
  }
  assert.deepEqual(juzgar([{ ruta: "b.mjs", texto: "// @ts-ignore\n" }], []), []);
});

test("el árbol versionado: lo que abre con // @ts-check es exactamente VERIFICADOS y sin directivas prohibidas", () => {
  const rutas = execFileSync("git", ["ls-files", "-z", "scripts"], { cwd: RAIZ, encoding: "utf8" }).split("\0")
    .filter((r) => /\.mjs$/.test(r) && !/\.test\.mjs$/.test(r));
  const archivos = rutas.map((ruta) => ({ ruta, texto: readFileSync(join(RAIZ, ruta), "utf8") }));
  assert.deepEqual(juzgar(archivos), []);
});
