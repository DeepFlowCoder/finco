#!/bin/sh
# «apagar» de finco.app: cierra el servidor sólo si el puerto lo tiene finco.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/ops/app.sh" ] || exit 0
ESTADO="$(bash "$USO/ops/app.sh" estado 2>/dev/null)"
# A port that could not be asked about is not a closed app: success here would tell the window it can go on.
case "$ESTADO" in
  ENCENDIDA*) exec bash "$USO/ops/app.sh" cerrar ;;
  "NO COMPROBADO"*) exit 1 ;;
esac
exit 0
