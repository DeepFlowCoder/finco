// Libro compartido: the impure half. It reads the book out of a household's ledger, saves an act the judge
// (libro-juez.mjs) approved in ONE transaction with its history row, and keeps a receipt file in the volume.
// `aplicar` decides nothing: it judges again under the household's write lock and saves only when the token equals
// the one `simular` showed, so a repeated or stale save changes nothing.
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, linkSync, openSync, readSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";
import { exigirRutaReal } from "./datos-hogar.mjs";
import { retainedPath } from "./volumen-estado.mjs";
import { exigirLibroDelArbol, realpathDelAncestro } from "./confinamiento.mjs";
import { conEscritura } from "./escritura-real.mjs";
import { claveDeRecurso, inventarioDeCandados, raizDeInstalacion, recursoDelHogar, retirarCandadoHuerfano } from "./candado-escritura.mjs";
import { esIdPersona } from "./personas-hogar.mjs";
import { abrirLedgerLectura, openLedger, migrate, exigirEscrituraSegura } from "./ledger.mjs";
import { esPdf } from "./recepcion-pdf.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { dirRetenida } from "./hogar-unidad.mjs";
import { juzgar, TIPO_LIBRO } from "./libro-juez.mjs";

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
const ARCHIVO_TIPO = "tipo-hogar.json";
const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const MAX_TIPO_BYTES = 4096;
const MOTIVO_TIPO = "tipo-de-hogar-ilegible";
const error = (motivo) => Object.assign(new Error(motivo), { motivo });

/**
 * `config/tipo-hogar.json` says «libro-compartido» or «finanzas». Only a missing file means finances: a file that
 * cannot be read, is not a plain file or says anything else stops the caller, because a damaged shared household must not
 * open as another kind.
 */
function tipoDeclarado(dirConfig) {
  let tipo;
  try { tipo = JSON.parse(leerAcotado(join(dirConfig, ARCHIVO_TIPO), MAX_TIPO_BYTES).toString("utf8"))?.tipo; } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw error(MOTIVO_TIPO);
  }
  if (tipo !== TIPO_LIBRO && tipo !== "finanzas") throw error(MOTIVO_TIPO);
  return tipo;
}
const tipoDeHogar = (dirConfig) => tipoDeclarado(dirConfig) ?? "finanzas";
/**
 * Writes a new file beside its destination and hands it to `publicar`; the temporary file never outlives the call.
 * Its name starts with `.parcial-`, which the household export already leaves out, so an abrupt end cannot send it along.
 */
function conTemporal(destino, bytes, publicar) {
  const tmp = join(dirname(destino), `.parcial-${randomUUID()}`);
  try {
    writeFileSync(tmp, bytes, { flag: "wx", mode: 0o600 });
    publicar(tmp);
  } finally { rmSync(tmp, { force: true }); }
}
/** One rename replaces the file whole, so neither a reader nor a generation change sees half of it. The caller holds the write lock. */
function escribirTipo(dirConfig, tipo) {
  if (![TIPO_LIBRO, "finanzas"].includes(tipo)) throw error("tipo-invalido");
  const archivo = join(dirConfig, ARCHIVO_TIPO);
  conTemporal(archivo, Buffer.from(JSON.stringify({ tipo }) + "\n"), (tmp) => renameSync(tmp, archivo));
}
/**
 * Builds the book beside its final place and moves it in whole: the ledger file appears only complete, so a start cut short
 * leaves nothing the next try could mistake for a finance ledger. The write lock is held.
 */
function prepararSinCandado(ctx) {
  const armado = join(dirname(ctx.rutaLibro), ".parcial-iniciando.sqlite");
  for (const lado of ["", "-wal", "-shm", "-journal"]) rmSync(armado + lado, { force: true });
  const db = openLedger(armado);
  try {
    exigirEscrituraSegura(db, "libro", { rechazar: true });
    migrate(db, MIGRACIONES);
    db.exec("INSERT INTO lc_libro (unica, id) VALUES (1, lower(hex(randomblob(16))))");
  } finally { db.close(); }
  renameSync(armado, ctx.rutaLibro);
}
const archivoDeTipo = (ctx) => join(ctx.dirConfig, ARCHIVO_TIPO);
/**
 * Locks whose owner died inside one of this book's own acts. A start or a save cut off by a kill leaves its lock behind and
 * the retry must not be refused for it; a live holder or any other act's lock is never touched.
 */
