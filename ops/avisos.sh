#!/bin/sh
# Only the captain installs or removes this. There is no «run» command and no notification on install.
# Does the SAME as «Lo que corre solo» in Tu registro: both use `scripts/agentes.mjs` (lib/agentes-disco.mjs), with the same
# guards, the same write lock and the same recovery. To retire a lock a SIGKILL left behind: `sh ops/candados.sh limpiar`.
# A `FINCO_CARPETA` that is already set is kept (it names the folder of use); otherwise this checkout is the folder.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node: pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/avisos.sh instalar [días] | cambiar [días] | estado | quitar' >&2; exit 2; }
FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec node "$RAIZ/scripts/agentes.mjs" avisos "$@"
