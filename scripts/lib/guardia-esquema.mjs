// V2: leer un libro del futuro está permitido; escribirlo con código viejo, no.
// La comparación es por NOMBRE completo, no por máximo: una migración ajena puede
// tener un número menor. Ningún nombre procedente del libro sale en el error.
import { DatabaseSync } from "node:sqlite";
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exigirLibroDelArbol } from "./confinamiento.mjs";

export const MIGRACIONES_DEL_CODIGO = fileURLToPath(new URL("../../db/migrations/", import.meta.url));
export const MOTIVO_ESQUEMA = "libro-mas-nuevo-que-el-codigo";
export const GLOSA_ESQUEMA = "Este libro fue actualizado por otra versión. Instala la versión nueva o restaura un punto compatible desde la Mac; no se guardó nada.";

export function exigirEsquemaCompatible(db, migrationsDir = MIGRACIONES_DEL_CODIGO) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_migraciones'").get()) return;
  const conocidas = new Set(readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")));
  if (db.prepare("SELECT nombre FROM _migraciones").all().some((r) => !conocidas.has(r.nombre))) {
    const e = new Error(`[${MOTIVO_ESQUEMA}] ${GLOSA_ESQUEMA}`);
    e.codigo = MOTIVO_ESQUEMA;
    throw e;
  }
}

/** Sólo lectura, incluso antes de la sonda de volumen y de escribir un JSON. */
export function exigirEsquemaDeRuta(ruta) {
  if (!ruta || ruta === ":memory:") return;
  exigirLibroDelArbol(ruta, "guardia-esquema");
  if (!existsSync(ruta)) return; // un libro nuevo no tiene migraciones ajenas
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { exigirEsquemaCompatible(db); } finally { db.close(); }
}
