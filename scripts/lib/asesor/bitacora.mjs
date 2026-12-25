// Bitácora del transmisor del asesor (`SPEC-finanzas§asesor`, `§frontera-R5`) y el TOPE de
// acumulación (`§frontera-D5`). PURA: decide, redacta y valida líneas; el I/O vive en
// `bitacora-disco.mjs`.
//
// LA REGLA DEL CAPITÁN: cero cifras financieras en archivos. Una línea dice CUÁNDO salió un sobre,
// de QUÉ herramienta, de qué NIVEL, qué pasó con él, una HUELLA del contenido y el contador del
// mes. Jamás el sobre ni un total. Por eso la línea se arma desde una LISTA CERRADA de claves y
// `validarLinea` niega cualquier otra: una clave nueva por comodidad es por donde entra un total.
//
// POR QUÉ LA HUELLA ES UN HMAC Y NO UN SHA-256 A SECAS. Un sobre es de BAJA ENTROPÍA: su forma la
// fija la herramienta y lo que varía son unos pocos números. Un `sha256(sobre)` se invierte
// enumerando montos plausibles — o sea que una huella pelada ES el total, con un paso más. Con
// una clave local que nunca se imprime, la huella sigue sirviendo para cotejar (quien tiene la
// clave recalcula) y deja de servir para reconstruir. Hay un test que enumera.

import { createHmac } from "node:crypto";
import { NOMBRES_DE_HERRAMIENTA, NIVEL_DE_HERRAMIENTA } from "./herramientas.mjs";

/**
 * EL TOPE, declarado UNA vez. Decisión del capitán 2026-10-07 (`§frontera-D5` para el dominio
 * asesor), ensanchada de 60 a 150 por FC-Entry 110: **150 sobres por mes calendario**. Toda respuesta de herramienta que sale con datos
 * cuenta, sea nivel B+C o C puro. Subirlo es ensanchar (`§frontera-R0`): su propio GO.
 */
export const TOPE_SOBRES_POR_MES = 150;

/**
 * Full meetings use this ceiling whether started by the button or the scheduler (§asesor-A9).
 * The transmitter's per-run limit can only narrow the monthly allowance.
 */
export const TOPE_MAX_POR_CORRIDA = 8;

/** Qué le pasó a una llamada. Sólo `emitido` cuenta contra el tope: las demás no llevan datos. */
export const RESULTADOS = Object.freeze(["emitido", "tope", "bloqueado", "rechazado"]);

/** Motivos de negativa que se anotan. Vocabulario CERRADO: un motivo libre sería texto libre. */
export const MOTIVOS_DE_NEGATIVA = Object.freeze([
  "tope-de-sobres-del-mes", "tope-de-la-corrida", "herramienta-desconocida", "salida-bloqueada", "herramienta-rechazada",
]);

const CLAVES_DE_LINEA = Object.freeze(["ts", "herramienta", "nivel", "resultado", "motivo", "huella", "n_mes"]);
const RE_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const RE_HUELLA = /^hmac-sha256:[0-9a-f]{64}$/;
const NIVELES = new Set(Object.values(NIVEL_DE_HERRAMIENTA));

const dos = (n) => String(n).padStart(2, "0");

