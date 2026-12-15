#!/bin/sh
# `datos` del arnés: hace de `scripts/datos.mjs` con sus mismas líneas JSON, sin tocar ningún dato.
# Apunta en $FC_ESTADO_VERSION/datos.log con qué subcomando corrió y si el servidor ya estaba apagado; las banderas
# `nube`, `en-uso`, `ilegible` y `falla` en esa carpeta cambian lo que contesta.
E="${FC_ESTADO_VERSION:?}"
vivo=1; lsof -nP -tiTCP:"${PUERTO_FALSO:?}" -sTCP:LISTEN >/dev/null 2>&1 && vivo=0
echo "sub=$1 servidor-escuchando=$([ $vivo = 0 ] && echo si || echo no)" >>"$E/datos.log"
case "$1" in
  aviso-destino)
    if [ -f "$E/nube" ]; then echo '{"ok":true,"sincronizada":"iCloud Drive"}'; else echo '{"ok":true,"sincronizada":null}'; fi ;;
  exportar)
    if [ -f "$E/falla" ]; then echo '{"ok":false,"codigo":"datos-zip-distinto","texto":"El .zip no quedó igual a tus datos: no lo uses."}'; exit 1; fi
    echo '{"ok":true,"archivos":3,"bytes":1200,"igualesAlLibro":true,"sincronizada":null,"texto":"3 archivos, iguales a tu libro"}' ;;
  inspeccionar)
    if [ -f "$E/ilegible" ]; then echo '{"ok":false,"codigo":"datos-huella","texto":"Un archivo no coincide con su huella. No se importó nada."}'; exit 1; fi
    uso=false; [ -f "$E/en-uso" ] && uso=true
    echo "{\"ok\":true,\"resumen\":{\"origen\":\"zip\",\"archivos\":3,\"bytes\":2048,\"version\":\"v1.4\",\"fecha\":\"2026-12-01T10:00:00.000Z\",\"conHuellas\":true,\"libro\":{\"numero\":\"0053\",\"migraciones\":53,\"pendientes\":0},\"reglasAprendidas\":false,\"enUso\":{\"libro\":$uso,\"archivos\":0}}}" ;;
  importar)
    echo '{"ok":true,"archivos":3,"bytes":2048,"texto":"3 archivos, iguales al .zip","migrado":false,"antes":null,"falta":["un estado de cuenta de abril"]}' ;;
esac
