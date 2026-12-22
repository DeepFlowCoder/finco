# finco

[What you need to run from source](#what-you-need-to-run-from-source)

Available with the first stable release: [See finco in action](https://deepflowcoder.github.io/finco/) · [Download for Mac and first-open instructions](https://deepflowcoder.github.io/finco/download/)

**finco** helps you manage household finances from bank statements. Your PDFs and ledger stay on your Mac.
If you use the optional CFO, finco sends your question and the totals the CFO consults to Anthropic: exact amounts under invented labels such as «tarjeta A», linked to the Claude account signed in on your Mac. What Anthropic keeps depends on the «Ayudar a mejorar Claude» setting of that account, which finco cannot read; the app states the conditions where you turn the CFO on.

Está hecha para estados de cuenta mexicanos en PDF (perfiles de HSBC, BBVA, Santander y American
Express en `perfiles.json`). Lee el PDF, cuadra los renglones contra los totales que el propio banco
imprime y los guarda en un libro de movimientos SQLite. Sobre ese libro arma el tablero del hogar, el
calendario de pagos, el plan para salir de deudas y los avisos.

> finco es una herramienta personal, no asesoría financiera. Se publica tal cual, sin garantía
> (licencia MIT). Revisa siempre las cifras contra tu estado de cuenta.

## Local data and optional connections

- Todo lo tuyo vive en `data/`, `config/` y `output/` dentro de tu copia. Git ignora esas tres
  carpetas (`.gitignore`), así que no se suben aunque hagas `git push`.
- Once the household has been migrated to a single unit (`sh ops/hogar-unidad.sh migrar`), those three folders live under `hogares/<id>/`; every `data/…` path in these docs means the same file there (phone access, the advisor key and log, restore points and the installed-version record stay in the installation's own `data/`), and `sh ops/hogar-unidad.sh ruta data/estados_cuenta` prints where it is now.
- Este repositorio no trae ningún dato de nadie: las pruebas usan estados de cuenta sintéticos
  (`tests/fixtures/`).
- La app escucha sólo en `127.0.0.1`. El teléfono, los atajos del iPhone y el asesor de Claude Desktop
  vienen apagados hasta que tú los enciendas.
- A privacy detector (`scripts/juzgar-commits.mjs`, built on the same recognizer as `scripts/privacy-gate.mjs`) judges every commit in CI and, once you turn on the hooks from your main
  checkout with `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`, on every commit and push.

## What you need to run from source

- Una Mac (usa Vision para el OCR, launchd y una ventana en Swift). No hay versión para Windows ni
  Linux.
- [Homebrew](https://brew.sh) y, con él: `brew install node poppler tesseract tesseract-lang`
  (finco usa Node 26 o más nuevo, `pdftotext` de poppler y `tesseract` con español).
- Las herramientas de línea de comandos de Apple (`xcode-select --install`), que traen `git` y
  `swiftc`.

## First launch from source

Keep the source clone outside `~/finco`. The installed app replaces code there on first launch and updates.

```sh
git clone https://github.com/DeepFlowCoder/finco.git ~/finco-source
cd ~/finco-source
sh ops/app.sh abrir
```

Sin libro de movimientos, finco crea uno vacío en `data/` y abre en «Tu registro» con una
bienvenida. Si ya hay un libro, no lo toca. `sh ops/app.sh cerrar` apaga la app.

Para cargar estados de cuenta, dejarlos en `data/estados_cuenta/<cuenta>/` y seguir `ops/README.md`
(`sh ops/cargar.sh`).

## Pruebas

```sh
node --test $(node scripts/tandas.mjs rapidas)
node --test $(node scripts/tandas.mjs lentas)
```

Las pruebas no necesitan datos reales ni red. `lentas` necesita `pdftotext` y `tesseract` instalados.

## Cómo se trabaja en este repositorio

Este repositorio es la casa de finco: el trabajo diario, los issues y las versiones suceden aquí, a la
vista de todos. Nació como una copia limpia de un repositorio privado que quedó archivado, así que no
trae su historia ni sus recibos (`receipts/` parte del número donde se quedó el registro de origen).

- **Nunca pegues datos reales** en un issue, un PR ni un commit. Lo medido sobre tus datos se queda en tu
  Mac, en una carpeta que git ignora (ver `AGENTS.md`).
- Para aportar, lee `CONTRIBUTING.md`: un cambio grande empieza con un issue y cada PR abierto cuenta contra
  un tope de 3 por cuenta.
- Un problema de seguridad va por el reporte privado de GitHub (`SECURITY.md`), no en un issue.
- `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`, run in your main checkout, turns on the
  privacy detector on every commit and, on every push to a `finco` repository, the check that the commits descend
  from finco's history. The absolute path covers every worktree of the clone.

## Versions and updates

A version is published when its notes merge: the release rehearses the previous published version installing it and going
back on an invented household, and only then publishes `finco-X.Y-arm64.dmg` (Apple Silicon only, no Intel Mac installer),
its SHA256 hash, its signature (a `.sig` from the author's key, which the app checks before installing) and the notes (in English on the release page; the app shows them in Spanish). In the app, «Novedades» › «Buscar versión nueva» checks GitHub only when you
press it. Installing saves the previous app and a restore point without replacing the household's data. Going back
keeps the current data when the ledger's migrations match the saved point. If they differ, or an interrupted restore
must finish, finco asks a second time before restoring earlier data. See `releases/README.md` for the release process.

There is one update engine: the package engine that installs `finco.app` and goes back from the app. A copy you run
from source (the clone in `~/finco-source`) does not update itself. To change its version by hand:

1. Close the app and any other program that writes to the household data.
2. Back up the household before you change anything. If the file `hogar-actual` exists in the code folder, the
   household is in `hogares/<id>/`, where `<id>` is the name in that file: back up that folder (`data`, `config` and
   `output`). Otherwise back up `data`, `config` and `output` in the code folder. The ledger is inside the household's `data` folder in both cases.
3. Keep a copy of the recording act outside the code folder. Old tags do not carry it (it is not in any tag before
   this change), so take it from a revision that does, such as `origin/main` once this change is merged, in a folder of
   your own: `git fetch origin --tags && git archive origin/main scripts | tar -x -C <that folder>`. The act runs with the
   checkout's own phone gate, so the copy's version does not matter.
4. Check out the approved tag: `git checkout --detach vX.Y`.
5. For the phone to open this copy, record the verified tag from the checkout folder, running the act from that copy:
   `node <that copy>/scripts/version-registrar.mjs vX.Y`. It refuses when the tag is not annotated, HEAD is not that
   tag, or the tree is not clean, and it never installs code. The phone gate it runs is the checkout's own
   (`scripts/lib/hogar-receptor.mjs`).

Old code still cannot write a ledger that a newer version has migrated: the code refuses to open it
(`scripts/lib/guardia-esquema.mjs`). That guard denies writes only; it does not stop an older version from reading
data. Do not open a household with a version that does not know its folder layout (the `hogar-actual` marker above):
keep the backup from step 2 until the new version opens the data.

## License

MIT, held by DeepFlowCoder. See `LICENSE`. The dmg packages also carry Node, poppler (GPL), tesseract and their
libraries, each under its own license: `NOTICE` says which they are and where their source code is.
