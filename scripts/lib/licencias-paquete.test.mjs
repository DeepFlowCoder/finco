// Intención: cada finco-X.Y-<chip>.dmg que publica release.yml lleva las licencias de Node, poppler,
// tesseract y sus bibliotecas, con el aviso de dónde obtener el código fuente de poppler (FIC-182). Los
// datos son los que Homebrew deja de verdad en el Cellar (listados de keg, SBOM, `brew info --json=v2`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LICENCIAS_EXTRA, armarComponentes, textoAvisos } from "./licencias-paquete.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ORIGEN = "/opt/homebrew";
const CABEZA = "3146413fc54083a7502259725c1adc8d6f08c6c0";
const POPPLER_FUENTE = "https://poppler.freedesktop.org/poppler-26.08.0.tar.xz";
const LIBB2_FUENTE = "https://github.com/BLAKE2/libb2/releases/download/v0.98.1/libb2-0.98.1.tar.gz";

const sbom = (formula, version, fuente) => ({
  packages: [
    { SPDXID: `SPDXRef-Archive-${formula}-src`, name: formula, versionInfo: version, downloadLocation: fuente },
    { SPDXID: "SPDXRef-Package-SPDXRef-libpng-1.6.58", name: "libpng", versionInfo: "1.6.58",
      downloadLocation: "https://ghcr.io/v2/homebrew/core/libpng/blobs/sha256:3d976f549e04ea0695078e5d8a3ae08c62e4dccd2b92f5b83c3ee9f1708c001b" },
  ],
});
const formula = (name, stable, license, homepage, ruby, revision = 0, url = undefined) =>
  [name, { name, versions: { stable }, revision, license, homepage, tap_git_head: CABEZA, ruby_source_path: ruby, urls: { stable: { url } } }];

const FORMULAS = new Map([
  formula("poppler", "26.08.0", "GPL-2.0-only OR GPL-3.0-only", "https://poppler.freedesktop.org/", "Formula/p/poppler.rb", 0, POPPLER_FUENTE),
  formula("nspr", "4.40", "MPL-2.0", "https://hg.mozilla.org/projects/nspr", "Formula/n/nspr.rb"),
  formula("xz", "5.8.4", "0BSD AND GPL-2.0-or-later", "https://tukaani.org/xz/", "Formula/x/xz.rb"),
  formula("freetype", "2.14.3", "FTL", "https://www.freetype.org/", "Formula/f/freetype.rb"),
  formula("zstd", "1.5.7", "(BSD-3-Clause OR GPL-2.0-only) AND BSD-2-Clause AND MIT", "https://meta.github.io/zstd/", "Formula/z/zstd.rb", 1),
  formula("glib", "2.90.2", "LGPL-2.1-or-later", "https://docs.gtk.org/glib/", "Formula/g/glib.rb"),
  formula("libb2", "0.98.1", "CC0-1.0", "https://blake2.net/", "Formula/lib/libb2.rb", 0, LIBB2_FUENTE),
]);
const KEGS = new Map([
  ["poppler/26.08.0", {
    archivos: ["AUTHORS", "COPYING", "COPYING3", "ChangeLog", "INSTALL_RECEIPT.json", "NEWS", "README-XPDF", "README.md", "sbom.spdx.json"],
    sbom: sbom("poppler", "26.08.0", POPPLER_FUENTE),
  }],
  ["nspr/4.40", {
    archivos: ["INSTALL_RECEIPT.json", "sbom.spdx.json"],
    sbom: sbom("nspr", "4.40", "https://archive.mozilla.org/pub/nspr/releases/v4.40/src/nspr-4.40.tar.gz"),
  }],
  ["xz/5.8.4", {
    archivos: ["AUTHORS", "COPYING", "COPYING.0BSD", "COPYING.GPLv2", "COPYING.GPLv3", "COPYING.LGPLv2.1", "ChangeLog", "INSTALL_RECEIPT.json", "NEWS", "README", "TODO", "sbom.spdx.json"],
    sbom: sbom("xz", "5.8.4", "https://github.com/tukaani-project/xz/releases/download/v5.8.4/xz-5.8.4.tar.gz"),
  }],
  ["freetype/2.14.3", {
    archivos: ["ChangeLog", "INSTALL_RECEIPT.json", "LICENSE.TXT", "README", "sbom.spdx.json"],
    sbom: sbom("freetype", "2.14.3", "https://downloads.sourceforge.net/project/freetype/freetype2/2.14.3/freetype-2.14.3.tar.xz"),
  }],
  ["zstd/1.5.7_1", {
    archivos: ["CHANGELOG", "COPYING", "INSTALL_RECEIPT.json", "LICENSE", "README.md", "sbom.spdx.json"],
    sbom: sbom("zstd", "1.5.7", "https://github.com/facebook/zstd/archive/refs/tags/v1.5.7.tar.gz"),
  }],
  ["glib/2.90.2", {
    archivos: ["INSTALL_RECEIPT.json", "LGPL-2.1-or-later.txt", "NEWS", "README.md", "sbom.spdx.json"],
    sbom: sbom("glib", "2.90.2", "https://download.gnome.org/sources/glib/2.90/glib-2.90.2.tar.xz"),
  }],
  // La botella de Intel (sonoma) que instala el runner no dice el fuente en su keg.
  ["libb2/0.98.1", { archivos: ["COPYING", "INSTALL_RECEIPT.json"], sbom: null }],
]);
const COPIAS_POPPLER = [
  { enPaquete: "bin/pdftotext", real: "/opt/homebrew/Cellar/poppler/26.08.0/bin/pdftotext" },
  { enPaquete: "bin/pdfinfo", real: "/opt/homebrew/Cellar/poppler/26.08.0/bin/pdfinfo" },
  { enPaquete: "lib/libpoppler.163.0.0.dylib", real: "/opt/homebrew/Cellar/poppler/26.08.0/lib/libpoppler.163.0.0.dylib" },
];
const copia = (enPaquete, keg, ruta) => ({ enPaquete, real: `/opt/homebrew/Cellar/${keg}/${ruta}` });

