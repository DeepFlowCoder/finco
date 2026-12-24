// Frontera IMPURA de las propuestas del asesor (`SPEC-finanzas§asesor-A8.5`): la SEGUNDA escritura
// del transmisor. Escribe SÓLO archivos que `propuestas.mjs` ya redactó y validó (`validarPropuesta`:
// ni una cifra, vocabulario cerrado), uno por propuesta.
//
// Vive en `<bitácora>/propuestas/` (por default `data/asesor/propuestas/`, gitignored), 0600 en un
// directorio 0700, bajo la MISMA guarda que la bitácora (`permisoDeLibro`): `--bitacora` no puede
// mandar las propuestas fuera del árbol que corre este código o del temporal del sistema. Seguir el
// directorio de la bitácora tiene una consecuencia buscada: una prueba con `--bitacora` temporal
// tampoco toca las propuestas reales.
//
// QUIÉN ESCRIBE QUÉ. El servidor CREA (O_EXCL: una propuesta se escribe una vez y nunca encima de
// otra). Sólo `ops/asesor.sh` la REESCRIBE para cambiar su estado (temporal + rename, la huella
// recalculada por `conEstado`). El canary (`self-audit`) BORRA las caducadas.

import {
  closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync,
  renameSync, rmSync, writeSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { retainedPath } from "../volumen-estado.mjs";
import { permisoDeLibro } from "../confinamiento.mjs";
import { DIR_BITACORA_DEFAULT } from "./bitacora-disco.mjs";
import { estadoEfectivo, RE_PROPUESTA, validarPropuesta } from "./propuestas.mjs";

export const SUBDIR_PROPUESTAS = "propuestas";
const { O_WRONLY, O_RDONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;
const RE_ARCHIVO = /^(p-\d{4}-\d{2}-\d{2}-\d{4})\.json$/;

function exigirDir(dirBitacora) {
  const p = permisoDeLibro(retainedPath(dirBitacora));
  if (!p.ok) {
    const e = new Error(`propuestas-fuera-del-arbol (${p.motivo})`);
    e.code = "propuestas-fuera-del-arbol";
    throw e;
  }
  return join(p.resuelta, SUBDIR_PROPUESTAS);
}

function leerSinSeguirEnlace(ruta) {
  let fd;
  try { fd = openSync(ruta, O_RDONLY | O_NOFOLLOW); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  try { return readFileSync(fd, "utf8"); } finally { closeSync(fd); }
}

function escribirExclusivo(ruta, texto) {
  const fd = openSync(ruta, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600);
  try { writeSync(fd, texto); fsyncSync(fd); } finally { closeSync(fd); }
}

const serializar = (p) => `${JSON.stringify(p, null, 2)}\n`;

/**
 * @param {{dir?:string}} o  el directorio de la BITÁCORA (las propuestas viven en su subdirectorio)
 */
export function abrirPropuestas({ dir = DIR_BITACORA_DEFAULT } = {}) {
  const directory = () => exigirDir(dir);
  const ruta = (id) => {
    if (!RE_PROPUESTA.test(String(id))) throw new Error("id-de-propuesta-invalido");
    return join(directory(), `${id}.json`);
  };

  /** Todas, leídas sin crear nada. Cada una `{id, propuesta}` o `{id, error}` (nunca su contenido). */
  function listar() {
    let nombres;
    try { nombres = readdirSync(directory()); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
    const out = [];
    for (const n of nombres.sort()) {
      const m = RE_ARCHIVO.exec(n);
      if (!m) continue;
      out.push(leer(m[1]));
    }
    return out;
  }

  function leer(id) {
    let texto;
    try { texto = leerSinSeguirEnlace(ruta(id)); } catch { return { id, error: "propuesta-ilegible" }; }
    if (texto === null) return { id, error: "propuesta-inexistente" };
    let p;
    try { p = JSON.parse(texto); } catch { return { id, error: "propuesta-ilegible" }; }
    const e = validarPropuesta(p);
    if (e) return { id, error: `propuesta-invalida:${e}` };
    if (p.id !== id) return { id, error: "propuesta-invalida:id-no-corresponde" };
    return { id, propuesta: p };
  }

  /** Una propuesta NUEVA. Se niega si no valida o si el id ya existe (O_EXCL). */
  function escribirNueva(p) {
    const e = validarPropuesta(p);
    if (e) throw new Error(`propuesta-invalida:${e}`);
    mkdirSync(directory(), { recursive: true, mode: 0o700 });
    escribirExclusivo(ruta(p.id), serializar(p));
  }

  /** Cambia el ESTADO de una que ya existe (sólo `ops/asesor.sh`): temporal 0600 + rename. */
  function reescribir(p) {
    const e = validarPropuesta(p);
    if (e) throw new Error(`propuesta-invalida:${e}`);
    const destino = ruta(p.id);
    if (!lstatSync(destino).isFile()) throw new Error("propuesta-no-es-archivo");
    const tmp = join(directory(), `.${p.id}.${randomBytes(6).toString("hex")}.tmp`);
    escribirExclusivo(tmp, serializar(p));
    try { renameSync(tmp, destino); } catch (err) { rmSync(tmp, { force: true }); throw err; }
  }

  function borrar(id) { rmSync(ruta(id), { force: true }); }

  /** El siguiente id libre del día (`p-<fecha>-<nnnn>`), contando lo que hay en disco. */
  function secuencia(fecha) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) throw new Error("fecha-invalida");
    let n = 0;
    let nombres = [];
    try { nombres = readdirSync(directory()); } catch (e) { if (e.code !== "ENOENT") throw e; }
    for (const x of nombres) {
      const m = RE_ARCHIVO.exec(x);
      if (m && m[1].startsWith(`p-${fecha}-`)) n = Math.max(n, Number(m[1].slice(-4)));
    }
    return () => {
      n++;
      if (n > 9999) throw new Error("secuencia-agotada");
      return `p-${fecha}-${String(n).padStart(4, "0")}`;
    };
  }

  return { dir: directory(), listar, leer, escribirNueva, reescribir, borrar, secuencia };
}

/**
 * La purga del canary (`self-audit`, §asesor-A8.5): borra las CADUCADAS (pendientes de más de 7
 * días que no esperan una extensión). Las aplicadas y descartadas se quedan: «no tenemos» es
 * durable por decisión del capitán. Una ilegible o inválida NO se borra (no se sabe qué es): se
 * cuenta. Leak-safe: sólo conteos.
 * @returns {{vivas:number, purgadas:number, fallidas:number, ilegibles:number}}
 */
export function purgarCaducadas({ dir = DIR_BITACORA_DEFAULT, ahora = new Date() } = {}) {
  const disco = abrirPropuestas({ dir });
  const r = { vivas: 0, purgadas: 0, fallidas: 0, ilegibles: 0 };
  for (const x of disco.listar()) {
    if (!x.propuesta) { r.ilegibles++; continue; }
    if (estadoEfectivo(x.propuesta, ahora) !== "caducada") { r.vivas++; continue; }
    try { disco.borrar(x.id); r.purgadas++; } catch { r.fallidas++; }
  }
  return r;
}
