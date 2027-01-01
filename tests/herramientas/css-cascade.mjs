// css-cascade — what a page's own CSS paints on an element at rest, judged over its HTML alone, for the page rules in
// `arnes-reglas.mjs`. A small HTML tree, the page's `<style>` rules and the cascade for one property: `!important`, then
// specificity, then order, with an inline `style` over every rule.
//
// It reads the selectors finco's pages write: type, class, id and attribute, the four combinators, `:not()`, `:is()`,
// `:where()`, `:has()` and the child-position classes. A selector that needs a state (`:hover`, `:focus`, `:checked`) or
// names a pseudo-element (`::before`) paints nothing on the element at rest, so it never matches. A media or container query
// is read as true: what it paints at some width counts. Pure: strings in, values out.

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
// The start tags that close an open `<p>`, as the HTML parser does: `<p><form>` makes the form the p's sibling.
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]);
const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/** The page as a tree of elements: `{ tag, attrs, classes, parent, children }`. A `<template>`'s content is not in it. */
export function parseHtml(html) {
  const root = { tag: "#root", attrs: new Map(), classes: new Set(), parent: null, children: [] };
  const elements = [];
  const stack = [root];
  const text = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|template)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, "<$1$2></$1>");
  for (const m of text.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g)) {
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.findLastIndex((e) => e.tag === tag);
      if (at > 0) stack.length = at;
      continue;
    }
    if (CLOSES_P.has(tag) && stack.at(-1).tag === "p") stack.pop();
    const attrs = new Map();
    for (const a of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? "");
    const parent = stack.at(-1);
    const el = { tag, attrs, classes: new Set((attrs.get("class") ?? "").split(/\s+/).filter(Boolean)), parent, children: [] };
    parent.children.push(el);
    elements.push(el);
    if (!VOID.has(tag)) stack.push(el);
  }
  return { root, elements };
}

/** Splits at each `sep` outside parentheses, brackets and quotes. */
function splitTopLevel(text, sep) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** The page's style rules in order, each `{ selectors, decls: [{ prop, value, important }] }`; rules inside `@media`, `@container` and `@supports` count. */
export function parseCss(css) {
  const rules = [];
  const walk = (text) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) return;
      const prelude = text.slice(i, open).slice(text.slice(i, open).lastIndexOf(";") + 1).replace(/^[\s}]+/, "").trim();
      let depth = 1, j = open + 1;
      for (; j < text.length && depth; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith("@")) { if (/^@(?:media|supports|container)\b/i.test(prelude)) walk(body); }
      else if (prelude) {
        const decls = splitTopLevel(body, ";").map((d) => {
          const colon = d.indexOf(":");
          const raw = d.slice(colon + 1).trim();
          return { prop: d.slice(0, colon).trim().toLowerCase(), value: raw.replace(/\s*!\s*important$/i, ""), important: /!\s*important$/i.test(raw) };
        }).filter((d) => d.prop);
        rules.push({ selectors: splitTopLevel(prelude, ","), decls });
      }
      i = j;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  return rules;
}

/** The text from `open` (a `(`) to its matching `)`, exclusive, and the index after it. */
function inParens(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    depth += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
    if (depth === 0) return [text.slice(open + 1, i), i + 1];
  }
  return [text.slice(open + 1), text.length];
}

const IDENT = /^-?[_a-zA-Z -￿][\w -￿-]*/;

/**
 * One complex selector as its compounds, left to right, each with the combinator that joins it to the one before (`comb`).
 * A relative selector (inside `:has()`) may open with a combinator; it is kept as `lead`.
 */
