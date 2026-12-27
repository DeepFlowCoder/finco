// The helpers the tests of the household dashboard share: a seeded synthetic household and the readers of
// one section or block of its page.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, guardarDeclaracion } from "../../scripts/lib/ledger.mjs";
import { manejar } from "../../scripts/lib/app-local/app.mjs";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";
import { leerTableroHogar } from "../../scripts/lib/tablero-hogar-disco.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export const RAIZ = join(HERE, "..", "..");

/** Un hogar sembrado en un temporal, con todo lo que la app necesita. Se borra con `fin()`. */
export async function hogar(variante = "completo", { declaraciones = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tablero-hogar-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  if (declaraciones.length) {
    const l = openLedger(db);
    for (const d of declaraciones) guardarDeclaracion(l, d);
    l.close();
  }
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
  };
  const pedir = (consulta = {}) => manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta, ctx });
  const leer = (o = {}) => leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: ctx.bitacora, ...o });
  return { dir, db, ctx, pedir, leer, fin: () => rmSync(dir, { recursive: true, force: true }) };
}

/** El HTML de UNA sección (hasta la siguiente): las aserciones no pueden medir la página entera. */
export function seccion(html, id) {
  const i = html.indexOf(`data-seccion="${id}"`);
  assert.ok(i >= 0, `la sección ${id} no está`);
  const j = html.indexOf("data-seccion=", i + 10);
  return html.slice(i, j < 0 ? undefined : j);
}

/** Los `data-seccion` en el orden del documento. */
export const ordenDeSecciones = (html) => [...html.matchAll(/data-seccion="([^"]+)"/g)].map((m) => m[1]);

/** El texto visible (sin `<style>`, sin etiquetas; las etiquetas se BORRAN, no se cambian por espacios). */
export const texto = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ");

export const RE_MONTO = /\$\d/;

export const judgementChips = html => [...html.matchAll(/<span class="(?:pill |k-chip is-)([\w-]+)"/g)].map(m => m[1]);
