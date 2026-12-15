#!/bin/sh
# El CFO de finco hace solo DOS actos reversibles (cargar lo que cuadra exacto, volver regla lo confirmado
# cinco veces) cuando este agente de launchd corre. Sólo el capitán lo instala y lo quita. No hay comando
# «correr» ni efecto al instalar: la primera pasada es a la hora puesta. Se deshace desde «Tu semana».
# Hace lo MISMO que «Lo que corre solo» de Tu registro: ambos llaman a `scripts/agentes.mjs` (lib/agentes-disco.mjs).
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/cfo.sh instalar | cambiar | estado | quitar' >&2; exit 2; }
FINCO_CARPETA="$RAIZ" exec node "$RAIZ/scripts/agentes.mjs" cfo "$@"
