#!/usr/bin/env bash
# ops/actividad.sh — actualiza la foto provisional del gasto intra-mes.
#
# Uso:
#   sh ops/actividad.sh <export.csv>
#   sh ops/actividad.sh rellenar [ya]
#
# La ruta no es un monto. Cuenta lo posterior al último corte ingerido de cada tarjeta hasta hoy.
# Cada tarjeta del export se ATA sola a su carpeta: por las terminaciones que imprimen los estados
# ya ingeridos y, si no, por el historial del export contra los movimientos ingeridos. El mapa
# {"cuentas": {"<valor>": "<carpeta>"}} de la allowlist, si existe, GANA. Una tarjeta que no se
# puede atar a una sola carpeta niega la carga.
#
# `rellenar` relee en sólo lectura los PDF de los estados YA ingeridos y dice, por carpeta, cuántas
# titulares y adicionales imprimen (dry-run); `rellenar ya` las guarda en el libro (sólo la
# terminación). Se corre una vez; los estados nuevos la guardan solos al ingerirse.
#
# Para pruebas sintéticas se inyectan FC_HOY, FC_DB, FC_RAIZ, FC_INSTITUCION y FC_ALLOWLIST;
# FC_INSTITUCION sólo ata un export de UNA tarjeta que nada más ató. Imprime sólo carpetas y conteos.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"

if [ "${1:-}" = "rellenar" ]; then
  ESCRIBIR=""
  case "${2:-}" in
    "") ;;
    ya) ESCRIBIR="--escribir" ;;
    *) echo "uso: sh ops/actividad.sh rellenar [ya]" >&2; exit 2 ;;
  esac
  exec node scripts/terminaciones-estados.mjs \
    --db "$DB" \
    --raiz "${FC_RAIZ:-$(node scripts/hogar-unidad.mjs ruta data/estados_cuenta)}" \
    $ESCRIBIR
fi

if [ "$#" -ne 1 ]; then
  echo "uso: sh ops/actividad.sh <export.csv> | rellenar [ya]" >&2
  exit 2
fi

HOY="${FC_HOY:-$(date +%F)}"
ALLOWLIST="${FC_ALLOWLIST:-$(node scripts/hogar-unidad.mjs ruta config/oraculo-cuentas.json)}"
INSTITUCION=()
if [ -n "${FC_INSTITUCION:-}" ]; then INSTITUCION=(--institucion "$FC_INSTITUCION"); fi

exec node scripts/actividad-provisional.mjs \
  --file "$1" \
  "${INSTITUCION[@]+"${INSTITUCION[@]}"}" \
  --hoy "$HOY" \
  --db "$DB" \
  --allowlist "$ALLOWLIST"
