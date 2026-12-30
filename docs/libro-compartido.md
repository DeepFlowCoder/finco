# Libro compartido (household kind)

Canon: `decisions.md` FC-Entry 119, amended by FC-Entry 120.

- **Kind:** `config/tipo-hogar.json` (`tipoDeHogar`, `fijarTipoDeHogar` in `scripts/lib/libro-disco.mjs`). Missing file = finances; an unreadable one is refused.
- **Tables:** `db/migrations/0055_libro_compartido.sql` (`lc_*`). They exist in every ledger and stay empty where the kind is not used.
- **Arithmetic:** `scripts/lib/libro-cuentas.mjs` (pure): `saldos`, `pagosMinimos`, in BigInt. Balances are derived on each read.
- **Judge:** `scripts/lib/libro-juez.mjs` (pure) is the only place that decides who may do what; an actor is a person of the household's list plus the channel (`mac` or `app`). `libro-disco.mjs` simulates with it and saves under the same token (actor, book revision, act) inside one transaction, under the household write lock, that also writes the history row; a different token is `simulacion-caducada`.
- **Identity:** a book person links to `<person id>:<login>`; history authors use the same key.
- **Receipts:** the act carries bytes; they are checked as a whole PDF, PNG or JPEG (at most 10 MB) and kept as `data/libro/recibos/<sha256>.<ext>` at 0600.
- **CLI:** `scripts/libro.mjs` (`tipo`, `saldos`, `simular`, `aplicar`), run by the titular on the Mac.
- **Not built here:** screens and cards, the new household on the Mac, the bridge to finances and the common fund.
- **Tests:** `libro-cuentas.test.mjs`, `libro-disco.test.mjs`, `libro-juez.test.mjs` (judge table by role, plus a falsifier that removes named controls from a copy of the judge and asks that the guarded act then pass). Invented households only.
