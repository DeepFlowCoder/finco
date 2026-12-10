// FIC-38 · actualizar-en-app. Lo que la VENTANA de finco lee al abrirse y al elegir «Buscar versión
// nueva»: ¿hay una versión aprobada lista en la fuente local de versiones? Nunca abre una conexión de
// red: la fuente es una CARPETA de esta Mac (la `origin` de la carpeta de uso, `releases/README.md`,
// «Carpeta de uso») o no hay lectura. No instala ni cambia de versión: eso lo hace `ops/version.sh`,
// lanzado por la ventana tras una confirmación. El resultado se deja en `data/version-oferta.json`,
// que «Novedades» sólo LEE (sin git ni red dentro del receptor).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { compararVersiones, partesDeVersion } from "./version.mjs";
import { notasParaPersonas } from "./novedades.mjs";
import { leerEstadoVersion } from "./instalar-version.mjs";
import { archivoSeguro, escribirVerificado } from "./version-restaurar.mjs";

export const ARCHIVO_OFERTA = "version-oferta.json";
export const ESTADOS_OFERTA = Object.freeze(["lista", "al-dia", "fuente-no-local", "sin-fuente", "no-leida", "sin-registro", "a-medias", "sin-consultar"]);
const RE_SHA = /^[a-f0-9]{40}$/;
const RE_VERSION = /^v\d+\.\d+(?:\.\d+)?$/;
const MAX_NOTAS = 64 * 1024;

// `file` es el único protocolo que esta lectura admite: aunque una configuración ajena reescriba la
// `origin` hacia ssh o https, Git se niega antes de abrir un socket.
const ENTORNO_LOCAL = Object.freeze({ GIT_ALLOW_PROTOCOL: "file", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/usr/bin/false", GIT_SSH_COMMAND: "/usr/bin/false" });

function git(cwd, args, { entorno = {}, timeout = 60000 } = {}) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout,
    maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...entorno } }).trim();
}

/** La `origin` de la carpeta de uso, SÓLO si es una carpeta de esta Mac: `{ok, ruta}` o `{ok:false, motivo}`. */
export function fuenteLocal(codigo) {
  let url;
  try { url = git(codigo, ["ls-remote", "--get-url", "origin"], { entorno: ENTORNO_LOCAL }); } catch { return { ok: false, motivo: "sin-fuente" }; }
  if (!url || url === "origin") return { ok: false, motivo: "sin-fuente" };
  let ruta = url;
  const archivo = /^file:\/\/(\/.*)$/.exec(url);
  if (archivo) ruta = decodeURIComponent(archivo[1]);
  // Cualquier esquema (https:, ssh:, git:) y la forma scp (`host:ruta`) son de otra máquina.
  else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(url) || /^[^/]+:/.test(url)) return { ok: false, motivo: "no-local" };
  try {
    ruta = realpathSync(isAbsolute(ruta) ? ruta : resolve(codigo, ruta));
    if (!statSync(ruta).isDirectory()) return { ok: false, motivo: "no-local" };
    git(ruta, ["rev-parse", "--git-dir"]);
  } catch { return { ok: false, motivo: "no-local" }; }
  if (ruta === realpathSync(codigo)) return { ok: false, motivo: "sin-fuente" };
  return { ok: true, ruta };
}

/** Trae a la carpeta de uso la rama principal y las etiquetas de la fuente. No fuerza etiquetas: una que la fuente movió se rechaza. */
function leerFuente(codigo, ruta) {
  git(codigo, ["fetch", "--quiet", "--no-write-fetch-head", ruta, "+refs/heads/main:refs/remotes/origin/main", "refs/tags/*:refs/tags/*"],
    { entorno: ENTORNO_LOCAL, timeout: 120000 });
}

function etiquetas(codigo) {
  const lineas = git(codigo, ["for-each-ref", "--format=%(refname:strip=2) %(objecttype)", "refs/tags"]).split("\n").filter(Boolean);
  const salida = [];
  for (const linea of lineas) {
    const [version, tipo] = linea.split(" ");
    try { partesDeVersion(version); } catch { continue; }
    const commit = git(codigo, ["rev-parse", "--verify", `refs/tags/${version}^{commit}`]);
    if (RE_SHA.test(commit)) salida.push({ version, tipo, commit });
  }
  return salida.sort((a, b) => compararVersiones(b.version, a.version));
}

function esAncestro(codigo, antes, despues) {
  try { execFileSync("git", ["merge-base", "--is-ancestor", antes, despues], { cwd: codigo, stdio: "ignore", timeout: 30000 }); return true; }
  catch (e) { if (e.status === 1) return false; throw e; }
}

/** `version.mjs auditar` sobre el árbol de la etiqueta, en un árbol temporal: la carpeta de uso no se mueve. */
function auditaLaEtiqueta(codigo, { version, commit }) {
  const temporal = mkdtempSync(join(tmpdir(), "fc-oferta-"));
  const arbol = join(temporal, "arbol");
  try {
    git(codigo, ["worktree", "add", "--detach", "--quiet", arbol, commit]);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath, [join(codigo, "scripts/version.mjs"), "auditar", version, "--raiz", arbol],
      { cwd: arbol, stdio: "ignore", timeout: 180000, env });
    return true;
  } catch { return false; }
  finally {
    try { git(codigo, ["worktree", "remove", "--force", arbol]); } catch { /* el temporal se borra abajo */ }
    rmSync(temporal, { recursive: true, force: true });
    try { git(codigo, ["worktree", "prune"]); } catch { /* sólo limpieza */ }
  }
}

