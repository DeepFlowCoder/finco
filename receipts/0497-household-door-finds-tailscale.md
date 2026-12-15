---
receipt: 0497
clauses: [SPEC-app-local§hogar]
code_sha: 1d53b8a
verifier: code
novedad: arreglo: From the Mac app installed with the disk image, «Aparatos» now finds Tailscale and turns the phone door on.
---

# 0497 — The installed app finds Tailscale for the phone door

## red

finco.app runs with the package's PATH only (`instalador/preparar.sh`: its `bin` and the system folders), and
Tailscale installs its command elsewhere (Homebrew, `/usr/local/bin` from the app's «Install CLI», or the app's
own binary). Reproduced with an installed package of the previous version, its code prepared into an empty folder: under its PATH `command -v tailscale` exits 1 while a Terminal finds the launcher, and «Aparatos» →
«Encender la puerta» → «Sí» answered 409 with «finco no encuentra el programa de Tailscale en esta Mac: ábrelo una
vez o vuelve a instalar el icono de finco», advice for a development icon that installation does not have. The door's
service would have inherited the same PATH through its plist.

## green

- `node --test scripts/lib/instalador-tailscale.test.mjs => 2 pass, 0 fail` @ 1d53b8a, ten runs in a row. The
  package's `bin/tailscale` is the real `instalador/tailscale.sh` under the package's PATH, with stand-ins in a
  temporary folder: it passes arguments, output and exit status through, prefers Homebrew, then the launcher,
  then the app, and with none installed exits 127, which `nombreDeLaTailnet` reads as `sin-programa`.
  A stand-in that drops its arguments, a finder that exits 1, and a reader that ignores 127 each fail it.
- `node --test scripts/lib/aparatos.test.mjs => 17 pass, 0 fail` @ 1d53b8a, ten runs in a row. Without
  Tailscale's program the door answers 409, runs nothing, and the notice and the no-QR text say to install
  Tailscale and name no icon; the development icon's command stays only in the maintainer's fold. With the
  previous texts both tests fail.
- `node --test --test-name-pattern FIC-22[78] scripts/lib/hogar.test.mjs => 3 pass, 0 fail` @ 1d53b8a. The new
  test builds the folder the way the app builds it (the package's file list, manifest and `preparar.sh`) and runs
  with the package's PATH, where no `tailscale` exists; the stand-in Tailscale sits in an Applications folder of the
  fixture. With none installed, «Aparatos» refuses with `tailscale-sin-programa` and launchd is not touched; once
  installed, it turns the door on and the door's service publishes itself through the same Tailscale. Without the
  finder in the package's `bin` it fails at that second step. The two earlier tests of the app's folder still pass.
- `node --test scripts/lib/tandas.test.mjs scripts/lib/tope-lineas.test.mjs scripts/lib/fronteras.test.mjs scripts/lib/agentes-podados.test.mjs scripts/lib/tipos-verificados.test.mjs => 35 pass, 0 fail`
  @ 1d53b8a.
- A package folder built from this commit the way `ops/dev/empaquetar.sh` lays it out, opened by its own
  `programas/servidor`: under the package's PATH `command -v tailscale` names the package's `bin/tailscale` and
  `tailscale version` answers from the Tailscale installed on the Mac. With the finder pointed at a missing place,
  «Aparatos» → «Encender la puerta» → «Sí» answers 409 with «finco no encuentra el programa de Tailscale en esta Mac:
  instálalo desde tailscale.com, ábrelo y conéctalo».
- The whole fast and slow batches did not run on this computer, whose load line held them under memory pressure;
  they run on CI for this change.

## note

- The finder travels inside the package, so a Mac stays on the old behavior until it updates to the first version
  built with this change.
- `FC_TAILSCALE_CANDIDATES` replaces the places the finder looks in. Tests set it so they never run the computer's
  own Tailscale, and the stand-in launchd of `tests/herramientas/stubs-tablero.mjs` passes it to the service.
