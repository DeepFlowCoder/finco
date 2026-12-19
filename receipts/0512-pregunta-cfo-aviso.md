---
receipt: 0512
clauses: [STRATEGY§vision]
code_sha: b69c05f
verifier: code
novedad: The «Pregúntale a tu CFO» notice now says that what you type leaves as written and that finco only stops the identifiers it recognizes, such as account and card numbers, e-mails, home-folder paths and private-network names.
---

# 0512 — The CFO question notice says what leaves

## red

The notice ended «Escribe sin nombres ni cifras.», but `juzgarPregunta` refuses only an empty or too long question or one with an identifier that `hasSensitive` recognizes. With invented sentences it approved «¿Puedo pagar $4,500 en Liverpool el 15 de enero con mi sueldo?» and «Mi nombre es Carla Rivas y gano 38000 al mes…», and refused a ten-digit run. The refusal message also promised that a «cifra» was refused.

## green

- `node --test scripts/lib/asesor/consulta-cfo.test.mjs => 30 pass, 0 fail` @ 599753f plus this change. The new test «el juez de la pregunta frena sólo identificadores y la pantalla lo dice» approves the amount, merchant, date, name and salary sentences, refuses the ten-digit run and the card number with `pregunta-con-datos`, and reads the rendered screen. Run against the previous `semana.mjs` it fails (3 fail: the new test and the two that read the refusal message).
- The refusal rule is unchanged; only the notice and the refusal message changed. `STRATEGY.md` gains the Vision sentence after the advisor's envelope.

## note

- On-screen text stays in Spanish; a data exit rule, approved by the maintainer on the merge card.
- Tests use invented sentences only; no real household data was opened.
