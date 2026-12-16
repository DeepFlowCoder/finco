#!/usr/bin/env bash
# ops/pagos.sh — el atajo del capitán para «Pagos y deuda» (SPEC-tablero§14).
#
#   sh ops/pagos.sh declarar       muestra lo calculado y pregunta lo que sólo vos sabés
#   sh ops/pagos.sh pague          «ya lo pagué»: marca un pago hecho
#   sh ops/pagos.sh pagos          las marcas, con su estado
#   sh ops/pagos.sh desmarcar <n>  retira una marca (no se borra)
#
# La puerta por minutos (`abrir` · `estado` · `cerrar`) fue reemplazada por la puerta permanente
# de `ops/tablero.sh` (SPEC-tablero§14-J). Su implementación y contexto quedaron archivados en
# `docs/superado/pagos-puerta-minutos.md`; este puntero impide confundir el camino retirado con uno
# que todavía publica el puerto 8097.
#
# ═══ declarar ════════════════════════════════════════════════════════════════════════════
#
# `declarar` (D2, recibo 0248) guarda en el ledger lo que ningún estado de cuenta imprime: lo
# DISPONIBLE para deuda en un mes, el ABONO extra mensual, y —tarjeta por tarjeta— el DIFERIDO a
# meses y la PARCIALIDAD del corte siguiente. Re-declarar reemplaza y re-fecha.
#
# LO DISPONIBLE Y EL ABONO YA NO SE PREGUNTAN POR DEFECTO (ENMIENDA 2026-10-07 a
# SPEC-finanzas§calendario-pagos): el plan CALCULA lo que sobra para deuda al mes, al nivel
# elegido, y la vista «Pagos y deuda» lo usa cuando no hay declaración. Acá se MUESTRA (la cifra
# sólo en tu pantalla, `scripts/pagos.mjs --para-declarar`) y se pregunta si lo fijás a mano:
# Enter = usar lo calculado, y NO se escribe nada. Lo que el sistema no puede saber (el diferido
# y la parcialidad de cada tarjeta) se sigue preguntando. `calendario-pagos --cortes` sigue
# leyendo SÓLO lo declarado.
#
# LOS MONTOS SE PREGUNTAN Y VIAJAN POR STDIN con `printf` (un builtin: no hay proceso nuevo con
# la cifra en argv), igual que `ops/categorias.sh vivienda`: no quedan ni en el historial del
# shell ni a la vista en `ps`. Por eso este guion NO es `ops/cortes.sh declarar`, que arma
# banderas con los pesos y no guarda nada.
#
# NO decide nada: la forma de cada declaración y sus rechazos viven en
# `scripts/lib/declaraciones.mjs`; la escritura, en `onboarding-mantenimiento set-declaracion`.
# ═══ pague · pagos · desmarcar: «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho) ════════════════════
#
# `pague` lista lo «por pagar» (tarjetas por su próximo pago; préstamos y gastos fijos del mes),
# pregunta cuál, de qué tipo y qué día. El MONTO, dos caminos y ninguno por argv:
#   · `minimo`, `pngi` o `previsto` se toman DEL MODELO: la cifra sale SÓLO a tu pantalla
#     (`pagos.mjs --mostrar-monto`, `/dev/tty`) y se confirma con `s` (Enter y fin de entrada son NO);
#     el escritor la vuelve a tomar del modelo con `--del-modelo`. Reteclear un número que el modelo
#     ya tiene es el dedazo que el carril de atestiguar existe para no cometer (recibo 0108);
#   · `otro` se teclea, y viaja por STDIN con `printf` (un builtin), como en `declarar`.
# La ÚNICA escritura es `onboarding-mantenimiento marcar-pago|retirar-pago`. El ESTADO de cada marca
# (declarado · confirmado · monto distinto · no encontrado · ambiguo) no lo escribe nadie: lo deriva
# el modelo contra los estados de cuenta y la actividad provisional. El teléfono NO marca.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
# El capitán no pasa nada más que el subcomando: FC_DB y FC_RAIZ existen SÓLO para poder probar
# este guion contra una base y una raíz de descarte (misma convención que ops/cargar.sh).
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
CLI="scripts/onboarding-mantenimiento.mjs"
HOY="$(date +%F)"
MES="${HOY%-*}"
COBERTURA=()
[ -n "${FC_RAIZ:-}" ] && COBERTURA=(--raiz "$FC_RAIZ")

