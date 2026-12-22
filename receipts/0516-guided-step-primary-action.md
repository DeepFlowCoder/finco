---
receipt: 0516
clauses: [SPEC-app-local§por-decidir]
code_sha: 4c90807
verifier: code
novedad: arreglo: While you finish setting up, the board highlights only the next step of the guided start.
novedad_es: arreglo: Mientras terminas de configurar, el tablero destaca sólo el siguiente paso del inicio guiado.
---

# 0516 — One primary action on a partly set-up board

## red

On a board whose guided start was unfinished, «Por decidir» kept its first row filled beside the next guided step.
A synthetic household with income alone showed two filled controls on the board and after saving a level. One
with accounts and statements but no income showed two as well, and a matter's preview added its «Guardar» to the
guided step. The three new tests in `por-decidir.test.mjs` fail on the previous commit with two filled controls each.

## green

- `node --test --test-concurrency=1 --test-name-pattern=emphasized scripts/lib/por-decidir.test.mjs => 5 passed, none failed @ 4c90807`. The next guided step owns the only filled button in both partly set-up households, and a pending preview keeps it while it waits.

- `node --test --test-concurrency=1 scripts/lib/por-decidir.test.mjs scripts/lib/inicio-guiado.test.mjs => 38 passed, none failed @ 4c90807`. The matters, their acts and the guided start keep their behavior.

## note

The page rule and its exception list did not change. Every row of «Por decidir» keeps its place and its control.
All scenarios use invented households.
