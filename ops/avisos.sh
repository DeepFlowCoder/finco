#!/bin/sh
# Sólo el capitán instala/quita. No hay comando «correr» ni notificación al instalar.
# Hace lo MISMO que «Lo que corre solo» de Tu registro: ambos llaman a `scripts/agentes.mjs` (lib/agentes-disco.mjs), con las
# mismas guardas, el mismo candado de escritura y la misma recuperación. Para recuperar un candado que dejó un SIGKILL:
# `sh ops/candados.sh limpiar`.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/avisos.sh instalar [días] | cambiar [días] | estado | quitar' >&2; exit 2; }
FINCO_CARPETA="$RAIZ" exec node "$RAIZ/scripts/agentes.mjs" avisos "$@"
