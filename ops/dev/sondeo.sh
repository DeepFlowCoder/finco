#!/bin/sh
# sondeo — las CUATRO MEDICIONES del recibo 0146 §4 sobre una carpeta de tarjetas Santander.
#
# Uso (una línea, sin variables):
#   sh ops/dev/sondeo.sh                   ← qué carpetas hay (no mide nada)
#   sh ops/dev/sondeo.sh santander/likeu   ← las cuatro mediciones de esa carpeta
#   sh ops/dev/sondeo.sh ayuda             ← esto
#
# POR QUÉ EXISTE. La invocación real mide más de 80 caracteres y tu terminal mide ~56: pegada
# a mano se parte en dos y la segunda mitad corre como otro comando. Mismo motivo que
# `ops/cargar.sh`, `ops/descargas.sh` y `ops/dev/senalar-ocr.sh`.
#
# QUÉ CONTESTA (recibo 0146 §4, textual — no son otras cuatro):
#   (a) cuántos renglones de PIE imprime cada estado. El alcance corta en el PRIMERO: si hay
#       dos, las filas de la segunda sección salen como `fuera-del-detalle-cuadrable` y
#       `cargos` queda corto SIN UN SOLO SÍNTOMA.
#   (b) de las filas fechadas con importe que la silueta NO captura, cuántas tienen su importe
#       en la columna que el encabezado llama IMPORTE y un token después.
#   (c) cuántas filas capturadas traen MÁS de dos tokens-fecha (dos renglones fusionados).
#   (d) si hay filas fechadas ARRIBA del primer encabezado del detalle.
#
# ESTE GUION NO ARREGLA NADA, Y EL DE ABAJO TAMPOCO. No ingiere, no escribe en el ledger, no
# mueve un archivo, no abre una base de datos, no toca el perfil ni el cuadre. Lee PDFs y cuenta.
# Hasta que estas cuatro se midan, cualquier cambio a la captura de este perfil es ADIVINAR —
# es la última frase del recibo 0146, y este guion es la puerta para dejar de adivinar.
#
# LA SALIDA ES LEAK-SAFE POR CONSTRUCCIÓN: conteos, posiciones (`p2:7`), coordenadas y FORMAS
# de token. No puede salir un importe, una descripción, un folio, una fecha de fila, un nombre
# ni un RFC — tampoco el nombre de los archivos: cada estado se rotula con su PERIODO. Lo que
# no se puede contestar sin mirar contenido NO se contesta y se dice por qué. Esta salida se
# le puede pasar al agente entera.
#
# EL CAMINO (capa de texto vs OCR) NO SE ELIGE A MANO: se MIDE sobre los archivos, igual que en
# `ops/dev/senalar-ocr.sh`. Una carpeta MIXTA se rechaza en vez de elegir por la mayoría: leer por
# OCR un PDF que trae texto es cambiar una lectura exacta por una aproximada, y hacerlo en
# silencio dejaría conteos de dos lecturas distintas sumados en el mismo agregado.

set -eu

# FC_RAIZ — existe para los TESTS, que corren este guion entero contra un árbol SINTÉTICO.
# Vacío = el repo, que es lo que pasa siempre que el capitán lo corre. Misma convención que
# `ops/cargar.sh` y `ops/descargas.sh`.
[ -f scripts/sondeo-credito.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

# La ayuda va ANTES del chequeo de la carpeta: alguien que todavía no tiene estados bajados es
# exactamente quien la necesita, y hacerle leer «no encuentro data/estados_cuenta» en vez del
# uso es el guion contestando otra pregunta.
case "${1:-}" in
  -h|--help|ayuda)
    sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
    exit 0 ;;
esac

# Read-only (`consultar`): a probe never finishes a household migration, and help needs no household at all.
RAIZ="$(FC_HOGAR_RAIZ="${FC_RAIZ:-}" node scripts/hogar-unidad.mjs consultar data/estados_cuenta)" || exit 2
[ -d "$RAIZ" ] || { echo "no encuentro $RAIZ — corre esto desde la raíz del repo" >&2; exit 2; }

# ── sin argumento: qué carpetas hay ──────────────────────────────────────────
# Se listan las que TIENEN PDFs, y nada más: quién es sondeable lo decide `resolverPerfil`
# dentro del CLI, que es la única resolución de perfil del sistema. Una lista que además
# juzgara sería una segunda copia de esa regla, y la que se quede atrás ofrece la carpeta
# equivocada o esconde la buena.
if [ -z "${1:-}" ]; then
  echo "carpetas con estados (el perfil lo decide el CLI; lo que no sea"
  echo "santander-crédito se rechaza NOMBRADO):"
  find "$RAIZ" -type f -name '*.pdf' -exec dirname {} \; \
    | sed "s|^$RAIZ/||" | sort -u | sed 's/^/  /'
  echo
  echo "  sh ops/dev/sondeo.sh <carpeta>"
  exit 0
fi

CARPETA="$1"
shift
DIR="$RAIZ/$CARPETA"
[ -d "$DIR" ] || { echo "no existe: $DIR" >&2; exit 2; }

# ── el camino, MEDIDO sobre los archivos (no declarado) ──────────────────────
# Mismo criterio que `ops/dev/senalar-ocr.sh` y `checklist.mjs`: si el PDF no entrega texto, es una
# imagen. Acá se miden TODOS porque el sondeo corre sobre la carpeta entera.
CON=0
SIN=0
for f in "$DIR"/*.pdf; do
  [ -e "$f" ] || { echo "no hay PDFs en $DIR" >&2; exit 1; }
  L=$(pdftotext "$f" - 2>/dev/null | tr -d '[:space:]' | wc -c | tr -d ' ')
  if [ "$L" -gt 200 ]; then CON=$((CON + 1)); else SIN=$((SIN + 1)); fi
done

if [ "$CON" -gt 0 ] && [ "$SIN" -gt 0 ]; then
  echo "RECHAZADO — [carpeta-mixta] $CON con capa de texto y $SIN de imagen." >&2
  echo "  Dos lecturas distintas sumadas en un agregado no son un número: corre cada" >&2
  echo "  grupo aparte con --file (y --ocr sólo en el de imagen)." >&2
  exit 2
fi

if [ "$SIN" -gt 0 ]; then
  MODO="--ocr"
  echo "camino: OCR ($SIN PDF(s) de imagen; el perfil declara su resolución)."
else
  MODO=""
  echo "camino: CAPA DE TEXTO ($CON PDF(s) con texto) — leer el texto siempre gana."
fi
echo

# shellcheck disable=SC2086
exec node scripts/sondeo-credito.mjs --dir "$DIR" --institucion "$CARPETA" $MODO "$@"
