// Intent: every finco-X.Y-<chip>.dmg that release.yml publishes carries the licenses of Node, poppler,
// tesseract and their libraries, with the notice of where to get poppler's source code. The data is what
// Homebrew really leaves in the Cellar (keg listings, SBOM, `brew info --json=v2`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXTRA_LICENSES, buildComponents, noticesText } from "./package-licenses.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PREFIX = "/opt/homebrew";
const TAP_HEAD = "3146413fc54083a7502259725c1adc8d6f08c6c0";
const POPPLER_SOURCE = "https://poppler.freedesktop.org/poppler-26.08.0.tar.xz";
const LIBB2_SOURCE = "https://github.com/BLAKE2/libb2/releases/download/v0.98.1/libb2-0.98.1.tar.gz";

const sbom = (formula, version, source) => ({
  packages: [
    { SPDXID: `SPDXRef-Archive-${formula}-src`, name: formula, versionInfo: version, downloadLocation: source },
    { SPDXID: "SPDXRef-Package-SPDXRef-libpng-1.6.58", name: "libpng", versionInfo: "1.6.58",
      downloadLocation: "https://ghcr.io/v2/homebrew/core/libpng/blobs/sha256:3d976f549e04ea0695078e5d8a3ae08c62e4dccd2b92f5b83c3ee9f1708c001b" },
  ],
});
const formula = (name, stable, license, homepage, ruby, revision = 0, url = undefined) =>
  [name, { name, versions: { stable }, revision, license, homepage, tap_git_head: TAP_HEAD, ruby_source_path: ruby, urls: { stable: { url } } }];

const FORMULAS = new Map([
  formula("poppler", "26.08.0", "GPL-2.0-only OR GPL-3.0-only", "https://poppler.freedesktop.org/", "Formula/p/poppler.rb", 0, POPPLER_SOURCE),
  formula("nspr", "4.40", "MPL-2.0", "https://hg.mozilla.org/projects/nspr", "Formula/n/nspr.rb"),
  formula("xz", "5.8.4", "0BSD AND GPL-2.0-or-later", "https://tukaani.org/xz/", "Formula/x/xz.rb"),
  formula("freetype", "2.14.3", "FTL", "https://www.freetype.org/", "Formula/f/freetype.rb"),
  formula("zstd", "1.5.7", "(BSD-3-Clause OR GPL-2.0-only) AND BSD-2-Clause AND MIT", "https://meta.github.io/zstd/", "Formula/z/zstd.rb", 1),
  formula("glib", "2.90.2", "LGPL-2.1-or-later", "https://docs.gtk.org/glib/", "Formula/g/glib.rb"),
  formula("libb2", "0.98.1", "CC0-1.0", "https://blake2.net/", "Formula/lib/libb2.rb", 0, LIBB2_SOURCE),
]);
const KEGS = new Map([
  ["poppler/26.08.0", {
    files: ["AUTHORS", "COPYING", "COPYING3", "ChangeLog", "INSTALL_RECEIPT.json", "NEWS", "README-XPDF", "README.md", "sbom.spdx.json"],
    sbom: sbom("poppler", "26.08.0", POPPLER_SOURCE),
  }],
  ["nspr/4.40", {
    files: ["INSTALL_RECEIPT.json", "sbom.spdx.json"],
    sbom: sbom("nspr", "4.40", "https://archive.mozilla.org/pub/nspr/releases/v4.40/src/nspr-4.40.tar.gz"),
  }],
  ["xz/5.8.4", {
    files: ["AUTHORS", "COPYING", "COPYING.0BSD", "COPYING.GPLv2", "COPYING.GPLv3", "COPYING.LGPLv2.1", "ChangeLog", "INSTALL_RECEIPT.json", "NEWS", "README", "TODO", "sbom.spdx.json"],
    sbom: sbom("xz", "5.8.4", "https://github.com/tukaani-project/xz/releases/download/v5.8.4/xz-5.8.4.tar.gz"),
  }],
  ["freetype/2.14.3", {
    files: ["ChangeLog", "INSTALL_RECEIPT.json", "LICENSE.TXT", "README", "sbom.spdx.json"],
    sbom: sbom("freetype", "2.14.3", "https://downloads.sourceforge.net/project/freetype/freetype2/2.14.3/freetype-2.14.3.tar.xz"),
  }],
  ["zstd/1.5.7_1", {
    files: ["CHANGELOG", "COPYING", "INSTALL_RECEIPT.json", "LICENSE", "README.md", "sbom.spdx.json"],
    sbom: sbom("zstd", "1.5.7", "https://github.com/facebook/zstd/archive/refs/tags/v1.5.7.tar.gz"),
  }],
  ["glib/2.90.2", {
    files: ["INSTALL_RECEIPT.json", "LGPL-2.1-or-later.txt", "NEWS", "README.md", "sbom.spdx.json"],
    sbom: sbom("glib", "2.90.2", "https://download.gnome.org/sources/glib/2.90/glib-2.90.2.tar.xz"),
  }],
  // The Intel (sonoma) bottle the runner installs does not give the source in its keg.
  ["libb2/0.98.1", { files: ["COPYING", "INSTALL_RECEIPT.json"], sbom: null }],
]);
const POPPLER_COPIES = [
  { inPackage: "bin/pdftotext", real: "/opt/homebrew/Cellar/poppler/26.08.0/bin/pdftotext" },
  { inPackage: "bin/pdfinfo", real: "/opt/homebrew/Cellar/poppler/26.08.0/bin/pdfinfo" },
  { inPackage: "lib/libpoppler.163.0.0.dylib", real: "/opt/homebrew/Cellar/poppler/26.08.0/lib/libpoppler.163.0.0.dylib" },
];
const copy = (inPackage, keg, path) => ({ inPackage, real: `/opt/homebrew/Cellar/${keg}/${path}` });

