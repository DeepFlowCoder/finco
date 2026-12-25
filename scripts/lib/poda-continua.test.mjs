// tanda: rapida
// Intención: FINC-47, pieza poda-continua (aprobada por el capitán): que no vuelvan a acumularse
// exportaciones de producción sin importador ni copias locales de `pesos`. Las listas congeladas
// (tests/herramientas/poda-continua-listas.mjs) sólo se achican.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolver } from "./fronteras.mjs";
import { definicionesDePesos, exportacionesSinImportador } from "../../tests/herramientas/poda-continua.mjs";
import { EXPORTACIONES_SIN_IMPORTADOR } from "../../tests/herramientas/poda-continua-listas.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const archivosDelRepo = () => execFileSync("git", ["ls-files", "-z"], { cwd: RAIZ, encoding: "utf8" }).split("\0")
  .filter((r) => /\.(mjs|js)$/.test(r))
  .map((ruta) => ({ ruta, texto: readFileSync(join(RAIZ, ruta), "utf8") }));
const clave = (h) => `${h.archivo}#${h.nombre}`;

test("una exportación de producción sin importador de producción es rojo, salvo en la lista congelada", () => {
  const hallazgos = exportacionesSinImportador(archivosDelRepo(), resolver);
  const listadas = new Set(EXPORTACIONES_SIN_IMPORTADOR.flatMap((e) => e.nombres.map((n) => `${e.archivo}#${n}`)));
  const nuevas = hallazgos.filter((h) => !listadas.has(clave(h))).map((h) => `${clave(h)} (${h.uso})`);
  assert.deepEqual(nuevas, [], "exportación nueva sin importador de producción: bórrala, o úsala desde producción");
});

test("la lista de exportaciones es exacta: una ya resuelta sale de la lista", () => {
  const hallazgos = new Set(exportacionesSinImportador(archivosDelRepo(), resolver).map(clave));
  const yaResueltas = EXPORTACIONES_SIN_IMPORTADOR.flatMap((e) => e.nombres.map((n) => `${e.archivo}#${n}`))
    .filter((c) => !hallazgos.has(c));
  assert.deepEqual(yaResueltas, [], "estas ya tienen importador de producción o ya no existen: quítalas de la lista");
});

test("un importador de prueba no cuenta como uso de producción", () => {
  const archivos = [
    { ruta: "scripts/lib/a.mjs", texto: "export const usada = 1;\nexport const solaPrueba = 2;\n" },
    { ruta: "scripts/lib/b.mjs", texto: 'import { usada } from "./a.mjs";\nconsole.log(usada);\n' },
    { ruta: "scripts/lib/a.test.mjs", texto: 'import { solaPrueba } from "./a.mjs";\nassert.equal(solaPrueba, 2);\n' },
  ];
  const hallazgos = exportacionesSinImportador(archivos, resolver);
  assert.deepEqual(hallazgos, [{ archivo: "scripts/lib/a.mjs", nombre: "solaPrueba", uso: "solo-pruebas" }]);
});

test("an imported name the importer's code never reads is not a use", () => {
  const archivos = [
    { ruta: "scripts/lib/a.mjs", texto: [
      "export const llamada = 1;", "export const muerta = 2;", "export const conAlias = 3;", "export const aliasMuerto = 4;",
      "export const enComentario = 5;", "export const comoPropiedad = 6;", "export const esparcida = [];",
    ].join("\n") },
    { ruta: "scripts/lib/b.mjs", texto: [
      'import { llamada, muerta, conAlias as c, aliasMuerto as m, enComentario, comoPropiedad, esparcida } from "./a.mjs";',
      "// enComentario is named only here, in a comment",
      'const s = "enComentario";',
      "const o = { x: 1 }; console.log(o.comoPropiedad, o?.comoPropiedad);",
      "console.log(llamada, c, [...esparcida]);",
    ].join("\n") },
    { ruta: "scripts/lib/a.test.mjs", texto: 'import { muerta } from "./a.mjs";\nassert.equal(muerta, 2);\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver), [
    { archivo: "scripts/lib/a.mjs", nombre: "muerta", uso: "solo-pruebas" },
    { archivo: "scripts/lib/a.mjs", nombre: "aliasMuerto", uso: "ninguno" },
    { archivo: "scripts/lib/a.mjs", nombre: "enComentario", uso: "ninguno" },
    { archivo: "scripts/lib/a.mjs", nombre: "comoPropiedad", uso: "ninguno" },
  ]);
});

