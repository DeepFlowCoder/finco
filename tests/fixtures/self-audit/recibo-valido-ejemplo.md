---
receipt: 9999
clauses: [SPEC-finanzas§ejemplo]
code_sha: 0000000
verifier: code
---
## red
Recibo SINTÉTICO válido de ejemplo (para el VERDE del validador): frontmatter
completo + green con un comando machine-checkable.

## green
`node --test scripts/lib/self-audit.test.mjs => N/N PASS` (comando parseable; forma OK).

## note
Fixture; no es un recibo real del árbol.