export function parseSelector(text) {
  const parts = [];
  let s = text.trim(), comb = null, lead = null;
  const newCompound = () => ({ comb, tag: null, ids: [], classes: [], attrs: [], pseudos: [], pseudoElement: false });
  let c = null;
  while (s.length) {
    const ws = /^\s+/.exec(s);
    if (ws) { s = s.slice(ws[0].length); if (c) { parts.push(c); c = null; comb = " "; } continue; }
    if (/^[>+~]/.test(s)) {
      if (c) { parts.push(c); c = null; }
      if (!parts.length && lead === null) lead = s[0]; else comb = s[0];
      s = s.slice(1);
      continue;
    }
    c ??= newCompound();
    if (s[0] === "*") { c.tag = "*"; s = s.slice(1); continue; }
    const tag = IDENT.exec(s);
    if (tag) { c.tag = tag[0].toLowerCase(); s = s.slice(tag[0].length); continue; }
    if (s[0] === "." || s[0] === "#") {
      const name = IDENT.exec(s.slice(1))?.[0] ?? "";
      (s[0] === "." ? c.classes : c.ids).push(name);
      s = s.slice(1 + name.length);
      continue;
    }
    if (s[0] === "[") {
      const end = s.indexOf("]");
      const m = /^\s*([^\s~|^$*=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*(i)?)?\s*$/i.exec(s.slice(1, end));
      c.attrs.push(m ? { name: m[1].toLowerCase(), op: m[2] ?? null, value: m[3] ?? m[4] ?? m[5] ?? "", nocase: !!m[6] } : { name: "", op: "never", value: "" });
      s = s.slice(end + 1);
      continue;
    }
    if (s[0] === ":") {
      const element = s[1] === ":";
      s = s.slice(element ? 2 : 1);
      const name = (IDENT.exec(s)?.[0] ?? "").toLowerCase();
      s = s.slice(name.length);
      let args = null;
      if (s[0] === "(") { const [inner, after] = inParens(s, 0); args = inner; s = s.slice(after); }
      if (element || LEGACY_PSEUDO_ELEMENTS.has(name)) c.pseudoElement = true;
      else c.pseudos.push({ name, args: ["not", "is", "where", "matches", "has"].includes(name) ? splitTopLevel(args ?? "", ",").map(parseSelector) : args });
      continue;
    }
    // A character this reader does not know: the selector never matches rather than matching too much.
    c.attrs.push({ name: "", op: "never", value: "" });
    s = s.slice(1);
  }
  if (c) parts.push(c);
  return { parts, lead: lead ?? " " };
}

/** `[ids, classes, types]` of a selector, as the cascade compares them. */
export function specificity(selector) {
  const total = [0, 0, 0];
  for (const p of selector.parts) {
    total[0] += p.ids.length;
    total[1] += p.classes.length + p.attrs.length;
    if (p.tag && p.tag !== "*") total[2]++;
    if (p.pseudoElement) total[2]++;
    for (const ps of p.pseudos) {
      if (ps.name === "where") continue;
      if (!Array.isArray(ps.args)) { total[1]++; continue; }
      const most = ps.args.map(specificity).sort(compare).at(-1) ?? [0, 0, 0];
      for (let k = 0; k < 3; k++) total[k] += most[k];
    }
  }
  return total;
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const siblingsOf = (el) => el.parent?.children ?? [];
const descendants = (el) => el.children.flatMap((ch) => [ch, ...descendants(ch)]);

function attrMatches(el, a) {
  if (a.op === "never" || !el.attrs.has(a.name)) return false;
  if (a.op === null) return true;
  const v = a.nocase ? el.attrs.get(a.name).toLowerCase() : el.attrs.get(a.name);
  const w = a.nocase ? a.value.toLowerCase() : a.value;
  switch (a.op) {
    case "=": return v === w;
    case "~=": return v.split(/\s+/).includes(w);
    case "|=": return v === w || v.startsWith(`${w}-`);
    case "^=": return w !== "" && v.startsWith(w);
    case "$=": return w !== "" && v.endsWith(w);
    case "*=": return w !== "" && v.includes(w);
    default: return false;
  }
}

function pseudoMatches(el, ps, memo) {
  const hermanos = siblingsOf(el);
  const i = hermanos.indexOf(el);
  const mismos = hermanos.filter((h) => h.tag === el.tag);
  switch (ps.name) {
    case "not": return !ps.args.some((s) => matches(el, s, memo));
    case "is": case "where": case "matches": return ps.args.some((s) => matches(el, s, memo));
    case "has": {
      let porElemento = memo.get(ps);
      if (!porElemento) memo.set(ps, (porElemento = new Map()));
      if (!porElemento.has(el)) porElemento.set(el, ps.args.some((rel) => hasRelative(el, rel, memo)));
      return porElemento.get(el);
    }
    case "root": return el.tag === "html";
    case "first-child": return i === 0;
    case "last-child": return i === hermanos.length - 1;
    case "only-child": return hermanos.length === 1;
    case "first-of-type": return mismos[0] === el;
    case "last-of-type": return mismos.at(-1) === el;
    case "only-of-type": return mismos.length === 1;
    default: return false;
  }
}

function compoundMatches(el, c, memo, scope) {
  if (c.scope) return el === scope;
  if (el.tag === "#root" || c.pseudoElement) return false;
  if (c.tag && c.tag !== "*" && c.tag !== el.tag) return false;
  if (c.ids.some((id) => el.attrs.get("id") !== id)) return false;
  if (c.classes.some((k) => !el.classes.has(k))) return false;
  if (c.attrs.some((a) => !attrMatches(el, a))) return false;
  return c.pseudos.every((ps) => pseudoMatches(el, ps, memo));
}

function matchesFrom(el, parts, k, memo, scope) {
  if (!el || !compoundMatches(el, parts[k], memo, scope)) return false;
  if (k === 0) return true;
  const hermanos = siblingsOf(el);
  const i = hermanos.indexOf(el);
  switch (parts[k].comb) {
    case ">": return matchesFrom(el.parent, parts, k - 1, memo, scope);
    case "+": return i > 0 && matchesFrom(hermanos[i - 1], parts, k - 1, memo, scope);
    case "~": return hermanos.slice(0, i).some((h) => matchesFrom(h, parts, k - 1, memo, scope));
    default:
      for (let p = el.parent; p; p = p.parent) if (matchesFrom(p, parts, k - 1, memo, scope)) return true;
      return false;
  }
}

/** Whether a parsed selector matches the element. `memo` keeps each `:has()` answer for the page being judged. */
export function matches(el, selector, memo = new Map()) {
  return selector.parts.length > 0 && matchesFrom(el, selector.parts, selector.parts.length - 1, memo, null);
}

/** `:has(rel)`: some element the relative selector reaches from `el` matches it, `el` standing in for `:scope`. */
function hasRelative(el, rel, memo) {
  if (!rel.parts.length) return false;
  const parts = [{ scope: true }, { ...rel.parts[0], comb: rel.lead }, ...rel.parts.slice(1)];
  const hermanos = siblingsOf(el);
  const despues = hermanos.slice(hermanos.indexOf(el) + 1);
  const alcance = rel.lead === " " || rel.lead === ">" ? descendants(el) : despues.flatMap((h) => [h, ...descendants(h)]);
  return alcance.some((x) => matchesFrom(x, parts, parts.length - 1, memo, el));
}

/**
 * The page read once for the cascade: its tree and its rules with their selectors parsed. `valueOf(el, props)` is the value
 * that wins for the element among the declarations of any of `props` (a shorthand and its longhand), or null.
 */
export function readPage(html) {
  const { root, elements } = parseHtml(html);
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  const rules = parseCss(css).map((r) => ({ ...r, parsed: r.selectors.map(parseSelector) }));
  const memo = new Map();
  function valueOf(el, props) {
    let best = null;
    // Declarations arrive in document order, so a tie in importance and specificity goes to the later one.
    const consider = (d, spec) => {
      const important = d.important ? 1 : 0;
      if (!best || important > best.important || (important === best.important && compare(spec, best.spec) >= 0)) best = { important, spec, value: d.value };
    };
    for (const r of rules) {
      const own = r.decls.filter((d) => props.includes(d.prop));
      if (!own.length) continue;
      const spec = r.parsed.filter((s) => matches(el, s, memo)).map(specificity).sort(compare).at(-1);
      if (spec) for (const d of own) consider(d, spec);
    }
    const inline = el.attrs.get("style");
    if (inline) for (const d of (parseCss(`x{${inline}}`)[0]?.decls ?? []).filter((x) => props.includes(x.prop))) consider(d, [Infinity, 0, 0]);
    return best?.value ?? null;
  }
  return { root, elements, valueOf };
}