function retirarHuerfanosDelLibro(rutas) {
  // A write also holds the household's own resource, which is where an act killed halfway may be found.
  const raices = new Set(rutas.map(raizDeInstalacion).filter(Boolean));
  const claves = new Set([...rutas, ...[...raices].map(recursoDelHogar)].map(claveDeRecurso));
  return inventarioDeCandados()
    .filter((c) => claves.has(c.clave) && c.estado === "huerfano" && /^libro-compartido/.test(c.dueno?.autor?.acto ?? ""))
    .filter((c) => retirarCandadoHuerfano(c.clave, c.dueno.token).retirado).length;
}

/**
 * The household's own writer, recorded in the write log of the household chosen (`data/invocaciones-escritura.log`): who (the
 * person of the household list), from which device (`mac` or `app`, the channel the transport verified) and by which path.
 * A failure of the log after the work was done is reported as that, never as a refusal: the change stands.
 */
function escribirComo(actor, rutas, acto, ctx, escribir) {
  const dispositivo = actor?.via === "app" ? "app" : "mac";
  const quien = esIdPersona(actor?.persona) ? actor.persona : "desconocido";
  const datos = { db: ctx.rutaLibro, quien: `${quien}:${dispositivo}`, via: dispositivo === "app" ? "app-local" : "terminal", acto, registro: join(dirRetenida(ctx.dirDatos, "invocaciones-escritura.log"), "invocaciones-escritura.log") };
  let hecho = false;
  const trabajo = () => { const r = escribir(); hecho = !(r?.ok === false); return r; };
  try {
    try { return conEscritura(rutas, datos, trabajo); } catch (e) {
      if (e?.codigo !== "escritura-en-curso" || !e.huerfano || !retirarHuerfanosDelLibro(rutas)) throw e;
      return conEscritura(rutas, datos, trabajo);
    }
  } catch (e) {
    if (hecho) throw Object.assign(new Error("cambio-hecho-sin-registro"), { motivo: "cambio-hecho-sin-registro" });
    throw e;
  }
}

