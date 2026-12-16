#!/bin/sh
# `ofertas` del arnés: dice lo que el escenario dejó en $FC_ESTADO_VERSION/oferta.json.
cat "${FC_ESTADO_VERSION:?}/oferta.json"

# Cada consulta de red que la ventana pide con --consultar queda anotada: es lo que distingue una búsqueda de una simple lectura.
[ "$1" = "--consultar" ] && echo consultar >>"$FC_ESTADO_VERSION/consultas.log"
exit 0
