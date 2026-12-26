// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The mark of «Tu CFO» in headless Chrome: where its eyes and orbits sit, what moves at rest, while a person writes and
// while the CFO works, and that nothing moves when the system asks for reduced motion. Only a renderer knows these;
// the equations of the drawing itself are in cfo-mark.test.mjs, which starts no process and runs on every pull request.
// The pages are the screen on invented words: no ledger is opened.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { cfoPages, orbitsOf, reloadOf, statusOf } from "../../tests/herramientas/cfo-mark-page.mjs";

const pages = cfoPages();
const RELOAD_MS = reloadOf(pages.working) * 1000;
// A frame that reloaded itself would report over and over: the reload is taken out and its moment handed to the probe.
const workingStill = pages.working.replace(/<meta http-equiv="refresh"[^>]*>/, "");
const MAC = { width: 1280, height: 820 }, PHONE = { width: 390, height: 844 };
const VIEWS = [
  { view: "resting", html: pages.empty, ...MAC },
  { view: "resting on the phone", html: pages.empty, ...PHONE },
  { view: "writing", html: pages.empty, ...MAC, write: "¿Cuánto debo en total?" },
  { view: "after an answer on the phone", html: pages.conversation, ...PHONE },
  { view: "working", html: workingStill, ...MAC, reloadMs: RELOAD_MS },
];

// What a frame reports about its mark. Every moment is set on the animation itself (`currentTime`), never waited for,
// so the report does not depend on how fast the machine or Chrome's virtual clock runs.
const PROBE = `<script>addEventListener("load", () => {
  const setting = ${JSON.stringify(Object.fromEntries(VIEWS.map((v) => [v.view, { write: v.write ?? null, reloadMs: v.reloadMs ?? null }])))}[window.name];
  const mark = document.querySelector(".cf-mark");
  const look = (e, pseudo) => { const s = getComputedStyle(e, pseudo || null); return { transform: s.transform, opacity: Number(s.opacity) }; };
  look(mark);
  if (setting.write) {
    const input = document.querySelector("input[name=pregunta]");
    input.value = setting.write;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    look(mark);
  }
  const all = document.getAnimations();
  const transitions = all.filter((a) => a instanceof CSSTransition);
  // A picture of where a transition ends, not of its first frame.
  transitions.forEach((a) => a.finish());
  const animations = all.filter((a) => a instanceof CSSAnimation).map((a) => {
    const target = a.effect.target, pseudo = a.effect.pseudoElement, timing = a.effect.getComputedTiming();
    const steps = a.effect.getKeyframes();
    const at = (ms) => { a.currentTime = ms; return look(target, pseudo); };
    const report = {
      on: target.getAttribute("class") + (pseudo || ""), level: target.dataset.level ? Number(target.dataset.level) : null, name: a.animationName,
      state: a.playState, duration: timing.duration, endless: timing.iterations === Infinity,
      moves: [...new Set(steps.flatMap((k) => Object.keys(k)))].filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p)),
      steps: [...new Set(steps.map((k) => k.computedOffset))].map((offset) => ({ offset, ...at(offset * timing.duration) })),
      quarter: at(timing.duration / 4),
      reload: setting.reloadMs === null ? null : at(setting.reloadMs),
    };
    a.currentTime = 0;
    return report;
  });
  const m = mark.getBoundingClientRect();
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2 - (m.left + m.width / 2), y: r.top + r.height / 2 - (m.top + m.height / 2), width: r.width, height: r.height }; };
  parent.postMessage({ view: window.name,
    reduce: matchMedia("(prefers-reduced-motion: reduce)").matches, allowed: matchMedia("(prefers-reduced-motion: no-preference)").matches,
    status: document.querySelector(".cf-stage [role=status]").innerText.trim(),
    mark: { left: m.left, right: m.right, width: m.width, height: m.height, window: innerWidth },
    orbits: [...mark.querySelectorAll(".cf-orbit")].map((e) => ({ level: Number(e.dataset.level), ...box(e), ...look(e) })),
    eyes: [...mark.querySelectorAll(".cf-eye")].map((e) => ({ ...box(e), core: look(e, "::after") })),
    transitions: transitions.length, animations }, "*");
});</script>`;

