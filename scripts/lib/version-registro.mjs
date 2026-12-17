// The installed-version record and what travels with it: `data/version-instalada.json`, its
// restore-point references, the history marker it is compared against, the schema check against
// the ledger, and the app-closed guard. Every reader of the record (the package engine, Novedades,
// the offer reader, the schema guard callers and the household copy) imports it from here, so no
// reader depends on the retired git engine.
import { readFileSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { abrirLedgerLectura } from "./ledger.mjs";
import { archivoSeguro, escribirVerificado, falloVersion } from "./version-restaurar.mjs";
import { horaLocal } from "./fecha-local.mjs";
import { shaDeTexto } from "./acciones/json-privado.mjs";

export const ESTADO = "version-instalada.json";
const SERVICIOS = Object.freeze(["tablero", "avisos", "hogar"]);
export const RE_SHA = /^[a-f0-9]{40}$/;

/** Lee el registro; `null` si no hay. Un registro que no cumple la forma es `version-estado-invalido`. */
export function leerEstadoVersion(raizDatos) {
  const s = archivoSeguro(raizDatos, ESTADO);
  if (!s) return null;
  if (!s.isFile()) throw falloVersion("version-estado-invalido");
  let e;
  try { e = JSON.parse(readFileSync(join(raizDatos, ESTADO), "utf8")); }
  catch { throw falloVersion("version-estado-invalido"); }
  const valida = (v) => v && RE_SHA.test(v.commit) && (v.version === null || /^v\d+\.\d+(?:\.\d+)?$/.test(v.version));
  if (e.formato !== 1 || !["instalada", "instalando", "volviendo", "recuperacion-pendiente"].includes(e.fase)
    || !valida(e.actual) || (e.anterior !== null && (!valida(e.anterior) || typeof e.anterior.punto !== "string"))
    || !Array.isArray(e.servicios) || e.servicios.some((s) => !SERVICIOS.includes(s))
    || !Number.isFinite(Date.parse(e.instalada_en))) throw falloVersion("version-estado-invalido");
  return e;
}

/** Escribe el registro de forma atómica y lo relee; `null` lo borra. */
export function guardarEstado(raizDatos, estado) {
  archivoSeguro(raizDatos, ESTADO);
  if (estado === null) {
    if (archivoSeguro(raizDatos, ESTADO)) unlinkSync(join(raizDatos, ESTADO));
    if (archivoSeguro(raizDatos, ESTADO)) throw falloVersion("version-estado-no-verificado");
    return;
  }
  const texto = `${JSON.stringify(estado, null, 2)}\n`;
  const temporal = join(raizDatos, `.version-${randomUUID()}`);
  escribirVerificado(temporal, texto);
  renameSync(temporal, join(raizDatos, ESTADO));
  if (readFileSync(join(raizDatos, ESTADO), "utf8") !== texto) throw falloVersion("version-estado-no-verificado");
  leerEstadoVersion(raizDatos);
}

/** Las migraciones que un libro dice haber aplicado, en orden. Sólo lee. */
export function migraciones(ruta) {
  const db = abrirLedgerLectura(ruta);
  try { return db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre); }
  finally { db.close(); }
}

/** El historial de cambios del libro (`invocaciones-escritura.log`); vacío si no existe. */
export function historial(raizDatos) {
  const r = "invocaciones-escritura.log";
  if (!archivoSeguro(raizDatos, r)) return Buffer.alloc(0);
  return readFileSync(join(raizDatos, r));
}

export const marcaHistorial = (bytes) => ({ bytes: bytes.length, sha256: shaDeTexto(bytes) });

/** Cuenta, en español, los cambios registrados desde una marca; dice cuando no puede contarlos. */
export function cambiosDesde(raizDatos, marca) {
  let bytes;
  try { bytes = historial(raizDatos); }
  catch { return "El historial no se puede leer; no se puede contar lo que se perdería."; }
  if (!Number.isSafeInteger(marca?.bytes) || marca.bytes < 0 || marca.bytes > bytes.length
    || shaDeTexto(bytes.subarray(0, marca.bytes)) !== marca.sha256) return "El historial no permite contar los cambios desde la instalación.";
  let tuyos = 0, otros = 0, sinAutor = 0;
  for (const linea of bytes.subarray(marca.bytes).toString("utf8").split("\n").filter(Boolean)) {
    let r;
    try { r = JSON.parse(linea); } catch { return "El historial está incompleto; no se puede contar lo que se perdería."; }
    if (r.escrito === true) {
      if (r.quien === "titular") tuyos++;
      else if (r.quien) otros++;
      else sinAutor++;
    } else if (!Object.hasOwn(r, "escrito")) return "El historial antiguo no permite contar los cambios que se perderían.";
  }
  return `Desde la instalación hubo ${tuyos + otros + sinAutor} cambios registrados: ${tuyos} tuyos, ${otros} de otra persona y ${sinAutor} sin autor.`;
}

/** Refuses while the app local listens on its port: a version change must not run under a live server. */
export function exigirAppCerrada(raiz) {
  try {
    const pids = execFileSync("lsof", ["-nP", "-iTCP:8096", "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloVersion("version-cierra-app-local");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1) throw falloVersion("version-app-no-verificable");
  }
}
