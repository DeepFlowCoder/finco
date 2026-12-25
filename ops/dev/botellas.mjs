// botellas — pours the Homebrew bottles of the PDF readers into a folder laid out like a Homebrew prefix
// (`Cellar/<formula>/<version>` and `opt/<formula>`), for empaquetar.sh to copy the readers from.
//
// From the pin (`ops/dev/lectores-fijados.json`), every bottle is fetched from Homebrew's package registry by the digest
// the pin holds and checked against it, so the readers a build carries change only when a pull request changes the
// pin, never with that week's Homebrew. With no bottle pinned for the chip, or with `current`, it takes what Homebrew's
// API offers today for the readers and every formula they depend on: the comparison that follows then stops and
// proposes the pin.
//
// A bottle is unpacked as it is, without Homebrew's own pour. That pour rewrites the `@@HOMEBREW_PREFIX@@` load paths
// and signs each file again with whatever Homebrew the machine runs that week, while empaquetar-dylibs.mjs rewrites
// every load path of what it copies anyway, finding each library by its name under `opt/`. So the bytes the pin
// hashes are the bottle's own, fixed by its digest.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

/** The formulas whose programs or data the package copies; every library they load comes from their dependencies. */
const READER_FORMULAS = Object.freeze(["poppler", "tesseract", "tesseract-lang"]);

// The bottles of the macOS release.yml builds on (macos-15), so the package's measured minimum macOS stays the one
// those bottles ask for. Homebrew builds no macOS Intel bottles since September 2026: x86_64 is packaged from a
// Homebrew prefix the builder names (empaquetar.sh --origen).
const BOTTLE_TAGS = Object.freeze({ arm64: "arm64_sequoia" });

// Tests point these at a local stand-in; nothing else can, so a build never pours from another registry.
const underTest = () => Boolean(process.env.NODE_TEST_CONTEXT);
const registry = () => (underTest() && process.env.FC_BOTTLE_REGISTRY) || "https://ghcr.io/v2/homebrew/core";
const api = () => (underTest() && process.env.FC_BREW_API) || "https://formulae.brew.sh/api/formula";

const DOWNLOAD_MS = 10 * 60_000;
// Homebrew's own downloads retry too: one dropped connection among some sixty bottles should not fail a release.
// The attempts are seconds apart, so a short registry outage is waited out instead of met three times in a row.
const ATTEMPTS = 3;
const PAUSE_MS = 3_000;
const RE_BOTTLE_URL = /^https:\/\/ghcr\.io\/v2\/homebrew\/core\/([a-z0-9][a-z0-9._/-]*)\/blobs\/sha256:([0-9a-f]{64})$/;

const sri = (hex) => `sha256-${Buffer.from(hex, "hex").toString("base64")}`;
const hexOf = (sriHash) => Buffer.from(sriHash.slice("sha256-".length), "base64").toString("hex");

async function getJson(url, what) {
  let last = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await delay(PAUSE_MS);
    let res;
    try { res = await fetch(url, { signal: AbortSignal.timeout(60_000) }); } catch (e) { last = e.cause?.code ?? e.name; continue; }
    if (res.ok) return res.json();
    last = `HTTP ${res.status}`;
    if (res.status < 500 && res.status !== 429) break;
  }
  throw new Error(`homebrew-api-unreachable: ${what} (${last})`);
}

/** What Homebrew offers today for the readers and everything they depend on, in the pin's bottle form. */
async function currentBottles(chip) {
  const tag = BOTTLE_TAGS[chip];
  if (!tag) throw new Error(`bottle-missing: Homebrew builds no ${chip} bottles; package ${chip} from a Homebrew prefix of that chip (empaquetar.sh --origen)`);
  const bottles = {};
  const queue = [...READER_FORMULAS];
  while (queue.length) {
    const name = queue.shift();
    if (Object.hasOwn(bottles, name)) continue;
    const f = await getJson(`${api()}/${encodeURIComponent(name)}.json`, name);
    const files = f.bottle?.stable?.files ?? {};
    // An `all` bottle (language data, certificates) holds nothing that depends on the macOS it runs on.
    const used = files[tag] ? tag : files.all ? "all" : null;
    if (!used) throw new Error(`bottle-missing: Homebrew offers no ${tag} bottle of ${name}`);
    const m = RE_BOTTLE_URL.exec(files[used].url ?? "");
    if (!m || m[2] !== files[used].sha256) throw new Error(`bottle-missing: Homebrew's address for the ${name} bottle is not a registry digest`);
    const version = f.revision ? `${f.versions.stable}_${f.revision}` : f.versions.stable;
    bottles[name] = { image: m[1], sha256: sri(m[2]), tag: used, version };
    queue.push(...(f.variations?.[tag]?.dependencies ?? f.dependencies ?? []));
  }
  return bottles;
}

