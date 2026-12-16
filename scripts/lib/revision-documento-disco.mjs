// revision-documento-disco — el armado impuro de la espera durable (I3, recibo 0389).
//
// UN archivo, `data/revisiones-documento.json` (0600 en un directorio 0700, reemplazo atómico por
// `json-privado`), fuera de `TABLAS_MODELO` y DENTRO de los puntos de restauración
// (`ARCHIVOS_RESTAURABLES`). Guarda lo que el capitán tecleó contra el papel: jamás sale a una
// salida, a un log ni a un recibo.
//
// Fail-closed: un archivo ilegible o con una revisión inválida NO se reescribe (se perdería lo que
// había); la pantalla dice `revisiones-ilegibles` y no escribe nada. Toda mutación lee, decide con
// la lib pura y escribe dentro del MISMO candado A1 (`conEscritura`), así dos pestañas o dos
// procesos no se pisan entre la lectura y la escritura.

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { leerJsonPrivado, escribirJsonPrivado } from "./acciones/json-privado.mjs";
import { conEscritura } from "./escritura-real.mjs";
import { validarRegistro, registroVacio } from "./revision-documento.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

export const RUTA_REVISIONES_DEFAULT = "data/revisiones-documento.json";
export const RAIZ_DEL_CODIGO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** @returns {{ok:true, registro, sha:string|null} | {ok:false, motivo:"revisiones-ilegibles"}} */
export function leerRevisiones(ruta = RUTA_REVISIONES_DEFAULT) {
  const l = leerJsonPrivado(rutaHogar(ruta, RAIZ_DEL_CODIGO));
  if (!l.existe) return { ok: true, registro: registroVacio(), sha: null };
  if (!l.ok) return { ok: false, motivo: "revisiones-ilegibles" };
  const v = validarRegistro(l.valor);
  return v.ok ? { ok: true, registro: v.registro, sha: l.sha } : { ok: false, motivo: "revisiones-ilegibles" };
}

/**
 * Lee → `decidir(registro)` (PURA: `ponerRevision`/`quitarRevision`) → escribe si dijo `ok`, todo
 * bajo el candado. `datos` = {db, quien, acto} del escritor (el libro entra al candado como en todo
 * acto de la app: ninguna revisión se escribe mientras otra sesión ingiere).
 */
export function mutarRevisiones(ruta, decidir, datos = {}) {
  return conEscritura([ruta], { via: "app-local", ...datos }, () => {
    const l = leerRevisiones(ruta);
    if (!l.ok) return l;
    const r = decidir(l.registro);
    if (!r.ok) return r;
    escribirJsonPrivado(ruta, r.registro);
    return r;
  });
}
