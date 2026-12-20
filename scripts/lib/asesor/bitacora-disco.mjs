// Private disk boundary for the monthly audit and the optional per-run progress receipt.
// The monthly audit lives in `data/asesor/` (ignored, append-only, 0600 in a 0700 directory). The HMAC key
// stays alongside it and is never printed: otherwise amounts could be enumerated against their hashes.
//
// El directorio pasa por la MISMA guarda que el libro (`permisoDeLibro`): bajo el árbol que corre
// este código o bajo el temporal del sistema. Una bandera `--bitacora` no puede mandar la bitácora
// a otro lado.
//
// HUECO DECLARADO: el contador se deriva leyendo la bitácora y anotando en el mismo proceso, que
// atiende las llamadas de a una. Dos servidores vivos A LA VEZ sobre la misma bitácora podrían
// leer el mismo contador y pasarse del tope por uno. Claude Desktop levanta UN servidor y finco otro por
// consulta (`consulta-cfo.mjs`, una a la vez, §asesor-A9): una consulta de finco con el chat de Desktop
// llamando a la vez puede pasarse por uno. `probar` usa su propia bitácora temporal. Es disciplina, no
// estructura, y se dice.

import {
  accessSync, closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { permisoDeLibro, RAIZ_DEL_ARBOL } from "../confinamiento.mjs";
import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import { parsearBitacora, RESULTADOS, validarLinea } from "./bitacora.mjs";
import { dirRetenidaDeInstalacion } from "../volumen-estado.mjs";

// Fixed when the process starts: with the encrypted volume active the log lives in the volume. A process that began before
// the household moved there keeps the old folder until it is restarted, which the move's own step does.
export const DIR_BITACORA_DEFAULT = join(dirRetenidaDeInstalacion(RAIZ_DEL_ARBOL, "asesor"), "asesor");
const ARCHIVO = "bitacora.jsonl";
const CLAVE = "clave";

const { O_WRONLY, O_RDONLY, O_APPEND, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;

function exigirDirDelArbol(dir) {
  const p = permisoDeLibro(dir);
  if (!p.ok) {
    const e = new Error(`bitacora-fuera-del-arbol (${p.motivo})`);
    e.code = "bitacora-fuera-del-arbol";
    throw e;
  }
  return p.resuelta;
}

function leerSinSeguirEnlace(ruta) {
  let fd;
  try {
    fd = openSync(ruta, O_RDONLY | O_NOFOLLOW);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  try { return readFileSync(fd, "utf8"); } finally { closeSync(fd); }
}

function clave(dir) {
  const ruta = join(dir, CLAVE);
  const hay = leerSinSeguirEnlace(ruta);
  if (hay !== null) {
    const k = hay.trim();
    if (!/^[0-9a-f]{64}$/.test(k)) throw new Error("clave-de-bitacora-ilegible");
    return k;
  }
  const nueva = randomBytes(32).toString("hex");
  const fd = openSync(ruta, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
  try { writeSync(fd, `${nueva}\n`); fsyncSync(fd); } finally { closeSync(fd); }
  return nueva;
}

// The consultation lock already created this private directory. The first launch and the
// transmitter must use the same local HMAC key without passing that key through Claude.
export function consultationKey(dir) { return clave(exigirDirDelArbol(dir)); }

/**
 * Abre (y si hace falta, acuña) la bitácora para ESCRIBIR. Lo usa sólo el transmisor.
 * @returns {{dir:string, ruta:string, clave:string, leer:()=>object, anotar:(linea:object)=>void}}
 */
export function abrirBitacora({ dir = DIR_BITACORA_DEFAULT } = {}) {
  const real = exigirDirDelArbol(dir);
  mkdirSync(real, { recursive: true, mode: 0o700 });
  const ruta = join(real, ARCHIVO);
  return {
    dir: real,
    ruta,
    clave: clave(real),
    leer: () => parsearBitacora(leerSinSeguirEnlace(ruta) ?? ""),
    anotar(linea) {
      const e = validarLinea(linea);
      if (e) throw new Error(`linea-de-bitacora-invalida:${e}`);
      const fd = openSync(ruta, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600);
      try { writeSync(fd, `${JSON.stringify(linea)}\n`); fsyncSync(fd); } finally { closeSync(fd); }
    },
  };
}

/**
 * La clave del HMAC SIN acuñarla: la usa la terminal del capitán (`aplicar`, `descartar`) para
 * cotejar la huella de una propuesta. Sin clave no puede haber propuestas que cotejar: `null`.
 */
export function leerClave({ dir = DIR_BITACORA_DEFAULT } = {}) {
  const real = exigirDirDelArbol(dir);
  const hay = leerSinSeguirEnlace(join(real, CLAVE));
  if (hay === null) return null;
  const k = hay.trim();
  if (!/^[0-9a-f]{64}$/.test(k)) throw new Error("clave-de-bitacora-ilegible");
  return k;
}

/**
 * Lee la bitácora SIN crear nada (ni el directorio ni la clave): es lo que usa `estado`.
 * @returns {{existe:false}|{existe:true, ok:boolean, lineas?:object[], motivo?:string, renglon?:number}}
 */
export function leerBitacora({ dir = DIR_BITACORA_DEFAULT } = {}) {
  const real = exigirDirDelArbol(dir);
  const texto = leerSinSeguirEnlace(join(real, ARCHIVO));
  if (texto === null) return { existe: false };
  return { existe: true, ...parsearBitacora(texto) };
}

// The shared audit decides the monthly cap. Only this private, short-lived receipt identifies
// which of those calls belong to one Claude Code invocation rather than a concurrent desktop client.
export function runLog(run, create = false) {
  if (!/^finco-cfo-[a-zA-Z0-9]{6}$/.test(run)) throw new Error("invalid-run-directory");
  const directory = join(tmpdir(), run);
  const file = join(directory, "lookups");
  try {
    if (!lstatSync(directory).isDirectory()) return null;
    if (create) closeSync(openSync(file, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600));
  } catch { return null; }
  let intact = true;
  function append(text) {
    if (!intact) return;
    try {
      const fd = openSync(file, O_WRONLY | O_APPEND | O_NOFOLLOW);
      try { writeFileSync(fd, text); } finally { closeSync(fd); }
    } catch { intact = false; }
  }
  return {
    read(final = false) {
      try {
        accessSync(file, constants.W_OK);
        const text = leerSinSeguirEnlace(file);
        if (text === null || (final && !(text === "\n" || text.endsWith("\n\n")))) return null;
        const rows = text.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line));
        return rows.every(row => row && Object.keys(row).length === 2 && RESULTADOS.includes(row.resultado) &&
          (NOMBRES_DE_HERRAMIENTA.includes(row.herramienta) || (row.herramienta === null && row.resultado === "rechazado"))) ? rows : null;
      } catch { return null; }
    },
    append({ herramienta, resultado }) { append(`${JSON.stringify({ herramienta, resultado })}\n`); },
    // An empty last line acknowledges completeness, not another tool call. A failed writer cannot seal an old prefix.
    finish() { append("\n"); },
  };
}
