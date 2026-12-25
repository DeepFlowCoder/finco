// The PDF readers finco.app carries are pinned in the repository (`ops/dev/lectores-fijados.json`): for each chip,
// the version of each Homebrew formula they come from and the SHA-256 of every file `empaquetar.sh` copies from
// Homebrew (the four programs, every library they load and tesseract's language data). Homebrew installs whatever
// its formulas hold on the day of the build, so without the pin a release could carry a reader nobody reviewed.
// Packaging compares what it copied with the pin and stops, naming each difference; moving to another reader is a
// pull request that edits the pin, which `bash ops/dev/empaquetar.sh --proponer-lectores` writes and a failed build
// leaves as a proposal beside its output.
//
// The hash is of the Homebrew original (the real path `copies.txt` records), not of the copy in the bundle:
// `empaquetar-dylibs.mjs` rewrites every copy's load paths and the bundle is re-signed, so a copy's bytes depend on
// this repository's own steps, while the original is exactly what Homebrew delivered.
//
// The hash is written in base64 as `sha256-…` (the Subresource Integrity form), never in hex: about one hex digest
// in a thousand holds a run of digits the privacy detector reads as a card number, which would stop the pin's commit.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { kegOf } from "../../scripts/lib/package-licenses.mjs";

export const CHIPS = Object.freeze(["arm64", "x86_64"]);
const RE_FILE = /^(?:bin|lib|tessdata)(?:\/[\w+@-][\w.+@-]*)+$/;
const RE_FORMULA = /^[a-z0-9][\w.+@-]*$/;
const RE_VERSION = /^[0-9][\w.+-]*$/;
const RE_SHA = /^sha256-[A-Za-z0-9+/]{43}=$/;

function invalid(why) {
  return new Error(`lectores-fijados-invalido: ${why}`);
}

/** Every key of `o` in order, so that the file a proposal writes has one form only. */
function sorted(o) {
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
}

/** @returns {{[chip: string]: {formulas: {[formula: string]: string}, files: {[file: string]: {formula: string, sha256: string}}}}} */
export function readPin(text) {
  let pin;
  try { pin = JSON.parse(text); } catch { throw new Error("lectores-fijados-ilegible"); }
  if (!pin || typeof pin !== "object" || Array.isArray(pin)) throw invalid("not an object");
  for (const [chip, entry] of Object.entries(pin)) {
    if (!CHIPS.includes(chip)) throw invalid(`unknown chip ${chip}`);
    const { formulas, files, ...rest } = entry ?? {};
    if (Object.keys(rest).length) throw invalid(`${chip}: unknown key ${Object.keys(rest)[0]}`);
    if (!formulas || typeof formulas !== "object" || !files || typeof files !== "object") throw invalid(`${chip}: formulas and files are required`);
    for (const [formula, version] of Object.entries(formulas)) {
      if (!RE_FORMULA.test(formula) || !RE_VERSION.test(String(version))) throw invalid(`${chip}: formula ${formula}`);
    }
    const used = new Set();
    for (const [file, f] of Object.entries(files)) {
      if (!RE_FILE.test(file)) throw invalid(`${chip}: file ${file}`);
      if (!f || !Object.hasOwn(formulas, f.formula) || !RE_SHA.test(f.sha256 ?? "") || Object.keys(f).length !== 2) throw invalid(`${chip}: ${file}`);
      used.add(f.formula);
    }
    const unused = Object.keys(formulas).find((formula) => !used.has(formula));
    if (unused) throw invalid(`${chip}: no file comes from ${unused}`);
  }
  return pin;
}

/** The lines of `copies.txt`: `<file in Resources>\t<real Homebrew path>`. */
export function parseCopies(text) {
  const copies = new Map();
  for (const line of String(text).split("\n")) {
    if (!line) continue;
    const [file, real, ...more] = line.split("\t");
    if (!file || !real || more.length || !RE_FILE.test(file)) throw new Error(`copias-ilegibles: ${file || "(empty file name)"}`);
    if (copies.has(file) && copies.get(file) !== real) throw new Error(`copias-ilegibles: ${file} comes from two files`);
    copies.set(file, real);
  }
  return copies;
}

