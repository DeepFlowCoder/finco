---
receipt: 0508
clauses: [SPEC-finanzas§asesor, SPEC-app-local§registro]
code_sha: 38aecbb
verifier: code
novedad: Turning on the junta says under what conditions totals leave, asks once that «Ayudar a mejorar Claude» is off and shows the date.
novedad_es: Al activar la junta, finco dice bajo qué condiciones salen los totales, pide una vez que «Ayudar a mejorar Claude» esté apagado y muestra la fecha.
---

# 0508 — The conditions under which totals leave, said where the junta is turned on

## red

Only `asesor.mjs conectar` said that totals leave linked to the sending account and that retention depends on «Ayudar a mejorar Claude». The app, where the junta is turned on, and «Tu semana» said nothing; README and the Vision said «anonymized totals».

## green

- `node --test scripts/lib/agentes-app.test.mjs => 49 pass, 0 fail @ 38aecbb`: the junta's confirmation prints every line of the constant and a required checkbox; without the word nothing is installed; the date is kept once (mode 0600), shown with «finco no puede leer ese ajuste», not asked again, and asked again on other wording; a junta installed from the terminal shows it never got the word. Breaking the guard in the route turns the first test red.
- `node --test scripts/lib/asesor/condiciones.test.mjs scripts/lib/asesor/consulta-cfo.test.mjs scripts/lib/asesor/ops-asesor.test.mjs`: the constant's content, the record judge on typed records, «Tu semana» and the terminal print the same lines.
- Fast and slow suites (`scripts/tandas.mjs rapidas|lentas`): green apart from the layer test that sent the route through `acciones/agentes.mjs`, fixed in the second commit.

## note

Sources read on 2026-12-17 (the constant's `FUENTES`): privacy.claude.com articles 10023548 (how long data is stored, consumer; page dated July 1, 2026), 10023580 (model training, consumer; March 16, 2026), 7996866 (organization data; July 1, 2026) and anthropic.com/legal/commercial-terms (effective Jun 17, 2025: «Anthropic may not train models on Customer Content»), plus anthropic.com/news/updates-to-our-consumer-terms (five years when training is allowed).

Where the plan was off: it said «30 days» with the setting off. The current consumer article says a chat is kept until the person deletes it and leaves the back end within 30 days after that; the constant says that. The `cfo` agent (statements and rules) sends nothing to Claude, so only the junta asks; «Tu semana» carries the same text for the CFO consultation. A terminal install of the junta skips the checkbox; its row says so. The advisor's envelope is unchanged. Measured on synthetic fixtures only.
