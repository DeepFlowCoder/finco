#!/bin/sh
# The finco CFO does only TWO reversible acts on its own (load what matches exactly, turn a rule what was confirmed five
# times) while this launchd agent runs. Only the captain installs and removes it. There is no «run» command and no effect
# on install: the first pass is at the set time. It is undone from «Tu semana».
# Does the SAME as «Lo que corre solo» in Tu registro: both use `scripts/agentes.mjs` (lib/agentes-disco.mjs).
# A `FINCO_CARPETA` that is already set is kept (it names the folder of use); otherwise this checkout is the folder.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node: pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/cfo.sh instalar | cambiar | estado | quitar' >&2; exit 2; }
FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec node "$RAIZ/scripts/agentes.mjs" cfo "$@"
