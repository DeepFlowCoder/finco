#!/bin/sh
# «apagar» de finco.app: cierra el servidor sólo si el puerto lo tiene finco.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/ops/app.sh" ] || exit 0
if bash "$USO/ops/app.sh" estado 2>/dev/null | grep -q "^ENCENDIDA"; then exec bash "$USO/ops/app.sh" cerrar; fi
exit 0
