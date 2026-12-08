// sdd-veredicto — verificación mecánica de que cada veredicto de las specs auditadas concuerda con su
// REFERENTE (SPEC-sdd-local§12/§13). E268 aplicado a los referentes ausentes: el ⛔ no se declara,
// se DERIVA — `requiere-remote` de `git remote -v` vacío, `requiere-ci` de `.github/workflows` sin
// un solo workflow; un ✅ debe citar un recibo cuyo frontmatter `clauses:` lo incluye; un ▢ NO debe
// tener recibo que lo cite. Es un mini-derivador, una tabla por spec (`SPECS_AUDITADAS`).
//
// Funciones PURAS (parse + derivación); los helpers de I/O (git remote, workflows, recibos) están
// aparte y son los ÚNICOS que tocan `node:fs`/`node:child_process`. Sin red, sin deps nuevas.
// LEAK-SAFE: la salida son ids de cláusula + motivos (kebab-case), nunca volcados.

import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Vocabulario COMPLETO desde el día 1 (el bug que §13 arregló: reconocer 3 y mandar 2 a unknown).
// `⊘` (RETIRADA) se sumó al generalizar el derivador a las 12 specs (SPEC-tablero lo usa); es
// el hermano de `SUPERSEDED`: una cláusula retirada NO es deuda y sale del denominador.
export const GLYPHS = new Set(["✅", "🔄", "▢", "⛔", "⊘", "SUPERSEDED"]);
const GLYPH_CHARS = ["✅", "🔄", "▢", "⛔", "⊘"];
const QUALIFIERS_DERIVABLES = new Set(["requiere-remote", "requiere-ci"]);

// Las specs que audita el derivador general (SPEC-sdd-local§13, recibo 0279). EXCLUIDO
// tablero-investigacion.md (informe, no spec — cero cláusulas). UNA lista: la leen
// `scripts/self-audit.mjs` y el control positivo de la suite.
export const SPECS_AUDITADAS = Object.freeze([
  "SPEC-SDD", "SPEC-tablero", "SPEC-FINANZAS", "SPEC-F2-cobertura",
  "SPEC-F1-integridad", "SPEC-decision-prestamo", "SPEC-onboarding",
  "SPEC-perfil-laboral", "SPEC-privacy-finanzas", "SPEC-privacy-onboarding",
  "SPEC-ux-arreglos", "SPEC-app-local",
]);

/**
 * Parsea los veredictos de un texto de spec. Genérico: cualquier encabezado
 * `### SPEC-…§… — título  <glyph>[ qualifier]`. Case-sensitive en el clause-id (los ids son
 * `SPEC-finanzas§…` aunque el archivo sea `SPEC-FINANZAS.md`); el nombre de archivo lo resuelve
 * el llamador. `[SUPERSEDED by …]` se reconoce con su puntero.
 * @returns {Array<{id, glyph, qualifier, origen, referente, depende_de, recibo, superseded_por, linea}>}
 */
export function parseVeredictos(textoSpec) {
  const lineas = String(textoSpec).split(/\r?\n/);
  const out = [];
  const headerRe = /^###\s+(SPEC-[\w-]+§[\w-]+)\s+—\s+(.*)$/;
  for (let i = 0; i < lineas.length; i++) {
    const m = headerRe.exec(lineas[i]);
    if (!m) continue;
    const id = m[1];
    const cola = m[2].trim();
    let glyph = null;
    let qualifier = "";
    let superseded_por = null;
    const sup = /\[SUPERSEDED\b([^\]]*)\]/i.exec(cola);
    if (sup) {
      glyph = "SUPERSEDED";
      const by = /^\s*by\s+(.+)$/i.exec(sup[1].trim()); // el puntero es obligatorio; sin él → flagged
      superseded_por = by ? by[1].trim() : null;
    } else {
      // El glyph es el ÚLTIMO del encabezado, pero una coda final «*(…)*» (nota de enmienda)
      // puede llevar otro glyph que NO es el veredicto — SPEC-F2§C1 es un ✅ seguido de
      // «*(la letra decía ▢…)*», y `lastIndexOf` a secas leía el ▢ de la coda (rojo falso).
      // Se recorta la coda ANTES de buscar; entonces el último glyph sí es el del veredicto,
      // también cuando el TÍTULO lleva un glyph (SPEC-sdd-local§13: «(⛔ + SUPERSEDED…)* 🔄).
      const busca = cola.replace(/\s\*\((?:(?!\*\().)*\)\*$/, "");
      let idx = -1;
      let ch = null;
      for (const g of GLYPH_CHARS) {
        const k = busca.lastIndexOf(g);
        if (k > idx) { idx = k; ch = g; }
      }
      if (idx >= 0) {
        glyph = ch;
        qualifier = busca.slice(idx + ch.length).trim();
      } else {
        // sin glyph conocido → el último token es el glyph DESCONOCIDO (no se cae a unknown en silencio)
        const toks = busca.split(/\s+/);
        glyph = toks[toks.length - 1];
      }
    }
    // Cuerpo de la cláusula: hasta el próximo `###`/`##`.
    let origen = null, referente = null, depende_de = null, recibo = null;
    for (let j = i + 1; j < lineas.length && !/^##/.test(lineas[j]); j++) {
      const l = lineas[j].trim();
      const mo = /^Origen:\s*(.+)$/.exec(l); if (mo) origen = mo[1].trim();
      const mr = /^Referente:\s*(.+)$/.exec(l); if (mr) referente = mr[1].trim();
      const md = /^`?Depende de:\s*([^`]+)/.exec(l); if (md) depende_de = md[1].trim();
      const mc = /Recibo:\s*(receipts\/[\w./-]+)/.exec(l); if (mc) recibo = mc[1].trim();
    }
    out.push({ id, glyph, qualifier, origen, referente, depende_de, recibo, superseded_por, linea: i + 1 });
  }
  return out;
}

