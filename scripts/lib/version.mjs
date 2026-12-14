// Versiones de producto: juez y render puros; Git y disco viven en version-disco.
import { parseReceipt } from "./self-audit.mjs";
import { validarNovedad } from "./novedad-recibo.mjs";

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

export function renderNotas({ version, desde, hasta, fecha, recibos }) {
  partesDeVersion(version);
  validarFechaDeVersion(fecha);
  const nuevos = [], arreglos = [], internos = [], canon = new Set(), vistos = new Set();
  for (const r of [...recibos].sort((a, b) => a.archivo.localeCompare(b.archivo))) {
    if (!/^\d{4}-[a-zA-Z0-9-]+\.md$/.test(r.archivo) || vistos.has(r.archivo.slice(0, 4))) throw new Error("recibo-identidad-invalida");
    vistos.add(r.archivo.slice(0, 4));
    const p = parseReceipt(r.texto);
    const n = validarNovedad(p.frontmatter.novedad);
    if (p.errores.length || n.motivos.length) throw new Error(`recibo-${r.archivo.slice(0, 4)}-novedad-invalida`);
    const enlace = `[${r.archivo.slice(0, 4)}](../receipts/${r.archivo})`;
    if (n.clase === "interno") internos.push(enlace);
    else (n.clase === "arreglo" ? arreglos : nuevos).push(`- ${n.texto} (${enlace})`);
    for (const m of r.texto.matchAll(/\bFC-Entry\s+(\d{3})\b/g)) canon.add(m[1]);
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
  ].join("\n");
}
