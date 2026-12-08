// La CARPETA DE USO (FIC-38, pieza version-verdad; releases/README.md «Carpeta de uso»): una copia
// fija en la versión registrada, aparte de la carpeta donde se desarrolla. Esta lib sólo MUEVE y
// COMPARA: no instala, no toca el libro ni el registro, y jamás abre el contenido de lo que muda.
// La fuente de versiones de la carpeta de uso es la de trabajo, por ruta local: sin red.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { leerEstadoVersion } from "./instalar-version.mjs";
import { medirAdelanto } from "./version-adelanto.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";

// Lo que `.gitignore` guarda del hogar: datos crudos, auditoría y respaldos. node_modules, logs y
// los locales de IDE no son del hogar y se regeneran.
export const HOGAR_IGNORADO = Object.freeze(["data", "config", "output", "_audit", "backups"]);

export const falloCarpeta = (codigo, texto) => Object.assign(new Error(texto), { codigo });

function git(cwd, ...args) {
  try { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120000 }).trim(); }
  catch { throw falloCarpeta("carpeta-git-fallo", "Git no pudo completar la operación."); }
}

/** ¿Esta carpeta corre EXACTAMENTE la versión instalada que dice el registro? `{ok, motivo, texto}`. */
export function juzgarCarpeta(raiz) {
  const no = (motivo, texto) => ({ ok: false, motivo, texto });
  let e;
  try { e = leerEstadoVersion(join(raiz, "data")); } catch { return no("ilegible", "el registro de la versión instalada no se puede leer"); }
  if (!e) return no("sin-registro", "no hay registro de una versión instalada");
  if (e.fase !== "instalada") return no("a-medias", "una instalación quedó a medias");
  const nombre = e.actual.version ?? "un código sin etiqueta";
  const a = medirAdelanto({ codigo: raiz });
  if (a.head === null) return no("sin-comparar", "no se pudo comparar el código con el registro");
  if (a.cambios === null) return no("distinto", `el código no coincide con ${nombre}, el que dice el registro`);
  if (a.cambios > 0) return no("adelantada", `el código lleva ${a.cambios === 1 ? "1 cambio" : `${a.cambios} cambios`}${a.sucio ? " y ediciones sin guardar" : ""} después de ${nombre}`);
  if (a.sucio) return no("editada", `el código tiene ediciones sin guardar sobre ${nombre}`);
  return { ok: true, motivo: "en-version", texto: `la carpeta está en ${nombre}` };
}

function registrado(raiz) {
  let e;
  try { e = leerEstadoVersion(join(raiz, "data")); } catch { e = null; }
  if (!e || e.fase !== "instalada") throw falloCarpeta("carpeta-sin-version", "La carpeta de trabajo no tiene una versión instalada y completa: no hay versión a la que fijar la carpeta de uso.");
  return e.actual;
}

/** La ruta real de un destino que puede no existir aún: se resuelve el ancestro que existe, así un padre enlazado no engaña. */
function rutaReal(destino) {
  const resto = [];
  let base = resolve(destino);
  while (!existsSync(base)) { resto.unshift(base.slice(dirname(base).length + 1)); base = dirname(base); }
  return join(realpathSync(base), ...resto);
}

function fueraDe(raiz, ruta) {
  if (ruta === raiz || ruta.startsWith(raiz + sep)) throw falloCarpeta("carpeta-dentro-del-repo", "La carpeta de uso no puede ser ni estar dentro de la de trabajo.");
}

/**
 * Clona la carpeta de trabajo por ruta local y la deja fija (sin rama) en el commit del registro. Se
 * prepara y verifica en una carpeta propia junto al destino y se reclama con un `rename`, que no
 * sobrescribe un destino con contenido: lo único que se borra es lo que este comando creó.
 */
export function crearCarpeta(raiz, destino) {
  raiz = realpathSync(raiz);
  const actual = registrado(raiz);
  const real = rutaReal(destino);
  fueraDe(raiz, real);
  if (existsSync(real) && (lstatSync(real).isSymbolicLink() || !lstatSync(real).isDirectory() || readdirSync(real).length > 0)) throw falloCarpeta("carpeta-ocupada", "Ya hay algo en ese destino: no lo toco.");
  git(raiz, "cat-file", "-e", `${actual.commit}^{commit}`);
  mkdirSync(dirname(real), { recursive: true });
  const prep = mkdtempSync(join(dirname(real), ".finco-crear-"));
  try {
    const clon = join(prep, "uso");
    // Sin enlaces duros: la carpeta de uso no comparte objetos con la de trabajo.
    git(raiz, "clone", "--quiet", "--no-hardlinks", "--no-checkout", raiz, clon);
    git(clon, "checkout", "--quiet", "--detach", actual.commit);
    if (git(clon, "rev-parse", "--verify", "HEAD^{commit}") !== actual.commit) throw falloCarpeta("carpeta-no-verificada", "La carpeta nueva no quedó en el commit del registro.");
    if (git(clon, "status", "--porcelain", "--untracked-files=all")) throw falloCarpeta("carpeta-no-verificada", "La carpeta nueva quedó con cambios.");
    try { renameSync(clon, real); } catch { throw falloCarpeta("carpeta-ocupada", "El destino se ocupó mientras se preparaba: no lo toco."); }
  } finally { rmSync(prep, { recursive: true, force: true }); }
  return { version: actual.version, commit: actual.commit, destino: real };
}

