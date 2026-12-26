---
receipt: 0554
clauses: [SPEC-F2§B10, SPEC-finanzas§1-D2]
code_sha: a7d5bae
verifier: code
novedad: arreglo: An American Express statement a few cents off its printed totals, when finco cannot tell which side differs, is now rejected for you to correct against the paper instead of loading as an exact match.
novedad_es: arreglo: Un estado de American Express que no suma por unos centavos lo que imprime, cuando finco no sabe qué lado difiere, ahora se rechaza para que lo corrijas contra el papel, en vez de entrar como si cuadrara exacto.
---

# 0554 — A difference inside the Amex tolerance that §B10 cannot type is rejected

## red

On main (c3574610), an invented American Express statement from `tests/herramientas/recorrido-estados.mjs` whose summary title sits directly above its header, so the reader loses the previous balance, with printed charges 2 cents above its rows: the dry run printed `verificarContraTotales: OK — CUADRA`, the real ingest printed `CUADRA` and stored a balance assertion with no type, and a CFO pass loaded it unasked. §B10 could not type the difference (`totales-incompletos`), and the 2 cents sit inside the profile's 50-cent `tolerancia_centavos`, which admitted them as a match. The same statement 60 cents off was rejected with `[descuadre-contra-totales]`. The correction lane the «Corregir» screen's automatic button runs, and the bank's CSV lane (`--csv`), both refused the 2-cent statement with `[nada-que-arbitrar] … ya cuadra`. With main's `ingesta-pdf.mjs`, `carril-dl.mjs` and `carril-csv.mjs` (d4c9e29), the four new tests fail: the CFO loads 2 statements, the real ingest exits 0, and both lanes answer `nada-que-arbitrar`.

## green

- `node --test scripts/lib/diferencia-explicada.test.mjs => 8 pass, 0 fail @ a7d5bae`. Without the previous balance, the exact statement still enters as a plain match; 2 cents off, the real ingest is rejected with `descuadre-contra-totales` and writes no ledger, the dry run makes the CFO wait, the correction lane takes the difference up (`sin-cadena-que-acuse`, never `nada-que-arbitrar`), and a bank CSV that reads one purchase 2 cents higher resolves it to an exact match. The typed 2- and 60-cent statements still enter typed.
- `node --test scripts/cfo.test.mjs => 16 pass, 0 fail @ a7d5bae`. A CFO pass over the exact, the typed and the untyped Amex statement loads only the exact one and leaves two waiting as `casi-cuadra`.

## note

- FC-Entry 113 records the decision: an untyped difference inside the tolerance is rejected like one outside it; `tolerancia_centavos` stays in the profile and admits nothing by itself.
- The rejection and the E3 check before it read one condition (`descuadreSinTipificar`), computed after the correction and CSV lanes; the dry-run line and both lanes' triggers read `delta_centavos`, never `ver.ok`. Exact and typed statements enter as before.
- A statement loaded before this change keeps its assertion; `re-veredicto` does not relabel it, because the recomputed verdict blocks.
- Statements are invented; no real household data was opened.
