#!/usr/bin/env node
// migracion — acuñar y auditar el número de migración (`db/migrations/NNNN_<slug>.sql`).
//
// El número NO se teclea: sale de `siguienteNumero` sobre los archivos que ya existen. A
// diferencia de los recibos acá NO hay marcador de git: el guard contra el duplicado es el
// test `scripts/lib/migraciones.test.mjs` (capa 2, corre en la suite y en el CI), y `siguiente`
// es la mitad de PREVENCIÓN — dos ramas que derivan mirando `main` ya no chocan por mirar mal,
// y cuando de todos modos chocan (dos ramas abiertas del mismo `main`), el test lo pone rojo.
//
// Uso:
//   node scripts/migracion.mjs siguiente        # el próximo número libre, derivado
//   node scripts/migracion.mjs auditar          # exit 0 verde / 1 incoherente
//
// Exit: 0 = ok · 1 = numeración incoherente · 2 = uso.

import { readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { auditarMigraciones, motivosDeAlarma, siguienteNumero } from "./lib/migraciones.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

// Lista blanca obligatoria (AGENTS.md): este CLI no acepta ninguna bandera.
const BANDERAS = new Set([]);
const BOOLEANAS = new Set();

const args = parseArgsCLI("migracion", process.argv.slice(2), BOOLEANAS, BANDERAS);
const [sub] = args._;
const dir = join(ROOT, "db", "migrations");

function leer() {
  if (!existsSync(dir)) {
    console.error(`migracion: no existe ${dir}`);
    process.exit(1);
  }
  return { archivos: readdirSync(dir), aud: auditarMigraciones({ archivos: readdirSync(dir) }) };
}

function reportar(aud) {
  console.log(`migracion: ${aud.total} migraciones — ${aud.ok ? "OK" : "ALARMA"}`);
  for (const m of motivosDeAlarma(aud)) console.log(`  ${m}`);
  return aud.ok;
}

if (sub === "auditar") {
  const { aud } = leer();
  process.exit(reportar(aud) ? 0 : 1);
}

if (sub === "siguiente") {
  const { archivos } = leer();
  console.log(siguienteNumero(archivos));
  process.exit(0);
}

console.error(
  `migracion: subcomando no reconocido: ${sub ?? "(falta)"}\n` +
    "  subcomandos: siguiente | auditar",
);
process.exit(2);
