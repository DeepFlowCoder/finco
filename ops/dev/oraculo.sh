#!/bin/sh
# oraculo — cruza UN extract canónico clasificado contra el CSV independiente del banco.
#
# Uso (sólo lectura; no abre ni modifica el ledger):
#   sh ops/dev/oraculo.sh \
#     --extract data/regresion/<cuenta>/<periodo>.json \
#     --csv <export-del-banco.csv> \
#     --corte <DD>
#
# La allowlist se lee de `config/oraculo-cuentas.json`. Para probar otra configuración local:
#   sh ops/dev/oraculo.sh ... --allowlist <ruta>
#
# La salida sólo contiene conteos y direcciones del cruce. Nunca imprime montos, fechas de fila,
# descripciones ni valores de cuenta. Exit 0 = verificable; 1 = no-verificable; 2 = uso.

set -eu

[ -f scripts/oraculo-csv.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }
exec node scripts/oraculo-csv.mjs "$@"
