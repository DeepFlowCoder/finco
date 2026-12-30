# Libro compartido (household kind)

Canon: `decisions.md` FC-Entry 119, amended by FC-Entry 120, 121 and 122.

- **Kind:** `config/tipo-hogar.json` (`tipoDeHogar`, `fijarTipoDeHogar` in `scripts/lib/libro-disco.mjs`). Missing file = finances; an unreadable one is refused.
- **Tables:** `db/migrations/0055_libro_compartido.sql` (`lc_*`). They exist in every ledger and stay empty where the kind is not used.
- **Arithmetic:** `scripts/lib/libro-cuentas.mjs` (pure): `saldos`, `pagosMinimos`, in BigInt. Balances are derived on each read.
- **Judge:** `scripts/lib/libro-juez.mjs` (pure) is the only place that decides who may do what; an actor is a person of the household's list plus the channel (`mac` or `app`). `libro-disco.mjs` simulates with it and saves under the same token (actor, book revision, act) inside one transaction, under the household write lock, that also writes the history row; a different token is `simulacion-caducada`.
- **Identity:** a book person links to `<person id>:<login>`; authorship is kept on the book person (`p:<id>`), so a reused id inherits nothing and relinking the new account to the same person restores it. A writer with no person in the book signs with their account, and that does not survive a change of account.
- **Receipts:** the act carries bytes (at most 10 MB), kept as `data/libro/recibos/<sha256>.<ext>` at 0600 only when the approved write names them. PNG and JPEG are checked for being whole (chunk checksums, markers) and PDF by the reader's recognizer: this shows a file is not cut, not that it can be read.
- **Terminal:** `scripts/libro.mjs` (`iniciar`, `saldos`, `simular`, `aplicar`) via `scripts/lib/libro-terminal.mjs`, run by the titular on the Mac: act on stdin, output on the screen only (exit 3 without one), one household root (`--raiz`).
- **Not built here:** screens and cards, the new household on the Mac, the bridge to finances and the common fund.
- **Tests:** `libro-cuentas.test.mjs`, `libro-disco.test.mjs`, `libro-juez.test.mjs` (judge table by role, plus a falsifier that removes named controls from a copy of the judge and asks that the guarded act then pass), `scripts/libro.test.mjs`. Invented households only.
