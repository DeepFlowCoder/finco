#!/usr/bin/env node
// pin-readers — pours the PDF readers' pinned Homebrew bottles into a folder, compares the readers a build copied
// with ops/dev/lectores-fijados.json, rewrites that file from them, or prints the release notes' section that names
// them (see lectores-fijados.mjs and botellas.mjs).
//
// Usage: node ops/dev/pin-readers.mjs pour    --into <empty folder> --chip arm64|x86_64 [--current]
//        node ops/dev/pin-readers.mjs check   --copies <copies.txt> --prefix <Homebrew prefix> --chip arm64|x86_64 [--bottles <bottles.json>] [--proposal <file>]
//        node ops/dev/pin-readers.mjs propose --copies <copies.txt> --prefix <Homebrew prefix> --chip arm64|x86_64 [--bottles <bottles.json>]
//        node ops/dev/pin-readers.mjs notes   [--chip arm64|x86_64]
// `--pin <file>` reads (and for propose writes) another file than the tracked pin. pour takes the pinned bottles, or
// with --current (or nothing pinned for the chip) what Homebrew offers today, and writes <folder>/bottles.json, which
// check and propose read with --bottles. check exits 1 naming each difference and, with --proposal, writes there the
// pin that would match.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";
import { pour } from "./botellas.mjs";
import { CHIPS, compare, observe, parseCopies, propose, readerNotes, readPin } from "./lectores-fijados.mjs";

const TRACKED = fileURLToPath(new URL("./lectores-fijados.json", import.meta.url));
const FLAGS = new Set(["copies", "prefix", "chip", "proposal", "pin", "bottles", "into", "current"]);
const USAGE = "usage: node ops/dev/pin-readers.mjs pour --into <folder> --chip arm64|x86_64 [--current] | check|propose --copies <copies.txt> --prefix <prefix> --chip arm64|x86_64 [--bottles <bottles.json>] [--proposal <file>] | notes [--chip arm64|x86_64]";

const o = parseArgsCLI("pin-readers", process.argv.slice(2), new Set(["current"]), FLAGS);
const [command, ...extra] = o._;
const chip = o.chip ?? "arm64";
const fail = (message, code = 2) => { console.error(`pin-readers: ${message}`); process.exit(code); };
if (extra.length || !["pour", "check", "propose", "notes"].includes(command)) fail(USAGE);
if (!CHIPS.includes(chip)) fail(`unknown chip ${chip} (${CHIPS.join(" | ")})`);
const pinPath = o.pin ?? TRACKED;
let pin;
try { pin = readPin(readFileSync(pinPath, "utf8")); } catch (e) { fail(`${pinPath}: ${e.message}`, 1); }

if (command === "notes") {
  try { process.stdout.write(readerNotes(pin, chip)); } catch (e) { fail(e.message, 1); }
  process.exit(0);
}
if (command === "pour") {
  if (!o.into) fail(USAGE);
  let poured;
  try { poured = await pour({ pin, chip, prefix: o.into, current: o.current === true }); } catch (e) { fail(e.message, 1); }
  const n = Object.keys(poured.bottles).length;
  console.log(poured.from === "pin"
    ? `pin-readers: poured the ${n} bottles the pin holds for ${chip} into ${o.into}.`
    : `pin-readers: poured the ${n} bottles Homebrew offers today for ${chip} into ${o.into}, not pinned ones: packaging will stop and propose the pin.`);
  process.exit(0);
}
if (!o.copies || !o.prefix) fail(USAGE);
let observed;
try {
  const poured = o.bottles ? JSON.parse(readFileSync(o.bottles, "utf8")) : {};
  observed = observe(parseCopies(readFileSync(o.copies, "utf8")), o.prefix, poured);
} catch (e) { fail(e.message, 1); }
const differences = compare(pin, chip, observed);
const files = Object.keys(observed.entry.files).length;
const formulas = Object.keys(observed.entry.formulas).length;

if (command === "propose") {
  try { writeFileSync(pinPath, propose(pin, chip, observed)); } catch (e) { fail(e.message, 1); }
  console.log(differences.length
    ? `pin-readers: rewrote ${pinPath} for ${chip} (${files} files from ${formulas} formulas); it changed:\n${differences.map((d) => `  - ${d}`).join("\n")}\nReview the difference and commit it.`
    : `pin-readers: ${pinPath} already holds these readers for ${chip}; nothing changed.`);
  process.exit(0);
}

if (!differences.length) {
  console.log(`pin-readers: the ${files} reader files copied from ${formulas} formulas match the pin for ${chip}.`);
  process.exit(0);
}
let where = "";
if (o.proposal && !observed.differences.length) {
  mkdirSync(dirname(o.proposal), { recursive: true });
  writeFileSync(o.proposal, propose(pin, chip, observed));
  where = ` The pin that matches them is in ${o.proposal}.`;
}
console.error([
  `pin-readers: the readers copied differ from the pin for ${chip}, so the package is not built:`,
  ...differences.map((d) => `  - ${d}`),
  `A new reader enters only through a reviewed commit of ops/dev/lectores-fijados.json.${where}`,
  "On a Mac, `bash ops/dev/empaquetar.sh --proponer-lectores` pours what Homebrew offers today and rewrites it in place.",
].join("\n"));
process.exit(1);
