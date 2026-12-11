#!/usr/bin/env bash
# ops/dev/empaquetar.sh — arma finco.dmg, el instalador de finco para otra Mac (FIC-149, pieza instalador).
#
# Un dmg POR CHIP (arm64 y x86_64) con finco.app dentro y un acceso a Aplicaciones para arrastrarla.
# La app lleva TODO lo que la persona necesitaría instalar con Homebrew: la ventana Swift ya compilada,
# Node oficial, pdftotext/pdftoppm/pdfinfo, tesseract con español y el lector de Vision ya compilado, más
# el código de finco (sólo lo que lista scripts/lib/instalador-lista.mjs: sin pruebas, recibos, specs ni
# herramientas de desarrollo). Firmada ad hoc; sin notarizar, así que la primera vez pide «Abrir de todos
# modos» (instalador/LEEME.md). Lleva en Resources/licencias el texto de licencia de cada componente de
# terceros y AVISOS.txt con la dirección de su código fuente (empaquetar-licencias.mjs); sin ellos se niega.
#
# El programa NO toca data/, config/ ni output/: sólo lee archivos que git sigue (`git ls-files`).
#
# CADA CHIP NECESITA SUS PROGRAMAS de Homebrew de ese chip (`--origen`): Homebrew ya no publica
# botellas de poppler ni de tesseract para Intel, así que un dmg x86_64 se arma desde un prefijo de
# Homebrew x86_64 (una Mac Intel o /usr/local bajo Rosetta con los programas compilados). Sin él, se
# niega: nunca empaqueta binarios de otro chip.
#
# Uso:
#   bash ops/dev/empaquetar.sh --salida <carpeta> [--chip arm64|x86_64] [--version vX.Y] [--origen <prefijo>]
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$RAIZ"

SALIDA="" CHIP="$(uname -m)" VERSION="" ORIGEN="" NODE_VERSION=""
while [ $# -gt 0 ]; do
  case "$1" in
    --salida) SALIDA="${2:?}"; shift 2 ;;
    --chip) CHIP="${2:?}"; shift 2 ;;
    --version) VERSION="${2:?}"; shift 2 ;;
    --origen) ORIGEN="${2:?}"; shift 2 ;;
    --node) NODE_VERSION="${2:?}"; shift 2 ;;
    *) echo "argumento no reconocido: $1" >&2; echo "uso: bash ops/dev/empaquetar.sh --salida <carpeta> [--chip arm64|x86_64] [--version vX.Y] [--origen <prefijo>] [--node 26.x.y]" >&2; exit 2 ;;
  esac
done
[ -n "$SALIDA" ] || { echo "falta --salida <carpeta>" >&2; exit 2; }
case "$CHIP" in arm64) NODE_CHIP=arm64 ;; x86_64) NODE_CHIP=x64 ;; *) echo "chip no reconocido: $CHIP (arm64 o x86_64)" >&2; exit 2 ;; esac
if [ -z "$ORIGEN" ]; then
  if [ "$CHIP" = arm64 ]; then ORIGEN="/opt/homebrew"; else ORIGEN="/usr/local"; fi
fi
[ -x "$ORIGEN/bin/pdftotext" ] && [ -x "$ORIGEN/bin/tesseract" ] || { echo "no encuentro pdftotext y tesseract en $ORIGEN/bin (--origen)" >&2; exit 1; }
if ! lipo -archs "$(readlink -f "$ORIGEN/bin/pdftotext")" | grep -qw "$CHIP"; then
  echo "los programas de $ORIGEN no son $CHIP: no los empaqueto." >&2; exit 1
fi
if [ -z "$VERSION" ]; then VERSION="$(git describe --tags --abbrev=0 2>/dev/null || echo v0.0)"; fi
case "$VERSION" in v[0-9]*.[0-9]*) ;; *) echo "la versión debe verse como v1.3: $VERSION" >&2; exit 2 ;; esac
COMMIT="$(git rev-parse --short HEAD)"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/finco-empaquetar.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
APP="$TMP/dmg/finco.app"
CONT="$APP/Contents"
RES="$CONT/Resources"
mkdir -p "$CONT/MacOS" "$RES/programas" "$RES/bin" "$RES/lib" "$RES/codigo" "$RES/tessdata"

# ── Node oficial, con su suma de verificación ───────────────────────────────────────────
read -r NODE_VERSION NODE_BIN < <(node ops/dev/descargar-node.mjs --chip "$NODE_CHIP" --destino "$TMP/node" ${NODE_VERSION:+--version "$NODE_VERSION"})
cp "$NODE_BIN" "$RES/bin/node"

# ── poppler, tesseract y sus bibliotecas ───────────────────────────────────────────────
# copias.txt anota de qué archivo real de Homebrew sale cada copia: de ahí salen sus licencias.
COPIAS="$TMP/copias.txt"
for p in pdftotext pdftoppm pdfinfo tesseract; do
  real="$(readlink -f "$ORIGEN/bin/$p")"; cp "$real" "$RES/bin/$p"; printf 'bin/%s\t%s\n' "$p" "$real" >> "$COPIAS"
