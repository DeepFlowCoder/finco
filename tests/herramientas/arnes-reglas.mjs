// arnes-reglas — the deterministic rules a rendered finco page must meet, judged over its HTML alone.
// No browser: the picture step (tests/herramientas/arnes-visual.mjs) measures what only a rendered page
// shows; this file judges what the markup already says.
//
// Pure: it takes HTML strings and returns findings. The text judge is `juzgarPagina` in
// `lenguaje-claro.mjs` (the closed list of phrases); this module adds the structure rules and the
// closed list of today's violations, `CLOSED_LIST_PAGES`.
//
// THE CLOSED LIST ONLY SHRINKS, as `tope-lineas.mjs` does. A page listed for a rule keeps its entry until
// the rule passes there; once it passes the entry is stale and the test fails until it is removed. A new
// page or a new violation is red at once. Adding an entry is not a way to pass: fix the page or leave it
// red and say so.

import { juzgarPagina } from "../../scripts/lib/lenguaje-claro.mjs";
import { SCALE } from "../../scripts/lib/pagina-local.mjs";

/** The type scale a chart label may use: the `SCALE` tokens and their px value (1rem = 16px). */
export const SCALE_TOKENS = Object.freeze(Object.keys(SCALE).filter((k) => k.startsWith("t-")));
export const SCALE_PX = Object.freeze(
  SCALE_TOKENS.map((k) => Number.parseFloat(SCALE[k]) * (SCALE[k].endsWith("rem") ? 16 : 1)),
);

/** How many `<h1>` a page has: one page, one title. */
export function countH1(html) {
  return (html.match(/<h1[\s>]/g) ?? []).length;
}

const SOLID_ACCENT = /\bbackground(?:-color)?\s*:\s*var\(--t-acento\)\s*(?:;|$)/;

/**
 * The classes the page's own CSS paints with the solid accent in a rule of their own (`.tj-enviar{…background:var(--t-acento)}`),
 * as the message box's «Enviar» was. A compound or conditional selector (`main:not(:has(.is-filled)) button.k-boton.is-preview`)
 * is not one: that fill depends on the rest of the page.
 */
function classesWithSolidFill(html) {
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  const clases = new Set();
  for (const [, selectores, bloque] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!SOLID_ACCENT.test(bloque)) continue;
    for (const s of selectores.split(",")) { const m = /^\s*\.([\w-]+)\s*$/.exec(s); if (m) clases.add(m[1]); }
  }
  return clases;
}

/** How many filled (solid accent) buttons a page has: one main action. `k-boton is-filled`, or a class painted like it. */
export function countFilledButtons(html) {
  const propias = classesWithSolidFill(html);
  return [...html.matchAll(/<(?:button|a)\b[^>]*?\sclass="([^"]*)"/g)].filter((m) => {
    const clases = m[1].split(/\s+/);
    return (clases.includes("k-boton") && clases.includes("is-filled")) || clases.some((c) => propias.has(c));
  }).length;
}

/**
 * The top bar marks one destination (`aria-current="page"`). The one exemption is a page that belongs to none, a
 * refusal page: it declares it with `data-sin-destino` on the bar, which is the only way out of the rule.
 */
export function barWithoutDestination(html) {
  const nav = /<div class="cabeza"[^>]*>[\s\S]*?<nav\b([^>]*)>([\s\S]*?)<\/nav>/.exec(html);
  if (!nav || /\sdata-sin-destino(?:\s|$)/.test(nav[1])) return false;
  return !nav[2].includes('aria-current="page"');
}

/**
 * Chart labels (`svg text` and `<text font-size>`) must declare a scale token or a scale size. Static: it
 * cannot see the SVG scaling; the browser measure in the harness does.
 * @returns {string[]} each value that is not on the scale.
 */
export function sizesOffScale(html) {
  const declarados = [...html.matchAll(/svg text\s*\{[^}]*?font-size:\s*([^;}]+)/g)].map((m) => m[1].trim());
  const porAtributo = [...html.matchAll(/<text\b[^>]*\sfont-size="([^"]+)"/g)].map((m) => m[1].trim());
  const tokens = new Set(SCALE_TOKENS.map((k) => `var(--${k})`));
  const pxEnEscala = new Set(SCALE_PX.map((px) => `${px}`));
  return [...declarados, ...porAtributo].filter((v) => !tokens.has(v) && !pxEnEscala.has(v.replace(/px$/, "")));
}

// ── Accessibility (WCAG 2.2 AA) ─────────────────────────────────────────────────────────────────────────
// What the markup alone can judge. The rendered half (Chrome's accessibility tree, target sizes) lives in
// `judgeAxTree` below and runs in the visual harness, which has a browser.