/** La hora LOCAL del capitán con su desplazamiento: el mes del tope es su mes, no el de UTC. */
export function marcaDeTiempo(fecha) {
  const off = -fecha.getTimezoneOffset();
  const signo = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`
    + `T${dos(fecha.getHours())}:${dos(fecha.getMinutes())}:${dos(fecha.getSeconds())}`
    + `${signo}${dos(Math.floor(abs / 60))}:${dos(abs % 60)}`;
}

export const mesDeMarca = (ts) => String(ts).slice(0, 7);

/** HMAC-SHA256 del texto EXACTO que sale, con la clave local. */
export function huellaDeSobre(texto, clave) {
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-de-bitacora-invalida");
  return `hmac-sha256:${createHmac("sha256", clave).update(String(texto), "utf8").digest("hex")}`;
}

/**
 * Valida una línea YA parseada. Fail-closed: clave fuera de la lista, valor fuera de su
 * vocabulario o forma ⇒ inválida. Devuelve `null` si vale, o el motivo.
 */
export function validarLinea(l) {
  if (!l || typeof l !== "object" || Array.isArray(l)) return "linea-no-es-objeto";
  for (const k of Object.keys(l)) if (!CLAVES_DE_LINEA.includes(k)) return "clave-no-autorizada";
  for (const k of CLAVES_DE_LINEA) if (!(k in l)) return "clave-ausente";
  if (!RE_TS.test(l.ts)) return "ts-invalido";
  if (l.herramienta !== null && !NOMBRES_DE_HERRAMIENTA.includes(l.herramienta)) return "herramienta-invalida";
  if (l.nivel !== null && !NIVELES.has(l.nivel)) return "nivel-invalido";
  if (!RESULTADOS.includes(l.resultado)) return "resultado-invalido";
  if (l.motivo !== null && !MOTIVOS_DE_NEGATIVA.includes(l.motivo)) return "motivo-invalido";
  if (l.huella !== null && !RE_HUELLA.test(l.huella)) return "huella-invalida";
  if (!Number.isInteger(l.n_mes) || l.n_mes < 0) return "contador-invalido";
  if (l.resultado === "emitido" && (l.huella === null || l.motivo !== null)) return "emitido-sin-huella";
  if (l.resultado !== "emitido" && l.huella !== null) return "negativa-con-huella";
  return null;
}

/** Redacta una línea desde la lista cerrada y la valida antes de devolverla. */
export function lineaDeBitacora({ ahora, herramienta, resultado, motivo = null, huella = null, n_mes }) {
  const conocida = NOMBRES_DE_HERRAMIENTA.includes(herramienta) ? herramienta : null;
  const linea = {
    ts: marcaDeTiempo(ahora),
    herramienta: conocida,
    nivel: conocida ? NIVEL_DE_HERRAMIENTA[conocida] : null,
    resultado, motivo, huella, n_mes,
  };
  const e = validarLinea(linea);
  if (e) throw new Error(`linea-de-bitacora-invalida:${e}`);
  return linea;
}

/**
 * Parsea la bitácora entera. Fail-closed: UNA línea ilegible o inválida y no se cuenta nada —
 * un contador sobre una bitácora que no se pudo leer entera diría «quedan sobres» a ciegas.
 * @returns {{ok:true, lineas:object[]}|{ok:false, motivo:string, renglon:number}}
 */
export function parsearBitacora(texto) {
  const lineas = [];
  const renglones = String(texto ?? "").split("\n");
  for (let i = 0; i < renglones.length; i++) {
    const r = renglones[i];
    if (r === "" && i === renglones.length - 1) continue; // el salto final
    let obj;
    try { obj = JSON.parse(r); } catch { return { ok: false, motivo: "renglon-ilegible", renglon: i + 1 }; }
    const e = validarLinea(obj);
    if (e) return { ok: false, motivo: e, renglon: i + 1 };
    lineas.push(obj);
  }
  return { ok: true, lineas };
}

/** Cuántos sobres SALIERON en el mes (`AAAA-MM`). Las negativas no cuentan: no llevaron datos. */
export function contarDelMes(lineas, mes) {
  return lineas.filter((l) => l.resultado === "emitido" && mesDeMarca(l.ts) === mes).length;
}

/** ¿Puede salir un sobre más este mes? */
export function decidirSalida(lineas, ahora) {
  const mes = mesDeMarca(marcaDeTiempo(ahora));
  const n = contarDelMes(lineas, mes);
  return { mes, n_mes: n, permitido: n < TOPE_SOBRES_POR_MES, tope: TOPE_SOBRES_POR_MES };
}