/**
 * Deriva la consistencia de UN veredicto contra su referente. PURA.
 * @param entrada  un elemento de parseVeredictos
 * @param ctx      { recibosPorClausula: Map<clauseId,[archivo]>, hayRemote: boolean, hayCI: boolean }
 * @returns {{id, consistente, motivo}}
 */
export function derivarVeredicto(entrada, ctx) {
  const { id, glyph, qualifier, referente, depende_de } = entrada;
  const citado = (ctx.recibosPorClausula && ctx.recibosPorClausula.get(id)) || [];
  const tieneRecibo = citado.length > 0;
  const r = (motivo) => ({ id, consistente: motivo === null, motivo });

  if (!GLYPHS.has(glyph)) return r("glyph-desconocido");
  if (glyph === "SUPERSEDED") return r(entrada.superseded_por ? null : "superseded-sin-puntero");
  if (glyph === "⛔") {
    // Un ⛔ NOMBRA su bloqueo: un qualifier derivable, una línea `Referente:` o una `Depende de:`
    // (SPEC-PL§N3 declara su dep externa así). Un ⛔ que no nombra NADA es inválido. Los dos
    // qualifiers además se DERIVAN: si el referente que nombran YA existe, el bloqueo es falso.
    if (tieneRecibo) return r("blocked-con-recibo");
    if (!QUALIFIERS_DERIVABLES.has(qualifier) && !referente && !depende_de) return r("blocked-sin-justificacion");
    if (qualifier === "requiere-remote" && ctx.hayRemote === true) return r("blocked-sin-referente");
    if (qualifier === "requiere-ci" && ctx.hayCI === true) return r("blocked-sin-referente");
    return r(null);
  }
  if (glyph === "✅") return r(tieneRecibo ? null : "verde-sin-recibo");
  if (glyph === "▢") return r(tieneRecibo ? "todo-con-recibo" : null);
  // ⊘ RETIRADA: fuera del denominador (no es deuda), igual que SUPERSEDED — ver auditVeredictos.
  if (glyph === "⊘") return r(null);
  // 🔄 (in-progress): puede tener recibo o no — ninguna regla lo contradice.
  return r(null);
}

/**
 * Audita todos los veredictos de un spec. Los `SUPERSEDED` salen del DENOMINADOR (no son deuda).
 * @returns {{total, consistentes, inconsistentes:[{id, motivo}], porGlyph:Object}}
 */
export function auditarVeredictos(textoSpec, ctx) {
  const entradas = parseVeredictos(textoSpec);
  const porGlyph = {};
  const inconsistentes = [];
  let total = 0, consistentes = 0;
  for (const e of entradas) {
    const key = GLYPHS.has(e.glyph) ? e.glyph : "desconocido";
    porGlyph[key] = (porGlyph[key] || 0) + 1;
    if (e.glyph === "SUPERSEDED" && e.superseded_por) continue; // fuera del denominador SOLO con puntero válido
    if (e.glyph === "⊘") continue; // RETIRADA: fuera del denominador, no es deuda
    total++;
    const d = derivarVeredicto(e, ctx);
    if (d.consistente) consistentes++;
    else inconsistentes.push({ id: d.id, motivo: d.motivo });
  }
  return { total, consistentes, inconsistentes, porGlyph };
}

// --- Helpers de I/O (los únicos con node:fs / node:child_process) ---------------

/** ¿Hay algún remote configurado? El ⛔ requiere-remote se DERIVA de esto, no se declara. */
export function hayRemote(cwd = process.cwd()) {
  try {
    return execFileSync("git", ["remote", "-v"], { cwd, encoding: "utf8" }).trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * ¿Hay al menos un workflow de CI en el árbol? El ⛔ requiere-ci se DERIVA de esto, no se declara.
 *
 * Cerró el HUECO que la propia SPEC nombraba: `requiere-ci` era el único qualifier sin derivación
 * mecánica, y se comprobaba A MANO. Un ⛔ que sólo una persona puede desmentir es el estado
 * permanente que la idea central (E268) prohíbe — y esta vez el mundo iba a cambiar por obra del
 * mismo commit que lee esto.
 *
 * Se mira el ÁRBOL, no la forja: `gh run list` pediría red (el verificador corre en `self-audit`,
 * sin red y sin `gh`), y la ausencia de workflows ya es suficiente para el sentido que importa —
 * sin un solo workflow no puede existir un check que sea required. En la otra dirección es
 * conservador a propósito: un workflow presente afirma que el referente EXISTE, que es cuando el
 * ⛔ deja de ser honesto y hay que decirlo.
 */
export function hayCI(cwd = process.cwd()) {
  try {
    return readdirSync(join(cwd, ".github", "workflows")).some((f) => /\.ya?ml$/i.test(f));
  } catch {
    return false; // el directorio no existe → no hay CI
  }
}

/** Mapa clauseId → [archivo de recibo] leyendo el frontmatter `clauses:` de receipts/. */
export function recibosPorClausula(receiptsDir) {
  const map = new Map();
  for (const f of readdirSync(receiptsDir)) {
    if (!/^\d{4}-.*\.md$/.test(f)) continue;
    const txt = readFileSync(join(receiptsDir, f), "utf8");
    const m = /^clauses:\s*\[([^\]]*)\]/m.exec(txt);
    if (!m) continue;
    for (const raw of m[1].split(",")) {
      const id = raw.trim();
      if (!id) continue;
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(f);
    }
  }
  return map;
}
