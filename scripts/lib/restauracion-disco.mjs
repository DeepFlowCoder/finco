// Puntos locales del estado restaurable, sin llavero. No reinstala código ni
// reemplaza datos vivos: instalar/volver y su segundo «sí» pertenecen a V3.
import { backup, DatabaseSync } from "node:sqlite";
import { mkdirSync, lstatSync, readFileSync, writeFileSync, readdirSync, renameSync, rmSync, chmodSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { abrirLedgerLectura } from "./ledger.mjs";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { shaDeTexto } from "./acciones/json-privado.mjs";
import { hoyLocal } from "./fecha-local.mjs";

export const RETENCION_RESTAURACION = 30;
export const MOTIVOS_RESTAURACION = Object.freeze(["manual", "instalar", "diario"]);
// Catálogo cerrado de los datos mutables del hogar. Sesiones del MODELO ≠ sesiones
// de acceso. Comentarios, historial, credenciales y sesiones de acceso quedan fuera.
export const ARCHIVOS_RESTAURABLES = Object.freeze([
  "base_datos/ledger.sqlite", "onboarding/sesiones.jsonl", "presupuesto.json",
  "categorizacion-local.json", "categorizacion-grupos.json", "categorizacion-aplicado.json",
  "reclasificaciones.json", "etiquetas.json", "pendientes.json", "caja-chica.json",
  "estados_cuenta/emisores.json",
  // I3 (recibo 0389): las revisiones en espera de «Corregir un mes». Sobreviven a la re-proyección
  // (no son del modelo) y vuelven con el punto. El catálogo SÓLO crece por el final.
  "revisiones-documento.json",
  // I7: hechos de portal con alcance propio; no se materializan en el modelo.
  "saldos-hoy.json",
  // I8: gastos anotados, append-only; vuelven con el punto como el resto de lo provisional propio.
  "gastos-anotados.json",
  // «Escríbelo en una línea»: lo por revisar y los apodos de los medios, locales y privados.
  "lineas-por-revisar.json",
  "apodos-medios.json",
]);
// Un punto creado antes de que el catálogo creciera trae un PREFIJO de él: lo que su manifiesto no
// nombra no existía para ese código (restaurarlo lo deja ausente, como una entrada `null`).
const CATALOGO_MINIMO = 11;
const LIBRO = ARCHIVOS_RESTAURABLES[0];
const RE_ID = /^\d{4}-\d{2}-\d{2}-(manual|instalar|diario)-[0-9a-f-]{36}$/;
const error = (codigo) => Object.assign(new Error(`[${codigo}] No se pudo verificar el punto de restauración; los datos vivos siguen intactos.`), { codigo });

/** Niega enlaces en CADA segmento. Un punto nunca sigue enlaces al podar o copiar. */
function estadoSeguro(raiz, relativa) {
  let ruta = raiz;
  for (const parte of ["", ...relativa.split("/")]) {
    ruta = parte ? join(ruta, parte) : ruta;
    let s;
    try { s = lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
    if (s.isSymbolicLink()) throw error("restauracion-enlace");
  }
  return lstatSync(ruta);
}

function raizDe(raizDatos) {
  const raiz = resolve(raizDatos);
  exigirLibroDelArbol(join(raiz, LIBRO), "restauracion");
  estadoSeguro(raiz, "");
  return raiz;
}

function comprobarLibro(ruta) {
  const db = abrirLedgerLectura(ruta);
  try {
    if (db.prepare("PRAGMA integrity_check").all().some((r) => r.integrity_check !== "ok")) throw error("restauracion-libro-invalido");
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw error("restauracion-libro-invalido");
  } finally { db.close(); }
}

// El backup hereda el modo WAL del origen. La COPIA se entrega autosuficiente:
// normalizar antes de su huella evita que leerla cree -wal/-shm en el punto.
function cerrarWalDeCopia(ruta) {
  exigirLibroDelArbol(ruta, "restauracion-copia");
  const db = new DatabaseSync(ruta);
  try {
    if (db.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw error("restauracion-libro-invalido");
  } finally { db.close(); }
}

function verificarDirectorio(dir) {
  const s = estadoSeguro(dir, "manifiesto.json");
  if (!s?.isFile()) throw error("restauracion-incompleta");
  let m;
  try { m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8")); }
  catch { throw error("restauracion-manifiesto-invalido"); }
  if (m.formato !== 1 || !RE_ID.test(m.id) || !MOTIVOS_RESTAURACION.includes(m.motivo)
    || !Number.isFinite(Date.parse(m.creado_en)) || !Array.isArray(m.archivos)
    || m.archivos.length < CATALOGO_MINIMO || m.archivos.length > ARCHIVOS_RESTAURABLES.length) throw error("restauracion-manifiesto-invalido");
  for (const [i, f] of m.archivos.entries()) {
    if (f.ruta !== ARCHIVOS_RESTAURABLES[i] || !(f.sha256 === null || /^[0-9a-f]{64}$/.test(f.sha256))) throw error("restauracion-manifiesto-invalido");
    const s = estadoSeguro(dir, `contenido/${f.ruta}`);
    if (f.sha256 === null) {
      if (s) throw error("restauracion-huella-distinta");
    } else if (!s?.isFile() || shaDeTexto(readFileSync(join(dir, "contenido", f.ruta))) !== f.sha256) throw error("restauracion-huella-distinta");
  }
  if (m.archivos[0].sha256 === null) throw error("restauracion-sin-libro");
  // Nunca borrar una carpeta con archivos añadidos por alguien más, aunque su
  // manifiesto sea válido. Tampoco se siguen enlaces fuera del catálogo.
  const permitidos = new Set(["manifiesto.json", ...m.archivos.filter((f) => f.sha256 !== null).map((f) => `contenido/${f.ruta}`)]);
  const recorrer = (rel = "") => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && [...permitidos].some((f) => f.startsWith(`${p}/`))) recorrer(p);
      else if (!e.isFile() || !permitidos.has(p)) throw error("restauracion-contenido-ajeno");
    }
  };
  recorrer();
  comprobarLibro(join(dir, "contenido", LIBRO));
  return m;
}

export function verificarPunto({ raizDatos, id }) {
  const raiz = raizDe(raizDatos);
  if (!RE_ID.test(id)) throw error("restauracion-id-invalido");
  estadoSeguro(raiz, `restauracion/${id}`);
  const m = verificarDirectorio(join(raiz, "restauracion", id));
  if (m.id !== id) throw error("restauracion-manifiesto-invalido");
  return m;
}

/** Sólo nombres y estado; un punto corrupto se declara y jamás se poda. */
export function listarPuntos({ raizDatos }) {
  const raiz = raizDe(raizDatos);
  if (!estadoSeguro(raiz, "restauracion")) return [];
  return readdirSync(join(raiz, "restauracion")).filter((id) => RE_ID.test(id)).map((id) => {
    try { const m = verificarPunto({ raizDatos: raiz, id }); return { id, creado_en: m.creado_en, motivo: m.motivo, ok: true }; }
    catch { return { id, creado_en: null, motivo: null, ok: false }; }
  }).sort((a, b) => (b.creado_en ?? "").localeCompare(a.creado_en ?? "") || b.id.localeCompare(a.id));
}

/** Publica por rename sólo después de backup + huellas + integridad. El candado
 * A1 mantiene juntos el libro y sus JSON frente a los otros escritores del hogar. */
export async function crearPunto({ raizDatos, motivo = "manual", ahora = new Date(), retener = RETENCION_RESTAURACION }) {
  if (!MOTIVOS_RESTAURACION.includes(motivo) || !Number.isSafeInteger(retener) || retener < 1 || !(ahora instanceof Date) || !Number.isFinite(ahora.valueOf())) throw error("restauracion-parametros-invalidos");
  const raiz = raizDe(raizDatos);
  const destino = join(raiz, "restauracion");
  const rutas = ARCHIVOS_RESTAURABLES.map((f) => join(raiz, f));
  const candado = tomarCandados([...rutas, destino], autorDeEscritura({ acto: "restauracion.crear" }));
  const id = `${hoyLocal(ahora)}-${motivo}-${randomUUID()}`;
  const parcial = join(destino, `.parcial-${randomUUID()}`);
  let publicado = false;
  try {
    const estados = ARCHIVOS_RESTAURABLES.map((f) => estadoSeguro(raiz, f));
    if (!estados[0]?.isFile()) throw error("restauracion-sin-libro");
    if (estados.some((s) => s && !s.isFile())) throw error("restauracion-origen-invalido");
    estadoSeguro(raiz, "restauracion");
    mkdirSync(destino, { recursive: true, mode: 0o700 });
    chmodSync(destino, 0o700);
    mkdirSync(parcial, { mode: 0o700 });
    const archivos = [];
    for (const [i, f] of ARCHIVOS_RESTAURABLES.entries()) {
      if (!estados[i]) { archivos.push({ ruta: f, sha256: null }); continue; }
      const copia = join(parcial, "contenido", f);
      mkdirSync(dirname(copia), { recursive: true, mode: 0o700 });
      // Reservar a 0600 ANTES del backup: no existe ventana con modo público.
      writeFileSync(copia, "", { mode: 0o600, flag: "wx" });
      let huella;
      if (f === LIBRO) {
        const db = abrirLedgerLectura(join(raiz, f));
        try { await backup(db, copia); } finally { db.close(); }
        cerrarWalDeCopia(copia);
        comprobarLibro(copia);
        huella = shaDeTexto(readFileSync(copia));
      } else {
        const bytes = readFileSync(join(raiz, f));
        writeFileSync(copia, bytes);
        huella = shaDeTexto(bytes);
        if (shaDeTexto(readFileSync(copia)) !== huella) throw error("restauracion-huella-distinta");
      }
      archivos.push({ ruta: f, sha256: huella });
    }
    const manifiesto = { formato: 1, id, motivo, creado_en: ahora.toISOString(), archivos };
    writeFileSync(join(parcial, "manifiesto.json"), `${JSON.stringify(manifiesto, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    verificarDirectorio(parcial);
    renameSync(parcial, join(destino, id));
    verificarPunto({ raizDatos: raiz, id });
    publicado = true;
    // Sólo puntos propios y verificados; ni parciales, ni carpetas ajenas, ni
    // corruptos se borran. El recién creado se conserva incluso con reloj atrasado.
    // V3: el punto de «volver» no caduca mientras esa versión esté instalada.
    // Una bitácora ilegible no autoriza a podar a ciegas.
    let protegido = null;
    if (estadoSeguro(raiz, "version-instalada.json")) {
      try {
        const e = JSON.parse(readFileSync(join(raiz, "version-instalada.json"), "utf8"));
        protegido = e.anterior?.punto ?? null;
        if (protegido !== null && !RE_ID.test(protegido)) throw error("restauracion-version-invalida");
      } catch { throw error("restauracion-version-invalida"); }
    }
    const previos = listarPuntos({ raizDatos: raiz }).filter((p) => p.ok && p.id !== id && p.id !== protegido);
    let podados = 0;
    for (const p of previos.slice(retener - 1)) {
      verificarPunto({ raizDatos: raiz, id: p.id });
      rmSync(join(destino, p.id), { recursive: true });
      if (estadoSeguro(raiz, `restauracion/${p.id}`)) throw error("restauracion-retencion-incompleta");
      podados++;
    }
    return { ok: true, id, archivos: archivos.filter((f) => f.sha256 !== null).length, podados };
  } finally {
    try { if (!publicado) rmSync(parcial, { recursive: true, force: true }); }
    finally { candado.liberar(); }
  }
}
