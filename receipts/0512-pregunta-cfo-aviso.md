---
receipt: 0512
clauses: [STRATEGY§vision]
code_sha: b42030e
verifier: code
novedad: The «Pregúntale a tu CFO» notice now says that what you type leaves as written and that finco only stops the identifiers it recognizes, such as account and card numbers, e-mails, home-folder paths and private-network names.
novedad_es: El aviso de «Pregúntale a tu CFO» dice que lo que escribes sale tal cual y que finco sólo detiene los identificadores que reconoce: cuentas, tarjetas, correos, rutas personales y equipos en redes privadas.
---

# 0512 — The CFO question notice says what leaves

## red

The notice ended «Escribe sin nombres ni cifras.», but `juzgarPregunta` refuses only an empty or too long question or one with an identifier that `hasSensitive` recognizes. With invented sentences it approved «¿Puedo pagar $4,500 en Liverpool el 15 de enero con mi sueldo?» and «Mi nombre es Carla Rivas y gano 38000 al mes…», and refused a ten-digit run. The refusal message also promised that a «cifra» was refused.

Against the previous `semana.mjs` (main's) the new test and three others that read the refusal or the response text fail: 4 fail, 26 pass.

## green

- `node --test scripts/lib/asesor/consulta-cfo.test.mjs => 30 pass, 0 fail` @ b42030e. The test approves the amount, merchant, date and name sentences, refuses the ten-digit run and the card number with `pregunta-con-datos`, submits an allowed invented question to the fake client and checks it arrives unchanged, and reads the full notice before and after the answer.
- The refusal rule is unchanged; the notice, the refusal message and the response note changed. `STRATEGY.md` gains the Vision sentence and its limit; `AGENTS.md` and `SECURITY.md` scope their exit claims; `decisions.md` records FC-Entry 097.

## note

- On-screen text stays in Spanish. This is a data exit rule: the maintainer approves it on the merge card; no approval is recorded here.
- Tests use invented sentences only; no real household data was opened.