const sha256Of = (path) => `sha256-${createHash("sha256").update(readFileSync(path)).digest("base64")}`;

/**
 * What a build copied, in the pin's shape, plus the copies that come from no keg under the prefix.
 * @param {Map<string, string>} copies
 */
export function observe(copies, prefix, hash = sha256Of) {
  const formulas = {};
  const files = {};
  const differences = [];
  for (const [file, real] of copies) {
    const keg = kegOf(real, prefix);
    if (!keg) { differences.push(`${file}: does not come from a Homebrew keg`); continue; }
    if (formulas[keg.formula] && formulas[keg.formula] !== keg.version) {
      differences.push(`${keg.formula}: two versions copied, ${formulas[keg.formula]} and ${keg.version}`);
      continue;
    }
    formulas[keg.formula] = keg.version;
    files[file] = { formula: keg.formula, sha256: hash(real) };
  }
  return { entry: { formulas: sorted(formulas), files: sorted(files) }, differences };
}

/** Each way the copied readers differ from the pin of `chip`, one sentence each; [] when they match. */
export function compare(pin, chip, observed) {
  const out = [...observed.differences];
  const pinned = pin[chip] ?? { formulas: {}, files: {} };
  if (!pin[chip]) out.push(`the pin has no entry for ${chip}`);
  const { formulas, files } = observed.entry;
  for (const [formula, version] of Object.entries(formulas)) {
    const want = pinned.formulas[formula];
    if (want === undefined) out.push(`${formula} ${version}: copied but not pinned`);
    else if (want !== version) out.push(`${formula}: ${version} copied, ${want} pinned`);
  }
  for (const [formula, version] of Object.entries(pinned.formulas)) {
    if (!Object.hasOwn(formulas, formula)) out.push(`${formula} ${version}: pinned but nothing copied comes from it`);
  }
  for (const [file, f] of Object.entries(files)) {
    const want = pinned.files[file];
    if (!want) out.push(`${file}: copied from ${f.formula} but not pinned`);
    else if (want.formula !== f.formula) out.push(`${file}: comes from ${f.formula} where the pin says ${want.formula}`);
    else if (want.sha256 !== f.sha256) out.push(`${file}: ${f.sha256.slice(0, 19)}… where the pin holds ${want.sha256.slice(0, 19)}…`);
  }
  for (const file of Object.keys(pinned.files)) {
    if (!Object.hasOwn(files, file)) out.push(`${file}: pinned but not copied`);
  }
  return out;
}

/** The pin with `chip`'s entry replaced by what was copied, as the text of the file. */
export function propose(pin, chip, observed) {
  if (observed.differences.length) throw new Error(`lectores-no-proponibles: ${observed.differences[0]}`);
  return `${JSON.stringify(sorted({ ...pin, [chip]: observed.entry }), null, 2)}\n`;
}

/**
 * The release notes' section on the readers: the formulas that bring a program or language data, with their
 * versions. Throws when the chip has none pinned, so notes never go out without them.
 */
export function readerNotes(pin, chip = "arm64") {
  const entry = pin[chip];
  const readers = [...new Set(Object.entries(entry?.files ?? {})
    .filter(([file]) => !file.startsWith("lib/")).map(([, f]) => f.formula))].sort();
  if (!readers.length) throw new Error(`lectores-sin-fijar: ${chip}`);
  const libraries = new Set(Object.values(entry.files).map((f) => f.formula).filter((f) => !readers.includes(f)));
  return [
    "## PDF readers",
    "",
    `This version reads statements with these Homebrew programs, each file pinned by its SHA-256 in \`ops/dev/lectores-fijados.json\`:`,
    "",
    ...readers.map((formula) => `- ${formula} ${entry.formulas[formula]}`),
    "",
    `They load libraries from ${libraries.size} more formulas, pinned the same way.`,
    "",
  ].join("\n");
}
