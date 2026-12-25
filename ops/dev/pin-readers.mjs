#!/usr/bin/env node
// pin-readers — compares the PDF readers a build copied from Homebrew with ops/dev/lectores-fijados.json, rewrites
// that file from them, or prints the release notes' section that names them (see lectores-fijados.mjs).
//
// Usage: node ops/dev/pin-readers.mjs check   --copies <copies.txt> --prefix <Homebrew prefix> --chip arm64|x86_64 [--proposal <file>]
//        node ops/dev/pin-readers.mjs propose --copies <copies.txt> --prefix <Homebrew prefix> --chip arm64|x86_64
//        node ops/dev/pin-readers.mjs notes   [--chip arm64|x86_64]
// `--pin <file>` reads (and for propose writes) another file than the tracked pin.
// check exits 1 naming each difference and, with --proposal, writes there the pin that would match.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";
import { CHIPS, compare, observe, parseCopies, propose, readerNotes, readPin } from "./lectores-fijados.mjs";

const TRACKED = fileURLToPath(new URL("./lectores-fijados.json", import.meta.url));
const FLAGS = new Set(["copies", "prefix", "chip", "proposal", "pin"]);
const USAGE = "usage: node ops/dev/pin-readers.mjs check|propose --copies <copies.txt> --prefix <prefix> --chip arm64|x86_64 [--proposal <file>] | notes [--chip arm64|x86_64]";

const o = parseArgsCLI("pin-readers", process.argv.slice(2), new Set(), FLAGS);
const [command, ...extra] = o._;
const chip = o.chip ?? "arm64";
const fail = (message, code = 2) => { console.error(`pin-readers: ${message}`); process.exit(code); };
if (extra.length || !["check", "propose", "notes"].includes(command)) fail(USAGE);
if (!CHIPS.includes(chip)) fail(`unknown chip ${chip} (${CHIPS.join(" | ")})`);
const pinPath = o.pin ?? TRACKED;
let pin;
try { pin = readPin(readFileSync(pinPath, "utf8")); } catch (e) { fail(`${pinPath}: ${e.message}`, 1); }

if (command === "notes") {
  try { process.stdout.write(readerNotes(pin, chip)); } catch (e) { fail(e.message, 1); }
  process.exit(0);
}
if (!o.copies || !o.prefix) fail(USAGE);
let observed;
try { observed = observe(parseCopies(readFileSync(o.copies, "utf8")), o.prefix); } catch (e) { fail(e.message, 1); }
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
  "On a Mac with these readers, `bash ops/dev/empaquetar.sh --proponer-lectores` rewrites it in place.",
].join("\n"));
process.exit(1);
