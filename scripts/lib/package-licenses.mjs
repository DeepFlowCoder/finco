// package-licenses — which license text and which source address go with each third-party program that
// finco.app carries. Pure: it takes paths, listings and what Homebrew says about its formulas; it does not
// touch the disk. `ops/dev/collect-licenses.mjs` uses it while building the dmg.
//
// WHY IT STOPS THE PACKAGE: poppler is GPL, several libraries are LGPL or MPL, and nearly all of the
// permissive ones ask for their notice to travel with the binary. A component without a license text or
// without its source address lands in `missing`, and packaging refuses: such a dmg cannot be published.
//
// WHERE EACH FACT COMES FROM: the formula and version, from the real path in the Cellar (what was really
// copied, not what Homebrew would install today); the source address, from that keg's `sbom.spdx.json`, or
// from the formula when it is for that same version (old Intel bottles carry no SBOM); the SPDX license,
// homepage and formula file, from `brew info --json=v2`.

// Homebrew copies into the keg the source's top-level files with these names (`Metafiles::LICENSES`, which
// splits on `.` or `-`), and a formula may install others: poppler also leaves COPYING3 (its GPL-3). So
// every name that STARTS this way counts. A source that follows REUSE names the text by its SPDX identifier
// (glib leaves LGPL-2.1-or-later.txt): that counts when the identifier is in the formula's license.
const LICENSE_FILE_RE = /^(copying|copyright|license|licence)/i;
const SPDX_OPERATORS = new Set(["AND", "OR", "WITH"]);

/**
 * Texts the keg does not carry at its top level and the binary's license asks for. `keg` is a path inside
 * the keg; `repo`, a file under `instalador/licenses/` copied from that version's source.
 */
export const EXTRA_LICENSES = {
  // LICENSE.md points to README.ijg for libjpeg's IJG license.
  "jpeg-turbo": { keg: ["share/doc/libjpeg-turbo/README.ijg"] },
  "tesseract-lang": { keg: ["share/tessdata/LICENSE"] },
  // LICENSE.TXT only points to docs/FTL.TXT, which the keg does not install.
  freetype: { repo: ["instalador/licenses/freetype/FTL.TXT"] },
  // The keg carries COPYING (GPL-3, for the tools); libintl, the only part in the package, is LGPL-2.1.
  gettext: { repo: ["instalador/licenses/gettext/libintl-LGPL-2.1.txt"] },
  leptonica: { repo: ["instalador/licenses/leptonica/leptonica-license.txt"] },
  // The top-level LICENSE only says lib/ is BSD-2 and points to lib/LICENSE.
  lz4: { repo: ["instalador/licenses/lz4/lib-LICENSE"] },
  nspr: { repo: ["instalador/licenses/nspr/LICENSE"] },
  nss: { repo: ["instalador/licenses/nss/COPYING"] },
};

/** What the license asks the distributor's documentation to say. */
export const ACKNOWLEDGMENTS = {
  FTL: "This software is based in part on the work of the FreeType Team (https://freetype.org).",
  IJG: "This software is based in part on the work of the Independent JPEG Group.",
};

const HOMEBREW_CORE = "https://github.com/Homebrew/homebrew-core";

/** Is this top-level keg file a license text? `license` is the formula's SPDX expression. */
export function isLicenseFile(name, license = "") {
  if (LICENSE_FILE_RE.test(name)) return true;
  const ids = String(license).match(/[A-Za-z0-9.+-]+/g) ?? [];
  return ids.some((id) => !SPDX_OPERATORS.has(id) && (name === id || name === `${id}.txt`));
}

/** `<prefix>/Cellar/<formula>/<version>/…` → {formula, version}; any other path → null. */
export function kegOf(path, prefix) {
  const cellar = `${prefix.replace(/\/+$/, "")}/Cellar/`;
  if (!path.startsWith(cellar)) return null;
  const [formula, version, ...rest] = path.slice(cellar.length).split("/");
  return formula && version && rest.length ? { formula, version } : null;
}

/** The source address of the formula itself in its keg's SBOM, or null. */
export function sourceFromSbom(sbom, formula) {
  const p = (sbom?.packages ?? []).find((x) => x.SPDXID === `SPDXRef-Archive-${formula}-src`);
  const url = p?.downloadLocation;
  return typeof url === "string" && /^https?:\/\//.test(url) ? url : null;
}

