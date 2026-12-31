// Exclusión entre procesos por recurso, compartida por terminal, actos y sus hijos.
// A lock directory is built under a private name with its owner file inside and claimed with one rename, so
// it never exists without its owner. No lock is stolen by age: a SIGKILL leaves an explicit refusal until the
// operator checks the process and retires it with `sh ops/candados.sh limpiar` (orphans only, with confirmation).
// The only automatic retirement is the household migration's own: `recuperarHogar` retires dead locks that
// declare the `hogar.migrar` act, by owner token, so the next opening can finish what a killed migrator began.
//
// LA RAÍZ ES POR LLAMADA Y TIENE COSTURA. El default real es /tmp (compartido por todos
// los procesos del usuario, Mac y CI Linux: no depende del TMPDIR de cada servicio). Bajo
// `node --test` el default es una raíz POR PROCESO: una corrida de la suite jamás toca ni
// ensucia la raíz real del capitán. `FC_CANDADOS_RAIZ` es la costura explícita (misma
// convención que `FC_REGISTRO_ESCRITURA`): un archivo de prueba que necesita exclusión
// ENTRE procesos (padre y CLI hijo) la fija a un temporal propio y sus hijos la heredan.
import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, rmSync, renameSync, realpathSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, basename, resolve, join, relative } from "node:path";
import { esRetenido } from "./hogar-retenido.mjs";

function canonica(ruta) {
  try { return realpathSync(ruta); }
  catch (e) {
    if (e.code !== "ENOENT") throw e;
    const absoluta = resolve(ruta);
    const padre = dirname(absoluta);
    return padre === absoluta ? absoluta : join(canonica(padre), basename(absoluta));
  }
}

export const claveDeRecurso = (ruta) => createHash("sha256").update(canonica(ruta)).digest("hex");

export function raizDeCandados() {
  if (process.env.FC_CANDADOS_RAIZ) return process.env.FC_CANDADOS_RAIZ;
  if (process.env.NODE_TEST_CONTEXT) return join(tmpdir(), `finco-candados-prueba-${process.pid}`);
  return join("/tmp", `finco-candados-${process.getuid?.() ?? "local"}`);
}
const rutaDe = (clave) => join(raizDeCandados(), clave);
export const rutaDelCandado = (ruta) => rutaDe(claveDeRecurso(ruta));
function leer(clave) {
  try { return JSON.parse(readFileSync(join(rutaDe(clave), "dueno.json"), "utf8")); }
  catch { return null; }
}
/**
 * The owner of a lock a claim found taken: null while that lock stands with no readable owner, undefined once it is gone.
 * Its holder may release it between the claim and the read, so a missing owner counts only while the lock dir opened
 * first still stands there. The open descriptor keeps that dir's inode from being handed to a newer lock dir.
 */
