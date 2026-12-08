#!/bin/sh
# ops/etiquetas.sh — el atajo del capitán para las ETIQUETAS (recibo 0346): beneficiario
# (para quién fue una compra, hoy «padres») y atribución (quién la hizo: «propia» o «hermano»),
# ORTOGONALES a la categoría. Mismo criterio que `ops/categorias.sh`: NO decide nada; arma la
# invocación y se la pasa a `scripts/etiquetas.mjs`, donde viven los guards.
#
# Las etiquetas son MANUALES y su catálogo es CERRADO: el rol «adicional» de una tarjeta NO
# atribuye nada y el export trae una columna de titular que la ingesta DESCARTA — las filas nacen
# SIN ASIGNAR hasta que vos lo digás acá. Nada de esto mueve la categoría ni la deuda del
# instrumento: los totales que ves filtrados son un subconjunto, y la base se imprime intacta al
# lado.
#
# Uso (una línea por vez, todas caben):
#   sh ops/etiquetas.sh                 (la cola: todas las filas, las de mayor peso primero)
#   sh ops/etiquetas.sh padres          (sólo las marcadas para padres)
#   sh ops/etiquetas.sh hermano         (sólo las atribuidas al hermano)
#   sh ops/etiquetas.sh mias            (sólo las atribuidas a vos)
#   sh ops/etiquetas.sh sin-asignar     (sólo las que aún no tienen etiqueta)
#   sh ops/etiquetas.sh estado          (qué hay, sin preguntar nada)
#   sh ops/etiquetas.sh quitar <hash>   (saca todas las etiquetas de una fila)
#
# En la cola, por fila: p = padres · m = mía · h = hermano · p h = ambas · x = sin asignar ·
# ENTER = saltar · q = salir.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
CLI="$RAIZ/scripts/etiquetas.mjs"
cd "$RAIZ"

case "${1:-}" in
  "")
    exec node "$CLI"
    ;;
  padres)
    exec node "$CLI" --beneficiario padres
    ;;
  hermano)
    exec node "$CLI" --atribucion hermano
    ;;
  mias)
    exec node "$CLI" --atribucion propia
    ;;
  sin-asignar)
    exec node "$CLI" --sin-etiqueta
    ;;
  estado)
    exec node "$CLI" --estado
    ;;
  quitar)
    [ "${2:-}" ] || { echo 'uso: sh ops/etiquetas.sh quitar <linea_hash>' >&2; exit 2; }
    exec node "$CLI" --quitar "$2"
    ;;
  *)
    echo "etiquetas: no conozco '$1'" >&2
    echo "  sh ops/etiquetas.sh [padres|hermano|mias|sin-asignar|estado|quitar <hash>]" >&2
    exit 2
    ;;
esac
