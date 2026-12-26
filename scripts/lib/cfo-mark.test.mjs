// cfo-mark.test — the mark of «Tu CFO» and the icon of its destination against the equations they draw (Bohr's orbits
// with de Broglie's waves), read from the page they are served in. What only a renderer sees (where the eyes sit, what
// moves in each state, that nothing moves under reduced motion) is in cfo-mark-chrome.test.mjs and
// cfo-icon-chrome.test.mjs, in the slow batch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cfoPages, iconsOf, orbitsOf, reloadOf, statusOf } from "../../tests/herramientas/cfo-mark-page.mjs";

const pages = cfoPages();
const radius = ([x, y]) => Math.hypot(x, y);
const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
/** Asserts that `values` are one number, within `share` of their mean. */
const assertOneValue = (values, share, what) => {
  const m = mean(values);
  for (const v of values) assert.ok(Math.abs(v - m) <= share * Math.abs(m), `${what}: ${values.join(", ")}`);
};

test("the mark draws four neighbouring levels, each a closed wave of n wavelengths on a radius that grows as n²", () => {
  for (const [state, page] of Object.entries(pages)) {
    const orbits = orbitsOf(page);
    assert.equal(orbits.length, 4, `${state}: four orbits`);
    orbits.forEach((o, i) => assert.equal(o.level, orbits[0].level + i, `${state}: neighbouring levels, inner first`));
    // Bohr: r(n) = a · n², with one a for every level.
    assertOneValue(orbits.map((o) => mean(o.points.map(radius)) / o.level ** 2), 0.005, `${state}: the radius over n²`);
    for (const { level: n, points, half } of orbits) {
      const radii = points.map(radius);
      const crests = radii.flatMap((r, i) => (r > radii.at(i - 1) && r >= radii[(i + 1) % radii.length] ? [i] : []));
      // De Broglie: n · λ = 2π · r, so the wave closes on itself after exactly n crests, evenly spaced.
      assert.equal(crests.length, n, `${state}: the orbit of level ${n} carries ${n} wavelengths`);
      assertOneValue(crests.map((c, i) => (crests[(i + 1) % n] - c + radii.length) % radii.length), 0, `${state}: level ${n}, points between crests`);
      // A crest at the top and a mirror image left to right: at rest the mark is as symmetric as a face.
      assert.ok(Math.abs(points[0][0]) < 0.01 && points[0][1] < 0 && crests[0] === 0, `${state}: level ${n} starts on a crest at the top`);
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i], [mx, my] = points[points.length - i];
        assert.ok(Math.abs(x + mx) < 0.02 && Math.abs(y - my) < 0.02, `${state}: level ${n}, point ${i} has its mirror image`);
      }
      assert.ok(Math.max(...radii) < half, `${state}: the wave of level ${n} stays inside its drawing`);
    }
    // With λ ∝ n, a height ∝ n draws every wave equally steep.
    assertOneValue(orbits.map((o) => (Math.max(...o.points.map(radius)) - Math.min(...o.points.map(radius))) / o.level), 0.02, `${state}: the wave's height over n`);
    orbits.slice(1).forEach((o, i) => assert.ok(Math.min(...o.points.map(radius)) > Math.max(...orbits[i].points.map(radius)), `${state}: the orbits of levels ${orbits[i].level} and ${o.level} do not cross`));
  }
});

test("an outer orbit turns slower as n³, neighbours turn in opposite senses and fade as 1/n²", () => {
  const orbits = orbitsOf(pages.empty);
  // Kepler's third law on r ∝ n²: T ∝ r^(3/2) ∝ n³.
  assertOneValue(orbits.map((o) => o.turn / o.level ** 3), 0.005, "the turn over n³");
  orbits.slice(1).forEach((o, i) => {
    assert.ok(o.sense && o.sense !== orbits[i].sense, `levels ${orbits[i].level} and ${o.level} turn in opposite senses`);
    assert.ok(o.ink < orbits[i].ink, `level ${o.level} is fainter than level ${orbits[i].level}`);
  });
  // The binding energy falls as 1/n²; the ink is written with two decimals.
  assertOneValue(orbits.map((o) => o.ink * o.level ** 2), 0.02, "the ink times n²");
  assert.ok(orbits[0].ink <= 1, "the ink is a share of the accent colour");
});

