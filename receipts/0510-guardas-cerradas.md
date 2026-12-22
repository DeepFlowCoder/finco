---
receipt: 0510
clauses: [SPEC-finanzas§self-audit]
code_sha: 459231f
verifier: code
novedad: arreglo: Four guards now refuse when something fails instead of letting the work through: a frozen-month read, the test runner's roots, the standalone form server and PDF inflate.
novedad_es: arreglo: Cuatro guardas ahora se niegan cuando algo falla, en vez de dejar pasar el trabajo: la lectura de un mes congelado, las raíces del ejecutor de pruebas, el servidor del formulario suelto y la descompresión de PDF.
---

# 0510 — four guards that refuse on failure

## red

- `mesCongelado` swallowed every error and answered «not frozen», so a locked or broken ledger let `insertEstado` and `borrarEstado` go on as if the month were open.
- Under `node --test` the code tree was a permitted root, so a test could write a household under `data/` of the checkout without anything noticing.
- The standalone form server (without `--app`) answered any Host and any Origin, which the app's door already refused.
- Three `inflateSync` calls in the PDF readers had no output limit, so one stream could allocate all the memory before anybody looked.
- The probe-before-migrate scan read only top-level `scripts/*.mjs`, so a module in `scripts/lib` could migrate before probing the volume.

## green

- `node --test scripts/lib/congelar.test.mjs => 18 pass, 0 fail @ 459231f`. Over a locked file ledger (a second connection holds `BEGIN EXCLUSIVE`) `mesCongelado`, `insertEstado` and `borrarEstado` throw `locked` and nothing is written or deleted.
- `node --test scripts/lib/confinamiento.test.mjs => 27 pass, 0 fail @ 459231f`. Under the runner the only root is the system temp folder, and opening a ledger under the tree's `data/` is refused as `libro-fuera-del-arbol`, leaving no directory.
- `node --test scripts/lib/formulario-suelto-origen.test.mjs => 2 pass, 0 fail @ 459231f`. A foreign Host is `403 host-no-local`; a foreign or `null` Origin on `POST /borrador` is `403 origen-foraneo` and no draft is written; its own Origin saves. With `--nombre-formulario <tailnet name>` (what `ops/formulario.sh abrir` prints for the partner's phone) that exact name as Host and Origin saves a draft while any other name, a foreign Origin and `null` stay refused.
- `node --test scripts/lib/pdf-inflado.test.mjs => 4 pass, 0 fail @ 459231f`. A stream of exactly the limit inflates; one byte more is refused by name in the three readers (`inflado-excede-tope`, `sello-inflado-excede-tope`, and `excedenTope` in the trace count).
- `node --test scripts/lib/migrate-atomico.test.mjs => 5 pass, 0 fail @ 459231f`. The scan now covers `scripts/lib`; three modules that migrate a temp copy or a synthetic ledger are listed with their reason.
- `node --test $(node scripts/tandas.mjs rapidas) => 3943 pass, 0 fail @ 459231f` and `node --test $(node scripts/tandas.mjs lentas) => 1640 pass, 0 fail, 2 skipped @ 459231f`.
- Each control was broken in the working tree and its test went red before restoring: the catch returning `false` for every error (§C1-3b red); `raicesPermitidas` ignoring `NODE_TEST_CONTEXT` (3 red in `confinamiento.test.mjs`); the Host and Origin line removed from the standalone server (its test red); `inflateSync` without `maxOutputLength` (`pdf-inflado.test.mjs` red); a `scripts/lib` module calling `migrate(` with no probe (the scan names it); the `--nombre-formulario` allowance removed (its test red).

## note

Measured on synthetic fixtures only. Guard 2 turned 39 slow tests red (their children opened the checkout's household); each now gets a temp household (`tests/herramientas/hogar-de-prueba.mjs`, `--db`, `FC_*` variables, a `cwd` in the temp folder). Three production edits ride with it: `ops/categorias.sh quitar` passes `--db "$DB"` like its other branches, `hogar-unidad.mjs recuperar` honours `FC_HOGAR_RAIZ` like `ruta` does, and `correr()` takes an optional `cwd`. The form pages now say `referrer-policy: same-origin`, because `no-referrer` makes the browser send `Origin: null` on its own POSTs, which the shared Host and Origin judge refuses.

The `--nombre-formulario` refusal sits beside the other flag refusals, and the recordatorio loader moved to `scripts/lib/recordatorio-disco.mjs` to keep `onboarding-formulario.mjs` under its lowered ceiling. The staging tests in `permisos-hogar.test.mjs` build their households under the temp folder, the runner's only root, and `TOPE_INFLADO_BYTES` is no longer exported, since only a test used it.
