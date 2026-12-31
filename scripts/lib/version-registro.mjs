// The installed-version record and what travels with it: `data/version-instalada.json`, its
// restore-point references, the history marker it is compared against, the schema check against
// the ledger, and the app-closed guard. The readers of the record (the package engine, the offer
// reader and the household copy) import it from here.
import { instalacionDe } from "./instalaciones-hogar.mjs";
import { readFileSync, renameSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { abrirLedgerLectura } from "./ledger.mjs";
import { archivoSeguro, escribirVerificado, falloVersion } from "./version-restaurar.mjs";
import { horaLocal } from "./fecha-local.mjs";
import { shaDeTexto } from "./acciones/json-privado.mjs";
import { dirRetenidaDeInstalacion } from "./volumen-estado.mjs";

const ESTADO = "version-instalada.json";
const SERVICIOS = Object.freeze(["tablero", "avisos", "hogar"]);
const RE_SHA = /^[a-f0-9]{40}$/;

/** Only a missing record means no version. A malformed record is an error. */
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
    || (e.fuera_del_motor !== undefined && e.fuera_del_motor !== true)
    || !Number.isFinite(Date.parse(e.instalada_en))) throw falloVersion("version-estado-invalido");
  return e;
}

/** A null record removes a rolled-back first install; every other record must survive readback. */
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

export function migraciones(ruta) {
  const db = abrirLedgerLectura(ruta);
  try { return db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre); }
  finally { db.close(); }
}

export function historial(raizDatos) {
  const r = "invocaciones-escritura.log";
  // The installation's own `data/` keeps its log in the encrypted volume once that is active.
  const carpeta = basename(raizDatos) === "data" ? dirRetenidaDeInstalacion(dirname(raizDatos), r) : raizDatos;
  if (!archivoSeguro(carpeta, r)) return Buffer.alloc(0);
  return readFileSync(join(carpeta, r));
}

export const marcaHistorial = (bytes) => ({ bytes: bytes.length, sha256: shaDeTexto(bytes) });

/** A history that lost its marked prefix cannot tell the user how many changes would be lost. */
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
    const pids = execFileSync("lsof", ["-nP", `-iTCP:${instalacionDe(raiz).puertoApp}`, "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloVersion("version-cierra-app-local");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1 || String(e.stderr ?? "").trim() || String(e.stdout ?? "").trim()) throw falloVersion("version-app-no-verificable");
  }
}
