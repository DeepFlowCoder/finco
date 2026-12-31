#!/bin/sh
# «hogares» de finco.app: la ventana pregunta con qué finco.app y en qué carpeta se abre otro hogar de esta Mac, y pone en
# los demás hogares la versión que acaba de poner en el suyo, uno por uno. Sin otra forma de llamarlo: lo demás se niega.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
carpeta_valida || exit 1
[ -f "$USO/scripts/hogares.mjs" ] || { echo "hogares: [hogares-sin-programa] este hogar todavía no conoce a los demás." >&2; exit 1; }
cd "$USO" || exit 1
[ $# -eq 2 ] || exit 2
case "$1" in
  destino) case "$2" in [1-9]) exec "$RES/bin/node" "$USO/scripts/hogares.mjs" destino "$2" ;; esac ;;
  actualizar) case "$2" in v[0-9]*) exec "$RES/bin/node" "$USO/scripts/hogares.mjs" actualizar "$2" ;; esac ;;
esac
exit 2
