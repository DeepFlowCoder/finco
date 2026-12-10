#!/bin/sh
# «ofertas» de finco.app: lo lanza la ventana al abrir (sin red: lo que la última consulta dejó) y al elegir
# «Buscar versión nueva» (con `--consultar`, la única vez que se llama a GitHub). Dice el resultado en una
# línea JSON. No usa `preparar_uso`: `servidor` corre a la vez y los dos copiando el código se pisarían, así
# que espera a que la carpeta de uso ya sea la de este paquete.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
VERSION="$(cat "$RES/version" 2>/dev/null)"
intentos=0
while [ "$(sed -n 1p "$MARCA" 2>/dev/null)" != "$VERSION" ] || [ ! -f "$USO/scripts/actualizar-paquete.mjs" ]; do
  intentos=$((intentos + 1))
  [ "$intentos" -le 120 ] || { echo '{"estado":"sin-registro","puede_volver":false}'; exit 1; }
  sleep 0.5
done
cd "$USO" || exit 1
FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/actualizar-paquete.mjs" ofertas "$@"
