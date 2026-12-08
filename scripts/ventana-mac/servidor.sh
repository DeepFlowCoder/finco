# Cuerpo de «servidor», uno de los dos programas que la ventana (scripts/ventana-mac) lanza; el otro,
# «apagar», lleva la misma cabecera y corre `cerrar` (ver `ops/instalar-icono.sh`, que antepone la
# cabecera: RAIZ, GUION_APP, LOG_POR_DEFECTO, PATH y DIR_NODE).
#
# `servidor` hace lo de siempre: `ops/app.sh abrir` enciende la app, o reusa la viva, y entrega su
# enlace de entrada. El enlace es de un solo uso y solo lo lee la ventana: app.sh lo pasa a FC_ABRIR,
# que aquí es el `echo` del propio shell (no un programa: su argumento no llega a la lista de
# procesos) y sale por la salida estándar hacia la ventana. Esa salida no es el log: el log recibe
# solo la salida de error de la app, sin el token.
if [ ! -f "$RAIZ/$GUION_APP" ]; then
  printf 'No encuentro el repo donde estaba al instalar el icono:\n\n%s\n\nSe movió o se borró. Corre de nuevo ops/instalar-icono.sh desde la ruta nueva.\n' "$RAIZ"
  exit 1
fi
if [ ! -x "$DIR_NODE/node" ]; then
  printf 'No encuentro node donde estaba al instalar el icono:\n\n%s\n\nCorre de nuevo ops/instalar-icono.sh desde la terminal.\n' "$DIR_NODE"
  exit 1
fi
# FC_LOG solo cambia en las pruebas.
LOG="${FC_LOG:-${TMPDIR:-/tmp}/$LOG_POR_DEFECTO}"
: > "$LOG"
export FC_ABRIR=echo
# La app sobrevive a la ventana: sin hangup si la ventana (o su sesión) termina.
trap '' HUP
# Sin `exec`: si falla, este guion añade las últimas líneas del log al aviso de la ventana.
sh "$RAIZ/$GUION_APP" abrir 2>>"$LOG"
SALIDA=$?
if [ "$SALIDA" -ne 0 ]; then
  tail -n 8 "$LOG" | sed -E 's/([?&]t=)[A-Za-z0-9_-]+/\1…/g'
  echo "El detalle está en: $LOG"
fi
exit "$SALIDA"
