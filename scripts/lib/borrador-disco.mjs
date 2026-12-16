// Writes the form's draft under the household write lock: a form left open across a migration resolves its draft
// folder again on each save, and a path that went stale is refused (`hogar-migrado`) instead of recreating the old folder.
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { escribirEnHogar } from "./hogar-unidad.mjs";

export function escribirBorrador(ruta, texto, { modoDir, modoArchivo }) {
  const dir = dirname(ruta);
  escribirEnHogar([ruta], "onboarding.borrador", () => {
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true, mode: modoDir });
    try { chmodSync(dir, modoDir); } catch { /* the folder may not be ours: the file still gets its mode */ }
    writeFileSync(ruta, texto, { mode: modoArchivo });
    chmodSync(ruta, modoArchivo);
  });
}
