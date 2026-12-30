#!/bin/sh
# «servidor» de finco.app: lo lanza la ventana. Prepara la carpeta de uso (la primera vez copia el código;
# `ops/app.sh abrir` crea el libro vacío si falta) y entrega el enlace de entrada por la salida estándar.
# Same convention as the window's other programs: the link never goes to the log.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
# The household's row (and so its log's name) is known only after preparar_uso. Until then the preparation writes to a private
# temporary file, so another household's window that is still writing its own log is never truncated, copied or deleted.
PREPARACION="$(mktemp "${TMPDIR:-/tmp}/finco-preparar.XXXXXX")" || exit 1
preparar_uso 2>>"$PREPARACION" || { cat "$PREPARACION"; rm -f "$PREPARACION"; exit 1; }
NOMBRE_LOG=finco.log
if [ -z "${FC_LOG:-}" ] && [ -n "${NODO:-}" ] && [ -f "$USO/scripts/instalacion.mjs" ]; then
  NOMBRE_LOG="$("$NODO" "$USO/scripts/instalacion.mjs" campo ventana --raiz "$USO" 2>/dev/null)" || NOMBRE_LOG=finco.log
  [ -n "$NOMBRE_LOG" ] || NOMBRE_LOG=finco.log
fi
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