test("a namespace named only in a comment or as a property is not used whole", () => {
  const archivos = [
    { ruta: "scripts/lib/a.mjs", texto: "export const leida = 1;\nexport const muerta = 2;\n" },
    { ruta: "scripts/b.mjs", texto: [
      '// the acts live in lib/a/: a is the namespace below',
      'import * as a from "./lib/a.mjs";',
      "const otra = {}; console.log(otra.a, a.leida);",
    ].join("\n") },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver).map((h) => h.nombre), ["muerta"]);
});

test("un espacio de nombres cuenta sólo los miembros que el módulo lee", () => {
  const archivos = [
    { ruta: "scripts/lib/a.mjs", texto: "export const leida = 1;\nexport const muerta = 2;\n" },
    { ruta: "scripts/b.mjs", texto: 'import * as a from "./lib/a.mjs";\nconsole.log(a.leida);\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver).map((h) => h.nombre), ["muerta"]);
});

test("an import() in a JSDoc type, a comment, a string or a template's text is not a use; real code is", () => {
  const archivos = [
    { ruta: "scripts/lib/types.mjs", texto: "export const inJsdoc = 1;\n" },
    { ruta: "scripts/lib/string.mjs", texto: "export const inString = 1;\n" },
    { ruta: "scripts/lib/template.mjs", texto: "export const inTemplateText = 1;\n" },
    { ruta: "scripts/lib/expression.mjs", texto: "export const inTemplateExpression = 1;\n" },
    { ruta: "scripts/lib/loaded.mjs", texto: "export const loaded = 1;\n" },
    { ruta: "scripts/b.mjs", texto: [
      '/** @param {ReturnType<import("./lib/types.mjs").inJsdoc>} x */',
      '// const m = await import("./lib/types.mjs");',
      'const s = \'import("./lib/string.mjs")\';',
      'const t = `import("./lib/template.mjs") ${await import("./lib/expression.mjs")}`;',
      'const { loaded } = await import("./lib/loaded.mjs");',
    ].join("\n") },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver).map((h) => h.nombre), ["inJsdoc", "inString", "inTemplateText"]);
});

test("el alias de un export cuenta por su nombre público", () => {
  const archivos = [
    { ruta: "scripts/lib/a.mjs", texto: "const interno = 1;\nexport { interno as publica };\n" },
    { ruta: "scripts/b.mjs", texto: 'import { publica } from "./lib/a.mjs";\nconsole.log(publica);\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver), []);
});

// FINC-227: a facade such as ledger.mjs or pdf-estado.mjs re-exports names it does not use, so the judge
// follows each re-export to the modules that import the name through the facade.
test("a re-export is not a use: a name only tests import through a facade is reported where it is defined", () => {
  const archivos = [
    { ruta: "scripts/lib/ledger/reconciliacion.mjs", texto: "export function leerMetas(db) {}\nexport function insertSnapshot(db, snap) {}\n" },
    { ruta: "scripts/lib/ledger.mjs", texto: 'export {\n  leerMetas, insertSnapshot,\n} from "./ledger/reconciliacion.mjs";\n' },
    { ruta: "scripts/lib/huecos-lista.mjs", texto: "export function peticionDeFormulario() {}\nexport const VIAS = [];\n" },
    { ruta: "scripts/lib/acciones/huecos.mjs", texto: 'export { peticionDeFormulario as pedidoDeFormulario, VIAS as VIAS_DE_HUECO } from "../huecos-lista.mjs";\n' },
    { ruta: "scripts/lib/tablero.mjs", texto: 'import { leerMetas } from "./ledger.mjs";\nimport { pedidoDeFormulario } from "./acciones/huecos.mjs";\nleerMetas(db); pedidoDeFormulario();\n' },
    { ruta: "scripts/lib/ledger.test.mjs", texto: 'import { insertSnapshot } from "./ledger.mjs";\ninsertSnapshot(db, {});\n' },
    { ruta: "scripts/lib/acciones/huecos.test.mjs", texto: 'import { VIAS_DE_HUECO } from "./huecos.mjs";\nassert.ok(VIAS_DE_HUECO);\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver), [
    { archivo: "scripts/lib/ledger/reconciliacion.mjs", nombre: "insertSnapshot", uso: "solo-pruebas" },
    { archivo: "scripts/lib/huecos-lista.mjs", nombre: "VIAS", uso: "solo-pruebas" },
  ]);
});

test("export * passes on what the facade does not define itself, and only the names imported through it count", () => {
  const archivos = [
    { ruta: "scripts/lib/pdf-estado/hsbc.mjs", texto: "export function esMovimientoHSBC() {}\nexport function extraerTotalesHSBC() {}\nexport const PERFILES = {};\n" },
    { ruta: "scripts/lib/pdf-estado.mjs", texto: 'export * from "./pdf-estado/hsbc.mjs";\nexport const PERFILES = {};\n' },
    { ruta: "scripts/ingesta-pdf.mjs", texto: 'import { extraerTotalesHSBC, PERFILES } from "./lib/pdf-estado.mjs";\nextraerTotalesHSBC(PERFILES);\n' },
    { ruta: "scripts/lib/pdf-estado.test.mjs", texto: 'import { esMovimientoHSBC } from "./pdf-estado.mjs";\nesMovimientoHSBC();\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver), [
    { archivo: "scripts/lib/pdf-estado/hsbc.mjs", nombre: "esMovimientoHSBC", uso: "solo-pruebas" },
    { archivo: "scripts/lib/pdf-estado/hsbc.mjs", nombre: "PERFILES", uso: "ninguno" },
  ]);
});

test("a facade loaded whole, as a namespace passed on or by a dynamic import, uses every name it re-exports", () => {
  const archivos = [
    { ruta: "scripts/lib/ledger/modelo.mjs", texto: "export function leerObservacionesDato(db) {}\n" },
    { ruta: "scripts/lib/ledger.mjs", texto: 'export { leerObservacionesDato } from "./ledger/modelo.mjs";\n' },
    { ruta: "scripts/lib/pdf-estado/bbva.mjs", texto: "export function leerResumenBBVA(paginas) {}\n" },
    { ruta: "scripts/lib/pdf-estado.mjs", texto: 'export * from "./pdf-estado/bbva.mjs";\n' },
    { ruta: "scripts/self-audit.mjs", texto: 'import * as pdf from "./lib/pdf-estado.mjs";\nconst ledger = await import("./lib/ledger.mjs");\nrevisar(pdf, ledger);\n' },
  ];
  assert.deepEqual(exportacionesSinImportador(archivos, resolver), []);
});

test("una definición local nueva de pesos es rojo; un parámetro llamado pesos no cuenta", () => {
  const archivos = [
    { ruta: "scripts/nuevo.mjs", texto: "const pesos = (c) => c;\n" },
    { ruta: "scripts/otro.mjs", texto: "const f = (pesos) => pesos;\nfunction pesos(c) { return c; }\n" },
    { ruta: "scripts/lib/a.test.mjs", texto: "const pesos = 1;\n" },
  ];
  assert.deepEqual(definicionesDePesos(archivos), [
    { archivo: "scripts/nuevo.mjs", linea: 1 },
    { archivo: "scripts/otro.mjs", linea: 2 },
  ]);
});

test("pesos is defined once, in scripts/lib/pesos.mjs: every other module imports it", () => {
  const hallazgos = definicionesDePesos(archivosDelRepo());
  const cuenta = {};
  for (const h of hallazgos) cuenta[h.archivo] = (cuenta[h.archivo] ?? 0) + 1;
  assert.deepEqual(cuenta, { "scripts/lib/pesos.mjs": 1 }, "import { pesos } from scripts/lib/pesos.mjs instead of defining a copy");
});