done
# El lector de Vision, compilado desde el MISMO fuente que usa el código (scripts/lib/vision-ocr.swift).
swiftc -O -target "$CHIP-apple-macos12.0" scripts/lib/vision-ocr.swift -o "$RES/bin/vision-ocr"
cp instalador/git.sh "$RES/bin/git"
chmod 755 "$RES"/bin/*
node ops/dev/empaquetar-dylibs.mjs --origen "$ORIGEN" --bin "$RES/bin" --lib "$RES/lib" --chip "$CHIP" --copias "$COPIAS"
# tesseract con español: el mismo tessdata que lee el desarrollo (spa + eng + osd y las configs, entre
# ellas `tsv`, que el lector pide).
TESS="$ORIGEN/share/tessdata"
for t in spa eng osd; do
  real="$(readlink -f "$TESS/$t.traineddata")"; cp "$real" "$RES/tessdata/"; printf 'tessdata/%s\t%s\n' "$t.traineddata" "$real" >> "$COPIAS"
done
# configs/ y tessconfigs/ son carpetas de enlaces, uno por archivo: cada archivo se anota con su keg.
cp -RL "$TESS/configs" "$TESS/tessconfigs" "$RES/tessdata/"
(cd "$TESS" && find -L configs tessconfigs -type f) | while read -r f; do
  printf 'tessdata/%s\t%s\n' "$f" "$(readlink -f "$TESS/$f")" >> "$COPIAS"
done
node ops/dev/empaquetar-licencias.mjs --origen "$ORIGEN" --copias "$COPIAS" --node "$(dirname "$(dirname "$NODE_BIN")")" \
  --version "$VERSION" --chip "$CHIP" --salida "$RES/licencias"

# ── el código de finco ──────────────────────────────────────────────────────────────────
node scripts/lib/instalador-lista.mjs > "$TMP/lista.txt"
tar -cf - -T "$TMP/lista.txt" | tar -xf - -C "$RES/codigo"
printf '%s-%s\n' "$VERSION" "$COMMIT" > "$RES/version"
# El commit COMPLETO: el registro de versión (data/version-instalada.json) lo exige y la actualización lo compara con el de la versión publicada.
git rev-parse HEAD > "$RES/commit"
cp instalador/preparar.sh instalador/fonts.conf "$RES/"

# ── la ventana, sus programas, el icono y el Info.plist ────────────────────────────────
swiftc -O -swift-version 5 -target "$CHIP-apple-macos12.0" scripts/ventana-mac/*.swift -o "$CONT/MacOS/finco"
for p in servidor apagar ofertas cambiar reinstalar; do cp "instalador/$p.sh" "$RES/programas/$p"; done
chmod 755 "$CONT"/MacOS/* "$RES"/programas/*
node scripts/icono-finanzas.mjs --salida "$TMP/maestro.png" >/dev/null
SET="$TMP/finco.iconset"; mkdir -p "$SET"
node -e 'import("./scripts/lib/icono-base.mjs").then(({ TAMANOS_ICONSET }) => { for (const [a, l] of TAMANOS_ICONSET) console.log(`${a} ${l}`); });' |
  while read -r A L; do sips -z "$L" "$L" "$TMP/maestro.png" --out "$SET/$A" >/dev/null; done
iconutil -c icns "$SET" -o "$RES/finco.icns"
# El mínimo de macOS lo fija el programa más exigente de lo que lleva el paquete (Node, poppler y tesseract
# traen el suyo): se MIDE de sus cabeceras, no se supone.
MINIMO="$(for f in "$RES"/bin/* "$RES"/lib/*.dylib "$CONT"/MacOS/finco; do
  file "$f" | grep -q Mach-O && otool -l "$f" | awk '/LC_BUILD_VERSION/{b=1} b&&/minos/{print $2; exit}'
done | sort -V | tail -1)"
[ -n "$MINIMO" ] || { echo "no pude medir el macOS mínimo" >&2; exit 1; }
cat > "$CONT/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>finco</string>
  <key>CFBundleDisplayName</key><string>finco</string>
  <key>CFBundleIdentifier</key><string>local.finco.instalable</string>
  <key>CFBundleExecutable</key><string>finco</string>
  <key>CFBundleIconFile</key><string>finco</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleShortVersionString</key><string>${VERSION#v}</string>
  <key>CFBundleVersion</key><string>$COMMIT</string>
  <key>LSMinimumSystemVersion</key><string>$MINIMO</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# ── firma ad hoc: lo de adentro primero, el paquete al final ───────────────────────────
for f in "$RES"/bin/* "$RES"/lib/*.dylib "$CONT"/MacOS/finco; do
  if file "$f" | grep -q "Mach-O"; then codesign --force --sign - "$f"; fi
done
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"

# ── el dmg ──────────────────────────────────────────────────────────────────────────────
sed "s/@MINIMO@/$MINIMO/; s/@CHIP@/$CHIP/" instalador/LEEME.md > "$TMP/dmg/LEEME.txt"
ln -s /Applications "$TMP/dmg/Aplicaciones"
mkdir -p "$SALIDA"
DMG="$SALIDA/finco-${VERSION#v}-$CHIP.dmg"
rm -f "$DMG"
hdiutil create -quiet -volname finco -srcfolder "$TMP/dmg" -format UDZO -ov "$DMG"
echo "LISTO: $DMG ($(du -h "$DMG" | cut -f1); finco.app suelta $(du -sh "$APP" | cut -f1); versión ${VERSION#v}, Node $NODE_VERSION, macOS $MINIMO o más reciente)"
