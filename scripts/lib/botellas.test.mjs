// A build installs exactly the PDF readers the repository pins: it fetches each pinned Homebrew bottle by its digest,
// refuses one whose bytes differ or that can no longer be fetched, and pours it where packaging copies the readers from.
// Intent: the maintainer chose that builds install exactly the pinned readers (each formula's bottle, checked against
// the pin and poured), that a pinned bottle that can no longer be fetched stops packaging naming it, and that the
// proposing command takes what Homebrew offers that day. The review then asked that a registry that only fails for a
// while be named as a run to repeat, not as a bottle gone, after attempts some seconds apart.
// SYNTHETIC: invented bottles laid out the way Homebrew packs them (`<formula>/<version>/…`, gzipped tar), served by a
// local stand-in for Homebrew's package registry and its formula API in the shape the real ones answer. The command is
// the one empaquetar.sh runs.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "ops", "dev", "pin-readers.mjs");
const TAG = "arm64_sequoia";

let work;
let server;
let base;
let routes;
let seen;
before(async () => {
  work = mkdtempSync(join(tmpdir(), "fc-botellas-"));
  server = createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization, at: Date.now() });
    const body = routes.get(req.url);
    if (body?.status) { res.writeHead(body.status); res.end(); return; }
    res.writeHead(body ? 200 : 404);
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(work, { recursive: true, force: true }); });
beforeEach(() => { routes = new Map(); seen = []; });

const hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sri = (bytes) => `sha256-${createHash("sha256").update(bytes).digest("base64")}`;

/** A gzipped tar holding `<formula>/<version>/<path>` for each of `files`, the way a Homebrew bottle does. */
function bottle(formula, version, files) {
  const src = mkdtempSync(join(work, "src-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(src, formula, version, path)), { recursive: true });
    writeFileSync(join(src, formula, version, path), text);
  }
  const out = join(src, "bottle.tar.gz");
  execFileSync("tar", ["-czf", out, "-C", src, formula], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  return readFileSync(out);
}

const blob = (image, bytes) => `/v2/homebrew/core/${image}/blobs/sha256:${hex(bytes)}`;

/** The pin of `kegs` ({formula: {image, version, bytes}}), with one copied file per formula. */
function pinOf(kegs) {
  const entry = { bottles: {}, files: {}, formulas: {} };
  for (const [formula, k] of Object.entries(kegs)) {
    entry.formulas[formula] = k.version;
    entry.bottles[formula] = { image: k.image, sha256: sri(k.bytes), tag: TAG };
    entry.files[`lib/lib${formula.replace("@", "")}.dylib`] = { formula, sha256: sri(`invented ${formula}\n`) };
  }
  return { arm64: entry };
}

/** The formula API's answer for `name`, offering `files` as its bottles. */
function formula(name, version, files, more = {}) {
  const tags = Object.fromEntries(Object.entries(files).map(([tag, { image, bytes }]) => [tag, {
    cellar: tag === "all" ? ":any_skip_relocation" : "/opt/homebrew/Cellar",
    url: `https://ghcr.io/v2/homebrew/core/${image}/blobs/sha256:${hex(bytes)}`,
    sha256: hex(bytes),
  }]));
  return JSON.stringify({
    name, versions: { stable: version, head: null, bottle: true }, revision: 0,
    bottle: { stable: { rebuild: 0, root_url: "https://ghcr.io/v2/homebrew/core", files: tags } },
    dependencies: [], uses_from_macos: [], variations: {}, ...more,
  });
}

function pour(pin, ...args) {
  const dir = mkdtempSync(join(work, "run-"));
  const pinPath = join(dir, "pin.json");
  writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
  const into = join(dir, "lectores");
  const env = { ...process.env, NODE_TEST_CONTEXT: "child", FC_BOTTLE_REGISTRY: `${base}/v2/homebrew/core`, FC_BREW_API: `${base}/api/formula` };
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "pour", "--chip", "arm64", "--into", into, "--pin", pinPath, ...args], { cwd: ROOT, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => resolve({ status, stdout, stderr, into }));
  });
}

