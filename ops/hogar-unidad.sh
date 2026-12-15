#!/bin/sh
# `sh ops/hogar-unidad.sh migrar` moves the household into one unit (app closed), only when the person runs it;
# `recuperar` finishes an interrupted move; `ruta data/…` prints where a household file is now.
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$RAIZ"
exec node scripts/hogar-unidad.mjs "$@"