const dirs = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
const runs = {};
/** The views' reports with motion allowed or reduced, from one Chrome each; null after skipping the test without Chrome. */
async function rendered(t, motion) {
  runs[motion] ??= (() => {
    const dir = mkdtempSync(join(tmpdir(), "cfo-mark-"));
    dirs.push(dir);
    return frameReports(t, dir, VIEWS, PROBE, [motion === "reduced" ? "--force-prefers-reduced-motion" : "--force-prefers-no-reduced-motion"]);
  })();
  const reports = await runs[motion];
  if (!reports) { t.skip("Chrome is not installed"); return null; }
  for (const { view } of VIEWS) {
    assert.ok(reports[view], `${view}: the frame reported`);
    // Without this a Chrome that stopped honouring the switch would leave every test below green for the wrong reason.
    assert.deepEqual([reports[view].reduce, reports[view].allowed], motion === "reduced" ? [true, false] : [false, true], `${view}: Chrome took the motion preference`);
  }
  return reports;
}

const matrix = (transform) => (transform === "none" ? [1, 0, 0, 1, 0, 0] : transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number));
const degrees = (transform) => { const [a, b] = matrix(transform); return (Math.atan2(b, a) * 180) / Math.PI; };
const shiftOf = (transform) => matrix(transform).slice(4);
const near = (a, b, by = 0.5) => Math.abs(a - b) <= by;
const sameLook = (a, b) => matrix(a.transform).every((v, i) => near(v, matrix(b.transform)[i], 0.01)) && near(a.opacity, b.opacity, 0.01);
const one = (report, on, name) => {
  const found = report.animations.filter((a) => a.on === on && a.name === name);
  assert.ok(found.length > 0, `${report.view}: ${on} runs ${name}; it has ${report.animations.map((a) => `${a.on} ${a.name}`).join(", ") || "no animation"}`);
  return found;
};

