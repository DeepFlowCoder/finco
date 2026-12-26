// The mark of «Tu CFO», and the icon of its destination drawn from it: two soft-light eyes inside four electron
// orbits, drawn as Bohr's atom with de Broglie's waves. Every length and every period below comes from those
// equations, in the units of a 140 × 140 drawing:
//   radius    r(n) = BOHR · n²                 the orbit of the level n
//   wave      n · λ = 2π · r(n)                a whole number of wavelengths closes on itself
//   period    T(n) = GROUND_TURN · (n/n₀)³     an outer orbit turns slower, as Kepler's third law asks of r ∝ n²
//   ink       (n₀/n)²                          as the binding energy, which falls as 1/n²
//   cloud     e^(−2r/a)                        the density |ψ|² of the ground state, on a scale of its own
// No script: CSS alone moves it. Each moving part is a layer of its own with one `transform` or `opacity` animation,
// because that is what a browser's compositor runs without the page's main thread: Chrome sends the `rotate`
// property on an <svg> back to the main thread sixty times a second. Lengths are percentages of the mark's box, never
// `em` on a tiny font size: a browser's minimum font size would blow the mark up.

const SIDE = 140;
const LEVELS = [5, 6, 7, 8];
const BOHR = 60 / 64; // so the outer orbit, n = 8, has radius 60 and its wave stays inside the drawing
const SWELL = 0.46; // wave height per level: with λ ∝ n too, every wave is equally steep
const GROUND_TURN = 20; // seconds for one turn of the inner orbit at rest
const BEAT = 1; // seconds per wavelength while the CFO works; the waiting page reloads every 2 s, a whole number of beats
const SAMPLES = 12; // points per wavelength; the chord error stays under a tenth of a pixel
const CLOUD_REACH = 3.2; // decay lengths of the cloud between the centre and its edge
// The eyes, as the first mate's: a core taller than wide by 1.35 inside a glow, a little above the centre.
const EYE = { apart: 9.2, above: 1.5, wide: 8.4, tall: 11.3, glow: 22 };
const LEAD = 0.45; // the core leads its glow along the gaze by this share of the move, which is what makes a soft light look somewhere

const fixed = (x, digits = 2) => String(Number(x.toFixed(digits)));
const share = (units, of = SIDE) => `${fixed((100 * units) / of)}%`;

/**
 * The closed wave of a level, a crest at the top so the resting mark is mirrored left to right like a face, `scale`
 * drawing units to one unit of the result, centred on (`centre`, `centre`) and written with `digits` decimals.
 */
function wave(n, scale = 1, centre = 0, digits = 2) {
  const points = [];
  for (let k = 0; k < n * SAMPLES; k++) {
    const turn = (2 * Math.PI * k) / (n * SAMPLES);
    const r = scale * (BOHR * n * n + SWELL * n * Math.cos(n * turn));
    points.push(`${fixed(centre + r * Math.sin(turn), digits)} ${fixed(centre - r * Math.cos(turn), digits)}`);
  }
  return `M${points.join(" ")}Z`;
}

// Neighbouring orbits circulate in opposite senses, as states of angular momentum +n and −n do: −1 turns the level
// counterclockwise on the screen.
const sense = (n) => (n % 2 ? -1 : 1);

function orbit(n) {
  // The layer is only as large as its orbit: what a compositor blends each frame grows with the layer's area.
  const half = Math.ceil(BOHR * n * n + SWELL * n + 2);
  // A turn in n beats moves the wave on by one wavelength a beat, and after any whole beat the orbit looks as it did.
  const style = `--size:${share(2 * half)};--turn:${fixed(GROUND_TURN * (n / LEVELS[0]) ** 3)}s;--busy-turn:${n * BEAT}s;--sense:${sense(n) < 0 ? "reverse" : "normal"};--ink:${fixed(0.85 * (LEVELS[0] / n) ** 2)}`;
  return `<svg class="cf-orbit" viewBox="${-half} ${-half} ${2 * half} ${2 * half}" focusable="false" data-level="${n}" style="${style}"><path d="${wave(n)}"/></svg>`;
}

export function mark() {
  return `<span class="cf-mark" aria-hidden="true">${LEVELS.map(orbit).join("")}<span class="cf-eyes"><i class="cf-eye"></i><i class="cf-eye"></i></span></span>`;
}

