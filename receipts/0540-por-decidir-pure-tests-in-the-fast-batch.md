---
receipt: 0540
clauses: [SPEC-app-local§por-decidir]
code_sha: 122428e
verifier: code
---

# 0540 — «Por decidir»'s pure tests run on every pull request again

## red

Receipt 0535 added a test that opens headless Chrome to `scripts/lib/por-decidir.test.mjs`, and `scripts/lib/tandas.mjs`
moved the whole file to the slow batch, which a pull request skips. Receipt 0538 kept it there with a `// tanda: lenta`
line. Its other 34 tests start no process, yet they ran only after merge, on main. On d858b7e `node scripts/tandas.mjs
lentas` lists `scripts/lib/por-decidir.test.mjs`, and the new check in `tandas.test.mjs` fails there with «the files that
open Chrome: scripts/lib/app-local-huecos.test.mjs, scripts/lib/por-decidir.test.mjs».

## green

- `node --test scripts/lib/por-decidir.test.mjs => 34 passed, none failed @ 122428e`. The file carries no batch line and
  `node scripts/tandas.mjs rapidas` lists it. With `CI=1` and no Chrome on `PATH` its 34 tests still pass, so none of
  them opens Chrome.
- `node --test scripts/lib/por-decidir-chrome.test.mjs => 2 passed, none failed @ 122428e`. The two Chrome tests of
  receipts 0535 and 0537, with the same assertions, behind a `// tanda: lenta` line; only `node scripts/tandas.mjs
  lentas` lists the file. With `CI=1` and no Chrome on `PATH` both fail.
- `node --test scripts/lib/tandas.test.mjs => 10 passed, none failed @ 122428e`. Its new check fails when
  `por-decidir.test.mjs` gets its `// tanda: lenta` line back («por-decidir.test.mjs left the fast batch») and when
  `por-decidir-chrome.test.mjs` loses its own («opens Chrome and runs in the fast batch»).

## note

The two files hold the same 36 test names `por-decidir.test.mjs` held on d858b7e, and `node scripts/tandas.mjs auditar`
still finds the union of both batches complete. They share the household setup and the card readers through
`tests/herramientas/board-household.mjs`. The `green` of receipts 0535 and 0537 still re-runs `por-decidir.test.mjs`,
which no longer holds their Chrome tests; the second command here re-runs those tests in their new file.