/** The keg version today's formula would install: `1.5.7_1` carries the revision. */
function formulaVersion(info) {
  const v = info.versions?.stable;
  return info.revision ? `${v}_${info.revision}` : v;
}

/** The source address in today's formula, only when that formula built this keg; otherwise null. */
export function sourceFromFormula(info, version) {
  const url = info.urls?.stable?.url;
  return formulaVersion(info) === version && typeof url === "string" && /^https?:\/\//.test(url) ? url : null;
}

/**
 * The formula file that built this keg. When today's is for another version, its history: that one is there.
 * @returns {{url:string, exact:boolean}|null}
 */
export function formulaFile(info, version) {
  if (!info.ruby_source_path) return null;
  if (info.tap_git_head && formulaVersion(info) === version) {
    return { url: `${HOMEBREW_CORE}/blob/${info.tap_git_head}/${info.ruby_source_path}`, exact: true };
  }
  return { url: `${HOMEBREW_CORE}/commits/main/${info.ruby_source_path}`, exact: false };
}

/**
 * Groups by keg what the package copied from Homebrew and decides what goes with each one.
 *
 * @param {{
 *   prefix: string,
 *   copies: {inPackage:string, real:string}[],
 *   formulas: Map<string, object>,
 *   kegs: Map<string, {files:string[], sbom:object|null}>,
 *   extras?: typeof EXTRA_LICENSES,
 * }} p  `formulas` by name, from `brew info --json=v2`; `kegs` by `formula/version`: the keg's top-level
 *       files and its SBOM.
 * @returns {{components: object[], missing: string[]}}  `components` sorted by formula; each license says
 *       where it is copied from (`keg` or `repo`), its path there and its name in `licenses/<formula>/`.
 */
export function buildComponents({ prefix, copies, formulas, kegs, extras = EXTRA_LICENSES }) {
  const missing = [];
  const byKeg = new Map();
  for (const { inPackage, real } of copies) {
    const k = kegOf(real, prefix);
    if (!k) { missing.push(`${inPackage}: comes from ${real}, outside the Cellar of ${prefix}; its formula is unknown`); continue; }
    const key = `${k.formula}/${k.version}`;
    if (!byKeg.has(key)) byKeg.set(key, { ...k, files: [] });
    byKeg.get(key).files.push(inPackage);
  }

  const components = [];
  const seen = new Map();
  for (const [key, { formula, version, files }] of [...byKeg].sort(([, a], [, b]) => a.formula.localeCompare(b.formula) || a.version.localeCompare(b.version))) {
    if (seen.has(formula)) { missing.push(`${formula}: the package mixes versions ${seen.get(formula)} and ${version}`); continue; }
    seen.set(formula, version);
    const info = formulas.get(formula);
    const keg = kegs.get(key);
    if (!info) { missing.push(`${formula} ${version}: Homebrew does not give its license (brew info)`); continue; }
    if (!info.license) missing.push(`${formula} ${version}: the formula declares no license`);
    const source = sourceFromSbom(keg?.sbom, formula) ?? sourceFromFormula(info, version);
    if (!source) missing.push(`${formula} ${version}: its keg does not say where the source came from (sbom.spdx.json) and today's formula is for version ${formulaVersion(info)}`);

    const licenses = (keg?.files ?? []).filter((n) => isLicenseFile(n, info.license)).sort()
      .map((name) => ({ from: "keg", path: name, name }));
    const extra = extras[formula] ?? {};
    for (const path of extra.keg ?? []) licenses.push({ from: "keg", path, name: path.split("/").pop() });
    for (const path of extra.repo ?? []) licenses.push({ from: "repo", path, name: path.split("/").pop() });
    if (!licenses.length) missing.push(`${formula} ${version}: its keg carries no license text; copy it from the source into instalador/licenses/${formula}/ and name it in EXTRA_LICENSES`);
    const repeated = licenses.map((l) => l.name).filter((n, i, ns) => ns.indexOf(n) !== i);
    if (repeated.length) missing.push(`${formula} ${version}: two license texts are named ${repeated.join(", ")}`);

    components.push({
      formula, version, license: info.license ?? null, homepage: info.homepage ?? null, source,
      formulaFile: formulaFile(info, version), files: files.sort(), licenses,
    });
  }
  return { components, missing };
}

const LIBRARY_COPYLEFT_RE = /\b(LGPL|MPL)-/;

