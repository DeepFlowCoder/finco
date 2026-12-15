#!/bin/sh
# The finco CFO does only TWO reversible acts on its own (load what matches exactly, turn a rule what was confirmed five
# times) while this launchd agent runs. Only the captain installs and removes it. There is no «run» command and no effect
# on install: the first pass is at the set time. It is undone from «Tu semana».
# Does the SAME as «Lo que corre solo» in Tu registro: both run lib/agentes-disco.mjs, the app directly and this wrapper through
# `scripts/agentes.mjs` (see ops/agentes-comun.sh), with the same guards, write lock and recovery.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
case "${1:-}" in instalar|cambiar|estado|quitar) ;; *) echo 'uso: sh ops/cfo.sh instalar | cambiar | estado | quitar' >&2; exit 2 ;; esac
. "$RAIZ/ops/agentes-comun.sh"
run_agent cfo "$@"
