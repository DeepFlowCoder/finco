// The PDF readers a package carries are the ones the repository pins, by formula version and file hash.
// Intent: the maintainer's approved plan for the PDF readers asks for a tracked ops/dev/lectores-fijados.json with each
// formula's version and the sha256 of every file empaquetar.sh copies; packaging fails naming the difference; a
// proposing command rewrites the file, so a new reader enters only through a reviewed commit; the release notes name
// the reader versions.
// SYNTHETIC: a Homebrew prefix laid out the way Homebrew lays out its Cellar, holding invented bytes, and the
// copies.txt that empaquetar.sh writes for it. The command is the one empaquetar.sh runs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPin } from "../../ops/dev/lectores-fijados.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "ops", "dev", "pin-readers.mjs");

// What empaquetar.sh copies, as `<file in Resources>`, `<formula>/<version>` and the path inside the keg.
const COPIED = [
  ["bin/pdftotext", "poppler/26.12.0", "bin/pdftotext"],
  ["bin/pdftoppm", "poppler/26.12.0", "bin/pdftoppm"],
  ["bin/pdfinfo", "poppler/26.12.0", "bin/pdfinfo"],
  ["bin/tesseract", "tesseract/5.5.5", "bin/tesseract"],
  ["lib/libpoppler.152.dylib", "poppler/26.12.0", "lib/libpoppler.152.dylib"],
  ["lib/libleptonica.6.dylib", "leptonica/1.87.0", "lib/libleptonica.6.dylib"],
  ["lib/libopenjp2.7.dylib", "openjpeg/2.5.4_1", "lib/libopenjp2.7.dylib"],
  ["tessdata/eng.traineddata", "tesseract/5.5.5", "share/tessdata/eng.traineddata"],
  ["tessdata/spa.traineddata", "tesseract-lang/4.1.0", "share/tessdata/spa.traineddata"],
  ["tessdata/configs/tsv", "tesseract/5.5.5", "share/tessdata/configs/tsv"],
];

let work;
before(() => { work = mkdtempSync(join(tmpdir(), "fc-lectores-fijados-")); });
after(() => rmSync(work, { recursive: true, force: true }));

const sha = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;

/** A Homebrew prefix holding `rows`, and the copies.txt for it. Each file's bytes name it. */
function build(name, rows = COPIED) {
  const prefix = join(work, name, "homebrew");
  const lines = [];
  for (const [file, keg, inside] of rows) {
    const real = join(prefix, "Cellar", keg, inside);
    mkdirSync(dirname(real), { recursive: true });
    writeFileSync(real, `invented ${keg} ${inside}\n`);
    lines.push(`${file}\t${real}`);
  }
  const copies = join(work, name, "copies.txt");
  writeFileSync(copies, `${lines.join("\n")}\n`);
  return { prefix, copies, dir: join(work, name) };
}

/** The pin those invented files must produce, worked out from the rows and their bytes. */
function expectedPin(rows = COPIED) {
  const formulas = {};
  const files = {};
  for (const [file, keg, inside] of rows) {
    const [formula, version] = keg.split("/");
    formulas[formula] = version;
    files[file] = { formula, sha256: sha(`invented ${keg} ${inside}\n`) };
  }
  return { arm64: { formulas, files } };
}

const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8" });
const writePin = (dir, pin) => { const p = join(dir, "pin.json"); writeFileSync(p, `${JSON.stringify(pin, null, 2)}\n`); return p; };
const check = (b, pin, ...more) => run("check", "--copies", b.copies, "--prefix", b.prefix, "--chip", "arm64", "--pin", pin, ...more);
const differences = (r) => r.stderr.split("\n").filter((l) => l.startsWith("  - ")).map((l) => l.slice(4)).sort();

test("packaging goes on when every copied reader file matches the pin", () => {
  const b = build("matches");
  const r = check(b, writePin(b.dir, expectedPin()));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the 10 reader files copied from 5 formulas match the pin for arm64/);
});

