#!/bin/sh
# `servidor` del arnés: el servidor sintético en primer plano, como el `ops/app.sh abrir` de la app real.
exec node "$(dirname "$0")/servidor-falso.mjs" "${PUERTO_FALSO:?}"
