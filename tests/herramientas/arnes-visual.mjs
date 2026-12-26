#!/usr/bin/env node
// arnes-visual — the visual harness. It exports the synthetic pages (the app and the dashboard, both on
// synthetic households), photographs each one in a real Chrome at 1100, 430, 390 and 320 px in light and dark (the whole
// page and the first screen), measures them, judges the HTML rules over the whole export, and writes contact
// sheets. A development tool: it is NOT in the CI gate (the picture step), and it adds no npm dependency:
// Node's built-in WebSocket speaks the Chrome DevTools Protocol to a locally installed Chrome.
//
// Usage:
//   node tests/herramientas/arnes-visual.mjs [--out <dir>] [--only <text>] [--no-captures]
//     --out         output folder. Default: a new folder under os.tmpdir(), because the ledger guard
//                      only accepts a ledger under the code tree or the system temp (scripts/lib/confinamiento.mjs).
//     --only <text>   only the pages whose file name contains the text.
//     --no-captures   export and judge the rules only; no browser is started.
//
// Writes, under the output folder:
//   exported/app/*.html, exported/tablero/*.html     the synthetic pages, as the exporters write them
//   captures/<ancho>-<tema>/<page>.png               the whole page (up to 12000 px tall)
//   captures/<ancho>-<tema>/<page>.primera.png       the first screen: 800 px at 1100, 932 at 430, 844 at 390, 568 at 320
//   sheets/<ancho>-<tema>-<n>.png                       contact sheets of the first screens
//   measures.json                                        per page and combination: height, overflow, h1, filled buttons, the
//                                                       first screen's figure and act, chart text sizes, small targets
//   rules.json                                        the HTML rules over the export, against the closed list
// Exit: 0 ok · 1 a rule breaks outside the closed list, or a closed-list entry no longer breaks · 2 usage · 3 no Chrome.

import { spawnSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkPage, compareWithClosedList, CLOSED_LIST_PAGES, CLOSED_LIST_RENDERED, SCALE_PX, colorFaults, judgeAxTree, judgeRendered } from "./arnes-reglas.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The three iPhone widths that bracket the range: the SE (320), the common 390 and the Max (430), beside the Mac window.
const ANCHOS = { 1100: { alto: 800 }, 430: { alto: 932 }, 390: { alto: 844 }, 320: { alto: 568 } };
const TEMAS = ["claro", "oscuro"];
const ALTO_MAXIMO = 12000;
const EXPORTADORES = {
  app: join(RAIZ, "tests", "herramientas", "app-local-sintetica.mjs"),
  tablero: join(RAIZ, "tests", "herramientas", "tablero-hogar-sintetico.mjs"),
};
const BANDERAS = new Set(["--out", "--only", "--no-captures"]);

function readArguments(argv) {
  const opciones = { salida: null, solo: null, noCaptures: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!BANDERAS.has(a)) throw new Error(`unknown flag «${a}»; the valid ones are ${[...BANDERAS].join(", ")}`);
    if (a === "--no-captures") opciones.noCaptures = true;
    else {
      const valor = argv[++i];
      if (valor === undefined) throw new Error(`${a} needs a value`);
      if (a === "--out") opciones.salida = resolve(valor);
      else opciones.solo = valor;
    }
  }
  return opciones;
}

/** Runs each exporter on its own folder; an exporter creates its ledgers in temporary folders inside it. */
function exportAll(salida) {
  const carpetas = {};
  for (const [nombre, script] of Object.entries(EXPORTADORES)) {
    const dir = join(salida, "exported", nombre);
    mkdirSync(dir, { recursive: true });
    const r = spawnSync(process.execPath, [script, dir], { stdio: ["ignore", "ignore", "inherit"] });
    if (r.status !== 0) throw new Error(`the ${nombre} exporter exited with ${r.status}`);
    carpetas[nombre] = dir;
  }
  return carpetas;
}

/** The exported pages: file name → path. A name repeated across exporters is an error. */
function pagesOf(carpetas, solo) {
  const pages = new Map();
  for (const dir of Object.values(carpetas)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".html")).sort()) {
      if (pages.has(f)) throw new Error(`dos exportadores escriben ${f}`);
      if (solo && !f.includes(solo)) continue;
      pages.set(f, join(dir, f));
    }
  }
  return pages;
}

