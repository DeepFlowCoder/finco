#!/usr/bin/env bash
# ops/gasto.sh — el atajo del capitán para el lado del EGRESO (SPEC-FINANZAS§2).
#
# POR QUÉ EXISTE: `gasto_fijo.clase_flujo` es el campo que separa un gasto de un ahorro —
# «sale y se consume» de «sale y sigue siendo mío»— y hasta hoy la única forma de escribirlo
# era una invocación de 110 caracteres contra una terminal de ~56, o rehacer la entrevista de
# onboarding entera. Un campo portante sin puerta corta es un campo que no se llena, y sin él
# una aportación a un plan personal de retiro se registra idéntica a la manutención de un
# dependiente: el ahorro sale de la caja del mes y no llega a ninguna cuenta.
#
# Es el hermano de `ops/perfil.sh` (lado del INGRESO), con la misma forma a propósito:
# pregunta campo por campo — así los montos no quedan en el historial del shell — y cada
# pregunta cabe en una línea de su terminal.
#
# NO decide nada. Arma la invocación y se la pasa al carril auditado; TODOS los guards
# (vocabulario de `clase_flujo`, `cuenta_destino` que tiene que EXISTIR, el destino que sólo
# significa algo bajo `transferencia-interna`) viven en `scripts/lib/gasto-fijo.mjs`, en un
# solo lugar. Enter vacío = no declaro ese campo, y un campo no declarado queda AUSENTE.
#
# Uso (una línea por vez, todas caben):
#   sh ops/gasto.sh fijo
#   sh ops/gasto.sh ver
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
# El capitán NO pasa nada más que el subcomando: los dos argumentos extra existen SÓLO para
# poder probar este guion contra archivos de descarte, sin tocar su base ni su store.
DB="${2:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
STORE="${3:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
CLI="scripts/onboarding-mantenimiento.mjs"

# Pregunta y guarda en la variable $1. Enter vacío ⇒ variable vacía ⇒ bandera omitida.
# Las locales llevan prefijo `__gf_` por el mismo motivo medido en `ops/perfil.sh`: `printf -v`
# escribe en la variable que le nombran, y una local homónima del destino (p.ej. `destino`) se
# queda con el valor mientras la global sin definir mata el guion por `set -u`.
preguntar() {
  local __gf_destino="$1" __gf_texto="$2" __gf_valor=""
  read -r -p "$__gf_texto: " __gf_valor || __gf_valor=""
  printf -v "$__gf_destino" '%s' "$__gf_valor"
}
agregar() { [ -n "$2" ] && ARGS+=("--$1" "$2"); return 0; }

case "${1:-}" in
  fijo)
    echo "GASTO FIJO — Enter vacío = no lo declaro (queda ausente)"
    preguntar etiqueta "etiqueta (ej: ppr, manutencion)"
    preguntar monto    "monto mensual"
    echo "que le pasa al dinero:"
    echo "  gasto-real            sale y SE CONSUME"
    echo "  transferencia-interna sale y SIGUE SIENDO TUYO"
    preguntar clase    "clase de flujo"
    echo "si es transferencia-interna: a que cuenta acumula"
    echo "(tiene que existir ya; mírala con: sh ops/gasto.sh ver)"
    preguntar destino  "cuenta destino"
    # D4 (migración 0040): el día del mes en que se paga. Va AL FINAL a propósito: una entrada
    # vieja por tubería (cuatro renglones) sigue cayendo en las mismas preguntas.
    preguntar dia      "dia de pago (1-31)"
    ARGS=(set-gasto-fijo --etiqueta "$etiqueta" --db "$DB" --store "$STORE")
    agregar monto "$monto"
    agregar clase-flujo "$clase"
    agregar cuenta-destino "$destino"
    agregar dia-pago "$dia"
    node "$CLI" "${ARGS[@]}"
    ;;

  ver)
    # La ÚNICA salida de este guion que puede volver entera al agente: etiquetas, clases,
    # nombres de cuenta y la nota del efecto. Ni un peso (mismo criterio que `perfil.sh ver`).
    #
    # La nota se pide a `efectoDeGastoFijo`, que la imprime SIEMPRE — incluida la negativa de
    # la fila que no declaró su clase. Ésa es la lista que dice qué falta declarar: una fila
    # sin clase no se lee "gasto-real por default", se lee "no lo dijo".
    node --input-type=module -e "
      import { openLedger, leerGastosFijos, leerCuentas } from './scripts/lib/ledger.mjs';
      import { notasDeGastosFijos } from './scripts/lib/gasto-fijo.mjs';
      const db = openLedger('$DB');
      const cuentas = leerCuentas(db).map((c) => c.etiqueta);
      console.log('cuentas que existen (para --cuenta-destino):');
      console.log(cuentas.length ? '  ' + cuentas.join(', ') : '  (ninguna)');
      const g = leerGastosFijos(db);
      console.log('');
      console.log('gastos fijos: ' + g.length);
      for (const n of notasDeGastosFijos(g)) console.log('  ' + n);
    "
    ;;

  *)
    echo "uso:"
    echo "  sh ops/gasto.sh fijo"
    echo "  sh ops/gasto.sh ver"
    exit 2
    ;;
esac
