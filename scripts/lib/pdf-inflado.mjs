// pdf-inflado — the ONE place a PDF stream is inflated, with an output ceiling.
//
// A statement is untrusted input: a few hundred bytes of deflate can expand to gigabytes (a «zip bomb»
// inside a stream) and `inflateSync` without `maxOutputLength` allocates it all before anyone looks.
// `datos-zip.mjs` already bounds its inflate by the size the archive declares; a PDF stream declares no
// trustworthy size, so the ceiling is a constant. 64 MiB is far above any content stream or stamp
// bitmap of a bank statement (hundreds of KB) and far below what exhausts memory.

import { inflateSync } from "node:zlib";

export const TOPE_INFLADO_BYTES = 64 * 1024 * 1024;

/** The closed vocabulary of why a stream was not inflated. */
export const MOTIVOS_DE_INFLADO = Object.freeze({
  EXCEDE_TOPE: "inflado-excede-tope",
  NO_INFLA: "no-infla",
});

/**
 * Inflates `buf` or says why not. Never throws on bad input: a stream that does not inflate is
 * `{motivo: "no-infla"}`, and one that would expand past the ceiling is `{motivo: "inflado-excede-tope"}`
 * with nothing allocated beyond the ceiling.
 * @returns {{datos: Buffer}|{motivo: string}}
 */
export function inflarAcotado(buf, tope = TOPE_INFLADO_BYTES) {
  try {
    return { datos: inflateSync(buf, { maxOutputLength: tope }) };
  } catch (e) {
    return { motivo: e?.code === "ERR_BUFFER_TOO_LARGE" ? MOTIVOS_DE_INFLADO.EXCEDE_TOPE : MOTIVOS_DE_INFLADO.NO_INFLA };
  }
}
