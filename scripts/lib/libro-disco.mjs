// Libro compartido: the impure half. It reads the book out of a household's ledger, saves an act the judge
// (libro-juez.mjs) approved in ONE transaction with its history row, and keeps a receipt file in the volume.
// `aplicar` decides nothing: it judges again under the household's write lock and saves only when the token equals
// the one `simular` showed, so a repeated or stale save changes nothing.
import { createHash } from "node:crypto";
import { closeSync, fstatSync, linkSync, openSync, readFileSync, readSync, renameSync, unlinkSync } from "node:fs";
import { crc32 } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { escribirEnHogar } from "./hogar-unidad.mjs";
import { abrirLedgerLectura, openLedger, migrate, exigirEscrituraSegura } from "./ledger.mjs";
import { esPdf } from "./recepcion-pdf.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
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
  let tipo;
  try { tipo = JSON.parse(readFileSync(join(dirConfig, ARCHIVO_TIPO), "utf8"))?.tipo; } catch (e) {
    if (e?.code === "ENOENT") return "finanzas";
    throw error(MOTIVO_TIPO);
  }
  if (tipo !== TIPO_LIBRO && tipo !== "finanzas") throw error(MOTIVO_TIPO);
  return tipo;
}
/** Replaces the file whole with one rename under the household's write lock, so neither a reader nor a generation change sees half of it. */
export function fijarTipoDeHogar(dirConfig, tipo) {
  if (![TIPO_LIBRO, "finanzas"].includes(tipo)) throw error("tipo-invalido");
  const archivo = join(dirConfig, ARCHIVO_TIPO), tmp = `${archivo}.tmp-${process.pid}`;
  escribirEnHogar([archivo], "tipo-de-hogar", () => {
    escribirArchivoPrivado(tmp, JSON.stringify({ tipo }) + "\n");
    renameSync(tmp, archivo);
  });
}

/** The authorized start of a shared book: its tables exist in the household's ledger. A rejected save never creates them. */
export function prepararLibro(ctx) {
  escribirEnHogar([ctx.rutaLibro], "libro-compartido", () => {
    const db = openLedger(ctx.rutaLibro);
    try {
      exigirEscrituraSegura(db, "libro");
      migrate(db, MIGRACIONES);
      db.exec("INSERT OR IGNORE INTO lc_libro (unica, id) VALUES (1, lower(hex(randomblob(16))))");
    } finally { db.close(); }
  });
}

/** Reads at most `max` bytes of a file, refusing a larger one before it takes the memory. */
export function leerAcotado(ruta, max = MAX_RECIBO_BYTES) {
  const fd = openSync(ruta, "r");
  try {
    if (fstatSync(fd).size > max) throw error("recibo-invalido");
    const b = Buffer.alloc(max + 1);
    let n = 0, r;
    while (n < b.length && (r = readSync(fd, b, n, b.length - n, null)) > 0) n += r;
    if (n > max) throw error("recibo-invalido");
    return b.subarray(0, n);
  } finally { closeSync(fd); }
}

/**
 * A PNG is a signature and a chain of chunks whose checksums hold, from IHDR through at least one IDAT to a final IEND.
 * Nothing here says the picture decodes; it says the file is whole and not cut or patched.
 */
function esPngCompleto(b) {
  if (b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return false;
  let o = 8, vistos = [];
  while (o + 12 <= b.length) {
    const largo = b.readUInt32BE(o), tipo = b.subarray(o + 4, o + 8).toString("latin1"), fin = o + 12 + largo;
    if (fin > b.length || crc32(b.subarray(o + 4, o + 8 + largo)) !== b.readUInt32BE(o + 8 + largo)) return false;
    vistos.push(tipo);
    o = fin;
    if (tipo === "IEND") return o === b.length && vistos[0] === "IHDR" && vistos.includes("IDAT");
  }
  return false;
}
/** A JPEG starts with SOI and its marker segments chain to a scan that ends at EOI; a cut file has no EOI. */
const esJpegCompleto = (b) => b.subarray(0, 3).toString("hex") === "ffd8ff" && b.subarray(-2).toString("hex") === "ffd9" && b.includes(Buffer.from([0xff, 0xda]));

/**
 * What a receipt is, from its bytes and never from a name: a PDF the reader recognizes (`esPdf`), or a PNG or JPEG that is
 * whole by the checks above. These show a file is not cut; they do not show it can be read. Null when it is none.
 */
function reciboDeBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.length > MAX_RECIBO_BYTES) return null;
  const ext = esPdf(bytes) ? "pdf" : esPngCompleto(bytes) ? "png" : esJpegCompleto(bytes) ? "jpg" : null;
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
  const libro = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lc_libro'").get() && db.prepare("SELECT id FROM lc_libro").get();
  if (!libro) throw error("libro-sin-iniciar");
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
      libroId: libro.id,
      revision: db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM lc_historial").get().n,
      personas: todas("SELECT * FROM lc_persona ORDER BY id"),
      gastos: todas("SELECT * FROM lc_gasto ORDER BY id").map((g) => ({ ...g, partes: deGasto.get(g.id) ?? [] })),
      pagos: todas("SELECT * FROM lc_pago ORDER BY id"),
      plantillas: todas("SELECT * FROM lc_plantilla ORDER BY id").map((p) => ({ ...p, partes: dePlantilla.get(p.id) ?? [] })),
    };
  } finally { if (propia) db.exec("COMMIT"); }
}

