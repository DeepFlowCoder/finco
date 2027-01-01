# finco threat model

This document describes what finco protects, from whom, and by which controls. It describes finco as it is in
release v1.12. Each control is named with the file that holds it, so a reader can check the claim against the code.

## What finco is

finco is a household finance app that runs on one Mac. Its data lives in private folders on that Mac. finco sends
no data to any finco server. Four surfaces reach that data:

- the local app, which the person opens in a window or a browser on the Mac;
- a phone door, served only inside the person's own tailnet, where household members can read or write from a phone; a Mac that holds a second household runs a second installation with its own phone door (port 8194, its own cookie);
- a PDF inbox and the readers (text extraction and OCR) that turn bank statements into rows;
- an optional advisor, which runs Anthropic's `claude` program and sends only a fixed envelope of closed values, plus
  the text the person types.

Updates are published as GitHub releases. The maintainer's key signs each one, and finco refuses to install a release
whose signature it cannot check.

## Scope

### Attackers considered

| Attacker | Doors it can reach | Status |
| --- | --- | --- |
| A web page the person opens in a browser | 1, 2 | In scope. Cross-site pages get no session cookie (SameSite=Strict). |
| Another machine on the person's tailnet, including any of a household's people with a lower role | 2 | In scope. A household holds up to 12 people (`MAX_PERSONAS_HOGAR`): exactly one administers (`capitan`), every other reads or writes. |
| A person invited into the administrator's tailnet for one household only, such as a relative who shares a second household on the same Mac | 2 | In scope. The tailnet policy lets that person reach only that household's door port, and each door admits only the logins on its own household's list (FC-Entry 118). |
| A crafted PDF that the person loads or that reaches the inbox | 3 | In scope. |
| A compromised release channel: a stolen publishing credential, or a tampered build | 5 | In scope. |
| The vendor side of the advisor: Anthropic's program and API | 4 | In scope. The model's own output in an unattended run belongs to this door. |
| Another macOS account on the same Mac | 1, 2, 3, 5, 6 | Accepted risk. See below. |

### Accepted risk: another macOS account on the same Mac

The maintainer decided that another standard account on the same Mac is an accepted risk, not an attacker this model
designs against. Findings that need such an account are listed as accepted, and no fix is planned for them on that
basis. Some controls still block parts of that case, and the facts measured on macOS are weighed below.

### Out of scope

- Malware running as the person. It can read the same files and use the same session that finco does.
- Root, or an administrator, on the Mac.
- Physical access to an unlocked Mac.
- Failures in the operating system, the browser engine or the tailnet service that finco does not cause through its own use of them.

## The six doors

1. **Mac window**: the local app, its session, and the window that shows it.
2. **Phone door**: the household pages served through the tailnet, the pairing flow, and the phone shortcut key. Each household installation on a Mac has its own copy of this door, named by its row (`scripts/lib/instalaciones-hogar.mjs`): row 1 is port 8094 and the cookie `hogar_sesion`; row 2 is port 8194 and `hogar_sesion_2`.
3. **PDF inbox and readers**: uploads, text extraction, OCR, and the vision reader.
4. **Advisor exit**: the `claude` program, the envelope that leaves the Mac, and the proposals that come back.
5. **Update and signing**: the release offer, the install, the maintainer's signing step, and the helper programs
   finco calls.
6. **Files at rest and logs**: the ledger, its copies, the lock folder, exports, and the logs.

## Facts measured on macOS

These facts were measured on macOS 15.8.4 with a test household. Where a check needed a second account, a stand-in was
used, and the check says so. They change how the model reads some controls. Where a fact bears on an open issue, this document names only the door and
the category.

- **Process details are visible across accounts.** Other accounts can see some process details, including
  command-line arguments, through a system tool. A secret passed on a command line is therefore not private from
  another local account. The window path keeps its one-time entry link off the command line. The terminal path does
  not; this is accepted under the scope above.
- **The port is held while finco runs.** While finco holds 127.0.0.1 on its port, another account cannot bind that
  address or the wildcard address on the same port. It can bind the IPv6 loopback address on that port, and the local
  app's host check admits that name today (open; see Door 1).
- **Log and folder modes.** Logs written by background jobs can be created with mode 0644 when the job's definition
  sets no umask. The person's home folder is traversable by other standard accounts. The household data folders are
  0700 once finco starts, so their contents stay private from other accounts.
