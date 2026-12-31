#!/bin/sh
# «apagar» de finco.app: cierra el servidor sólo si el puerto lo tiene finco.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
# No checker: fine for a first use that could be inspected (nothing was installed there), but an installation that lost its
# ops/app.sh may still have a receiver, and a folder that cannot be traversed says nothing at all: both are not verified.
if [ ! -f "$USO/ops/app.sh" ]; then
  if [ -e "$USO" ]; then
    [ -d "$USO" ] && [ -r "$USO" ] && [ -x "$USO" ] || exit 1
    if [ -e "$USO/scripts" ] || [ -e "$USO/data" ]; then exit 1; fi
  else
    # A link whose target cannot be inspected is absent to -e but is not a first use.
    [ ! -L "$USO" ] || exit 1
    PADRE="$(dirname "$USO")"
    [ -d "$PADRE" ] && [ -x "$PADRE" ] || exit 1
  fi
  exit 0
fi
# A failed status query is unknown even if it printed something.
ESTADO="$(bash "$USO/ops/app.sh" estado 2>/dev/null)" || exit 1
# Only a recognised, positive answer lets the window go on: finco closed now, nobody listening, or a port that checked as another
# program's. Empty, unreadable or unknown text is not «closed», so the window is told it was not.
case "$ESTADO" in
  ENCENDIDA*) exec bash "$USO/ops/app.sh" cerrar ;;
  apagada*|"OCUPADO POR OTRO"*) exit 0 ;;
esac
exit 1
