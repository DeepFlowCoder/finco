#!/bin/bash
# respaldo-cifrado — D5: respaldo CIFRADO del proyecto a disco externo.
#
# ────────────────────────────────────────────────────────────────────────────
# CÓMO RESTAURAR (esto es lo que importa dentro de dos años):
#   Doble clic en el .dmg  →  te pide la contraseña  →  se monta como un disco.
#   Arrastrás lo que necesites. No hay comandos que recordar.
# ────────────────────────────────────────────────────────────────────────────
#
# Qué respalda y por qué:
#   .git/    211 commits SIN REMOTE — la historia no existe en ningún otro lado
#   data/    ledger, estados de cuenta, data/regresion (gitignored ⇒ sin copia)
#   config/ + el árbol de trabajo completo
#
# Diseño:
#   · Imagen de disco cifrada AES-256, nativa de macOS. Sin instalar nada.
#   · La contraseña sale del Keychain por stdin — nunca por argv, nunca a stdout.
#     No aparece en `ps` ni en el historial.
#   · El ledger se copia con `sqlite3 .backup`, no con `cp`: una copia cruda de un
#     sqlite vivo puede capturar un estado a medias.
#   · La imagen es de SOLO LECTURA y comprimida: un snapshot no se edita por accidente.
#   · Una imagen POR FECHA. Si algo entra mal en septiembre, querés volver a agosto.
#   · VERIFICA montando: sin restore probado, un respaldo es "un número que existe
#     y no se queja".
#   · Deja un MANIFIESTO leak-safe (conteos, shas, commit). Ni un monto.
#
# Uso:
#   ./respaldo-cifrado.sh /Volumes/<TU_DISCO>/finanzas-respaldos
#
# Alta de la contraseña, UNA sola vez (la pide sin eco, no queda en el historial):
#   security add-generic-password -a "$USER" -s finanzas-control-respaldo -T "" -w

set -euo pipefail

PROYECTO="$(cd "$(dirname "$0")/.." && pwd -P)"
SERVICIO="finanzas-control-respaldo"
DESTINO="${1:-}"

clave() { security find-generic-password -s "$SERVICIO" -w; }

# ── guardas de entrada ──────────────────────────────────────────────────────
[[ -n "$DESTINO" ]] || { echo "respaldo: falta el destino. Uso: $0 /Volumes/<disco>/finanzas-respaldos" >&2; exit 2; }
[[ -d "$PROYECTO" ]] || { echo "respaldo: no encuentro $PROYECTO" >&2; exit 2; }
if [[ "$DESTINO" == "$(dirname "$PROYECTO")"* ]]; then
  echo "respaldo: RECHAZADO — el destino está dentro de la carpeta que contiene al proyecto." >&2
  echo "  Un respaldo en el mismo disco que el original no es un respaldo." >&2
  exit 2
fi
mkdir -p "$DESTINO"
[[ -w "$DESTINO" ]] || { echo "respaldo: no puedo escribir en $DESTINO (¿está montado el disco?)" >&2; exit 2; }

for bin in sqlite3 hdiutil rsync shasum security git; do
  command -v "$bin" >/dev/null || { echo "respaldo: falta \`$bin\`" >&2; exit 3; }
done
if ! clave >/dev/null 2>&1; then
  echo "respaldo: no hay contraseña en el Keychain para '$SERVICIO'." >&2
  echo "  Créala con:  security add-generic-password -a \"\$USER\" -s $SERVICIO -T \"\" -w" >&2
  exit 3
fi

FECHA="$(date +%Y-%m-%dT%H%M%S)"
BASE="finanzas-control-$FECHA"
DMG="$DESTINO/$BASE.dmg"
MAN="$DESTINO/$BASE.manifest"
TMP="$(mktemp -d)"
MNT="$TMP/mnt"
limpiar() { hdiutil detach "$MNT" -quiet 2>/dev/null || true; rm -rf "$TMP"; }
trap limpiar EXIT

