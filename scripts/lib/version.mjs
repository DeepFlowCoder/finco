// Versiones de producto: juez y render puros; Git y disco viven en version-disco.
import { parseReceipt } from "./self-audit.mjs";
import { validarNovedad, validarNovedadEs } from "./novedad-recibo.mjs";

/**
 * The last version written before the number rule and the accounting of every feat and fix (FINC-49, part 1).
 * Notes of a higher version must account for each `feat`/`fix` of their range and carry their Spanish; the older
 * ones keep their typed Spanish (`notas-es.mjs`) and are never judged by these rules.
 */
const ULTIMA_VERSION_ANTERIOR_A_LA_CUENTA = "v1.8";
export const conCuenta = (version) => compararVersiones(version, ULTIMA_VERSION_ANTERIOR_A_LA_CUENTA) > 0;

/**
 * Majors the maintainer has approved. A major bump is not a number the commits decide: `2.0` is reserved for
 * the couple's access, so a notes file that names one is red until the maintainer adds it here in a pull request.
 */
export const MAYORES_APROBADAS = Object.freeze(new Set(["v2.0"]));

const RE_ASUNTO = /^(feat|fix)(\([^)\n]*\))?(!)?: \S/;
/** `feat` or `fix` from a commit subject (conventional commits), or null for any other kind. */
export function tipoDeAsunto(asunto) {
  const m = RE_ASUNTO.exec(String(asunto));
  return m ? { tipo: m[1], rompe: m[3] === "!" } : null;
}

/**
 * The jump the commits of a range ask for: a `feat` raises the minor, only `fix`es raise the patch, and anything
 * else (docs, tests, chores) asks for none. A breaking mark does not raise the major: that one is reserved.
 * @param {{asunto:string}[]} commits
 * @returns {"minor"|"parche"|null}
 */
export function saltoDeCambios(commits) {
  const tipos = commits.map((c) => tipoDeAsunto(c.asunto)?.tipo);
  if (tipos.includes("feat")) return "minor";
  return tipos.includes("fix") ? "parche" : null;
}

