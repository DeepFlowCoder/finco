// Sólo metadatos Git, receipts/ y releases/. Sin red, ledger ni configuración privada.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { compararVersiones, partesDeVersion, siguienteVersion, leerCabeceraDeVersion, renderNotas } from "./version.mjs";
import { countHits } from "./finance-recognizers.mjs";

function git(raiz, args) {
  try {
    return execFileSync("git", args, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 32 * 1024 * 1024 });
  } catch { throw new Error("git-no-consultable"); }
}

// Mismo nombre que NOMBRE_INICIO de registro-recibos.mjs, que no entra al paquete de uso (como este
// módulo sí): importarlo rompería el instalador (instalador-lista.test.mjs).
const NOMBRE_INICIO = "INICIO";
const esCopia = (raiz) => existsSync(join(raiz, "receipts", "registro", NOMBRE_INICIO));

function existeCommit(raiz, sha) {
  try { execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: raiz, stdio: "ignore" }); return true; } catch { return false; }
}

/**
 * Heredada: la nota que la copia trajo, idéntica a la del commit que añadió INICIO (la exportación), y
 * cuyo commit ella no tiene. Una nota que la copia escribió después (p. ej. regenerada en un PR y
 * fusionada con squash) también cita un commit ausente, pero ésa sigue siendo roja como en el privado.
 */
function esHeredada(raiz, archivo, meta) {
  if (!esCopia(raiz) || existeCommit(raiz, meta.hasta)) return false;
  try {
    const inicio = git(raiz, ["log", "--diff-filter=A", "--format=%H", "--", `receipts/registro/${NOMBRE_INICIO}`]).trim().split("\n").filter(Boolean).at(-1);
    if (!inicio) return false;
    const traida = git(raiz, ["rev-parse", "--verify", `${inicio}:releases/${archivo}`]).trim();
    return traida === execFileSync("git", ["hash-object", join(raiz, "releases", archivo)], { cwd: raiz, encoding: "utf8" }).trim();
  } catch { return false; }
}

/**
 * Las notas que una copia pública heredó. Sólo una copia (con INICIO) las tiene; en el repo privado
 * un commit ausente es rojo, no herencia.
 * @returns {string[]} versiones, de menor a mayor.
 */
function versionesHeredadas(raiz) {
  const dir = join(raiz, "releases");
  if (!esCopia(raiz) || !existsSync(dir)) return [];
  const heredadas = [];
  for (const archivo of readdirSync(dir)) {
    if (!/^v\d+\.\d+(?:\.\d+)?\.md$/.test(archivo)) continue;
    let meta;
    try { meta = leerCabeceraDeVersion(readFileSync(join(dir, archivo), "utf8")); } catch { continue; }
    if (`${meta.version}.md` === archivo && esHeredada(raiz, archivo, meta)) heredadas.push(meta.version);
  }
  return heredadas.sort(compararVersiones);
}

function ancestro(raiz, antes, despues) {
  try { execFileSync("git", ["merge-base", "--is-ancestor", antes, despues], { cwd: raiz, stdio: "ignore" }); return true; }
  catch (e) { if (e.status === 1) return false; throw new Error("git-historia-no-consultable"); }
}

export function cabezaDeVersion(raiz) {
  if (git(raiz, ["rev-parse", "--is-shallow-repository"]).trim() !== "false") throw new Error("historia-incompleta");
  return git(raiz, ["rev-parse", "--verify", "HEAD^{commit}"]).trim();
}

function tagsDeProducto(raiz) {
  return git(raiz, ["for-each-ref", "--format=%(refname:strip=2) %(objecttype)", "refs/tags"])
    .trim().split("\n").filter(Boolean).flatMap((linea) => {
      const [version, tipo] = linea.split(" ");
      if (!/^v\d/.test(version)) return [];
      partesDeVersion(version);
      return [{ version, tipo, commit: git(raiz, ["rev-parse", "--verify", `refs/tags/${version}^{commit}`]).trim() }];
    });
}

function tagsAlcanzables(raiz, hasta) {
  return tagsDeProducto(raiz).filter((t) => ancestro(raiz, t.commit, hasta)).map((t) => {
    if (t.tipo !== "tag") throw new Error("version-sin-tag-anotado");
    return t;
  }).sort((a, b) => compararVersiones(a.version, b.version));
}

export function proximaVersion(raiz, salto = "minor") {
  const tags = tagsAlcanzables(raiz, cabezaDeVersion(raiz)).map((t) => t.version);
  const piso = [...tags, ...versionesHeredadas(raiz)].sort(compararVersiones).at(-1);
  return siguienteVersion(piso, salto);
}

function recibosEn(raiz, commit) {
  if (!commit) return [];
  return git(raiz, ["ls-tree", "-r", "--format=%(objectmode) %(objectname) %(path)", commit, "--", "receipts/"])
    .split("\n").filter((l) => / receipts\/\d{4}-/.test(l)).map((l) => {
      const m = /^(100644|100755) ([a-f0-9]{40}) receipts\/(\d{4}-[a-zA-Z0-9-]+\.md)$/.exec(l);
      if (!m) throw new Error("recibo-ruta-invalida");
      return { archivo: m[3], oid: m[2] };
    });
}

