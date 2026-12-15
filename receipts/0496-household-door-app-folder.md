---
receipt: 0496
clauses: [SPEC-app-local§hogar, SPEC-app-local§versiones]
code_sha: 6f2dc1f
verifier: code
novedad: arreglo: The phone door now turns on from the folder the Mac app installs into, and it still refuses code that is not the installed version.
---

# 0496 — The phone door proves the installed version without git

## red

The folder the Mac app copies its code to has no git, so `exigirVersionHogar` could not read the annotated
tag, HEAD or a clean tree, and refused every published version with `hogar-version-difiere`. Reproduced with
the published arm64 dmg of the previous version: its code prepared into an empty folder by its own
`preparar_uso`, its registry reconciled with the package and two synthetic people saved, `sh ops/hogar.sh
instalar` answered «la versión instalada no está aprobada o esta carpeta cambió; no se instala» before it
reached Tailscale or launchd (stubs recorded no call).

## green

- `node --test scripts/lib/app-code-manifest.test.mjs => 4 pass, 0 fail` @ 6f2dc1f. Each test was seen
  failing against a broken checker: one that accepts an untagged build, ignores extra files, skips the
  hash, holds `perfiles.json` and `.DS_Store` to the manifest, or follows links.
- `node --test --test-name-pattern FIC-227 scripts/lib/hogar.test.mjs => 2 pass, 0 fail` @ 6f2dc1f,
  ten runs in a row. The two tests build the folder the way the app does (the package's file list and
  manifest, the real `instalador/preparar.sh`, the registry reconciled, the package's git stub ahead on
  PATH): the door installs, enrols the partner and saves a level, then an appended newline in one code file
  makes `comprobar` and the next write refuse; a folder without a manifest, or with one not built from the
  tag, is refused and no plist is written.
  Against the guard as it was, the first test fails at `instalar`; against a guard that trusts any
  manifest, both fail.
- `bash ops/dev/empaquetar.sh --salida <tmp> --version v1.6 => a signed arm64 dmg whose manifest names v1.6`,
  built from a throwaway clone of this branch with a local annotated tag that was never pushed. On that
  package, `node ops/dev/code-manifest.mjs check --app <finco.app> --version v1.6 => every code file matches`
  (591 files) and `--version v1.5` exits 1 with `version-differs`. Its code prepared into an empty folder by
  its own `preparar_uso`, with the registry reconciled: `comprobar` printed «Versión aprobada y personas
  válidas» and `instalar` went on to Tailscale (a stub that fails), where the previous dmg had stopped at the
  version. With one newline appended to a code file, both refused again with `hogar-version-difiere`. The
  check takes 60 to 150 ms per write through the door.
- `node --test $(node scripts/tandas.mjs rapidas) => 3863 pass, 0 fail` @ 6f2dc1f, and the slow files that cover the
  changed surfaces, one at a time:
  `node --test --test-concurrency=1 scripts/lib/hogar.test.mjs scripts/lib/instalador-preparar.test.mjs scripts/lib/instalador-lista.test.mjs scripts/lib/carpeta-a-la-app.test.mjs scripts/lib/instalar-version.test.mjs scripts/lib/version-ofertas.test.mjs scripts/lib/tablero-hogar.test.mjs => 130 pass, 0 fail`.
  The whole slow batch was not run locally; it runs on main after the merge.

## note

- `perfiles.json` is outside the manifest: `preparar_uso` keeps the reader rules the person taught it over
  the package's, so the package cannot vouch for it. Finder's `.DS_Store` is ignored, as git ignores it.
- The guard and the manifest travel inside the package, so a Mac on the previous version stays refused until
  it updates to the first version built with this change.
- Like the git checks it replaces, the manifest stops accidents (an edited or half-copied file, a build that
  was not the tag), not a deliberate rewrite by the same macOS user.
