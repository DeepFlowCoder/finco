#!/usr/bin/env node
// libro — the shared book of a household of the kind «Libro compartido», from the Mac's terminal.
//   node scripts/libro.mjs iniciar [--raiz <carpeta>]                     a new household's book
//   node scripts/libro.mjs saldos [--raiz <carpeta>]
//   node scripts/libro.mjs simular [--recibo <archivo>] [--raiz <carpeta>] < acto.json
//   node scripts/libro.mjs aplicar --token <token> [--recibo <archivo>] [--raiz <carpeta>] < acto.json
// The act is read from stdin, from a private file by redirection: a command line that spells out concepts and amounts
// stays in the shell's history. What shows names or amounts goes to the screen (/dev/tty), never to stdout; without a
// screen nothing runs (exit 3). Exit 1 = refused (a category is named), 2 = usage, 4 = the change was made but a step after it failed (its note in the write record, or the receipt's file name): do not repeat it. Whoever runs it acts as the household's administrator.
import { readFileSync } from "node:fs";
import { ejecutarLibro } from "./lib/libro-terminal.mjs";

process.exitCode = ejecutarLibro(process.argv.slice(2), { stdin: () => readFileSync(0, "utf8"), err: (t) => console.error(t) });
