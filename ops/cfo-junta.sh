#!/bin/sh
# The weekly CFO meeting runs on its own while this launchd agent runs: Mondays at 8:00, after the 7:30 pass of the rules CFO
# (`ops/cfo.sh`). It runs `scripts/cfo-junta.mjs`, which launches `claude` the same way «Tu semana» does and leaves the last
# meeting in data/asesor/ (SPEC-finanzas§asesor-A9, FC-Entry 080). Only the captain installs and removes it. There is no «run»
# command and no effect on install: the first meeting is at the set time and it spends from the 60 envelopes a month (at most
# 8 per meeting). `plist` prints what would be installed, without asking launchd and without needing `claude`.
# Does the SAME as «Lo que corre solo» in Tu registro: both use `scripts/agentes.mjs` (lib/agentes-disco.mjs).
# A `FINCO_CARPETA` that is already set is kept (it names the folder of use); otherwise this checkout is the folder.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node: pon la carpeta Contents/Resources/bin de finco.app al inicio del PATH' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/cfo-junta.sh instalar | cambiar | estado | quitar | plist' >&2; exit 2; }
FINCO_CARPETA="${FINCO_CARPETA:-$RAIZ}" exec node "$RAIZ/scripts/agentes.mjs" junta "$@"
