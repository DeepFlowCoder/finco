#!/usr/bin/env node
// tandas — reparte la suite en las dos tandas de CI e imprime la lista pedida.
//
// El workflow NO corre `node --test "scripts/**/*.test.mjs"` dos veces con dos globs: corre
// LISTAS EXPLÍCITAS producidas acá, así que la clasificación de `lib/tandas.mjs` es la ÚNICA
// definición de qué prueba va a qué job. Un glob propio en el workflow sería una segunda
// definición del mismo hecho, y la que se quedara atrás perdería una prueba en silencio.
//
// Uso:
//   node scripts/tandas.mjs rapidas        # una ruta por línea (sólo rutas en stdout)
//   node scripts/tandas.mjs lentas
//   node scripts/tandas.mjs auditar        # exit 0 si la unión cubre TODA la suite
//
// Exit: 0 = ok · 1 = la unión de las dos tandas no cubre la suite entera · 2 = uso.

import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { partirTandas, auditarParticion } from "./lib/tandas.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

// El MISMO patrón que corría el workflow antes del split. Si mañana un archivo de prueba vive
// fuera de `scripts/`, se cambia acá y en el workflow juntos; el test de la unión se pone rojo
// si esa segunda mitad no se cambia.
const PATRON = "scripts/**/*.test.mjs";

const BANDERAS = new Set([]);
const BOOLEANAS = new Set();

const args = parseArgsCLI("tandas", process.argv.slice(2), BOOLEANAS, BANDERAS);
const [sub] = args._;

function leer() {
  const todos = globSync(PATRON).map((r) => r.replaceAll("\\", "/")).sort();
  const particion = partirTandas(todos.map((ruta) => ({ ruta, texto: readFileSync(ruta, "utf8") })));
  return { todos, particion };
}

// Ninguna rama llama `process.exit()`: con stdout en un pipe o socket la escritura es asíncrona, y
// salir así descarta lo que el lector todavía no tomó — la lista llega CORTADA con exit 0. Se fija
// `exitCode` y el proceso termina solo cuando su salida se entregó.
if (sub === "rapidas") {
  const { particion } = leer();
  for (const r of particion.rapidas) console.log(r);
} else if (sub === "lentas") {
  const { particion } = leer();
  for (const r of particion.lentas) console.log(r);
} else if (sub === "auditar") {
  const { todos, particion } = leer();
  const aud = auditarParticion(todos, particion);
  console.log(
    `tandas: ${todos.length} pruebas — ${particion.rapidas.length} rápidas · ${particion.lentas.length} lentas — ` +
      (aud.ok ? "unión completa" : "ALARMA"),
  );
  for (const f of aud.deMas) console.log(`  de-más: ${f}`);
  for (const f of aud.enAmbas) console.log(`  en-ambas: ${f}`);
  for (const f of aud.faltan) console.log(`  falta: ${f}`);
  process.exitCode = aud.ok ? 0 : 1;
} else {
  console.error(
    `tandas: subcomando no reconocido: ${sub ?? "(falta)"}\n` +
      "  subcomandos: rapidas | lentas | auditar",
  );
  process.exitCode = 2;
}