/** Fetches one bottle into `dest`, checking it against `bottle.sha256` as it arrives. */
async function fetchBottle(name, bottle, dest) {
  const url = `${registry()}/${bottle.image}/blobs/sha256:${hexOf(bottle.sha256)}`;
  let last = "";
  let attempts = 0;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await delay(PAUSE_MS);
    attempts = attempt;
    let res;
    // The registry serves Homebrew's public bottles to an anonymous token, the one Homebrew itself sends.
    try { res = await fetch(url, { headers: { Authorization: "Bearer QQ==" }, signal: AbortSignal.timeout(DOWNLOAD_MS) }); } catch (e) { last = e.cause?.code ?? e.name; continue; }
    if (!res.ok) {
      await res.body?.cancel();
      last = `HTTP ${res.status}`;
      // The registry addresses a blob by its digest: not found means Homebrew no longer serves this bottle at all.
      if (res.status === 404 || res.status === 410) {
        throw new Error(`bottle-gone: ${name} ${bottle.version} (${last}); a pin pull request names a bottle Homebrew still serves`);
      }
      if (res.status < 500 && res.status !== 429) break;
      continue;
    }
    const hash = createHash("sha256");
    try {
      await pipeline(Readable.fromWeb(res.body), async function* (chunks) {
        for await (const chunk of chunks) { hash.update(chunk); yield chunk; }
      }, createWriteStream(dest, { mode: 0o600 }));
    } catch (e) { last = e.cause?.code ?? e.code ?? e.name; continue; }
    const got = `sha256-${hash.digest("base64")}`;
    if (got !== bottle.sha256) {
      rmSync(dest, { force: true });
      throw new Error(`bottle-differs: ${name} ${bottle.version}: ${got.slice(0, 19)}… where the pin holds ${bottle.sha256.slice(0, 19)}…`);
    }
    return;
  }
  throw new Error(`bottle-unreachable: ${name} ${bottle.version} (${last}, ${attempts} ${attempts === 1 ? "attempt" : "attempts"}); the registry did not serve it now: repeat the run`);
}

/** Unpacks a bottle into `<prefix>/Cellar/<name>/<version>` and links `<prefix>/opt/<name>` to it. */
function unpack(name, version, file, prefix) {
  const scratch = mkdtempSync(join(prefix, ".unpack-"));
  try {
    execFileSync("tar", ["-xzf", file, "-C", scratch], { stdio: ["ignore", "ignore", "pipe"] });
    const top = readdirSync(scratch);
    const held = top.length === 1 && top[0] === name && statSync(join(scratch, name)).isDirectory()
      ? readdirSync(join(scratch, name)).map((v) => `${name}/${v}`) : top;
    if (held.length !== 1 || held[0] !== `${name}/${version}` || !statSync(join(scratch, name, version)).isDirectory()) {
      throw new Error(`bottle-outside-its-keg: ${name}: the bottle holds ${held.join(", ") || "nothing"}, not ${name}/${version}`);
    }
    mkdirSync(join(prefix, "Cellar", name), { recursive: true });
    renameSync(join(scratch, name, version), join(prefix, "Cellar", name, version));
    mkdirSync(join(prefix, "opt"), { recursive: true });
    symlinkSync(join("..", "Cellar", name, version), join(prefix, "opt", name));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Pours the bottles of `chip` into the empty folder `prefix` and writes `<prefix>/bottles.json` with what it poured.
 * @returns {Promise<{from: "pin"|"homebrew", bottles: {[formula: string]: {image: string, sha256: string, tag: string, version: string}}}>}
 */
export async function pour({ pin, chip, prefix, current = false }) {
  const entry = pin[chip];
  const pinned = !current && entry && Object.keys(entry.bottles).length > 0;
  const bottles = pinned
    ? Object.fromEntries(Object.entries(entry.bottles).map(([name, b]) => [name, { ...b, version: entry.formulas[name] }]))
    : await currentBottles(chip);
  mkdirSync(prefix, { recursive: true });
  const downloads = mkdtempSync(join(prefix, ".bottles-"));
  try {
    for (const [name, bottle] of Object.entries(bottles)) {
      const file = join(downloads, `${name}.tar.gz`);
      await fetchBottle(name, bottle, file);
      unpack(name, bottle.version, file, prefix);
      rmSync(file);
    }
  } finally {
    rmSync(downloads, { recursive: true, force: true });
  }
  writeFileSync(join(prefix, "bottles.json"), `${JSON.stringify(bottles, null, 2)}\n`);
  return { from: pinned ? "pin" : "homebrew", bottles };
}
