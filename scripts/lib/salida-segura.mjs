// salida-segura — escribir un archivo con cifras REALES sin que pueda acabar en un commit. IMPURO.
//
// El JUICIO es `permisoDeSalida` (`puente-beancount.mjs`, PURO): una sola política de «dónde se
// puede escribir algo clase raw-data». Esto es el I/O que lo alimenta y lo cumple, en las tres
// capas que el recibo 0156 midió (AGENTS.md, «El PUENTE a beancount»):
//   (1) una HOJA que es enlace se niega por su nombre (`salida-es-symlink`) — seguirla sería
//       juzgar una ruta y escribir en otra;
//   (2) la decisión corre sobre la ruta REALPATH-EADA, así que un directorio enlazado a territorio
//       trackeado se juzga por donde apunta (`salida-rastreable`);
//   (3) la escritura abre con `O_NOFOLLOW`, que cierra la ventana entre decidir y escribir, y se
//       COMPRUEBA DESPUÉS que el archivo quedó donde se juzgó (`salida-se-movio`).
// Una negativa no deja rastro: se decide ANTES de crear un solo directorio.
//
// HUECO DECLARADO: `exportar-beancount.mjs` conserva su propia copia de este I/O (su falsador,
// `falsar-puente-beancount.sh`, sabotea esas líneas por su texto). El JUICIO ya es uno; mudar su
// plomería acá es un acto aparte, con su falsador actualizado en el mismo commit.

import { execFileSync } from "node:child_process";
import { closeSync, constants, fchmodSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { permisoDeSalida } from "./puente-beancount.mjs";

/** ¿La hoja es un symlink? `false` si no existe (el caso normal); `null` si no se pudo mirar. */
function hojaSymlink(p) {
  try { return lstatSync(p).isSymbolicLink(); }
  catch (e) { return e?.code === "ENOENT" ? false : null; }
}

/** La ruta REAL: el ancestro más profundo que existe, resuelto, más lo que falta. */
export function resolverRuta(p) {
  const pendientes = [];
  let actual = p;
  for (;;) {
    try { return join(realpathSync(actual), ...pendientes); }
    catch {
      const padre = dirname(actual);
      if (padre === actual) return null;
      pendientes.unshift(basename(actual));
      actual = padre;
    }
  }
}

/**
 * ¿Se puede escribir en `ruta`? Mide lo que `permisoDeSalida` necesita (git y disco) y le pregunta.
 * `raiz` es el directorio desde el que se consulta git (el árbol del código).
 */
export function juzgarSalida(ruta, raiz) {
  const pedida = resolve(ruta);
  const git = (...a) => { try { return execFileSync("git", a, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
  const raizGit = git("rev-parse", "--show-toplevel");
  const esSymlink = hojaSymlink(pedida);
  const rutaResuelta = resolverRuta(pedida);
  // `check-ignore` sale 0 si está ignorada, 1 si no; cualquier otra cosa es NO MEDIBLE (ciego ≠ verde).
  let ignorada = null;
  if (raizGit && rutaResuelta) {
    try { execFileSync("git", ["check-ignore", "-q", rutaResuelta], { cwd: raiz, stdio: "ignore" }); ignorada = true; }
    catch (e) { ignorada = e?.status === 1 ? false : null; }
  }
  return { ...permisoDeSalida({ rutaResuelta, raizGit, ignoradaPorGit: ignorada, hojaEsSymlink: esSymlink }), rutaResuelta };
}

/**
 * Escribe `texto` en `ruta` SÓLO si `juzgarSalida` lo permite. Devuelve `{ok:true, ruta}` o
 * `{ok:false, motivo}`; con `ok:false` no quedó ni un byte (ni un directorio creado, salvo en
 * `escritura-no-segura`/`salida-se-movio`, donde el directorio ya se había juzgado bueno).
 */
export function escribirSalidaSegura(ruta, texto, { raiz }) {
  const juicio = juzgarSalida(ruta, raiz);
  if (!juicio.ok) return { ok: false, motivo: juicio.motivo };
  const destino = juicio.rutaResuelta;
  mkdirSync(dirname(destino), { recursive: true });
  let fd;
  try {
    fd = openSync(destino, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
    fchmodSync(fd, 0o600);
    writeSync(fd, texto);
  } catch (e) {
    return { ok: false, motivo: "escritura-no-segura", codigo: e?.code ?? "desconocido" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  if (resolverRuta(destino) !== destino) {
    try { unlinkSync(destino); } catch { /* ya no está donde se creyó */ }
    return { ok: false, motivo: "salida-se-movio" };
  }
  return { ok: true, ruta: destino };
}
