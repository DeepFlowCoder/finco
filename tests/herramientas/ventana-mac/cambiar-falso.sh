#!/bin/sh
# Use the package command's prompt protocol without replacing an app.
# Apunta en $FC_ESTADO_VERSION/cambiar.log con qué argumentos corrió y si el servidor ya estaba apagado.
E="${FC_ESTADO_VERSION:?}"
vivo=1; lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN >/dev/null 2>&1 && vivo=0
echo "args=$* servidor-escuchando=$([ $vivo = 0 ] && echo si || echo no)" >>"$E/cambiar.log"
oferta() { echo "{\"estado\":\"$1\",\"version\":$2,\"actual\":\"$3\",\"puede_volver\":$4}" >"$E/oferta.json"; }
[ -f "$E/lento" ] && sleep 4
case "$1" in
  instalar)
    # A scenario may leave the refusal code in the `fallo` file; empty means no connection.
    if [ -f "$E/fallo" ]; then c=$(cat "$E/fallo"); echo "version: [${c:-version-sin-conexion}] operación no completada."; exit 1; fi
    oferta al-dia null "$2" true; exit 0 ;;
  volver)
    echo "¿Volver a la versión anterior? Escribe sí:"; read r
    [ "$r" = "sí" ] || { echo "version: [version-cancelada] operación no completada."; exit 1; }
    if [ -f "$E/esquema" ]; then
      echo "Segundo sí: ¿restaurar los datos anteriores? Escribe sí:"; read r2
      [ "$r2" = "sí" ] || { echo "version: [version-cancelada] operación no completada."; exit 1; }
    fi
    oferta lista '"v1.1"' v1.0 false; exit 0 ;;
esac
exit 2