/** Cantidad y tamaño por archivo, sólo con `lstat`: el contenido no se abre. Un enlace se rechaza: podría apuntar al origen. */
export function inventario(base) {
  const mapa = new Map();
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      if (e.isSymbolicLink()) throw falloCarpeta("carpeta-enlace", `${relative(base, ruta)} es un enlace: no se muda lo que puede apuntar fuera de la carpeta.`);
      if (e.isDirectory()) andar(ruta);
      else mapa.set(relative(base, ruta), lstatSync(ruta).size);
    }
  };
  andar(base);
  return mapa;
}

export function compararInventarios(a, b) {
  const dif = [];
  for (const [k, v] of a) if (!b.has(k)) dif.push(`falta ${k}`); else if (b.get(k) !== v) dif.push(`tamaño distinto ${k}`);
  for (const k of b.keys()) if (!a.has(k)) dif.push(`sobra ${k}`);
  return dif;
}

function exigirAppCerrada(raiz) {
  try {
    const pids = execFileSync("lsof", ["-nP", "-iTCP:8096", "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloCarpeta("carpeta-app-abierta", "Cierra la app local antes de mudar los datos: sh ops/app.sh cerrar.");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1) throw falloCarpeta("carpeta-app-no-verificable", "No se pudo comprobar si la app local está cerrada.");
  }
}

/**
 * Copia lo del hogar a la carpeta de uso y compara cantidad y tamaño; no borra nada del origen. Los
 * escritores del hogar quedan pausados (los mismos candados que `cambiarVersion`) durante copia y
 * cotejo, y la copia se prepara en una carpeta propia: sólo se reclama lo que se verificó.
 */
export function mudarDatos(raiz, destino) {
  raiz = realpathSync(raiz);
  destino = realpathSync(destino);
  fueraDe(raiz, destino);
  const actual = registrado(raiz);
  let raizGit;
  try { raizGit = realpathSync(git(destino, "rev-parse", "--show-toplevel")); } catch { raizGit = null; }
  if (raizGit !== destino) throw falloCarpeta("carpeta-no-es-checkout", "El destino no es la raíz de una carpeta de uso: créala con «crear».");
  if (git(destino, "rev-parse", "--verify", "HEAD^{commit}") !== actual.commit) throw falloCarpeta("carpeta-no-esta-en-version", "La carpeta de uso no está en el commit del registro: créala con «crear».");
  const nombres = HOGAR_IGNORADO.filter((n) => existsSync(join(raiz, n)));
  const ocupados = nombres.filter((n) => existsSync(join(destino, n)));
  if (ocupados.length) throw falloCarpeta("carpeta-con-datos", `La carpeta de uso ya tiene ${ocupados.join(", ")}: no lo piso.`);
  for (const n of nombres) if (lstatSync(join(raiz, n)).isSymbolicLink() || !lstatSync(join(raiz, n)).isDirectory()) throw falloCarpeta("carpeta-dato-inesperado", `${n} no es una carpeta: no lo muevo.`);
  exigirAppCerrada(raiz);
  const datos = join(raiz, "data");
  let candado;
  try {
    candado = tomarCandados([...ARCHIVOS_RESTAURABLES, "estados_cuenta", "restauracion", "version-instalada.json"].map((r) => join(datos, r)), autorDeEscritura({ acto: "carpeta-de-uso.mudar" }));
  } catch (e) {
    throw e.codigo === "escritura-en-curso" ? falloCarpeta("carpeta-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite.") : e;
  }
  const desarmar = liberarAlSalir(candado);
  const prep = mkdtempSync(join(destino, ".finco-mudanza-"));
  const adquiridos = [];
  const total = { archivos: 0, bytes: 0 };
  try {
    for (const n of nombres) {
      cpSync(join(raiz, n), join(prep, n), { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
      // Los datos del hogar son privados: la carpeta copiada conserva el permiso de la original.
      chmodSync(join(prep, n), lstatSync(join(raiz, n)).mode & 0o777);
      const a = inventario(join(raiz, n)), b = inventario(join(prep, n));
      const dif = compararInventarios(a, b);
      if (dif.length) throw falloCarpeta("carpeta-no-coincide", `${n} no coincide en cantidad y tamaño (${dif.length} diferencias): no la uses.`);
      total.archivos += a.size;
      for (const v of a.values()) total.bytes += v;
    }
    for (const n of nombres) {
      try { renameSync(join(prep, n), join(destino, n)); } catch { throw falloCarpeta("carpeta-con-datos", `${n} se ocupó mientras se copiaba: no lo piso.`); }
      adquiridos.push(n);
    }
  } catch (e) {
    for (const n of adquiridos) rmSync(join(destino, n), { recursive: true, force: true });
    throw e;
  } finally {
    rmSync(prep, { recursive: true, force: true });
    desarmar();
    candado.liberar();
  }
  return { carpetas: nombres, ...total };
}
