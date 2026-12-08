# Cuerpo de «cambiar», uno de los programas que la ventana (scripts/ventana-mac) lanza (ver
# `ops/instalar-icono.sh`, que antepone la cabecera: RAIZ, PATH y DIR_NODE).
#
# Es el MISMO motor de la terminal: `sh ops/version.sh instalar vX.Y` o `volver`, con sus mismas
# comprobaciones y sus mismas confirmaciones (la ventana las contesta con diálogos por la entrada
# estándar). Sin banderas ni otra forma de llamarlo: lo demás se niega.
[ -f "$RAIZ/ops/version.sh" ] || { echo "version: [version-fallo] operación no completada." >&2; exit 1; }
case "$1" in
  instalar)
    case "$2" in v[0-9]*) exec sh "$RAIZ/ops/version.sh" instalar "$2" ;; esac
    exit 2 ;;
  volver) [ -z "${2:-}" ] && exec sh "$RAIZ/ops/version.sh" volver; exit 2 ;;
esac
exit 2
