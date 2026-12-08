# Cuerpo de «reinstalar», uno de los programas que la ventana (scripts/ventana-mac) lanza (ver
# `ops/instalar-icono.sh`, que antepone la cabecera: RAIZ, LOG_POR_DEFECTO y PATH).
#
# Tras un cambio de versión que salió bien, rehace ESTE finco.app con el `ops/instalar-icono.sh` de la versión que
# quedó instalada: la ventana, los guiones y la versión del Info.plist pasan a ser los suyos. Sale 0 sólo si el
# paquete quedó rehecho con su ventana. Si no (sin swiftc, no compila, o esa versión no conoce `reinstalar`), el
# paquete no se toca y la salida estándar dice dónde quedó el detalle; la salida del instalador va sólo al log.
PAQUETE="$(cd "$(dirname "$0")/../.." && pwd -P)"
LOG="${TMPDIR:-/tmp}/${LOG_POR_DEFECTO%.log}-reinstalar.log"
# bash y no sh: el instalador es un guion de bash.
/bin/bash "$RAIZ/ops/instalar-icono.sh" reinstalar "$PAQUETE" >"$LOG" 2>&1 && exit 0
echo "El detalle está en: $LOG"
exit 1