export function partesDeVersion(version) {
  const m = /^v([1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(version);
  if (!m || (m[3] !== undefined && m[3] === "0")) throw new Error("version-invalida");
  const partes = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (!partes.every(Number.isSafeInteger)) throw new Error("version-invalida");
  return partes;
}

export function compararVersiones(a, b) {
  const pa = partesDeVersion(a), pb = partesDeVersion(b);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

export function siguienteVersion(anterior, salto = "minor") {
  if (!["minor", "parche", "mayor"].includes(salto)) throw new Error("salto-invalido");
  if (!anterior) return "v1.0";
  const [mayor, minor, parche] = partesDeVersion(anterior);
  const v = salto === "mayor" ? `v${mayor + 1}.0`
    : salto === "parche" ? `v${mayor}.${minor}.${parche + 1}` : `v${mayor}.${minor + 1}`;
  partesDeVersion(v);
  return v;
}

export function validarFechaDeVersion(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`)) ||
      d.toISOString().slice(0, 10) !== fecha) throw new Error("fecha-invalida");
}

export function leerCabeceraDeVersion(texto) {
  const m = /^---\nversion: (v[^\n]+)\ndesde: ([^\n]+)\nhasta: ([a-f0-9]{40})\nfecha: ([^\n]+)\n---\n/.exec(texto);
  if (!m) throw new Error("notas-cabecera-invalida");
  const [, version, desde, hasta, fecha] = m;
  partesDeVersion(version);
  if (desde !== "inicio") partesDeVersion(desde);
  validarFechaDeVersion(fecha);
  return { version, desde, hasta, fecha };
}

/**
 * The notes contract of a declared line (`releases/lineas/`): a receipt's `novedad` rules in English and in Spanish,
 * the same class in both, and never an internal one. The render and the audit (`auditarVersiones`) judge it here.
 * @param {{novedad?:string, novedad_es?:string}} linea
 * @returns {{clase:string, texto:string|null, textoEs:string|null, motivos:string[]}}
 */
export function validarLinea({ novedad, novedad_es }) {
  const n = validarNovedad(novedad), es = validarNovedadEs(novedad_es, n.clase);
  const motivos = [...n.motivos, ...(n.clase === "interno" ? ["novedad-ausente"] : []), ...es.motivos];
  return { clase: n.clase, texto: n.texto, textoEs: es.texto, motivos };
}

/**
 * @param {{archivo:string, texto:string}[]} recibos
 * @param {{commit:string, novedad:string, novedad_es:string}[]} [declaradas] one line per feat or fix that has no
 *   receipt of its own, in English and in Spanish (`releases/lineas/`).
 */
export function renderNotas({ version, desde, hasta, fecha, recibos, declaradas = [] }) {
  partesDeVersion(version);
  validarFechaDeVersion(fecha);
  const conEspanol = conCuenta(version);
  const nuevos = [], arreglos = [], internos = [], canon = new Set(), vistos = new Set();
  const nuevosEs = [], arreglosEs = [];
  for (const r of [...recibos].sort((a, b) => a.archivo.localeCompare(b.archivo))) {
    if (!/^\d{4}-[a-zA-Z0-9-]+\.md$/.test(r.archivo) || vistos.has(r.archivo.slice(0, 4))) throw new Error("recibo-identidad-invalida");
    vistos.add(r.archivo.slice(0, 4));
    const p = parseReceipt(r.texto);
    const n = validarNovedad(p.frontmatter.novedad, r.archivo.slice(0, 4));
    if (p.errores.length || n.motivos.length) throw new Error(`recibo-${r.archivo.slice(0, 4)}-novedad-invalida`);
    const enlace = `[${r.archivo.slice(0, 4)}](../receipts/${r.archivo})`;
    if (n.clase === "interno") internos.push(enlace);
    else {
      (n.clase === "arreglo" ? arreglos : nuevos).push(`- ${n.texto} (${enlace})`);
      if (conEspanol) {
        const es = validarNovedadEs(p.frontmatter.novedad_es, n.clase, r.archivo.slice(0, 4));
        if (es.motivos.length) throw new Error(`recibo-${r.archivo.slice(0, 4)}-${es.motivos[0]}`);
        (n.clase === "arreglo" ? arreglosEs : nuevosEs).push(`- ${es.texto}`);
      }
    }
    for (const m of r.texto.matchAll(/\bFC-Entry\s+(\d{3})\b/g)) canon.add(m[1]);
  }
  for (const d of [...declaradas].sort((a, b) => a.commit.localeCompare(b.commit))) {
    const l = validarLinea(d);
    if (!/^[0-9a-f]{40}$/.test(d.commit) || l.motivos.length) throw new Error(`linea-${String(d.commit).slice(0, 7)}-invalida`);
    (l.clase === "arreglo" ? arreglos : nuevos).push(`- ${l.texto} ([${d.commit.slice(0, 7)}](../releases/lineas/${d.commit.slice(0, 12)}.md))`);
    (l.clase === "arreglo" ? arreglosEs : nuevosEs).push(`- ${l.textoEs}`);
  }
  const [anio, mes, dia] = fecha.split("-");
  const meses = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return [
    "---", `version: ${version}`, `desde: ${desde}`, `hasta: ${hasta}`, `fecha: ${fecha}`, "---", "",
    `# ${version} — ${Number(dia)} ${meses[Number(mes) - 1]} ${anio}`, "",
    "## What's new", "", ...(nuevos.length ? nuevos : ["No visible changes declared."]), "",
    "## Fixes", "", ...(arreglos.length ? arreglos : ["No fixes declared."]), "",
    internos.length === 1 ? "Under the hood: 1 change you don't see." : `Under the hood: ${internos.length} changes you don't see.`, "",
    "## Technical record", "", `Range: ${desde} → ${hasta}.`, "",
    `Internal receipts: ${internos.length ? internos.join(", ") : "none"}.`, "",
    `Canon cited by the receipts: ${canon.size ? [...canon].sort().map((n) => `FC-Entry ${n}`).join(", ") : "none"}.`, "",
    "The notes describe changes; installing and going back follow the version procedure.", "",
    // The Spanish the app shows, written beside the English by the same receipt or line: nobody types it apart.
    ...(conEspanol ? ["## Notas en español", "", "### Lo nuevo", "", ...(nuevosEs.length ? nuevosEs : ["Sin novedades visibles declaradas."]), "",
      "### Arreglos", "", ...(arreglosEs.length ? arreglosEs : ["Sin arreglos declarados."]), ""] : []),
  ].join("\n");
}
