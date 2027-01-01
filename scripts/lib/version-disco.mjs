// Sólo metadatos Git, receipts/ y releases/. Sin red, ledger ni configuración privada.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { compararVersiones, partesDeVersion, siguienteVersion, leerCabeceraDeVersion, renderNotas, conCuenta, saltoDeCambios, tipoDeAsunto, validarLinea, MAYORES_APROBADAS } from "./version.mjs";
import { countHits } from "./finance-recognizers.mjs";
import { parseReceipt } from "./self-audit.mjs";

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

// `merge-base --is-ancestor` fails (exit 128, not 1) on a commit the store lacks: check it exists first.
const inHistory = (raiz, sha, head) => existeCommit(raiz, sha) && ancestro(raiz, sha, head);

/**
 * Inherited: the note the copy brought, identical to the one in the commit that added INICIO (the export),
 * whose commit is not in the history of HEAD. A folder that also fetched the origin may hold that commit
 * in its store; the note is still inherited. A note the copy wrote later (e.g. regenerated in a PR and
 * squash-merged) also cites a commit outside HEAD, but that one stays red as in the origin.
 */
function esHeredada(raiz, archivo, meta, head) {
  if (!esCopia(raiz) || inHistory(raiz, meta.hasta, head)) return false;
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
function versionesHeredadas(raiz, head) {
  const dir = join(raiz, "releases");
  if (!esCopia(raiz) || !existsSync(dir)) return [];
  const heredadas = [];
  for (const archivo of readdirSync(dir)) {
    if (!/^v\d+\.\d+(?:\.\d+)?\.md$/.test(archivo)) continue;
    let meta;
    try { meta = leerCabeceraDeVersion(readFileSync(join(dir, archivo), "utf8")); } catch { continue; }
    if (`${meta.version}.md` === archivo && esHeredada(raiz, archivo, meta, head)) heredadas.push(meta.version);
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

/** The commit a public copy was born at: what happened before it is not this copy's to account for. */
function inicioDeCopia(raiz) {
  if (!esCopia(raiz)) return null;
  try { return git(raiz, ["log", "--diff-filter=A", "--format=%H", "--", `receipts/registro/${NOMBRE_INICIO}`]).trim().split("\n").filter(Boolean).at(-1) ?? null; } catch { return null; }
}

/** Commits of the range, newest first: no merges, since this repository squashes. */
function commitsDelTramo(raiz, baseCommit, hasta) {
  const base = baseCommit ?? inicioDeCopia(raiz);
  return git(raiz, ["log", "--no-merges", "--format=%H%x1f%s", base ? `${base}..${hasta}` : hasta])
    .split("\n").filter(Boolean).map((l) => { const [sha, asunto] = l.split("\x1f"); return { sha, asunto }; });
}

/**
 * The version the commits since the last one ask for (FINC-49): a `feat` raises the minor, only `fix`es raise the
 * patch, and a range with neither has nothing to publish. The major is never proposed.
 */
function versionPropuesta(raiz) {
  const head = cabezaDeVersion(raiz);
  const tags = tagsAlcanzables(raiz, head);
  const heredadas = versionesHeredadas(raiz, head);
  const piso = [...tags.map((t) => t.version), ...heredadas].sort(compararVersiones).at(-1);
  if (!piso) return { version: "v1.0", salto: "minor", desde: "inicio", commits: commitsDelTramo(raiz, null, head) };
  const base = tags.find((t) => t.version === piso);
  const commits = commitsDelTramo(raiz, base?.commit ?? null, head);
  let salto = saltoDeCambios(commits.map((c) => ({ asunto: c.asunto })));
  // Up to the last version before the rule a range without feats or fixes still names the next minor, as it always did.
  if (!salto && !conCuenta(siguienteVersion(piso, "minor"))) salto = "minor";
  if (!salto) throw new Error("sin-feat-ni-fix");
  return { version: siguienteVersion(piso, salto), salto, desde: piso, commits };
}

export function proximaVersion(raiz, salto) {
  if (!salto) return versionPropuesta(raiz).version;
  const head = cabezaDeVersion(raiz);
  const tags = tagsAlcanzables(raiz, head).map((t) => t.version);
  const piso = [...tags, ...versionesHeredadas(raiz, head)].sort(compararVersiones).at(-1);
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

const RE_LINEA = /^releases\/lineas\/([0-9a-f]{12})\.md$/;

/** The declared lines of `commit`: one English and Spanish line per feat or fix that has no receipt of its own. */
function lineasEn(raiz, commit) {
  if (!commit) return [];
  return git(raiz, ["ls-tree", "-r", "--name-only", commit, "--", "releases/lineas/"]).split("\n").filter(Boolean).map((ruta) => {
    const m = RE_LINEA.exec(ruta);
    if (!m) throw new Error("linea-archivo-invalido");
    const p = parseReceipt(git(raiz, ["show", `${commit}:${ruta}`]));
    const sha = p.frontmatter.commit ?? "";
    if (p.errores.length || !/^[0-9a-f]{40}$/.test(sha) || !sha.startsWith(m[1]) ||
        !p.frontmatter.novedad || !p.frontmatter.novedad_es) throw new Error("linea-invalida");
    return { commit: sha, novedad: p.frontmatter.novedad, novedad_es: p.frontmatter.novedad_es };
  });
}

/** The code commits a receipt names (`code_sha`: one or more short or full SHAs). */
const codigoDelRecibo = (texto) => (parseReceipt(texto).frontmatter.code_sha ?? "").split(/[\s,]+/).filter((c) => /^[0-9a-f]{7,40}$/.test(c));

/**
 * The feats and fixes of the range that no line of the notes accounts for. One is covered by a receipt of the
 * range that names it in `code_sha`, by a receipt it adds itself, or by a declared line.
 */
function sinNota(raiz, commits, recibos, declaradas) {
  const archivos = new Set(recibos.map((r) => `receipts/${r.archivo}`));
  return commits.filter((c) => {
    if (!tipoDeAsunto(c.asunto)) return false;
    if (declaradas.some((d) => d.commit === c.sha)) return false;
    if (recibos.some((r) => codigoDelRecibo(r.texto).some((sha) => c.sha.startsWith(sha)))) return false;
    return !git(raiz, ["diff-tree", "--no-commit-id", "--name-only", "-r", c.sha]).split("\n").some((f) => archivos.has(f));
  }).map((c) => c.sha);
}

/** What the number of a version after the rule must be, given what changed since the previous one. */
function exigirNumero(version, anterior, commits) {
  if (!conCuenta(version)) return;
  if (MAYORES_APROBADAS.has(version)) return;
  if (anterior && partesDeVersion(version)[0] !== partesDeVersion(anterior)[0]) throw new Error("version-mayor-reservada");
  const salto = saltoDeCambios(commits.map((c) => ({ asunto: c.asunto })));
  if (!salto) throw new Error("sin-feat-ni-fix");
  if (version !== siguienteVersion(anterior, salto)) throw new Error("version-fuera-de-la-regla");
}

function tramo(raiz, version, hasta, head) {
  partesDeVersion(version);
  const tags = tagsAlcanzables(raiz, hasta).filter((t) => compararVersiones(t.version, version) < 0);
  // En una copia, la nota heredada más alta por debajo de `version` hace de base si ninguna etiqueta
  // la supera: los recibos de la copia son todos posteriores a ella, así que no hay previos.
  const heredada = versionesHeredadas(raiz, head).filter((v) => compararVersiones(v, version) < 0).at(-1);
  const baseEtiqueta = tags.at(-1);
  const base = heredada && (!baseEtiqueta || compararVersiones(heredada, baseEtiqueta.version) > 0) ? { version: heredada } : baseEtiqueta;
  const previos = recibosEn(raiz, base?.commit), actuales = recibosEn(raiz, hasta);
  if (previos.some((p) => !actuales.some((a) => a.archivo === p.archivo))) throw new Error("recibo-previo-retirado");
  const recibos = actuales.filter((a) => !previos.some((p) => p.archivo === a.archivo && p.oid === a.oid))
    .map((r) => ({ archivo: r.archivo, texto: git(raiz, ["cat-file", "blob", r.oid]) }));
  const commits = commitsDelTramo(raiz, base?.commit ?? null, hasta);
  const enRango = new Set(commits.map((c) => c.sha));
  const declaradas = lineasEn(raiz, hasta).filter((d) => enRango.has(d.commit));
  return { desde: base?.version ?? "inicio", recibos, commits, declaradas };
}

/** The checks that only the versions after the rule pass (see `conCuenta`): the number and the accounting. */
function exigirCuenta(raiz, version, insumos) {
  if (!conCuenta(version)) return;
  exigirNumero(version, insumos.desde === "inicio" ? null : insumos.desde, insumos.commits);
  const faltan = sinNota(raiz, insumos.commits, insumos.recibos, insumos.declaradas);
  if (faltan.length) throw new Error(`feat-o-fix-sin-nota:${faltan.map((f) => f.slice(0, 7)).join(",")}`);
}

/** The notes' inputs without the commit list, which only the checks above read. */
const paraRender = ({ desde, recibos, declaradas }) => ({ desde, recibos, declaradas });

export function prepararNotas(raiz, { version = proximaVersion(raiz), fecha }) {
  const hasta = cabezaDeVersion(raiz);
  partesDeVersion(version);
  if (tagsDeProducto(raiz).some((t) => t.version === version)) throw new Error("version-ya-etiquetada");
  const insumos = tramo(raiz, version, hasta, hasta);
  const anterior = insumos.desde === "inicio" ? null : insumos.desde;
  const permitidas = ["minor", "parche", "mayor"].map((s) => siguienteVersion(anterior, s));
  if (!permitidas.includes(version)) throw new Error("version-fuera-de-secuencia");
  exigirCuenta(raiz, version, insumos);
  return renderNotas({ version, hasta, fecha, ...paraRender(insumos) });
}

/**
 * The whole proposal for a version card (FINC-49): the number the commits ask for, why, and the notes that go
 * with it. It never writes anything. Without a coverage of every feat and fix it says which are missing instead
 * of notes, so the card is never raised with notes the audit would refuse.
 */
export function proponerVersion(raiz, { fecha }) {
  const p = versionPropuesta(raiz);
  const cuentan = p.commits.map((c) => ({ ...c, ...tipoDeAsunto(c.asunto) })).filter((c) => c.tipo);
  const cuenta = { feat: cuentan.filter((c) => c.tipo === "feat").length, fix: cuentan.filter((c) => c.tipo === "fix").length };
  try { return { ...p, cuenta, notas: prepararNotas(raiz, { version: p.version, fecha }), faltan: [] }; }
  catch (e) {
    const m = /^feat-o-fix-sin-nota:(.+)$/.exec(e.message);
    if (!m) throw e;
    return { ...p, cuenta, notas: null, faltan: m[1].split(",") };
  }
}

function mismosRecibos(raiz, a, b) {
  const lineas = (c) => JSON.stringify(lineasEn(raiz, c));
  return JSON.stringify(recibosEn(raiz, a)) === JSON.stringify(recibosEn(raiz, b)) && lineas(a) === lineas(b);
}

/**
 * `base` is the commit a pull request merges into: with it, every declared line must name a commit in its history,
 * and so must the `hasta` of every notes file the audit judges.
 */
export function auditarVersiones(raiz, soloVersion, { base } = {}) {
  const head = cabezaDeVersion(raiz), tags = tagsDeProducto(raiz);
  const dir = join(raiz, "releases");
  if (existsSync(dir) && (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())) throw new Error("releases-directorio-invalido");
  const archivos = existsSync(dir) ? readdirSync(dir).filter((f) => f !== "README.md" && f !== "lineas") : [];
  const motivos = [], avisos = [];
  let total = 0;
  if (soloVersion) partesDeVersion(soloVersion);
  // The squash merge replaces every commit a pull request adds: a line or a `hasta` naming one passes here and leaves
  // main red once merged (linea-commit-ajeno, notas-commit-ajeno). A bad base is red, never a skipped check.
  const conBase = Boolean(base) && !base.startsWith("-") && existeCommit(raiz, base);
  if (base !== undefined && !conBase) motivos.push("base-not-a-commit");
  try {
    // Every declared line stands on its own: well formed, within the notes contract the render applies, so a bad line
    // is red on its pull request and not first when `notas` cuts the version, and about a commit of this history.
    const lineas = lineasEn(raiz, head);
    for (const l of lineas) for (const m of validarLinea(l).motivos) motivos.push(`line-breaks-notes-contract:${l.commit.slice(0, 7)}:${m}`);
    for (const l of lineas) if (!inHistory(raiz, l.commit, head)) throw new Error("linea-commit-ajeno");
    if (conBase) {
      const propias = lineas.filter((l) => !ancestro(raiz, l.commit, base));
      if (propias.length) throw new Error(`line-commit-not-on-base:${propias.map((l) => l.commit.slice(0, 7)).join(",")}`);
    }
  } catch (e) { motivos.push(e.code ? "notas-no-consultables" : e.message); }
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
      // A public copy is born with the notes from before its history: they cite commits outside it and
      // there is nothing to judge them against. Only those; a later note citing such a commit is red.
      // Only a tag in the copy's history takes the inheritance away, not one fetched from the origin.
      if (!soloVersion && !tags.some((t) => t.version === meta.version && ancestro(raiz, t.commit, head)) &&
          esHeredada(raiz, archivo, meta, head)) {
        avisos.push("nota-de-antes-de-la-copia");
        continue;
      }
      if (!ancestro(raiz, meta.hasta, head)) throw new Error("notas-commit-ajeno");
      if (conBase && !ancestro(raiz, meta.hasta, base)) throw new Error(`notes-hasta-not-on-base:${meta.version}`);
      const insumos = tramo(raiz, meta.version, meta.hasta, head);
      if (insumos.desde !== meta.desde) throw new Error("notas-base-distinta");
      exigirCuenta(raiz, meta.version, insumos);
      if (renderNotas({ ...meta, ...paraRender(insumos) }) !== texto) throw new Error("notas-cobertura-o-contenido");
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
