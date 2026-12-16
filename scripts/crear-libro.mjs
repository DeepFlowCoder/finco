#!/usr/bin/env node
// crear-libro — crea el libro VACÍO (ledger) de una Mac que arranca finco por primera vez.
//
// EXISTE PORQUE sin `data/base_datos/ledger.sqlite` la app local se niega a abrir con [sin-ledger]
// y un comando de LECTURA jamás crea el libro (`abrirLedgerLectura`). Es la única puerta que lo
// crea sin ingerir nada: `ops/app.sh abrir` la llama sola, y sólo cuando el libro falta.
//
// NUNCA PISA UN LIBRO: si ya hay uno se niega (exit 1) sin abrirlo, así que su huella no cambia.
//
// Uso:
//   node scripts/crear-libro.mjs [--db <ruta>]
//
// Salida sin cifras. Exit 1 = rechazado (ya hay libro); exit 2 = uso.

import { existsSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, exigirEscrituraSegura } from "./lib/ledger.mjs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

const BANDERAS = new Set(["db"]);

const args = parseArgsCLI("crear-libro", process.argv.slice(2), new Set(), BANDERAS);
if (args._.length) {
  console.error(`crear-libro: argumento no reconocido: ${args._[0]}`);
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");

registrarInvocacionEscritura("crear-libro", { entidad: "modelo" });

if (existsSync(dbPath)) {
  console.error("crear-libro: RECHAZADO — [libro-existente] ya hay un libro en esa ruta. Cero cambios.");
  process.exit(1);
}

// Se arma con otro nombre y se renombra al final: un volumen no apto (exit 5), un error de migración o
// un proceso interrumpido no deja en `dbPath` un libro a medias, que luego nadie querría recrear.
const armando = `${dbPath}.creando-${process.pid}`;
let listo = false;
process.on("exit", () => {
  if (listo) return;
  for (const f of [armando, `${armando}-journal`, `${armando}-wal`, `${armando}-shm`]) rmSync(f, { force: true });
});
const db = openLedger(armando);
exigirEscrituraSegura(db, "crear-libro");
migrate(db, MIGRATIONS);
db.close();
renameSync(armando, dbPath);
listo = true;
console.log("crear-libro: libro vacío creado y migrado (sin movimientos).");