- **Temporary folders.** Apps opened from Finder and background jobs get a private, per-user temporary folder (0700).
  The shared `/tmp` fallback is reached only where that variable is missing, such as some terminals or cron runs.

## Findings and their fixes

A finding is described by its mechanism only where v1.12 carries its fix. Every other finding is named by door and
STRIDE category, and marked open or accepted, with no mechanism. A release that carries a fix says so in its notes.

## STRIDE tables by door

Categories: **S** spoofing, **T** tampering, **R** repudiation, **I** information disclosure, **D** denial of service,
**E** elevation of privilege. Repudiation has no finding in any door: each advisor run and each write leaves a record.

### Door 1: Mac window

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| S | Another local listener is trusted by the window after the local server exits. | While the server runs it holds 127.0.0.1 on its port, and another account cannot bind that address then (measured on macOS). | Open. Spoofing in this door, through a local process. |
| T | Another page frames the app, and a click acts for the person. Fixed in v1.12. | `frame-ancestors 'none'` in `scripts/lib/app-local/contrato.mjs` (`CSP_APP_LOCAL`); `X-Frame-Options: DENY` on every response from `scripts/lib/server-hardening.mjs`. | Low. |
| T | A local process at another loopback port takes the session. | The cookie is HttpOnly and SameSite=Strict, the server mints its value at entry, and the host and origin check requires a loopback name with the exact port (`scripts/lib/origen-local.mjs`). | Open. Tampering and information disclosure in this door, through a local process. |
| I | The entry value reaches a process other than the window. | The entry token is single-use, valid for 120 seconds, and written 0600 in a private folder (`ops/app.sh`, `scripts/onboarding-formulario.mjs`). | Low on the window path. Open on the terminal path (see the Mac facts). |
| D | Another program takes the port at first start. | The receiver listens before it mints an entry, so a squatter makes it fail closed (`scripts/onboarding-formulario.mjs`); `ops/app.sh` refuses a listener whose command line lacks `--app`. | Low. |
| E | A request arrives with a loopback name the app never serves. | The host and origin check admits only loopback names with the exact port (`scripts/lib/origen-local.mjs`). | Open. Elevation in this door, low. |
| R | None found. | The request log records route and status, not data (`scripts/onboarding-formulario.mjs`). | None. |

