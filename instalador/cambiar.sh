#!/bin/sh
# «cambiar» de finco.app: instalar una versión o volver a la anterior, con el finco.app de ahora. La ventana
# ya apagó el servidor y contesta las confirmaciones (las que terminan en «Escribe sí:») con diálogos.
# Sin otra forma de llamarlo: lo demás se niega.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/scripts/actualizar-paquete.mjs" ] || { echo "version: [version-fallo] operación no completada." >&2; exit 1; }
cd "$USO" || exit 1
case "$1" in
  instalar) case "$2" in v[0-9]*) FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/actualizar-paquete.mjs" instalar "$2" ;; esac; exit 2 ;;
  volver) [ -z "${2:-}" ] && FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/actualizar-paquete.mjs" volver; exit 2 ;;
esac
exit 2
