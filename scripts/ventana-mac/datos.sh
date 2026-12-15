# Cuerpo de «datos», uno de los programas que la ventana (scripts/ventana-mac) lanza (ver
# `ops/instalar-icono.sh`, que antepone la cabecera: RAIZ, PATH y DIR_NODE).
#
# «Exportar mis datos» e «Importar»: es `scripts/datos.mjs` con sus mismos subcomandos (`aviso-destino`,
# `exportar`, `inspeccionar`, `importar`). Dice el resultado en una línea JSON por la salida estándar.
[ -f "$RAIZ/scripts/datos.mjs" ] && [ -x "$DIR_NODE/node" ] || exit 1
exec "$DIR_NODE/node" "$RAIZ/scripts/datos.mjs" "$@"
