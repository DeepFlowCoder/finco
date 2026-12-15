#!/bin/sh
# The weekly CFO meeting runs on its own while this launchd agent runs: Mondays at 8:00, after the 7:30 pass of the rules CFO
# (`ops/cfo.sh`). It runs `scripts/cfo-junta.mjs`, which launches `claude` the same way «Tu semana» does and leaves the last
# meeting in data/asesor/ (SPEC-finanzas§asesor-A9, FC-Entry 080). Only the captain installs and removes it. There is no «run»
# command and no effect on install: the first meeting is at the set time and it spends from the 60 envelopes a month (at most
# 8 per meeting). `plist` prints what would be installed, without asking launchd and without needing `claude`.
# Does the SAME as «Lo que corre solo» in Tu registro: both run lib/agentes-disco.mjs, the app directly and this wrapper through
# `scripts/agentes.mjs` (see ops/agentes-comun.sh), with the same guards, write lock and recovery.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
case "${1:-}" in instalar|cambiar|estado|quitar|plist) ;; *) echo 'uso: sh ops/cfo-junta.sh instalar | cambiar | estado | quitar | plist' >&2; exit 2 ;; esac
. "$RAIZ/ops/agentes-comun.sh"
run_agent junta "$@"