const build = (copies, extra = {}) => buildComponents({ prefix: PREFIX, copies, formulas: FORMULAS, kegs: KEGS, ...extra });
const notices = (components) => noticesText({ version: "v1.5", chip: "arm64", repository: "DeepFlowCoder/finco", node: { version: "26.12.1" }, components });
const component = (r, f) => r.components.find((c) => c.formula === f);

test("NOTICES says where poppler's exact source code is and which formula built it", () => {
  const r = build(POPPLER_COPIES);
  assert.deepEqual(r.missing, []);
  const lines = notices(r.components).split("\n");
  const from = lines.indexOf("POPPLER SOURCE CODE");
  assert.notEqual(from, -1);
  const section = lines.slice(from, lines.indexOf("", from + 2));
  assert.ok(section.some((l) => l.includes("GPL-2.0-only OR GPL-3.0-only")), section.join("\n"));
  assert.ok(section.includes(`  ${POPPLER_SOURCE}`), section.join("\n"));
  assert.ok(section.includes(`  https://github.com/Homebrew/homebrew-core/blob/${TAP_HEAD}/Formula/p/poppler.rb`), section.join("\n"));
});

test("poppler carries its two GPLs and none of the keg's other top-level files", () => {
  assert.deepEqual(component(build(POPPLER_COPIES), "poppler").licenses.map((l) => l.name), ["COPYING", "COPYING3"]);
  const xz = component(build([copy("lib/liblzma.5.dylib", "xz/5.8.4", "lib/liblzma.5.dylib")]), "xz");
  assert.deepEqual(xz.licenses.map((l) => l.name), ["COPYING", "COPYING.0BSD", "COPYING.GPLv2", "COPYING.GPLv3", "COPYING.LGPLv2.1"]);
});

test("glib carries the text it names by its SPDX identifier, and only that one", () => {
  const r = build([copy("lib/libglib-2.0.0.dylib", "glib/2.90.2", "lib/libglib-2.0.0.dylib")]);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(component(r, "glib").licenses, [{ from: "keg", path: "LGPL-2.1-or-later.txt", name: "LGPL-2.1-or-later.txt" }]);
});

