# decisions.md — canon append-only de finco

> **Ledger de decisiones ratificadas.** Append-only: una entry nunca se edita ni
> se renumera; una corrección se hace con una entry nueva que cita la anterior
> (`decisiones-anexo.test.mjs` lo niega).
>
> **Convención de acuñado:** el número de entry se acuña al commit, nunca en el
> borrador, y cada GO del titular del proyecto lleva UNA entry en el PR que lo aplica.

<!-- Las entries ratificadas se anexan debajo de esta línea, en orden. -->

## FC-Entry 084 — finco vive en este repositorio público; el canon anterior está archivado

**Ratifica:** que el trabajo diario de finco pasa a este repositorio, público y sin los datos de quien lo
usa, y que el repositorio de donde salió queda archivado y privado.

1. **El canon anterior no se copia.** Las entries `FC-Entry 001` a `FC-Entry 083`, los recibos
   `0001` a `0482` y las specs viven en el repositorio de origen (`finanzas-control`), archivado y
   privado con toda su historia. Las reglas de `AGENTS.md` y `docs/agentes/` citan esos archivos como
   «archivo privado»: la regla se sostiene sola.
2. **La numeración sigue.** La primera entry de aquí es la siguiente a la última archivada, y
   `receipts/registro/INICIO` hace que el primer recibo sea el que sigue a `0482`.
3. **Lo medido sobre datos reales no se versiona.** Se anota en la Mac de quien lo mide, en una carpeta que
   git ignora; ni un archivo rastreado, ni un recibo, ni un PR, ni un commit lo llevan. El pre-push y el
   check `pr-texto` son el piso mecánico.

## FC-Entry 085 — corrects the archived receipt range given by FC-Entry 084

**Corrects:** FC-Entry 084, which is not edited (the canon is append-only). After bringing to finco what
the origin repository merged after the export, one fact of 084 stopped being true and one needs a clarification.

1. **The archived receipts run from `0001` to `0488`, not to `0482`.** `receipts/registro/INICIO` goes from
   `0482` to `0488`, so the first receipt here is the one after `0488`.
2. **Clarification, not a correction:** 084 is right that entries `001` to `083` are the private archive. The
   archived `FC-Entry 083` is the one for tsc only in CI (FIC-177); the "public home" entry that existed only on an
   unmerged branch of the origin repository does not count as `083`. Numbering here continues with `084`, this
   `085` and later ones.

## FC-Entry 086 — use the reading face for amounts and dates

**Ratifies:** amounts and dates use the system reading face at semibold weight, with tabular digits
and right-aligned numeric columns. This replaces the monospace choice recorded in receipt 0305
(private archive). Tabular digits keep columns aligned without making an amount look like code.
The main figure uses the display face. Code, paste fields, file names and pairing codes keep monospace.

The shared scale, colours, controls and missing-data treatment are defined in
[the design language](docs/design-language.md). The four destinations and the existing meanings
of colours, coverage and missing values do not change.

## FC-Entry 087 — show the figure, its basis and the next account step

The household dashboard separates the daily range from the pay-period limit. Put the period's
single judgement beside the spent-versus-cap ruler, not beside the individual categories. The
spending overview gives coverage before amounts and compares categories with their own averages,
without judging them. Keep the existing local trend selector: a second selection restores all series.

Account progress and the next action share one panel. Each account row shows the three model steps;
waiting for a document or having an optional step is not a request to do more work. History and
alternate actions remain available. See [the screen rules](docs/design-language.md#reading-the-three-overview-screens).

## FC-Entry 088 — the household is one unit behind a pointer; the installation's own state stays in place

**Ratifies:** the household's `data/`, `config/` and `output/` live together in one generation,
`hogares/<id>/`, named by a pointer file that is replaced with a single rename. An install that has no pointer
keeps the old folders and resolves to them. What belongs to the installation and not to the household
(phone access, the advisor key and log, restore points, the installed-version record and the write-invocation log)
stays in `data/` where it is and is never copied, so revoking a phone cannot be undone by replacing the household.
Existing installs migrate by one explicit act that renames entries (no copy), keeps a journal until the pointer
exists, and is finished by whatever reads the household next if it is interrupted.

This is the prerequisite for exporting and importing the household as one replacement. It changes where files live,
not what the person sees. See `docs/agentes/app-local.md`.


## FC-Entry 089 — a migration that stopped is finished by the launchers, never by a reader

**Amends:** FC-Entry 088 on who finishes an interrupted migration. While the journal exists, readers refuse; the
launchers, the installer and `recuperar` finish it before anything else runs, and they also retire the locks a dead
migrator left. Status and phone-access commands do not read the household, so they work during the interruption.


## FC-Entry 090 — the household moves in one plain .zip, from the Mac window only

**Ratifies:** "Tus datos" exports `data/`, `config/` and `output/` to ONE plain `.zip` (no password, chosen by the
captain in SCR-560) and imports a `.zip`, an exported folder or a finco folder. Both acts exist only as
`finco-ventana:` requests answered by the Mac window; no HTTP route and no phone screen reaches them.
What stays on its machine is a closed list: pairing and sessions, the advisor key, restore points, the installed-version
record, the import record, locks, logs and temporaries. A zip in the clear is the price of a file the captain can open
anywhere, so the window warns before saving to a synced folder.

An import judges before it writes and replaces folder by folder with a restore in reverse order. Data that exists is
saved to `antes-de-importar/` first and needs a second yes. The plan in SCR-560 asked for a single rename of the home;
the home also holds installation state (`data/restauracion`, pairing) that must not move, so each of `data/`,
`config/` and `output/` is swapped on its own, and the import record is a separate excluded file.

## FC-Entry 091 — the import swap is journaled, not atomic; it supersedes the last paragraph of FC-Entry 090

**Ratifies:** FC-Entry 090's last paragraph, which said an import swaps `data/`, `config/` and `output/` folder by
folder with a restore in reverse order and ratified that deviation from the single rename SCR-560 planned, is replaced by
this one. The confirmation the person gives is bound to what is published: it carries a seal of the source and of the
data it would replace, and the import refuses if either changed. One lock covers the saved zip in `antes-de-importar/`
(a name that never overwrites another), the staging and the swap. The new folders are built beside the home on the same
volume and verified (every staged file by sha256; the installed ledger by integrity, foreign-key and compatibility
checks; always a restore point of the ledger as received). The swap writes a journal, moves the three folders one by one
and, on failure, puts the old ones back in reverse order. If that also fails the old home is kept untouched and the next
import finishes the recovery from the journal before anything else. A single rename of the home is not possible because
the home also holds code and installation state (restore points, pairing) that must not move; the swap is therefore
recoverable, not atomic, and a crash between two renames leaves a recoverable state, never a published partial home.
Phone access and pairing (`data/hogar`, `data/tablero`) and the local history logs stay with each installation, both
ways.

## FC-Entry 092 — what the confirmation seal covers, and what happens when an undo fails

**Ratifies:** FC-Entry 091's guarantees are narrowed to what the code does. The seal covers every source file's path,
size and sha256, the ledger's write-ahead log, the summary the person was shown (version, ledger date, counts, ledger
number) and the destination's file count, byte total and whether it has a ledger; a change anywhere else in the replaced
data is caught by the saved zip and the verified swap, not by the seal. If a swap fails and the old folders cannot be put
back, the window stays on a page that says the data is safe and does not reopen finco; the journal is finished by the
next import, which first recovers the old home and then asks the person to confirm again. Recovery only touches
staging folders that carry finco's own marker.

## FC-Entry 093 — an import into a household behind a pointer replaces it with one rename of the pointer

**Amends:** FC-Entry 091 for installs that already keep the household in one unit (FC-Entry 088). The new household is built
as a new generation beside the current one, with the three folders and the import record, and verified like any import;
the pointer is then replaced with a single rename, and the old generation is deleted only after the installed ledger has
passed its check. What stays with the installation (phone access, advisor key, restore points, version record) is never
copied, so nothing of it can be brought back by an import. The journal names both generations and is written before the new
one exists: an interrupted import puts the pointer back on the old generation, or, if it had been confirmed, finishes by
deleting the old one. An install with no pointer keeps the folder-by-folder swap of FC-Entry 091 until it migrates.

## FC-Entry 094 — every import goes through the pointer, and the pointer is the only commit point

**Amends:** FC-Entry 091 and FC-Entry 093. The folder-by-folder swap and the journal that listed which folders existed are
gone: an install that still keeps its three folders is migrated to one unit before the import (renames only), and every
import then builds a new generation and replaces the pointer with one rename. The pointer alone says whether the import
happened. A failure before it removes the new generation and leaves no restore point; after it the old generation and the
journal are cleaned by whatever runs next, never by putting the old household back over what was written since. The
as-received restore point is made apart and joins the live ones only after the commit. What `esRetenido` names stays with the
installation, so proposals, the CFO meeting and the offer record no longer travel (they are signed with the local key).
`wal-verificado` (file identity held from check to write) is not part of this entry.

## FC-Entry 095 — the export reads one ledger through descriptors and publishes only into the approved folder

**Amends:** FC-Entry 094, whose last line left this out. sqlite never opens the live ledger during an export: the ledger and
its write-ahead log or rollback journal are copied through descriptors opened without following links into finco's own
temporary folder, and the export is refused unless each name is still the file it opened, unchanged, before and after the
copy. The clear .zip is written and reread in that temporary folder and then moved into the folder the person approved,
which is held by its identity while the .zip is placed; if that folder moved, was replaced at its place or now syncs
differently, the .zip is removed from it and nothing is left. The safety .zip an import saves first follows the same rule
for its own backup folder. The Mac window and the program's arguments are unchanged.

## FC-Entry 096 — «Por decidir»: the open matters arrive as cards above the household board, and RS6 gives way where the answer fits in buttons

**Amends:** RS6 of the weekly review (a button only leads to its door, and the door confirms). The change was asked for by
the captain: where the answer fits in buttons the card brings them and runs the act its source screen already runs
(simulate, then apply with the token; a token that no longer matches writes nothing and the card shows again); an act whose
plan asks for a second «sí» (anything that deletes) asks it on the card; everything else still leads to its door. The block
adds no judge and no list: its cards are the open items `componerAsuntos` already returns, in its order, plus three sources
no judge says yet: a doubtful category (the largest pending movement the memory of what was confirmed can name), a new version
and bringing your data in («Trae tus datos» on an empty register, «Lo que falta» for 14 days after an import). The one-tap
sources go first so a long list never hides them; at most 3 cards show, «Ver todo» leads to «Tus asuntos abiertos», and no
count of what is pending is drawn. No script and no model. Window actions are `finco-ventana:` links, drawn only in the Mac
window. Roles: a card is delivered only if the role can use its act (`caraDelHogar` drops the card, and the block when it
empties), so the phone shows its own cards on the same board. The only act with buttons today is the category one
(`cotidiana`, the class of the queue it reuses); a source with another class needs its own route pair.

## FC-Entry 097 — a question typed to the CFO leaves as written, and finco stops only the identifiers it recognizes

**Amends:** the notice of «Pregúntale a tu CFO», which asked to write «sin nombres ni cifras» while the judge refused only
an empty or too long question or one with an identifier `hasSensitive` recognizes. The filter is kept as it is: an amount,
a name, a merchant or a date typed by the person leaves as written, and the screen and the Vision say so. The envelope of
ledger totals is unchanged and still carries invented labels; the exception covers only the text the person types and
widens nothing the ledger sends. The refusal names a possible sensitive item with non-exhaustive examples and never
repeats the value. The option of also refusing amounts was offered and not chosen.