test("at rest two eyes look out of the inner orbit; the orbits turn by their level and the eyes blink and wander", async (t) => {
  const seen = await rendered(t, "allowed");
  if (!seen) return;
  const drawn = orbitsOf(pages.empty);
  for (const view of ["resting", "resting on the phone", "after an answer on the phone"]) {
    const { mark, orbits, eyes } = seen[view];
    assert.ok(near(mark.width, mark.height, 0.01) && mark.left >= 0 && mark.right <= mark.window, `${view}: the mark is a square inside the window`);
    assert.deepEqual(orbits.map((o) => o.level), drawn.map((o) => o.level), `${view}: the orbits`);
    orbits.forEach((o, i) => {
      assert.ok(near(o.x, 0) && near(o.y, 0) && near(o.width, o.height), `${view}: the orbit of level ${o.level} is centred on the mark`);
      assert.ok(o.width <= mark.width + 0.5 && (i === 0 || o.width > orbits[i - 1].width), `${view}: level ${o.level} is wider than the level inside it and fits the mark`);
    });
    const ink = orbits.map((o) => o.opacity * o.level ** 2);
    assert.ok(Math.max(...ink) - Math.min(...ink) <= 0.02 * Math.max(...ink), `${view}: the orbits fade as 1/n²: ${orbits.map((o) => o.opacity).join(", ")}`);
    // The eyes: two cores taller than wide, mirrored about the centre line, a little above the centre, and wholly inside
    // the inner orbit's wave at its narrowest.
    assert.equal(eyes.length, 2, `${view}: two eyes`);
    const [left, right] = eyes;
    assert.ok(left.x < 0 && near(left.x, -right.x) && near(left.y, right.y) && left.y <= 0, `${view}: the eyes are mirrored, at ${left.x},${left.y} and ${right.x},${right.y}`);
    const narrowest = (Math.min(...drawn[0].points.map(([x, y]) => Math.hypot(x, y))) / drawn[0].half) * (orbits[0].width / 2);
    for (const eye of eyes) {
      assert.ok(eye.height > 1.2 * eye.width && near(eye.width, left.width) && near(eye.height, left.height), `${view}: an eye is taller than wide, ${eye.width} × ${eye.height}`);
      const reach = Math.hypot(Math.abs(eye.x) + eye.width / 2, Math.abs(eye.y) + eye.height / 2);
      assert.ok(reach < narrowest, `${view}: an eye reaches ${reach} px from the centre, and the inner orbit comes as close as ${narrowest} px`);
    }
  }
  assert.ok(seen["after an answer on the phone"].mark.width < seen["resting on the phone"].mark.width, "the mark gives room to the conversation once there is one");

  const resting = seen.resting;
  assert.equal(resting.status, statusOf(pages.empty));
  const turns = drawn.map((o) => one(resting, "cf-orbit", "cf-turn").find((a) => a.level === o.level));
  turns.forEach((a, i) => {
    assert.ok(a.state === "running" && a.endless, `level ${a.level} keeps turning`);
    // Kepler's third law, T ∝ n³, on the clock Chrome runs.
    assert.ok(near(a.duration / turns[0].duration, (a.level / turns[0].level) ** 3, 0.01), `level ${a.level} takes ${a.duration} ms a turn`);
    // A quarter of the time is a quarter of the turn (it turns evenly), one way or the other.
    assert.ok(near(Math.abs(degrees(a.quarter.transform)), 90, 0.1), `level ${a.level} has turned ${degrees(a.quarter.transform)}° after a quarter of its time`);
    if (i) assert.ok(degrees(a.quarter.transform) * degrees(turns[i - 1].quarter.transform) < 0, `levels ${turns[i - 1].level} and ${a.level} turn in opposite senses`);
  });

  // The gaze wanders and comes back to rest; the bright core of each eye leads its glow the same way.
  const [gaze] = one(resting, "cf-eyes", "cf-wander");
  const leads = one(resting, "cf-eye", "cf-lead");
  assert.equal(leads.length, 2, "both cores lead");
  const path = gaze.steps.map((s) => shiftOf(s.transform));
  assert.ok(Math.max(...path.map(([x]) => Math.abs(x))) > 1, `the gaze moves: ${path.map(([x]) => x).join(", ")}`);
  assert.ok(path.some(([x]) => x > 0) && path.some(([x]) => x < 0), "the gaze looks to both sides");
  assert.deepEqual([path[0], path.at(-1)], [[0, 0], [0, 0]], "the gaze starts and ends at rest, so the loop has no jump");
  for (const lead of leads) {
    assert.equal(lead.duration, gaze.duration, "a core moves on the gaze's clock");
    lead.steps.forEach((s, i) => {
      const [x] = shiftOf(s.transform), [gx] = path[i];
      assert.ok(near(s.offset, gaze.steps[i].offset, 1e-6) && x * gx >= 0 && (gx === 0) === (x === 0), `at ${s.offset} of the loop the core is ${x} px ahead and the gaze at ${gx} px`);
    });
  }
  // A blink closes both eyes for a moment; they are open most of the time.
  const blinks = one(resting, "cf-eye::after", "cf-blink");
  assert.equal(blinks.length, 2, "both eyes blink");
  for (const blink of blinks) {
    const open = blink.steps.map((s) => matrix(s.transform)[3]);
    assert.ok(Math.min(...open) < 0.2 && open.filter((v) => v === 1).length > open.length / 2, `an eye's height through its loop: ${open.join(", ")}`);
    assert.equal(blink.duration, blinks[0].duration, "the eyes blink together");
  }
  for (const a of resting.animations) {
    assert.deepEqual(a.moves.filter((p) => p !== "transform" && p !== "opacity"), [], `${a.on} ${a.name} moves only transform and opacity, which need no main thread`);
  }
});

test("writing stops the orbits, draws them in and turns the eyes down to the question; «Te escucha» says it in words", async (t) => {
  const seen = await rendered(t, "allowed");
  if (!seen) return;
  const { resting, writing } = seen;
  assert.equal(writing.status, "Te escucha");
  assert.ok(writing.transitions > 0, "the change is eased, not a jump");
  for (const a of one(writing, "cf-orbit", "cf-turn")) assert.equal(a.state, "paused", `level ${a.level} stops while a person writes`);
  writing.orbits.forEach((o, i) => assert.ok(o.width < resting.orbits[i].width - 1, `level ${o.level} draws in: ${o.width} px against ${resting.orbits[i].width} px at rest`));
  writing.eyes.forEach((eye, i) => {
    assert.ok(eye.y > resting.eyes[i].y + 1 && near(eye.x, resting.eyes[i].x), `an eye looks down at the question: ${eye.y} px against ${resting.eyes[i].y} px at rest`);
    assert.ok(matrix(eye.core.transform)[3] > 1, "an eye opens wide");
  });
  assert.deepEqual(writing.animations.filter((a) => a.state === "running").map((a) => `${a.on} ${a.name}`), ["cf-mark::before cf-breathe"], "only the cloud moves, breathing");
});