test("each pinned bottle is fetched by its digest with the registry's anonymous token and poured into its keg", async () => {
  const kegs = {
    poppler: { image: "poppler", version: "26.12.0", bytes: bottle("poppler", "26.12.0", { "bin/pdftotext": "invented pdftotext\n" }) },
    "icu4c@79": { image: "icu4c/79", version: "79.1", bytes: bottle("icu4c@79", "79.1", { "lib/libicuuc.79.dylib": "invented icu\n" }) },
  };
  for (const k of Object.values(kegs)) routes.set(blob(k.image, k.bytes), k.bytes);
  const r = await pour(pinOf(kegs));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /poured the 2 bottles the pin holds for arm64/);
  assert.equal(readFileSync(join(r.into, "opt", "poppler", "bin", "pdftotext"), "utf8"), "invented pdftotext\n");
  assert.equal(readFileSync(join(r.into, "opt", "icu4c@79", "lib", "libicuuc.79.dylib"), "utf8"), "invented icu\n");
  assert.equal(readlinkSync(join(r.into, "opt", "icu4c@79")), join("..", "Cellar", "icu4c@79", "79.1"));
  assert.deepEqual(seen.map((s) => s.url).sort(), Object.values(kegs).map((k) => blob(k.image, k.bytes)).sort(), "it asked for other addresses");
  assert.ok(seen.every((s) => s.authorization === "Bearer QQ=="), "a bottle was asked for without the anonymous token");
  assert.deepEqual(JSON.parse(readFileSync(join(r.into, "bottles.json"), "utf8")), {
    poppler: { image: "poppler", sha256: sri(kegs.poppler.bytes), tag: TAG, version: "26.12.0" },
    "icu4c@79": { image: "icu4c/79", sha256: sri(kegs["icu4c@79"].bytes), tag: TAG, version: "79.1" },
  });
});

test("a bottle whose bytes differ from the pin is refused naming its formula, and nothing is poured from it", async () => {
  const bytes = bottle("poppler", "26.12.0", { "bin/pdftotext": "invented pdftotext\n" });
  const other = bottle("poppler", "26.12.0", { "bin/pdftotext": "a pdftotext nobody reviewed\n" });
  routes.set(blob("poppler", bytes), other);
  const r = await pour(pinOf({ poppler: { image: "poppler", version: "26.12.0", bytes } }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`bottle-differs: poppler 26\\.12\\.0: ${sri(other).slice(0, 19).replace(/[+/]/g, "\\$&")}… where the pin holds ${sri(bytes).slice(0, 19).replace(/[+/]/g, "\\$&")}…`));
  assert.equal(existsSync(join(r.into, "opt", "poppler")), false, "the differing bottle was poured");
});

test("a pinned bottle the registry no longer serves stops packaging naming its formula and version", async () => {
  const bytes = bottle("poppler", "26.12.0", { "bin/pdftotext": "invented pdftotext\n" });
  const r = await pour(pinOf({ poppler: { image: "poppler", version: "26.12.0", bytes } }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bottle-gone: poppler 26\.12\.0 \(HTTP 404\); a pin pull request names a bottle Homebrew still serves/);
});

test("a registry that keeps failing for now is named as a run to repeat, after three attempts some seconds apart", async () => {
  const bytes = bottle("poppler", "26.12.0", { "bin/pdftotext": "invented pdftotext\n" });
  routes.set(blob("poppler", bytes), { status: 503 });
  const r = await pour(pinOf({ poppler: { image: "poppler", version: "26.12.0", bytes } }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bottle-unreachable: poppler 26\.12\.0 \(HTTP 503, 3 attempts\); the registry did not serve it now: repeat the run/);
  assert.ok(!r.stderr.includes("pin pull request"), "a passing outage was sent to a pin pull request");
  assert.equal(seen.length, 3);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].at - seen[i - 1].at >= 1000, "the attempts were sent back to back");
});

