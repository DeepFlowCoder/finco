#!/bin/sh
# Sólo por acto del capitán: `sh ops/hogar-unidad.sh migrar` mueve el hogar a una sola unidad (con la app cerrada).
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$RAIZ"
exec node scripts/hogar-unidad.mjs "$@"
