#!/bin/sh
# Sólo por acto del capitán. No busca actualizaciones ni instala al fusionar un PR.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
exec node "$RAIZ/scripts/instalar-version.mjs" "$@"
