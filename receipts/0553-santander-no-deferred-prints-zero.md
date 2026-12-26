---
receipt: 0553
clauses: [SPEC-F2§B11]
code_sha: 143dc45
verifier: code
---

# 0553 — a Santander month without deferred debt keeps its amount to avoid interest

## red

Three one-at-a-time breaks each turn the new reader test red: a reader that reads a printed zero as an absent line (`saldo_a_meses: null`), an assertion that drops a zero before the ledger (`|| null`), and a payments arithmetic that reads a zero deferred balance as unmeasured (motive `diferido-no-medido`). As a control, the same synthetic statement with its «SALDO CARGOS A MESES» line removed loads with a null deferred balance: the board shows «—» and «mín. $620» with «no se midió cuánto del saldo está diferido a meses», and «Ya lo pagué» shows «— sin dato». That is the gap BBVA months had before FC-Entry 112.

## green

- `node --test scripts/lib/pdf-estado-santander-credito.test.mjs => 27 pass, 0 fail @ 143dc45`: a synthetic Santander month without deferred debt that prints «SALDO CARGOS A MESES 0.00» reads a deferred balance of 0, the assertion keeps 0, and the amount to avoid interest is the statement's own «PAGO PARA NO GENERAR INTERESES 9,500.00».
- `node --test scripts/lib/celda-de-signo.test.mjs scripts/lib/fila-partida-credito.test.mjs scripts/lib/fecha-ilegible.test.mjs scripts/lib/texto-que-no-se-ve.test.mjs scripts/lib/tres-numeros.test.mjs => 97 pass, 0 fail @ 143dc45`: the tests that walk every Santander credit fixture accept the new one.
- The new test passed 10 runs in a row. The app served on an invented household with a fixed clock loads that statement and shows «$9,500» to avoid interest «del estado de cuenta de ene 2026» beside «mín. $620» on the board, and «Sin interés este mes» in «Ya lo pagué».
- The fast batch (4265 pass, 0 fail) and the slow batch (1912 pass, 0 fail, 11 skipped) pass at the same test change before its rebase onto six unrelated main commits; the fast batch passes again in the pre-commit hook of this receipt.

## note

- Why a month without deferred debt prints the line: the standardized credit card statement format (CONDUSEF agreement in the Diario Oficial de la Federación of 29 December 2022, mandatory from 17 October 2024) forbids removing information (general rule I) and puts «Saldo cargos a meses» in the «NIVEL DE USO DE TU TARJETA» table (13 b), with «Saldo deudor total» as «Saldo cargos regulares» + «Saldo cargos a meses» (13 c).
- No reader, judge or ledger rule changes. An absent line still reads as unknown, never zero (FC-Entry 112 covers BBVA only). A Santander statement without the line, such as one from before the standardized format, or one whose zero the reading cannot make out, still shows the gap.
- No real statement or ledger was opened; every figure is invented.