test("a bottle that holds another version than the pinned one is refused", async () => {
  const bytes = bottle("poppler", "26.11.0", { "bin/pdftotext": "invented pdftotext\n" });
  routes.set(blob("poppler", bytes), bytes);
  const r = await pour(pinOf({ poppler: { image: "poppler", version: "26.12.0", bytes } }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bottle-outside-its-keg: poppler: the bottle holds poppler\/26\.11\.0, not poppler\/26\.12\.0/);
  assert.equal(existsSync(join(r.into, "opt", "poppler")), false);
});

/**
 * Today's formulas: the three readers and leptonica, which tesseract depends on. Poppler also names zlib, which macOS
 * provides; tesseract's Linux variation adds glibc; and leptonica needs libpng only in this Mac's own variation, the
 * way Homebrew's API lists a dependency macOS 15 needs and a newer macOS provides.
 */
function homebrewToday() {
  const b = {
    poppler: bottle("poppler", "26.12.0", { "bin/pdftotext": "today's pdftotext\n" }),
    tesseract: bottle("tesseract", "5.5.6", { "bin/tesseract": "today's tesseract\n" }),
    "tesseract-lang": bottle("tesseract-lang", "4.1.0", { "share/tessdata/spa.traineddata": "today's spa\n" }),
    leptonica: bottle("leptonica", "1.87.0", { "lib/libleptonica.6.dylib": "today's leptonica\n" }),
    libpng: bottle("libpng", "1.6.53", { "lib/libpng16.16.dylib": "today's libpng\n" }),
  };
  for (const [name, bytes] of Object.entries(b)) routes.set(blob(name, bytes), bytes);
  const at = (name, ...tags) => Object.fromEntries(tags.map((t) => [t, { image: name, bytes: b[name] }]));
  routes.set("/api/formula/poppler.json", formula("poppler", "26.12.0", at("poppler", TAG, "sequoia"), { uses_from_macos: ["zlib"] }));
  routes.set("/api/formula/tesseract.json", formula("tesseract", "5.5.6", at("tesseract", TAG), {
    dependencies: ["leptonica"], variations: { x86_64_linux: { dependencies: ["leptonica", "glibc"] } },
  }));
  routes.set("/api/formula/tesseract-lang.json", formula("tesseract-lang", "4.1.0", at("tesseract-lang", "all"), { dependencies: ["tesseract"] }));
  routes.set("/api/formula/leptonica.json", formula("leptonica", "1.87.0", at("leptonica", TAG), {
    variations: { [TAG]: { dependencies: ["libpng"] } },
  }));
  routes.set("/api/formula/libpng.json", formula("libpng", "1.6.53", at("libpng", TAG)));
  return b;
}

test("with nothing pinned, or with --current, it pours the bottles Homebrew offers today for the readers and their dependencies", async () => {
  const b = homebrewToday();
  const empty = { arm64: { bottles: {}, files: {}, formulas: {} } };
  const pinned = pinOf({ poppler: { image: "poppler", version: "26.11.0", bytes: Buffer.from("an older bottle\n") } });
  for (const [pin, args] of [[empty, []], [pinned, ["--current"]]]) {
    const r = await pour(pin, ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /poured the 5 bottles Homebrew offers today for arm64 .*, not pinned ones/);
    assert.deepEqual(JSON.parse(readFileSync(join(r.into, "bottles.json"), "utf8")), {
      poppler: { image: "poppler", sha256: sri(b.poppler), tag: TAG, version: "26.12.0" },
      tesseract: { image: "tesseract", sha256: sri(b.tesseract), tag: TAG, version: "5.5.6" },
      "tesseract-lang": { image: "tesseract-lang", sha256: sri(b["tesseract-lang"]), tag: "all", version: "4.1.0" },
      leptonica: { image: "leptonica", sha256: sri(b.leptonica), tag: TAG, version: "1.87.0" },
      libpng: { image: "libpng", sha256: sri(b.libpng), tag: TAG, version: "1.6.53" },
    });
    assert.equal(readFileSync(join(r.into, "opt", "tesseract-lang", "share", "tessdata", "spa.traineddata"), "utf8"), "today's spa\n");
  }
  assert.ok(!seen.some((s) => /zlib|glibc|26\.11/.test(s.url)), "it asked for a formula the readers do not load on this Mac");
});

test("a reader Homebrew offers no bottle of for this Mac is refused naming it", async () => {
  homebrewToday();
  const bytes = bottle("poppler", "26.12.0", { "bin/pdftotext": "today's pdftotext\n" });
  routes.set("/api/formula/poppler.json", formula("poppler", "26.12.0", { sequoia: { image: "poppler", bytes }, x86_64_linux: { image: "poppler", bytes } }));
  const r = await pour({ arm64: { bottles: {}, files: {}, formulas: {} } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bottle-missing: Homebrew offers no arm64_sequoia bottle of poppler/);
});
