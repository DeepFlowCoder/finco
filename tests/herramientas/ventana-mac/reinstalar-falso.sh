#!/bin/sh
# `reinstalar` del arnés: anota en $FC_ESTADO_VERSION/cambiar.log que corrió y si el servidor estaba apagado; con
# el archivo `rehacer-falla` no rehace nada y dice dónde quedaría el detalle, como el de verdad.
E="${FC_ESTADO_VERSION:?}"
vivo=1; lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN >/dev/null 2>&1 && vivo=0
echo "reinstalar servidor-escuchando=$([ $vivo = 0 ] && echo si || echo no)" >>"$E/cambiar.log"
[ -f "$E/rehacer-falla" ] || exit 0
echo "El detalle está en: /tmp/finanzas-reinstalar.log"
exit 1
