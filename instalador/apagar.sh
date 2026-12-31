#!/bin/sh
# «apagar» de finco.app: cierra el servidor sólo si el puerto lo tiene finco.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/ops/app.sh" ] || exit 0
ESTADO="$(bash "$USO/ops/app.sh" estado 2>/dev/null)"
# Only a recognised, positive answer lets the window go on: finco closed now, nobody listening, or a port that checked as another
# program's. Empty, unreadable or unknown text is not «closed», so the window is told it was not.
case "$ESTADO" in
  ENCENDIDA*) exec bash "$USO/ops/app.sh" cerrar ;;
  apagada*|"OCUPADO POR OTRO"*) exit 0 ;;
esac
exit 1
