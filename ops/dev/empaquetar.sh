#!/usr/bin/env bash
# ops/dev/empaquetar.sh — arma finco.dmg, el instalador de finco para otra Mac (FIC-149, pieza instalador).
#
# One dmg PER CHIP (arm64 and x86_64) with finco.app inside and a shortcut to Applications to drag it onto.
# The app carries EVERYTHING the person would otherwise install with Homebrew: the prebuilt Swift window,
# official Node, pdftotext/pdftoppm/pdfinfo, tesseract with Spanish and the prebuilt Vision reader, plus
# finco's code (only what scripts/lib/instalador-lista.mjs lists: no tests, receipts, specs or developer
# tools). Ad hoc signed and not notarized, so the first launch asks for "Open Anyway" (instalador/LEEME.md).
# Resources/licenses carries the license text of each third-party component and NOTICES.txt with the
# address of its source code (collect-licenses.mjs); without them it refuses.
#
# El programa NO toca data/, config/ ni output/: sólo lee archivos que git sigue (`git ls-files`).
#
# CADA CHIP NECESITA SUS PROGRAMAS de Homebrew de ese chip (`--origen`): Homebrew ya no publica
# botellas de poppler ni de tesseract para Intel, así que un dmg x86_64 se arma desde un prefijo de
# Homebrew x86_64 (una Mac Intel o /usr/local bajo Rosetta con los programas compilados). Sin él, se
# niega: nunca empaqueta binarios de otro chip.
#
# THE READERS ARE PINNED: what this copies from Homebrew must be what ops/dev/lectores-fijados.json records (formula
# versions and the SHA-256 of every file), or it stops naming each difference and leaves the matching pin in
# <salida>/lectores-fijados.json for a reviewed commit. --proponer-lectores makes the same copies (Node's download
# included), then rewrites the tracked pin from this Mac's Homebrew and writes no dmg (ops/dev/lectores-fijados.mjs).
#
# Uso:
#   bash ops/dev/empaquetar.sh --salida <carpeta> [--chip arm64|x86_64] [--version vX.Y] [--origen <prefijo>]
#   bash ops/dev/empaquetar.sh --proponer-lectores [--chip arm64|x86_64] [--origen <prefijo>]
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$RAIZ"

SALIDA="" CHIP="$(uname -m)" VERSION="" ORIGEN="" NODE_VERSION="" PROPONER=""
while [ $# -gt 0 ]; do
  case "$1" in
    --salida) SALIDA="${2:?}"; shift 2 ;;
    --chip) CHIP="${2:?}"; shift 2 ;;
    --version) VERSION="${2:?}"; shift 2 ;;
    --origen) ORIGEN="${2:?}"; shift 2 ;;
    --node) NODE_VERSION="${2:?}"; shift 2 ;;
    --proponer-lectores) PROPONER=1; shift ;;
    *) echo "argumento no reconocido: $1" >&2; echo "uso: bash ops/dev/empaquetar.sh --salida <carpeta> [--chip arm64|x86_64] [--version vX.Y] [--origen <prefijo>] [--node 26.x.y] | --proponer-lectores [--chip arm64|x86_64] [--origen <prefijo>]" >&2; exit 2 ;;
  esac
done
[ -n "$SALIDA" ] || [ -n "$PROPONER" ] || { echo "falta --salida <carpeta>" >&2; exit 2; }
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
# copies.txt records which real Homebrew file each copy comes from: its licenses follow from that.
COPIES="$TMP/copies.txt"
for p in pdftotext pdftoppm pdfinfo tesseract; do
  real="$(readlink -f "$ORIGEN/bin/$p")"; cp "$real" "$RES/bin/$p"; printf 'bin/%s\t%s\n' "$p" "$real" >> "$COPIES"
done
# El lector de Vision, compilado desde el MISMO fuente que usa el código (scripts/lib/vision-ocr.swift).
swiftc -O -target "$CHIP-apple-macos12.0" scripts/lib/vision-ocr.swift -o "$RES/bin/vision-ocr"
cp instalador/git.sh "$RES/bin/git"
cp instalador/tailscale.sh "$RES/bin/tailscale"
chmod 755 "$RES"/bin/*
node ops/dev/empaquetar-dylibs.mjs --origen "$ORIGEN" --bin "$RES/bin" --lib "$RES/lib" --chip "$CHIP" --copies "$COPIES"
# tesseract con español: el mismo tessdata que lee el desarrollo (spa + eng + osd y las configs, entre
# ellas `tsv`, que el lector pide).
TESS="$ORIGEN/share/tessdata"
for t in spa eng osd; do
  real="$(readlink -f "$TESS/$t.traineddata")"; cp "$real" "$RES/tessdata/"; printf 'tessdata/%s\t%s\n' "$t.traineddata" "$real" >> "$COPIES"
done
# configs/ and tessconfigs/ are folders of links, one per file: each file is recorded with its keg.
cp -RL "$TESS/configs" "$TESS/tessconfigs" "$RES/tessdata/"
(cd "$TESS" && find -L configs tessconfigs -type f) | while read -r f; do
  printf 'tessdata/%s\t%s\n' "$f" "$(readlink -f "$TESS/$f")" >> "$COPIES"
done
if [ -n "$PROPONER" ]; then
  node ops/dev/pin-readers.mjs propose --copies "$COPIES" --prefix "$ORIGEN" --chip "$CHIP"
  exit 0
fi
node ops/dev/pin-readers.mjs check --copies "$COPIES" --prefix "$ORIGEN" --chip "$CHIP" --proposal "$SALIDA/lectores-fijados.json"
node ops/dev/collect-licenses.mjs --prefix "$ORIGEN" --copies "$COPIES" --node "$(dirname "$(dirname "$NODE_BIN")")" \
  --version "$VERSION" --chip "$CHIP" --out "$RES/licenses"

# ── el código de finco ──────────────────────────────────────────────────────────────────
node scripts/lib/instalador-lista.mjs > "$TMP/lista.txt"
tar -cf - -T "$TMP/lista.txt" | tar -xf - -C "$RES/codigo"
printf '%s-%s\n' "$VERSION" "$COMMIT" > "$RES/version"
# El commit COMPLETO: el registro de versión (data/version-instalada.json) lo exige y la actualización lo compara con el de la versión publicada.
git rev-parse HEAD > "$RES/commit"
# The folder the app copies its code to has no git: this manifest lets the phone door prove there that it runs
# the tagged version, file by file (scripts/lib/app-code-manifest.mjs).
node ops/dev/code-manifest.mjs write --codigo "$RES/codigo" --version "$VERSION" > "$RES/code-manifest.json"
cp instalador/preparar.sh instalador/fonts.conf "$RES/"

# ── la ventana, sus programas, el icono y el Info.plist ────────────────────────────────
swiftc -O -swift-version 5 -target "$CHIP-apple-macos12.0" scripts/ventana-mac/*.swift -o "$CONT/MacOS/finco"
for p in servidor apagar ofertas cambiar reinstalar datos; do cp "instalador/$p.sh" "$RES/programas/$p"; done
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
