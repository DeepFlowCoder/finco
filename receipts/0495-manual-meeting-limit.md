---
receipt: 0495
clauses: [SPEC-finanzas§asesor-A9]
code_sha: b84badc
verifier: code
novedad: arreglo: A full meeting started from the weekly page now respects the envelope limit shown on its button.
---

# 0495 — Manual meeting envelope limit

## red

The full-meeting button advertised eight envelopes. On the synthetic household, the client received nine successful tool responses and the transmitter logged nine deliveries.

## green

- `node --test scripts/lib/asesor/consulta-cfo.test.mjs scripts/lib/asesor/junta-sola.test.mjs => 46 pass, 0 fail @ b84badc` with the two files run serially. The new test submits the served full-meeting button and checks the client's response against the transmitter's log. The ninth call was refused and the monthly count stayed at eight. This regression also passed ten consecutive runs on its own.

## note

The weekly page identifies the meeting limit rather than reporting that the month is exhausted. The monthly allowance is unchanged.
