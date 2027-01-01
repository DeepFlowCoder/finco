#!/usr/bin/env bash
# ops/dev/empaquetar.sh — arma finco.dmg, el instalador de finco para otra Mac (FIC-149, pieza instalador).
#
# One dmg PER CHIP (arm64 and x86_64) with finco.app inside and a shortcut to Applications to drag it onto.
# The app carries EVERYTHING the person would otherwise install with Homebrew: the prebuilt Swift window,
# official Node, pdftotext/pdftohtml/pdftoppm/pdfinfo, tesseract with Spanish and the prebuilt Vision reader, plus
# finco's code (only what scripts/lib/instalador-lista.mjs lists: no tests, receipts, specs or developer
# tools). Ad hoc signed and not notarized, so the first launch asks for "Open Anyway" (instalador/LEEME.md).
# Resources/licenses carries the license text of each third-party component and NOTICES.txt with the
# address of its source code (collect-licenses.mjs); without them it refuses.
#
# El programa NO toca data/, config/ ni output/: sólo lee archivos que git sigue (`git ls-files`).
#
# THE READERS ARE PINNED: it pours the Homebrew bottles ops/dev/lectores-fijados.json names, each fetched by its digest
# from Homebrew's package registry, into a scratch prefix and copies the readers from there, so they never depend on
# the Homebrew of the Mac that builds (ops/dev/botellas.mjs). What it copies must be what the pin records (formula
# versions, bottles and the SHA-256 of every file), or it stops naming each difference and leaves the matching pin in
# <salida>/lectores-fijados.json for a reviewed commit. --proponer-lectores pours what Homebrew offers today instead and
# makes the same copies (Node's download included), then rewrites the tracked pin and writes no dmg
# (ops/dev/lectores-fijados.mjs).
#
# EACH CHIP NEEDS ITS OWN PROGRAMS: Homebrew no longer publishes poppler or tesseract bottles for Intel, so an x86_64
# dmg is built from an x86_64 Homebrew prefix named with --origen (an Intel Mac, or /usr/local under Rosetta with the
# programs compiled), which it copies from instead of pouring bottles. It never packages another chip's binaries.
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
[ "$CHIP" = arm64 ] || [ -n "$ORIGEN" ] || { echo "an x86_64 dmg needs --origen <an x86_64 Homebrew prefix>: Homebrew builds no Intel bottles" >&2; exit 2; }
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
# The pinned bottles, poured into a prefix of their own; with --origen, that Homebrew prefix as it stands.
BOTELLAS=""
if [ -z "$ORIGEN" ]; then
  # Resolved, because every path copies.txt records is a real path, and on macOS the temporary folder is a link.
  ORIGEN="$(cd "$TMP" && pwd -P)/lectores"
  node ops/dev/pin-readers.mjs pour --chip "$CHIP" --into "$ORIGEN" ${PROPONER:+--current}
  BOTELLAS="$ORIGEN/bottles.json"
fi
[ -x "$ORIGEN/opt/poppler/bin/pdftotext" ] && [ -x "$ORIGEN/opt/tesseract/bin/tesseract" ] || { echo "pdftotext and tesseract are not in $ORIGEN/opt" >&2; exit 1; }
if ! lipo -archs "$(readlink -f "$ORIGEN/opt/poppler/bin/pdftotext")" | grep -qw "$CHIP"; then
  echo "the programs in $ORIGEN are not $CHIP: they are not packaged." >&2; exit 1
fi
# copies.txt records which real Homebrew file each copy comes from: its licenses follow from that.
COPIES="$TMP/copies.txt"
for p in poppler/pdftotext poppler/pdftohtml poppler/pdftoppm poppler/pdfinfo tesseract/tesseract; do
  real="$(readlink -f "$ORIGEN/opt/${p%/*}/bin/${p#*/}")"; cp "$real" "$RES/bin/${p#*/}"; printf 'bin/%s\t%s\n' "${p#*/}" "$real" >> "$COPIES"
