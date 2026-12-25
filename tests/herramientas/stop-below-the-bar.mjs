// stop-below-the-bar — opens a page of the local app at a fragment, as a link does, in headless Chrome frames of the Mac
// window and phone sizes, and reads where the linked element stopped against the sticky top bar.
//
// Only a renderer sees it: the bar is sticky and the browser scrolls the linked element to the window's top edge. Each
// view is a frame of its own size in one headless Chrome, because headless Chrome makes no window narrower than 500 px;
// a frame opened at a fragment scrolls to it as a tab does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { versionDeCabeza } from "../../scripts/lib/app-local/pantallas/marco.mjs";
import { caraEnLaMac } from "../../scripts/lib/app-local/pantallas/quien.mjs";
import { caraDelHogar } from "../../scripts/lib/hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "../../scripts/lib/personas-hogar.mjs";
import { claseDeRuta } from "../../scripts/lib/rutas-hogar.mjs";
import { CUENTA_SINT } from "./stubs-tablero.mjs";

const PARTNER = "pareja@ejemplo.invalid";
const PEOPLE = [
  { login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PARTNER, persona: "pareja", nombre: "Pareja sintética", rol: "escritura" },
];
const partnerJudge = (m, r, c) => ({ ok: juzgarPermisoHogar({ login: PARTNER, metodo: m, ruta: r, cuerpo: c }, PEOPLE).ok, clase: claseDeRuta(m, r, c) });

/** The page as the household door serves it to the partner's phone, with its identity row «Estás como: Pareja sintética». */
export const onThePartnersPhone = (page) => caraDelHogar(page, { persona: { nombre: PEOPLE[1].nombre, rol: PEOPLE[1].rol }, clase: partnerJudge });

/**
 * The page as the Mac window shows it: the window marks its pages before they load (scripts/ventana-mac/Ventana.swift,
 * a script at document start), and the mark shows the update control beside the version.
 */
const inTheWindow = (page) => {
  const marked = page.replace(/<html\b/, '<html data-ventana="1"');
  assert.notEqual(marked, page, "the page has a root element for the window to mark");
  return marked;
};

/**
 * The page as the window shows it on code edited after its last version: the served page has no version record, so
 * its chip is swapped for the longest one the bar draws up to 760 px, «⊘ editado sin versión».
 */
const onEditedCode = (page) => {
  const chip = /<a class="version"[^>]*>[\s\S]*?<\/a>/;
  assert.match(page, chip, "the page has the version chip");
  return page.replace(chip, versionDeCabeza({ estado: "adelantada", version: "v1.9", cambios: 0, sucio: true }));
};

/**
 * The bar's heights: the Mac window at the size it opens with (scripts/ventana-mac/Ventana.swift), alone and with the
 * identity row «¿Quién eres?» adds; the same window narrowed to about 320 px, where the bar's first row (finco, the
 * version, its update control and «apagar la app») takes two lines, alone, for the captain, who keeps «apagar la app»,
 * and for the partner, who does not; the same window at 500 px on code edited without a version, where the long chip
 * beside the control and «apagar la app» could break the first row (from 481 to about 575 px), for the captain and the
 * partner after «¿Quién eres?»; the phone of tests/herramientas/arnes-visual.mjs, with the identity row the household
 * door composes.
 */
const viewsOf = (page) => [
  { view: "Mac window", html: inTheWindow(page), width: 1280, height: 820 },
  { view: "Mac window after «¿Quién eres?»", html: inTheWindow(caraEnLaMac(page, PEOPLE[0])), width: 1280, height: 820 },
  { view: "Mac window at 320 px", html: inTheWindow(page), width: 320, height: 820 },
  { view: "Mac window at 320 px, the captain after «¿Quién eres?»", html: inTheWindow(caraEnLaMac(page, PEOPLE[0])), width: 320, height: 820 },
  { view: "Mac window at 320 px, the partner after «¿Quién eres?»", html: inTheWindow(caraEnLaMac(page, PEOPLE[1])), width: 320, height: 820 },
  { view: "Mac window at 500 px on edited code, the captain after «¿Quién eres?»", html: inTheWindow(caraEnLaMac(onEditedCode(page), PEOPLE[0])), width: 500, height: 820 },
  { view: "Mac window at 500 px on edited code, the partner after «¿Quién eres?»", html: inTheWindow(caraEnLaMac(onEditedCode(page), PEOPLE[1])), width: 500, height: 820 },
  { view: "phone", html: onThePartnersPhone(page), width: 390, height: 844 },
];

