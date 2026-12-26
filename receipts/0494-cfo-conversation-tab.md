---
receipt: 0494
clauses: [SPEC-app-local§semana, SPEC-finanzas§asesor-A9]
code_sha: 656083f
verifier: code
novedad: The local Mac owner can talk to the CFO in its own tab and choose the Claude Code model for chat and weekly meetings.
novedad_es: Quien usa finco en la Mac puede hablar con su CFO en una pestaña propia y elegir el modelo de Claude Code para el chat y las juntas semanales.
---

# 0494 — CFO conversation tab

## red

Ten checks rejected the previous version on a synthetic household. It had four local destinations,
kept the question form in the weekly review and had no read-only conversation page, model picker
or proposal link in the chat.

## green

- `node --test scripts/lib/asesor/consulta-cfo.test.mjs => 31 pass, 0 fail @ 656083f`: a stand-in Claude client called the real advisor transmitter. Refresh showed the completed turn without spending another envelope. Chat and the weekly meeting used the saved model; an invalid preference did not launch the client.
- `node --test scripts/lib/personas-hogar.test.mjs => 12 pass, 0 fail @ 656083f`: the route matrix kept the chat, its submit action and the model preference exclusive to the local Mac.

## note

FC-Entry 108 moves the existing CFO rather than adding a second agent. The monthly cap, tool set and
proposal review remain unchanged. These checks did not use a real subscription or a physical phone.
