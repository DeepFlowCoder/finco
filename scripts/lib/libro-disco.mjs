// Libro compartido: the impure half. It reads the book out of a household's ledger, saves an act the judge
// (libro-juez.mjs) approved in ONE transaction with its history row, and keeps a receipt file in the volume.
// `aplicar` decides nothing: it simulates again under the write lock and saves only when its token equals the one the person saw.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { juzgar, TIPO_LIBRO } from "./libro-juez.mjs";

const ARCHIVO_TIPO = "tipo-hogar.json";
const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const EXTENSIONES = Object.freeze({ pdf: [0x25, 0x50, 0x44, 0x46], jpg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47] });

/** `config/tipo-hogar.json` says «libro-compartido»; no file or any other value is the household of finances. */
export function tipoDeHogar(dirConfig) {
  const archivo = join(dirConfig, ARCHIVO_TIPO);
  if (!existsSync(archivo)) return "finanzas";
  try { return JSON.parse(readFileSync(archivo, "utf8"))?.tipo === TIPO_LIBRO ? TIPO_LIBRO : "finanzas"; } catch { return "finanzas"; }
}
export function fijarTipoDeHogar(dirConfig, tipo) {
  if (![TIPO_LIBRO, "finanzas"].includes(tipo)) throw new Error("tipo-invalido");
  escribirArchivoPrivado(join(dirConfig, ARCHIVO_TIPO), JSON.stringify({ tipo }) + "\n");
}

/** Keeps a receipt under `data/libro/recibos/<sha256>.<ext>`; the kind is read from the bytes, never from the name. */
export function guardarRecibo(dirDatos, bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_RECIBO_BYTES) throw new Error("recibo-invalido");
  const ext = Object.keys(EXTENSIONES).find((x) => EXTENSIONES[x].every((b, i) => bytes[i] === b));
  if (!ext) throw new Error("recibo-invalido");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const ruta = `libro/recibos/${sha256}.${ext}`;
  escribirArchivoPrivado(join(dirDatos, ruta), bytes);
  return { ruta, sha256 };
}

/** @returns {import("./libro-juez.mjs").Estado} */
export function leerEstado(db, { tipo, listaHogar }) {
  const todas = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  const partes = (tabla, col) => {
    const por = new Map();
    for (const p of todas(`SELECT * FROM ${tabla} ORDER BY persona_id`)) por.set(p[col], [...(por.get(p[col]) ?? []), { persona_id: p.persona_id, peso: p.peso }]);
    return por;
  };
  const deGasto = partes("lc_gasto_parte", "gasto_id"), dePlantilla = partes("lc_plantilla_parte", "plantilla_id");
  return {
    tipo, listaHogar,
    personas: todas("SELECT * FROM lc_persona ORDER BY id"),
    gastos: todas("SELECT * FROM lc_gasto ORDER BY id").map((g) => ({ ...g, partes: deGasto.get(g.id) ?? [] })),
    pagos: todas("SELECT * FROM lc_pago ORDER BY id"),
    plantillas: todas("SELECT * FROM lc_plantilla ORDER BY id").map((p) => ({ ...p, partes: dePlantilla.get(p.id) ?? [] })),
  };
}

/** Simulates: nothing is written. */
export const simular = (db, ctx, actor, acto) => juzgar(leerEstado(db, ctx), actor, acto);

function escribir(db, e, ahora, actor) {
  let ultimo = null;
  const cambiar = (sql, ...a) => db.prepare(sql).run(...a);
  const guardarPartes = (tabla, col, id, partes) => {
    cambiar(`DELETE FROM ${tabla} WHERE ${col} = ?`, id);
    for (const p of partes) cambiar(`INSERT INTO ${tabla} (${col}, persona_id, peso) VALUES (?, ?, ?)`, id, p.persona_id, p.peso);
  };
  const CON_PARTES = { lc_gasto: ["lc_gasto_parte", "gasto_id"], lc_plantilla: ["lc_plantilla_parte", "plantilla_id"] };
  for (const w of e.escrituras) {
    if (w.insertar) {
      const { partes, ...fila } = w.insertar;
      const filaCompleta = w.tabla === "lc_persona" ? fila : { ...fila, creado_en: ahora };
      const cols = Object.keys(filaCompleta);
      const r = cambiar(`INSERT INTO ${w.tabla} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => filaCompleta[c]));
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
      cambiar(`UPDATE ${w.tabla} SET retirada_en = ? WHERE id = ?`, ahora, w.id);
    } else {
      // The state moves only from the one the judge saw: another writer in between makes the change count zero.
      if (cambiar(`UPDATE ${w.tabla} SET estado = ? WHERE id = ? AND estado = ?`, w.a, w.id, w.de).changes !== 1) throw new Error("simulacion-caducada");
    }
  }
  const h = e.historial;
  cambiar("INSERT INTO lc_historial (en, autor, acto, objeto, objeto_id, detalle) VALUES (?, ?, ?, ?, ?, ?)",
    ahora, actor.persona, h.acto, h.objeto, h.objeto_id ?? ultimo, JSON.stringify(h.detalle));
}

/**
 * Saves what `simular` showed. `token` is the one the person saw; a different one means the book changed since.
 * @returns {{ok:true, token:string} | {ok:false, motivo:string}}
 */
export function aplicar(db, ctx, actor, acto, token, ahora = new Date().toISOString()) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const j = juzgar(leerEstado(db, ctx), actor, acto);
    if (!j.ok) { db.exec("ROLLBACK"); return j; }
    if (j.token !== token) { db.exec("ROLLBACK"); return { ok: false, motivo: "simulacion-caducada" }; }
    escribir(db, j, ahora, actor);
    db.exec("COMMIT");
    return { ok: true, token: j.token };
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof Error && e.message === "simulacion-caducada") return { ok: false, motivo: "simulacion-caducada" };
    throw e;
  }
}