function tramo(raiz, version, hasta) {
  partesDeVersion(version);
  const tags = tagsAlcanzables(raiz, hasta).filter((t) => compararVersiones(t.version, version) < 0);
  // En una copia, la nota heredada más alta por debajo de `version` hace de base si ninguna etiqueta
  // la supera: los recibos de la copia son todos posteriores a ella, así que no hay previos.
  const heredada = versionesHeredadas(raiz).filter((v) => compararVersiones(v, version) < 0).at(-1);
  const baseEtiqueta = tags.at(-1);
  const base = heredada && (!baseEtiqueta || compararVersiones(heredada, baseEtiqueta.version) > 0) ? { version: heredada } : baseEtiqueta;
  const previos = recibosEn(raiz, base?.commit), actuales = recibosEn(raiz, hasta);
  if (previos.some((p) => !actuales.some((a) => a.archivo === p.archivo))) throw new Error("recibo-previo-retirado");
  const recibos = actuales.filter((a) => !previos.some((p) => p.archivo === a.archivo && p.oid === a.oid))
    .map((r) => ({ archivo: r.archivo, texto: git(raiz, ["cat-file", "blob", r.oid]) }));
  return { desde: base?.version ?? "inicio", recibos };
}

export function prepararNotas(raiz, { version = proximaVersion(raiz), fecha }) {
  const hasta = cabezaDeVersion(raiz);
  partesDeVersion(version);
  if (tagsDeProducto(raiz).some((t) => t.version === version)) throw new Error("version-ya-etiquetada");
  const insumos = tramo(raiz, version, hasta);
  const anterior = insumos.desde === "inicio" ? null : insumos.desde;
  const permitidas = ["minor", "parche", "mayor"].map((s) => siguienteVersion(anterior, s));
  if (!permitidas.includes(version)) throw new Error("version-fuera-de-secuencia");
  return renderNotas({ version, hasta, fecha, ...insumos });
}

function mismosRecibos(raiz, a, b) {
  return JSON.stringify(recibosEn(raiz, a)) === JSON.stringify(recibosEn(raiz, b));
}

export function auditarVersiones(raiz, soloVersion) {
  const head = cabezaDeVersion(raiz), tags = tagsDeProducto(raiz);
  const dir = join(raiz, "releases");
  if (existsSync(dir) && (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())) throw new Error("releases-directorio-invalido");
  const archivos = existsSync(dir) ? readdirSync(dir).filter((f) => f !== "README.md") : [];
  const motivos = [], avisos = [];
  let total = 0;
  if (soloVersion) partesDeVersion(soloVersion);
  if (soloVersion && !archivos.includes(`${soloVersion}.md`)) motivos.push("notas-ausentes");
  for (const archivo of archivos) {
    if (soloVersion && archivo !== `${soloVersion}.md`) continue;
    total++;
    try {
      if (!/^v\d+\.\d+(?:\.\d+)?\.md$/.test(archivo) || !lstatSync(join(dir, archivo)).isFile()) throw new Error("notas-archivo-invalido");
      const texto = readFileSync(join(dir, archivo), "utf8");
      if (countHits(texto).total) throw new Error("notas-privacidad");
      const meta = leerCabeceraDeVersion(texto);
      if (`${meta.version}.md` !== archivo) throw new Error("notas-nombre-distinto");
      // Una copia pública nace con las notas de antes de su historia: citan commits que ella no tiene y
      // no hay contra qué juzgarlas. Sólo esas; una nota posterior a la copia con commit ausente es roja.
      if (!soloVersion && !tags.some((t) => t.version === meta.version) && esHeredada(raiz, archivo, meta)) {
        avisos.push("nota-de-antes-de-la-copia");
        continue;
      }
      if (!ancestro(raiz, meta.hasta, head)) throw new Error("notas-commit-ajeno");
      const insumos = tramo(raiz, meta.version, meta.hasta);
      if (insumos.desde !== meta.desde) throw new Error("notas-base-distinta");
      if (renderNotas({ ...meta, ...insumos }) !== texto) throw new Error("notas-cobertura-o-contenido");
      const tag = tags.find((t) => t.version === meta.version);
      if (tag && (tag.tipo !== "tag" || !ancestro(raiz, meta.hasta, tag.commit))) throw new Error("notas-tag-invalido");
      if (tag) {
        let publicadas;
        try { publicadas = git(raiz, ["show", `${tag.commit}:releases/${archivo}`]); }
        catch { throw new Error("tag-sin-notas"); }
        if (publicadas !== texto) throw new Error("notas-distintas-del-tag");
      }
      if (!mismosRecibos(raiz, meta.hasta, tag?.commit ?? head)) {
        // Un PR no puede poner al día un borrador sin tag: el `hasta` que le daría es un commit de su
        // rama, que el squash saca de la historia de main. El recibo nuevo deja el borrador como
        // aviso; sólo es rojo al preguntar por ESA versión, que ya no se puede etiquetar en HEAD.
        if (tag || soloVersion) throw new Error("notas-desactualizadas");
        avisos.push("borrador-desactualizado");
      }
    } catch (e) {
      // Sólo categorías controladas; jamás el texto de un recibo o una nota inválida.
      motivos.push(e.code ? "notas-no-consultables" : e.message);
    }
  }
  for (const t of tagsAlcanzables(raiz, head)) {
    if ((!soloVersion || soloVersion === t.version) && !archivos.includes(`${t.version}.md`)) motivos.push("tag-sin-notas");
  }
  return { ok: motivos.length === 0, total, motivos, avisos };
}
