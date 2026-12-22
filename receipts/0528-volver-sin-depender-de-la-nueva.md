---
receipt: 0528
clauses: [SPEC-app-local§versiones]
code_sha: 0630dde
verifier: code
novedad: finco tries a new version on a copy of your data before installing it, and you can go back to the previous one even when the new one does not open.
novedad_es: finco prueba la versión nueva con una copia de tus datos antes de instalarla, y puedes volver a la anterior aunque la nueva no abra.
---

# 0528 — going back does not depend on the new version

## red

A version whose migration failed or whose server did not start was installed anyway, and going back was only offered
by a window whose server was up: with the new version down there was no way back from the app.

## green

- `node --test scripts/lib/version-ensayo-previo.test.mjs => 6 pass, 0 fail` @ 0630dde. Seen failing with the migration
  step removed, the server start removed, the «Tu registro» check removed, the real-household open removed and the
  shutdown removed.
- `node --test scripts/lib/actualizar-paquete.test.mjs => 28 pass, 0 fail` @ 0630dde. Seen failing without the
  rehearsal call, without the post-swap open and without the reopen that restores the old package's code in the folder of use.
- `node --test scripts/lib/ensayo-publicacion.test.mjs => 7 pass, 0 fail` @ 0630dde: the release rehearsal refuses a
  version that does not start and one whose migration fails, with the new engine and with an older one, and one that
  passes the rehearsal but does not open the real household (seen failing with the post-swap open removed).
- The window's menu item, failure offer and refusal sentences are Swift and were not compiled on the Linux host that wrote them.

## note

Invented households only.
