// La CARPETA DE USO (FIC-38, pieza version-verdad; releases/README.md «Carpeta de uso»): una copia
// fija en la versión registrada, aparte de la carpeta donde se desarrolla. Esta lib sólo MUEVE y
// COMPARA: no instala, no toca el libro, y jamás abre el contenido de lo que muda. Sólo `aLaApp` escribe
// el registro de versión, y únicamente en la copia ya cotejada.
// La fuente de versiones de la carpeta de uso es la de trabajo, por ruta local: sin red.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { leerEstadoVersion } from "./instalar-version.mjs";
import { medirAdelanto } from "./version-adelanto.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { conciliarRegistro, leerPaquete } from "./actualizar-paquete.mjs";
import { compararVersiones } from "./version.mjs";
import { ARCHIVO_PUNTERO, DIARIO_DE_MIGRACION, dirDeGeneracion, leerPuntero, raizHogar } from "./hogar-unidad.mjs";

// Lo que `.gitignore` guarda del hogar: datos crudos, auditoría y respaldos. node_modules, logs y
// los locales de IDE no son del hogar y se regeneran.
export const HOGAR_IGNORADO = Object.freeze(["data", "config", "output", "hogares", "_audit", "backups"]);

// Lo que viaja a la app instalada: `backups/` queda en la carpeta de uso, que sigue siendo del capitán.
export const HOGAR_DE_LA_APP = Object.freeze(["data", "config", "output", "hogares", "_audit"]);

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

/**
 * Cantidad y tamaño por archivo (o lo que mida `medir` sobre su `lstat`), sin abrir el contenido. Un enlace
 * o un archivo que no es regular se rechaza sin nombrarlo: el nombre de un archivo del hogar es privado.
 */
export function inventario(base, medir = (st) => st.size, excluir = () => false) {
  const mapa = new Map();
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      // What is excluded is neither measured nor judged: a link inside a folder that does not travel is no obstacle.
      if (excluir(relative(base, ruta))) continue;
      const st = lstatSync(ruta);
      if (st.isSymbolicLink()) throw falloCarpeta("carpeta-enlace", "Hay un enlace simbólico dentro del hogar: no se muda lo que puede apuntar fuera de la carpeta.");
      if (st.isDirectory()) andar(ruta);
      else if (st.isFile()) mapa.set(relative(base, ruta), medir(st));
      else throw falloCarpeta("carpeta-archivo-especial", "Hay un archivo que no es regular (socket, tubería o dispositivo) dentro del hogar: no se muda.");
    }
  };
  andar(base);
  return mapa;
}

/**
 * Size, permissions and date to the second: what `cpSync` with `preserveTimestamps` must leave unchanged. The date is
 * read at the millisecond the copy gets: with a `filter`, cpSync copies in JavaScript and dates the copy from
 * `Stats.mtime`, a Date rounded to the millisecond, so a file written in a second's last half millisecond is copied
 * into the next second.
 */
export const medirMetadatos = (st) => `${st.size}:${st.mode & 0o7777}:${Math.floor(Math.round(st.mtimeMs) / 1000)}`;

export function compararInventarios(a, b) {
  const dif = [];
  for (const [k, v] of a) if (!b.has(k)) dif.push(`falta ${k}`); else if (b.get(k) !== v) dif.push(`tamaño distinto ${k}`);
  for (const k of b.keys()) if (!a.has(k)) dif.push(`sobra ${k}`);
  return dif;
}

