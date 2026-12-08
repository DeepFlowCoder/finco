#!/bin/sh
# descargas — qué meses faltan bajar de cada tarjeta y cuenta, cuándo se espera el próximo
# estado, y qué ya está VENCIDO (el corte pasó hace ≥ 7 días y sigue sin bajar).
#
# Uso (una línea, sin variables):
#   sh ops/descargas.sh                 ← la vista en la terminal
#   sh ops/descargas.sh pagina          ← la misma vista, para leerla del teléfono
#   sh ops/descargas.sh --hoy 2026-09-15  ← mirar la vista como si hoy fuera ese día
#   sh ops/descargas.sh --gracia 14     ← aflojar/apretar el margen de gracia (default 7)
#
# POR QUÉ EXISTE. La cobertura documental ya sabía QUÉ meses faltan (`sh ops/cargar.sh`) y el
# calendario ya sabía CUÁNDO corta cada tarjeta (`node scripts/calendario-pagos.mjs`). Lo que
# faltaba era verlas JUNTAS, más la señal que ninguna daba: qué está VENCIDO. Acá no se calcula
# nada nuevo — se junta el mapa que ya existe con el corte que ya existe, y se marca lo vencido.
#
# SÓLO LECTURA. No mueve archivos, no ingiere, no escribe en el ledger. Lo único que escribe es
# `output/descargas.html` (gitignored) en el modo `pagina`, y lleva adentro lo mismo que la
# terminal ya imprime: cuenta, mes, fecha, día de corte y conteos. Ni un monto, ni un número de
# cuenta, ni una fila de ningún documento.
#
# UNA CUENTA SIN DÍA DE CORTE SE DICE Y NO SE LE PREDICE FECHA. Las cuentas de débito
# (captación, corriente) no tienen `tarjeta.corte`, y el nombre de archivo de Santander trae la
# fecha de DESCARGA, no el corte. Adivinar ahí es un verde falso; esta vista prefiere decir
# "no establecido".

set -eu

[ -f scripts/descargas.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

# FC_RAIZ / FC_DB — existen para los TESTS, que corren este guion entero contra un árbol
# SINTÉTICO y una db de /tmp. Vacíos = el repo y su ledger, que es lo que pasa siempre que el
# capitán lo corre. Misma convención que `ops/cargar.sh`.
mapa() {
  if [ -n "${FC_RAIZ:-}" ] && [ -n "${FC_DB:-}" ]; then node scripts/descargas.mjs "$@" --raiz "$FC_RAIZ" --db "$FC_DB"
  elif [ -n "${FC_RAIZ:-}" ]; then node scripts/descargas.mjs "$@" --raiz "$FC_RAIZ"
  elif [ -n "${FC_DB:-}" ]; then node scripts/descargas.mjs "$@" --db "$FC_DB"
  else node scripts/descargas.mjs "$@"; fi
}

case "${1:-}" in
  pagina)
    shift
    mapa pagina --abrir "$@"
    exit $? ;;

  -h|--help|ayuda)
    sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
    exit 0 ;;
esac

mapa "$@"
exit $?
