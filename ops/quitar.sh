#!/bin/sh
# quitar — sacar del modelo una tarjeta que nunca debió entrar, con líneas que entran en tu
# terminal (recibo 0252).
#
# POR QUÉ EXISTE. La invocación real mide ~70 columnas:
#
#   node scripts/onboarding-mantenimiento.mjs quitar-tarjeta --etiqueta <x> --confirmar
#
# y las líneas que pegás tienen que caber en 40 (el `LIMITE_COLUMNAS` del plan de carga).
#
# Uso (una línea, sin variables):
#   sh ops/quitar.sh tarjeta <etiqueta>      ← MUESTRA qué tocaría (no escribe nada)
#   sh ops/quitar.sh tarjeta <etiqueta> ya   ← la quita de verdad
#
# QUITAR NO ES RETIRAR. `retirar` deja la tarjeta en el modelo y la esconde (reversible: para
# una tarjeta REAL que se canceló). Quitar la SACA: es para un registro de prueba. Por eso se
# NIEGA si de ella cuelgan estados, aserciones, movimientos o una declaración tuya, y si el
# store tiene cambios sin materializar (quitarla los aplicaría también). Todo eso lo decide
# `scripts/lib/quitar-entidad.mjs`; este guion no decide nada.
#
# EL STORE SIGUE APPEND-ONLY: la baja es una sesión NUEVA; las de antes no se reescriben.
# EL AGENTE SIGUE CIEGO: la salida son etiquetas, nombres de campo y conteos. Ni un monto.

set -eu

[ -f scripts/onboarding-mantenimiento.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }
# FC_DB/FC_STORE existen SÓLO para que las pruebas corran este guion contra bases de descarte.
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
STORE="${FC_STORE:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"

uso() { echo "uso: sh ops/quitar.sh tarjeta <etiqueta> [ya]" >&2; exit 2; }
[ "${1:-}" = "tarjeta" ] || uso
[ -n "${2:-}" ] || uso
case "${3:-}" in
  ya) node scripts/onboarding-mantenimiento.mjs quitar-tarjeta --etiqueta "$2" --db "$DB" --store "$STORE" --confirmar ;;
  "") node scripts/onboarding-mantenimiento.mjs quitar-tarjeta --etiqueta "$2" --db "$DB" --store "$STORE"
      echo
      echo "  eso fue una VISTA. Para quitarla:"
      echo "    sh ops/quitar.sh tarjeta $2 ya" ;;
  *)  uso ;;
esac
