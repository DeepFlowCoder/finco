// Libro compartido: the impure half. It reads the book out of a household's ledger, saves an act the judge
// (libro-juez.mjs) approved in ONE transaction with its history row, and keeps a receipt file in the volume.
// `aplicar` decides nothing: it judges again under the household's write lock and saves only when the token equals
// the one `simular` showed, so a repeated or stale save changes nothing.
import { createHash } from "node:crypto";
import { existsSync, linkSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { escribirEnHogar } from "./hogar-unidad.mjs";
import { abrirLedgerLectura, openLedger, migrate, exigirEscrituraSegura } from "./ledger.mjs";
import { esPdf } from "./recepcion-pdf.mjs";
import { juzgar, TIPO_LIBRO } from "./libro-juez.mjs";

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
const ARCHIVO_TIPO = "tipo-hogar.json";
const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const MOTIVO_TIPO = "tipo-de-hogar-ilegible";
const error = (motivo) => Object.assign(new Error(motivo), { motivo });

/**
 * `config/tipo-hogar.json` says «libro-compartido» or «finanzas». Only a missing file means finances: a file that
 * cannot be read or says anything else stops the caller, because a damaged shared household must not open as another kind.
 */
export function tipoDeHogar(dirConfig) {
  const archivo = join(dirConfig, ARCHIVO_TIPO);
  if (!existsSync(archivo)) return "finanzas";
  let tipo;
  try { tipo = JSON.parse(readFileSync(archivo, "utf8"))?.tipo; } catch { throw error(MOTIVO_TIPO); }
  if (tipo !== TIPO_LIBRO && tipo !== "finanzas") throw error(MOTIVO_TIPO);
  return tipo;
}
/** Replaces the file whole with one rename, so a reader never sees half of it. */
export function fijarTipoDeHogar(dirConfig, tipo) {
  if (![TIPO_LIBRO, "finanzas"].includes(tipo)) throw error("tipo-invalido");
  const archivo = join(dirConfig, ARCHIVO_TIPO), tmp = `${archivo}.tmp-${process.pid}`;
  escribirArchivoPrivado(tmp, JSON.stringify({ tipo }) + "\n");
  renameSync(tmp, archivo);
}

/** What a receipt is, read from its bytes and never from a name: a whole PDF, PNG or JPEG. Null when it is none. */
function reciboDeBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.length > MAX_RECIBO_BYTES) return null;
  const hex = (de, a) => bytes.subarray(de, a).toString("hex");
  const ext = esPdf(bytes) ? "pdf"
    : hex(0, 8) === "89504e470d0a1a0a" && bytes.subarray(12, 16).toString("latin1") === "IHDR" && hex(bytes.length - 12) === "0000000049454e44ae426082" ? "png"
    : hex(0, 3) === "ffd8ff" && hex(bytes.length - 2) === "ffd9" ? "jpg" : null;
  return ext && { ext, sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** Turns the bytes an act carries into the receipt it names, without writing anything. */
function preparar(acto) {
  if (acto?.recibo_bytes === undefined) return { ok: true, acto, bytes: null };
  const { recibo_bytes: bytes, ...resto } = acto;
  const r = reciboDeBytes(bytes);
  return r ? { ok: true, acto: { ...resto, prueba: "con-recibo", recibo: { sha256: r.sha256, ext: r.ext } }, bytes } : { ok: false, motivo: "recibo-invalido" };
}

/** Everything is read inside one read transaction, or inside the one the caller already holds. */
function leerEstado(db, { tipo, listaHogar }) {
  const propia = !db.isTransaction;
  if (propia) db.exec("BEGIN");
  try {
    const todas = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
    const partes = (tabla, col) => {
      const por = new Map();
      for (const p of todas(`SELECT * FROM ${tabla} ORDER BY persona_id`)) por.set(p[col], [...(por.get(p[col]) ?? []), { persona_id: p.persona_id, peso: p.peso }]);
      return por;
    };
    const deGasto = partes("lc_gasto_parte", "gasto_id"), dePlantilla = partes("lc_plantilla_parte", "plantilla_id");
    return {
      tipo, listaHogar,
      revision: db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM lc_historial").get().n,
      personas: todas("SELECT * FROM lc_persona ORDER BY id"),
      gastos: todas("SELECT * FROM lc_gasto ORDER BY id").map((g) => ({ ...g, partes: deGasto.get(g.id) ?? [] })),
      pagos: todas("SELECT * FROM lc_pago ORDER BY id"),
      plantillas: todas("SELECT * FROM lc_plantilla ORDER BY id").map((p) => ({ ...p, partes: dePlantilla.get(p.id) ?? [] })),
    };
  } finally { if (propia) db.exec("COMMIT"); }
}

/** The book as it stands now. `ctx` is `{ rutaLibro, dirConfig, listaHogar }`; the kind is read from `dirConfig`. */
export function leerLibro(ctx) {
  const db = abrirLedgerLectura(ctx.rutaLibro);
  try { return leerEstado(db, { tipo: tipoDeHogar(ctx.dirConfig), listaHogar: ctx.listaHogar }); } finally { db.close(); }
}

/** Simulates: nothing is written. */
export function simular(ctx, actor, acto) {
  const p = preparar(acto);
  if (!p.ok) return p;
  const db = abrirLedgerLectura(ctx.rutaLibro);
  try { return juzgar(leerEstado(db, { tipo: tipoDeHogar(ctx.dirConfig), listaHogar: ctx.listaHogar }), actor, p.acto); } finally { db.close(); }
}

function escribir(db, j, ahora) {
  let ultimo = null;
  const cambiar = (sql, ...a) => db.prepare(sql).run(...a);
  const guardarPartes = (tabla, col, id, partes) => {
    cambiar(`DELETE FROM ${tabla} WHERE ${col} = ?`, id);
    for (const p of partes) cambiar(`INSERT INTO ${tabla} (${col}, persona_id, peso) VALUES (?, ?, ?)`, id, p.persona_id, p.peso);
  };
  const CON_PARTES = { lc_gasto: ["lc_gasto_parte", "gasto_id"], lc_plantilla: ["lc_plantilla_parte", "plantilla_id"] };
  for (const w of j.escrituras) {
    if (w.insertar) {
      const { partes, ...fila } = w.insertar;
      const completa = w.tabla === "lc_persona" ? fila : { ...fila, creado_en: ahora };
      const cols = Object.keys(completa);
      const r = cambiar(`INSERT INTO ${w.tabla} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => completa[c]));
      ultimo = Number(r.lastInsertRowid);
      if (partes) guardarPartes(...CON_PARTES[w.tabla], ultimo, partes);
    } else if (w.reemplazar) {
      const { partes, ...fila } = w.reemplazar;
      const cols = Object.keys(fila);
      cambiar(`UPDATE lc_gasto SET ${cols.map((c) => `${c} = ?`).join(", ")}, estado = ? WHERE id = ?`, ...cols.map((c) => fila[c]), w.estado, w.id);
      guardarPartes(...CON_PARTES.lc_gasto, w.id, partes);
    } else if (w.cambios) {
      const cols = Object.keys(w.cambios);
      cambiar(`UPDATE ${w.tabla} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...cols.map((c) => w.cambios[c]), w.id);
    } else if (w.retirar) {
      cambiar(`UPDATE ${w.tabla} SET retirada_en = ?, persona_hogar = NULL WHERE id = ?`, ahora, w.id);
    } else {
      cambiar(`UPDATE ${w.tabla} SET estado = ? WHERE id = ?`, w.a, w.id);
    }
  }
  const h = j.historial;
  cambiar("INSERT INTO lc_historial (en, autor, acto, objeto, objeto_id, detalle) VALUES (?, ?, ?, ?, ?, ?)",
    ahora, h.autor, h.acto, h.objeto, h.objeto_id ?? ultimo, JSON.stringify(h.detalle));
}

/**
 * Puts the receipt in the volume without overwriting: the bytes are written beside it and linked into place, which
 * fails when a file of that hash is already there (then its bytes must hash the same). Returns the path it created, or null.
 */
function publicarRecibo(dirDatos, recibo, bytes) {
  const destino = join(dirDatos, `libro/recibos/${recibo.sha256}.${recibo.ext}`);
  const hashDe = (b) => createHash("sha256").update(b).digest("hex");
  if (existsSync(destino)) { if (hashDe(readFileSync(destino)) !== recibo.sha256) throw error("recibo-invalido"); return null; }
  if (!bytes) throw error("recibo-invalido");
  const tmp = `${destino}.tmp-${process.pid}`;
  escribirArchivoPrivado(tmp, bytes);
  try { linkSync(tmp, destino); } finally { unlinkSync(tmp); }
  return destino;
}

/**
 * Saves what `simular` showed. `token` is the one the person saw; any other means the book or the person changed since.
 * `ctx` also carries `dirDatos`, where receipts are kept.
 * @returns {{ok:true, token:string} | {ok:false, motivo:string}}
 */
export function aplicar(ctx, actor, acto, token, ahora = new Date().toISOString()) {
  const p = preparar(acto);
  if (!p.ok) return p;
  return escribirEnHogar([ctx.rutaLibro], "libro-compartido", () => {
    const db = openLedger(ctx.rutaLibro);
    let creado = null;
    try {
      exigirEscrituraSegura(db, "libro");
      migrate(db, MIGRACIONES);
      db.exec("BEGIN IMMEDIATE");
      try {
        const j = juzgar(leerEstado(db, { tipo: tipoDeHogar(ctx.dirConfig), listaHogar: ctx.listaHogar }), actor, p.acto);
        if (!j.ok) { db.exec("ROLLBACK"); return j; }
        if (j.token !== token) { db.exec("ROLLBACK"); return { ok: false, motivo: "simulacion-caducada" }; }
        const recibo = p.acto.recibo && { sha256: p.acto.recibo.sha256, ext: p.acto.recibo.ext };
        if (recibo) creado = publicarRecibo(ctx.dirDatos, recibo, p.bytes);
        escribir(db, j, ahora);
        db.exec("COMMIT");
        return { ok: true, token: j.token };
      } catch (e) {
        db.exec("ROLLBACK");
        // Only the file this save created goes; a receipt another expense already uses stays.
        if (creado) unlinkSync(creado);
        if (e?.motivo === "recibo-invalido") return { ok: false, motivo: "recibo-invalido" };
        throw e;
      }
    } finally { db.close(); }
  });
}
