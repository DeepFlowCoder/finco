// Fixtures of the shared-book export and import tests: invented households in temp folders, never real data.
import { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger, migrate, abrirLedgerLectura } from "../../scripts/lib/ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "../../scripts/lib/guardia-esquema.mjs";
import { abrirZip, escribirZip } from "../../scripts/lib/datos-zip.mjs";
import { exportarDatos } from "../../scripts/lib/datos-exportar.mjs";
import { migrarHogar } from "../../scripts/lib/hogar-unidad.mjs";
import { aplicar, simular, iniciarLibro, contextoDelHogar } from "../../scripts/lib/libro-disco.mjs";
import { guardarYMorir } from "./guardado-matado.mjs";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "libro-ei-candados-"));
export const base = mkdtempSync(join(tmpdir(), "libro-ei-"));
after(() => { rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }); rmSync(base, { recursive: true, force: true }); });
export const AHORA = new Date("2026-12-15T18:00:00Z");
export const ADMIN = { persona: "titular", via: "mac" };
export const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }, { persona: "hermana", login: "beto@ejemplo.test", nombre: "Beto", rol: "escritura" },
  { persona: "hermano", login: "carla@ejemplo.test", nombre: "Carla", rol: "escritura" }];
/** A one-page PDF with true offsets, so the receipt is a whole file. */
export const PDF = (() => {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>"];
  let s = "%PDF-1.4\n";
  const pos = objetos.map((o, i) => { const en = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return en; });
  const xref = s.length;
  s += `xref\n0 4\n0000000000 65535 f \n${pos.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
})();

export const TABLAS = ["lc_libro", "lc_persona", "lc_gasto", "lc_gasto_parte", "lc_historial"];
export const filas = (ruta) => { const d = abrirLedgerLectura(ruta); try { return TABLAS.map((t) => d.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all().map((f) => ({ ...f }))); } finally { d.close(); } };
let n = 0;
export const casa = () => { const d = join(base, `casa-${n++}`); mkdirSync(d, { recursive: true }); return d; };

/** A household with a shared book, three people and one expense with its receipt; the receipt's file name and bytes are returned. */
export function casaConGasto({ matar = false, unidad = false, concepto = "Predial inventado", recibo = PDF } = {}) {
  const dir = casa();
  iniciarLibro(contextoDelHogar(dir), ADMIN);
  // A household that is a unit keeps its files in a generation; the context is read again once it is one.
  if (unidad) migrarHogar(dir);
  const ctx = contextoDelHogar(dir);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  for (const p of LISTA) { const a = { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` }; assert.ok(aplicar(ctx, ADMIN, a, simular(ctx, ADMIN, a).token).ok); }
  const g = { acto: "gasto-anotar", fecha: "2026-12-01", concepto, categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: recibo };
  if (matar) assert.equal(guardarYMorir(dir, ADMIN, g, simular(ctx, ADMIN, g).token).signal, "SIGKILL");
  else assert.ok(aplicar(ctx, ADMIN, g, simular(ctx, ADMIN, g).token).ok);
  const sha = createHash("sha256").update(recibo).digest("hex");
  return { dir, ctx, sha, final: join(ctx.dirDatos, "libro/recibos", `${sha}.pdf`), parcial: join(ctx.dirDatos, "libro/recibos", `.parcial-${sha}.pdf`) };
}

/** A destination that is already a unit household with an empty migrated ledger. */
export function destinoVacio() {
  const d = casa();
  const db = openLedger(join(d, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  migrarHogar(d);
  return d;
}

/**
 * What `f` read of each path: the most bytes one open of it delivered, by readSync or by readFileSync. A descriptor number is reused
 * after a close, so each open starts its own count; a path that was opened and not read shows 0.
 */
export async function lecturasPorRuta(f) {
  const { openSync, readSync, readFileSync: leerTodo } = fs;
  const rutaDeFd = new Map(), leidos = new Map(), porRuta = new Map();
  fs.openSync = (ruta, ...resto) => { const fd = openSync(ruta, ...resto); rutaDeFd.set(fd, String(ruta)); leidos.set(fd, 0); if (!porRuta.has(String(ruta))) porRuta.set(String(ruta), 0); return fd; };
  fs.readSync = (fd, ...resto) => { const n = readSync(fd, ...resto); leidos.set(fd, (leidos.get(fd) ?? 0) + n); const r = rutaDeFd.get(fd); if (r) porRuta.set(r, Math.max(porRuta.get(r) ?? 0, leidos.get(fd))); return n; };
  fs.readFileSync = (ref, ...resto) => { const b = leerTodo(ref, ...resto); const r = typeof ref === "number" ? rutaDeFd.get(ref) : String(ref); if (r) porRuta.set(r, Math.max(porRuta.get(r) ?? 0, b.length)); return b; };
  syncBuiltinESMExports();
  try { await f(); } finally { Object.assign(fs, { openSync, readSync, readFileSync: leerTodo }); syncBuiltinESMExports(); }
  return porRuta;
}

/** A zip made by the export, repacked with `cambiar(entradas)` (each `{nombre, bytes, modo}`) to forge what the export would never write. */
export async function zipForjado(cambiar) {
  const a = casaConGasto();
  const original = join(casa(), "o.zip");
  await exportarDatos({ raiz: a.dir, destino: original, ahora: AHORA });
  const z = abrirZip(original);
  let entradas;
  try { entradas = z.entradas.map((e) => ({ nombre: e.nombre, bytes: z.leer(e), modo: e.modo })); } finally { z.cerrar(); }
  const zip = join(casa(), "f.zip");
  escribirZip(zip, cambiar(entradas));
  return zip;
}
