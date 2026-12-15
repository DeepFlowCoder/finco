#!/bin/sh
# sondeo-transferencias — ¿el estado imprime A DÓNDE fue cada transferencia?
#
# Uso (una línea, sin variables):
#   sh ops/dev/sondeo-transferencias.sh                ← qué carpetas hay
#   sh ops/dev/sondeo-transferencias.sh <carpeta>      ← el sondeo
#   sh ops/dev/sondeo-transferencias.sh ayuda          ← esto
#
#   <carpeta> es la ruta bajo data/estados_cuenta, p. ej.
#   _cuentas/santander/captacion
#
# QUÉ CONTESTA. Cuántas transferencias de SALIDA traen renglones
# DEBAJO (sin fecha ni importe, los que la ingesta tira) y cuántos
# de esos renglones nombran un banco, una cuenta, un beneficiario o
# un concepto. Al lado, el mismo conteo para los demás movimientos
# (el CONTROL). Esa salida decide D4 (recibo 0325).
#
# La salida es SÓLO CONTEOS y formas: se le puede pasar al agente.

# POR QUÉ EXISTE. La invocación real no entra en ~56 columnas: pegada a mano se parte en dos.
# Mismo motivo y misma doctrina que `ops/dev/sondeo.sh`.
#
# ESTE GUION NO ARREGLA NADA, Y EL DE ABAJO TAMPOCO. No ingiere, no escribe en el ledger, no mueve
# un archivo, no abre una base de datos, no toca el lector ni una categoría. Lee PDFs y cuenta.
#
# LA SALIDA ES LEAK-SAFE POR CONSTRUCCIÓN: conteos y MÁSCARAS de renglón sobre un vocabulario
# cerrado (`a la cuenta #`, `al cliente ·`). No puede salir un importe, una descripción, un nombre,
# una cuenta ni el nombre de un archivo: cada estado se rotula con su PERIODO.
#
# EL CAMINO (capa de texto vs OCR) SE MIDE sobre los archivos, igual que en `ops/dev/sondeo.sh`.
# Una carpeta MIXTA se rechaza: dos lecturas distintas sumadas en un agregado no son un número.

set -eu

# FC_RAIZ — existe para los TESTS, que corren este guion entero contra un árbol SINTÉTICO.
# Vacío = el repo, que es lo que pasa siempre que el capitán lo corre.
[ -f scripts/sondeo-transferencias.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

case "${1:-}" in
  -h|--help|ayuda)
    sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 0 ;;
esac

# Read-only (`consultar`): a probe never finishes a household migration, and help needs no household at all.
RAIZ="$(FC_HOGAR_RAIZ="${FC_RAIZ:-}" node scripts/hogar-unidad.mjs consultar data/estados_cuenta)" || exit 2
[ -d "$RAIZ" ] || { echo "no encuentro $RAIZ — corre esto desde la raíz del repo" >&2; exit 2; }

# ── sin argumento: qué carpetas hay ──────────────────────────────────────────
# Se listan las de cuentas (`_cuentas/…`) que TIENEN PDFs. Quién es sondeable lo decide
# `resolverPerfil` dentro del CLI: otra carpeta se rechaza NOMBRADA, no se esconde acá.
if [ -z "${1:-}" ]; then
  echo "carpetas de cuentas con estados:"
  find "$RAIZ" -type f -name '*.pdf' -path '*/_cuentas/*' -exec dirname {} \; \
    | sed "s|^$RAIZ/||" | sort -u | sed 's/^/  /'
  echo
  echo "  sh ops/dev/sondeo-transferencias.sh <carpeta>"
  exit 0
fi

CARPETA="$1"
shift
DIR="$RAIZ/$CARPETA"
[ -d "$DIR" ] || { echo "no existe: $DIR" >&2; exit 2; }

# ── el camino, MEDIDO sobre los archivos (no declarado) ──────────────────────
CON=0
SIN=0
for f in "$DIR"/*.pdf; do
  [ -e "$f" ] || { echo "no hay PDFs en $DIR" >&2; exit 1; }
  L=$(pdftotext "$f" - 2>/dev/null | tr -d '[:space:]' | wc -c | tr -d ' ')
  if [ "$L" -gt 200 ]; then CON=$((CON + 1)); else SIN=$((SIN + 1)); fi
done

if [ "$CON" -gt 0 ] && [ "$SIN" -gt 0 ]; then
  echo "RECHAZADO — [carpeta-mixta] $CON con texto y $SIN de imagen." >&2
  echo "  Dos lecturas distintas no se suman: corre cada grupo" >&2
  echo "  aparte con el CLI y --file (--ocr sólo en el de imagen)." >&2
  exit 2
fi

if [ "$SIN" -gt 0 ]; then
  MODO="--ocr"
  echo "camino: OCR ($SIN PDF(s) de imagen)."
else
  MODO=""
  echo "camino: CAPA DE TEXTO ($CON PDF(s) con texto)."
fi
echo

# shellcheck disable=SC2086
exec node scripts/sondeo-transferencias.mjs --dir "$DIR" --institucion "$CARPETA" $MODO "$@"
