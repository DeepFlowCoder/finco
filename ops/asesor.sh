#!/usr/bin/env bash
# ops/asesor.sh — el asesor por Claude Desktop (SPEC-finanzas§asesor).
#
# Uso (todas las líneas caben en 40 columnas):
#   sh ops/asesor.sh conectar
#   sh ops/asesor.sh estado
#   sh ops/asesor.sh probar
#   sh ops/asesor.sh probar junta
#   sh ops/asesor.sh censo
#   sh ops/asesor.sh propuestas
#   sh ops/asesor.sh aplicar <id>
#   sh ops/asesor.sh descartar <id>
#
# conectar imprime el bloque JSON para pegar en Claude Desktop y los
# pasos (incluido apagar «Ayudar a mejorar Claude»); NO lo escribe.
# estado muestra el contador del mes y la bitácora (sin cifras).
# conectar también imprime las instrucciones del proyecto «CFO de finco».
# probar usa un ledger SINTÉTICO en un temporal; no toca data/. `probar junta`
# corre la junta semanal completa y dice cuántos sobres gastó (meta: 8 o menos).
# censo cuenta los huecos por clase (lo que preguntaría la entrevista):
# sólo conteos, ni un peso ni una etiqueta; abre el ledger en sólo lectura.
# propuestas lista las respuestas de la entrevista (sin cifras); aplicar
# aplica UNA: la muestra en tu terminal, pide la cifra ahí y exige «s». No
# existe «aplicar todas». descartar la marca descartada y no toca el ledger.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$RAIZ"

case "${1:-}" in
  conectar)
    NODE="$(command -v node)"
    if [ -n "${FC_DB:-}" ]; then
      exec node scripts/asesor.mjs conectar --node "$NODE" --db "$FC_DB"
    fi
    exec node scripts/asesor.mjs conectar --node "$NODE"
    ;;
  estado)
    if [ -n "${FC_BITACORA:-}" ]; then
      exec node scripts/asesor.mjs estado --bitacora "$FC_BITACORA"
    fi
    exec node scripts/asesor.mjs estado
    ;;
  probar)
    # `probar junta` corre la junta semanal del CFO (cuenta los sobres que gasta).
    if [ "${2:-}" = "junta" ]; then exec node scripts/asesor.mjs probar --junta; fi
    exec node scripts/asesor.mjs probar
    ;;
  censo)
    if [ -n "${FC_DB:-}" ]; then
      exec node scripts/asesor.mjs censo --db "$FC_DB"
    fi
    exec node scripts/asesor.mjs censo
    ;;
  propuestas|aplicar|descartar)
    # FC_DB/FC_STORE/FC_BITACORA existen SÓLO para las pruebas (destinos de descarte).
    # Un segundo id NO es un lote: el CLI lo rechaza (exit 2).
    ARGS=("$@")
    [ -n "${FC_BITACORA:-}" ] && ARGS+=(--bitacora "$FC_BITACORA")
    [ -n "${FC_DB:-}" ] && ARGS+=(--db "$FC_DB")
    [ -n "${FC_STORE:-}" ] && ARGS+=(--store "$FC_STORE")
    exec node scripts/asesor.mjs "${ARGS[@]}"
    ;;
  *)
    sed -n '4,13p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
