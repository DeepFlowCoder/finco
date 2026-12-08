#!/usr/bin/env bash
# ops/huecos.sh — ATAJO a confirmar un dato: desde el recibo 0319 una pantalla de la app local y, desde
# FIC-100, el paso «Confirmar un dato» de «Tu registro» (ya no hay `/huecos`; `GET /huecos` redirige).
#
# POR QUÉ ES UN ATAJO Y NO UN SERVIDOR. El capitán decidió el 2026-10-08 (D-8 de la auditoría UX)
# UNA sola superficie para cerrar huecos: «Los Huecos» dejó su puerto (8098, `--huecos-app`) y
# vive en la app, con la identidad, los nombres y la voz de la app, y con su acto:
# confirmar, escribir o leer un dato del documento se SIMULA antes de guardarse. Este guion ya no
# levanta nada propio: abre la app (`sh ops/app.sh abrir`) directo en el paso «Confirmar un dato» de Tu registro, con TODO lo que
# aquel guion ya resuelve —127.0.0.1 y nada más, no levantar dos servidores, apagar comprobando,
# negarse ante el puerto de un tercero—. Una segunda copia de esas reglas sería la que se queda atrás.
#
# LOS MONTOS YA NO PIDEN UNA PALABRA. En la app se ven en su pantalla (y en ninguna terminal): la
# cookie de un solo uso hace lo que aquí hacían los dos permisos (`--montos` + `?montos=1`). Por
# eso `abrir montos` se acepta (es lo que la mano ya teclea) y abre igual, diciéndolo.
#
# Uso (una línea por vez, todas caben en 40 columnas):
#   sh ops/huecos.sh abrir
#   sh ops/huecos.sh estado
#   sh ops/huecos.sh cerrar
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

case "${1:-}" in
  abrir)
    case "${2:-}" in
      "") ;;
      montos) echo "en la app los montos ya se ven en su pantalla: abro sin más." ;;
      *) echo "no entiendo '${2}'. abrir no lleva nada más."; exit 2 ;;
    esac
    FC_RUTA_INICIAL='/registro#confirmar-un-dato' exec bash ops/app.sh abrir
    ;;
  estado|cerrar)
    if [ -n "${2:-}" ]; then echo "no entiendo '${2}'. ${1} no lleva nada más."; exit 2; fi
    exec bash ops/app.sh "$1"
    ;;
  *)
    echo "uso (confirmar un dato es un paso de «Tu registro» en la app):"
    echo "  sh ops/huecos.sh abrir"
    echo "  sh ops/huecos.sh estado"
    echo "  sh ops/huecos.sh cerrar"
    exit 2
    ;;
esac