// The report is percent-encoded so the dumped DOM carries it with no HTML escaping to undo.
const measureArrival = (nameSelector) => `<script>addEventListener("load", () => {
  const box = (e) => e.getBoundingClientRect();
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const name = target && target.querySelector(${JSON.stringify(nameSelector)});
  const n = name && box(name);
  const seen = n && document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2);
  const identity = [...document.querySelectorAll(".cabeza .cara > *")].filter((e) => e.getClientRects().length);
  const who = document.querySelector(".cabeza .cara b");
  parent.postMessage({ view: window.name, name: name ? name.textContent : null, bar: box(document.querySelector(".cabeza")).bottom,
    identity: identity.map((e) => ({ text: e.textContent, center: box(e).top + box(e).height / 2 })),
    whoLines: who ? who.getClientRects().length : null,
    target: target ? box(target).top : null, targetInPage: target ? box(target).top + scrollY : null,
    scrollRange: document.documentElement.scrollHeight - innerHeight,
    covered: !seen ? "nothing: the name is off screen" : name.contains(seen) ? null : seen.closest(".cabeza") ? "the fixed bar" : seen.tagName }, "*");
});</script>`;

/**
 * Opens each view (`{ view, html, width, height }`) in a Chrome frame of its own size at `fragment`, as the link does,
 * and returns, by view, where it stopped: the bar's bottom, the target's top, the identity row's items and the lines
 * of the name in it, and what covers the centre of the target's `nameSelector`. Returns null after skipping the test
 * outside CI when Chrome is not installed. `dir` is a temporary folder for the frames and Chrome's profile.
 */
export function arrivals(t, dir, fragment, views, nameSelector) {
  const frames = views.map(({ view, html, width, height }, i) => {
    const file = join(dir, `arrival-${i}.html`);
    writeFileSync(file, html.replace("</body>", `${measureArrival(nameSelector)}</body>`));
    return `<iframe name="${view}" width="${width}" height="${height}" style="display:block;border:0" src="${pathToFileURL(file).href}#${fragment}"></iframe>`;
  });
  const host = join(dir, "arrivals.html");
  writeFileSync(host, `<!doctype html><meta charset="utf-8"><body style="margin:0">${frames.join("")}<output></output><script>const views = {};
addEventListener("message", (e) => { views[e.data.view] = e.data; document.querySelector("output").textContent = encodeURIComponent(JSON.stringify(views)); });</script></body>`);
  const chrome = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome";
  // The window holds every frame, so none is an off-screen frame Chrome may throttle. The virtual-time budget lets the
  // frames' messages arrive before Chrome dumps the DOM; the time bound only turns a hung Chrome into a named failure.
  // --test-type: Chrome on macOS ends a shutdown that takes over 10 s with exit code 2 («Teardown watchdog expired»,
  // chrome/browser/shutdown_watchdog_mac.cc in Chrome 159), after it has already dumped the DOM, and a loaded Mac takes
  // that long. The watchdog stands down for a test harness, which this is.
  const height = views.reduce((sum, v) => sum + v.height, 0) + 200;
  const run = spawnSync(chrome, ["--headless", "--test-type", "--disable-gpu", "--hide-scrollbars", "--disable-background-networking", "--disable-extensions",
    "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${join(dir, "chrome-profile")}`, `--window-size=1000,${height}`,
    "--virtual-time-budget=10000", "--dump-dom", pathToFileURL(host).href],
  { encoding: "utf8", timeout: 120000, env: { ...process.env, HOME: dir } });
  if (run.error?.code === "ENOENT" && !process.env.CI) { t.skip("Chrome is not installed"); return null; }
  assert.ifError(run.error);
  assert.equal(run.status, 0, `Chrome must render the pages. The last lines it wrote:\n${run.stderr.trim().split("\n").slice(-5).join("\n")}`);
  const output = /<output>(.*?)<\/output>/s.exec(run.stdout);
  assert.ok(output, "the frames reported where they stopped");
  return JSON.parse(decodeURIComponent(output[1]));
}

/**
 * Asserts that `page` opened at `#fragment` stops the element with that id just below the top bar, in each view of
 * `viewsOf` (the Mac window wide and narrow, with and without its identity row, and the phone), and that the point at
 * the centre of its `nameSelector` belongs to it. Its `scroll-margin-top` is the bar's height plus --sp-1 (4 px).
 */
export function assertStopsBelowTheBar(t, { dir, page, fragment, nameSelector }) {
  const views = viewsOf(page);
  const arrived = arrivals(t, dir, fragment, views, nameSelector);
  if (!arrived) return;
  for (const { view } of views) {
    const m = arrived[view];
    assert.ok(m?.name, `${view}: the page has #${fragment} with its ${nameSelector}`);
    assert.ok(m.scrollRange >= m.targetInPage, `${view}: the page is long enough for the browser to bring «${m.name}» to the window's top edge`);
    assert.ok(m.target >= m.bar, `${view}: #${fragment} («${m.name}») starts at ${m.target} px, inside the bar that ends at ${m.bar} px`);
    // Just below: the 4 px margin and under 1 px of rounding. More means --alto-cabeza counts bar that is not there,
    // and the element stops with a gap above it.
    assert.ok(m.target - m.bar <= 5, `${view}: #${fragment} («${m.name}») stops ${m.target - m.bar} px below the bar that ends at ${m.bar} px`);
    assert.equal(m.covered, null, `${view}: «${m.name}» is covered by ${m.covered}`);
  }
}