// ── Chrome over CDP ──────────────────────────────────────────────────────────────────────────────────────
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms, que) {
  const hasta = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch {}
    if (Date.now() > hasta) throw new Error(`timed out waiting for ${que}`);
    await pause(100);
  }
}

function findChrome() {
  for (const nombre of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const r = spawnSync("sh", ["-c", `command -v ${nombre}`], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

/** Opens Chrome on a port it picks (`--remote-debugging-port=0`) and attaches to the first tab. */
async function openChrome(perfil, ejecutable) {
  const proceso = spawn(ejecutable, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${perfil}`, "about:blank"], { stdio: "ignore" });
  const puerto = await waitFor(() => readFileSync(join(perfil, "DevToolsActivePort"), "utf8").split("\n")[0], 20000, "Chrome's port");
  const pestana = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page"), 20000, "the tab");
  const ws = new WebSocket(pestana.webSocketDebuggerUrl);
  await new Promise((resolver, rechazar) => { ws.addEventListener("open", resolver); ws.addEventListener("error", rechazar); });
  let siguiente = 0;
  const pendientes = new Map();
  const eventos = [];
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pendientes.has(m.id)) { pendientes.get(m.id)(m); pendientes.delete(m.id); }
    else if (m.method) for (const e of [...eventos]) if (e.metodo === m.method) { eventos.splice(eventos.indexOf(e), 1); e.resolver(m); }
  });
  const cdp = (method, params = {}) => new Promise((resolver, rechazar) => {
    const id = ++siguiente;
    pendientes.set(id, (m) => (m.error ? rechazar(new Error(`${method}: ${m.error.message}`)) : resolver(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  /** Espera un evento; el que llega antes de pedirlo no se pierde porque la espera se registra primero. */
  const evento = (metodo, ms = 8000) => {
    let resolver;
    const p = new Promise((r) => { resolver = r; });
    eventos.push({ metodo, resolver });
    return Promise.race([p, pause(ms).then(() => null)]);
  };
  await cdp("Page.enable");
  return {
    cdp,
    evento,
    /** Closes Chrome and waits for it to exit: otherwise its profile is still being written and cannot be removed. */
    cerrar() {
      try { ws.close(); } catch {}
      return new Promise((resolver) => {
        proceso.once("exit", resolver);
        proceso.kill();
        setTimeout(resolver, 5000);
      });
    },
  };
}

/** What is measured on a loaded page. It runs inside Chrome and returns JSON. */
const MEDIR_JS = `(() => {
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const fuera = (e) => !e.closest('nav, .cabeza, .tabbar');
  const q = (s) => [...document.querySelectorAll(s)].filter(visible);
  const h1 = q('h1');
  const llenos = q('button.is-filled, a.k-boton.is-filled');
  const marcado = document.querySelector('nav a[aria-current="page"]');
  const svgs = [];
  for (const t of q('svg text')) {
    const svg = t.ownerSVGElement; const vb = svg.viewBox && svg.viewBox.baseVal;
    const escala = vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1;
    svgs.push(Math.round(parseFloat(getComputedStyle(t).fontSize) * escala * 10) / 10);
  }
  // A tap lands on a checkbox's or radio's label, so the label is the target; a link inside a sentence is not
  // a separate target (WCAG 2.5.8 exempts inline links), so only a link that owns its line counts.
  const alto = (e) => ((e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) || e).getBoundingClientRect().height;
  const enFrase = (e) => e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.parentElement.innerText.trim() !== e.innerText.trim();
  const objetivos = q('a, button, input:not([type=hidden]), select, summary').filter(fuera).filter((e) => !enFrase(e) && alto(e) < 44).length;
  // WCAG 2.5.8: a target under 24 × 24 px passes only if a 24 px circle on its centre touches no other target (or the
  // circle of another small one). Checkboxes and radios are measured as their label, as above.
  const blanco = (e) => (e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) || e;
  const cajas = [...new Set(q('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link]').map(blanco))].map((e) => ({ e, r: e.getBoundingClientRect() }));
  const dist = (c, r) => Math.hypot(Math.max(r.left - c.x, 0, c.x - r.right), Math.max(r.top - c.y, 0, c.y - r.bottom));
  const chico = (b) => b.r.width < 24 || b.r.height < 24;
  const menores24 = cajas.filter((b) => chico(b) && !enFrase(b.e)).filter((b) => {
    const c = { x: b.r.left + b.r.width / 2, y: b.r.top + b.r.height / 2 };
    return cajas.some((o) => o !== b && !b.e.contains(o.e) && !o.e.contains(b.e) && (chico(o) ? Math.hypot(o.r.left + o.r.width / 2 - c.x, o.r.top + o.r.height / 2 - c.y) < 24 : dist(c, o.r) < 12));
  }).map((b) => ({ que: b.e.tagName.toLowerCase() + (b.e.getAttribute('href') ? '[href=' + b.e.getAttribute('href').slice(0, 30) + ']' : '') + ' “' + (b.e.innerText || b.e.getAttribute('aria-label') || b.e.name || '').trim().slice(0, 24) + '”', ancho: Math.round(b.r.width), alto: Math.round(b.r.height) }));
  // Figure: the first drawing or large figure outside the top bar. Act: the filled button, or the first button if there is none.
  const figura = q('figure, .grande, .kpi, svg').filter(fuera)[0];
  const botones = q('button, a.k-boton').filter(fuera);
  const acto = llenos[0] ?? botones[0];
  // Each board section heading: how many lines its text takes (distinct tops of its client rects).
  const cabeceras = q('.tablero [data-bloque] > h2, .tablero [data-bloque] > summary h2, .tablero [data-bloque] > .bloque-cab h2').map((h) => {
    const r = document.createRange(); r.selectNodeContents(h);
    return { texto: h.innerText.trim(), lineas: new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size };
  });
  // The board's first amount: the first figure of «Hoy» that carries a number, wherever the card puts it.
  const cifras = q('.hoy [data-kpi] .v, .hoy .grande').filter(fuera);
  const cabeza = h1[0] ? h1[0].getBoundingClientRect().bottom + scrollY : null;
  return JSON.stringify({
    alto: document.documentElement.scrollHeight, ancho: document.documentElement.scrollWidth, anchoVentana: innerWidth,
    teEspera: ((document.body.innerText || '').match(/Te espera/g) || []).length,
    palabras: (document.body.innerText || '').split(/\\s+/).filter(Boolean).length,
    h1: h1.length, h1Texto: h1[0] ? h1[0].innerText.trim().slice(0, 80) : null, h1Fondo: cabeza,
    llenos: llenos.length, destino: marcado ? marcado.innerText.trim() : null,
    cabeceras, svgPx: svgs, objetivosPequenos: objetivos, objetivosMenores24: menores24, lang: document.documentElement.lang,
    figuraTope: figura ? figura.getBoundingClientRect().top + scrollY : null,
    actoTope: acto ? acto.getBoundingClientRect().top + scrollY : null,
    primeraCifraTope: cifras.length ? Math.min(...cifras.map((e) => e.getBoundingClientRect().top + scrollY)) : null,
  });
})()`;

/** The numbers the first-screen judgement needs; the verdict is separate and no magic threshold lives here. */
function measuresOf(m, altoPrimera) {
  const tope = [m.figuraTope, m.actoTope].filter((v) => v !== null);
  return {
    alto: m.alto,
    desbordeHorizontal: m.ancho > m.anchoVentana + 1,
    palabras: m.palabras,
    teEspera: m.teEspera,
    h1: m.h1,
    h1Texto: m.h1Texto,
    llenos: m.llenos,
    destino: m.destino,
    svgPx: { minimo: m.svgPx.length ? Math.min(...m.svgPx) : null, maximo: m.svgPx.length ? Math.max(...m.svgPx) : null, fuera: [...new Set(m.svgPx.filter((px) => !SCALE_PX.some((e) => Math.abs(e - px) < 0.6)))] },
    objetivosPequenos: m.objetivosPequenos,
    cabeceras: m.cabeceras,
    objetivosMenores24: m.objetivosMenores24,
    lang: m.lang,
    primeraPantalla: {
      altoPrimera,
      figuraTope: m.figuraTope,
      actoTope: m.actoTope,
      primeraCifraTope: m.primeraCifraTope,
      h1Fondo: m.h1Fondo,
      // What the contract asks (docs/design-language.md): the main figure or the main act starts inside the first screen.
      cabeLaFigura: tope.length > 0 && Math.min(...tope) < altoPrimera,
    },
  };
}

async function photograph(chrome, archivo, nombre, ancho, tema, salida) {
  const { alto: altoPrimera } = ANCHOS[ancho];
  await chrome.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: tema === "claro" ? "light" : "dark" }] });
  await chrome.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: altoPrimera, deviceScaleFactor: 1, mobile: ancho <= 480 });
  const carga = chrome.evento("Page.loadEventFired");
  await chrome.cdp("Page.navigate", { url: pathToFileURL(archivo).href });
  await carga;
  await pause(150);
  const { result } = await chrome.cdp("Runtime.evaluate", { expression: MEDIR_JS, returnByValue: true });
  const m = JSON.parse(result.value);
  const carpeta = join(salida, "captures", `${ancho}-${tema}`);
  mkdirSync(carpeta, { recursive: true });
  const todo = await chrome.cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: ancho, height: Math.min(m.alto, ALTO_MAXIMO), scale: 1 } });
  writeFileSync(join(carpeta, `${nombre}.png`), Buffer.from(todo.data, "base64"));
  const primera = await chrome.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: ancho, height: altoPrimera, scale: 1 } });
  writeFileSync(join(carpeta, `${nombre}.primera.png`), Buffer.from(primera.data, "base64"));
  const medidas = { nombre, ancho, tema, ...measuresOf(m, altoPrimera) };
  // The tree and the motion do not change with the width or the theme: they are read once per page.
  const arbol = ancho === LECTURA_UNICA.ancho && tema === LECTURA_UNICA.tema ? await readAccessibility(chrome, archivo) : null;
  medidas.a11y = [...judgeRendered({ objetivosMenores24: m.objetivosMenores24, lang: m.lang, animacionesConReduccion: arbol?.animaciones ?? [] }), ...(arbol ? judgeAxTree(arbol.nodos) : [])];
  return medidas;
}

const LECTURA_UNICA = { ancho: 390, tema: "claro" };

/**
 * Chrome's own accessibility tree of the page, and what still animates when the person asked for less motion
 * (`prefers-reduced-motion: reduce`, set by emulation: it needs a fresh load because the guard is a media query).
 */
async function readAccessibility(chrome, archivo) {
  await chrome.cdp("Accessibility.enable");
  const { nodes } = await chrome.cdp("Accessibility.getFullAXTree");
  await chrome.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  const carga = chrome.evento("Page.loadEventFired");
  await chrome.cdp("Page.navigate", { url: pathToFileURL(archivo).href });
  await carga;
  await pause(250);
  const { result } = await chrome.cdp("Runtime.evaluate", {
    expression: "JSON.stringify(document.getAnimations().filter((a) => a.playState === 'running').map((a) => (a.animationName || a.transitionProperty || a.constructor.name) + ' (' + a.constructor.name + ')'))",
    returnByValue: true,
  });
  return { nodos: nodes, animaciones: JSON.parse(result.value) };
}

/** A contact sheet: the first screens in a grid, each with its name below. */
async function contactSheet(chrome, salida, nombre, pages, ancho, tema) {
  const celdas = pages.map((p) => `<figure><img src="${pathToFileURL(join(salida, "captures", `${ancho}-${tema}`, `${p}.primera.png`)).href}" alt=""><figcaption>${p}</figcaption></figure>`).join("");
  const archivo = join(salida, "sheets", `${nombre}.html`);
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#777;font:12px system-ui;color:#fff;padding:8px;display:grid;grid-template-columns:repeat(6,1fr);gap:8px;width:1500px}figure{margin:0;background:#333;padding:4px}img{width:100%;display:block}figcaption{font-family:monospace;font-size:11px;padding-top:4px;overflow-wrap:anywhere}</style>${celdas}`);
  const carga = chrome.evento("Page.loadEventFired");
  await chrome.cdp("Emulation.setDeviceMetricsOverride", { width: 1500, height: 800, deviceScaleFactor: 1, mobile: false });
  await chrome.cdp("Page.navigate", { url: pathToFileURL(archivo).href });
  await carga;
  await pause(400);
  const { result } = await chrome.cdp("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true });
  const alto = Math.min(result.value, ALTO_MAXIMO);
  const foto = await chrome.cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1500, height: alto, scale: 1 } });
  writeFileSync(join(salida, "sheets", `${nombre}.png`), Buffer.from(foto.data, "base64"));
}

function judgeRules(pages) {
  const todas = {};
  const uncovered = [];
  const stale = [];
  for (const [f, path] of pages) {
    const findings = checkPage(readFileSync(path, "utf8"));
    todas[f] = [...new Set(findings.map((h) => `${h.rule}: ${h.detail}`))];
    const { uncovered: n, stale: y } = compareWithClosedList(f, findings, CLOSED_LIST_PAGES);
    if (n.length) uncovered.push({ page: f, rules: n });
    if (y.length) stale.push({ page: f, rules: y });
  }
  // An entry whose page is no longer exported is also surplus: the list only shrinks.
  for (const f of Object.keys(CLOSED_LIST_PAGES)) if (!pages.has(f)) stale.push({ page: f, rules: ["the page is no longer exported"] });
  // The code rule: no literal colour outside the shared base (the closed colour list).
  const code = readdirSync(join(RAIZ, "scripts"), { recursive: true })
    .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))
    .map((f) => ({ path: join("scripts", f).split("\\").join("/"), text: readFileSync(join(RAIZ, "scripts", f), "utf8") }));
  const colores = colorFaults(code);
  return { uncovered, stale, todas, colores };
}

