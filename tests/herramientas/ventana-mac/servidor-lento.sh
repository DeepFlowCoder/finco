#!/bin/sh
# `servidor` del arnés que tarda en encender y anota cada arranque: prueba que la ventana no empieza
# dos arranques a la vez ni toma el fin de salida del servidor anterior por el fallo del nuevo.
# Tras morir el servidor, el tubo sigue abierto 1 s (como el de `ops/app.sh abrir` que apaga el reloj):
# ese fin de salida llega CON el arranque nuevo en curso, que dura 2 s.
echo x >> "${FC_ARRANQUES:?}"
sleep 2
sh "$(dirname "$0")/servidor-falso.sh"
sleep 1
