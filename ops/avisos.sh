#!/bin/sh
# Only the captain installs or removes this. There is no «run» command and no notification on install.
# Does the SAME as «Lo que corre solo» in Tu registro: both run lib/agentes-disco.mjs, the app directly and this wrapper through
# `scripts/agentes.mjs` (see ops/agentes-comun.sh), with the same guards, write lock and recovery. To retire a lock a SIGKILL left
# behind: `sh ops/candados.sh limpiar`.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
case "${1:-}" in instalar|cambiar|estado|quitar) ;; *) echo 'uso: sh ops/avisos.sh instalar [días] | cambiar [días] | estado | quitar' >&2; exit 2 ;; esac
. "$RAIZ/ops/agentes-comun.sh"
run_agent avisos "$@"