test("packaging stops naming each way the copied readers differ from the pin, and leaves the pin that would match", () => {
  const rows = COPIED.filter(([file]) => file !== "tessdata/configs/tsv")
    .map((row) => row[0] === "lib/libopenjp2.7.dylib" ? [row[0], "openjpeg/2.5.4_2", row[2]] : row)
    .concat([["lib/libarchive.13.dylib", "libarchive/3.8.11", "lib/libarchive.13.dylib"]]);
  const b = build("differs", rows);
  writeFileSync(join(b.prefix, "Cellar", "poppler/26.12.0", "bin/pdftotext"), "a pdftotext nobody reviewed\n");
  const proposal = join(b.dir, "salida", "lectores-fijados.json");
  const r = check(b, writePin(b.dir, expectedPin()), "--proposal", proposal);
  assert.equal(r.status, 1);
  assert.deepEqual(differences(r), [
    `bin/pdftotext: ${sha("a pdftotext nobody reviewed\n").slice(0, 19)}… where the pin holds ${sha("invented poppler/26.12.0 bin/pdftotext\n").slice(0, 19)}…`,
    `lib/libarchive.13.dylib: copied from libarchive but not pinned`,
    `lib/libopenjp2.7.dylib: ${sha("invented openjpeg/2.5.4_2 lib/libopenjp2.7.dylib\n").slice(0, 19)}… where the pin holds ${sha("invented openjpeg/2.5.4_1 lib/libopenjp2.7.dylib\n").slice(0, 19)}…`,
    "libarchive 3.8.11: copied but not pinned",
    "openjpeg: 2.5.4_2 copied, 2.5.4_1 pinned",
    "tessdata/configs/tsv: pinned but not copied",
  ].sort());
  const want = expectedPin(rows);
  want.arm64.files["bin/pdftotext"].sha256 = sha("a pdftotext nobody reviewed\n");
  assert.deepEqual(JSON.parse(readFileSync(proposal, "utf8")), want);
});

test("an empty pin stops packaging naming every copied file", () => {
  const b = build("empty");
  const r = check(b, writePin(b.dir, { arm64: { formulas: {}, files: {} } }));
  assert.equal(r.status, 1);
  for (const [file] of COPIED) assert.ok(differences(r).some((d) => d.startsWith(`${file}: copied from `)), file);
});

test("a copy that comes from no Homebrew keg stops packaging, and no pin is proposed for it", () => {
  const b = build("stray");
  const outside = join(b.dir, "elsewhere", "pdfinfo");
  mkdirSync(dirname(outside), { recursive: true });
  writeFileSync(outside, "a pdfinfo from outside Homebrew\n");
  writeFileSync(b.copies, readFileSync(b.copies, "utf8").replace(/^bin\/pdfinfo\t.*$/m, `bin/pdfinfo\t${outside}`));
  const proposal = join(b.dir, "salida", "lectores-fijados.json");
  const r = check(b, writePin(b.dir, expectedPin()), "--proposal", proposal);
  assert.equal(r.status, 1);
  assert.ok(differences(r).includes("bin/pdfinfo: does not come from a Homebrew keg"));
  assert.ok(!r.stderr.includes(outside), "the message names a path outside the bundle");
  assert.equal(existsSync(proposal), false, "a proposal was written for a copy from outside Homebrew");
});

test("the proposing command rewrites the pin from what was copied, and packaging then goes on", () => {
  const b = build("propose");
  const pin = writePin(b.dir, { arm64: { formulas: {}, files: {} } });
  const r = run("propose", "--copies", b.copies, "--prefix", b.prefix, "--chip", "arm64", "--pin", pin);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(pin, "utf8")), expectedPin());
  assert.equal(check(b, pin).status, 0);
});

test("the release notes name each reader formula with its pinned version", () => {
  const b = build("notes");
  const r = run("notes", "--chip", "arm64", "--pin", writePin(b.dir, expectedPin()));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^## PDF readers\n/);
  assert.deepEqual(r.stdout.split("\n").filter((l) => l.startsWith("- ")), ["- poppler 26.12.0", "- tesseract 5.5.5", "- tesseract-lang 4.1.0"]);
  assert.match(r.stdout, /They load libraries from 2 more formulas, pinned the same way\./);
  assert.equal(run("notes", "--pin", writePin(b.dir, { arm64: { formulas: {}, files: {} } })).status, 1, "notes went out with no readers");
});

test("a malformed pin is refused instead of read as no difference", () => {
  const b = build("malformed");
  // A hex digest is refused too: the pin keeps base64 so that no hash reads as a card number to the privacy gate.
  const hex = createHash("sha256").update("invented poppler/26.12.0 bin/pdftotext\n").digest("hex");
  for (const value of ["not-a-hash", hex]) {
    const bad = expectedPin();
    bad.arm64.files["bin/pdftotext"].sha256 = value;
    const r = check(b, writePin(b.dir, bad));
    assert.equal(r.status, 1, value);
    assert.match(r.stderr, /lectores-fijados-invalido: arm64: bin\/pdftotext/, value);
  }
});

test("the tracked pin is well formed", () => {
  assert.doesNotThrow(() => readPin(readFileSync(join(ROOT, "ops", "dev", "lectores-fijados.json"), "utf8")));
});