## FC-Entry 098 — «Por decidir» draws each matter as one compact row with its amount

**Amends:** FC-Entry 096, only the shape of its cards. The block keeps its place above the household board, its cap of 3
matters, «Ver todo», no count and no script. Each matter is now one row: date, title in plain words, one line of context, the
amount and its control. A payment matter shows the amount that avoids interest first and the minimum second and smaller, both
read from the same events of the payments judge that «Próximos 7 días» uses and never computed by the row; a matter with no
known amount draws the gap («—»), never a zero. The row's «Ya lo pagué» is a link that opens that page at that payment: the
board gains no write route and no form for it, and a role that cannot use the payment act does not get the row (`data-guarda`).
At most one filled button shows in the block, on the first row.

## FC-Entry 099 — one update engine: the folder-of-use engine that moved finco by git checkout is retired

**GO:** the captain chose to retire it and keep only the package engine (`scripts/lib/actualizar-paquete.mjs`). Install and
go-back from the app are unchanged; the package engine is the only update path.

The retired pieces are the `cambiarVersion` engine, its installer and command-line entries, the folder-of-use icon
installer and its window branch, and the local-source branch of the offer reader. The installed-version record
(`data/version-instalada.json`) and its reader now live in `scripts/lib/version-registro.mjs`, shared by the package engine
and the phone gate. A copy run from source changes version by hand with git and then records the verified tag with
`scripts/version-registrar.mjs vX.Y`; that act checks the annotated tag, HEAD and a clean tree, and never installs code.
The phone gate (`exigirVersionHogar`) is not relaxed.

Costs: a copy run from source loses the one-command update; it is now a manual, documented step. Nothing a household
stores changes shape. Settled tests that pinned the retired engine now pin the package engine (lock, interrupted install,
retention, inverse steps), and the window's contracts (the four menu destinations and the Novedades route) keep their
intent in `scripts/lib/ventana-mac-contratos.test.mjs`.

## FC-Entry 100 — the year-end package for the accountant is a data exit of one person's year, saved only from the Mac window

**Adds:** a new data exit, approved by the captain before code with three choices: six categories, one package per person,
and no statement PDFs. «Paquete para tu contador», a link beside «Exportar mis datos» in «Tu registro», leads to a page where
the person picks a calendar year (the last closed one by default) and a person; the page shows only counts. Only the finco
window on the Mac saves it, through `finco-ventana:contador` and `datos contador`: the same save panel, synced-folder question,
approved-service check and write-then-reread path as the export (FC-Entry 095). The route is `solo-mac`; there is no send or
share control and the program opens no connection. The .zip is plain (no password) and holds two files only. `LEEME.html`
(no script, no outside reference, printable): per-account monthly coverage from the declared coverage strip, a missing month
drawn as a gap and never as a zero, totals per section, the certificates to ask each bank, insurer and mortgage lender for, and
the counts of what stayed out. `movimientos.csv` (UTF-8 with BOM): date, description as printed, amount, bank plus the last 4
digits, section, category and an empty «¿factura?» column. A movement goes in only when it comes from a loaded statement of
that year, of an account or card whose declared holder is that person, and the existing categorization puts it in
gasto.salud, gasto.educacion, gasto.seguros, gasto.impuestos, ingreso.nomina or ingreso.rendimientos; no rule is added.
Cash (gasto.efectivo), uncategorized movements, accounts without a declared holder and joint accounts stay out and are
counted. Joint accounts are left out because a deposit there may be the other person's, and the captain chose that what is
not the person's does not leave. Hand-noted and provisional movements never go in. Descriptions lose anything the privacy
detector recognizes (RFC, CURP, e-mail, long numbers down to their last 4 digits) and the program refuses to save when either
file still holds one. Never inside: RFC, CURP, full account, card or CLABE numbers, addresses, policy numbers, statement PDFs.

## FC-Entry 101 — going back does not depend on the new version, and a version counts as installed only after it opened the household

**GO:** the captain approved the two vision lines and the resist line in STRATEGY.md (section «Local, and only approved versions»
and «A change must be resisted when it»).

The package engine now rehearses the new version before it swaps anything (its migrations on a private copy of the ledger, then
its server on that copy) and counts it as installed only after it opened the real household; the Mac window offers going back
from its menu and from the failure alert, with the server down. The signature and key lines of the same plan belong to a later piece.

Costs: an install takes longer by one rehearsal; a version whose server cannot start is refused instead of installed. If even the
copy of the code to the folder of use fails, the window cannot read what is saved: its alert offers nothing and the menu item says the saved versions could not be read.

## FC-Entry 102 — an installed finco accepts a version only with a signature from a key that is not kept where the release is published

**GO:** the captain chose «own signature: a key in your Mac's chip, Touch ID per version» (plan of FINC-50, part actualizaciones-firmadas)
and approved the vision line in STRATEGY.md («Local, and only approved versions»).

Until now the updater compared the package with a `.sha256` published in the same release and checked an ad hoc code signature, so
whoever could publish a release delivered both. Now each release also carries `finco-<X.Y>-arm64.dmg.sig`: an ECDSA P-256 signature
over `finco-release-v1`, the version, the file name and the SHA-256 of the dmg (so a genuine older package cannot be replayed as a
newer version). The app trusts only the public keys in `scripts/lib/llaves-firma.json`, shipped inside it, and verifies with
`node:crypto` (`scripts/lib/firma-version.mjs`): no dependency. A release without a signature is not offered; a signature that
does not match refuses the install before anything is mounted or touched, in plain words. Going back to the saved previous
version needs no signature: it is a copy this machine already installed. Two keys: one made inside the Secure Enclave of the
maintainer's Mac (Touch ID per signature, `ops/dev/firma/firmante.swift`), and a recovery key whose private half is kept in the maintainer's password manager,
never where releases are published. The key ceremony (`ops/dev/firma/ceremonia.mjs`) is the maintainer's: no agent sees a
private key. In `release.yml` the new job `firma` stops the run, red and saying what to run, until the maintainer's own Mac has
attached a signature the app would accept; rehearsal, publication and the public check then use that same file.

**Transition.** A copy installed before this version has no keys: it installs the transition version the old way (hash only),
which brings the keys. From then on it asks for the signature. A copy built without keys installs nothing (`version-sin-llaves`),
and the release flow refuses a build that does not carry both keys.

Costs: each release waits for one Touch ID signature on the maintainer's Mac; if the Secure Enclave key is lost and the recovery
key is not at hand, no new version can be signed. If the Secure Enclave key is stolen it cannot be used without the fingerprint;
a version signed by the recovery key replaces the key file for every copy that installs it.


## FC-Entry 104 — the privacy detector does not read a commit ID that release notes cite as an account, an RFC or a card

**Approves:** a change to a privacy rule, which the Vision has the maintainer approve before code. Release notes cite each
commit whole and by its declared line's name, `releases/lineas/<first 12 hex digits>.md`. Over 200000 random commit IDs, about
one name in 65 read as an account or an RFC and about one whole ID in 1600 as a card, which refused the notes in the audit, the
commit hooks and the server's privacy job. The detector (`finance-recognizers.mjs`) now skips an RFC, account or card match
only when it lies wholly inside a whole 40-digit lowercase commit ID or inside the 12 hex digits of a declared line's path.
A value beside either form, glued to one or in a near form is still reported, and the card rule still judges every other hex
token, because a card written without spaces is itself a 16-digit one. The exemption prevents accidents and is no defense
against evasion.
The option of exempting only the declared line's name was offered and not chosen: it kept the card case, which would still
have failed the release-notes test now and then. Receipt 0545.
## FC-Entry 105 — «Ocultar montos» shows only the board without amounts, and «Lo que sale de esta Mac» reads one registry of exits

**GO:** the captain approved both in the design plan for visible privacy and, before tests, chose the small step: the
board without amounts and the panel, with every other page a notice.

«Ocultar montos» is an eye button in the top bar of the Mac window; the bar has no room for its words, which stay its
accessible name and tooltip. While it is on, the board is the phones' projection without amounts (`tableroCompacto` with
`montos:false`), and every other route of the app's table answers «Los montos están ocultos» with «Mostrar montos» and «Ir
al tablero»: a page with 200, a form with 409, running nothing and writing nothing. No page has a second drawing, and
nothing searches the finished HTML for figures. The mode is the presence file `data/ocultar-montos` (0600 in a 0700
folder), changed only by `POST /montos` (`solo-mac`), read once per request and never carried in an address; it holds until
it is turned off. It stays with the installation (`hogar-retenido.mjs`), so export and import never carry it, and a marker
that cannot be read counts as hidden. Phones are outside the mode: their pages do not change and they cannot change it.

«Lo que sale de esta Mac», after «Lo que corre solo» in «Tu registro», draws one row per entry of `REGISTRO_DE_SALIDAS`
(`app-local/salidas-de-la-mac.mjs`): the advisor's envelope, the search for a new version, «Exportar mis datos», «Paquete para
tu contador» and the two private doors toward phones. It adds no exit, no switch and no permission. An open door reads as open,
never as something that leaves by itself; a date appears only where finco keeps one; while a source cannot be read the panel
never says that nothing leaves. A change that adds or widens a data exit rewrites its row in the same change.

Costs: while the amounts are hidden nothing can be paid, corrected or searched; hiding in the middle of a form loses what was
typed and not sent, and an open simulation closes and is repeated after showing the amounts.

## FC-Entry 106 — anyone at the Mac may hide or show the amounts, and Back and Forward in the window ask finco again

**GO:** the captain chose both on the independent review of FC-Entry 105's change, before it was published.

«Ocultar montos» is how the shared Mac window looks, not a permission. Whoever sits at the Mac, the captain or the partner in
either role, may hide or show the amounts (`permisoEnLaMac`). `POST /montos` keeps its `solo-mac` class, so the household door
still refuses it to every phone. For this route, `solo-mac` in FC-Entry 105 no longer means the captain alone.

The window's start-up script reloads any page WebKit restores from its back-forward cache (`pageshow` with `persisted`). WebKit
keeps a `Cache-Control: no-store` page there unless it came over https, and the window loads finco over http://127.0.0.1, so
Back or Forward could show a page drawn before the mode changed, amounts included.

Costs: the partner can show the amounts the captain hid; text typed and not sent is lost on Back or Forward; the window
harness's `atras` scenario proves the reload only on a Mac, by hand, while CI only compiles it.

## FC-Entry 107 — the Mac window never sends a form again; a form's result comes back as its section's page

**GO:** the captain chose it on the independent review of FC-Entry 106's change, before it was published.

WebKit reloads a form's result, and goes Back to one it did not keep, by sending its POST again: with FC-Entry 106's reload,
Back to an advisor's answer would ask the advisor again. Only the person's own press sends a form. When a form's result
loads, its history entry becomes its section's page, the last page the window asked for with GET, and replaceState drops
the entry's form data; Back or Forward to it asks finco for that page. A navigation WebKit marks as a form resubmission,
such as Recargar on a result, is refused and opens the section's page instead. Pages that did not come from a form still
reload as FC-Entry 106 says.

Costs: Back to a form's result lands on its section's page, not on the result as it was drawn; the window harness's
`atras-formulario` scenario proves it only on a Mac, by hand.


## FC-Entry 108 — give the existing CFO a local conversation tab

