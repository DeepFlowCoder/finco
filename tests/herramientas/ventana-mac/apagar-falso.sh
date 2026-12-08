#!/bin/sh
# `apagar` del arnés: mata al que escucha en el puerto del servidor sintético.
P="$(lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN 2>/dev/null)"
[ -z "$P" ] || kill $P
exit 0
