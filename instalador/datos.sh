#!/bin/sh
# «datos» de finco.app: «Exportar mis datos» e «Importar» de «Tu registro». La ventana lo lanza con el subcomando
# (`aviso-destino`, `exportar`, `inspeccionar`, `importar`) y lee de él una línea JSON. Como `cambiar`, corre sobre la
# carpeta de uso de este paquete; la ventana apaga el servidor antes de `importar`.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/scripts/datos.mjs" ] || { echo '{"ok":false,"codigo":"datos-fallo","texto":"finco aún no está listo: ábrelo e inténtalo otra vez."}'; exit 1; }
cd "$USO" || exit 1
FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/datos.mjs" "$@"
