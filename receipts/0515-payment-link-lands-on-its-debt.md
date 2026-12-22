---
receipt: 0515
clauses: [SPEC-app-local§por-decidir]
code_sha: 3a16b71
verifier: code
novedad: arreglo: «Ya lo pagué» on the board opens the debt you chose, even when another one has the same name with or without an accent.
novedad_es: arreglo: «Ya lo pagué» en el tablero abre la deuda que elegiste, aunque otra se llame igual con o sin tilde.
---

# 0515 — Each «Ya lo pagué» link opens the debt it names

## red

On the invented household of `tests/fixtures/tablero-hogar`, with its two cards renamed «Río sint» and «Rio sint», both
«Por decidir» rows linked to the same fragment of `/pagos`, and the payment page gave both rows that id. The link of
«Rio sint» opened the row of «Río sint». The same happened with «Oro+ sint» and «Oro sint». With the fragment of the
parent commit restored, both new tests fail on exactly that.

## green

- `node --test scripts/lib/por-decidir.test.mjs => 30 passed, none failed @ 3a16b71`. Each link's fragment names a
  row on `/pagos` whose words are its own card and not the other one, for an accent and for a sign. The existing link
  test still finds «Alfa sint» under its unchanged fragment.

## note

The fragment spells the label as `normalizarEtiqueta` compares it, so case and extra spaces still fold. Labels made of
plain letters, digits and spaces keep the fragment they had. Both scenarios use invented labels.