const sinGuiones = (html) => html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, "");
const atributo = (tag, nombre) => new RegExp(`\\s${nombre}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ?? null;
const tieneAtributo = (tag, nombre) => new RegExp(`\\s${nombre}(?:\\s|=|>|/)`, "i").test(tag);

/** 3.1.1: the page declares Spanish. */
export function languageFaults(html) {
  const tag = /<html\b[^>]*>/i.exec(html)?.[0] ?? "";
  return /\slang="es(?:-[A-Za-z]+)?"/i.test(tag) ? [] : [`<html> has no lang="es" (${tag.slice(0, 40) || "no <html>"})`];
}

/** 1.3.1: a heading never jumps down more than one level (h2 → h4). The first one may be any level. */
export function headingSkips(html) {
  const faltas = [];
  let anterior = 0;
  for (const m of sinGuiones(html).matchAll(/<h([1-6])\b[^>]*>/gi)) {
    const nivel = Number(m[1]);
    if (anterior && nivel > anterior + 1) faltas.push(`h${anterior} → h${nivel}`);
    anterior = nivel;
  }
  return faltas;
}

/**
 * 2.3.3 and 2.2.2: motion declared in CSS (`animation`, `transition`, `@keyframes`, `@view-transition`, smooth scrolling)
 * is legal only inside `@media (prefers-reduced-motion:no-preference)`, so a person who asked for less motion gets none.
 * @returns {string[]} each declaration found outside that block.
 */
export function motionOutsideReducedMotion(html) {
  let css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  const bloque = /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{/gi;
  for (let m = bloque.exec(css); m; m = bloque.exec(css)) {
    let hondo = 1;
    let i = m.index + m[0].length;
    while (i < css.length && hondo) hondo += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0, i++;
    css = css.slice(0, m.index) + css.slice(i);
    bloque.lastIndex = m.index;
  }
  const inline = [...sinGuiones(html).matchAll(/\sstyle="([^"]*)"/gi)].map((m) => m[1]).join(";");
  return [...`${css};${inline}`.matchAll(/@keyframes\s+[\w-]+|@view-transition|(?<![\w-])(?:animation(?:-name)?|transition(?:-property)?)\s*:\s*(?!none\b|0s\b)[^;}]+|scroll-behavior\s*:\s*smooth/gi)].map((m) => m[0].trim());
}

/** The text a control shows a screen reader: its own text, minus what is hidden from it, plus an image's alt. */
function visibleText(inner) {
  return inner
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, (s) => (/\saria-label="[^"]+"/i.test(s) ? "x" : ""))
    .replace(/<(\w+)\b[^>]*\saria-hidden="true"[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<img\b[^>]*\salt="([^"]*)"[^>]*>/gi, " $1 ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:nbsp|#160);/g, " ")
    .trim();
}

/**
 * 4.1.2: every control and link has an accessible name. A static approximation of the browser's computation:
 * `aria-label`, `aria-labelledby` pointing to an id on the page, its own text, a `<label>`, a button's `value` or `title`.
 * @returns {string[]} each nameless control, as its opening tag.
 */
export function controlsWithoutName(html) {
  const limpio = sinGuiones(html);
  const ids = new Set([...limpio.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const paraLabel = new Set([...limpio.matchAll(/<label\b[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]));
  const faltas = [];
  const conNombreDeAtributo = (tag) => {
    if ((atributo(tag, "aria-label") ?? "").trim()) return true;
    const por = atributo(tag, "aria-labelledby");
    return por !== null && por.split(/\s+/).some((id) => ids.has(id));
  };
  for (const m of limpio.matchAll(/<(button|a|summary|select|textarea)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const [, nombre, resto, inner] = m;
    const tag = `<${nombre}${resto}>`;
    if (nombre.toLowerCase() === "a" && !tieneAtributo(tag, "href")) continue;
    if (/\saria-hidden="true"/.test(tag) || /\stype="hidden"/.test(tag)) continue;
    if (conNombreDeAtributo(tag) || visibleText(inner) || (atributo(tag, "title") ?? "").trim()) continue;
    const id = atributo(tag, "id");
    if ((nombre === "select" || nombre === "textarea") && id && paraLabel.has(id)) continue;
    if ((nombre === "select" || nombre === "textarea") && dentroDeLabel(limpio, m.index)) continue;
    faltas.push(tag.slice(0, 80));
  }
  for (const m of limpio.matchAll(/<input\b([^>]*)>/gi)) {
    const tag = m[0];
    const tipo = (atributo(tag, "type") ?? "text").toLowerCase();
    if (tipo === "hidden") continue;
    if (conNombreDeAtributo(tag) || (atributo(tag, "title") ?? "").trim()) continue;
    if (["submit", "button", "reset"].includes(tipo) && (atributo(tag, "value") ?? "").trim()) continue;
    if (tipo === "image" && (atributo(tag, "alt") ?? "").trim()) continue;
    const id = atributo(tag, "id");
    if (id && paraLabel.has(id)) continue;
    if (dentroDeLabel(limpio, m.index)) continue;
    faltas.push(tag.slice(0, 80));
  }
  return faltas;
}

/** Whether the position sits inside a `<label>` that has not closed yet. */
function dentroDeLabel(html, posicion) {
  const antes = html.slice(0, posicion);
  return antes.lastIndexOf("<label") > antes.lastIndexOf("</label>");
}

/** The classes of the messages that report what an action did: a person who cannot see them appear must hear them. */
export const ACTION_MESSAGE_CLASSES = Object.freeze(["acuse", "reg-malo", "pap-aviso", "cont-aviso"]);

/**
 * 4.1.3: a message that appears after an action sits in a live region (`role="alert"`, `role="status"` or `aria-live`).
 * The check is on the element itself; it is also the one place the region has to be declared, so it does not walk ancestors.
 * @returns {string[]} each action message outside a live region.
 */
export function messagesOutsideLiveRegion(html) {
  const clases = new Set(ACTION_MESSAGE_CLASSES);
  const faltas = [];
  for (const m of sinGuiones(html).matchAll(/<(\w+)\b([^>]*\sclass="([^"]*)"[^>]*)>/g)) {
    if (!m[3].split(/\s+/).some((c) => clases.has(c))) continue;
    if (/\srole="(?:alert|status|log)"/.test(m[2]) || /\saria-live="(?:polite|assertive)"/.test(m[2])) continue;
    faltas.push(`<${m[1]} class="${m[3]}">`);
  }
  // A script that writes into an element after an action (innerHTML / textContent) writes into a live region too.
  for (const s of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const v of s[1].matchAll(/(?:var|let|const)\s+(\w+)\s*=\s*document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (!new RegExp(`\\b${v[1]}\\.(?:innerHTML|textContent)\\s*=`).test(s[1])) continue;
      const tag = new RegExp(`<\\w+\\b[^>]*\\sid="${v[2]}"[^>]*>`).exec(html)?.[0] ?? "";
      if (!/\srole="(?:alert|status|log)"|\saria-live="(?:polite|assertive)"/.test(tag)) faltas.push(`#${v[2]} (filled by a script)`);
    }
  }
  return faltas;
}