**Tu CFO** is a fifth destination for the local Mac owner, not a new agent or a household-phone feature.
**Tu semana** keeps the saved meeting and weekly review. Its links open the chat without spending envelopes.
Submitting a question redirects to a read-only progress page. The thread stays in memory; proposals still
require their existing review. The eleven tools, transmitter, envelope contents and monthly cap are unchanged.

The chat and weekly meeting share one local model preference. The default leaves the installed Claude Code
model alone; the only explicit choices are Sonnet, Opus and Haiku. finco does not manage sign-in.

## FC-Entry 109 — allow a temporary receipt for local CFO progress

In addition to the shared monthly audit and reviewable proposals, the transmitter may write the tool name
and outcome to a private file for one local run. Never copy questions, account names, amounts or envelopes
into it. The launcher removes its temporary directory when it finishes; an abrupt exit can leave it behind.
The receipt describes delivery; only the shared audit decides whether an envelope can leave.

## FC-Entry 110 — raise the monthly envelope cap from 60 to 150

**Ratifies:** that the CFO may send up to 150 envelopes per calendar month to Claude, up from the 60 of
`§frontera-D5`. This widens how much leaves the Mac, so it is its own decision (`§frontera-R0`).

`TOPE_SOBRES_POR_MES` is 150. The per-run ceiling `TOPE_MAX_POR_CORRIDA` stays at 8, and what an envelope may
hold does not change: totals and pseudonyms, the same eleven tools, the same transmitter and audit. Every text that
states the cap reads it from the constant, including the counter on «Tu CFO».

**GO:** the captain chose 150 on the plan for the «Tu CFO» tab (question `tope_finco`), as about 55 questions a month
beside the weekly meetings; with 60 the tab left room for about 10.

Costs: up to 2.5 times as many envelopes may leave the Mac in a month. The cap is a ceiling, not a rate: a month that
asks little sends little.

## FC-Entry 111 — a payment the person marked in full leaves the offers; the board shows it as done

**Amends:** FC-Entry 096 and FC-Entry 098, only what the board's «Por decidir» and «Ya lo pagué» offer after a mark. Before, both
built their payment rows from agenda events and cards alone, so a payment marked paid was offered twice.

