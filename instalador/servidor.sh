#!/bin/sh
# «servidor» de finco.app: lo lanza la ventana. Prepara la carpeta de uso (la primera vez copia el código;
# `ops/app.sh abrir` crea el libro vacío si falta) y entrega el enlace de entrada por la salida estándar.
# Same convention as the window's other programs: the link never goes to the log.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
# preparar_uso says which household of this Mac the folder is (VENTANA, the name of its log) before it creates or replaces anything.
# Its own output goes to a private temporary file until then, so another household's window that is still writing its log is never
# truncated; a package from before the rows has no VENTANA and keeps finco.log.
PREPARACION="$(mktemp "${TMPDIR:-/tmp}/finco-preparar.XXXXXX")" || exit 1
preparar_uso 2>>"$PREPARACION" || { cat "$PREPARACION"; rm -f "$PREPARACION"; exit 1; }
NOMBRE_LOG="${VENTANA:-finco.log}"
LOG="${FC_LOG:-${TMPDIR:-/tmp}/$NOMBRE_LOG}"
cat "$PREPARACION" > "$LOG" && rm -f "$PREPARACION"
export FC_ABRIR=echo
trap '' HUP
# app.sh is a bash script: through `sh` it only runs where sh is bash (macOS); dash stops at its first bash-only line.
bash "$USO/ops/app.sh" abrir 2>>"$LOG"
SALIDA=$?
if [ "$SALIDA" -ne 0 ]; then
  tail -n 8 "$LOG" | sed -E 's/([?&]t=)[A-Za-z0-9_-]+/\1…/g'
  echo "El detalle está en: $LOG"
fi
exit "$SALIDA"
