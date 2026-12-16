#!/usr/bin/env node
// recuperar-ingreso — el ingreso del HOGAR que el capitán declaró en la entrevista v1 vuelve al
// modelo como `ingreso` POR PERSONA, sólo con su confirmación (recibo 0260, SPEC-PL§E1).
//
// Lo corre EL CAPITÁN en SU terminal (`sh ops/perfil.sh recuperar`). El valor de agosto sale en su
// PANTALLA (`/dev/tty`, `lib/pantalla.mjs`) y jamás por stdout; sin terminal se NIEGA (exit 3).
// Pregunta si sigue vigente, de quién es, si es bruto o neto y el calendario de pago, y sólo con
// su «sí» escribe por `onboarding-mantenimiento set-ingreso` —el carril de siempre, con sus
// guards—. Toda la decisión es `lib/ingreso-legado.mjs`; acá sólo se cablea la E/S.
//
// Uso: node scripts/recuperar-ingreso.mjs [--db <ledger.sqlite>] [--store <sesiones.jsonl>]

import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerLectura, leerIngresos, tablaExiste } from "./lib/ledger.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { recuperarIngreso, GLOSA_DE_RECUPERACION } from "./lib/ingreso-legado.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { exigirDbStoreParejos } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "onboarding-mantenimiento.mjs");
const BANDERAS = new Set(["db", "store"]);

const a = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const x = argv[i];
  if (!x.startsWith("--") || !BANDERAS.has(x.slice(2))) {
    console.error(`recuperar-ingreso: ${x.startsWith("--") ? mensajeBanderaDesconocida(x, BANDERAS) : `argumento no reconocido: ${x}`}`);
    process.exit(2);
  }
  a[x.slice(2)] = argv[++i];
}
const dbPath = a.db || rutaHogar("data/base_datos/ledger.sqlite");
const store = a.store || rutaHogar("data/onboarding/sesiones.jsonl");
// D3 (a) — recuperar ESCRIBE por `set-ingreso` con `--db`/`--store`: el par viaja junto o el
// `set-*` deja el que falta en el archivo REAL (recibo 0277).
exigirDbStoreParejos(a, { quien: "recuperar-ingreso" });
if (!existsSync(store)) { console.error(`recuperar-ingreso: RECHAZADO — [store-ausente] no existe ${store} (nada se escribió)`); process.exit(1); }

const sesiones = readFileSync(store, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
const db = abrirLedgerLectura(dbPath);
const participantes = tablaExiste(db, "participante")
  ? db.prepare("SELECT nombre FROM participante ORDER BY id").all().map((r) => r.nombre) : [];
const ingresos = leerIngresos(db).map((r) => r.etiqueta);
db.close();

// Las respuestas por el ITERADOR de líneas, no con `rl.question` (con entrada por tubería
// `question` pierde líneas: AGENTS.md, `reclasificar`). El fin de la entrada es `null`, nunca «sí».
const rl = createInterface({ input: stdin, terminal: false });
const lineas = rl[Symbol.asyncIterator]();
const preguntar = async (texto) => {
  stdout.write(`${texto}: `);
  const sig = await lineas.next();
  if (sig.done) { stdout.write("\n"); return null; }
  return String(sig.value);
};

const r = await recuperarIngreso({
  sesiones, participantes, ingresos,
  mostrar: (texto) => escribirEnPantalla(texto),
  preguntar,
  decir: (texto) => console.log(texto),
  escribir: (args) => spawnSync(process.execPath, [CLI, ...args, "--db", dbPath, "--store", store], { stdio: "inherit" }).status ?? 1,
});
rl.close();

if (r.ok) {
  console.log(`recuperar-ingreso: GUARDADO — ingreso «${r.etiqueta}» (fuente=declarado: registra, no verifica).`);
  process.exit(0);
}
console.error(`recuperar-ingreso: ${r.motivo === "set-ingreso-fallo" ? "ERROR" : "NADA ESCRITO"} — [${r.motivo}]${r.errores ? ` [${r.errores.join(",")}]` : ""}`);
if (GLOSA_DE_RECUPERACION[r.motivo]) console.error(`  ${GLOSA_DE_RECUPERACION[r.motivo]}`);
process.exit(r.motivo === "sin-terminal" ? 3 : r.motivo === "sin-ingreso-legado" ? 0 : 1);
