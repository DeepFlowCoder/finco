#!/bin/sh
# «servidor» de finco.app: lo lanza la ventana. Prepara la carpeta de uso (la primera vez copia el código;
# `ops/app.sh abrir` crea el libro vacío si falta) y entrega el enlace de entrada por la salida estándar.
# Same convention as the window's other programs: the link never goes to the log.
PAQUETE="$(cd "$(dirname "$0")/../../.." && pwd -P)"
. "$PAQUETE/Contents/Resources/preparar.sh"
LOG="${FC_LOG:-${TMPDIR:-/tmp}/finco.log}"
: > "$LOG"
preparar_uso 2>>"$LOG" || { cat "$LOG"; exit 1; }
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
