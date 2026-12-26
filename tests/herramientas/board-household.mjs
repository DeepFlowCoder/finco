// board-household — the invented household of tests/fixtures/tablero-hogar behind the local app's dispatcher, and the
// «Por decidir» cards its board draws. Shared by scripts/lib/por-decidir.test.mjs, which stays in the fast batch, and
// scripts/lib/por-decidir-chrome.test.mjs, whose Chrome tests are kept in the slow one (scripts/lib/tandas.mjs).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../../scripts/lib/app-local/app.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
export const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
export const tarjetas = (html) => [...html.matchAll(/<article class="pd-tarjeta(?: pd-hecha)?" data-por-decidir-tarjeta[\s\S]*?<\/article>/g)].map((m) => m[0]);

/**
 * Seeds the household `variante` in a temporary folder and calls `fn({ dir, rutas, app })`, where `app(extra)` returns
 * `(metodo, ruta, cuerpo, consulta)` answered by the app's dispatcher with `extra` added to its context. The folder is
 * removed afterwards.
 */
export async function conHogar(fn, { variante = "completo" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fc-decidir-"));
  const rutas = { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), raiz: dir };
  try {
    await sembrarHogar(rutas.db, { raiz: RAIZ, variante });
    const app = (extra = {}) => {
      const ctx = { rutas, raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {}, ...extra };
      return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
    };
    await fn({ dir, rutas, app });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
