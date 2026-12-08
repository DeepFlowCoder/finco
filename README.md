# finco

**finco** es una herramienta para llevar el control de tus finanzas personales a partir de los
estados de cuenta de tus bancos. Corre en tu Mac, guarda todo en un archivo local y no manda tus
datos a ningún servidor.

Está hecha para estados de cuenta mexicanos en PDF (perfiles de HSBC, BBVA, Santander y American
Express en `perfiles.json`). Lee el PDF, cuadra los renglones contra los totales que el propio banco
imprime y los guarda en un libro de movimientos SQLite. Sobre ese libro arma el tablero del hogar, el
calendario de pagos, el plan para salir de deudas y los avisos.

> finco es una herramienta personal, no asesoría financiera. Se publica tal cual, sin garantía
> (licencia MIT). Revisa siempre las cifras contra tu estado de cuenta.

## Tus datos se quedan contigo

- Todo lo tuyo vive en `data/`, `config/` y `output/` dentro de tu copia. Git ignora esas tres
  carpetas (`.gitignore`), así que no se suben aunque hagas `git push`.
- Este repositorio no trae ningún dato de nadie: las pruebas usan estados de cuenta sintéticos
  (`tests/fixtures/`).
- La app escucha sólo en `127.0.0.1`. El teléfono, los atajos del iPhone, el asesor de Claude Desktop
  y el respaldo cifrado vienen apagados hasta que tú los enciendas.
- Hay un detector de privacidad (`scripts/privacy-gate.mjs`) que corre en el CI y, si activas el hook con
  `git config core.hooksPath .githooks`, en cada commit.

## Qué necesitas

- Una Mac (usa Vision para el OCR, launchd y una ventana en Swift). No hay versión para Windows ni
  Linux.
- [Homebrew](https://brew.sh) y, con él: `brew install node poppler tesseract tesseract-lang`
  (finco usa Node 26 o más nuevo, `pdftotext` de poppler y `tesseract` con español).
- Las herramientas de línea de comandos de Apple (`xcode-select --install`), que traen `git` y
  `swiftc`.

## Primer arranque

```sh
git clone https://github.com/DeepFlowCoder/finco.git
cd finco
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

## Cómo se publica este repositorio

Es una copia limpia de un repositorio privado, con una versión por cada etiqueta `vX.Y`. El trabajo
diario sucede fuera de este repositorio, así que aquí no hay historia de commits anterior a cada
versión. Los aportes por issue o pull request se revisan a mano y se llevan al repositorio de
origen.

## Licencia

MIT, a nombre de DeepFlowCoder. Ver `LICENSE`.
