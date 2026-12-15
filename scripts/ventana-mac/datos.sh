# Body of «datos», one of the programs the window (scripts/ventana-mac) launches (see
# `ops/instalar-icono.sh`, which prepends the header: RAIZ, PATH and DIR_NODE).
#
# «Exportar mis datos» and «Importar»: it is `scripts/datos.mjs` with the same subcommands (`aviso-destino`,
# `exportar`, `inspeccionar`, `importar`). It states the result as one JSON line on stdout.
[ -f "$RAIZ/scripts/datos.mjs" ] && [ -x "$DIR_NODE/node" ] || exit 1
exec "$DIR_NODE/node" "$RAIZ/scripts/datos.mjs" "$@"
