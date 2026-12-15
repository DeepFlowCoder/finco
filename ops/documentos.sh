#!/bin/sh
# documentos — pólizas y contratos al registro, con líneas que entran en tu terminal
# (SPEC-finanzas§documentos-2; PR 3 de §documentos-PR).
#
# Uso (una línea, sin variables; todas caben en 40 columnas):
#   sh ops/documentos.sh             ← qué hay y qué sigue (no escribe)
#   sh ops/documentos.sh ordenar     ← bandeja → carpeta → registro
#   sh ops/documentos.sh registrar   ← lo que ya pusiste en su carpeta
#   sh ops/documentos.sh retirar 3   ← saca el #3 del registro
#   sh ops/documentos.sh vencidos    ← qué venció, por sujeto
#   sh ops/documentos.sh leer 3      ← lee el #3 (campo por campo)
#   sh ops/documentos.sh leer 3 ocr  ← ídem, si es un escaneo
#
# EL TRATO: tirá los PDF en `data/documentos/_bandeja/` sin renombrar. `ordenar` te PROPONE el
# tipo de cada uno por lo que dice el papel y te pregunta; si confirmás tipo y de qué seguro,
# préstamo, renta, tarjeta o ingreso es, lo mueve a su carpeta y lo registra. Lo que no clasifica
# con certeza se queda en la bandeja y te dice por qué.
#
# LOS NOMBRES DE ARCHIVO salen SÓLO en tu pantalla (`/dev/tty`): pueden llevar un folio. Por eso
# `ordenar` y `registrar` no corren sin terminal. `leer` tampoco: el VALOR de cada campo lo ves en
# tu pantalla y contestás acá; escribe por `set-*` y `verificar marcar`, como si lo teclearas. Este guion no decide nada: arma la línea larga
# y la corre; quién entra lo decide `scripts/documentos.mjs`.
#
# FC_RAIZ / FC_DB / FC_STORE existen para el FALSADOR (`tests/herramientas/falsar-documentos.sh`):
# apuntan el árbol, el libro y el store a copias de descarte. Sin ellas, todo es lo real.

set -eu

RAIZ_REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$RAIZ_REPO"

ARBOL="${FC_RAIZ:-.}/data/documentos"
[ -n "${FC_RAIZ:-}" ] || ARBOL="$(node scripts/hogar-unidad.mjs ruta data/documentos)"
CLI=scripts/documentos.mjs

correr() { # correr <sub> [args…] — el par --db/--store viaja junto o no viaja
  if [ -n "${FC_DB:-}" ] && [ -n "${FC_STORE:-}" ]; then
    node "$CLI" "$@" --raiz "$ARBOL" --db "$FC_DB" --store "$FC_STORE"
  elif [ -n "${FC_DB:-}" ] || [ -n "${FC_STORE:-}" ]; then
    echo "documentos: FC_DB y FC_STORE viajan juntos (pasa los dos o ninguno)" >&2
    exit 2
  else
    node "$CLI" "$@" --raiz "$ARBOL"
  fi
}

# `--store` sólo lo acepta quien escribe el MODELO (`ordenar` da de alta un seguro, `leer` escribe
# por `set-*`); el resto lee o escribe sólo el registro, así que va sin él.
correr_sin_store() {
  if [ -n "${FC_DB:-}" ]; then node "$CLI" "$@" --db "$FC_DB"
  else node "$CLI" "$@"; fi
}

case "${1:-}" in
  "") correr_sin_store plan --raiz "$ARBOL" ;;
  ordenar) correr ordenar ;;
  registrar) correr_sin_store registrar --raiz "$ARBOL" ;;
  retirar)
    [ -n "${2:-}" ] || { echo "uso: sh ops/documentos.sh retirar <#>" >&2; exit 2; }
    correr_sin_store retirar "$2" ;;
  vencidos) correr_sin_store vencidos ;;
  leer)
    [ -n "${2:-}" ] || { echo "uso: sh ops/documentos.sh leer <#> [ocr] [dpi N]" >&2; exit 2; }
    N=$2; shift 2
    EXTRA=""
    while [ $# -gt 0 ]; do
      case "$1" in
        ocr) EXTRA="$EXTRA --ocr"; shift ;;
        dpi) [ -n "${2:-}" ] || { echo "uso: … dpi <N>" >&2; exit 2; }; EXTRA="$EXTRA --dpi $2"; shift 2 ;;
        *) echo "documentos leer: no entiendo '$1' (ocr | dpi N)" >&2; exit 2 ;;
      esac
    done
    # shellcheck disable=SC2086 — EXTRA son banderas fijas de este guion, sin espacios adentro
    correr leer "$N" $EXTRA ;;
  *)
    echo "uso:" >&2
    echo "  sh ops/documentos.sh" >&2
    echo "  sh ops/documentos.sh ordenar" >&2
    echo "  sh ops/documentos.sh registrar" >&2
    echo "  sh ops/documentos.sh retirar <#>" >&2
    echo "  sh ops/documentos.sh vencidos" >&2
    echo "  sh ops/documentos.sh leer <#> [ocr]" >&2
    exit 2 ;;
esac
