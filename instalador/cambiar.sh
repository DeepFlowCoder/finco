#!/bin/sh
# «cambiar» de finco.app: instalar una versión o volver a la anterior, con el finco.app de ahora. La ventana
# ya apagó el servidor y contesta las confirmaciones (las que terminan en «Escribe sí:») con diálogos.
# Sin otra forma de llamarlo: lo demás se niega.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
carpeta_valida || { echo "version: [version-paquete-ajeno] operación no completada." >&2; exit 1; }
[ -f "$USO/scripts/actualizar-paquete.mjs" ] || { echo "version: [version-fallo] operación no completada." >&2; exit 1; }
cd "$USO" || exit 1
case "$1" in
  # Another household of this Mac gets the version after the window's own (scripts/hogares.mjs): its volume may be closed,
  # and its rehearsal and restore point read its ledger, so it is opened first, with the touch that names it.
  instalar) case "$2" in v[0-9]*) abrir_hogar || { echo "version: [version-hogar-cerrado] operación no completada." >&2; exit 1; }
    FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/actualizar-paquete.mjs" instalar "$2" ;; esac; exit 2 ;;
  volver) [ -z "${2:-}" ] && FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/actualizar-paquete.mjs" volver; exit 2 ;;
esac
exit 2