const armar = (copias, extra = {}) => armarComponentes({ origen: ORIGEN, copias, formulas: FORMULAS, kegs: KEGS, ...extra });
const avisos = (componentes) => textoAvisos({ version: "v1.5", chip: "arm64", repositorio: "DeepFlowCoder/finco", node: { version: "26.12.1" }, componentes });
const componente = (r, f) => r.componentes.find((c) => c.formula === f);

test("AVISOS dice dónde está el código fuente exacto de poppler y la receta que lo compiló", () => {
  const r = armar(COPIAS_POPPLER);
  assert.deepEqual(r.faltas, []);
  const lineas = avisos(r.componentes).split("\n");
  const desde = lineas.indexOf("CÓDIGO FUENTE DE POPPLER");
  assert.notEqual(desde, -1);
  const seccion = lineas.slice(desde, lineas.indexOf("", desde + 2));
  assert.ok(seccion.some((l) => l.includes("GPL-2.0-only OR GPL-3.0-only")), seccion.join("\n"));
  assert.ok(seccion.includes(`  ${POPPLER_FUENTE}`), seccion.join("\n"));
  assert.ok(seccion.includes(`  https://github.com/Homebrew/homebrew-core/blob/${CABEZA}/Formula/p/poppler.rb`), seccion.join("\n"));
});

test("poppler lleva sus dos GPL y no los demás archivos de la raíz del keg", () => {
  assert.deepEqual(componente(armar(COPIAS_POPPLER), "poppler").licencias.map((l) => l.nombre), ["COPYING", "COPYING3"]);
  const xz = componente(armar([copia("lib/liblzma.5.dylib", "xz/5.8.4", "lib/liblzma.5.dylib")]), "xz");
  assert.deepEqual(xz.licencias.map((l) => l.nombre), ["COPYING", "COPYING.0BSD", "COPYING.GPLv2", "COPYING.GPLv3", "COPYING.LGPLv2.1"]);
});

test("glib lleva el texto que nombra por su identificador SPDX, y sólo ése", () => {
  const r = armar([copia("lib/libglib-2.0.0.dylib", "glib/2.90.2", "lib/libglib-2.0.0.dylib")]);
  assert.deepEqual(r.faltas, []);
  assert.deepEqual(componente(r, "glib").licencias, [{ desde: "keg", ruta: "LGPL-2.1-or-later.txt", nombre: "LGPL-2.1-or-later.txt" }]);
});