/** The ledger already holds a started book: what an interrupted start leaves behind, and nothing a finance household has. */
function libroYaIniciado(rutaLibro) {
  const db = abrirLedgerLectura(rutaLibro);
  try { return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lc_libro'").get() && db.prepare("SELECT 1 FROM lc_libro").get()); } finally { db.close(); }
}

/**
 * Starts the shared book of a new household: its folders, its tables and its kind, in one write under the locks of both files.
 * The kind is written last, so a start that stopped halfway is finished by running it again; a household that already
 * holds finances (a ledger with no started book) or already is a shared book is refused with nothing created.
 */
export function iniciarLibro(ctx, actor) {
  // Every destination is judged before the first folder or file exists.
  exigirLibroDelArbol(ctx.rutaLibro, "el libro");
  exigirLibroDelArbol(archivoDeTipo(ctx), "el tipo del hogar");
  if (ctx.raiz) for (const d of [dirname(ctx.rutaLibro), ctx.dirConfig]) exigirDentroDe(d, ctx.raiz);
  escribirComo(actor, [ctx.rutaLibro, archivoDeTipo(ctx)], "libro-compartido-iniciar", ctx, () => {
    const declarado = tipoDeclarado(ctx.dirConfig);
    if (declarado === TIPO_LIBRO) throw error("hogar-ya-existe");
    const existe = existsSync(ctx.rutaLibro);
    // A kind file that says «finanzas» is a declaration, not a missing file: a started book under it is a contradiction left as it is.
    if (declarado === "finanzas" && existe && libroYaIniciado(ctx.rutaLibro)) throw error("hogar-ya-existe");
    // A book that is already started keeps its identity and rows: a retry only finishes what is missing, the kind.
    if (existe && !libroYaIniciado(ctx.rutaLibro)) throw error("hogar-ya-existe");
    crearCarpetaPrivada(ctx.dirConfig); crearCarpetaPrivada(dirname(ctx.rutaLibro));
    if (!existe) prepararSinCandado(ctx);
    escribirTipo(ctx.dirConfig, TIPO_LIBRO);
  });
}

/** The folder, with every link resolved, lies inside the household root the person chose. */
function exigirDentroDe(carpeta, raiz) {
  const real = realpathSync(raiz), dest = realpathDelAncestro(carpeta);
  if (!dest || !(dest === real || dest.startsWith(real + sep))) throw error("hogar-fuera-de-raiz");
}

/** Reads at most `max` bytes of a regular file the open itself did not follow a link to; the cap holds while it reads, not only at the size check. */
export function leerAcotado(ruta, max = MAX_RECIBO_BYTES) {
  let fd;
  try { fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (e) {
    if (e?.code === "ELOOP") throw error("recibo-invalido");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) throw error("recibo-invalido");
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
/**
 * A JPEG is SOI, then marker segments that each state their length, up to a frame header (SOF) and the start of scan (SOS),
 * and ends with EOI. The segment chain must land exactly on SOS; the entropy-coded data after it is not decoded.
 */
function esJpegCompleto(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return false;
  let o = 2, marco = false;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return false;
    const m = b[o + 1], largo = b.readUInt16BE(o + 2);
    if (m === 0xd8 || m === 0xd9 || m === 0x00 || m === 0xff || largo < 2 || o + 2 + largo > b.length) return false;
    if ((m >= 0xc0 && m <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(m)) marco = true;
    if (m === 0xda) return marco;
    o += 2 + largo;
  }
  return false;
}

/**
 * What a receipt is, from its bytes and never from a name: a PDF with its header and end marker (`esPdf` says no more than
 * that), or a PNG or JPEG whose structure is whole by the checks above. These recognize a kind of file and catch one that
 * was cut; they do not show that it can be read or looks right. Null when it is none.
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
  const motivo = ["tipo-de-hogar-ilegible", "libro-sin-iniciar", "ledger-ausente", "lista-personas-invalida", "recibo-invalido", "sin-acceso", "hogar-sin-libro", "hogar-ya-existe", "escritura-en-curso", "hogar-migrado", "volumen-no-apto", "hogar-fuera-de-raiz", "cambio-hecho-sin-registro"].find((m) => e?.motivo === m || e?.codigo === m || e?.message === m);
  if (motivo) return { ok: false, motivo };
  throw e;
};

/** The book as it stands now, for someone the household's list holds; refuses (throws a named reason) any other. */
export function leerLibro(ctx, actor) {
  const db = abrirLedgerLectura(ctx.rutaLibro);
  try {
    const c = leerContexto(ctx);
    if (c.tipo !== TIPO_LIBRO) throw error("hogar-sin-libro");
    if (!c.listaHogar.some((m) => m.persona === actor?.persona)) throw error("sin-acceso");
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
  const hashDe = (b) => createHash("sha256").update(b).digest("hex");
  if (bytes && hashDe(bytes) !== recibo.sha256) throw error("recibo-invalido");
  const libroDir = join(dirDatos, "libro"), carpeta = join(libroDir, "recibos"), destino = join(carpeta, `${recibo.sha256}.${recibo.ext}`), base = realpathSync(dirDatos);
  // Every folder on the way must be a real one inside the data folder: a link there would put the receipt elsewhere.
  let existente = null;
  if (existsSync(carpeta)) {
    exigirRutaReal(destino, base);
    try { existente = leerAcotado(destino); } catch (e) { if (e?.code !== "ENOENT") throw e; }
  }
  if (existente) { if (hashDe(existente) !== recibo.sha256) throw error("recibo-invalido"); return null; }
  if (!bytes) throw error("recibo-invalido");
  // Each folder is judged before it is created, so a link never makes a folder outside the data folder.
  exigirRutaReal(libroDir, base); crearCarpetaPrivada(libroDir);
  exigirRutaReal(carpeta, base); crearCarpetaPrivada(carpeta);
  exigirRutaReal(destino, base);
  conTemporal(destino, bytes, (tmp) => linkSync(tmp, destino));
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
  // The list of people is locked too, as the code that changes it does, so an access revoked meanwhile cannot be used to save.
  const lista = retainedPath(join(ctx.dirHogar, "personas.json"));
  return escribirComo(actor, [ctx.rutaLibro, lista], "libro-compartido", ctx, () => {
    let db;
    let creado = null;
    try {
      // Before any handle that can write exists: the kind, the list and a started book decide first.
      const c = leerContexto(ctx);
      if (c.tipo !== TIPO_LIBRO) return { ok: false, motivo: "hogar-sin-libro" };
      if (!libroYaIniciado(ctx.rutaLibro)) throw error("libro-sin-iniciar");
      db = openLedger(ctx.rutaLibro);
      exigirEscrituraSegura(db, "libro", { rechazar: true });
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
