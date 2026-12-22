---
receipt: 0518
clauses: [SPEC-app-local§registro]
code_sha: bb5398f
verifier: code
novedad: arreglo: The statements page of a card opens again after its statement is loaded when only the balance at the cut-off is still missing.
novedad_es: arreglo: La página de estados de una tarjeta vuelve a abrir tras cargar su estado cuando sólo falta el saldo al corte.
---

# 0518 — Estados renders a card missing only the balance at the cut-off

## red

On an invented household with one American Express card whose minimum payment was typed from the bank's portal, an
invented Amex statement for January that reconciles was loaded from the card's own «Traer el estado». The «Incorporar»
answer and every later visit to that card's Estados page answered 500 «No se pudo completar», with a `TypeError`
reading `some` of undefined in `verboDePaso`. The statement cannot confirm the balance at the cut-off (the card's
profile closes on the payment to avoid interest, and the deferred balance the total debt needs is not printed), so the
only missing datum was `saldo`, which is not looked up in the statement. The panel's button then asked the step's verb
from the account, which carries no step name. The new test fails on the parent commit with that same `TypeError`.

## green

- `node --test scripts/lib/inicio-por-cuenta.test.mjs => 8 passed, none failed @ bb5398f`. On an invented card whose
  minimum came from the portal, «Poner al día» and the Estados page both say «Falta el saldo al corte» and offer the
  same button, «Anotar el saldo al corte desde la app», which opens the card's form on its balance. The existing
  minimum-payment case still offers «Búscalo en tu estado» with the bank-app fallback.
- `node --test scripts/lib/recorrido-hogar.test.mjs => 11 passed, none failed @ 6c4fa55`. The household journey now gives
  its Amex card the minimum from the portal: the statement enters and the card's Estados page answers 200 with «Falta
  el saldo al corte» and its button. With the parent's `registro.mjs` restored, step 2 fails on «No se pudo completar».

## note

The same household, served over HTTP with the fix, answered 200 to «Incorporar» and to the Estados page, and the button
opened «Ver todos los datos» on «Saldo hoy». A card whose minimum is still missing keeps its earlier path: the minimum is
the first missing datum and is looked up in the statement. All figures and labels are invented.