export function exigirAppCerrada(raiz) {
  try {
    const pids = execFileSync("lsof", ["-nP", "-iTCP:8096", "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloCarpeta("carpeta-app-abierta", "Cierra la app local antes de mudar los datos: sh ops/app.sh cerrar.");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1) throw falloCarpeta("carpeta-app-no-verificable", "No se pudo comprobar si la app local está cerrada.");
  }
}

const lstatSuave = (ruta) => { try { return lstatSync(ruta); } catch { return null; } };

/** Copia lo del hogar a la carpeta de uso y compara cantidad y tamaño; no borra nada del origen. */
export function mudarDatos(raiz, destino, { alPublicar } = {}) {
  raiz = realpathSync(raiz);
  destino = realpathSync(destino);
  fueraDe(raiz, destino);
  const actual = registrado(raiz);
  let raizGit;
  try { raizGit = realpathSync(git(destino, "rev-parse", "--show-toplevel")); } catch { raizGit = null; }
  if (raizGit !== destino) throw falloCarpeta("carpeta-no-es-checkout", "El destino no es la raíz de una carpeta de uso: créala con «crear».");
  if (git(destino, "rev-parse", "--verify", "HEAD^{commit}") !== actual.commit) throw falloCarpeta("carpeta-no-esta-en-version", "La carpeta de uso no está en el commit del registro: créala con «crear».");
  const nombres = HOGAR_IGNORADO.filter((n) => existsSync(join(raiz, n)));
  exigirDestinoLibre(destino);
  if (existsSync(join(raiz, ARCHIVO_PUNTERO))) exigirCodigoDelHogar(destino);
  for (const n of nombres) if (lstatSync(join(raiz, n)).isSymbolicLink() || !lstatSync(join(raiz, n)).isDirectory()) throw falloCarpeta("carpeta-dato-inesperado", `${n} no es una carpeta: no lo muevo.`);
  exigirSinMigracionPendiente(raiz);
  exigirAppCerrada(raiz);
  return copiarHogar(raiz, destino, nombres, "carpeta-de-uso.mudar", alPublicar);
}

/** Everything of a household the destination could already hold, not only the folders the source has: a legacy `config/` there would be hidden by the pointer. */
function exigirDestinoLibre(destino) {
  const ocupados = [...HOGAR_IGNORADO, ARCHIVO_PUNTERO, DIARIO_DE_MIGRACION].filter((n) => lstatSuave(join(destino, n)));
  if (ocupados.length) throw falloCarpeta("carpeta-con-datos", `La carpeta de uso ya tiene ${ocupados.join(", ")}: no lo piso.`);
}

/** Code that predates the unit layout would open a copied household as legacy and create an empty ledger beside it. */
function exigirCodigoDelHogar(codigo) {
  if (!existsSync(join(codigo, "scripts", "lib", "hogar-unidad.mjs"))) throw falloCarpeta("carpeta-sin-formato-hogar", "El código del destino no entiende el hogar en unidad: actualiza esa versión antes de copiar.");
}

// A household caught between two layouts has no single copy that is right: finish the migration first.
function exigirSinMigracionPendiente(raiz) {
  if (existsSync(join(raiz, DIARIO_DE_MIGRACION))) throw falloCarpeta("carpeta-migracion-pendiente", "Una migración del hogar quedó a medias: termínala con sh ops/hogar-unidad.sh recuperar antes de mudar.");
}

/** Los candados de escritura del hogar de cada carpeta dada, sin espera: o los toma todos o se niega. */
export function tomarHogar(raices, acto, { restauracion = true } = {}) {
  // The household's files are locked where they live now (its generation, for a unit install); what stays with the
  // installation, in `<raiz>/data`.
  const rutas = raices.flatMap((r) => [
    ...[...ARCHIVOS_RESTAURABLES, "estados_cuenta"].map((f) => join(raizHogar(r), "data", f)),
    // An import into a unit household copies no restore point and makes its own (which takes this lock itself).
    ...[...(restauracion ? ["restauracion"] : []), "version-instalada.json"].map((f) => join(r, "data", f)),
  ]);
  let candado;
  try { candado = tomarCandados(rutas, autorDeEscritura({ acto })); }
  catch (e) { throw e.codigo === "escritura-en-curso" ? falloCarpeta("carpeta-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite.") : e; }
  return { candado, desarmar: liberarAlSalir(candado) };
}

/**
 * Copia cada carpeta de `nombres` a `prep` y la coteja con el origen sin abrir su contenido: mismos archivos,
 * sizes, permissions and dates. Returns how many files and bytes match. `excluir(ruta)` receives the path relative to
 * `raiz` (`data/…`) and leaves out of the copy and of the comparison whatever it says yes to.
 */
export function copiarYCotejar(raiz, prep, nombres, excluir = () => false) {
  const total = { archivos: 0, bytes: 0 };
  for (const n of nombres) {
    const fuera = (r) => excluir(`${n}/${r}`.replace(/\/+$/, ""));
    // With `filter`, cpSync copies in JS and refuses a special file with its own message, which may name it:
    // the source inventory goes FIRST so that refusal is the usual one, without a name.
    inventario(join(raiz, n), undefined, fuera);
    cpSync(join(raiz, n), join(prep, n), { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true,
      filter: (src) => !excluir(relative(raiz, src)) });
    // Los datos del hogar son privados: la carpeta copiada conserva el permiso de la original.
    chmodSync(join(prep, n), lstatSync(join(raiz, n)).mode & 0o777);
    const a = inventario(join(raiz, n), undefined, fuera);
    const dif = compararInventarios(a, inventario(join(prep, n), undefined, fuera));
    const difMeta = compararInventarios(inventario(join(raiz, n), medirMetadatos, fuera), inventario(join(prep, n), medirMetadatos, fuera));
    if (dif.length || difMeta.length) throw falloCarpeta("carpeta-no-coincide", `${n} no coincide con su origen (${Math.max(dif.length, difMeta.length)} diferencias): no la uses.`);
    total.archivos += a.size;
    for (const v of a.values()) total.bytes += v;
  }
  if (existsSync(join(raiz, ARCHIVO_PUNTERO))) {
    // The pointer travels with the generations it names, and only if the copy holds that generation complete.
    copyFileSync(join(raiz, ARCHIVO_PUNTERO), join(prep, ARCHIVO_PUNTERO));
    const id = leerPuntero(prep);
    if (id !== leerPuntero(raiz) || !existsSync(dirDeGeneracion(prep, id)) || readFileSync(join(prep, ARCHIVO_PUNTERO), "utf8") !== readFileSync(join(raiz, ARCHIVO_PUNTERO), "utf8")) {
      throw falloCarpeta("carpeta-no-coincide", "El puntero del hogar no coincide con su origen: no la uses.");
    }
  }
  return total;
}

/**
 * Los candados del hogar quedan tomados durante copia y cotejo; la copia se prepara en una carpeta
 * propia dentro de `destino` y sólo se reclama lo que se verificó.
 */
function copiarHogar(raiz, destino, nombres, acto, alPublicar) {
  // The destination is locked too, so nothing writes a household there between the check and the last rename.
  const { candado, desarmar } = tomarHogar([raiz, destino], acto);
  const prep = mkdtempSync(join(destino, ".finco-mudanza-"));
  const adquiridos = [];
  const total = { archivos: 0, bytes: 0 };
  try {
    exigirDestinoLibre(destino);
    Object.assign(total, copiarYCotejar(raiz, prep, nombres));
    // The pointer goes FIRST: a copy cut short then leaves a pointer whose generation is missing, which the app refuses
    // (`hogar-incompleto`), instead of local data without a pointer, which it would open as a legacy household.
    const publicables = existsSync(join(prep, ARCHIVO_PUNTERO)) ? [ARCHIVO_PUNTERO, ...nombres] : nombres;
    for (const n of publicables) {
      // rename would replace a pointer file or an empty folder that appeared meanwhile.
      if (lstatSuave(join(destino, n))) throw falloCarpeta("carpeta-con-datos", `${n} se ocupó mientras se copiaba: no lo piso.`);
      try { renameSync(join(prep, n), join(destino, n)); } catch { throw falloCarpeta("carpeta-con-datos", `${n} se ocupó mientras se copiaba: no lo piso.`); }
      adquiridos.push(n);
      alPublicar?.(n); // lets a test cut the process between two published names
    }
  } catch (e) {
    // Se devuelve a la preparación lo que ya se publicó: lo que `mudar` no creó jamás se borra.
    for (const n of adquiridos) { try { renameSync(join(destino, n), join(prep, n)); } catch { /* queda donde está */ } }
    throw e;
  } finally {
    rmSync(prep, { recursive: true, force: true });
    desarmar();
    candado.liberar();
  }
  return { carpetas: nombres, ...total };
}

/**
 * Copia el hogar de la carpeta de uso a la carpeta de la app instalada (`FINCO_CARPETA`, `~/finco`) con
 * las reglas de `mudarDatos` y deja `data/version-instalada.json` diciendo la versión del finco.app: el
 * registro se concilia en la copia ya cotejada, antes de publicarla. `origen` es la carpeta de uso: el
 * código que corre es el de la carpeta de desarrollo, que no tiene por qué estar en la versión de aquélla.
 *
 * LA CARPETA DE LA APP APARECE ENTERA O NO APARECE. Se prepara y se coteja al lado (mismo volumen), con
 * permisos 0700, y se publica con UN solo `rename`; por eso el destino debe no existir o estar vacío (si
 * tiene código, libro o cualquier archivo, el primer arranque de la app ya lo usó y se niega). Lo único que
 * esta función borra es su propia preparación: jamás el destino ni lo que haya dentro. Una interrupción
 * deja, a lo más, una carpeta `.finco-mudanza-*` junto al destino, que se quita a mano.
 * `antesDePublicar` existe para que las pruebas simulen un fallo o una muerte en el único instante en que
 * el destino cambia.
 */
export function aLaApp(origen, { destino, paquete, antesDePublicar = () => {} }) {
  let raiz;
  try { raiz = realpathSync(origen); } catch { throw falloCarpeta("carpeta-origen-invalido", "La carpeta de uso no existe."); }
  if (!lstatSync(raiz).isDirectory()) throw falloCarpeta("carpeta-origen-invalido", "La carpeta de uso no es una carpeta.");
  let p;
  try { p = leerPaquete(paquete); } catch { throw falloCarpeta("carpeta-paquete-invalido", "El finco.app no tiene la forma de un paquete de finco: no hay versión a la que conciliar."); }
  let e;
  try { e = leerEstadoVersion(join(raiz, "data")); } catch { e = null; }
  if (!e || e.fase !== "instalada") throw falloCarpeta("carpeta-sin-version", "La carpeta de uso no tiene una versión instalada y completa: termina o deshaz la instalación antes de mudar.");
  if (e.actual.version && compararVersiones(p.version, e.actual.version) < 0) throw falloCarpeta("carpeta-paquete-mas-viejo", `El finco.app (${p.version}) es más viejo que la versión registrada (${e.actual.version}): su código no abriría el libro mudado.`);
  // Lo que no es de la versión (reglas aprendidas en perfiles.json, ediciones) no viaja con el hogar y el
  // primer arranque de la app lo reemplaza por lo del paquete: sin la carpeta exactamente en su versión, no se muda.
  const j = juzgarCarpeta(raiz);
  if (!j.ok) throw falloCarpeta("carpeta-con-cambios", `La carpeta de uso no está exactamente en su versión (${j.texto}): lo que no es de la versión no viaja a la app. Descártalo o súbelo a una versión y repite.`);
  // Una ruta cuyos padres pasan por un enlace puede llevar el hogar adonde la persona no mira.
  const real = rutaReal(destino);
  if (real !== resolve(destino)) throw falloCarpeta("carpeta-enlace", "La carpeta de la app es o cuelga de un enlace simbólico: no se muda a lo que puede apuntar fuera.");
  fueraDe(raiz, real);
  fueraDe(real, raiz);
  exigirSinMigracionPendiente(raiz);
  if (existsSync(join(raiz, ARCHIVO_PUNTERO))) exigirCodigoDelHogar(join(paquete, "Contents", "Resources", "codigo"));
  const nombres = HOGAR_DE_LA_APP.filter((n) => existsSync(join(raiz, n)));
  if (!nombres.includes("data")) throw falloCarpeta("carpeta-sin-datos", "La carpeta de uso no tiene data/: no hay nada que mudar.");
  for (const n of nombres) if (lstatSync(join(raiz, n)).isSymbolicLink() || !lstatSync(join(raiz, n)).isDirectory()) throw falloCarpeta("carpeta-dato-inesperado", `${n} no es una carpeta: no lo muevo.`);
  const vacio = () => !existsSync(real) || (lstatSync(real).isDirectory() && readdirSync(real).length === 0);
  if (!vacio()) throw falloCarpeta("carpeta-con-datos", "La carpeta de la app ya tiene contenido: no la piso. Debe no existir o estar vacía.");
  exigirAppCerrada(raiz);
  mkdirSync(dirname(real), { recursive: true });
  const { candado, desarmar } = tomarHogar([raiz, real], "carpeta-de-uso.a-la-app");
  const prep = mkdtempSync(join(dirname(real), ".finco-mudanza-"));
  try {
    chmodSync(prep, 0o700);
    const total = copiarYCotejar(raiz, prep, nombres);
    let conciliado;
    try { conciliado = conciliarRegistro({ raiz: prep, paquete }); } catch { conciliado = { estado: "ilegible" }; }
    const g = conciliado.estado === "listo" ? leerEstadoVersion(join(prep, "data")) : null;
    if (!g || g.fase !== "instalada" || g.actual.commit !== p.commit) throw falloCarpeta("carpeta-registro-no-conciliado", "El registro de versión no quedó diciendo la del finco.app: no uso la copia.");
    antesDePublicar();
    if (!vacio()) throw falloCarpeta("carpeta-con-datos", "La carpeta de la app se ocupó mientras se copiaba: no la piso.");
    try { renameSync(prep, real); } catch { throw falloCarpeta("carpeta-con-datos", "La carpeta de la app se ocupó mientras se copiaba: no la piso."); }
    return { carpetas: nombres, ...total, destino: real, version: p.version, commit: p.commit, registro: e.actual.commit === p.commit ? "igual" : "conciliado", antes: e.actual.version, sinMudar: HOGAR_IGNORADO.filter((n) => !nombres.includes(n) && existsSync(join(raiz, n))) };
  } finally {
    rmSync(prep, { recursive: true, force: true });
    desarmar();
    candado.liberar();
  }
}