done
# El lector de Vision, compilado desde el MISMO fuente que usa el código (scripts/lib/vision-ocr.swift).
swiftc -O -target "$CHIP-apple-macos12.0" scripts/lib/vision-ocr.swift -o "$RES/bin/vision-ocr"
# El ayudante de la llave del chip (Secure Enclave) que abre el volumen del hogar; mismo fuente que usa el código.
swiftc -O -swift-version 5 -target "$CHIP-apple-macos12.0" scripts/lib/llave-chip.swift -o "$RES/bin/llave-chip"
cp instalador/git.sh "$RES/bin/git"
cp instalador/tailscale.sh "$RES/bin/tailscale"
chmod 755 "$RES"/bin/*
node ops/dev/empaquetar-dylibs.mjs --origen "$ORIGEN" --bin "$RES/bin" --lib "$RES/lib" --chip "$CHIP" --copies "$COPIES"
# tesseract with Spanish: the same tessdata development reads (spa + eng + osd and the configs, among them `tsv`,
# which the reader asks for). eng and osd come in tesseract's keg and spa in tesseract-lang's, which Homebrew links
# together into share/tessdata.
for t in tesseract-lang/spa tesseract/eng tesseract/osd; do
  real="$(readlink -f "$ORIGEN/opt/${t%/*}/share/tessdata/${t#*/}.traineddata")"; cp "$real" "$RES/tessdata/"
  printf 'tessdata/%s\t%s\n' "${t#*/}.traineddata" "$real" >> "$COPIES"
done
TESS="$ORIGEN/opt/tesseract/share/tessdata"
# configs/ and tessconfigs/: each file is recorded with its keg.
cp -RL "$TESS/configs" "$TESS/tessconfigs" "$RES/tessdata/"
(cd "$TESS" && find -L configs tessconfigs -type f) | while read -r f; do
  printf 'tessdata/%s\t%s\n' "$f" "$(readlink -f "$TESS/$f")" >> "$COPIES"
done
if [ -n "$PROPONER" ]; then
  node ops/dev/pin-readers.mjs propose --copies "$COPIES" --prefix "$ORIGEN" --chip "$CHIP" ${BOTELLAS:+--bottles "$BOTELLAS"}
  exit 0
fi
node ops/dev/pin-readers.mjs check --copies "$COPIES" --prefix "$ORIGEN" --chip "$CHIP" ${BOTELLAS:+--bottles "$BOTELLAS"} --proposal "$SALIDA/lectores-fijados.json"
# The licenses' SPDX names come from `brew info`, which reads Homebrew's formulas without installing anything.
BREW="$(command -v brew)" || { echo "Homebrew's brew is not on PATH: the licenses of what is packaged need brew info" >&2; exit 1; }
node ops/dev/collect-licenses.mjs --prefix "$ORIGEN" --brew "$BREW" --copies "$COPIES" --node "$(dirname "$(dirname "$NODE_BIN")")" \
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
for p in servidor apagar ofertas cambiar reinstalar datos hogar-nuevo hogares; do cp "instalador/$p.sh" "$RES/programas/$p"; done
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
# No -quiet: on a hosted runner hdiutil failed once with exit 1 and no message, and the log could not say why.
# One retry, after clearing a half-written image, because the failure was a one-off the next run did not repeat.
crear_dmg() { hdiutil create -volname finco -srcfolder "$TMP/dmg" -format UDZO -ov "$DMG"; }
if ! crear_dmg; then
  echo "hdiutil create falló (arriba, su propio error); se reintenta una vez" >&2
  rm -f "$DMG"
  sleep 5
  crear_dmg || { echo "hdiutil create falló otra vez; no se arma el dmg" >&2; exit 1; }
fi
echo "LISTO: $DMG ($(du -h "$DMG" | cut -f1); finco.app suelta $(du -sh "$APP" | cut -f1); versión ${VERSION#v}, Node $NODE_VERSION, macOS $MINIMO o más reciente)"
