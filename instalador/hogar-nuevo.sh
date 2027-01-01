#!/bin/sh
# «hogar-nuevo» de finco.app: «Crear otro hogar» lo corre en la Terminal con el finco.app que el hogar nuevo lleva en su
# carpeta. Copia el código a esa carpeta y termina el hogar adentro: su volumen cifrado con su código de recuperación, quién
# lo administra y, si es un libro compartido, sus personas. El pedido llega por la entrada; sin otra forma de llamarlo.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ $# -eq 0 ] || exit 2
[ -f "$USO/.finco-hogar-nuevo" ] || { echo "hogar-nuevo: [hogar-ya-creado] este hogar ya está creado: ábrelo desde «Tus hogares»." >&2; exit 1; }
copiar_codigo || exit 1
cd "$USO" || exit 1
exec "$RES/bin/node" "$USO/scripts/hogar-nuevo.mjs" dentro