/**
 * The household's list of people and its kind, read at the moment of use: a revoked person is out at once, whatever the
 * caller held. `ctx` is `{ rutaLibro, dirConfig, dirHogar, dirDatos }`, all of one household.
 */
function leerContexto(ctx) {
  const tipo = tipoDeHogar(ctx.dirConfig);
  if (tipo !== TIPO_LIBRO) return { tipo, listaHogar: [] };
  return { tipo, listaHogar: leerPersonas(ctx.dirHogar).map(({ persona, login, rol }) => ({ persona, login, rol })) };
}
/** A closed refusal for what stops a read before any judging. */
const rechazoDe = (e) => {
  const motivo = ["tipo-de-hogar-ilegible", "libro-sin-iniciar", "ledger-ausente", "lista-personas-invalida", "recibo-invalido"].find((m) => e?.motivo === m || e?.codigo === m || e?.message === m);
  if (motivo) return { ok: false, motivo };
  throw e;
};

/** The book as it stands now; refuses (throws a named reason) a household that is not a shared book. */
export function leerLibro(ctx) {
  const db = abrirLedgerLectura(ctx.rutaLibro);
  try {
    const c = leerContexto(ctx);
    if (c.tipo !== TIPO_LIBRO) throw error("hogar-sin-libro");
    return leerEstado(db, c);
  } finally { db.close(); }
}

/** Simulates: nothing is written. */
export function simular(ctx, actor, acto) {
  const p = preparar(acto);
  if (!p.ok) return p;
  let db;
  try {
    db = abrirLedgerLectura(ctx.rutaLibro);
    return juzgar(leerEstado(db, leerContexto(ctx)), actor, p.acto);
  } catch (e) { return rechazoDe(e); } finally { db?.close(); }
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

/** The receipt the approved write names, taken from the row the judge wrote and not from the request. */
function reciboDeLaEscritura(j) {
  for (const w of j.escrituras) {
    const fila = w.insertar ?? w.reemplazar;
    if (fila?.recibo_sha256) return { sha256: fila.recibo_sha256, ext: /\.(pdf|jpg|png)$/.exec(fila.recibo_ruta)[1] };
  }
  return null;
}

/**
 * Puts the receipt of the approved write in the volume without overwriting: the bytes are written beside it and linked into
 * place, which fails when a file of that hash is already there (then its bytes must hash the same). A write that keeps a
 * receipt (a correction) carries no bytes and only checks that the file is there and is the one named. Returns the path it
 * created, or null.
 */
function publicarRecibo(dirDatos, recibo, bytes) {
  const destino = join(dirDatos, `libro/recibos/${recibo.sha256}.${recibo.ext}`);
  const hashDe = (b) => createHash("sha256").update(b).digest("hex");
  if (bytes && hashDe(bytes) !== recibo.sha256) throw error("recibo-invalido");
  let existente = null;
  try { existente = leerAcotado(destino); } catch (e) { if (e?.code !== "ENOENT") throw e; }
  if (existente) { if (hashDe(existente) !== recibo.sha256) throw error("recibo-invalido"); return null; }
  if (!bytes) throw error("recibo-invalido");
  const tmp = `${destino}.tmp-${process.pid}`;
  escribirArchivoPrivado(tmp, bytes);
  try { linkSync(tmp, destino); } finally { unlinkSync(tmp); }
  return destino;
}

/**
 * Saves what `simular` showed. `token` is the one the person saw; any other means the book or the person changed since.
 * Nothing is created or migrated here: a household that is not a started shared book, or an actor the list no longer
 * holds, is refused with the ledger untouched. `ctx` is `{ rutaLibro, dirConfig, dirHogar, dirDatos }`.
 * @returns {{ok:true, token:string} | {ok:false, motivo:string}}
 */
export function aplicar(ctx, actor, acto, token, ahora = new Date().toISOString()) {
  const p = preparar(acto);
  if (!p.ok) return p;
  return escribirEnHogar([ctx.rutaLibro], "libro-compartido", () => {
    let db;
    let creado = null;
    try {
      // Read before any handle that can write exists: the kind, the list and a started book decide first.
      const c = leerContexto(ctx);
      if (c.tipo !== TIPO_LIBRO) return { ok: false, motivo: "hogar-sin-libro" };
      const lectura = abrirLedgerLectura(ctx.rutaLibro);
      try { leerEstado(lectura, c); } finally { lectura.close(); }
      db = openLedger(ctx.rutaLibro);
      exigirEscrituraSegura(db, "libro");
      db.exec("BEGIN IMMEDIATE");
      try {
        const j = juzgar(leerEstado(db, c), actor, p.acto);
        if (!j.ok) { db.exec("ROLLBACK"); return j; }
        if (j.token !== token) { db.exec("ROLLBACK"); return { ok: false, motivo: "simulacion-caducada" }; }
        const recibo = reciboDeLaEscritura(j);
        if (recibo) creado = publicarRecibo(ctx.dirDatos, recibo, p.bytes);
        escribir(db, j, ahora);
        db.exec("COMMIT");
        return { ok: true, token: j.token };
      } catch (e) {
        if (db.isTransaction) db.exec("ROLLBACK");
        // Only the file this save created goes; a receipt another expense already uses stays.
        if (creado) unlinkSync(creado);
        throw e;
      }
    } catch (e) {
      return rechazoDe(e);
    } finally { db?.close(); }
  });
}
