#!/bin/sh
# La junta semanal del CFO de finco se hace sola cuando este agente de launchd corre: los lunes a las 8:00,
# después de la pasada de las 7:30 del CFO de reglas (`ops/cfo.sh`). Corre `scripts/cfo-junta.mjs`, que lanza
# `claude` por el mismo camino de «Tu semana» y deja la última junta en data/asesor/ (SPEC-finanzas§asesor-A9,
# FC-Entry 080). Sólo el capitán la instala y la quita. No hay comando «correr» ni efecto al instalar: la
# primera junta es a la hora puesta, y gasta de sus 60 sobres al mes (a lo más 8 por junta). `plist` imprime lo que se instalaría.
# Hace lo MISMO que «Lo que corre solo» de Tu registro: ambos llaman a `scripts/agentes.mjs` (lib/agentes-disco.mjs).
set -eu
RAIZ="$(cd "$(dirname "$0")/.." && pwd -P)"
command -v node >/dev/null 2>&1 || { echo 'no encuentro node' >&2; exit 1; }
[ "$#" -ge 1 ] || { echo 'uso: sh ops/cfo-junta.sh instalar | cambiar | estado | quitar | plist' >&2; exit 2; }
FINCO_CARPETA="$RAIZ" exec node "$RAIZ/scripts/agentes.mjs" junta "$@"
