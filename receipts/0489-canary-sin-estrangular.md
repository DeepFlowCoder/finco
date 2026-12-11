---
receipt: 0489
clauses: [SPEC-finanzas§self-audit]
# code_sha: el commit de CÓDIGO verificado (el PADRE), no el de este commit.
code_sha: b6c0a43
verifier: code
---

# 0489 — the daily canary runs as Standard, not Background

In the source repository (private archive), the canary with re-execution raised ALARMA every day
since 26 November. The 10 December run took 3 h 47 min and reported «560 verde, 20 rojo», and the
20 red receipts came down to four commands: the whole `scripts/lib` suite, cited by 16 receipts;
`hogar.test.mjs`, cited by three; and a three-file `node --test`, cited by one. Everything else
came out OK, and those same tests passed when run by hand and in CI.

The difference was the job: the plist asked for `ProcessType` Background, and launchd gives such a
job only the CPU nobody else wants. On a busy Mac the run crawls, and the tests it re-runs (and the
code they test) set clock limits that expire with nothing broken. Receipt 0478 (private archive)
had already measured that brake with the CFO meeting: 83 s under Background against 23 s from the
terminal.

The template now asks for `ProcessType` Standard, which is the same as asking for no class: the job
competes for the CPU like any process started by hand, without going ahead of the apps.
`canary.sh instalar` copies the template as is, so an already installed plist stays on Background
until it is reinstalled.

## red

On the source repository's tree, which carries the same tests with the same clock limits as this
one, and with the `scripts/lib` suite under the same policy as Background (`taskpolicy -c
background` in launchd's environment: `env -i` with HOME, TMPDIR and the wrapper's PATH): 5050
tests pass and 8 fail in 2562 s. All eight are clock limits, none is logic:

1. `extraer-paginas.mjs` probes `pdftotext -v` with a 5 s limit and, once it expires, says the PDF
   extractor is not installed: `detalle-vacio` §VACIO-26 and `encadenamiento-saldos` §R3-11 and
   §R3-12.
2. `carpeta-de-uso.mjs` cuts each `git` call at 120 s: the rehearsal of the folder that is ahead
   comes out `[carpeta-git-fallo]`.
3. `hogar.test.mjs` waits 15 s for the gate to answer: the two H14 cases of the residual rule.
4. `instalar-version.test.mjs` cuts `ops/version.sh` at 30 s: V3 comes out with status `null`.
5. `ops-app.test.mjs` waits 15 s for a use's entry: §APP-VIVO.

That names all four commands: the whole suite falls on any of the eight, the three
`hogar.test.mjs` ones on H14 and the three-file one on V3.

## green

- `node --test scripts/lib/traslado-agentes.test.mjs => 4 pass, 0 fail @ b6c0a43`; ten runs in a
  row, no failures. With the previous template (Background) the new test fails: launchd receives
  `<string>Background</string>`.
- End to end, the source repository's canary as a throwaway launchd job, in a copy without data:
  the new template with the same substitution as `canary.sh instalar`, `RunAtLoad` instead of the
  schedule and an `osascript` that does not notify. launchd started it with
  `spawn type = daemon (3)`, which is how it names the Standard class (a canary installed under
  Background says `background (5)`). It took 50 min 32 s and closed `self-audit OK` with
  «581 verde, 0 rojo»: the four commands that came out red passed. It started with the Mac lightly
  loaded, so it does not repeat the busy morning of 10 December; the `red` reproduction covers
  that.

## note

- This repository was born without the source repository's receipts, so today its canary does not
  re-run those suites; the brake comes back as soon as a receipt here cites a test with a clock
  limit.
- The other launchd agents (avisos, CFO, junta) stay on Background: they run for minutes, not the
  suite, and the junta already waits for `claude` with its limit measured under Background
  (receipt 0478, private archive).
- `binarioPresente` mistakes slow for missing: a `pdftotext -v` that takes more than 5 s is
  reported as not installed. This change does not touch it; the canary no longer triggers it.