test("while the CFO works every orbit moves on one wavelength a beat, and the page reloads on a whole beat", () => {
  const orbits = orbitsOf(pages.working);
  const beat = orbits[0].busyTurn / orbits[0].level;
  for (const o of orbits) assert.equal(o.busyTurn, o.level * beat, `level ${o.level} turns once in ${o.level} beats`);
  // A reload starts every animation again: after a whole number of beats each wave is back on its own drawing.
  const reload = reloadOf(pages.working);
  assert.ok(reload > 0 && Number.isInteger(reload / beat), `the working page reloads every ${reload} s, a whole number of ${beat} s beats`);
  assert.equal(reloadOf(pages.empty), null, "the resting page does not reload");
  assert.equal(reloadOf(pages.conversation), null, "the page with an answer does not reload");
});

test("every state of the page carries the mark with its two eyes, hidden from a screen reader, and says the state in words", () => {
  const words = Object.entries(pages).map(([state, page]) => {
    const [mark] = page.match(/<span class="cf-mark"[^>]*>[\s\S]*?<\/span><\/span>/g);
    assert.match(mark, /^<span class="cf-mark" aria-hidden="true">/, `${state}: the mark is decoration to a screen reader`);
    assert.equal(mark.match(/<i class="cf-eye"><\/i>/g)?.length, 2, `${state}: two eyes`);
    assert.match(page, /<span class="cf-listening">Te escucha<\/span>/, `${state}: the words for a person writing`);
    return statusOf(page);
  });
  assert.equal(new Set(words).size, words.length, `each state has its own words: ${words.join(" · ")}`);
  words.forEach((w) => assert.ok(w.trim() && w !== "Te escucha", "the state's words are its own"));
});

/** The page's style rules that name the mark: `{ selector, body, moving }`, `moving` for those inside the motion query. */
function markRules(page) {
  const css = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const rules = [];
  const read = (text, moving) => {
    for (let at = 0; at < text.length;) {
      const open = text.indexOf("{", at);
      if (open < 0) break;
      let depth = 1, close = open + 1;
      for (; depth && close < text.length; close++) depth += text[close] === "{" ? 1 : text[close] === "}" ? -1 : 0;
      const selector = text.slice(at, open).trim(), body = text.slice(open + 1, close - 1);
      if (/^@media/.test(selector)) read(body, moving || /prefers-reduced-motion:\s*no-preference/.test(selector));
      else if (/cf-/.test(selector)) rules.push({ selector, body, moving });
      at = close;
    }
  };
  read(css, false);
  return rules;
}

test("the mark moves only where the system allows motion, and only by transform and opacity", () => {
  const rules = markRules(pages.empty);
  const frames = rules.filter((r) => r.selector.startsWith("@keyframes"));
  assert.ok(frames.length > 0 && rules.some((r) => r.moving && /animation:/.test(r.body)), "the mark is animated");
  for (const r of rules) {
    if (!r.moving) assert.doesNotMatch(`${r.selector}{${r.body}`, /@keyframes|animation|transition/, `${r.selector} moves without asking for motion`);
  }
  // A browser's compositor runs these two without the page's main thread; anything else is drawn again every frame.
  for (const { selector, body } of frames) {
    const moved = [...body.matchAll(/\{([^}]*)\}/g)].flatMap((m) => m[1].split(";").filter(Boolean).map((d) => d.split(":")[0].trim()));
    assert.ok(moved.length > 0, `${selector} has steps`);
    assert.deepEqual([...new Set(moved)].filter((p) => p !== "transform" && p !== "opacity"), [], `${selector} moves only transform and opacity`);
  }
});

