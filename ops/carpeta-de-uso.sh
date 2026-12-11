#!/bin/sh
# Sólo por acto del capitán. Crea la carpeta de uso fija en la versión y le muda los datos del hogar,
# o los pasa a la app instalada (a-la-app).
# releases/README.md, «Carpeta de uso».
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
exec node "$RAIZ/scripts/carpeta-de-uso.mjs" "$@"