/** The rules judged in the browser, per page: the union over the widths and themes, against CLOSED_LIST_RENDERED. */
function judgeRenderedPages(medidas, pages) {
  const porPagina = new Map();
  for (const m of medidas) {
    const f = `${m.nombre}.html`;
    const hallazgos = porPagina.get(f) ?? new Map();
    for (const h of m.a11y) hallazgos.set(`${h.rule}: ${h.detail}`, h);
    porPagina.set(f, hallazgos);
  }
  const uncovered = [];
  const stale = [];
  const todas = {};
  for (const f of pages.keys()) {
    const hallazgos = [...(porPagina.get(f)?.values() ?? [])];
    todas[f] = [...(porPagina.get(f)?.keys() ?? [])];
    const { uncovered: n, stale: y } = compareWithClosedList(f, hallazgos, CLOSED_LIST_RENDERED);
    if (n.length) uncovered.push({ page: f, rules: n });
    if (y.length) stale.push({ page: f, rules: y });
  }
  for (const f of Object.keys(CLOSED_LIST_RENDERED)) if (!pages.has(f)) stale.push({ page: f, rules: ["the page is no longer exported"] });
  return { uncovered, stale, todas };
}

async function main() {
  const opciones = readArguments(process.argv.slice(2));
  const salida = opciones.salida ?? mkdtempSync(join(tmpdir(), "finco-arnes-"));
  mkdirSync(salida, { recursive: true });
  const carpetas = exportAll(salida);
  const pages = pagesOf(carpetas, opciones.solo);
  console.log(`${pages.size} pages exported to ${salida}`);

  const rules = judgeRules(pages);
  writeFileSync(join(salida, "rules.json"), JSON.stringify(rules, null, 1));
  let code = 0;
  if (rules.colores.length) { code = 1; console.log(`LITERAL COLOURS outside the shared base: ${rules.colores.length} faults`); }
  if (rules.uncovered.length) { code = 1; console.log(`BROKEN RULES outside the closed list: ${rules.uncovered.length} pages`); }
  // Only a full export can tell that an entry no longer breaks.
  if (rules.stale.length && !opciones.solo) { code = 1; console.log(`CLOSED LIST with entries that no longer break: ${rules.stale.length} pages; remove them`); }

  if (!opciones.noCaptures) {
    const ejecutable = findChrome();
    if (!ejecutable) { console.error("No Chrome found: install it, or use --no-captures."); return 3; }
    const perfil = mkdtempSync(join(tmpdir(), "finco-arnes-perfil-"));
    const chrome = await openChrome(perfil, ejecutable);
    const medidas = [];
    try {
      for (const ancho of Object.keys(ANCHOS).map(Number)) {
        for (const tema of TEMAS) {
          const nombres = [...pages.keys()];
          for (const f of nombres) medidas.push(await photograph(chrome, pages.get(f), basename(f, ".html"), ancho, tema, salida));
          const tandas = [];
          for (let i = 0; i < nombres.length; i += 36) tandas.push(nombres.slice(i, i + 36).map((n) => basename(n, ".html")));
          for (const [i, grupo] of tandas.entries()) await contactSheet(chrome, salida, `${ancho}-${tema}-${String(i + 1).padStart(2, "0")}`, grupo, ancho, tema);
        }
      }
    } finally {
      await chrome.cerrar();
      rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    // FINC-218 primera-cifra: with income, a card and a statement but no movements this month, the board's first
    // amount starts inside the first screen (800 px at 1100) instead of below the dash block.
    for (const m of medidas.filter((x) => x.nombre === "app-sin-actividad" && x.ancho === 1100)) {
      const tope = m.primeraPantalla.primeraCifraTope;
      if (!(tope !== null && tope < m.primeraPantalla.altoPrimera)) { code = 1; console.log(`FIRST AMOUNT of app-sin-actividad (${m.tema}) at 1100 px is at ${tope}, not inside the first ${m.primeraPantalla.altoPrimera} px`); }
    }
    // FINC-218 tu-semana: the first button of «Tu semana» sits inside the first screen at 1100 and 390 px, and no matter
    // row repeats «Te espera» (the old heading plus a chip per row counted 8).
    for (const m of medidas.filter((x) => x.nombre === "semana" && (x.ancho === 1100 || x.ancho === 390))) {
      const tope = m.primeraPantalla.actoTope;
      if (!(tope !== null && tope < m.primeraPantalla.altoPrimera)) { code = 1; console.log(`FIRST BUTTON of semana (${m.tema}) at ${m.ancho} px is at ${tope}, not inside the first ${m.primeraPantalla.altoPrimera} px`); }
      if (m.teEspera !== 0) { code = 1; console.log(`«Te espera» appears ${m.teEspera} times on semana (${m.tema}, ${m.ancho} px); it should not label any row`); }
    }
    writeFileSync(join(salida, "measures.json"), JSON.stringify(medidas, null, 1));
    // FINC-218 cabeceras-telefono: under 760 px a board section heading takes one line; its description wraps below it.
    const partidas = medidas.filter((x) => x.ancho < 760).flatMap((x) => x.cabeceras.filter((c) => c.lineas > 1).map((c) => `${x.nombre} ${x.ancho} ${x.tema} «${c.texto}» ${c.lineas} lines`));
    if (partidas.length) { code = 1; console.log(`BOARD HEADINGS over one line under 760 px: ${partidas.length}\n${partidas.slice(0, 10).join("\n")}`); }
    const rendered = judgeRenderedPages(medidas, pages);
    writeFileSync(join(salida, "rules-rendered.json"), JSON.stringify(rendered, null, 1));
    if (rendered.uncovered.length) { code = 1; console.log(`BROKEN ACCESSIBILITY RULES (browser) outside the closed list: ${rendered.uncovered.length} pages`); }
    if (rendered.stale.length && !opciones.solo) { code = 1; console.log(`RENDERED CLOSED LIST with entries that no longer break: ${rendered.stale.length} pages; remove them`); }
    console.log(`${medidas.length} measurements (${Object.keys(ANCHOS).join(" and ")} px, light and dark)`);
  }
  console.log(code === 0 ? "rules: within the closed list" : "rules: see rules.json");
  return code;
}

try {
  process.exitCode = await main();
} catch (e) {
  if (e instanceof Error && /^unknown flag|needs a value/.test(e.message)) { console.error(e.message); process.exitCode = 2; }
  else { console.error(e); process.exitCode = 1; }
}
