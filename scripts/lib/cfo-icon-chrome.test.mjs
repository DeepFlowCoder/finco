// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The icon of the «Tu CFO» destination in headless Chrome: still while nobody reaches it, a step of one wavelength and a
// blink when a person does, and nothing at all when the system asks for reduced motion. The icon's drawing is in
// cfo-mark.test.mjs. The page is the screen on invented words: no ledger is opened.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { cfoPages, orbitsOf } from "../../tests/herramientas/cfo-mark-page.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

const page = cfoPages().empty;
const VIEWS = [
  { view: "top bar", html: page, width: 1280, height: 820, link: `.cabeza a.destino[href="${RUTAS.cfo}"]` },
  { view: "phone tab bar", html: page, width: 390, height: 844, link: `.tabbar a[href="${RUTAS.cfo}"]` },
];

// Keyboard focus stands for a pointer too: one rule moves the icon for `:hover` and `:focus-visible`, and a frame
// dumped without a debugger has no pointer to move. Every moment is set on the animation itself (`currentTime`).
const PROBE = `<script>addEventListener("load", () => {
  const link = document.querySelector(${JSON.stringify(Object.fromEntries(VIEWS.map((v) => [v.view, v.link])))}[window.name]);
  const ofIcon = (a) => a.effect.target.closest(".cf-icon") !== null;
  const transformAt = (a, share) => { a.currentTime = share * a.effect.getComputedTiming().duration; return getComputedStyle(a.effect.target).transform; };
  const before = document.getAnimations();
  const innerOrbit = before.find((a) => a.effect.target === document.querySelector(".cf-mark .cf-orbit"));
  const inner = innerOrbit ? { level: Number(innerOrbit.effect.target.dataset.level), quarter: transformAt(innerOrbit, 0.25) } : null;
  if (innerOrbit) innerOrbit.currentTime = 0;
  const resting = before.filter(ofIcon).length;
  link.focus();
  const reached = document.getAnimations().filter(ofIcon).map((a) => {
    const timing = a.effect.getComputedTiming();
    return { on: a.effect.target.getAttribute("class"), iterations: timing.iterations,
      moves: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p)),
      start: transformAt(a, 0), middle: transformAt(a, 0.5), end: transformAt(a, 1 - 1e-6) };
  });
  parent.postMessage({ view: window.name, reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
    focusVisible: link.matches(":focus-visible"), shown: link.getBoundingClientRect().width > 0, markMoves: before.length - resting, inner, resting, reached }, "*");
});</script>`;

const dirs = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
/** The views' reports with motion allowed or reduced; null after skipping the test without Chrome. */
async function rendered(t, motion) {
  const dir = mkdtempSync(join(tmpdir(), "cfo-icon-"));
  dirs.push(dir);
  const reports = await frameReports(t, dir, VIEWS, PROBE, [motion === "reduced" ? "--force-prefers-reduced-motion" : "--force-prefers-no-reduced-motion"]);
  if (!reports) return null;
  for (const { view } of VIEWS) {
    const r = reports[view];
    assert.ok(r, `${view}: the frame reported`);
    assert.equal(r.reduce, motion === "reduced", `${view}: Chrome took the motion preference`);
    // Without these the icon could stay still only because nobody reached it.
    assert.ok(r.shown && r.focusVisible, `${view}: the destination is shown and reached by keyboard`);
  }
  return reports;
}

const matrix = (transform) => (transform === "none" ? [1, 0, 0, 1, 0, 0] : transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number));
const degrees = (transform) => { const [a, b] = matrix(transform); return (Math.atan2(b, a) * 180) / Math.PI; };
const near = (a, b, by) => Math.abs(a - b) <= by;

test("the icon stands still beside the moving mark; reached, its wave steps one wavelength in the inner orbit's sense and its eyes blink once", async (t) => {
  const seen = await rendered(t, "allowed");
  if (!seen) return;
  const { level } = orbitsOf(page)[0];
  for (const { view } of VIEWS) {
    const { resting, markMoves, inner, reached } = seen[view];
    assert.ok(markMoves > 0 && resting === 0, `${view}: the mark moves (${markMoves} animations) and the icon does not (${resting})`);
    assert.equal(inner.level, level, `${view}: the mark's inner orbit is the level the icon draws`);
    assert.deepEqual(reached.map((a) => a.on).sort(), ["cf-icon-eyes", "cf-icon-orbit"], `${view}: reached, the wave and the eyes move`);
    for (const a of reached) {
      assert.equal(a.iterations, 1, `${view}: ${a.on} moves once`);
      assert.deepEqual(a.moves, ["transform"], `${view}: ${a.on} moves only by transform`);
    }
    const wave = reached.find((a) => a.on === "cf-icon-orbit");
    const sense = Math.sign(degrees(inner.quarter));
    const wavelengths = (degrees(wave.end) * level) / 360;
    assert.ok(near(degrees(wave.start), 0, 0.01) && near(wavelengths, sense, 0.01), `${view}: the wave moves on ${wavelengths} wavelengths, and the mark's inner orbit turns ${sense > 0 ? "clockwise" : "counterclockwise"}`);
    const eyes = reached.find((a) => a.on === "cf-icon-eyes");
    const height = (transform) => matrix(transform)[3];
    assert.ok(height(eyes.start) === 1 && height(eyes.middle) < 0.2 && near(height(eyes.end), 1, 0.01), `${view}: the eyes close and open again: ${[eyes.start, eyes.middle, eyes.end].map(height).join(", ")}`);
  }
});

test("with reduced motion the icon stays still when a person reaches it", async (t) => {
  const still = await rendered(t, "reduced");
  if (!still) return;
  for (const { view } of VIEWS) {
    assert.deepEqual([still[view].resting, still[view].reached], [0, []], `${view}: nothing of the icon moves`);
  }
});
