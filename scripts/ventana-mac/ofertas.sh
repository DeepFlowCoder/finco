# Cuerpo de «ofertas», uno de los programas que la ventana (scripts/ventana-mac) lanza (ver
# `ops/instalar-icono.sh`, que antepone la cabecera: RAIZ, PATH y DIR_NODE).
#
# Lee la fuente LOCAL de versiones y deja la oferta en data/version-oferta.json, que «Novedades» sólo
# lee. No abre una conexión de red y no instala nada: instalar es `cambiar`, tras la confirmación de la
# persona. Dice el resultado en una línea JSON por la salida estándar.
[ -f "$RAIZ/scripts/version-ofertas.mjs" ] && [ -x "$DIR_NODE/node" ] || exit 1
exec "$DIR_NODE/node" "$RAIZ/scripts/version-ofertas.mjs"
