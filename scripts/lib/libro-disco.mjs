// Libro compartido: the impure half. It reads the book out of a household's ledger, saves an act the judge
// (libro-juez.mjs) approved in ONE transaction with its history row, and keeps a receipt file in the volume.
// `aplicar` decides nothing: it judges again under the household's write lock and saves only when the token equals
// the one `simular` showed, so a repeated or stale save changes nothing.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";
import { exigirRutaReal } from "./datos-hogar.mjs";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { autorDeEscritura, conEscritura } from "./escritura-real.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { esIdPersona } from "./personas-hogar.mjs";
import { abrirLedgerLectura, openLedger, migrate, exigirEscrituraSegura } from "./ledger.mjs";
import { esPdf } from "./recepcion-pdf.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { juzgar, TIPO_LIBRO } from "./libro-juez.mjs";
import { MAX_RECIBO_BYTES, cerrarRecibosPendientes, contextoDeHogar, exigirDestinosDelHogar, hashDe, leerAcotado, listaDelHogar, recibosPendientes, registroDelHogar, retirarHuerfanosDelLibro, tipoDeclarado } from "./recibos-hogar.mjs";

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
const ARCHIVO_TIPO = "tipo-hogar.json";
const error = (motivo) => Object.assign(new Error(motivo), { motivo });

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
const registroDe = (ctx) => registroDelHogar(ctx.dirDatos);
const listaDe = listaDelHogar;

/** The context of the household at `raiz`: see `contextoDeHogar`. */
export const contextoDelHogar = contextoDeHogar;

/**
 * Every operation checks, before it reads or writes anything, that the context is the household's own and that each file the
 * operation opens is where it should be (`exigirDestinosDelHogar`), and that the ledger and the kind lie inside the tree.
 */
function verificarHogar(ctx) {
  if (!ctx?.raiz) throw error("hogar-fuera-de-raiz");
  exigirLibroDelArbol(ctx.rutaLibro, "el libro");
  exigirLibroDelArbol(archivoDeTipo(ctx), "el tipo del hogar");
  exigirDestinosDelHogar(ctx);
}
/**
 * The household's own writer, recorded in the write log of the household chosen (`data/invocaciones-escritura.log`): who (the
 * person of the household list), from which device (`mac` or `app`, the channel the transport verified) and by which path.
 * A failure of the log after the work was done is reported as that, never as a refusal: the change stands.
 */
