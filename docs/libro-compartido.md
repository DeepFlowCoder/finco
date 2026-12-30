# Libro compartido (household kind)

Part libro-compartido of the two-households plan (FINC-379). Canon: `decisions.md` FC-Entry 119.

- **Kind:** `config/tipo-hogar.json` (`tipoDeHogar`, `fijarTipoDeHogar` in `scripts/lib/libro-disco.mjs`). Missing file = finances.
- **Tables:** `db/migrations/0055_libro_compartido.sql` (`lc_*`). They exist in every ledger and stay empty where the kind is not used.
- **Arithmetic:** `scripts/lib/libro-cuentas.mjs` (pure): `repartir`, `saldos`, `pagosMinimos`. Balances are derived on each read.
- **Judge:** `scripts/lib/libro-juez.mjs` (pure) is the only place that decides who may do what. `libro-disco.mjs` simulates with it
  and saves under the same token inside one transaction that also writes the history row; a different token is `simulacion-caducada`.
- **Receipts:** `guardarRecibo` keeps `data/libro/recibos/<sha256>.<pdf|jpg|png>` at 0600, the kind read from the bytes, at most 10 MB.
- **Not built here:** screens and cards, the new household on the Mac, the bridge to finances and the common fund.
- **Tests:** `libro-cuentas.test.mjs`, `libro-disco.test.mjs`, `libro-juez.test.mjs` (its falsifier removes each control from a copy
  of the judge and asks that the refusal disappear). Invented households only.