# Pregunta y guarda en la variable $1. El prefijo `__pg_` en las locales es por el motivo medido
# en `ops/perfil.sh`: `printf -v` escribe en la variable que le nombran, y una local homónima del
# destino se queda el valor.
preguntar() {
  local __pg_destino="$1" __pg_texto="$2" __pg_valor=""
  read -r -p "$__pg_texto: " __pg_valor || __pg_valor=""
  printf -v "$__pg_destino" '%s' "$__pg_valor"
}

FALLAS=0
# declarar <monto> <banderas…> — el monto por STDIN, las banderas (sin cifras) por argv.
declarar() {
  local __pg_monto="$1"; shift
  if ! printf '%s\n' "$__pg_monto" | node "$CLI" set-declaracion --db "$DB" --fecha "$HOY" "$@"; then
    FALLAS=$((FALLAS + 1))
  fi
}

case "${1:-}" in
  declarar)
    echo "PAGOS — Enter vacío = no lo declaro"
    echo "(lo ya declarado se queda como estaba)"
    echo ""
    echo "1) LO QUE SOBRA PARA DEUDA, según tu plan."
    echo "   El sistema lo calcula: ingreso − necesario"
    echo "   − mensualidades − gasto libre del nivel."
    if node scripts/pagos.mjs --para-declarar --db "$DB" --hoy "$HOY" \
      ${COBERTURA[@]+"${COBERTURA[@]}"}; then
      ENTER="usar lo calculado"
    else
      ENTER="dejar el hueco"
    fi
    echo ""
    echo "   ¿Fijas lo disponible a mano? (Enter = $ENTER)"
    preguntar disp "   $MES — disponible a mano (pesos)"
    [ -n "$disp" ] && declarar "$disp" --clase disponible-mes --mes "$MES"
    while :; do
      preguntar otro "   otro mes a mano (AAAA-MM, o Enter)"
      [ -z "$otro" ] && break
      preguntar m "   $otro — disponible (pesos)"
      [ -n "$m" ] && declarar "$m" --clase disponible-mes --mes "$otro"
    done

    echo ""
    echo "2) EL ABONO EXTRA a deuda, cada mes, desde"
    echo "   $MES. (Enter = $ENTER)"
    preguntar abono "   abono extra a mano (pesos)"
    [ -n "$abono" ] && declarar "$abono" --clase abono-extra-mes --mes "$MES"
    echo ""
    echo "3) TARJETA POR TARJETA — sólo si su"
    echo "   estado de cuenta no lo mide."
    echo "   Diferido: lo que NO vence en este"
    echo "   corte (va a meses). Sin meses, 0."
    # Las etiquetas salen del ledger, no de una lista escrita acá, y se juntan ANTES de
    # preguntar: un `while read` que consume stdin le roba la entrada a `preguntar` (medido en
    # ops/cortes.sh).
    ETIQUETAS=()
    while IFS= read -r e; do [ -n "$e" ] && ETIQUETAS+=("$e"); done < <(node --input-type=module -e "
      import { openLedger, leerTarjetas } from './scripts/lib/ledger.mjs';
      for (const t of leerTarjetas(openLedger(process.argv[1]))) console.log(t.etiqueta);
    " "$DB")
    for etq in ${ETIQUETAS[@]+"${ETIQUETAS[@]}"}; do
      preguntar dif "   $etq — diferido a meses (pesos)"
      [ -n "$dif" ] && declarar "$dif" --clase diferido --sujeto "$etq"
      preguntar par "   $etq — parcialidad del corte SIGUIENTE (pesos)"
      [ -n "$par" ] && declarar "$par" --clase parcialidad --sujeto "$etq"
    done

    echo ""
    if [ "$FALLAS" -gt 0 ]; then
      echo "⚠ $FALLAS declaración(es) NO se guardaron (arriba dice por qué)."
      exit 1
    fi
    echo "listo. Míralo con: sh ops/cortes.sh"
    ;;

  pague)
    echo "YA LO PAGUÉ — ¿qué pagaste?"
    if ! node scripts/pagos.mjs --por-pagar --db "$DB" --hoy "$HOY"; then
      echo "no hay nada que marcar."
      exit 1
    fi
    preguntar __ph_n "   número"
    if ! LINEA="$(node scripts/pagos.mjs --por-pagar-item "$__ph_n" --db "$DB" --hoy "$HOY")"; then
      exit 2
    fi
    ENT="${LINEA%%$'\t'*}"
    RESTO="${LINEA#*$'\t'}"
    ETQ="${RESTO%%$'\t'*}"
    TIPOS="${RESTO#*$'\t'}"
    echo "   $ENT $ETQ"
    echo "   ¿cuánto pagaste? ($TIPOS)"
    echo "   minimo / pngi (para no generar"
    echo "   intereses) / previsto: el del modelo."
    preguntar __ph_tipo "   tipo"
    case ",$TIPOS," in
      *",$__ph_tipo,"*) ;;
      *) echo "tipo no válido: no se marcó nada."; exit 2 ;;
    esac
    preguntar __ph_fecha "   ¿qué día? AAAA-MM-DD (Enter = hoy)"
    [ -z "$__ph_fecha" ] && __ph_fecha="$HOY"
    if [ "$__ph_tipo" = otro ]; then
      preguntar __ph_monto "   monto pagado (pesos)"
      if [ -z "$__ph_monto" ]; then echo "sin monto no se marca nada."; exit 1; fi
      printf '%s\n' "$__ph_monto" | node "$CLI" marcar-pago --db "$DB" --entidad "$ENT" \
        --etiqueta "$ETQ" --fecha "$__ph_fecha" --tipo otro
    else
      if ! node scripts/pagos.mjs --mostrar-monto --db "$DB" --hoy "$HOY" \
        --entidad "$ENT" --etiqueta "$ETQ" --tipo "$__ph_tipo"; then
        echo "   márcalo con el tipo otro y tecléalo."
        exit 1
      fi
      preguntar __ph_si "   ¿ése es el monto que pagaste? (s/N)"
      if [ "$__ph_si" != s ]; then echo "no se marcó nada."; exit 1; fi
      node "$CLI" marcar-pago --db "$DB" --entidad "$ENT" --etiqueta "$ETQ" \
        --fecha "$__ph_fecha" --tipo "$__ph_tipo" --del-modelo </dev/null
    fi
    ;;

  pagos)
    node scripts/pagos.mjs --pagos-hechos --db "$DB" --hoy "$HOY"
    ;;

  desmarcar)
    ID="${2:-}"
    if ! [[ "$ID" =~ ^[0-9]+$ ]]; then
      echo "uso: sh ops/pagos.sh desmarcar <número>"
      echo "(el número sale de: sh ops/pagos.sh pagos)"
      exit 2
    fi
    echo "   ¿por qué la retiras? (no se borra)"
    echo "   1) error de captura  2) duplicado"
    echo "   3) no se hizo"
    preguntar __ph_mot "   motivo (1-3)"
    case "$__ph_mot" in
      1) MOT=error-de-captura ;;
      2) MOT=duplicado ;;
      3) MOT=no-se-hizo ;;
      *) echo "no se retiró nada."; exit 1 ;;
    esac
    node "$CLI" retirar-pago --db "$DB" --id "$ID" --motivo "$MOT"
    ;;

  *)
    echo "uso:"
    echo "  sh ops/pagos.sh declarar"
    echo "  sh ops/pagos.sh pague"
    echo "  sh ops/pagos.sh pagos"
    echo "  sh ops/pagos.sh desmarcar <n>"
    exit 2
    ;;
esac