// The icon of the «Tu CFO» destination in both navigation bars: the mark's inner level and its eyes, scaled into the
// 24-unit box of the other destination icons until the wave's crests stand ICON_REACH units from the centre, just past
// the 9-unit circles those icons draw, and its troughs inside them. The outer levels stay out: level 6 would fall past
// the box's edge, and shrinking the drawing to fit it would leave each eye under two pixels wide in the 17 px top bar.
const ICON_CENTRE = 12;
const ICON_REACH = 9.4;
const ICON_SCALE = ICON_REACH / (BOHR * LEVELS[0] ** 2 + SWELL * LEVELS[0]);
// The icon's numbers carry one decimal, as the other icons' do: a number with two reads as cents to the tests that keep
// amounts off a page, and a tenth of a unit is under a tenth of a pixel in either bar.
const ICON_DIGITS = 1;
const iconUnits = (x) => fixed(x, ICON_DIGITS);
const ICON_EYE_LINE = iconUnits(ICON_CENTRE - EYE.above * ICON_SCALE);

/** The icon's <svg>, carrying `attributes`: the box, line and colour every destination icon shares. */
export function icon(attributes) {
  const eye = (side) => `<ellipse cx="${iconUnits(ICON_CENTRE + side * EYE.apart * ICON_SCALE)}" cy="${ICON_EYE_LINE}" rx="${iconUnits((EYE.wide / 2) * ICON_SCALE)}" ry="${iconUnits((EYE.tall / 2) * ICON_SCALE)}"/>`;
  return `<svg class="cf-icon" ${attributes}><path class="cf-icon-orbit" d="${wave(LEVELS[0], ICON_SCALE, ICON_CENTRE, ICON_DIGITS)}"/><g class="cf-icon-eyes" fill="currentColor" stroke="none">${eye(-1)}${eye(1)}</g></svg>`;
}

// The icon stands still: it sits in a bar on every page, and its parts move inside one <svg>, which Chrome animates on
// the page's main thread. Pointing at its destination or reaching it by keyboard moves the wave on by one wavelength in
// one beat, in the sense the mark's inner level turns, and the eyes blink once for as long as the mark's do (0.18 s).
// After one wavelength the wave lies on its own drawing, so the step ends as it began and leaving it shows no jump.
export const ICON_CSS = `
.cf-icon-orbit,.cf-icon-eyes{transform-box:view-box}.cf-icon-orbit{transform-origin:${ICON_CENTRE}px ${ICON_CENTRE}px}.cf-icon-eyes{transform-origin:${ICON_CENTRE}px ${ICON_EYE_LINE}px}
@media(prefers-reduced-motion:no-preference){
 @keyframes cf-icon-step{to{transform:rotate(${fixed((sense(LEVELS[0]) * 360) / LEVELS[0])}deg)}}
 @keyframes cf-icon-blink{0%,41%,59%,100%{transform:none}50%{transform:scaleY(.1)}}
 a:is(:hover,:focus-visible) .cf-icon-orbit{animation:cf-icon-step ${BEAT}s ease-in-out}
 a:is(:hover,:focus-visible) .cf-icon-eyes{animation:cf-icon-blink ${BEAT}s linear}
}`;

const tint = (part) => `color-mix(in srgb,currentColor ${fixed(part * 100)}%,transparent)`;
const cloud = Array.from({ length: 7 }, (_, i) => `${tint(0.2 * Math.exp((-CLOUD_REACH * i) / 6))} ${fixed((100 * i) / 6)}%`).join(",");
const halo = `radial-gradient(closest-side,${tint(0.55)},${tint(0.24)} 45%,transparent)`;
const centre = SIDE / 2;
const eyeLine = centre - EYE.above;

// Where the gaze rests through one loop at rest: [percent of the loop, x, y] in units of the drawing. A move takes MOVE percent.
const LOOKS = [[6, 1.8, -0.5], [15, -1.4, 0.4], [27, 0, 0], [41, -2, -0.8], [52, 0.9, 0.9], [63, 0, 0], [78, 2.1, 0.3], [88, -0.8, -0.9], [97, 0, 0]];
const MOVE = 2.4;
// While it works the gaze sweeps as the centre of a coherent state does, x(t) = x₀ · sin(ωt), sampled eight times a loop.
const SWEEP = Array.from({ length: 9 }, (_, i) => [i * 12.5, 2.2 * Math.sin((Math.PI * i) / 4), 0.25]);
// A translate in percent is a share of the moved box: the pair's box is the whole mark, a core's box is the core.
const PAIR = { wide: SIDE, tall: SIDE, reach: 1 };
const CORE = { wide: EYE.wide, tall: EYE.tall, reach: LEAD };
const shift = (x, y, box) => `transform:translate(${share(x * box.reach, box.wide)},${share(y * box.reach, box.tall)})`;
const wander = (box) => LOOKS.map(([percent, x, y], i) => `${fixed(percent - MOVE)}%{${shift(...(i ? LOOKS[i - 1].slice(1) : [0, 0]), box)}}${percent}%{${shift(x, y, box)}}`).join("");
const sweep = (box) => SWEEP.map(([percent, x, y]) => `${percent}%{${shift(x, y, box)}}`).join("");
const TYPING = ".cf-chat:has(input[name=pregunta]:not(:placeholder-shown))";