/**
 * 3.3.1: a field with an error says so. The message has an id that a field's `aria-describedby` names, and that field is
 * `aria-invalid="true"`; a field marked invalid has a message to point to. A message about something that has no field
 * (a category whose limit rules, a row that was never offered) declares it with `data-sin-campo`: the only way out.
 * @returns {string[]} each message nobody points to, and each invalid field with no message.
 */
export function fieldErrorFaults(html) {
  const limpio = sinGuiones(html);
  const faltas = [];
  const apuntados = new Set();
  const ids = new Set([...limpio.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of limpio.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)) {
    const invalido = atributo(m[0], "aria-invalid") === "true";
    const por = (atributo(m[0], "aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    por.forEach((id) => apuntados.add(id));
    if (invalido && !por.some((id) => ids.has(id))) faltas.push(`a field is aria-invalid with no message to describe it: ${m[0].slice(0, 70)}`);
  }
  for (const m of limpio.matchAll(/<(\w+)\b([^>]*\sclass="[^"]*\b(?:reg-error|esc-error)\b[^"]*"[^>]*)>/g)) {
    if (tieneAtributo(m[0], "data-sin-campo")) continue;
    const id = atributo(m[2], "id");
    if (!id || !apuntados.has(id)) faltas.push(`an error message no field points to: ${m[0].slice(0, 70)}`);
  }
  return faltas;
}

/** The roles Chrome's accessibility tree gives to what a person operates: each one needs a name (4.1.2, 1.1.1). */
export const NAMED_ROLES = Object.freeze(["button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton", "menuitem", "tab", "listbox", "DisclosureTriangle", "image"]);

/**
 * `getFullAXTree` lists nodes in no document order, so the heading rule walks the tree from its root: an ignored
 * node is still walked (its children may not be ignored). A flat list with no `childIds` is taken as already ordered.
 */
function inDocumentOrder(nodes) {
  if (!nodes.some((n) => n.childIds)) return nodes;
  const porId = new Map(nodes.map((n) => [n.nodeId, n]));
  const hijos = new Set(nodes.flatMap((n) => n.childIds ?? []));
  const orden = [];
  const visitar = (n) => { orden.push(n); for (const id of n.childIds ?? []) if (porId.has(id)) visitar(porId.get(id)); };
  for (const raiz of nodes.filter((n) => !hijos.has(n.nodeId))) visitar(raiz);
  return orden;
}

/**
 * The rules only a rendered page can judge, read from Chrome's accessibility tree (`Accessibility.getFullAXTree`):
 * every control, link and image has a name, and no heading skips a level.
 * @param {{ignored?: boolean, role?: {value: string}, name?: {value: string}, properties?: {name: string, value: {value: unknown}}[]}[]} nodes
 * @returns {{rule: string, detail: string}[]}
 */
export function judgeAxTree(nodes) {
  const findings = [];
  let anterior = 0;
  for (const n of inDocumentOrder(nodes)) {
    if (n.ignored) continue;
    const rol = n.role?.value;
    if (NAMED_ROLES.includes(rol) && !String(n.name?.value ?? "").trim()) findings.push({ rule: "a11y-ax-nombre", detail: `a ${rol} has no accessible name` });
    if (rol === "heading") {
      const nivel = Number(n.properties?.find((p) => p.name === "level")?.value?.value);
      if (anterior && nivel > anterior + 1) findings.push({ rule: "a11y-ax-encabezados", detail: `h${anterior} → h${nivel} (“${String(n.name?.value ?? "").slice(0, 40)}”)` });
      anterior = nivel;
    }
  }
  return findings;
}

/** 2.5.8 Target Size (Minimum): a target under this many CSS px on a side needs the spacing exception. */
export const MIN_TARGET_PX = 24;

/**
 * What the browser measured on one page and combination, as findings: targets under 24 × 24 px that fail the spacing
 * exception, an `<html>` without Spanish, and animations still running when the person asked for reduced motion.
 * @param {{objetivosMenores24: {que: string, ancho: number, alto: number}[], lang: string, animacionesConReduccion: string[]}} lectura
 */
export function judgeRendered(lectura) {
  const findings = [];
  for (const o of lectura.objetivosMenores24) findings.push({ rule: "a11y-objetivo-24", detail: `${o.que} is ${o.ancho} × ${o.alto} px (minimum ${MIN_TARGET_PX} × ${MIN_TARGET_PX}, with no room around it)` });
  if (!/^es(-|$)/i.test(lectura.lang)) findings.push({ rule: "a11y-idioma", detail: `document language is “${lectura.lang}”` });
  for (const a of lectura.animacionesConReduccion) findings.push({ rule: "a11y-movimiento-reducido", detail: `still animating with prefers-reduced-motion: reduce: ${a}` });
  return findings;
}

/**
 * The closed list of what the rendered page breaks today: exported file → rules. ONLY SHRINKS, like CLOSED_LIST_PAGES;
 * the harness reads it for the rules judged in the browser, which the fast batch cannot run.
 */
export const CLOSED_LIST_RENDERED = Object.freeze({
});

/**
 * The structure and text rules a page breaks, each as `{ rule, detail }`.
 * Text findings use the `juzgarPagina` id (the closed phrase list) as the rule.
 */
export function checkPage(html) {
  const findings = [];
  const h1 = countH1(html);
  if (h1 !== 1) findings.push({ rule: "h1-unico", detail: `${h1} h1 titles (must be one)` });
  const llenos = countFilledButtons(html);
  if (llenos > 1) findings.push({ rule: "boton-lleno-unico", detail: `${llenos} filled buttons (one main action)` });
  if (barWithoutDestination(html)) findings.push({ rule: "destino-marcado", detail: "the top bar marks no destination" });
  for (const h of juzgarPagina(html)) findings.push({ rule: h.id, detail: h.fragmento });
  for (const v of sizesOffScale(html)) findings.push({ rule: "escala-del-text-svg", detail: `size ${v} outside the scale` });
  for (const v of languageFaults(html)) findings.push({ rule: "a11y-idioma", detail: v });
  for (const v of headingSkips(html)) findings.push({ rule: "a11y-encabezados", detail: `heading skips a level: ${v}` });
  for (const v of motionOutsideReducedMotion(html)) findings.push({ rule: "a11y-movimiento", detail: `motion outside prefers-reduced-motion: ${v}` });
  for (const v of controlsWithoutName(html)) findings.push({ rule: "a11y-nombre", detail: `no accessible name: ${v}` });
  for (const v of messagesOutsideLiveRegion(html)) findings.push({ rule: "a11y-region-viva", detail: `action message outside a live region: ${v}` });
  for (const v of fieldErrorFaults(html)) findings.push({ rule: "a11y-campo-error", detail: v });
  return findings;
}

/**
 * Compares a page's findings with its closed-list entry.
 * @param {string} page  the exported file name (the list key).
 * @param {{rule:string}[]} findings  what `checkPage` found.
 * @param {Record<string, string[]>} heredadas  the closed list.
 * @returns {{uncovered: string[], stale: string[]}} broken rules the list does not cover, and list entries that already pass.
 */
export function compareWithClosedList(page, findings, heredadas = CLOSED_LIST_PAGES) {
  const rotas = new Set(findings.map((h) => h.rule));
  const listadas = new Set(heredadas[page] ?? []);
  return {
    uncovered: [...rotas].filter((r) => !listadas.has(r)).sort(),
    stale: [...listadas].filter((r) => !rotas.has(r)).sort(),
  };
}

/**
 * The closed list: exported file → rules it breaks today. ONLY SHRINKS (see the header).
 * Generated by `tests/herramientas/arnes-visual.mjs` over both synthetic exports.
 */
export const CLOSED_LIST_PAGES = Object.freeze({
});

// ── Colors ──────────────────────────────────────────────────────────────────────────────────────────────
// A CODE rule (FINC-47): production code takes its colours from the shared base,
// `scripts/lib/pagina-local.mjs` (the `TOKENS_DE_COLOR` tokens). A literal colour in any other file under
// `scripts/` is a copy that does not follow the light and dark theme. It counts three- and six-digit hex
// values and the rgb and hsl functions; HTML entities (`&#124;`) are not colours.

/** The shared base: the only legal source of a literal colour. */
export const SHARED_COLOR_BASE = "scripts/lib/pagina-local.mjs";

const LITERAL_DE_COLOR = /(?<![&\w])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-fA-F\w])|\brgba?\(|\bhsla?\(/g;

/** How many literal colours a code text has. */
export function countLiteralColors(text) {
  return (text.match(LITERAL_DE_COLOR) ?? []).length;
}

/**
 * The closed colour list: file → how many literal colours it has TODAY. Each entry is the exact count:
 * when the file drops, its entry must drop too (the test requires it); when it rises, it is red. ONLY SHRINKS.
 */
export const CLOSED_LIST_COLORS = Object.freeze({
  "scripts/lib/app-local/pantallas/aparatos.mjs": 1,
  "scripts/lib/app-local/pantallas/corregir.mjs": 1,
  "scripts/lib/aserciones.mjs": 2,
  "scripts/lib/checklist-html.mjs": 22,
  "scripts/lib/cobertura-declarada.mjs": 15,
  "scripts/lib/cobertura-pagina.mjs": 18,
  "scripts/lib/descargas-pagina.mjs": 20,
  "scripts/lib/escenarios-html.mjs": 14,
  "scripts/lib/icono-finanzas.mjs": 2,
  "scripts/lib/lenguaje-claro.mjs": 1,
  "scripts/lib/pagos-pantalla.mjs": 6,
  "scripts/lib/propuestas.mjs": 1,
  "scripts/lib/qr.mjs": 2,
  "scripts/lib/relectura-columna.mjs": 1,
  "scripts/lib/relectura-franja.mjs": 1,
  "scripts/lib/tablero.mjs": 49,
});

/**
 * The colour rule's faults. `files` = `{path, text}` for ALL production code under `scripts/`.
 * @returns {string[]} one sentence per fault; empty = the rule holds.
 */
export function colorFaults(files, heredados = CLOSED_LIST_COLORS) {
  const fallas = [];
  for (const { path, text } of files) {
    if (path === SHARED_COLOR_BASE) continue;
    const n = countLiteralColors(text);
    const techo = heredados[path] ?? 0;
    if (n > techo) fallas.push(`${path} has ${n} literal colours and its ceiling is ${techo}: use the tokens of ${SHARED_COLOR_BASE}`);
    else if (n < techo) fallas.push(`${path} dropped to ${n} literal colours (ceiling ${techo}): lower its entry in CLOSED_LIST_COLORS`);
  }
  const presentes = new Set(files.map((a) => a.path));
  for (const path of Object.keys(heredados)) if (!presentes.has(path)) fallas.push(`${path} is in CLOSED_LIST_COLORS but no longer exists: remove it`);
  return fallas;
}