### Door 2: Phone door

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| S | A device claims another person's login through identity headers. | The proxy replaces the identity headers, and the receiver accepts them only for untagged nodes (`scripts/lib/hogar-receptor.mjs`, `scripts/lib/personas-hogar.mjs`). A person's id names a folder of sessions, so it is a closed shape (`esIdPersona`) and a list with a malformed or reserved id (`IDS_RESERVADOS`), two administrators or more than the limit admits nobody. | Open. Spoofing in this door, through a local process. |
| S | A household's door accepts a session of another household installation on the same Mac, or one installation answers on the other's port. | Cookies are not separated by port (RFC 6265 section 8.5), so each row names its own cookie and each door reads only that name; a door starts only on the port of the row its folder owns in the Mac's list, which sits outside every household and is 0600, and a damaged, loose, misplaced or reserved-row list stops the installation instead of falling back to row 1 (the list is changed under one lock, and a folder is identified by its physical place) (`scripts/lib/instalaciones-hogar.mjs`, `scripts/lib/hogar-receptor.mjs`). Each installation has its own sessions, people, restore points and Serve rule. | Open. Spoofing in this door, through a local process or a person who can edit the list. |
| E | A person invited into the tailnet for one household reaches another household's door, the board door or another device. | Two layers. In the administrator's tailnet policy, one rule lets that person reach only that household's door port on the Mac, and policy tests that Tailscale runs before it saves check it (`ops/README.md`, «A household for people outside your tailnet»). In finco, each door admits only the logins on its own household's list and reads only its own cookie name, so another household's door refuses them even when the network rule is wrong (`scripts/lib/personas-hogar.mjs`, `scripts/lib/hogar-receptor.mjs`, `scripts/lib/sibling-door.test.mjs`). The board door asks for a pairing code that only the Mac shows. | Low for finco's doors. finco never reads or checks the tailnet policy: a rule left open lets the person reach whatever else the Mac and the other devices of the tailnet serve. «Aparatos» shows only whether a device of theirs is seen on the network. |
| S | A guessed pairing code. | Eight characters from a 31-symbol alphabet, a 120-second window, three wrong codes close it, and the code is compared as a hash (`scripts/lib/sesiones-telefono.mjs`, `scripts/lib/pagos-app.mjs`). | Low. |
| T | Another page frames the phone pages, and a click acts for the person. Fixed in v1.12. | The phone door sends the same `frame-ancestors 'none'` policy and `X-Frame-Options: DENY` (`scripts/lib/hogar-receptor.mjs`, `scripts/lib/server-hardening.mjs`). | Low. |
| T | A large upload is read before the identity check. Fixed in v1.12. | The CSV routes, the statement PDF and the shared book's message box (its line and one receipt, capped by `TOPE_DE_LA_CAJA` in `scripts/lib/caja-del-libro.mjs`) read their body only after the identity judgment passes (`scripts/lib/hogar-receptor.mjs`, `soloJuicio`). | Low. Open: connection and timeout limits, denial of service in this door. |
| I | The session cookie or the shortcut key is read by a third party. | The session cookie is HttpOnly, SameSite=Strict and host-only; only its hash is stored, in a 0600 file (`scripts/lib/hogar-disco.mjs`, `scripts/lib/sesiones-disco.mjs`). The shortcut key is stored only as a hash. | Low on the tailnet. Open for a local process. |
| I | Forwarded phone traffic reaches a local process after the receiver stops. | The wrapper removes the proxy rule on its exit trap (`scripts/hogar-siempre.sh`). | Open. Information disclosure and spoofing in this door, through a local process. |
| T | A lower-role household member writes, however many people the household has. | Routes are classed read or write, write routes check the role, and only the administrator changes people or roles, from the Mac (`scripts/lib/personas-disco.mjs`), and an unclassed route is denied (`scripts/lib/rutas-hogar.mjs`, `scripts/lib/personas-hogar.mjs`). | Low. A reader sees the figures by design. |
| D | A household member's reads start many reader processes. | Reads are classed and checked. | Open. Denial of service in this door. |
| E | A clickjacked request shuts the door off. | Framing is refused (see above). The shutdown route is for the captain-role person only. | Low. |
| R | None found. | The receiver log records route, status and refusal reason, never request data (`scripts/onboarding-formulario.mjs`, `scripts/lib/hogar-receptor.mjs`). | None. |

### Door 3: PDF inbox and readers

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| T | A crafted PDF makes the OCR lane render without limit. Fixed in v1.12. | Caps on pages, pixels per page, dpi and bytes written (`scripts/lib/tope-ocr.mjs`, `TOPES_OCR`). `pdfinfo` is read and judged before any rendering, and each page render has its own timeout (`scripts/lib/extraer-paginas.mjs`). | Low. The caps and the time limit bound the work; a permitted read still takes time. |
| T | An upload is too big or not a PDF. | The upload judge checks the header and the end of file, allows 24 files, 25 MiB each and 100 MiB per batch, and keeps 256 MiB free (`scripts/lib/recepcion-pdf.mjs`). | Low. |
| T | The text layer declares rows the page does not show. | None in the text lane. | Open. Tampering in this door; the reconciliation check reads the same layer. |
| I | Temporary page images and recognized words outlive a stopped read. | The folder is 0700 and removed on normal exit (`scripts/lib/extraer-paginas.mjs`). | Open. Information disclosure in this door, to a person who reads the folder later. |
| I | A vision program at a predictable temporary name is run. | Packaged builds set the program path explicitly (`instalador/preparar.sh`). | Open. Information disclosure and elevation in this door, only when the temporary folder is shared. |
| D | A household member's reads start many reader processes at once. | None yet. | Open. Denial of service in this door. |
| E | A reader bug in a crafted PDF runs with the person's rights. | Readers start through argument arrays, never a shell, and paths are confined to the statements folder (`scripts/lib/bounded-reader.mjs`, `scripts/lib/acciones/cargar.mjs`). | Medium. Readers are not sandboxed. |
| S | A file claims its own bank and month. | Rows must reconcile with the statement's totals, and an exact duplicate is refused (`scripts/ingesta-pdf.mjs`). | Open. Spoofing in this door; the reconciliation does not see what the page shows. |
| R | None found. | Nothing is ingested without the person's confirmation, so each load traces to a choice the person made. | None. |

