#!/bin/sh
# Sólo por acto del capitán. Lista los candados de escritura y retira ÚNICAMENTE los
# huérfanos (dueño con proceso muerto), mostrándolos y pidiendo confirmación.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
exec node "$RAIZ/scripts/candados.mjs" "$@"
