#!/bin/sh
# `cambiar` del arnés para rehacer el paquete de verdad: hace de `ops/version.sh instalar vX.Y` sobre la copia de
# uso sintética ($FC_COPIA), sin sus comprobaciones: un commit nuevo y el registro de versión fijo en él. El commit
# marca el guion de `ofertas` con la versión, para ver que el paquete rehecho trae los guiones de la versión nueva.
C="${FC_COPIA:?}"
[ "$1" = instalar ] || exit 2
printf '# versión de prueba %s\n' "$2" >>"$C/scripts/ventana-mac/ofertas.sh"
git -C "$C" add scripts/ventana-mac/ofertas.sh || exit 1
git -C "$C" -c user.name=falsar -c user.email=falsar@local commit -qm "$2" || exit 1
printf '{"formato":1,"fase":"instalada","actual":{"commit":"%s","version":"%s"},"anterior":null,"servicios":[],"instalada_en":"2026-11-25T12:00:00.000Z"}\n' \
  "$(git -C "$C" rev-parse HEAD)" "$2" >"$C/data/version-instalada.json"
