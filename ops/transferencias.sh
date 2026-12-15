#!/bin/sh
# ops/transferencias.sh — A DÓNDE fue cada transferencia y QUIÉN te pagó (recibos 0327 y 0332).
#
# Uso:
#   sh ops/transferencias.sh rellenar      ← cuántas trae (no escribe)
#   sh ops/transferencias.sh rellenar ya   ← …y guardarlas en el libro
#
# El estado de la cuenta imprime, debajo de cada transferencia, el
# banco, la cuenta, a quién (o, en una entrada SPEI, QUIÉN te pagó) y
# el concepto. Los estados que
# se ingieran de aquí en adelante lo guardan solos; `rellenar` lo lee
# de los estados YA ingeridos, sin re-ingerir nada. Se corre una vez.
#
# Se guarda: el banco, los últimos 4 dígitos de la cuenta, a quién y
# el concepto. NO se guarda la cuenta entera, el RFC ni la clave de
# rastreo. La salida es SÓLO CONTEOS: se le puede pasar al agente.

# POR QUÉ EXISTE. La invocación real no entra en ~56 columnas. Mismo criterio y misma forma que
# `sh ops/actividad.sh rellenar [ya]` (el relleno de las terminaciones, recibo 0269).
#
# NO DECIDE NADA. Arma la invocación de `scripts/transferencias-detalle.mjs`: DRY-RUN por default
# (abre el libro en sólo lectura), `ya` escribe (idempotente: no duplica ni pisa). El camino de
# lectura (capa de texto u OCR) lo mide el CLI por archivo, igual que la ingesta.
#
# FC_DB / FC_RAIZ existen SÓLO para las pruebas (libro y árbol sintéticos). El capitán no los usa.
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"

DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
ESTADOS="${FC_RAIZ:-$(node scripts/hogar-unidad.mjs ruta data/estados_cuenta)}"

case "${1:-}" in
  rellenar)
    case "${2:-}" in
      "") exec node scripts/transferencias-detalle.mjs --db "$DB" --raiz "$ESTADOS" ;;
      ya) exec node scripts/transferencias-detalle.mjs --db "$DB" --raiz "$ESTADOS" --escribir ;;
    esac ;;
  -h|--help|ayuda)
    sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
    exit 0 ;;
esac
echo "uso: sh ops/transferencias.sh rellenar [ya]" >&2
exit 2
