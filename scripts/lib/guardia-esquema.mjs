// Readers may inspect a newer ledger; writers must recognize every full migration name,
// since an unknown migration can have a lower number. Never include a ledger name in the error.
import { DatabaseSync } from "node:sqlite";
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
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

const SQLITE_READONLY_ROLLBACK = 776;

function checkAndClose(db) {
  try { exigirEsquemaCompatible(db); } finally { db.close(); }
}

/** A writer needs the committed schema, not partially flushed pages from a crashed transaction. */
export function exigirEsquemaDeRuta(ruta) {
  if (!ruta || ruta === ":memory:") return;
  exigirLibroDelArbol(ruta, "guardia-esquema");
  if (!existsSync(ruta)) return;
  try {
    checkAndClose(new DatabaseSync(ruta, { readOnly: true }));
  } catch (error) {
    if (error.errcode !== SQLITE_READONLY_ROLLBACK) throw error;
    // SQLite rolls back on the first read. mode=rw must not create a replacement if the volume disappeared.
    const existing = pathToFileURL(exigirLibroDelArbol(ruta, "guardia-esquema").resuelta);
    existing.searchParams.set("mode", "rw");
    checkAndClose(new DatabaseSync(existing.href));
  }
}