/**
 * Lee la fuente y arma la oferta. `codigo` es el checkout que corre (la ruta del módulo, jamás una
 * bandera); `datos` es donde vive el registro. Devuelve el documento que se guarda: siempre un
 * `estado`, jamás una excepción por algo que la persona deba leer.
 */
export function buscarOferta({ codigo, datos = codigo, ahora = new Date() }) {
  const base = { formato: 1, leida_en: ahora.toISOString(), actual: null, estado: "sin-registro", omitidas: [], puede_volver: false };
  let registro;
  try { registro = leerEstadoVersion(join(datos, "data")); } catch { registro = null; }
  if (!registro) return base;
  const actual = { version: registro.actual.version, commit: registro.actual.commit };
  const dicho = { ...base, actual, puede_volver: registro.fase === "instalada" && registro.anterior !== null };
  if (registro.fase !== "instalada") return { ...dicho, estado: "a-medias", puede_volver: false };
  const fuente = fuenteLocal(codigo);
  if (!fuente.ok) return { ...dicho, estado: fuente.motivo === "no-local" ? "fuente-no-local" : "sin-fuente" };
  try { leerFuente(codigo, fuente.ruta); } catch { return { ...dicho, estado: "no-leida" }; }
  const omitidas = [];
  try {
    const principal = git(codigo, ["rev-parse", "--verify", "refs/remotes/origin/main^{commit}"]);
    for (const t of etiquetas(codigo)) {
      if (t.commit === actual.commit || (actual.version && compararVersiones(t.version, actual.version) <= 0)) continue;
      const no = (motivo) => omitidas.push({ version: t.version, motivo });
      if (t.tipo !== "tag") { no("no-anotada"); continue; }
      if (!esAncestro(codigo, t.commit, principal)) { no("fuera-de-main"); continue; }
      // Lo mismo que el motor exige de un tag instalable: herramientas de vuelta y notas dentro.
      let notas;
      try {
        git(codigo, ["cat-file", "-e", `${t.commit}:ops/version.sh`]);
        notas = git(codigo, ["show", `${t.commit}:releases/${t.version}.md`]);
        if (notas.length > MAX_NOTAS) throw new Error("notas-largas");
        notasParaPersonas(notas);
      } catch { no("sin-notas"); continue; }
      if (!auditaLaEtiqueta(codigo, t)) { no("notas-no-pasan-auditoria"); continue; }
      return { ...dicho, estado: "lista", version: t.version, commit: t.commit, notas, omitidas };
    }
  } catch { return { ...dicho, estado: "no-leida" }; }
  return { ...dicho, estado: "al-dia", omitidas };
}

/** Deja la oferta en `data/`: archivo entero y atómico, sin seguir enlaces. */
export function guardarOferta(datos, oferta) {
  const dir = join(datos, "data");
  if (!archivoSeguro(dir, "")) return false;
  archivoSeguro(dir, ARCHIVO_OFERTA);
  const temporal = join(dir, `.oferta-${randomUUID()}`);
  try {
    escribirVerificado(temporal, `${JSON.stringify(oferta, null, 2)}\n`);
    renameSync(temporal, join(dir, ARCHIVO_OFERTA));
  } finally { rmSync(temporal, { force: true }); }
  return true;
}

/**
 * Lo que «Novedades» puede creerle al archivo. `null` si falta, está mal formado o ya no corresponde al
 * registro (cambió la versión instalada por otro camino): una oferta vieja no se muestra.
 */
export function leerOferta(datos) {
  let o;
  try {
    const s = archivoSeguro(join(datos, "data"), ARCHIVO_OFERTA);
    if (!s || !s.isFile() || s.size > 2 * MAX_NOTAS) return null;
    o = JSON.parse(readFileSync(join(datos, "data", ARCHIVO_OFERTA), "utf8"));
  } catch { return null; }
  let registro;
  try { registro = leerEstadoVersion(join(datos, "data")); } catch { return null; }
  if (!registro || o?.formato !== 1 || !ESTADOS_OFERTA.includes(o.estado) || typeof o.puede_volver !== "boolean"
    || !Number.isFinite(Date.parse(o.leida_en)) || !Array.isArray(o.omitidas)
    || o.actual?.commit !== registro.actual.commit || o.actual?.version !== registro.actual.version) return null;
  const omitidas = o.omitidas.filter((x) => RE_VERSION.test(x?.version) && typeof x.motivo === "string").map((x) => ({ version: x.version, motivo: x.motivo }));
  const salida = { estado: o.estado, leida_en: o.leida_en, puede_volver: o.puede_volver && registro.fase === "instalada" && registro.anterior !== null, omitidas };
  if (o.estado !== "lista") return salida;
  try {
    if (!RE_VERSION.test(o.version) || !RE_SHA.test(o.commit)) return null;
    const notas = notasParaPersonas(o.notas);
    if (notas.version !== o.version) return null;
    return { ...salida, version: o.version, notas };
  } catch { return null; }
}