### Door 4: Advisor exit

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| I | Statement text, names or ledger rows reach the model. | The envelope gate admits a closed vocabulary only: months, pseudonyms, closed values, catalog texts and category ids (`scripts/lib/asesor/compuerta.mjs`). The typed question and earlier turns go through stdin, and argv carries fixed text only (`scripts/lib/asesor/consulta-cfo.mjs`). | Low. The typed question leaves as written. |
| I | The `claude` program sends more than the document said. Fixed in v1.12: its non-essential traffic is off, and it gets an explicit, short environment (`scripts/lib/asesor/consulta-cfo.mjs`, `entornoDeClaude`). | Non-essential traffic off; explicit environment. | Low. The program still sends its own essential metadata with each envelope: the working-folder path, operating system version, date and a device id. `SECURITY.md` says so. |
| T | An unattended run creates a proposal the person never asked for. Fixed in v1.12: the proposal tool is not offered in a junta run or a step-button run (`scripts/asesor-mcp.mjs`, `SIN_PROPONER`; `scripts/lib/asesor/consulta-cfo.mjs`). | The tool is removed from the list and refused on call. | Low. |
| T | Household text steers the model. | The closed envelope above; the finance recognizers scan the typed question (`scripts/lib/asesor/compuerta.mjs`). | Low. |
| S | A proposal's origin label is wrong. | Proposals are sealed with an HMAC over their fields (`scripts/lib/asesor/propuestas.mjs`). | Open. Spoofing in this door, in attribution only. |
| D | A run loops and spends the allowance. | Caps of 150 envelopes a month and 8 per run (`scripts/asesor-mcp.mjs`, `scripts/lib/asesor/bitacora.mjs`). | Low. |
| E | A proposal is applied without the person. | Applying needs the person's own action in the terminal, or a solo-person route in the app (`scripts/lib/asesor/aplicar-propuesta.mjs`). | Low. |
| R | None found. | Each run writes its bitacora line before its answer is emitted (`scripts/lib/asesor/bitacora.mjs`). | None. |
| E | A phone asks the CFO, so a typed question and the totals leave for Anthropic on a phone session's word (FC-Entry 115). | `POST /semana/preguntar` is `solo-capitan` in the household door (`scripts/lib/rutas-hogar.mjs`): the write and read roles are refused and the page draws no «Preguntar» for them. Only the button «Preguntar» of the notice card sends; «Enviar» and the box's destination line send nothing. The phone drops the meeting and chip fields, so one press is one typed question. | Medium. A stolen session of the person who administers can spend the 150 envelopes of a month on questions of up to 400 characters; the cap, the recognizers and the audit line per envelope are unchanged. |
| I | `tus-tarjetas` widens the envelope: the due date with its year and the minimum, per pseudonym (FC-Entry 116), and three counts of missing statements beside their coverage when the app names the household's root (FC-Entry 117). | The key set is closed in `scripts/lib/asesor/compuerta.mjs`: no key names a merchant, description, file, note, account, institution or month, and the run's bytes are searched for the synthetic raw values (`scripts/lib/asesor/mcp-e2e.test.mjs`). The balance and the pay day already crossed. Without the root the counts are `null` and the coverage `ciego`. | Low. |
| E | The CFO leaves a draft that the person saves without reading, or one forged on disk (FC-Entry 116). | Only three acts, never a payment, a transfer or a deletion; each is sealed with the audit key and expires in 48 hours (`scripts/lib/asesor/preparados.mjs`); opening goes through the act's own simulate-then-apply route and only the administrator sees it (`scripts/lib/app-local/rutas/preparados.mjs`, `scripts/lib/rutas-hogar.mjs`). The tool is removed from a meeting run (`scripts/asesor-mcp.mjs`). | Low. A payment or cap draft left at its simulation waits until its route saves that act or it expires (FC-Entry 117). |
| I | A question's answer or its receipt reaches another phone. | The chat state is kept in memory per browser session of the door (`scripts/lib/hogar-receptor.mjs`) and the thread dies after an hour without use. The tab `GET /cfo` and the model choice stay `solo-mac`. | Low. |