cd "$PROYECTO"
COMMIT="$(git --no-optional-locks rev-parse HEAD)"
SUCIO="$(git --no-optional-locks status --porcelain | grep -vc fuse_hidden || true)"

# A backup never moves the household: with a migration half done, finish it first (sh ops/hogar-unidad.sh recuperar).
[ ! -e "$PROYECTO/hogar-migracion.json" ] || { echo "respaldo: una migración del hogar quedó a medias: termínala con sh ops/hogar-unidad.sh recuperar y repite." >&2; exit 1; }
PUNTERO_ANTES="$(cat "$PROYECTO/hogar-actual" 2>/dev/null || true)"
# The ledger directory is fixed HERE, read-only, and kept until the snapshot: `ruta` would finish a migration that started meanwhile.
LIBROS="$(node scripts/hogar-unidad.mjs consultar data/base_datos)" || { echo "respaldo: no se encuentra el libro del hogar: no se respalda." >&2; exit 1; }
case "$LIBROS" in "$PROYECTO"/*) LIBROS_REL="${LIBROS#"$PROYECTO"/}" ;; *) LIBROS_REL="$LIBROS" ;; esac
echo "▸ armando la copia (excluye node_modules, worktrees y basura del puente)…"
STAGE="$TMP/finanzas-control"
mkdir -p "$STAGE"
rsync -a \
  --exclude 'node_modules' --exclude '.DS_Store' --exclude '.fuse_hidden*' \
  --exclude '.claude/worktrees' \
  "$PROYECTO/" "$STAGE/"

# The copy must show one layout: a migration that started meanwhile would mix pointer, generation and journal of different moments.
if [ -e "$PROYECTO/hogar-migracion.json" ] || [ "$(cat "$PROYECTO/hogar-actual" 2>/dev/null || true)" != "$PUNTERO_ANTES" ]; then
  echo "respaldo: el hogar cambió de diseño mientras se copiaba: no se respalda; repite cuando termine." >&2; exit 1
fi
# The copy must open to the SAME ledger directory the live household names, not only to some complete household.
[ "$(cd "$STAGE" && node "$PROYECTO/scripts/hogar-unidad.mjs" consultar data/base_datos | sed "s|^$STAGE/||")" = "$LIBROS_REL" ] && [ -d "$STAGE/$LIBROS_REL" ] || { echo "respaldo: el hogar copiado no abre al mismo libro: no se respalda." >&2; exit 1; }
echo "▸ snapshot consistente del ledger…"
mkdir -p "$STAGE/_ledger-snapshot"
for db in "$LIBROS"/*.sqlite; do
  [[ -e "$db" ]] || continue
  sqlite3 "$db" ".backup '$STAGE/_ledger-snapshot/$(basename "$db")'"
done
VIVO_TX="$(sqlite3 "$LIBROS/ledger.sqlite" 'SELECT COUNT(*) FROM transaccion')"
VIVO_ES="$(sqlite3 "$LIBROS/ledger.sqlite" 'SELECT COUNT(*) FROM estado_cuenta')"

cat > "$STAGE/COMO-RESTAURAR.txt" <<TXT
Respaldo de finanzas-control — $FECHA
commit $COMMIT

PARA RESTAURAR: ya lo hiciste. Estás viendo el contenido montado.
Arrastra la carpeta que necesites a donde la quieras.

El proyecto va en:  $PROYECTO
El ledger vivo es:  $LIBROS_REL/ledger.sqlite (dentro de este respaldo)
_ledger-snapshot/   copia consistente del ledger al momento del respaldo.
                    Si el vivo diera problemas, usa éste.
TXT

echo "▸ creando la imagen cifrada (AES-256)…"
clave | hdiutil create \
  -srcfolder "$STAGE" \
  -volname "finanzas-control $FECHA" \
  -encryption AES-256 -stdinpass \
  -format UDZO \
  -quiet \
  "$DMG"

BYTES="$(stat -f%z "$DMG")"
SHA="$(shasum -a 256 "$DMG" | cut -d' ' -f1)"

# ── VERIFICACIÓN: se monta de verdad y se prueba el ledger ──────────────────
echo "▸ verificando (montar → integrity_check → conteos → git)…"
mkdir -p "$MNT"
clave | hdiutil attach "$DMG" -stdinpass -readonly -nobrowse -mountpoint "$MNT" -quiet

ARCHIVOS="$(find "$MNT" -type f | wc -l | tr -d ' ')"
INTEG="$(sqlite3 "$MNT/_ledger-snapshot/ledger.sqlite" 'PRAGMA integrity_check' 2>&1 | head -1)"
REST_TX="$(sqlite3 "$MNT/_ledger-snapshot/ledger.sqlite" 'SELECT COUNT(*) FROM transaccion')"
REST_ES="$(sqlite3 "$MNT/_ledger-snapshot/ledger.sqlite" 'SELECT COUNT(*) FROM estado_cuenta')"
GIT_OK="$(git --git-dir="$MNT/.git" rev-parse HEAD 2>/dev/null || echo FALLO)"
# The mounted image must hold the ledger directory the restore text names, with the pointer that selects it.
[ -f "$MNT/$LIBROS_REL/ledger.sqlite" ] && [ "$(cat "$MNT/hogar-actual" 2>/dev/null || true)" = "$PUNTERO_ANTES" ] && IMAGEN_OK=1 || IMAGEN_OK=0

hdiutil detach "$MNT" -quiet

OK=1
[[ "$INTEG"   == "ok"      ]] || OK=0
[[ "$REST_TX" == "$VIVO_TX" ]] || OK=0
[[ "$REST_ES" == "$VIVO_ES" ]] || OK=0
[[ "$GIT_OK"  == "$COMMIT"  ]] || OK=0
[[ "$IMAGEN_OK" == 1 ]] || OK=0

# ── manifiesto leak-safe ────────────────────────────────────────────────────
cat > "$MAN" <<EOF
{
  "fecha": "$FECHA",
  "commit": "$COMMIT",
  "arbol_sucio_archivos": $SUCIO,
  "archivo": "$BASE.dmg",
  "bytes": $BYTES,
  "sha256": "$SHA",
  "cifrado": "hdiutil AES-256, imagen UDZO de solo lectura",
  "restaurar": "doble clic en el .dmg, contraseña, se monta como un disco",
  "verificacion": {
    "montado": true,
    "archivos": $ARCHIVOS,
    "integrity_check": "$INTEG",
    "transacciones_vivo": $VIVO_TX,
    "transacciones_restaurado": $REST_TX,
    "estados_vivo": $VIVO_ES,
    "estados_restaurado": $REST_ES,
    "git_head_restaurado": "$GIT_OK",
    "resultado": "$([[ $OK == 1 ]] && echo VERDE || echo ROJO)"
  }
}
EOF

echo
if [[ $OK == 1 ]]; then
  echo "✓ RESPALDO VERDE"
  echo "  $DMG"
  echo "  $(( BYTES / 1024 / 1024 )) MB · sha $(echo "$SHA" | cut -c1-12)…"
  echo "  montado y verificado: $ARCHIVOS archivos · integrity_check=$INTEG"
  echo "                        transacciones $REST_TX/$VIVO_TX · estados $REST_ES/$VIVO_ES"
  echo "                        git HEAD coincide con $(echo "$COMMIT" | cut -c1-7)"
  echo "  manifiesto: $MAN"
  echo
  echo "  Prueba el doble clic una vez, ahora que tienes tiempo."
  exit 0
else
  echo "✗ RESPALDO ROJO — la imagen se escribió pero NO pasó la verificación." >&2
  echo "  integrity_check=$INTEG · tx $REST_TX vs $VIVO_TX · estados $REST_ES vs $VIVO_ES" >&2
  echo "  git HEAD restaurado=$GIT_OK vs $COMMIT" >&2
  echo "  NO lo cuentes como respaldo. Detalle en $MAN" >&2
  exit 1
fi