function duenoDelTomado(clave) {
  let fd;
  try { fd = openSync(rutaDe(clave), "r"); } catch (e) { return e.code === "ENOENT" ? undefined : null; }
  try {
    const dueno = leer(clave);
    if (dueno) return dueno;
    const ahora = lstatSync(rutaDe(clave), { bigint: true, throwIfNoEntry: false });
    const abierto = fstatSync(fd, { bigint: true });
    return ahora?.ino === abierto.ino && ahora.dev === abierto.dev ? null : undefined;
  } finally { closeSync(fd); }
}
function vivo(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
function heredados() {
  try { const h = JSON.parse(process.env.FC_CANDADOS_ESCRITURA ?? "[]"); return Array.isArray(h) ? h : []; }
  catch { return []; }
}

const ID_GENERACION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The installation that owns a household path (`<raiz>/{data,config,output}/…` or inside one of its generations), or null. */
export function raizDeInstalacion(ruta) {
  const abs = canonica(ruta);
  for (let d = dirname(abs); dirname(d) !== d; d = dirname(d)) {
    if (!["data", "config", "output"].includes(basename(d))) continue;
    const base = dirname(d);
    const generacion = basename(dirname(base)) === "hogares" && ID_GENERACION.test(basename(base));
    return generacion ? dirname(dirname(base)) : base;
  }
  return null;
}

/** The installation whose household `ruta` belongs to; null for what stays with the installation (`esRetenido`) or lies outside. */
function raizDelHogarEscrito(ruta) {
  const raiz = raizDeInstalacion(ruta);
  if (raiz === null) return null;
  const abs = canonica(ruta);
  const dentroDeGeneracion = abs.startsWith(join(raiz, "hogares") + "/");
  const rel = dentroDeGeneracion ? abs.split("/").slice(raiz.split("/").length + 2).join("/") : relative(raiz, abs).split(/[\\/]/).join("/");
  return esRetenido(rel) ? null : raiz;
}

/**
 * The ONE resource every writer of a household file and the migration both lock, so a move can never start while a
 * write is in flight nor a write start while a move is. A file name inside the household cannot stand for it: the
 * set of producers is open.
 */
export const recursoDelHogar = (raiz) => join(raiz, "hogar-actual");

/**
 * A writer that resolved a household file's path BEFORE the household became one unit (`hogar-actual` beside `data/`)
 * would write into the old folders again, where nobody reads. It is judged with the lock already held, so the
 * migration cannot change the layout between the judgment and the write. What stays with the installation
 * (`esRetenido`) stays where it is.
 */
function hogarYaMigrado(ruta) {
  const abs = canonica(ruta);
  const partes = abs.split("/");
  // A generation that the pointer no longer names was replaced by an import: a writer that kept its path writes where nobody reads.
  const g = partes.findLastIndex((p, k) => p === "hogares" && ID_GENERACION.test(partes[k + 1] ?? "") && ["data", "config", "output"].includes(partes[k + 2] ?? ""));
  if (g >= 0) {
    try { return readFileSync(join(partes.slice(0, g).join("/"), "hogar-actual"), "utf8").trim() !== partes[g + 1]; } catch { return false; }
  }
  for (let d = dirname(abs); dirname(d) !== d; d = dirname(d)) {
    if (!["data", "config", "output"].includes(basename(d))) continue;
    const raiz = dirname(d);
    if (!existsSync(join(raiz, "hogar-actual"))) continue;
    if (!esRetenido(relative(raiz, abs).split(/[\\/]/).join("/"))) return true;
  }
  return false;
}

/**
 * No waiting: it takes ALL the resources or releases what it took and refuses. `sinVerificarHogar` is the migration's:
 * it locks the old paths precisely to move them.
 */
export function tomarCandados(rutas, autor, permisos = heredados(), { sinVerificarHogar = false } = {}) {
  const delHogar = sinVerificarHogar ? [] : [...new Set(rutas.filter(Boolean).map(raizDelHogarEscrito).filter(Boolean))].map(recursoDelHogar);
  const claves = [...new Set([...rutas.filter(Boolean), ...delHogar].map(claveDeRecurso))].sort();
  const delHogarClaves = new Set(delHogar.map(claveDeRecurso));
  const propios = [];
  const usados = [];
  // A second release would take out whatever claim followed this one at the path: it does nothing once every claim is out. A failure
  // on one claim never leaves the following ones taken: each is tried, the ones that failed stay (by token) for the next call, and
  // the first error is thrown after the last attempt.
  let liberado = false;
  const liberar = () => {
    if (liberado) return;
    let primero = null;
    for (const d of [...propios].reverse()) {
      try {
        if (d.temporal) rmSync(d.temporal, { recursive: true, force: true });
        else if (!retirarDir(d.clave, d.token)) rmSync(apartadoDe(d.token), { recursive: true, force: true });
        propios.splice(propios.indexOf(d), 1);
      } catch (e) { if (e.retirado) d.temporal = e.retirado; primero ??= e; }
    }
    if (primero) throw primero;
    liberado = true;
  };
  const raiz = raizDeCandados();
  mkdirSync(raiz, { recursive: true, mode: 0o700 });
  try {
    for (const clave of claves) {
      const existente = leer(clave);
      // The household resource is reentrant for its own process: a writer inside another writer must not refuse itself.
      if (delHogarClaves.has(clave) && existente?.pid === process.pid && vivo(existente.pid)) continue;
      const permiso = permisos.find((p) => p.clave === clave && p.token === existente?.token && p.pid === existente?.pid);
      if (permiso && vivo(existente.pid)) { usados.push(permiso); continue; }
      // The lock directory appears already holding its owner file: a process killed between the two would leave a
      // lock with no readable owner, which no tool may retire.
      const d = { clave, token: randomUUID(), pid: process.pid, autor };
      const armado = join(raiz, `.armando-${d.token}`);
      mkdirSync(armado, { mode: 0o700 });
      try { writeFileSync(join(armado, "dueno.json"), JSON.stringify(d), { mode: 0o600, flag: "wx" }); }
      catch (e) { rmSync(armado, { recursive: true, force: true }); throw e; }
      // rename replaces an EMPTY directory, so the claim looks first: a lock dir that exists, with or without a
      // readable owner, is someone's. Lock dirs are never visible empty (see `retirarDir`).
      for (;;) {
        if (!existsSync(rutaDe(clave))) {
          try { renameSync(armado, rutaDe(clave)); break; }
          catch (e) { if (e.code !== "EEXIST" && e.code !== "ENOTEMPTY") { rmSync(armado, { recursive: true, force: true }); throw e; } }
        }
        // Its holder can release it while the claim looks: a lock gone by then is free and is claimed again.
        const dueno = duenoDelTomado(clave);
        if (dueno === undefined) continue;
        const huerfano = !dueno || !vivo(dueno.pid);
        // An owner found dead may have released just before it died: only the same claim still standing is an orphan.
        if (huerfano && dueno) {
          const otraVez = duenoDelTomado(clave);
          if (otraVez === undefined || otraVez?.token !== dueno.token) continue;
        }
        rmSync(armado, { recursive: true, force: true });
        throw Object.assign(new Error("escritura-en-curso"), { codigo: "escritura-en-curso", autor: dueno?.autor ?? null, huerfano });
      }
      propios.push(d);
      usados.push(d);
    }
    if (!sinVerificarHogar) {
      const migrada = rutas.filter(Boolean).find(hogarYaMigrado);
      if (migrada) throw Object.assign(new Error("hogar-migrado"), { codigo: "hogar-migrado" });
    }
    return { claves, permisos: usados, liberar };
  } catch (e) { liberar(); throw e; }
}

/**
 * Mantiene la liberación viva en TODA salida del proceso: `process.exit` directo desde
 * cualquier helper (cuyo camino no pasa por el finally de quien tomó) y SIGINT/SIGTERM,
 * que conservan su código de salida. Una señal llegada durante una llamada síncrona se
 * atiende al volver al bucle de eventos; SIGKILL sigue dejando huérfano A PROPÓSITO
 * (falla cerrado) y ese lo recoge `sh ops/candados.sh limpiar`. Devuelve el desarme.
 */
export function liberarAlSalir(candado) {
  const alSalir = () => candado.liberar();
  process.on("exit", alSalir);
  const senales = [["SIGINT", 130], ["SIGTERM", 143]].map(([senal, codigo]) => {
    const manejador = () => process.exit(codigo);
    process.once(senal, manejador);
    return [senal, manejador];
  });
  return () => {
    process.removeListener("exit", alSalir);
    for (const [senal, manejador] of senales) process.removeListener(senal, manejador);
  };
}

/**
 * Inventario de la raíz, SÓLO LECTURA: una fila por candado con su dueño declarado y si
 * el proceso dueño vive. Tres estados: en curso (pid vivo), huérfano (dueño declarado con
 * pid muerto — el ÚNICO retirable) y sin dueño legible (jamás se retira por herramienta).
 */
export function inventarioDeCandados() {
  let nombres;
  try { nombres = readdirSync(raizDeCandados()); }
  catch (e) { if (e.code === "ENOENT") return []; throw e; }
  return nombres.filter((n) => /^[a-f0-9]{64}$/.test(n)).sort().map((clave) => {
    const dueno = leer(clave);
    const estado = !dueno ? "sin-dueno" : vivo(dueno.pid) ? "en-curso" : "huerfano";
    return { clave, dueno, estado };
  });
}

const apartadoDe = (token) => join(raizDeCandados(), `.apartado-${token}`);

/**
 * Moves the lock dir at the path out of the lock root and deletes it when it is the claim `token`'s, without ever
 * leaving it visible but empty. A lock dir out of the path frees it for any claim, so one taken out that is somebody
 * else's could not always go back. The caller makes sure the lock dir at the path is that claim's and that nobody else
 * moves it before this rename: either it is the live holder releasing its own lock, or a retirer that holds the lock's
 * retirement turn and saw the owner dead before reading it again (see `retirarCandadoHuerfano`).
 */
function retirarDir(clave, token) {
  const fuera = join(raizDeCandados(), `.retirando-${randomUUID()}`);
  try { renameSync(rutaDe(clave), fuera); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  let dueno = null;
  try { dueno = JSON.parse(readFileSync(join(fuera, "dueno.json"), "utf8")); } catch { /* unreadable owner */ }
  if (dueno?.token !== token) {
    // Only a remover that breaks the rule above, such as an older copy of this file still running, gets here. A claim
    // may hold the path by now: the lock dir taken out is set aside for its holder's release to remove, because
    // deleting it would leave that holder believing it holds a lock no claim can see.
    try { renameSync(fuera, rutaDe(clave)); } catch { if (dueno?.token) renameSync(fuera, apartadoDe(dueno.token)); }
    return null;
  }
  // The claim is already out of its name: a failure here leaves only the claim's own leftover, which the error names so a retry
  // deletes that folder and never moves whatever claim holds the path by then.
  try { rmSync(fuera, { recursive: true, force: true }); } catch (e) { throw Object.assign(e, { retirado: fuera }); }
  return dueno;
}

/**
 * Retires ONE orphaned lock, checking its owner's pid again JUST before it deletes it. A lock in progress, absent or
 * with no readable owner is NOT touched: the reason is returned. With `token`, only the lock owned by that
 * very claim goes: a lock that replaced the one the caller inspected stays. Retirers of one lock take turns: two that
 * saw the same orphan would otherwise both move the lock dir, and the later one would take out the claim that
 * followed the orphan. The turn is an ordinary lock: a retirer killed during its turn leaves an orphan with the act
 * `candados.retirar`, which `limpiar` retires like any other.
 */
export function retirarCandadoHuerfano(clave, token) {
  if (!/^[a-f0-9]{64}$/.test(clave ?? "")) return { retirado: false, motivo: "clave-invalida" };
  const dueno = leer(clave);
  if (!dueno) return { retirado: false, motivo: "sin-dueno" };
  if (vivo(dueno.pid)) return { retirado: false, motivo: "en-curso" };
  if (token !== undefined && dueno.token !== token) return { retirado: false, motivo: "otro-dueno" };
  let turno;
  try { turno = tomarCandados([join(raizDeCandados(), `.retiro-${clave}`)], { acto: "candados.retirar" }, [], { sinVerificarHogar: true }); }
  catch (e) { if (e.codigo === "escritura-en-curso") return { retirado: false, motivo: "en-retiro" }; throw e; }
  try {
    // The owner was dead before this second look, so the lock it finds can no longer be released by its holder.
    const otraVez = leer(clave);
    if (otraVez?.token !== dueno.token || vivo(otraVez.pid)) return { retirado: false, motivo: "cambio" };
    return retirarDir(clave, dueno.token) ? { retirado: true, dueno } : { retirado: false, motivo: "cambio" };
  } finally { turno.liberar(); }
}
