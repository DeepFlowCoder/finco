#!/usr/bin/env bash
# ops/cortes.sh — el atajo del capitán para «¿qué vence en cada corte, y me alcanza?»
#
# POR QUÉ EXISTE: la invocación real pasa de 150 caracteres contra una terminal de ~56 —
# `--cortes` más un `--sin-msi`/`--diferido` por tarjeta más el disponible de cada mes—, y
# al pegarla se parte en dos comandos, el segundo basura. Mismo motivo que `ops/cargar.sh`
# y `ops/gasto.sh`. Una línea por vez, todas caben:
#
#   sh ops/cortes.sh            qué vence y si cabe, SIN pesos (se lo podés pasar al agente)
#   sh ops/cortes.sh montos     lo mismo con los pesos, en TU terminal
#   sh ops/cortes.sh declarar   pregunta tarjeta por tarjeta y mes por mes, y corre
#
# NO decide nada y no guarda nada. Arma la invocación y se la pasa al carril auditado: la
# separación deuda-total/pago-del-corte, el veredicto de cupo y todas las negativas viven en
# `scripts/lib/cortes-de-pago.mjs`, en un solo lugar.
#
# `declarar` PREGUNTA en vez de recibir los montos por argumento, por lo mismo que
# `ops/gasto.sh`: así las cifras no quedan en el historial del shell.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
# El capitán no pasa nada más que el subcomando: el argumento extra existe SÓLO para poder
# probar este guion contra una base de descarte (misma convención que FC_DB en ops/cargar.sh).
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
CLI="scripts/calendario-pagos.mjs"

# Pregunta y guarda en la variable $1. Enter vacío ⇒ variable vacía ⇒ bandera omitida, que
# acá significa «no lo declaro» y se ve como un mes SIN VEREDICTO, nunca como un cero.
# El prefijo `__ct_` en las locales es por el motivo medido en `ops/perfil.sh`: `printf -v`
# escribe en la variable que le nombran, y una local homónima del destino se queda el valor.
preguntar() {
  local __ct_destino="$1" __ct_texto="$2" __ct_valor=""
  read -r -p "$__ct_texto: " __ct_valor || __ct_valor=""
  printf -v "$__ct_destino" '%s' "$__ct_valor"
}

case "${1:-}" in
  "" | ver)
    node "$CLI" --cortes --db "$DB"
    ;;

  montos)
    node "$CLI" --cortes --montos --db "$DB"
    ;;

  declarar)
    echo "CORTES — Enter vacío = no lo declaro (el mes queda SIN VEREDICTO)"
    echo ""
    echo "1) EL DIFERIDO A MESES, tarjeta por tarjeta."
    echo "   Lo diferido NO vence en este corte: va en parcialidades."
    echo "   Si la tarjeta no tiene meses sin intereses, escribe 0."
    ARGS=(--cortes --montos --db "$DB")
    # Las etiquetas salen del ledger, no de una lista escrita acá: una segunda lista se
    # queda atrás y le pregunta al capitán por una tarjeta que ya dio de baja.
    # Las etiquetas se juntan ANTES de preguntar, en un arreglo. Leerlas con un `while read`
    # que consume stdin le roba la entrada a `preguntar` —la primera versión de este guion
    # hacía eso y las respuestas del capitán se las tragaba el bucle—, y atarlas a /dev/tty
    # para esquivarlo vuelve al guion imposible de probar con entrada por tubería.
    ETIQUETAS=()
    while IFS= read -r e; do [ -n "$e" ] && ETIQUETAS+=("$e"); done < <(node --input-type=module -e "
      import { openLedger, leerTarjetas } from './scripts/lib/ledger.mjs';
      for (const t of leerTarjetas(openLedger('$DB'))) console.log(t.etiqueta);
    ")
    for etq in ${ETIQUETAS[@]+"${ETIQUETAS[@]}"}; do
      preguntar dif "   $etq — diferido a meses (pesos)"
      [ -n "$dif" ] && ARGS+=(--diferido "$etq=$dif")
      preguntar par "   $etq — parcialidad del corte SIGUIENTE (pesos)"
      [ -n "$par" ] && ARGS+=(--parcialidad "$etq=$par")
    done

    echo ""
    echo "2) LO DISPONIBLE, mes por mes."
    echo "   Es lo que te queda libre PARA DEUDA en ese mes, ya"
    echo "   descontados fijos y vida. Acá no se deriva de nada:"
    echo "   repartir el neto entre los cortes sería el promedio"
    echo "   que esta vista existe para no hacer."
    preguntar disp "   disponible por mes, parejo (pesos)"
    [ -n "$disp" ] && ARGS+=(--disponible "$disp")
    preguntar mes1 "   mes con otro disponible (AAAA-MM, o Enter)"
    if [ -n "$mes1" ]; then
      preguntar m1 "   $mes1 — disponible (pesos)"
      [ -n "$m1" ] && ARGS+=(--disponible-en "$mes1=$m1")
    fi
    preguntar mes2 "   otro mes distinto (AAAA-MM, o Enter)"
    if [ -n "$mes2" ]; then
      preguntar m2 "   $mes2 — disponible (pesos)"
      [ -n "$m2" ] && ARGS+=(--disponible-en "$mes2=$m2")
    fi

    echo ""
    # El exit ≠ 0 de «algún mes NO cabe» (5) es SEÑAL, no un fallo del guion: se deja pasar
    # tal cual para que quien encadene esto se entere.
    node "$CLI" "${ARGS[@]}"
    ;;

  *)
    echo "uso:"
    echo "  sh ops/cortes.sh"
    echo "  sh ops/cortes.sh montos"
    echo "  sh ops/cortes.sh declarar"
    exit 2
    ;;
esac
