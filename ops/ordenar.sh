#!/bin/sh
# ordenar — repartir los PDFs a la carpeta de su banco, con líneas que entran en tu
# terminal.
#
# POR QUÉ EXISTE. La invocación real mide 45 columnas:
#
#   node scripts/ordenar-estados.mjs --separar
#
# Tu terminal mide ~56, pero las líneas que pegás tienen que caber en 40 (el mismo
# `LIMITE_COLUMNAS` que gobierna el plan de carga) o zsh recibe un salto DE VERDAD y corre
# dos comandos. Todas las de acá caben.
#
# Uso (una línea, sin variables):
#   sh ops/ordenar.sh              ← vacía _bandeja/ a la carpeta de cada banco
#   sh ops/ordenar.sh ver          ← lo mismo, pero sólo MUESTRA (no mueve nada)
#   sh ops/ordenar.sh separar      ← MUESTRA qué cuentas bajarían a su carpeta
#   sh ops/ordenar.sh separar ya   ← las baja de verdad
#
# QUÉ ES `separar`, y por qué es un viaje de UNA vez. Hasta hoy las dos cuentas de débito
# de un mismo banco se archivaban en la MISMA carpeta: a una tarjeta se le conservaba su
# nombre en la ruta y a una cuenta se le tiraba. Con las dos juntas, cada mes tenía dos
# archivos para el mismo (carpeta, mes), y el plan de carga —que con razón NO elige cuál—
# los detenía a todos. No eran dos archivos peleando por un mes: eran dos cuentas
# compartiendo carpeta. `separar` baja cada uno a la carpeta de SU cuenta, y la ambigüedad
# deja de existir. Lo nuevo ya se archiva así solo; esto es para lo que quedó de antes.
#
# NADIE ELIGE Y NADA SE ABRE. A qué cuenta pertenece cada documento lo dice SU PROPIO
# NOMBRE, que es metadato: separar tus documentos no abre ninguno. Lo que el nombre no
# nombra NO se mueve, y se te dice cuántos y por qué.
#
# NO ES UN RE-ACOMODO DEL ÁRBOL, a propósito. Sólo BAJA un nivel, sólo dentro de
# `_cuentas/<banco>/`, y sólo si el nombre nombra una cuenta de ESE banco. Nunca sube, no
# cruza bancos y no toca las carpetas de tarjetas. La clasificación nueva de Amex usa esas
# carpetas como referencias; `separar` no las reinterpreta ni las mueve.
#
# NO PISA NADA: mueve, no copia ni borra, y ante un nombre repetido sufija en vez de
# sobrescribir. `ver` y `separar` (sin `ya`) no tocan un byte.
#
# EL AGENTE SIGUE CIEGO: la salida son conteos, carpetas y motivos en kebab. Los nombres de
# archivo salen sólo en TU terminal, y ni un monto sale nunca.

set -eu

[ -f scripts/ordenar-estados.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

case "${1:-}" in
  "")        node scripts/ordenar-estados.mjs ;;
  ver)       node scripts/ordenar-estados.mjs --dry-run ;;
  # `separar` solo MUESTRA; hace falta escribir `ya` para que mueva. Misma doctrina que la
  # palabra `ocr` en ops/cargar.sh: lo que toca tu archivo se ESCRIBE, no se cae por default.
  separar)
    case "${2:-}" in
      ya) node scripts/ordenar-estados.mjs --separar ;;
      "") node scripts/ordenar-estados.mjs --separar --dry-run
          echo
          echo "  eso fue una VISTA: no se movió nada. Para hacerlo:"
          echo "    sh ops/ordenar.sh separar ya" ;;
      *)  echo "uso: sh ops/ordenar.sh separar [ya]" >&2; exit 2 ;;
    esac ;;
  -h|--help|ayuda)
    sed -n '2,41p' "$0" | sed 's/^# \{0,1\}//' ;;
  *)
    echo "uso: sh ops/ordenar.sh          (bandeja)" >&2
    echo "     sh ops/ordenar.sh ver" >&2
    echo "     sh ops/ordenar.sh separar [ya]" >&2
    exit 2 ;;
esac
