// Exclusión entre procesos por recurso, compartida por terminal, actos y sus hijos.
// mkdir es atómico. No se roba por edad ni se borra un candado huérfano automáticamente:
// un SIGKILL deja un rechazo explícito hasta que el operador compruebe el proceso y lo
// retire a conciencia con `sh ops/candados.sh limpiar` (sólo huérfanos, con confirmación).
//
// LA RAÍZ ES POR LLAMADA Y TIENE COSTURA. El default real es /tmp (compartido por todos
// los procesos del usuario, Mac y CI Linux: no depende del TMPDIR de cada servicio). Bajo
// `node --test` el default es una raíz POR PROCESO: una corrida de la suite jamás toca ni
// ensucia la raíz real del capitán. `FC_CANDADOS_RAIZ` es la costura explícita (misma
// convención que `FC_REGISTRO_ESCRITURA`): un archivo de prueba que necesita exclusión
// ENTRE procesos (padre y CLI hijo) la fija a un temporal propio y sus hijos la heredan.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync, rmdirSync, rmSync, renameSync, realpathSync } from "node:fs";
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
function vivo(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
function heredados() {
  try { const h = JSON.parse(process.env.FC_CANDADOS_ESCRITURA ?? "[]"); return Array.isArray(h) ? h : []; }
  catch { return []; }
}

/**
 * A writer that resolved a household file's path BEFORE the household became one unit (`hogar-actual` beside `data/`)
 * would write into the old folders again, where nobody reads. It is judged with the lock already held, so the
 * migration cannot change the layout between the judgment and the write. What stays with the installation
 * (`esRetenido`) stays where it is.
 */
function hogarYaMigrado(ruta) {
  const abs = canonica(ruta);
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
  const claves = [...new Set(rutas.filter(Boolean).map(claveDeRecurso))].sort();
  const propios = [];
  const usados = [];
  const liberar = () => {
    for (const d of propios.reverse()) {
      if (leer(d.clave)?.token !== d.token) continue;
      unlinkSync(join(rutaDe(d.clave), "dueno.json"));
      rmdirSync(rutaDe(d.clave));
    }
  };
  const raiz = raizDeCandados();
  mkdirSync(raiz, { recursive: true, mode: 0o700 });
  try {
    for (const clave of claves) {
      const existente = leer(clave);
      const permiso = permisos.find((p) => p.clave === clave && p.token === existente?.token && p.pid === existente?.pid);
      if (permiso && vivo(existente.pid)) { usados.push(permiso); continue; }
      // The lock directory appears already holding its owner file: a process killed between the two would leave a
      // lock with no readable owner, which no tool may retire.
      const d = { clave, token: randomUUID(), pid: process.pid, autor };
      const armado = join(raiz, `.armando-${d.token}`);
      mkdirSync(armado, { mode: 0o700 });
      try { writeFileSync(join(armado, "dueno.json"), JSON.stringify(d), { mode: 0o600, flag: "wx" }); }
      catch (e) { rmSync(armado, { recursive: true, force: true }); throw e; }
      try { renameSync(armado, rutaDe(clave)); }
      catch (e) {
        rmSync(armado, { recursive: true, force: true });
        if (e.code !== "EEXIST" && e.code !== "ENOTEMPTY") throw e;
        const dueno = leer(clave);
        const error = new Error("escritura-en-curso");
        error.codigo = "escritura-en-curso";
        error.autor = dueno?.autor ?? null;
        error.huerfano = !dueno || !vivo(dueno.pid);
        throw error;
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

/**
 * Retira UN candado huérfano, re-verificando el pid JUSTO antes de borrar. Un candado en
 * curso, ausente o sin dueño legible NO se toca: se devuelve el motivo.
 */
export function retirarCandadoHuerfano(clave) {
  if (!/^[a-f0-9]{64}$/.test(clave ?? "")) return { retirado: false, motivo: "clave-invalida" };
  const dueno = leer(clave);
  if (!dueno) return { retirado: false, motivo: "sin-dueno" };
  if (vivo(dueno.pid)) return { retirado: false, motivo: "en-curso" };
  try { unlinkSync(join(rutaDe(clave), "dueno.json")); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  rmdirSync(rutaDe(clave));
  return { retirado: true, dueno };
}