export const MARK_CSS = `
.cf-mark{position:relative;display:block;width:144px;height:144px;color:var(--t-acento)}.cf-empty .cf-mark{width:200px;height:200px}
.cf-mark::before{content:"";position:absolute;inset:${share(centre - 60)};border-radius:50%;background:radial-gradient(closest-side,${cloud})}
.cf-orbit{position:absolute;inset:0;margin:auto;width:var(--size);height:var(--size);fill:none;stroke:currentColor;stroke-width:2;opacity:var(--ink)}.cf-orbit path{vector-effect:non-scaling-stroke}
.cf-eyes{position:absolute;inset:0}.cf-eyes::before,.cf-eyes::after{content:"";position:absolute;top:${share(eyeLine - EYE.glow / 2)};width:${share(EYE.glow)};height:${share(EYE.glow)};border-radius:50%;background:${halo}}
.cf-eyes::before{left:${share(centre - EYE.apart - EYE.glow / 2)}}.cf-eyes::after{left:${share(centre + EYE.apart - EYE.glow / 2)}}
.cf-eye{position:absolute;top:${share(eyeLine - EYE.tall / 2)};width:${share(EYE.wide)};height:${share(EYE.tall)}}
.cf-eye:first-child{left:${share(centre - EYE.apart - EYE.wide / 2)}}.cf-eye:last-child{left:${share(centre + EYE.apart - EYE.wide / 2)}}
.cf-eye::after{content:"";position:absolute;inset:0;border-radius:50%;background:currentColor}
.cf-listening{display:none}${TYPING} .cf-listening{display:inline}${TYPING} .cf-default{display:none}
@media(prefers-reduced-motion:no-preference){
 @keyframes cf-turn{to{transform:rotate(360deg)}}
 @keyframes cf-wander{${wander(PAIR)}}@keyframes cf-lead{${wander(CORE)}}
 @keyframes cf-sweep{${sweep(PAIR)}}@keyframes cf-sweep-lead{${sweep(CORE)}}
 @keyframes cf-blink{0%,37.4%,39.8%,80.4%,82.8%,83.6%,86%,100%{transform:none}38.6%,81.6%,84.8%{transform:scaleY(.1)}}
 @keyframes cf-breathe{to{opacity:.55}}@keyframes cf-pulse{50%{transform:scale(1.12);opacity:.6}}
 .cf-orbit{animation:cf-turn var(--turn) linear infinite var(--sense);transition:scale .5s ease-out}
 .cf-eyes{animation:cf-wander 23s ease-in-out infinite;transition:translate .35s ease-out}
 .cf-eye{animation:cf-lead 23s ease-in-out infinite}.cf-eye::after{animation:cf-blink 7.3s linear infinite;transition:transform .25s ease-out}
 ${TYPING} .cf-orbit{animation-play-state:paused;scale:.9}${TYPING} .cf-eyes{animation-play-state:paused;translate:0 ${share(1.7)}}
 ${TYPING} .cf-eye{animation-play-state:paused}${TYPING} .cf-eye::after{animation:none;transform:scale(1.1)}
 ${TYPING} .cf-mark::before{animation:cf-breathe 1.6s ease-in-out infinite alternate}
 .cf-busy .cf-orbit{animation-duration:var(--busy-turn)}.cf-busy .cf-eyes{animation:cf-sweep ${2 * BEAT}s linear infinite}
 .cf-busy .cf-eye{animation:cf-sweep-lead ${2 * BEAT}s linear infinite}.cf-busy .cf-eye::after{animation:none;transform:scaleY(.8)}
 .cf-busy .cf-mark::before{animation:cf-pulse ${BEAT}s ease-in-out infinite}
}`;