function escribirComo(actor, rutas, acto, ctx, escribir) {
  const dispositivo = actor?.via === "app" ? "app" : "mac";
  const quien = esIdPersona(actor?.persona) ? actor.persona : "desconocido";
  const datos = { db: ctx.rutaLibro, quien: `${quien}:${dispositivo}`, via: dispositivo === "app" ? "app-local" : "terminal", acto, registro: registroDe(ctx) };
  let hecho = false, pendiente = false, sinRegistro = false;
  const trabajo = () => { const r = escribir(); hecho = !(r?.ok === false); pendiente = Boolean(r?.pendiente); sinRegistro = r?.motivo === "recuperacion-sin-registro"; return r; };
  try {
    try { return conEscritura(rutas, datos, trabajo); } catch (e) {
      if (e?.codigo !== "escritura-en-curso" || !e.huerfano || !retirarHuerfanosDelLibro(rutas)) throw e;
      return conEscritura(rutas, datos, trabajo);
    }
  } catch (e) {
    if (hecho) throw Object.assign(new Error("cambio-hecho-sin-registro"), { motivo: "cambio-hecho-sin-registro", pendiente });
    // The recovery already changed files without leaving its note; failing to note the refusal on top must not hide that.
    if (sinRegistro) return { ok: false, motivo: "recuperacion-sin-registro" };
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
  verificarHogar(ctx);
  escribirComo(actor, [ctx.rutaLibro, archivoDeTipo(ctx)], "libro-compartido-iniciar", ctx, () => {
    // Only a missing kind file may be completed: any declaration, of finances too, is left as it is.
    if (tipoDeclarado(ctx.dirConfig) !== null) throw error("hogar-ya-existe");
    const existe = existsSync(ctx.rutaLibro);
    // A book that is already started keeps its identity and rows: a retry only finishes what is missing, the kind.
    if (existe && !libroYaIniciado(ctx.rutaLibro)) throw error("hogar-ya-existe");
    crearCarpetaPrivada(ctx.dirConfig); crearCarpetaPrivada(dirname(ctx.rutaLibro));
    if (!existe) prepararSinCandado(ctx);
    escribirTipo(ctx.dirConfig, TIPO_LIBRO);
  });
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
      // A book the code has not migrated yet holds no fund: its people read es_fondo 0 in the same key order as after the
      // migration, so a simulation shown before the save that migrates it (aplicar) keeps its token.
      personas: todas("SELECT * FROM lc_persona ORDER BY id").map((p) => ({ es_fondo: 0, ...p })),
      gastos: todas("SELECT * FROM lc_gasto ORDER BY id").map((g) => ({ ...g, partes: deGasto.get(g.id) ?? [] })),
      pagos: todas("SELECT * FROM lc_pago ORDER BY id"),
      plantillas: todas("SELECT * FROM lc_plantilla ORDER BY id").map((p) => ({ ...p, partes: dePlantilla.get(p.id) ?? [] })),
      envios: todas("SELECT json_extract(detalle, '$.envio') AS envio, acto, objeto_id FROM lc_historial WHERE acto IN ('puente-gasto', 'puente-pago') ORDER BY id"),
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
  const motivo = ["tipo-de-hogar-ilegible", "libro-sin-iniciar", "ledger-ausente", "lista-personas-invalida", "recibo-invalido", "sin-acceso", "hogar-sin-libro", "hogar-ya-existe", "escritura-en-curso", "hogar-migrado", "volumen-no-apto", "hogar-fuera-de-raiz", "cambio-hecho-sin-registro", "recibos-por-verificar", "recuperacion-sin-registro"].find((m) => e?.motivo === m || e?.codigo === m || e?.message === m);
  if (motivo) return { ok: false, motivo };
  throw e;
};

/**
 * The household's own recovery of a publication a save left cut off: it is neither part of the person's act nor written down
 * as theirs. The caller holds the household's write lock; the ledger is judged read-only and the effect is recorded once.
 */
function cerrarPendientes(ctx) {
  return cerrarRecibosPendientes({ base: resolve(ctx.raiz), dirDatos: ctx.dirDatos, dirConfig: ctx.dirConfig, abrir: () => abrirLedgerLectura(ctx.rutaLibro) });
}
/** The same recovery as a write of its own, before a read or a simulation, when a staged receipt is there. */
function recuperarPendientes(ctx) {
  if (!recibosPendientes(ctx.dirDatos).length) return;
  const rutas = [ctx.rutaLibro, listaDe(ctx)], autor = autorDeEscritura({ quien: "hogar:hogar", via: "hogar", acto: "libro-compartido-recuperar" });
  let candado;
  try { candado = tomarCandados(rutas, autor); } catch (e) {
    if (e?.codigo !== "escritura-en-curso" || !e.huerfano || !retirarHuerfanosDelLibro(rutas)) throw e;
    candado = tomarCandados(rutas, autor);
  }
  try { cerrarPendientes(ctx); } finally { candado.liberar(); }
}
/**
 * What was read must not hold an expense whose receipt is still only staged: a save that committed between the recovery and
 * the snapshot has not given its file its name yet, and a reader must not see one without the other.
 */
function exigirPublicacionCompleta(ctx, estado) {
  for (const nombre of recibosPendientes(ctx.dirDatos)) {
    const sha = nombre.slice(".parcial-".length, ".parcial-".length + 64);
    if (estado.gastos.some((g) => g.recibo_sha256 === sha)) throw error("escritura-en-curso");
  }
}

/**
 * Opens the book for someone the household's list holds and returns what `leer(db, contexto)` read, `{estado, …}`; refuses
 * (throws a named reason) any other reader.
 */
function leerComo(ctx, actor, ganchos, leer) {
  verificarHogar(ctx);
  // A household of the other kind may hold no ledger at all (one made with no movements yet): its kind answers before SQLite
  // opens, so it is never reported as a book that could not be read.
  if (tipoDeHogar(ctx.dirConfig) !== TIPO_LIBRO) throw error("hogar-sin-libro");
  recuperarPendientes(ctx);
  ganchos.antesDeLeer?.();
  const db = abrirLedgerLectura(ctx.rutaLibro);
  try {
    const c = leerContexto(ctx);
    if (c.tipo !== TIPO_LIBRO) throw error("hogar-sin-libro");
    if (!c.listaHogar.some((m) => m.persona === actor?.persona)) throw error("sin-acceso");
    const leido = leer(db, c);
    exigirPublicacionCompleta(ctx, leido.estado);
    return leido;
  } finally { db.close(); }
}

/** The book as it stands now, for someone the household's list holds; refuses (throws a named reason) any other. */
export function leerLibro(ctx, actor, ganchos = {}) {
  return leerComo(ctx, actor, ganchos, (db, c) => ({ estado: leerEstado(db, c) })).estado;
}

/**
 * The book and its latest `limite` history rows, newest first, from ONE read transaction, so a screen that names who did
 * what never pairs a history row with a book that does not hold it yet. The same people may read it as `leerLibro`.
 */
export function leerLibroConHistorial(ctx, actor, limite = 50) {
  return leerComo(ctx, actor, {}, (db, c) => {
    db.exec("BEGIN");
    try {
      const estado = leerEstado(db, c);
      const historial = db.prepare("SELECT id, en, autor, acto, objeto, objeto_id, detalle FROM lc_historial ORDER BY id DESC LIMIT ?").all(limite).map((r) => ({ ...r }));
      return { estado, historial };
    } finally { db.exec("COMMIT"); }
  });
}

/** Simulates: nothing is written. */
export function simular(ctx, actor, acto) {
  const p = preparar(acto);
  if (!p.ok) return p;
  let db;
  try {
    verificarHogar(ctx);
    recuperarPendientes(ctx);
    db = abrirLedgerLectura(ctx.rutaLibro);
    const estado = leerEstado(db, leerContexto(ctx));
    exigirPublicacionCompleta(ctx, estado);
    return juzgar(estado, actor, p.acto);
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
 * Stages the receipt of the approved write beside its final name without overwriting anything: the bytes go to
 * `.parcial-<sha256>.<ext>` (a name the household export leaves out), so the receipt does not exist under its own name
 * until the expense that names it is committed. A receipt already in place must hash the same; a write that keeps a
 * receipt (a correction) carries no bytes and only checks that the file is there. Returns what to publish, or null.
 */
function prepararRecibo(dirDatos, recibo, bytes) {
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
  exigirRutaReal(libroDir, base); crearCarpetaPrivada(libroDir);
  exigirRutaReal(carpeta, base); crearCarpetaPrivada(carpeta);
  exigirRutaReal(destino, base);
  const parcial = join(carpeta, `.parcial-${recibo.sha256}.${recibo.ext}`);
  rmSync(parcial, { force: true });
  writeFileSync(parcial, bytes, { flag: "wx", mode: 0o600 });
  return { parcial, destino };
}

/**
 * Saves what `simular` showed. `token` is the one the person saw; any other means the book or the person changed since.
 * Nothing is created here: a household that is not a started shared book, or an actor the list no longer holds, is
 * refused with the ledger untouched. A started book takes the code's pending migrations only when the act is approved
 * with this token, just before it is saved. `ctx` comes from `contextoDelHogar` and carries the household root.
 * A receipt left over from a cut-off save is closed first under the same lock, as the household's own effect and not the person's. `pendiente: true` means the save is
 * done and only the receipt's file name is missing (the next open or export gives it); it is never a refusal.
 * `ganchos.nombrar` replaces the rename that gives the receipt its name, only so a test can make that step fail.
 * @returns {{ok:true, token:string, pendiente?:true} | {ok:false, motivo:string}}
 */
export function aplicar(ctx, actor, acto, token, ahora = new Date().toISOString(), ganchos = {}) {
  verificarHogar(ctx);
  const p = preparar(acto);
  if (!p.ok) return p;
  // The list of people is locked too, as the code that changes it does, so an access revoked meanwhile cannot be used to save.
  return escribirComo(actor, [ctx.rutaLibro, listaDe(ctx)], "libro-compartido", ctx, () => {
    let db;
    let parcial = null, comprometido = false, confirmado = null;
    try {
      // Under this save's own lock, so nothing can be committed between closing a cut-off publication and judging the act.
      cerrarPendientes(ctx);
      // Before any handle that can write exists: the kind, the list and a started book decide first.
      const c = leerContexto(ctx);
      if (c.tipo !== TIPO_LIBRO) return { ok: false, motivo: "hogar-sin-libro" };
      if (!libroYaIniciado(ctx.rutaLibro)) throw error("libro-sin-iniciar");
      db = openLedger(ctx.rutaLibro);
      exigirEscrituraSegura(db, "libro", { rechazar: true });
      // A started book takes the code's pending migrations at its first approved save after an update, as every writer of a
      // household does. Each migration is its own transaction, so the act is judged first and a refused or stale one leaves
      // the ledger as it was, its shape included; the household's write lock keeps anyone else out until the save below.
      const antes = juzgar(leerEstado(db, c), actor, p.acto);
      if (!antes.ok) return antes;
      if (antes.token !== token) return { ok: false, motivo: "simulacion-caducada" };
      migrate(db, MIGRACIONES);
      db.exec("BEGIN IMMEDIATE");
      try {
        const j = juzgar(leerEstado(db, c), actor, p.acto);
        if (!j.ok) { db.exec("ROLLBACK"); return j; }
        if (j.token !== token) { db.exec("ROLLBACK"); return { ok: false, motivo: "simulacion-caducada" }; }
        const recibo = reciboDeLaEscritura(j);
        if (recibo) parcial = prepararRecibo(ctx.dirDatos, recibo, p.bytes);
        escribir(db, j, ahora);
        db.exec("COMMIT");
        comprometido = true;
        confirmado = j.token;
      } catch (e) {
        if (db.isTransaction) db.exec("ROLLBACK");
        // Only the file this save staged goes; a receipt another expense already uses was never touched.
        if (parcial && !comprometido) rmSync(parcial.parcial, { force: true });
        throw e;
      }
      // The expense stands: a failure to name the receipt is an outcome of a finished save, never a refusal.
      if (parcial) { try { (ganchos.nombrar ?? renameSync)(parcial.parcial, parcial.destino); } catch { return { ok: true, token: confirmado, pendiente: true }; } }
      return { ok: true, token: confirmado };
    } catch (e) {
      return rechazoDe(e);
    } finally { db?.close(); }
  });
}