A payment counts as covered only by the person's own marks (`pendienteDelPago`, `marcadoDeUnPago` in `pago-hecho.mjs`): marks
for the due date the row shows (the model's month when a card has no day), live, not contradicted by a statement and with an
effect the model admits for that figure (`resta` or `ya-incluido`); a refinancing without its loan or a figure without a
reference date moves nothing and closes nothing. What is left is read once, the same on both screens: a card's is the statement's
figure less the marks of that due date alone that the statement does not hold yet (asked of the statement itself, the period
the mark was matched to against the figure's period, never of the registered debt's effect, which a newer portal figure can
change; a payment the statement already counted is not taken off twice, and another due date's marks take nothing off); a loan's is its instalment less the marks. With a valid mark of that due date, a payment is covered when what is left is a known zero or a credit in favour (a
zero or a credit is a number, not a gap: nothing is due); without a mark, or with a gap in the figure, it is never covered. On the board a card whose sheet gate is not open reads as unmarked, so a
mark neither reveals nor closes an amount the board leaves as a gap. Nothing is inferred; the next statement still confirms.

When covered, the matter is «Hecho» («Pagaste …», the capture date, and a note that the next statement confirms it, that it
is already confirmed, or that no statement sees it, from the mark's own state) and «Ya lo pagué» drops «Pagué el total» /
«Pagué lo previsto». A partial mark keeps the matter due with what is left: a derived cell when the mark was taken off, the statement's own figure and source when the statement already holds it (a credit in favour is kept as the statement says it and closes the payment: nothing is due), and a gap for a minimum when no statement exists to take the mark off. The block keeps its cap of 3 rows: the
newest done payment takes the last slot, the others wait in «Ver todo», and the filled button stays on the first row still due.
«Deshacer» opens the existing retire simulation, which asks before it writes; the role filter treats it like any card act.
The weekly recommendation (the weekly judge) is unchanged.

**GO:** the captain approved part pago-marcado of FINC-218's plan, with a careful review.

## FC-Entry 112 — a BBVA month without the deferred line is zero only when its own figures prove it

**Amends:** SPEC-F2§D1, only what the BBVA reader measures when a statement prints no «Saldo cargo a meses» line. Before, that
absence stayed NULL, the payments judge read it as `diferido-no-medido`, and every BBVA month without deferred debt showed only
the minimum, never the amount to avoid interest.

The reader records `saldo_a_meses = 0` only when the line is absent from both the totals and the flow block, the flow block was
read and closes (`identidadDelResumen`: opening + charges − payments = «Saldo cargos», and «Saldo cargos» = «Saldo deudor
total»), and the block's «Saldo deudor total» is the one the totals read. Anything short of that keeps NULL, which the judge
still reads as unknown, never zero; a printed line is read as before. The payments judge, its `diferido-no-medido` refusal and
the declared deferred balance do not change, and E1/E2/E3 and the reproduction check already treat NULL and 0 alike.

It applies to BBVA statements loaded after this change: a statement already in the ledger keeps NULL until it is loaded again
or the next month's arrives. Santander credit, whose reader reads no separate regular balance, is not covered.

Rejected: keeping every absence unknown (those months never show the amount) and reading every absence as zero (a deferred line
the reader missed would show the whole debt as due).

**GO:** the captain chose «zero only when the statement's own figures prove it» on a decision card, before code.

## FC-Entry 113 — a difference inside the Amex tolerance that §B10 cannot type is rejected

**Amends:** SPEC-F2§B10, only what the ingest does with a nonzero difference inside a profile's `tolerancia_centavos` (today
only American Express, 50 cents) that §B10 cannot type, for example when the reader lost the summary's previous balance.
Before, it entered as a plain match: the dry run and the real ingest printed CUADRA, the balance assertion carried no type,
and the CFO loaded it unasked.

A statement now enters only when its rows match its printed totals exactly or when §B10 types the difference as
`descuadre-explicable`. Any other nonzero difference, inside the tolerance or outside it, is rejected with
`[descuadre-contra-totales]` and nothing is written; the person corrects it against the paper in the manual lane, whose judge
is exact. The dry run prints CUADRA only for an exact match, and the double-reading correction lane and the bank's CSV lane
take up a difference inside the tolerance instead of refusing it as already matching. `tolerancia_centavos` stays in the
profile and admits nothing by itself. A statement loaded before this change keeps its assertion.

Rejected: a new «inside the tolerance, not explained» mark (a new ledger value and new wording on every screen that reads it,
for a difference nobody can explain) and leaving the ingest as it was with only the CFO waiting (a load by hand would still
read as exact).

Loading a statement that still does not match by the person's own decision, marked and never as exact, is a separate
change with its own approval.

**GO:** the captain chose «reject it, like any unexplained difference» on a decision card, before code.

## FC-Entry 114 — a month that matches no reading can be loaded only by the person's decision, marked and never exact

**Amends:** SPEC-F2§B10 (what enters as a match) and the ledger's shape: a new table, migration 0054.

A statement enters the ledger as an exact match or as a difference §B10 types. When neither the reading nor the bank's CSV makes a
month match the totals it prints, the person may load it anyway: `--cargar-sin-cuadrar --motivo "…" --diferencia <centavos>`, or the
«Cargarlo sin cuadrar» box of «Corregir», which shows the exact difference first and asks for a reason of at least ten characters.
The lane is judged after every other lane, so a month the CSV reconciles never gets the mark, and it refuses combining with the
manual, double-reading, reconstruction, unfreeze and no-assertion lanes.

The month enters with its rows as read and one row in `estado_sin_cuadrar` (`estado_id` unique, `diferencia_centavos` non-zero,
`motivo`, `csv_intentado`, `decidido_por` that the table's CHECK limits to `persona`, `decidido_en`). It writes no balance
assertion and contributes no observed card balance, so it never reads as exact and never certifies a balance. A trail line without
amounts goes to `sin-cuadrar.log`. «Corregir» lists the marked months. Withdrawing the statement (`retirar-estado`) removes its rows
and its mark and keeps the withdrawal trail. Nothing the CFO runs carries the flag.

Rejected: a column on `estado_cuenta` (it widens the table every reader opens for a fact only this lane writes) and letting the CFO
load such a month (the CFO loads only what the dry run calls an exact match).

**GO:** the captain approved the mark's exact shape on a plan card before code (the app applied the card's recommended answer).

## FC-Entry 115 — the CFO answers questions typed in the phone's message box, for whoever administers

**Amends:** FC-Entry 108 («Tu CFO» is the local Mac owner's, «not … a household-phone feature») and the `solo-mac` class of
`POST /semana/preguntar` (§asesor-A9). It opens a data exit to a phone, so it is its own decision (`§frontera-R0`).

The message box of «Tus tarjetas» may ask the CFO. `POST /semana/preguntar` is `solo-capitan` in `rutas-hogar.mjs`: through the
household door only the person with the administer role asks; the write role does not and the read role never does. The captain
chose that scope («Solo quien administra el hogar») on the plan card of FINC-369; the write role would be `cotidiana` and needs a
new decision. `GET /cfo` (the Mac's tab) and `POST /cfo/model` stay `solo-mac`: the phone reads the answer on «Tus tarjetas».

What does not change: the envelope and what it may hold, the eleven tools of the CFO, the 150 envelopes a month and the 8 per run,
the exit notice (the same text, from `cfo-words.mjs`) and the model's instructions. What the phone adds:

- a question leaves only on the button «Preguntar» of a notice card, which shows the exit notice and the envelopes left first;
  «Enviar» and the box's own button only lead to that card, and the line under the box says so while the person types;
- the phone's request carries the typed question only: the meeting and suggestion fields are dropped at the door, so a forged form
  cannot run the weekly meeting (up to 8 envelopes) from a phone;
- each answer's receipt names what it consulted, the envelopes it spent (one per tool answer with data, up to 8 a run) and the
  envelopes left of 150;
- names the answer puts between «» become buttons only when they are functions of the message box's closed catalog (`mensaje.mjs`);
- when the model does not answer or the envelopes run out the box says so and keeps guiding without a model;
- the chat state lives in memory per browser session of the door, and the thread dies after an hour without use.

This part adds no tool (the part that connects the CFO to the cards does) and no test calls a real model.

**GO:** the captain chose `cfo_telefono` = capitan on the plan card of FINC-369 and approved building this part, before code.

## FC-Entry 116 — the CFO sees the phone's cards, names where to go and leaves drafts of three acts

**Amends:** FC-Entry 115 («the eleven tools», «this part adds no tool») and the CFO's first model («the one of your Claude Code»).
**Widens the envelope by one aggregate** (`§frontera-R0`), so it is its own decision.

**Why the aggregate is needed.** The CFO cannot say which payment to make first or by when without the due date and the statement's
minimum, and the envelope gave the balance and the pay day but not the card's own line. The new tool `tus-tarjetas` returns, for
each payment that waits: kind, the card's pseudonym («tarjeta A»), the full due date, days to pay, the balance and the minimum in
centavos; plus three counts (to classify, to confirm, drafts waiting). The balance and the pay month and day already crossed in
`deuda-total` and `proximos-cortes`, so what is new is the year of the due date and the minimum tied to the pseudonym. A merchant,
a description, a file name, a note or a real label never crosses; the gate admits no key that names them.

**Three closed capabilities, none of which writes the ledger:**
- *See:* `tus-tarjetas`, under the envelope's rules, audit line and caps (8 a run, 150 a month). It sees the cards the advisor model
  knows (payments, counts); it is blind to missing-statement cards because `cobertura` is `ciego`.
- *Take:* the answer may carry up to four `destinos` from a closed grammar (`funcion:<key>`, `tarjeta:estado|clasificar|preparado`,
  `tarjeta:pago:<pseudonym>`). The server validates them, maps a pseudonym to its real label on screen only, and draws «Ir a»
  buttons; the model never makes a route.
- *Prepare:* `preparar-acto` leaves a sealed draft (HMAC with the audit key, like `proponer-cambio`) of one act from a closed list:
  a payment made on a date, a dictated expense, a category's monthly cap. The figures the person dictated live in a private 0600 file
  of the audit folder and expire in 48 hours; the envelope returns only the act, the draft's id and the validation. The card
  «Preparó tu CFO» appears to the administrator alone; its button opens the act's own simulate-then-apply route (a dictated expense
  is saved by that tap, the person's yes). It never pays, moves money, deletes or corrects an amount; `NUNCA_DEL_CFO` stays and a
  test pins that none of the three acts is in it. Neither tool is offered in a meeting run (`--origen junta`).

**The model.** The CFO starts on Opus when the person has saved no choice; a saved choice, including «the one of your Claude Code»,
always wins. The phone's conversation names the model, and each receipt says what was consulted, prepared and spent.

**Falsifier, in this commit.** `asesor/mcp-e2e.test.mjs` calls both tools over the synthetic household and finds none of
`CRUDOS_SINTETICOS` in the bytes that leave; `compuerta.test.mjs` denies keys that name a merchant, description, file or note and a
real label in a `tarjetas` row; `preparados.test.mjs` rejects a tampered, expired or out-of-list draft. An evaluation set
(`tests/fixtures/evaluacion-cfo/`) lists phrases with the expected tool or draft: CI replays it against the stand-in `claude`, and only
the maintainer runs it against the real model (`node scripts/evaluar-cfo.mjs --modelo-real`).

**GO:** the captain chose `cfo_hace` = prepara and `cfo_telefono` = capitan on the plan card of FINC-369, and approved building this part, before code.

## FC-Entry 117 — `tus-tarjetas` counts the missing statements, and a draft waits until its act is saved

**Amends:** FC-Entry 116 («it is blind to missing-statement cards because `cobertura` is `ciego`»; a draft's button that settles it).
**Widens the envelope by three counts** (`§frontera-R0`), so it is its own decision.

**Why the counts are needed.** «Tus tarjetas» draws one card per missing statement, but the CFO asked about them could not tell
whether any was missing: `tus-tarjetas` always declared its coverage `ciego`. When the app names the household's root (a question
from the phone or the Mac), the tool now reads the same coverage judge the cards use, read-only, and adds three counts:
`n_estados_faltantes` (accounts whose statement is fetched from its portal and is missing), `n_estados_atrasados` (the older months
those accounts also miss) and `n_estados_por_incorporar` (statements waiting another way: a received file to load, a loan's
document), beside the coverage they were judged on (`nivel`, `exigibles`, `cargados`), the declaration the views already paste. An
account, an institution, a month, a file name or a note never crosses; the gate admits no key that names them. Without the root
(Claude Desktop, the meeting run alone, the evaluation, `probar`) or when the folder cannot be read, the counts are `null` and the
coverage `ciego`: blind is never zero.

**A draft is not spent by opening it.** A payment or a cap draft used to settle when its button opened the simulation, so leaving that
page or pressing «No guardar» lost it. It now waits through the simulation and settles when its route saves that same act (the same
debt, type, date and amount; the same category and amount), and still expires after 48 hours. A dictated expense still settles on
its tap, which saves it. Saving one payment twice is still refused by its own mark.

**Falsifier, in this commit.** `compuerta.test.mjs` counts invented statement tasks by lane and finds no label, month or history in
the envelope; `asesor/mcp-e2e.test.mjs` counts a synthetic household's missing statement from its own folder, finds none of
`CRUDOS_SINTETICOS`, a month or a file name in the bytes that leave, and stays `ciego` without the root; `tarjetas-cfo.test.mjs` asks
from the phone and finds the counts equal to the statement cards the page draws with no account name in the envelope, and leaves a
payment and a cap draft at their simulation that still wait and settle once saved.

**GO:** the plan card of FINC-369, which the captain approved before code, says the CFO knows which cards wait, with their type, date
and totals under pseudonyms; this entry crosses less than that for statements (counts, no pseudonym per account).

## FC-Entry 118 — people invited into the tailnet for one household reach only its door

**Amends:** nothing in the phone door, its list of people or its roles. It adds an actor to `docs/security/threat-model.md`.

**The choice.** A second household on the same Mac (row 2, door 8194) is shared with people who are not in the administrator's
tailnet, such as relatives who share only that household. Tailscale offers two ways: share the Mac into each person's own tailnet, or
invite each person into the administrator's tailnet as a member. The captain chose to invite them, as with the partner. finco's door
does not change: Tailscale Serve names the person's account, `whois` names the owner of their device, and each door admits only the
accounts on its own household's list, with the role that list gives.

**What keeps them in one household.** Two layers, and finco owns the second. The administrator writes one grant in the tailnet policy
that lets those accounts reach only the Mac's port of that household's door, with policy tests (Tailscale refuses to save a policy whose
tests fail) that they are denied the first household's door, the board door and other devices, and that everyone else keeps what they
reached; `ops/README.md` gives the shape. finco never calls Tailscale's API and never reads the policy. Its door refuses anyone off its
own list, so the first household's door refuses every one of them even when the network rule is wrong.

**What «Aparatos» shows.** For each person other than the administrator: whether a device of theirs appears in the Mac's
`tailscale status` (the invitation accepted and the rule in place), and whether a device of theirs is paired with this household. Only
that yes or no reaches the page, never the accounts Tailscale lists; when Tailscale does not answer, the page says it could not ask,
never that something is missing.

**Falsifier, in this commit.** `sibling-door.test.mjs` runs the real door handler and its real `whois` reader against a stand-in
`tailscale` over two invented installations: a relative on the second household's list enters with its role (a reader cannot write),
an invited account on no list is refused without spending anyone's code, the first household's door refuses every relative even with
the second household's session cookie, and the partner does not enter the second household. `aparatos-personas.test.mjs` reads each
person's line through the real status reader, and `tablero-siempre.test.mjs` reads a stopped Tailscale as «unknown».

**GO:** the captain chose `acceso_hermanos` = `invitar` on the plan card for two households, and approved building this part, before code.
## FC-Entry 119 — the household kind «Libro compartido»: its tables, its one judge and balances derived on every read

**Amends:** the ledger's shape: seven new tables, migration 0055; and who may do what to a household's shared book (`docs/libro-compartido.md`).

A household's `config/tipo-hogar.json` may say `libro-compartido`; without the file it is the household of finances. The tables
`lc_persona` (name, weight 1 by default, optional link to a person of `personas-hogar.mjs`, at most 12 active), `lc_gasto` and
`lc_gasto_parte` (whole cents, proof dicho | con-recibo | visto-en-banco, receipt kept in `data/libro/recibos/`, state anotado |
en-duda | retirado, the weights frozen when the expense is noted), `lc_pago` (dicho | confirmado | no-lo-ve | retirado),
`lc_plantilla` and `lc_plantilla_parte`, and `lc_historial` (append-only by trigger) sit in the household's own ledger, so its volume,
restore points and export cover them. Nothing is deleted.

Balances are never stored. A share is the floor of cents by weight; the remainder goes to the payer (100.00 among three: 33.34
to the payer, 33.33 to each other), or to the lowest id when the payer is outside the split. En duda, retirado and no-lo-ve
never count; a dicho payment counts (`pago_cuenta` = al-decirlo). Settle-up is greedy matching, ties by id.

One judge (`libro-juez.mjs`) answers every act, and each act simulates and then saves under the same token (`libro-disco.mjs`):
only the receiver confirms or says no-lo-ve, except that the administrator answers for a receiver with no link and the history says
so; only the author or the administrator clarifies, corrects or withdraws; any writer doubts an expense; lectura writes nothing.
A payment has no «en duda» state, so only expenses are doubted.

Rejected: storing balances (a stored balance outlives the act that corrected it) and letting the administrator answer for any receiver
(it would void «only the receiver»).

**GO:** the captain approved the table shapes and the judge table on card diseno-libro-compartido before code, and chose that the
administrator confirms for a receiver with no link.

## FC-Entry 120 — the shared book after review: payment doubt, retired settlement, identity key, and who acts

**Amends:** FC-Entry 119. Where they differ, this entry rules.

- The kind file is refused when unreadable or unknown; only an absent file means the household of finances.
- A payment can be doubted: `lc_pago` gains the state `en-duda`, which never counts until its author or the administrator clarifies it
  back to `dicho`. A receiver may note «ya me pagó» (born `confirmado`); only the payer or the administrator notes «ya le pagué».
- The administrator answers for a receiver only to confirm, and only when the receiver has no current link; «no lo veo» is the receiver's alone.
- A retired person may only be party to a payment that brings their balance toward zero; retiring needs a zero balance and frees the link.
- A book person links to a person of the household by the identity key `<person id>:<login>`, kept in the book and in each history row,
  so a reused person id with another login inherits nothing. A link stays unique even after retirement.
- Adding, changing and retiring people of the book is the administrator's, from the Mac only.
- The token binds the actor, the book's revision (the last history id) and the act; saving judges again under the household's write
  lock. Amounts are whole cents 1..1e11 and weights integers 1..1000, summed in BigInt. An omitted split is every active person.
  A receipt travels as bytes, is checked as a whole PDF, PNG or JPEG, and its path derives from its hash. History rows hold before and after.

**GO:** the captain chose, on the review card, that a doubted payment stops counting, that a retired person may only settle toward
zero, and that a link follows the person's identity and not their account.

## FC-Entry 121 — the shared book: authorship on the person of the book, one root, a doubt returns to its state, a screen-only door

**Amends:** FC-Entry 119 and 120. Where they differ, this entry rules.

- Authorship is kept on the person of the book (`p:<id>`), not on an account. A book person links to the household's list by `<person id>:<login>`;
  if the list hands that id to another account the link stops matching and the account inherits nothing, until the administrator links the new
  account to the same person, who is then the author of their earlier notes again. A writer with no person in the book can doubt and read but
  cannot note an expense or a payment or create a template (`sin-persona-en-el-libro`).
- A payment's doubt remembers the state it interrupted (`estado_antes_duda`): clarifying gives back `dicho` or `confirmado`, so a confirmed
  payment stays uncorrectable. Correcting a payment of a retired person is judged by its net effect, without the old amount, and may not push
  their balance past zero.
- The only limits on amounts and weights are the largest integer SQLite and JavaScript hold exactly; sums are made in BigInt.
- A save is bound to the book (`lc_libro.id`), the actor, the revision and the act. A save reads the household's kind and list at that
  moment and creates or migrates nothing: a book is started once, from the authorized start, and a refused save leaves the ledger as it was.
  A receipt is published only when the approved write names it (a correction that keeps one checks the file); PNG and JPEG are checked for
  being whole (chunk checksums, markers), PDF by the reader's recognizer. That shows a file is not cut; it does not show it can be read.
- `scripts/libro.mjs` is the household's own Mac door for a book it starts: `iniciar` (only where no ledger exists), `saldos`, `simular`,
  `aplicar`. The act comes on stdin; names, concepts and amounts go to the screen only, and without a screen nothing runs. Every path derives
  from one household root. It is also the production consumer of these modules until the screens of the plan exist.

**GO:** the captain's choice of a durable identity separate from the account (review round), applied here without a new field in the list of people.

## FC-Entry 122 — the shared book: the approved permissions stand, and the book's identity and a payment's earlier state are approved

**Amends:** FC-Entry 121. Where they differ, this entry rules.

- The captain approved the book's identity table `lc_libro` (its row is written when the book is started) and the column `lc_pago.estado_antes_duda`.
- A writer with no person in the book may still note expenses, payments and templates, as the approved judge table says. They sign with
  their account (`<person id>:<login>`), and that signature does not survive a change of account; a writer who is a person of the book signs
  as that person (`p:<id>`). `sin-persona-en-el-libro` no longer exists.
- The terminal door ships with this part, as FC-Entry 121 describes it.

**GO:** the captain approved the new table and column, the approved permissions and shipping the terminal now, on the card that asked for them.

## FC-Entry 123 — the shared book: two kinds of signature, balances kept exact, the state a confirmation saw, a recoverable start

**Amends:** FC-Entry 121 and 122. Where they differ, this entry rules.

- A signature carries the kind it is: `p:<person id>` for a person of the book and `c:<person id>:<login>` for an account with no person
  here, so no account can read as a person. A writer who is a person signs as that person, and recognises both that signature and the one
  their account made before it was linked, so linking the same account loses no earlier note. An account that changes still does not
  inherit the notes of the account it replaced.
- Balances stay exact integers (BigInt) until they are shown, and the terminal shows pesos with their cents, so any total the judge admits
  can be read and settled. A retired person's balance may only move toward zero, for a new payment and for a corrected one alike; the real
  balance before and after decides, and a correction that leaves it as it was is allowed.
- A confirmation is bound to the rows the person saw as well as the book's id and last history number, because a restored copy keeps both
  and may then hold another history. A save also takes the lock of the household's list of people, reads who may write inside it and
  names the person and channel in the history.
- Starting a book is one write under the locks of the ledger and of the kind file, and writes the kind last: a start that stopped halfway is
  finished by running it again, and a ledger with no started book is never taken. The terminal resolves one household before it creates a
  folder, refuses a flag without its value, and tells the person when its result could not be shown.
- Reading a book needs a person the household's list holds. The rows whose identity the book keeps cannot be replaced by `INSERT OR REPLACE`.
  A receipt is read and written only through plain files and real folders; a JPEG is accepted when its segments chain to a frame header and a
  scan and it ends at its end marker, a PNG by its chunk checksums, a PDF by its header and end marker.

**GO:** repairs of the review round on the code the captain's choices produced; no decision beyond FC-Entry 119 to 122.

## FC-Entry 124 — the shared book: a ledger that appears whole, a durable write record, settle-up steps that can be saved

**Amends:** FC-Entry 123. Where they differ, this entry rules.

- A start builds the ledger beside its place and moves it in whole, so a start cut short never leaves a file the next try takes for finances.
  Every destination is judged before the first folder or file exists, and a receipt's folders are judged before they are created.
- The kind file is read like a receipt (a plain file, never followed, capped); only a missing file means finances. A temporary file is written
  whole and removed on any failure. A volume that cannot take a sqlite write refuses with a reason and releases the locks; it does not end the process.
- A start and every save go through the project's write record (`escritura-real.mjs`): the person, the device (`mac` or `app`) and the path
  are kept there beyond the lock, which disappears when released.
- A settle-up step is never larger than one payment may be, so the proposed settlement can be saved down to zero. A flag followed by another
  flag has no value, and a screen that fails while writing is reported as one that could not show the result.
- `UPDATE OR REPLACE` cannot displace a person, an expense, a payment or a template through a changed id or a link another person holds.

**GO:** repairs of the review round on approved limits; no decision beyond FC-Entry 119 to 122.

## FC-Entry 125 — the shared book: a restart keeps the book, one reading of the household, its own write record

**Amends:** FC-Entry 124. Where they differ, this entry rules.

- Running a start again on a household whose book already started changes nothing in the ledger; it only writes the kind file if that is what is
  missing. A start that was killed while it held its locks is retried: the locks left by its own earlier try (the book's acts) are retired, those
  of anyone else are never touched.
- The four places a book needs (ledger, settings, list of people, data) come from ONE reading of the household pointer, and their parents are judged
  against the chosen physical root before the first effect.
- The write record of a start or a save is the chosen household's own, never the code installation's. When the change was made but its note in
  that record failed, the answer says so apart from a refusal and asks not to repeat it.
- The test that a volume takes a sqlite write is the project's habitual one, with an option to refuse by reason instead of ending the process;
  the book has no exemption from the order check. A half-written file is named `.parcial-*`, which a household export leaves out.
- «Tus datos» carries a populated book with its kind file and receipts; the install's list of people stays where it is.

**GO:** repairs of the review round on the code the captain's choices produced; no decision beyond FC-Entry 119 to 122.

## FC-Entry 126 — the shared book: one household context, and an expense with its receipt visible together

**Amends:** FC-Entry 125. Where they differ, this entry rules. The captain chose to unify these two rules in the household layer.

- Every operation of the book (start, read, simulate, save) opens the household through ONE context (`contextoDelHogar`): the ledger, the kind,
  the list of people, the write record and the receipts folder, from one reading of the household pointer. Before it reads or writes anything it
  checks that each of those destinations lies inside the household root the person chose and is reached through no link. A context with no root,
  or a ledger that is a link to another household's, is refused with nothing read or written. There is no per-operation variant of this check.
- A receipt takes its own name only together with its expense. A save stages the file under `.parcial-<sha256>.<ext>` (left out of a household
  export), commits the expense, then gives the file its name. A save cut off between those steps is closed by the next save, under the write
  lock: a staged receipt whose expense was committed takes its name, one with no expense is removed. If giving the name fails after the commit
  the answer says the change stands (exit 4) and asks not to repeat it.

## FC-Entry 127 — the shared book: a cut-off receipt publication is closed by the household, not by the next save

**Amends:** FC-Entry 126. Where they differ, this entry rules. FC-Entry 126 said a save cut off between its commit and the receipt's name is
closed by the next save; that left the expense readable and exportable without its file until someone saved again. The captain's choice was to
unify recovery with the household's own layer; waiting for a next save was a consequence of how it was first built, not what they chose.

- The closing lives in the household layer (`scripts/lib/recibos-hogar.mjs`) and runs when the household is opened for reading, simulating or
  saving the book, and before a household export copies anything. It is the household's own write (written down as `hogar`, never as the person
  who happened to open it) and is not part of an act, so a refused act is never recorded as having closed anything.
- It deletes a staged receipt only when it is proven useless: the ledger answered and no expense names it, or the expense is committed and the
  final file already holds the same bytes. If the expense stands and the final name is free, the staged file takes it once its bytes match.
  Anything else (the ledger cannot be read, the staged file is damaged, another file holds the final name) is kept and the open, the read, the
  simulation, the save or the export is refused with `recibos-por-verificar`; the only recoverable receipt is never deleted.
- A failure after the commit (the receipt's name or the write record's note) never turns a saved act into an error: the answer is exit 4,
  «the change stands, do not repeat it», and the next open finishes the name.
- The destinations of the book are the ones of the household's chosen generation plus the retained write record of the installation, each
  reached through no link, a dangling link included.

## FC-Entry 128 — the shared book: recovery under the household's lock, on every first access, for shared books only

**Amends:** FC-Entry 127. Where they differ, this entry rules.

- The closing of a cut-off receipt publication runs under the same household lock as the save it repairs and is judged by the state that is
  read or written in that lock: a save closes it before judging its act, a read or simulation closes it first and refuses (`escritura-en-curso`)
  when its snapshot holds an expense whose receipt is still staged, and an export judges it by the fixed copy of the ledger it just made.
- «Tus datos» (export, and the safety copy before an import) can be the first access after a cut: the lock a dead book writer left behind is
  cleared by the same rule the book uses (only a dead owner's book lock), never a live or foreign one.
- Only a shared book is recovered. A household of finances is left as it is; a shared book that cannot be read keeps the refusal. A staged
  receipt is closed only when its expense names that exact file (hash and path); another path for the same hash is kept and refused.
- Importing a folder checks, before the copy is activated, that every receipt the ledger names is in the copy, taking a verified staged file
  of the source when the file is missing and leaving the source as it was; otherwise the copy is refused.
- The recovery is written once in the household's retained write record as the household's own effect (`hogar`, via `hogar`), with the effect
  that really happened; when that note fails the answer is its own refusal (`recuperacion-sin-registro`), never «the change was made».

## FC-Entry 129 — the shared book: strict kind and identity, one generation under the lock, a whole copy, and bytes installed as verified

**Amends:** FC-Entry 127 and 128. Where they differ, this entry rules.

- A household is recovered only when its kind file says «libro-compartido» (read strictly, the same reading the book uses) AND its ledger holds a
  started book. A kind of finances, a missing kind and a kind with no started book are left untouched; an unreadable kind keeps any staged
  receipt and refuses. The retained write record is checked only for a shared book, never for a normal export of finances.
- An export checks under its lock, before any effect, that the household is still the generation it chose and, for a shared book, that every
  destination it opens (ledger, kind, list of people, write record, receipts) is that generation's own and reached by no link.
- A shared book is handed over only when every receipt its expenses name (hash and exact path) is in the household with those bytes, staged
  files or not; a copy the importer would refuse is never written. The recovery notes whatever it closed even when a later file fails.
- The lock of a dead book writer is cleared whole: what the same dead writer holds beside the ledger (the list of people) goes with it, so
  changing or revoking a role is not blocked after an export. This also runs before the move of an original-layout household to a unit one
  that an import starts, so the safety copy of the previous household is made there too.
- A folder source cut off after its commit counts the staged receipt its ledger names as one of its files (summary, bounds, seal, comparison)
  and installs those verified bytes as a private file (0600); the source stays as it was.


## FC-Entry 130 — the shared book: one kind and identity criterion on every path, locks by household resource, a manifest-checked export and a refusal before the destination moves

**Amends:** FC-Entry 127, 128 and 129. Where they differ, this entry rules.

- The importer reads the kind and the book's identity the same way the export and the book do: only a source that declares «libro-compartido» AND
  holds a started book has its receipts judged, completed from a staged file or refused; finances, or no kind, ignore the book's tables and any
  staged file; a shared kind with no started book, or a started book under a kind that cannot be read, is refused.
- A source whose receipts are not all in it, under the exact path and hash its expenses name, is refused when it is inspected, so no confirmation
  is ever offered for a copy known to be incomplete and the destination is not migrated or backed up for it. The check after the copy stays.
- A staged receipt is bounded by the receipt limit (10 MiB) when it is inspected and when it is installed; the running total is kept, not recomputed per file.
- The lock a dead book writer left is cleared by the household's own resources (the ledger, the list of people, the household resource), never
  because a dead process held a lock elsewhere; another installation's lock is never touched.
- An unreadable kind refuses an export in every case, staged files or not, and the export reads the kind once. A shared export judges the book's
  references against the manifest it publishes (path and hash), not against a second reading of each receipt.
- An export that closed receipts before it failed says so (`datos-recuperacion-parcial`): the household changed and no copy was handed over.

## FC-Entry 131 — the shared book: the declaration that is judged is the one that is installed or published, locks only through checked household resources, and the recovery's effect reaches the person

**Amends:** FC-Entry 130. Where they differ, this entry rules.

- The importer judges the kind from the bytes it sealed with the reading every access uses (at most 4096 bytes, plain JSON), finds the file as the Mac
  would whatever the case or composition of its name, refuses a kind that cannot be read, and checks the kind of the prepared generation before activating it.
- A book that cannot list its expenses (the table is missing) is refused, never taken as having no receipts; a receipt the book names above the
  receipt limit is refused when inspected and when exported, and a staged one is read bounded while it is read.
- An export reads the kind once under its lock; the closer and the manifest use that declaration, and a declaration that changed before it was
  archived refuses the copy.
- Dead book locks are cleared only for a household that declares a shared book and whose every destination was checked physically; a lock
  reached through a link into another installation is never touched.
- A failure after the recovery closed receipts, at any later step of an export or of the safety copy before an import, says that the household changed and no copy was
  handed over; a recovery whose note is missing says so apart. Receipts of a shared book are private files (0600) once installed.

## FC-Entry 132 — the shared book: one declaration read once and judged by the bytes that are sealed, bounded reads, locks only of the writer's checked resources, and an outcome that survives the cleanup

**Amends:** FC-Entry 131. Where they differ, this entry rules.

- The declaration is read once from the source, with the strict reading every access shares, before any other file: the kind it states and its
  fingerprint come from the same bytes. A finances source never has its book's expense tables read; a receipt or a declaration over its limit (10 MiB, 4096 bytes)
  is refused by its declared size before it is read, and read with that limit on, in the export as in the import.
- The file that declares the kind is the one name the volume calls so, for the export, the manifest and the import alike: a second name that folds to
  it, a stored name that is not exactly `tipo-hogar.json` and a folder in its place are refused wherever the kind is read, before anything is changed.
- An export reads the kind again right before the first effect its recovery may have; a kind that changed leaves every staged file as it is.
- A dead writer's locks are cleared only through the ledger, the list of people and the household resource of a household whose destinations were checked physically,
  never through the other paths a household operation locks.
- A cleanup that fails never replaces the outcome already decided and never keeps the household's locks; a safety copy that closed receipts before
  an import and failed says so in terms of the import, not of an export to repeat.

## FC-Entry 133 — the shared book: the declaration's identity in a zip, one cap per file class through the last read, the safety copy's effects until the end and the cleanup's result as its own fact

**Amends:** FC-Entry 132. Where they differ, this entry rules.

- A zip is judged for its declaration like a folder: a directory entry where the declaration belongs, and a row of the list of fingerprints that names it in another case,
  are refused before the seal, as is a name that is not exactly `config/tipo-hogar.json`; nothing is changed first.
- Each file class has one size criterion (a declaration 4096 bytes, a shared book's receipt 10 MiB, the rest the general cap) from the declared size to the last read of the
  export and the import: the folder reader loads in chunks and stops one byte past its cap, and the zip reader receives the same cap.
- An import that fails after its safety copy keeps what the copy did in its answer: the receipts the recovery closed and the copy itself remain, the household was not replaced.
- A cleanup or lock release that fails after an export delivered its copy is recorded on the result (`limpieza`, `sinLiberar`) and never replaces it or asks to repeat the export.

## FC-Entry 134 — the shared book: a zip's declaration by every entry, bounded copies and one release that finishes, and the import's result until its last step

**Amends:** FC-Entry 133. Where they differ, this entry rules.

- A zip's declaration is judged by every entry under the one identity the volume gives names: a directory entry, a folder implied by a child, a parent that is not a folder or a name that is not
  exactly `config/tipo-hogar.json` is refused, and so is a row of the list of fingerprints that names it so, before anything is changed.
- The cap of a file class holds while the bytes are copied, too: a folder source's receipt is read bounded into the new household instead of copied whole by the system, the zip's entries are read
  with the same cap, and the common reader holds one buffer of the size the file reports and refuses a file that grows past it by one byte.
- A lock release that fails on one claim goes on with the others and leaves the failed ones to finish on the next call by their token.
- An import's closing steps (the source, the prepared folders, the exit hook, the lock) are each tried and none replaces the result: a household that already is the imported one is never
  reported as unchanged, and what the safety copy did and a pending cleanup stay in the answer with finco's own category.

## FC-Entry 135 — the shared book: a release that never moves a successor's claim, an import whose pending facts reach its answer, and a copy bounded to what was confirmed

**Amends:** FC-Entry 134. Where they differ, this entry rules.

- A claim already taken out of its name whose leftover could not be deleted is retried by deleting that leftover only: a retry never moves the claim that took the path since.
- An import releases its lock before it disarms the exit hook, as the export does, so a release that failed is still finished when the process ends.
- A pointer that cannot be read after a change was tried is neither the old household nor the new one: the answer says neither, and the recovery point and its journal stay.
- What is pending (a temporary folder of the safety copy, a previous generation not removed, a lock not released) joins the result or the error actually returned, with finco's own category and no path.
- A folder source is copied at no more bytes than its inspection confirmed for each file, so a file that grew or appeared after the seal is refused at its limit; the copy keeps each file's mode whatever the process mask.

## FC-Entry 136 — the shared book: the copy of a folder is made of what was confirmed, in blocks and private, and the import tells the household's state and what is pending apart

**Amends:** FC-Entry 135. Where they differ, this entry rules.

- A folder source is copied file by file, in blocks, at no more bytes than the inspection confirmed for it; a file the inspection never saw is not copied and the folder is refused.
- A shared book's receipt is written 0600 from its first byte, from a folder or a zip, and compared as private; the source keeps its mode.
- After a pointer change was tried, the pointer is told against the two households the journal names: the new one is active, the old one is unchanged, and anything else (absent, unknown, unreadable) is
  indeterminate, so both households and the journal stay and nothing is claimed about which is active. The answer no longer promises that opening finco completes the import.
- The answer composes the household's state, what the safety copy did and what is pending as separate facts, without paths; an error without a category of its own followed by a failed cleanup keeps its
  own category and says the cleanup is pending.

## FC-Entry 137 — the shared book: a folder import never carries the source's pointer and fills read-only folders, the safety copy's marks reach the answer, and a restore point is verified where it lives before the old household goes

**Amends:** FC-Entry 136. Where they differ, this entry rules.

- A folder source is imported as data only: the source's own pointer file is not copied into the new household (the importer writes the one it installs), and a file the inspection never saw refuses the folder at
  once, before it is read. Folders of the new household are created private and take the source's modes at the end, so a source folder that can be read but not written imports; the source is never changed.
- A failed safety copy, even one that fails with a system error, hands its pending-cleanup mark to the import's answer; the answer says it once. A receipt the safety copy closed is described as belonging to the
  previous household once the import is active, and to the household that was in use when the pointer cannot be told.
- The restore point received is moved to the installation's restore points only after its ids were recorded in the import's folder, and it is verified at its destination every time, on the retry too: the previous
  household is retired only after that check passes. The answer promises a restore point only when one was made.

## FC-Entry 138 — the shared book: the import's journal names the restore point before the household is activated, folder modes come after the last write, and the safety copy's marks are the only source of its facts

**Amends:** FC-Entry 137. Where they differ, this entry rules.

- The journal of the import records the exact id of the restore point finco made (or that no ledger was imported, so none exists) before the new household is activated. Closing and every retry require that same id, move the point to the installation's restore points when it is still in the import's folder, and verify it at its destination; a point that is missing or fails the check keeps both households and the journal, and the answer says the point could not be checked, never that it was received. This replaces the list of published ids of FC-Entry 137.
- The modes a folder source gives its folders are applied after the importer's last write (the receipt it closes, the ledger's preparation and the record of the import), so a source whose `data` folders are read-only imports; the source is never changed.
- The safety copy's pending-cleanup facts reach the answer from the marks its failure carries (`limpieza`, `sinLiberar`), never from recognising its sentence: the export called by an import adds no sentence of its own, and an answer that has something to clean never keeps «No se cambió nada» beside it.

## FC-Entry 139 — the shared book: an import journal from before the point's id is finished from the point still in the import's folder, a generation with read-only folders can be retired, and what the answer says about the point and the leftovers is checked when it is said

**Amends:** FC-Entry 138. Where they differ, this entry rules.

- A journal written before it carried the restore point's id is finished from the points still in the import's own folder, each moved and verified at its destination; an empty listing retires nothing unless the import never made a point folder. The journal with the id is flushed to disk, with its folder, before the pointer can change.
- A generation that stops being the household is removed after its read-only folders are made writable, links never followed, so the modes a folder source gave it never stop the next import from retiring it.
- The answer says the restore point was kept only when it is found and verifies when the answer is composed; otherwise it says the point could not be checked.
- A safety copy refused because the book changed tells the person to repeat the import. A refusal that is followed by a cleanup that fails is composed again with the leftover, so «No se cambió nada» never sits beside it.
- The Mac window's two answers of a recovery that stays pending are exercised by its harness with the real importer, on an invented tree.


## FC-Entry 140 — the shared book: one rule closes an import, at its normal close and when a later import finds it unfinished

**Amends:** FC-Entry 137, 138 and 139. Where they differ, this entry rules.

- One function ends an import, whether it runs right after the pointer changed or a later import found the journal: on the new household it moves the as-received restore point to the installation's own and verifies it there, and only then retires the previous generation; on the previous household it retires the new one. Anything that is not certain keeps both generations and the journal.
- A journal from before it carried the point's id is read from what the import left: exactly one point in its folder is the one, none means «no point» only when the new generation has no ledger, and an absent folder or more than one keeps both households. The id found is written to the journal, durably, before the point moves.
- A generation is retired only when it is physically an inactive generation of this installation: not the household in force, not a link, and reached through the installation's own generations folder. Otherwise nothing is touched and the journal stays.
- When the point cannot be checked the answer says only that the journal was kept, never that the point was.
- A pending closing keeps the Mac window from starting the server on focus, reopening or reload, and never blocks quitting.

## FC-Entry 141 — the shared book: «no point» needs the import's own evidence, every retirement is checked physically, and a closing that happened is said even when its cleanup fails

**Amends:** FC-Entry 140. Where they differ, this entry rules.

- A journal from before the point's id says «no point» only when the import's own record in the new generation declares that the source brought no ledger; a ledger that is merely not found today proves nothing and keeps both households and the journal.
- The check that a generation is this installation's physical inactive one runs before any permission change or removal, including the cleanup of an import that aborts.
- Before the restore point moves, the source and the destination are checked to hold no link on their way from the installation.
- When an earlier import is closed but its folder cannot be removed, the answer says the closing happened and the leftover remains, and the new import does not start.
- While an import's closing is pending, the window offers no version change that could restart finco.

## FC-Entry 142 — the shared book: the old record is checked as the import's own, the point as a point, and an abort decides like the retry

**Amends:** FC-Entry 141. Where they differ, this entry rules.

- «The source brought no ledger» is read from the import's own record only when it is an ordinary, bounded file of the new generation with the shape the import writes; a ledger that exists now, such as the empty one finco opens a household with, does not veto it.
- A restore point found for a journal that did not name it is verified where it sits before its id is written to the journal.
- An import that aborts removes the generation it built only while the pointer is the previous household, the same classification the retry uses; any other pointer keeps both generations and the journal.
- When an earlier import's own folder cannot be removed, the answer says whether that import was completed, undone, or had changed nothing, and the new import does not start.
- While an import's closing is pending the go-back is shown unavailable and the install offer asks nothing; quitting stays possible.

## FC-Entry 143 — the shared book: an import ends in one typed outcome that retiring, the journal and the reply all read

**Amends:** FC-Entry 140, 141 and 142. Where they differ, this entry rules. It keeps their guarantees and replaces the several places that each decided on their own.

- One function, `juzgarCierre`, reads the journal, the pointer and the copy once and returns the outcome: `hecha` (the pointer is the imported household and everything the closing needs is shown), `deshecha` (the pointer is the previous household), or `incierta` (anything else, or any doubt). The outcome also says which household is in force (`importado`, `anterior`, `desconocido`) and whether the restore point is `verificado`, `ninguno` or `sin-verificar`.
- One function, `ejecutarCierre`, acts on that outcome and nothing else: it moves and verifies the point and retires the previous generation for `hecha`, retires the built generation for `deshecha`, and does nothing for `incierta`. It reports whether the removal finished. A step of it that fails turns the outcome into `incierta`.
- The normal close, the retry of an earlier import and the cleanup of an aborted import call the same pair. An abort never executes `hecha`: an error after the pointer changed leaves the closing to the next import.
- `incierta` keeps both generations and the journal, and the reply says so plainly. The reply text, the code the Mac window reads, whether the journal folder is removed and the sentence about an earlier import's leftover folder come from the outcome and from nothing else.
- Evidence for «no point» (the import's own record), the physical check of every generation that is retired and of both ends of the point's move, and the verification of the point before its id is written are parts of the judgement, in one place.

## FC-Entry 144 — the shared book: what the typed outcome says decides the success, the code and the leftover

**Amends:** FC-Entry 143. Where they differ, this entry rules.

- An import is a success only when the closing is `hecha`. A closing that finds the previous household in force is an undone import and fails as such; one that doubts keeps both generations and the journal.
- Taking a preparation back needs no restore point: when the pointer is the previous household, the judgement is `deshecha` before any point is looked for, so an import that died before it made its point is taken back by the next one.
- A doubt about the closing, found while the imported household is in force or the previous one, answers with the code that keeps the Mac window closed; a leftover that only has to be removed after the closing was settled answers with the cleanup code and says which way the earlier import was settled. A leftover with no journal says only that it is left.
- What `ejecutarCierre` retires is checked again, after the point has moved, to be the same inactive generation that was judged; any change turns the outcome into `incierta`.
- A journal that did not carry the point only offers a candidate: it is verified in the import's folder even when the installation already holds a point of that name.
- A record that says both that the source had no ledger and that a ledger was migrated is not evidence of «no point».

## FC-Entry 145 — the shared book: a removal needs the same folder and the household that justified it, and recovery is recognised before an install is read as old

**Amends:** FC-Entry 144. Where they differ, this entry rules.

- The generation a closing retires is identified by its physical folder (device and inode), not by its path; it is compared again once the point has moved, and a different folder at the same path turns the outcome into `incierta` and is left as it is.
- Just before a removal the pointer is read again and must still be the household that justified it (the imported one for `hecha`, the previous one for `deshecha`); otherwise both generations and the journal stay, and what is said comes from that last reading, never from the earlier one.
- An absent pointer is an old install only when no import left a journal, and an unreadable pointer is never one: with a journal, or when the pointer cannot be read, nothing is migrated and the answer carries the code that keeps the window closed.
- The lock of a finished importer or writer is not removed by the import (only a shared-book act's own dead lock is, elsewhere): when its owner is dead the answer is a blocked recovery with the same code, not «another process is writing».
- The household and the point a retry's closing found travel with its refusal, so a later failure to release the lock adds its leftover to them and never replaces them with «tu hogar no se reemplazó».

## FC-Entry 146 — the shared book: a folder found replaced stays refused, the last pointer reading decides, and a preparation that cannot be examined is a recovery

**Amends:** FC-Entry 145. Where they differ, this entry rules.

- A folder found in the place of the generation to retire is written to the journal (`retiroNegado`) and refused by every later attempt: only a person can say which folder was the generation.
- Which folder is retired is checked physically first; the household in force is read once, last, and must be the one that justified the removal and never the folder about to go. A missing pointer is never taken as a previous household without an id. That same reading is what is reported.
- One recognition of an import's folder serves the probe and the recovery: not ours, ours without a journal, or ours with one; a folder that cannot be examined is a pending recovery, never an absent journal nor a foreign folder.
- A household that cannot be opened while an import's journal waits keeps the window closed on the recovery code; without a journal the refusal is the ordinary one.
- A lock whose owner cannot be read is said as a blocked recovery that could not be checked, not as a finished writer.
- A retry that is refused answers once, from the household and the point its closing found: which household is in force, that the earlier import is the one left halfway and that this one did not start; a failed release only adds the leftover.


## FC-Entry 147 — the shared book: finco never deletes a household on its own; the person deletes the earlier copy with a button

**Amends:** FC-Entry 140 to 146 where they retire, remove or compare a folder to be removed. Where they differ, this entry rules.

- An import, its closing, a retry and an abort delete no generation: both copies of the household stay on the disk. The closing still judges the outcome (`hecha`, `deshecha`, `incierta`), moves and verifies the restore point and keeps the journal on any doubt; it only no longer removes anything.
- A generation that was built and never opened (an undone or aborted import) stays too, until the person deletes it.
- The one act that removes a household is «Borrar la copia anterior de mi hogar» in «Tus datos»: it asks for confirmation, takes the household's own exclusion, refuses while an import's journal waits or when the pointer cannot be read, never follows a link, deletes only folders named by an id other than the household in force, and re-reads the pointer before each one.
- After an import the answer says the earlier household is still saved and that finco does not delete it by itself.
- The rules of 144 to 146 about the physical identity of a folder to remove, the pointer read last to authorise a removal and the refusal that outlives an attempt had no object once nothing is removed on its own; the checks that remain are those of the button.

## FC-Entry 148 — the shared book: the manual delete is one confirmed copy, for who administers, confined to it, and says what really happened

**Amends:** FC-Entry 147. Where they differ, this entry rules.

- «Borrar la copia anterior de mi hogar» is drawn only for who administers (the captain, or no choice made) and only when a copy exists; a failed read of the copies is said, never taken as zero, and an install without a pointer has none. The window checks the page still draws it before it asks and before it deletes.
- The person confirms one copy, by its date; `datos borrar-copia <id>` deletes exactly that id under the household's exclusion and refuses (deleting nothing) when the id is no longer a copy, names the household in force or an import's journal waits. Another copy is never deleted for having the same count.
- The deletion is confined to the confirmed copy: the folder is opened without following a link and compared to its physical identity, nothing crosses to another volume, and a link inside is removed, never followed.
- What the answer says comes from what was verified: refused before anything went, deleted (with a leftover reservation said apart), left half deleted, or not verifiable; a missing answer is never «no se cambió nada».
- A closing is given only for a household that can be confirmed: the household named by the id must be usable and the pointer unchanged after the point moved; otherwise the closing is uncertain and the journal stays. A preparation folder that cannot be examined is said as exactly that, with no claim about an earlier import.
- The shared warning says household copies do not expire and stay until the person deletes them; «Tu hogar cabe» says it does not measure them.

## FC-Entry 149 — the shared book: the oldest copy is offered with its date, a refusal before deleting says so, and the button is drawn only where deleting can work

**Amends:** FC-Entry 148. Where they differ, this entry rules.

- The copy offered is the oldest one, named by the date its folder was created written in words; with an import's journal waiting no copy is offered, because its generations are still in play.
- A refusal before anything was removed says nothing was deleted (`datos-borrado-rechazado`); only a failure after a first removal says the copy was left half deleted (`datos-borrado-incompleto`).
- The link is drawn only when a copy exists and the person is who administers; a count that cannot be read is said apart and offers no link. The window checks the link again after the confirmation, before deleting.
- A household is usable when the household rule that already exists (`raizHogar`) names its folder; the closing uses the same rule.
- «Tu hogar cabe» adds that it does not count the earlier copy only when a copy exists.

## FC-Entry 150 — the shared book: a common fund as one marked participant, and a started book takes a new migration at its first approved save

**Amends:** the ledger's shape: one new column `lc_persona.es_fondo` with its guards, migration 0056; FC-Entry 119 (the cap of 12 counts people) and FC-Entry 121 (a save may migrate a started book). Where they differ, this entry rules.

- A book may have one common fund: a row of `lc_persona` marked `es_fondo = 1`, with no link and weight 1. A contribution is a payment to it, an expense paid from it names it as payer, and money it gives back is a payment from it, so the rules for payments and expenses apply unchanged: a contribution counts once said; the fund has no link, so only the administrator confirms one (the history says `por: administra`) and nobody says «no lo veo» for it; only the administrator notes money back, which its receiver confirms or does not see; any writer notes an expense paid from the fund.
- The fund never takes a share of an expense or a template, an omitted split leaves it out, and no person act touches it (`es-el-fondo`). The act `fondo-abrir` is the administrator's, from the Mac, once per book (`fondo-ya-abierto`); the fund is called «Fondo común» unless another name is given.
- The fund's balance is derived like everyone's and never stored; what it holds is minus its balance. Settle-up leaves out a fund that holds money, which stays for the next expenses, and asks those who owe to put in what a short fund lacks. The cap of 12 counts people only.
- Apart from the judge, the database refuses a second fund (an INSERT OR REPLACE included), a linked fund or one with another weight, the fund in a split, and turning a person into the fund or back.
- A started book takes the code's pending migrations at a save, once the act is judged approved with the token its simulation showed and before it is written; a refused or stale save leaves the ledger as it was, its shape included. A book the code has not migrated reads its people with `es_fondo` 0, so a simulation shown before that save keeps its token. A book is still started once, from the authorized start.

Rejected: a separate table of contributions and a «paid from the fund» mark on each expense (an expense's payer cannot be empty without rebuilding its table, eight payment acts would be copied, and the fund could not give money back).

**GO:** the captain approved the column, its guards and the fund's acts on card diseno-fondo-comun before code. That card said the change arrives by a migration when finco is updated; for a started book that is its first approved save after the update.

## FC-Entry 151 — the household's list of people reserves the ids the code gives an author that is not a person

**Amends:** the judge of the household's list (`validarPersonas`, `scripts/lib/personas-hogar.mjs`). Where they differ, this entry rules.

- A person's id is never `cfo`, `hogar`, `desconocido`, `otra` or `sin-registro` (`IDS_RESERVADOS`). The code already writes the first three for the CFO, the shared book's recovery and a writer it cannot name; the change history uses the last two for an author off the list and a row without one.
- A list holding one is invalid like any other invalid list, so it admits nobody. «Aparatos» gives a person named «CFO» the id `cfo-2`, and `ops/hogar.sh persona cfo` is refused.
- The five stay valid as log authors and session folder names (`esIdPersona` is unchanged): the history keeps naming the CFO's rows «Tu CFO», and revoking still reaches every session folder.

Rejected: refusing only new ids while still reading a list that holds one (two rules for one list, and whoever already holds one keeps the collision); reserving only `cfo` (the other four collide the same way).

**GO:** the captain approved reserving the five ids in the judge on card reservar-ids-persona before code.

## FC-Entry 152 — the household's list of people also reserves `nueva`

**Amends:** FC-Entry 151 (the judge of the household's list, `validarPersonas`, `scripts/lib/personas-hogar.mjs`). Where they differ, this entry rules.

- A person's id is never `nueva` either (`IDS_RESERVADOS`). «Aparatos» sends `persona: "nueva"` to add a person, so a person holding that id could not be edited there. «Aparatos» already never gave it to a new person; now `ops/hogar.sh persona nueva` is refused too.
- A list holding it is invalid like any other invalid list, so it admits nobody. Only `ops/hogar.sh persona nueva` or a hand edit could have written one.

**GO:** asked for by the change that applies it, from a finding of FC-Entry 151's pull request; merging that pull request is the maintainer's approval.
## FC-Entry 153 — the bridge to your finances: your household asks the shared book's own program to note your parents' expenses, and counts only your share

**Amends:** a new data path between two households on the same Mac; the shared book's judge (two acts only the bridge speaks); the ledger's shape: migration 0057 with tables `puente_gasto` and `puente_pago`; a new category «Pago de un familiar» (`mecanica.pago-familiar`). Where they differ, this entry rules.

- The own household finds the other installation in the Mac's list of installations and runs `node scripts/puente.mjs <acto>` inside that folder, with that folder's code, an environment of only `PATH`, `HOME`, `LANG` and `TZ`, the act's fields as JSON on its input, and a deadline of 15 seconds that ends in SIGKILL. It never opens the other household's files, and the shared book never reads the own ledger.
- The program answers one line of JSON, and only to a pipe: to a file or a terminal it refuses (exit 3) and writes nothing. Its acts are `estado` (reads), `gasto` and `pago`; the fields of each input and each answer are closed in `puente-contrato.mjs`, a field more or less is refused, and `VERSION_PUENTE` names any change to them. A refusal is a closed code that the card says in words.
- A row labelled «Para mis padres» or «Lo hizo mi hermano» gets the card «Mandar al hogar de tus padres». Its tap sends the amount in cents, the date, the row's category name, the concept the person confirms on the card (it starts with the category name, never the bank's text), the split (`todos`, or one sibling's number for «Lo hizo mi hermano»), the administrator's login and a one-use number. The shared book sets the payer (the person linked to that login), the proof «visto en el banco de quien pagó» and the author; a login that is not its administrator's, or one with no person in the book, is refused.
- «¿Es su pago?» appears on an incoming transfer whose sender, as the bank prints it, holds every word of exactly one person's name (the fund, the administrator and retired people excluded; accents and case ignored); two who fit, or none, is no card. Only the payment the sibling noted, or the sibling's number, the cents and the date, travel; the sender's name never does. A sibling who noted another amount gets no «Sí» from the card.
- The way back is read every time a page asks for it and is never stored: the book's people without the fund (number and name), the administrator's position with each sibling from settle-up (the fund skipped), the state and the administrator's share of each expense the bridge noted in that name, the payments a sibling said to the administrator that wait for confirmation, and which one-use numbers arrived.
- The judge's acts `puente-gasto` and `puente-pago` follow the rules of noting an expense and of «Sí lo recibí»/«Ya me pagó», keep the one-use number in their history, and a number already seen writes nothing and answers the first act's id. Only the bridge's program speaks them, and it speaks nothing else; the app, the terminal and the book's cards never offer them.
- The own side keeps, per linked row, its hash, the other book's id, the number there, the kind, the amount, the share, the state and the one-use number; never a name, a concept or bank text. A row is reserved as «enviando» before the program runs and a re-tap reuses its number, so a lost answer never notes twice.
- The composition (`componerLedger`) counts a linked row's stored share while the book holds it as noted, so the spending, the plan and the board count the same; the advisor's reading, which never composes again, puts the same share and category on its rows; the accountant's package keeps the bank amount. A confirmed sibling payment moves to «Pago de un familiar», outside income. When the book corrects, doubts or retires a sent expense, «Tu parte cambió» offers «Actualizar», and nothing is rewritten without that tap; doubted or retired counts the whole amount.
- «Por cobrar» in the refunds block names each sibling who owes the administrator and is not available money; «Por pagar» is one undated agenda line per sibling, outside the payments verdict. A parents' household that cannot be read (closed included) is a gap, never zero.
- Only the household's titular whose login is the shared book's administrator sees the bridge: its cards, «Por cobrar» and «Por pagar». The partner sees the row's label and the share it counts, never siblings' names, positions or bridge cards; their tap is refused. The advisor receives only the composed spending.
- The plan said amount, date, category and concept travel; the split, the login and the one-use number travel too, and the way back also brings names and open payments. The fund, which the plan did not have, is skipped everywhere the bridge reads people.

Rejected: opening the other household's ledger directly (it would pass around its judge, its lock and its closed volume); a socket or shared folder between the two installations (a door that stays open between taps); storing the way back (it would go stale and keep siblings' names in the own household).

**GO:** the captain approved the field list and the program's contract on card diseno-puente-finanzas before code.

## FC-Entry 154 — the bridge to your finances: «¿Es su pago?» asks only about transfers of the last 60 days

**Amends:** FC-Entry 153, its «¿Es su pago?» bullet. Where they differ, this entry rules.

- «¿Es su pago?» appears only on an incoming transfer dated within the last 60 days of the local calendar's today: on the day a transfer is 61 days old its card goes, and a «Sí» or «No es su pago» tapped after that is refused with nothing sent. A «Sí» already on its way keeps its card until it is finished, so a cut-short tap never stays half done. The own household does not ask the other installation for a transfer older than that.
- Why: without a limit, the bridge's first use would ask about every old transfer a sibling ever sent, and a «Sí» to one of them would note a confirmed payment in the parents' book.
- The window is the own household's alone: the program's contract, its fields and the shared book are unchanged.

Rejected: no limit (the risk of confirming an old payment left to whoever taps); asking only since the shared book started (the approved contract would have to carry the book's start date, a new field that goes back to approval).

**GO:** the captain chose «Solo las transferencias de los últimos 60 días» on the review of the bridge, before the merge.

## FC-Entry 155 — the iPhone app opens only the household's phone door, as one more browser behind Face ID

**Amends:** none of the phone door's rules; it adds a native client of that door, `ios/` (`docs/iphone.md`).

finco's iPhone app pairs as one more browser of «Aparatos»: it shows the door's own entry page from the QR or the typed
code and takes the session cookie the door sets out of a web store that keeps nothing on disk. It keeps that cookie and the
Mac's tailnet name together as one Keychain item, on this device only, readable only after Face ID with the device
passcode as fallback, and invalidated when the enrolled faces change. The door, its judge, routes and sessions do not
change: «Aparatos» revokes the app like any browser, and «Salir» on a door page ends that session and the app forgets it.

Face ID is asked on every start and after five minutes away, and each pass starts a new web store. While the app is not in
front, a blank window covers it and everything shown over it, so the app switcher's picture holds nothing of the
household. A door page stays inside the app; an https link the person taps goes to iOS, which opens it in the person's
browser or in the app that claims it; anything else opens nothing. The app reaches no host but the paired door, and the
check before the page follows no redirect. It has no analytics and no third-party packages, and App Transport Security
allows plain http only to `*.ts.net` names. Serving the door over https stays a separate decision.

Rejected: the web view's persistent store (the session would outlive Face ID), the Mac's name in the app's preferences as
the door the cookie goes to (a changed preference would send the cookie to another host), and opening every link inside
the app (a page that is not the door's would run inside finco's window).

**GO:** the captain approved the plan these rules come from on a plan card before code.

**Origin of the link rule:** that plan sent a tapped https link to Safari. Handing it to iOS instead, which opens it in
the person's chosen browser or in the app that claims the link, was settled during the change's independent review by
an automatic decision setting, which applied the review's recommended answer; the captain did not choose it.

## FC-Entry 156 — «Cancelar» after «Entrar» leaves at once, and a close the app cannot confirm leaves a notice

**Amends:** FC-Entry 155, which did not say what the iPhone app does when the person leaves after «Entrar», before the
door's answer says whether it opened a session. The door's rules do not change.

«Cancelar» on the entry page goes back to the pairing screen at once, even after «Entrar» was sent. The entry left stays
alive off screen until the door's answer arrives, for at most 90 seconds: a session that answer brings is closed at the
door with the app's own «Salir», as a session the Keychain does not take is, and a refusal ends it quietly. When the app
cannot confirm such a close (the door refused or did not answer «Salir», or no answer it could read came back), it keeps
a notice above every screen until the person reads it, without replacing a newer attempt. The notice names the Mac and
the time «Entrar» left, on the iPhone's clock with its zone, and says that «Aparatos» writes «Emparejado» on the Mac's
clock. It says to revoke a browser row only when it is the only one paired at that moment, and to revoke none when it
cannot be told apart, since a session nobody uses ends by itself. The notice is kept before «Salir» is sent and when the
entry is left, so it outlives the app ending, and it carries no cookie. It may sometimes name a session the door did
close, when the answer that would have said so never reached the iPhone.

Rejected: waiting for the door's answer, or a short deadline, before another entry may open (fewer notices, but leaving
is delayed), and leaving with nothing kept (the door could keep a session no app holds, and nobody would be told).

**Origin:** this answer was settled during the change's independent review by an automatic decision setting, which
applied the review's recommended answer; the captain did not choose it.

## FC-Entry 157 — corrects what FC-Entry 155 says a new Face ID enrolment does to the iPhone app's pairing

**Corrects:** FC-Entry 155, which is not edited (the canon is append-only). It says the pairing is invalidated when the
enrolled faces change. The item is saved with `.biometryCurrentSet` or `.devicePasscode`: Apple documents that a new
Face ID enrolment invalidates the `.biometryCurrentSet` constraint and that `.or` needs at least one of the two, and it
does not say whether the device passcode still opens the item after a new enrolment; that has not been observed either.
What holds is only what Apple states: after a new enrolment, Face ID no longer opens the pairing. The protection does
not change (Face ID as enrolled now, the device passcode as fallback, on this device only), and an item that no longer
opens does not revoke the session at the Mac: «Aparatos» does, or the session expires unused.

**Origin:** the change's independent review found that FC-Entry 155 claimed more than Apple documents; this entry
narrows the claim and adds no rule.

## FC-Entry 158 — amends FC-Entry 155: the iPhone app keeps one Keychain item per household, each behind its own door

**Amends:** FC-Entry 155, which is not edited (the canon is append-only). It says the app keeps one Keychain item. A Mac
can run two households, each on its own door (8094 and 8194) with its own session cookie (`hogar_sesion`,
`hogar_sesion_2`), so the app keeps one item per household: the account is the door's id (host and port), the value is
that door's host and port with its session (the cookie's name follows from the port's row), and the label is the household's name as its door's manifest
says it, read without Face ID so the list of households asks nothing. The protection does not change: each item opens
with Face ID as enrolled now or the device passcode, on this iPhone only. Opening a household asks its own Face ID; a
web view of one household never holds another's session; removing a pairing removes only that household's item.
Which ports and cookie names exist is the closed row table of `instalaciones-hogar.mjs`, mirrored in the app's
`DoorContract` and pinned by `aparatos-iphone.test.mjs`; the QR never chooses a cookie name. An iPhone that paired
under the first version kept one unnamed item, which the app deletes at the next pairing: it pairs once more.

**Origin:** part `iphone-un-hogar-por-puerta` of the approved plan for several households on one Mac; the independent
review asked for this entry.
