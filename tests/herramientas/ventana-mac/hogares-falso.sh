#!/bin/sh
# `hogares` del arnés: anota con qué argumentos corrió y si el servidor seguía escuchando, y contesta como scripts/hogares.mjs.
# Row 2 is a household that opens; row 1 is one still being made. `actualizar` says what the scenario left in `otro-hogar`.
E="${FC_ESTADO_VERSION:?}"
vivo=no; lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN >/dev/null 2>&1 && vivo=si
echo "args=$* servidor-escuchando=$vivo" >>"$E/hogares.log"
case "$1 $2" in
  "destino 2") printf '{"ok":true,"app":"%s/finco.app/Contents/MacOS/finco","carpeta":"%s","nombre":"Casa padres sint"}\n' "$E/casa-padres-sint" "$E/casa-padres-sint" ;;
  "destino 1") echo '{"ok":false,"motivo":"hogar-sin-terminar"}' ;;
  actualizar\ v*) cat "$E/otro-hogar" ;;
  *) exit 2 ;;
esac
exit 0
