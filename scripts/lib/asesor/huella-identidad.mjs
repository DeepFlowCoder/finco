// La HUELLA DE IDENTIDAD de un sujeto de la entrevista (`SPEC-finanzas§asesor-A8.5`). PURA.
//
// Los seudónimos (`tarjeta B`, `préstamo 1`) se asignan por POSICIÓN: una tarjeta dada de alta
// entre la pregunta y la respuesta corre las letras. Por eso cada pregunta lleva además un HMAC de
// la identidad `entidad|etiqueta` con la clave local de la bitácora (`data/asesor/clave`): quien
// tiene la clave re-resuelve y coteja; quien sólo ve el sobre no reconstruye la etiqueta (es de
// baja entropía: un sha256 pelado se invertiría enumerando nombres). El prefijo `identidad` separa
// este uso de la huella del sobre, que usa la misma clave.

import { createHmac } from "node:crypto";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";

export const RE_HUELLA_IDENTIDAD = /^hmac-sha256:[0-9a-f]{64}$/;

/** HMAC-SHA256 de la identidad normalizada (la clave de identidad del repo, `normalizarEtiqueta`). */
export function huellaDeIdentidad(entidad, etiqueta, clave) {
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-de-identidad-invalida");
  if (typeof entidad !== "string" || !entidad || etiqueta == null) throw new Error("identidad-incompleta");
  const texto = `identidad\0${entidad}\0${normalizarEtiqueta(String(etiqueta))}`;
  return `hmac-sha256:${createHmac("sha256", clave).update(texto, "utf8").digest("hex")}`;
}