/** `tessdata/configs/alto` and its 31 siblings read as `tessdata/configs/ (32 files)`. */
function summarizeFiles(files) {
  const loose = [];
  const folders = new Map();
  for (const f of files) {
    const parent = f.slice(0, f.lastIndexOf("/"));
    if (parent.includes("/")) folders.set(parent, (folders.get(parent) ?? 0) + 1);
    else loose.push(f);
  }
  return [...loose, ...[...folders].map(([d, n]) => (n === 1 ? files.find((f) => f.startsWith(`${d}/`)) : `${d}/ (${n} files)`))].join(", ");
}

/** Splits into lines of at most `width` columns, like the fixed paragraphs of NOTICES.txt. */
function wrap(text, width = 105) {
  const lines = [];
  let current = "";
  for (const word of text.split(" ")) {
    if (current && current.length + 1 + word.length > width) { lines.push(current); current = word; }
    else current = current ? `${current} ${word}` : word;
  }
  return current ? [...lines, current] : lines;
}

/**
 * The text of `licenses/NOTICES.txt`.
 * @param {{version:string, chip:string, repository:string, node:{version:string}, components:object[]}} p
 */
export function noticesText({ version, chip, repository, node, components }) {
  const poppler = components.find((c) => c.formula === "poppler");
  const libraries = components.filter((c) => c.formula !== "poppler" && LIBRARY_COPYLEFT_RE.test(c.license ?? ""));
  const acknowledgments = Object.entries(ACKNOWLEDGMENTS)
    .filter(([id]) => components.some((c) => new RegExp(`\\b${id}\\b`).test(c.license ?? "")))
    .map(([, text]) => text);

  const l = [];
  l.push(`finco ${version} for ${chip}: licenses and source code of what this package carries`, "");
  l.push(
    "finco is free software under the MIT license (finco/LICENSE). finco.app also carries programs from other",
    "projects: Node.js, poppler, tesseract and the libraries they load. Each stays under its own license and",
    "finco does not change their code: they are separate programs that finco runs. The Homebrew ones are as",
    "Homebrew built them for this chip, with two changes to the binary: the paths they use to find their",
    "libraries inside the package (install_name_tool) and the signature (ad hoc).",
    "",
    "Below is each component with its exact version, the package files that belong to it (under",
    "Contents/Resources), its license, the address of its source code and where in this folder its license",
    "text is.",
    "",
  );
  if (poppler) {
    l.push("POPPLER SOURCE CODE", "");
    l.push(`poppler ${poppler.version} is distributed under ${poppler.license}. Its complete corresponding source code`);
    l.push("is at", `  ${poppler.source}`);
    if (poppler.formulaFile) l.push(`and the Homebrew formula that built it is ${poppler.formulaFile.exact ? "at" : "in the history of"}`, `  ${poppler.formulaFile.url}`);
    l.push("");
  }
  if (libraries.length) {
    l.push(...wrap(`The libraries under the LGPL or MPL (${libraries.map((c) => c.formula).join(", ")}) ship as separate files `
      + "in Contents/Resources/lib, and can be replaced with another build. Their source code is on the "
      + "\"Source\" line of each one."), "");
  }
  if (acknowledgments.length) l.push("ACKNOWLEDGMENTS", "", ...acknowledgments.map((t) => `  ${t}`), "");

  l.push("COMPONENTS", "");
  l.push(`finco ${version}`, "  License: MIT", `  Source: Contents/Resources/codigo and https://github.com/${repository}`, "  Text: finco/LICENSE, finco/NOTICE", "");
  l.push(
    `Node.js ${node.version}`, "  Files: bin/node",
    "  License: MIT; the same text carries the licenses of what Node bundles (V8, OpenSSL, ICU, libuv and others)",
    `  Source: https://nodejs.org/dist/v${node.version}/node-v${node.version}.tar.gz`, "  Text: node/LICENSE", "",
  );
  for (const c of components) {
    l.push(`${c.formula} ${c.version}`, `  Files: ${summarizeFiles(c.files)}`, `  License: ${c.license}`);
    if (c.homepage) l.push(`  Homepage: ${c.homepage}`);
    l.push(`  Source: ${c.source}`);
    if (c.formulaFile) l.push(`  Homebrew formula${c.formulaFile.exact ? "" : " (history; look for this version)"}: ${c.formulaFile.url}`);
    l.push(`  Text: ${c.licenses.map((x) => `${c.formula}/${x.name}`).join(", ")}`, "");
  }
  return l.join("\n");
}
