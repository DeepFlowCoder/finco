#!/usr/bin/env node
// ensayo-hogar — llena el libro de un hogar INVENTADO para el ensayo de la publicación. Lo corre el Node del
// finco.app de la versión ANTERIOR, desde la carpeta de uso que ese finco.app preparó, para que el libro tenga
// el esquema de esa versión. Todo es inventado: las etiquetas dicen «ensayo».
// Con `--migrar` hace lo que hace la versión NUEVA en su primera escritura (`migrate` sobre el libro): abrir el hogar
// sólo lee, así que sin este paso una migración rota no se vería en el ensayo.
//
// Uso (cwd = carpeta de uso): node ensayo-hogar.mjs [--migrar]
// Escribe sólo filas en tablas que la versión anterior tenga, con las columnas que tenga: el ensayo no se rompe
// porque una versión agregue o quite una columna que éste no necesita. Sale 1 sin dar valores si algo falla.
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

/** Inserta cada fila en su tabla con las columnas que existan; devuelve cuántas entraron. */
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
