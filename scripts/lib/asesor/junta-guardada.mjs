// La ÚNICA junta que finco guarda (`SPEC-finanzas§asesor-A9`, FC-Entry 080): la última, en
// `data/asesor/junta.json`. La siguiente la reemplaza. Es lo que el CFO dijo EN SEUDÓNIMOS: los nombres reales
// se ponen al dibujar (`nombres-en-pantalla.mjs`) y nunca llegan a este archivo ni a la bitácora.
//
// Lista cerrada de claves, como la línea de la bitácora: una clave nueva por comodidad es por donde entra
// lo que nadie aprobó guardar. `mapa` es la huella del mapa de seudónimos de ese día (`huellaDelMapa`). Sobres y herramientas son los que la bitácora anotó, no lo que el modelo diga.

import { closeSync, constants, chmodSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";
import { retainedPath } from "../volumen-estado.mjs";
import { permisoDeLibro } from "../confinamiento.mjs";
import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";

export const ARCHIVO_DE_LA_JUNTA = "junta.json";
export const MAX_RESPUESTA = 2000;
const CLAVES = Object.freeze(["fecha", "ok", "motivo", "respuesta", "sobres", "herramientas", "tope", "mapa"]);
const RE_HUELLA = /^hmac-sha256:[0-9a-f]{64}$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MOTIVO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const { O_WRONLY, O_RDONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;

/** PURA: `null` si el registro vale, o el motivo. Fail-closed. */
export function validarJunta(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return "junta-no-es-objeto";
  for (const k of Object.keys(j)) if (!CLAVES.includes(k)) return "clave-no-autorizada";
  for (const k of CLAVES) if (!(k in j)) return "clave-ausente";
  if (!RE_FECHA.test(j.fecha)) return "fecha-invalida";
  const unknown = j.sobres === null && j.herramientas === null && j.tope === null;
  if (typeof j.ok !== "boolean" || (!unknown && typeof j.tope !== "boolean")) return "bandera-invalida";
  if (!unknown && (!Number.isInteger(j.sobres) || j.sobres < 0)) return "sobres-invalidos";
  if (!unknown && (!Array.isArray(j.herramientas) || j.herramientas.some((h) => !NOMBRES_DE_HERRAMIENTA.includes(h)))) return "herramientas-invalidas";
  if (j.mapa !== null && !RE_HUELLA.test(j.mapa)) return "mapa-invalido";
  if (j.ok) {
    if (j.motivo !== null) return "motivo-con-respuesta";
    if (typeof j.respuesta !== "string" || !j.respuesta.trim() || j.respuesta.length > MAX_RESPUESTA) return "respuesta-invalida";
  } else {
    if (typeof j.motivo !== "string" || !RE_MOTIVO.test(j.motivo)) return "motivo-invalido";
    if (j.mapa !== null) return "mapa-sin-junta";
    if (j.respuesta !== null) return "respuesta-con-motivo";
  }
  return null;
}

/** PURA: el registro desde el resultado de `consultarAlCFO` (o del motivo por el que no se lanzó). */
export function registroDeJunta({ fecha, resultado, mapa = null }) {
  const { sobres = 0, herramientas = [], tope = false } = resultado;
  const r = resultado;
  return {
    fecha, ok: r.ok === true, motivo: r.ok ? null : r.motivo,
    respuesta: r.ok ? r.respuesta : null,
    sobres, herramientas, tope: sobres === null ? null : r.ok && tope === true,
    mapa: r.ok ? mapa : null,
  };
}

function dirDelArbol(dir) {
  const p = permisoDeLibro(retainedPath(dir));
  if (!p.ok) throw Object.assign(new Error(`junta-fuera-del-arbol (${p.motivo})`), { code: "junta-fuera-del-arbol" });
  return p.resuelta;
}

/** Escribe la junta (0600, carpeta 0700) en un archivo nuevo y lo renombra encima: nunca queda a medias. */
export function guardarJunta(dir, registro) {
  const malo = validarJunta(registro);
  if (malo) throw new Error(`junta-invalida (${malo})`);
  const real = dirDelArbol(dir);
  mkdirSync(real, { recursive: true, mode: 0o700 });
  chmodSync(real, 0o700);
  const tmp = join(real, `${ARCHIVO_DE_LA_JUNTA}.${process.pid}.tmp`);
  const fd = openSync(tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
  try {
    try { writeSync(fd, `${JSON.stringify(registro)}\n`); } finally { closeSync(fd); }
    renameSync(tmp, join(real, ARCHIVO_DE_LA_JUNTA));
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* no llegó a existir */ }
    throw e;
  }
}

/** Lee la última junta sin crear nada. `{existe:false}` | `{existe:true, ok:false, motivo}` | `{existe:true, ok:true, junta}`. */
export function leerJunta(dir) {
  let texto;
  try {
    const fd = openSync(join(dirDelArbol(dir), ARCHIVO_DE_LA_JUNTA), O_RDONLY | O_NOFOLLOW);
    try { texto = readFileSync(fd, "utf8"); } finally { closeSync(fd); }
  } catch (e) {
    return e.code === "ENOENT" || e.code === "ENOTDIR" ? { existe: false } : { existe: true, ok: false, motivo: "junta-ilegible" };
  }
  let junta;
  try { junta = JSON.parse(texto); } catch { return { existe: true, ok: false, motivo: "junta-ilegible" }; }
  return validarJunta(junta) ? { existe: true, ok: false, motivo: "junta-ilegible" } : { existe: true, ok: true, junta };
}
