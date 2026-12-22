---
receipt: 0527
clauses: [SPEC-finanzas§1-D2, SPEC-F2§B10]
code_sha: e2cd706
verifier: code
novedad: arreglo: Your CFO no longer loads on its own an American Express statement whose rows miss its printed totals by a few cents; it waits for you, as any statement that does not match exactly does.
novedad_es: arreglo: Tu CFO ya no carga por su cuenta un estado de American Express cuyos movimientos no suman por unos centavos lo que el estado imprime; te espera, como cualquier estado que no cuadra exacto.
---

# 0527 — The CFO waits on a difference typed inside the Amex tolerance

## red

On an invented household with two American Express statements from `tests/herramientas/recorrido-estados.mjs`, one exact and one whose printed charges are 2 cents above its rows, a CFO pass on main (a617763) loaded both. The ingest's dry run of the second printed `verificarContraTotales: OK — CUADRA`: the 2 cents sit inside the profile's 50-cent `tolerancia_centavos`, and the dry run chose its line from the tolerance, while the real ingest of the same file types the difference as `descuadre-explicable`. «Tu semana» then said the CFO loaded it because it «cuadró exacto». With the old line, the new CFO test fails (2 loaded, none waiting) and so does the dry-run assertion at 2 cents (the CFO would load it).

## green

- `node --test scripts/cfo.test.mjs => 16 pass, 0 fail @ e2cd706`. The exact statement loads and the one off by 2 cents waits as `casi-cuadra`; the ledger and the CFO history hold only the exact one.
- `node --test scripts/lib/diferencia-explicada.test.mjs => 4 pass, 0 fail @ e2cd706`. At 0, 2 and 60 cents the dry run lets the CFO load, wait and wait, and agrees with the real ingest's acknowledgement (match, explained, explained).

## note

- The CFO's rule is unchanged (`VERIFICACION_QUE_PASA`, `juzgarCarga`): only the dry run's line now follows the typed verdict, as the real ingest's line already did.
- A difference inside the tolerance that §B10 cannot type still reads CUADRA in both lines; changing that changes a judge and is left for the maintainer.
- Statements are invented; no real household data was opened.
