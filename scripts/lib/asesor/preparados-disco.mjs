// Impure edge of the prepared acts («Preparó tu CFO»): one private file per draft in `<bitácora>/preparados/`, 0600 in a 0700
// folder, under the SAME guard as the audit trail and the proposals (`permisoDeLibro`). The transmitter CREATES a draft
// (O_EXCL) after its envelope passed the gate; the phone's page READS them and changes a draft's state (opened, dropped).
// A draft holds the figures the person dictated, so it lives and dies locally: it is deleted at two days, and a file that
// no longer verifies against the audit key is never shown.

import {
  closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync,
  renameSync, rmSync, writeSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { retainedPath } from "../volumen-estado.mjs";
import { permisoDeLibro } from "../confinamiento.mjs";
import { DIR_BITACORA_DEFAULT } from "./bitacora-disco.mjs";
import { estadoDePreparado, preparadoIntacto, RE_PREPARADO, validarPreparado } from "./preparados.mjs";

const SUBDIR_PREPARADOS = "preparados";
const { O_WRONLY, O_RDONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = constants;
const RE_ARCHIVO = /^(q-\d{4}-\d{2}-\d{2}-\d{4})\.json$/;

function exigirDir(dirBitacora) {
  const p = permisoDeLibro(retainedPath(dirBitacora));
  if (!p.ok) {
    const e = new Error(`preparados-fuera-del-arbol (${p.motivo})`);
    e.code = "preparados-fuera-del-arbol";
    throw e;
  }
  return join(p.resuelta, SUBDIR_PREPARADOS);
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

/** @param {{dir?:string}} o  the AUDIT folder (the drafts live in its subfolder) */
export function abrirPreparados({ dir = DIR_BITACORA_DEFAULT } = {}) {
  const directory = () => exigirDir(dir);
  const ruta = (id) => {
    if (!RE_PREPARADO.test(String(id))) throw new Error("id-de-preparado-invalido");
    return join(directory(), `${id}.json`);
  };

  function leer(id) {
    let texto;
    try { texto = leerSinSeguirEnlace(ruta(id)); } catch { return { id, error: "preparado-ilegible" }; }
    if (texto === null) return { id, error: "preparado-inexistente" };
    let p;
    try { p = JSON.parse(texto); } catch { return { id, error: "preparado-ilegible" }; }
    const e = validarPreparado(p);
    if (e) return { id, error: `preparado-invalido:${e}` };
    if (p.id !== id) return { id, error: "preparado-invalido:id-no-corresponde" };
    return { id, preparado: p };
  }

  function listar() {
    let nombres;
    try { nombres = readdirSync(directory()); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
    return nombres.sort().map((n) => RE_ARCHIVO.exec(n)).filter(Boolean).map((m) => leer(m[1]));
  }

  function escribirNueva(p) {
    const e = validarPreparado(p);
    if (e) throw new Error(`preparado-invalido:${e}`);
    mkdirSync(directory(), { recursive: true, mode: 0o700 });
    escribirExclusivo(ruta(p.id), serializar(p));
  }

  /** Changes the state of one that exists: temporary 0600 + rename, so a reader never sees half a file. */
  function reescribir(p) {
    const e = validarPreparado(p);
    if (e) throw new Error(`preparado-invalido:${e}`);
    const destino = ruta(p.id);
    if (!lstatSync(destino).isFile()) throw new Error("preparado-no-es-archivo");
    const tmp = join(directory(), `.${p.id}.${randomBytes(6).toString("hex")}.tmp`);
    escribirExclusivo(tmp, serializar(p));
    try { renameSync(tmp, destino); } catch (err) { rmSync(tmp, { force: true }); throw err; }
  }

  const borrar = (id) => rmSync(ruta(id), { force: true });

  /** The next free id of the day, counting what is on disk. */
  function secuencia(fecha) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) throw new Error("fecha-invalida");
    let n = 0;
    let nombres = [];
    try { nombres = readdirSync(directory()); } catch (e) { if (e.code !== "ENOENT") throw e; }
    for (const x of nombres) {
      const m = RE_ARCHIVO.exec(x);
      if (m && m[1].startsWith(`q-${fecha}-`)) n = Math.max(n, Number(m[1].slice(-4)));
    }
    return () => {
      n++;
      if (n > 9999) throw new Error("secuencia-agotada");
      return `q-${fecha}-${String(n).padStart(4, "0")}`;
    };
  }

  /** Drafts that are intact (they verify against the audit key), whatever their state. */
  const intactos = (clave) => listar().filter((x) => x.preparado && preparadoIntacto(x.preparado, clave)).map((x) => x.preparado);

  /** Deletes what expired or was dropped, and returns the count. A file that cannot be read is left alone: nobody knows what it is. */
  function purgar(ahora = new Date()) {
    let n = 0;
    for (const x of listar()) {
      if (!x.preparado || !["caducado", "descartado"].includes(estadoDePreparado(x.preparado, ahora))) continue;
      try { borrar(x.id); n++; } catch { /* best effort: the next read tries again */ }
    }
    return n;
  }

  return { dir: directory(), listar, leer, escribirNueva, reescribir, borrar, secuencia, intactos, purgar };
}