test("a keg without a license text stops the package, and EXTRA_LICENSES fills it in with the source's text", () => {
  const copies = [...POPPLER_COPIES, copy("lib/libnspr4.dylib", "nspr/4.40", "lib/libnspr4.dylib")];
  const without = build(copies, { extras: {} });
  assert.equal(without.missing.length, 1);
  assert.match(without.missing[0], /^nspr 4\.40: /);
  const withExtra = build(copies);
  assert.deepEqual(withExtra.missing, []);
  assert.deepEqual(component(withExtra, "nspr").licenses, [{ from: "repo", path: "instalador/licenses/nspr/LICENSE", name: "LICENSE" }]);
});

test("every text EXTRA_LICENSES takes from the repo is in the repo", () => {
  const paths = Object.values(EXTRA_LICENSES).flatMap((e) => e.repo ?? []);
  assert.ok(paths.length > 0);
  assert.deepEqual(paths.filter((p) => !existsSync(join(ROOT, p))), []);
});

test("a bottle without the source in its keg takes it from the formula when that is its same version", () => {
  const libb2 = [copy("lib/libb2.1.dylib", "libb2/0.98.1", "lib/libb2.1.dylib")];
  const r = build(libb2);
  assert.deepEqual(r.missing, []);
  assert.equal(component(r, "libb2").source, LIBB2_SOURCE);
});

test("without the source address, or with a copy from outside the Cellar, the package stops", () => {
  const kegs = new Map(KEGS);
  kegs.set("poppler/26.08.0", { ...KEGS.get("poppler/26.08.0"), sbom: { packages: [] } });
  const newer = new Map(FORMULAS);
  newer.set("poppler", { ...FORMULAS.get("poppler"), versions: { stable: "26.12.0" }, urls: { stable: { url: "https://poppler.freedesktop.org/poppler-26.12.0.tar.xz" } } });
  const noSource = buildComponents({ prefix: PREFIX, copies: POPPLER_COPIES, formulas: newer, kegs });
  assert.equal(noSource.missing.length, 1);
  assert.match(noSource.missing[0], /^poppler 26\.08\.0: /);

  const outside = build([...POPPLER_COPIES, { inPackage: "lib/libfreetype.6.dylib", real: "/usr/local/lib/libfreetype.6.dylib" }]);
  assert.equal(outside.missing.length, 1);
  assert.match(outside.missing[0], /^lib\/libfreetype\.6\.dylib: /);
});

test("the formula file is homebrew-core's commit when its version is the keg's; otherwise the formula's history", () => {
  const zstd = [copy("lib/libzstd.1.5.7.dylib", "zstd/1.5.7_1", "lib/libzstd.1.5.7.dylib")];
  assert.deepEqual(component(build(zstd), "zstd").formulaFile,
    { url: `https://github.com/Homebrew/homebrew-core/blob/${TAP_HEAD}/Formula/z/zstd.rb`, exact: true });
  const newer = new Map(FORMULAS);
  newer.set("zstd", { ...FORMULAS.get("zstd"), versions: { stable: "1.6.0" }, revision: 0 });
  const r = buildComponents({ prefix: PREFIX, copies: zstd, formulas: newer, kegs: KEGS });
  assert.deepEqual(component(r, "zstd").formulaFile,
    { url: "https://github.com/Homebrew/homebrew-core/commits/main/Formula/z/zstd.rb", exact: false });
});

test("with FreeType in the package, NOTICES carries the acknowledgment the FreeType License asks for", () => {
  const ftl = "This software is based in part on the work of the FreeType Team (https://freetype.org).";
  const withoutFreetype = notices(build(POPPLER_COPIES).components).split("\n");
  assert.ok(!withoutFreetype.includes(`  ${ftl}`));
  const r = build([...POPPLER_COPIES, copy("lib/libfreetype.6.dylib", "freetype/2.14.3", "lib/libfreetype.6.dylib")]);
  assert.deepEqual(r.missing, []);
  assert.ok(notices(r.components).split("\n").includes(`  ${ftl}`));
});