// Intent: the destination's icon follows the mark of eyes and orbits, so it draws the mark's inner orbit and its eyes.
test("both bars draw the «Tu CFO» destination as the mark's inner orbit with two eyes, and a turn of one wavelength lays it on itself", () => {
  const page = pages.empty;
  const [inner] = orbitsOf(page);
  const icons = iconsOf(page);
  assert.deepEqual(icons.map((i) => i.bar), ["top bar", "tab bar"], "the destination has an icon in each bar");
  assert.equal(icons[1].svg, icons[0].svg, "both bars carry the same drawing");
  assert.match(icons[0].svg, /aria-hidden="true"/, "the icon is decoration beside the destination's name");
  const { box, line, points, eyes } = icons[0];
  const centre = box / 2;
  // How far rounding may move a coordinate: half the last decimal the drawing is written with.
  const decimals = Math.max(...points.flat().map((v) => String(v).split(".")[1]?.length ?? 0));
  const rounding = 0.5 * 10 ** -decimals;
  const radii = points.map(([x, y]) => Math.hypot(x - centre, y - centre));
  const crests = radii.flatMap((r, i) => (r > radii.at(i - 1) && r >= radii[(i + 1) % radii.length] ? [i] : []));
  assert.equal(crests.length, inner.level, `the icon's wave carries the ${inner.level} wavelengths of the mark's inner orbit`);
  assertOneValue(crests.map((c, i) => (crests[(i + 1) % crests.length] - c + radii.length) % radii.length), 0, "points between crests");
  assert.ok(Math.abs(points[0][0] - centre) <= rounding && points[0][1] < centre && crests[0] === 0, "the wave starts on a crest at the top");
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i], [mx, my] = points[points.length - i];
    assert.ok(Math.abs(x + mx - 2 * centre) <= 2 * rounding && Math.abs(y - my) <= 2 * rounding, `point ${i} has its mirror image`);
  }
  // The same wave as the mark's inner orbit, at another size: its height over its mean radius, within what rounding
  // two points can add to the icon's height.
  const steepness = (rs) => (Math.max(...rs) - Math.min(...rs)) / mean(rs);
  const height = Math.max(...radii) - Math.min(...radii);
  assertOneValue([steepness(radii), steepness(inner.points.map(radius))], (2 * Math.SQRT2 * rounding) / height, "the wave's height over its radius, in the icon and in the mark");
  // Turned by 360°/n about the centre every point lands on a point of the drawing: the step a pointer starts ends where it began.
  const step = (2 * Math.PI) / inner.level;
  for (const [x, y] of points) {
    const [dx, dy] = [x - centre, y - centre];
    const turned = [centre + dx * Math.cos(step) - dy * Math.sin(step), centre + dx * Math.sin(step) + dy * Math.cos(step)];
    const gap = Math.min(...points.map(([px, py]) => Math.hypot(px - turned[0], py - turned[1])));
    assert.ok(gap <= 2 * Math.SQRT2 * rounding, `the point ${x},${y} turned one wavelength lies ${gap} from the drawing`);
  }
  assert.ok(Math.max(...radii) + line / 2 <= centre, `the wave and its line stay inside the ${box}-unit box`);
  // The eyes: taller than wide, mirrored about the centre line, no lower than the centre, wholly inside the wave's line.
  assert.equal(eyes.length, 2, "two eyes");
  const [left, right] = eyes;
  assert.ok(left.cx < centre && Math.abs(left.cx + right.cx - 2 * centre) <= 2 * rounding && left.cy === right.cy && left.cy <= centre, "the eyes are mirrored, at or above the centre");
  for (const eye of eyes) {
    assert.ok(eye.rx === left.rx && eye.ry === left.ry && eye.ry > 1.2 * eye.rx, `an eye is taller than wide: ${eye.rx} by ${eye.ry}`);
    const reach = Math.hypot(Math.abs(eye.cx - centre) + eye.rx, Math.abs(eye.cy - centre) + eye.ry);
    assert.ok(reach < Math.min(...radii) - line / 2, `an eye reaches ${reach} from the centre, inside the wave's line`);
  }
});