test("un keg sin texto de licencia detiene el paquete, y LICENCIAS_EXTRA lo completa con el texto del fuente", () => {
  const copias = [...COPIAS_POPPLER, copia("lib/libnspr4.dylib", "nspr/4.40", "lib/libnspr4.dylib")];
  const sin = armar(copias, { extras: {} });
  assert.equal(sin.faltas.length, 1);
  assert.match(sin.faltas[0], /^nspr 4\.40: /);
  const con = armar(copias);
  assert.deepEqual(con.faltas, []);
  assert.deepEqual(componente(con, "nspr").licencias, [{ desde: "repo", ruta: "instalador/licencias/nspr/LICENSE", nombre: "LICENSE" }]);
});

test("cada texto que LICENCIAS_EXTRA toma del repo está en el repo", () => {
  const rutas = Object.values(LICENCIAS_EXTRA).flatMap((e) => e.repo ?? []);
  assert.ok(rutas.length > 0);
  assert.deepEqual(rutas.filter((r) => !existsSync(join(RAIZ, r))), []);
});

test("una botella sin el fuente en su keg lo toma de la receta si es de su misma versión", () => {
  const libb2 = [copia("lib/libb2.1.dylib", "libb2/0.98.1", "lib/libb2.1.dylib")];
  const r = armar(libb2);
  assert.deepEqual(r.faltas, []);
  assert.equal(componente(r, "libb2").fuente, LIBB2_FUENTE);
});

test("sin la dirección del fuente, o con una copia que no sale del Cellar, el paquete se detiene", () => {
  const kegs = new Map(KEGS);
  kegs.set("poppler/26.08.0", { ...KEGS.get("poppler/26.08.0"), sbom: { packages: [] } });
  const nueva = new Map(FORMULAS);
  nueva.set("poppler", { ...FORMULAS.get("poppler"), versions: { stable: "26.12.0" }, urls: { stable: { url: "https://poppler.freedesktop.org/poppler-26.12.0.tar.xz" } } });
  const sinFuente = armarComponentes({ origen: ORIGEN, copias: COPIAS_POPPLER, formulas: nueva, kegs });
  assert.equal(sinFuente.faltas.length, 1);
  assert.match(sinFuente.faltas[0], /^poppler 26\.08\.0: /);

  const fuera = armar([...COPIAS_POPPLER, { enPaquete: "lib/libfreetype.6.dylib", real: "/usr/local/lib/libfreetype.6.dylib" }]);
  assert.equal(fuera.faltas.length, 1);
  assert.match(fuera.faltas[0], /^lib\/libfreetype\.6\.dylib: /);
});

test("la receta es la del commit de homebrew-core si su versión es la del keg; si no, el historial de la fórmula", () => {
  const zstd = [copia("lib/libzstd.1.5.7.dylib", "zstd/1.5.7_1", "lib/libzstd.1.5.7.dylib")];
  assert.deepEqual(componente(armar(zstd), "zstd").receta,
    { url: `https://github.com/Homebrew/homebrew-core/blob/${CABEZA}/Formula/z/zstd.rb`, exacta: true });
  const nueva = new Map(FORMULAS);
  nueva.set("zstd", { ...FORMULAS.get("zstd"), versions: { stable: "1.6.0" }, revision: 0 });
  const r = armarComponentes({ origen: ORIGEN, copias: zstd, formulas: nueva, kegs: KEGS });
  assert.deepEqual(componente(r, "zstd").receta,
    { url: "https://github.com/Homebrew/homebrew-core/commits/main/Formula/z/zstd.rb", exacta: false });
});

test("con FreeType en el paquete, AVISOS lleva el reconocimiento que pide la FreeType License", () => {
  const ftl = "This software is based in part on the work of the FreeType Team (https://freetype.org).";
  const sinFreetype = avisos(armar(COPIAS_POPPLER).componentes).split("\n");
  assert.ok(!sinFreetype.includes(`  ${ftl}`));
  const r = armar([...COPIAS_POPPLER, copia("lib/libfreetype.6.dylib", "freetype/2.14.3", "lib/libfreetype.6.dylib")]);
  assert.deepEqual(r.faltas, []);
  assert.ok(avisos(r.componentes).split("\n").includes(`  ${ftl}`));
});
