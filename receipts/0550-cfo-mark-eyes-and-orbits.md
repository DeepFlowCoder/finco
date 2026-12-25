---
receipt: 0550
clauses: [SPEC-app-local§identidad]
code_sha: 93a893a
verifier: code
novedad: The mark of «Tu CFO» has two eyes that blink and look around, inside wavy orbits that turn as the orbits of an atom do. It listens as you write and shows when the CFO is working.
novedad_es: La imagen de «Tu CFO» tiene dos ojos que parpadean y miran alrededor, dentro de órbitas onduladas que giran como las de un átomo. Te escucha mientras escribes y muestra cuando el CFO trabaja.
---

# 0550 — The mark of «Tu CFO» has eyes and orbits that follow Bohr and de Broglie

## red

On main (eef0526) the mark is a dot and four rings that swell and fade. The two new test files, run against main's
page outside the tree, fail 8 of their 9 tests: the page has no orbit and no eye to read. The ninth passes there too:
the rings already moved only inside the motion query, by `transform` and `opacity`.

## green

- `node --test scripts/lib/cfo-mark.test.mjs => 5 pass, 0 fail @ 93a893a`. Read from the served page, on invented
  words: four neighbouring levels; each wave closes after exactly n evenly spaced crests on a radius that grows as n²;
  a turn takes a time that grows as n³; neighbours turn in opposite senses and fade as 1/n²; while the CFO works a turn
  takes n beats and the page reloads on a whole beat; every animation and transition sits inside the motion query and
  moves only `transform` and `opacity`.
- `node --test scripts/lib/cfo-mark-chrome.test.mjs => 4 pass, 0 fail @ 93a893a`. In headless Chrome, at the Mac
  window's size and at 390 px: two eyes taller than wide, mirrored, a little above the centre and wholly inside the
  inner orbit; the orbits turn evenly on the clock Chrome runs, the eyes blink together and the gaze wanders and comes
  back to rest. Writing pauses every orbit, draws it in and turns the eyes down; only the cloud keeps breathing. While
  the CFO works the gaze follows sin(ωt) and every animation is, at the reload, where it began. With reduced motion
  Chrome reports no animation and no transition in any state, and the mark sits as it rests.
- Thirteen breaks, one at a time, each turn a test red: an animation outside the motion query; a period that grows as
  n²; one sense for every orbit; one eye; a beat that does not divide the reload; the `rotate` property instead of
  `transform`; one wavelength too many; a radius that grows as n; eyes that never blink; writing that does not pause
  the orbits; a sweep that is not a sine; the same ink for every orbit; eyes outside the inner orbit.
- `node --test scripts/lib/por-decidir-chrome.test.mjs scripts/lib/app-local-huecos.test.mjs scripts/lib/tandas.test.mjs => 55 pass, 0 fail @ 93a893a`.
  The two test files that stop below the bar read their frames through the shared helper as before, and a file that
  imports either helper is asked for the slow batch line.

## note

- Chrome moves a layer without the page's main thread only when its keyframes animate `transform` or `opacity`: the
  `rotate` property on an `<svg>` went back to the main thread sixty times a second. Measured on the invented page in
  headless Chrome without a GPU, 8 s a state, twice: the page's main thread is busy 0.1 % of the time at rest and
  while working, against 2.4 % and 4.9 % for the rings, and style is recalculated 0 times a second against 60. The
  whole browser, which without a GPU blends the layers in software, took 26 % of a core at rest against 19 %, 23 %
  while working against 30 %, and about 10 % with reduced motion in both.
- Only Chrome was run; the Mac window uses WebKit, where neither the look nor the cost was measured.
- The small icon of the «Tu CFO» destination in the bar keeps its dot and rings.
- Invented words only; no ledger or real data was opened.
