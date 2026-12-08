#!/bin/sh
# `ofertas` del arnés: dice lo que el escenario dejó en $FC_ESTADO_VERSION/oferta.json.
cat "${FC_ESTADO_VERSION:?}/oferta.json"
