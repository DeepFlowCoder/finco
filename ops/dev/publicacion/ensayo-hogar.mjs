#!/usr/bin/env node
// ensayo-hogar — fills the ledger of an INVENTED household for the publication rehearsal. The Node of the PREVIOUS
// version's finco.app runs it, from the usage folder that finco.app prepared, so the ledger has that version's
// schema. Everything is invented: the labels say «ensayo».
// With `--migrar` it does what the NEW version does on its first write (`migrate` on the ledger): opening the household
// only reads, so without this step a broken migration would not show in the rehearsal.
//
// Usage (cwd = usage folder): node ensayo-hogar.mjs [--migrar]
// It writes only rows into tables the previous version has, with the columns it has: the rehearsal does not break
// because a version adds or drops a column this does not need. Exits 1 without printing values if anything fails.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const ETIQUETAS = Object.freeze({ cuenta: "Caja de ensayo", tarjeta: "Tarjeta de ensayo", prestamo: "Préstamo de ensayo", participante: "Persona de ensayo" });

const FILAS = [
  ["participante", { nombre: ETIQUETAS.participante, sesion_id: "ensayo" }],
  ["cuenta", { etiqueta: ETIQUETAS.cuenta, institucion: "banco-ensayo", saldo_centavos: 40000, de_gasto: 1, sesion_id: "ensayo" }],
  ["tarjeta", { etiqueta: ETIQUETAS.tarjeta, participante_id: 1, saldo_centavos: 500000, limite_centavos: 2000000, tasa: "36", corte: 5, pago: 9, institucion: "bbva", pago_minimo_centavos: 10000, sesion_id: "ensayo" }],
  ["prestamo", { etiqueta: ETIQUETAS.prestamo, participante_id: 1, monto_centavos: 200000, plazo: "10", tasa: "0", prioritaria: 0, sesion_id: "ensayo" }],
];

/** Inserts each row into its table with the columns that exist; returns how many went in. */
export function sembrar(db) {
  let n = 0;
  for (const [tabla, fila] of FILAS) {
    const columnas = db.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name);
    if (!columnas.length) continue;
    const campos = Object.keys(fila).filter((k) => columnas.includes(k));
    db.prepare(`INSERT INTO ${tabla} (${campos.join(", ")}) VALUES (${campos.map(() => "?").join(", ")})`).run(...campos.map((k) => fila[k]));
    n++;
  }
  return n;
}

if (import.meta.main) {
  try {
    const ruta = execFileSync(process.execPath, ["scripts/hogar-unidad.mjs", "ruta", "data/base_datos/ledger.sqlite"], { encoding: "utf8" }).trim();
    const { openLedger, migrate } = await import(pathToFileURL(join(process.cwd(), "scripts/lib/ledger.mjs")).href);
    const db = openLedger(ruta.startsWith("/") ? ruta : join(process.cwd(), ruta));
    if (process.argv.includes("--migrar")) {
      const n = migrate(db, join(process.cwd(), "db/migrations"));
      db.close();
      console.log(`ensayo-hogar: ${n} migraciones aplicadas`);
      process.exit(0);
    }
    const n = sembrar(db);
    db.close();
    if (n < 2) throw new Error("pocas-filas");
    console.log(`ensayo-hogar: ${n} filas inventadas`);
  } catch (e) { console.error(`ensayo-hogar: no se pudo sembrar o migrar (${e.message?.split("\n")[0].slice(0, 60)})`); process.exit(1); }
}