test("while the CFO works each orbit moves on one wavelength a beat, the gaze sweeps as sin(ωt), and a reload on the beat changes nothing", async (t) => {
  const seen = await rendered(t, "allowed");
  if (!seen) return;
  const { working, resting } = seen;
  assert.equal(working.status, statusOf(pages.working));
  const turns = one(working, "cf-orbit", "cf-turn");
  assert.equal(turns.length, resting.orbits.length);
  const beat = turns[0].duration / turns[0].level;
  for (const a of turns) {
    assert.ok(a.state === "running" && a.endless && a.duration === a.level * beat, `level ${a.level} turns once in ${a.level} beats of ${beat} ms: ${a.duration} ms`);
    assert.ok(near(Math.abs(degrees(a.quarter.transform)), 90, 0.1), `level ${a.level} turns evenly`);
    // At the reload the wave has moved on a whole number of its wavelengths, 360°/n each: it lies on its own drawing.
    const wavelengths = (degrees(a.reload.transform) * a.level) / 360;
    assert.ok(near(wavelengths, Math.round(wavelengths), 0.001), `at the reload level ${a.level} has moved ${wavelengths} wavelengths`);
    assert.ok(a.duration < resting.animations.find((r) => r.name === "cf-turn" && r.level === a.level).duration, `level ${a.level} turns faster than at rest`);
  }
  // The centre of a coherent state: x(t) = x₀ · sin(ωt), one cycle a loop.
  const [gaze] = one(working, "cf-eyes", "cf-sweep");
  const reach = Math.max(...gaze.steps.map((s) => shiftOf(s.transform)[0]));
  assert.ok(reach > 1, `the gaze sweeps ${reach} px each way`);
  for (const s of gaze.steps) {
    const [x] = shiftOf(s.transform);
    assert.ok(near(x, reach * Math.sin(2 * Math.PI * s.offset), 0.02 * reach), `at ${s.offset} of the sweep the gaze is at ${x} px`);
  }
  working.eyes.forEach((eye) => assert.ok(matrix(eye.core.transform)[3] < 1, "an eye narrows while it works"));
  for (const a of working.animations.filter((x) => x.name !== "cf-turn")) {
    assert.ok(a.state === "running" && sameLook(a.reload, a.steps[0]), `${a.on} ${a.name} is at the reload where it began`);
    assert.deepEqual(a.moves.filter((p) => p !== "transform" && p !== "opacity"), [], `${a.on} ${a.name} moves only transform and opacity`);
  }
});

// The view whose moving mark, at the start of its loops, is this view's mark at rest: the same size, with no state's
// pose on it. The working mark is the size of the mark after an answer.
const RESTS_AS = { writing: "resting", working: "after an answer on the phone" };

test("with reduced motion nothing of the mark moves in any state, and the words still say the state", async (t) => {
  const still = await rendered(t, "reduced");
  if (!still) return;
  const moving = await rendered(t, "allowed");
  for (const { view } of VIEWS) {
    const s = still[view];
    assert.deepEqual([s.animations.map((a) => `${a.on} ${a.name}`), s.transitions], [[], 0], `${view}: nothing moves`);
    // The still mark is the mark at rest: no orbit turned or drawn in, the eyes where they rest.
    s.orbits.forEach((o) => assert.equal(o.transform, "none", `${view}: level ${o.level} is not turned`));
    const rest = moving[RESTS_AS[view] ?? view];
    const placed = (parts) => parts.flatMap((p) => [p.x, p.y, p.width, p.height]);
    for (const part of ["orbits", "eyes"]) {
      const at = placed(s[part]), resting = placed(rest[part]);
      assert.ok(at.length === resting.length && at.every((v, i) => near(v, resting[i], 0.01)), `${view}: the ${part} are where they rest: ${at.join(", ")} against ${resting.join(", ")}`);
    }
    s.eyes.forEach((eye) => assert.equal(eye.core.transform, "none", `${view}: an eye is open as at rest`));
  }
  assert.deepEqual([still.resting.status, still.writing.status, still.working.status], [statusOf(pages.empty), "Te escucha", statusOf(pages.working)]);
});