### Door 5: Update and signing

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| S | An unsigned release is offered as approved. Fixed in v1.12: the offer checks the signature before showing a release, and moves on to the next release when the check fails (`scripts/lib/actualizar-paquete.mjs`). | Signature check at offer time and at install time. | Low. |
| T | The maintainer signs a package that differs from the checkout. Fixed in v1.12: the signing step compares the package with the commit's files (`ops/dev/firma/comparar-paquete.mjs`, called from `ops/dev/firma/firmar-version.mjs`). | Comparison with `git archive` of the commit, file by file. | Low. Code compiled or downloaded at build time is not compared; the build attestation and the code signature stand for it. |
| E | A single recovery key can sign any release. Fixed in v1.12: a recovery-key signature is accepted only for a release that rotates the keys file, and revoked key ids are refused (`scripts/lib/firma-version.mjs`: `exigirRotacionParaRecuperacion`, `revocadas`). | Rotation rule and revocation list. | Low to medium. The keys file has no expiry, and a recovery key shown in a terminal can stay in its scrollback. |
| T | The helper program is taken from a shared Homebrew location. | None yet. | Open. Tampering and elevation in this door, through an account that can write the shared prefix. |
| T | A dragged-in app is adopted as installed without a signature. | The signed path is the only path the window offers. | Open. Tampering in this door. |
| T | An install mixes files from an earlier, interrupted attempt into the new package. | The package is checked by its own manifest (`scripts/lib/app-code-manifest.mjs`). | Open. Tampering in this door. |
| I | The personal folder and its rules file are readable by other accounts. | The household data folders are 0700 after start. | Open. Information disclosure in this door, metadata only. |
| T | One household's install, rehearsal or «Volver» changes another household's code on the same Mac. | A household made by «Crear otro hogar» runs from its own finco.app inside its folder, which opens only that folder, and the finco.app in Aplicaciones refuses a folder that holds its own; each household installs a version with its own rehearsal and restore point (`instalador/preparar.sh`, `scripts/lib/hogares-version.mjs`). | Low. |
| D | A downgrade or a replay of an older signed release. | Install refuses an equal or lower version, and the version is inside the signed message (`scripts/lib/actualizar-paquete.mjs`). | Low. |
| R | None found. | Not applicable. | None. |

### Door 6: Files at rest and logs

| Category | Threat | Control that holds (file) | Residual risk |
| --- | --- | --- | --- |
| I | Deleted rows stay readable in restore points and pre-import copies. Fixed in v1.12: pre-import copies are pruned by count, and the delete confirmation says how long copies stay (`scripts/lib/copias-que-caducan.mjs`, `scripts/lib/restauracion-disco.mjs`, `RETENCION_RESTAURACION`). | Thirty copies of each kind, pruned when the next copy is made. | Medium for the thirty copies. Retention is by count, not by time. |
| T | The write-lock folder is shared with other accounts. | Writes take a lock per household resource (`scripts/lib/candado-escritura.mjs`). | Open. Tampering and denial of service in this door, through another account. Accepted scope. |
| I | Request and system logs are readable by other accounts. | Log lines carry no amounts, tokens or account numbers (`scripts/lib/salud.mjs`, `scripts/self-audit.mjs`). | Open. Information disclosure in this door, usage patterns only, to another account. Accepted scope. |
| I | Exports and command output are readable by other accounts. | Ledger and session files are 0600 in 0700 folders (`scripts/lib/permisos-hogar.mjs`, `scripts/lib/sesiones-disco.mjs`). | Open. Information disclosure in this door, to another account that can enter the folder. Accepted scope. |
| I | Session values and keys are stored in the clear. | Only hashes are stored, in 0600 files, read with no-follow flags (`scripts/lib/sesiones-disco.mjs`). | Low. |
| I | The ledger's journal files are readable. | The ledger and its sidecars are 0600 (`scripts/lib/permisos-hogar.mjs`). | Low. |
| I | A new shared book's people wait on disk between the window and the Terminal. | The request is 0600 in a 0700 private temporary folder, removed once the Terminal reads it or when the Terminal does not open (`scripts/lib/hogar-nuevo.mjs`). | Low. If the Terminal opens but never runs it, the names stay in the account's temporary folder until it is cleaned. |
| D | A full disk halts a write in progress. | The upload judge keeps 256 MiB free (`scripts/lib/recepcion-pdf.mjs`). | Open. Denial of service in this door, for writes that do not check free space. |
| E | None found in this door. | Not applicable. | None. |
| R | None found. | Not applicable. | None. |

## Open findings

Open findings appear in each door's table with their STRIDE category and residual risk, and none is described by
mechanism here. When a release carries a fix, its notes say so, and this document then describes that finding and
its control.

## Checked against

This document was written against the code at release v1.12. Each control named here was checked by reading the file
it names. The Mac facts come from the macOS checks described above; any Mac behavior not measured is treated as open.
