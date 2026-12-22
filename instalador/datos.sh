#!/bin/sh
# «datos» of finco.app: «Exportar mis datos», «Importar» and «Paquete para tu contador» of «Tu registro». The window
# launches it with the subcommand (`aviso-destino`, `exportar`, `contador`, `inspeccionar`, `importar`) and reads one JSON
# line from it. Like `cambiar`, it runs on
# this package's folder of use; the window shuts the server down before `importar`.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
[ -f "$USO/scripts/datos.mjs" ] || { echo '{"ok":false,"codigo":"datos-fallo","texto":"finco aún no está listo: ábrelo e inténtalo otra vez."}'; exit 1; }
cd "$USO" || exit 1
FC_PAQUETE="$PAQUETE" exec "$RES/bin/node" "$USO/scripts/datos.mjs" "$@"
