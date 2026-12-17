#!/usr/bin/env bash
# ops/categorias.sh — el atajo del capitán para la categorización (recibo 0236, D2).
#
# POR QUÉ EXISTE: su terminal mide ~56 columnas y las invocaciones reales no caben
# (`node scripts/categorizacion-local.mjs agregar …` pasa de 80). Mismo criterio y misma
# forma que `ops/perfil.sh`: PREGUNTA campo por campo, así los importes no quedan en el
# historial del shell.
#
# NO decide nada. Arma la invocación y se la pasa a `scripts/categorizacion-local.mjs`
# (las reglas LOCALES, en data/categorizacion-local.json, gitignored), a
# `scripts/reclasificar.mjs` (un override por fila) o a `scripts/categorizar.mjs`. Todos los
# guards (contrato de lado, alcance obligatorio, importes) viven en `scripts/lib/`.
#
# Cada regla nueva se SIMULA primero (cuántos movimientos captura, a quién se los quita,
# cuántos por mes) y sólo se guarda si contestás `s`.
#
# `grupos` es la SESIÓN DE GRUPOS (P2): lo que quedó sin categoría, agrupado por la cabeza de su
# descriptor (o por el importe repetido, cuando el banco no imprime a nadie), el grupo que más pesa
# primero. Contestás con el número de la categoría, Enter salta, `x` parte, `q` sale; cada
# respuesta queda escrita en el acto (una regla LOCAL acotada, simulada antes de guardarse), así
# que se retoma donde se dejó. `grupos montos` muestra importes; `grupos todos`, lo saltado.
# `medir` dice cuánto subiría la cobertura con los primeros grupos, sin escribir nada. `sueltas`
# son las transferencias que no se pueden agrupar (sin texto, importe único): de a una.
#
# `vivienda` declara la regla del TOTAL MENSUAL (recibo 0237): renta en retiros sin tarjeta +
# mantenimiento por UNA transferencia, cuya suma ronda un total que sólo vos sabés. El total
# se PREGUNTA y viaja por stdin con `printf` (un builtin: no hay proceso nuevo con la cifra en
# argv): no queda ni en el historial ni a la vista en `ps`. `marcar` resuelve un mes AMBIGUO:
# lista las salidas de ese mes y marcás cuál transferencia es la de vivienda.
#
# `formas` CUENTA las transferencias que la taxonomía no sabe nombrar (recibo 0326): los cargos
# POR DECLARAR, sus gemelas OCR (`SPEl`, `SPE|`…) y los `pago transf` sin spei; qué forma tienen,
# qué señales traen y qué camino las absorbe (`grupos`, `sueltas`). `formas abonos` mide lo mismo
# del lado que entra. Sólo conteos y sólo lectura: la salida se le puede pasar al agente.
#
# `cuenta-propia` declara una CUENTA TUYA por la terminación que el estado imprime debajo de una
# transferencia de salida (recibo 0328): lo que le mandas es traspaso (el dinero vuelve o se
# ahorra), no gasto. La terminación se PREGUNTA y viaja por stdin con `printf`, como el total de
# vivienda. Si esa cuenta está en el ledger, das su carpeta y la entrada del mismo traspaso deja de
# contarse como ingreso. Simula (sólo conteos) y guarda si contestás `s`. Las transferencias a TUS
# TARJETAS no se declaran: la terminación ya la imprimen sus estados.
#
# `nombre-propio` declara TU NOMBRE COMPLETO como lo imprime un banco (recibo 0329): lo que mandas a
# ese nombre, o lo que entra con ese nombre en la descripción (lo que regresa de tu cuenta de
# rendimiento), es traspaso, no gasto ni ingreso. El nombre se PREGUNTA sin eco y viaja por stdin con
# `printf`; jamás sale a la pantalla. Puedes declarar varios (como lo escribe cada banco). Simula (sólo
# conteos) y guarda si contestás `s`.
#
# `boda` MARCA EN LOTE los pagos de la boda (`gasto.boda`, sólo por override: el banco no
# imprime el concepto y lo que la paga tiene la forma de lo que no es boda). Pregunta la ventana
# de meses y, si querés, un texto para acotar la cola (p. ej. a quién le transferiste); después
# contestás s / Enter / q fila por fila. El texto NO se guarda: acota la cola y nada más. Lo
# marcado es lo que YA SALIÓ del banco; la tabla de la boda (`ops/actualizar-boda.sh`) sigue
# diciendo lo que FALTA pagar a cada proveedor, y las dos no se suman.
#
# Uso (una línea por vez, todas caben):
#   sh ops/categorias.sh ver
#   sh ops/categorias.sh renta
#   sh ops/categorias.sh manten
#   sh ops/categorias.sh vivienda
#   sh ops/categorias.sh marcar
#   sh ops/categorias.sh cuenta-propia
#   sh ops/categorias.sh nombre-propio
#   sh ops/categorias.sh boda
#   sh ops/categorias.sh regla
#   sh ops/categorias.sh quitar
#   sh ops/categorias.sh grupos
#   sh ops/categorias.sh grupos montos
#   sh ops/categorias.sh grupos todos
#   sh ops/categorias.sh propuestas
#   sh ops/categorias.sh medir
#   sh ops/categorias.sh sueltas
#   sh ops/categorias.sh formas
#   sh ops/categorias.sh formas abonos
#   sh ops/categorias.sh liquidacion
#   sh ops/categorias.sh finiquito
#   sh ops/categorias.sh probar
#   sh ops/categorias.sh aplicar
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
# FC_DB / FC_LOCAL / FC_STORE / FC_SESION / FC_APLICADO existen SÓLO para probar este guion contra archivos de
# descarte (misma convención que ops/verificar.sh y ops/huecos.sh). El capitán no los usa.
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
LOCAL="${FC_LOCAL:-$(node scripts/hogar-unidad.mjs ruta data/categorizacion-local.json)}"
STORE="${FC_STORE:-$(node scripts/hogar-unidad.mjs ruta data/reclasificaciones.json)}"
SESION="${FC_SESION:-$(node scripts/hogar-unidad.mjs ruta data/categorizacion-grupos.json)}"
# Dónde `aplicar` registra la huella de lo aplicado (D9, recibo 0335): junto a tus reglas, donde la app
# lo lee para decir si hay algo pendiente de aplicar (con FC_LOCAL de descarte, también de descarte).
APLICADO="${FC_APLICADO:-$(dirname "$LOCAL")/categorizacion-aplicado.json}"
CLI="scripts/categorizacion-local.mjs"

preguntar() {
  local __cg_destino="$1" __cg_texto="$2" __cg_valor=""
  read -r -p "$__cg_texto: " __cg_valor || __cg_valor=""
  printf -v "$__cg_destino" '%s' "$__cg_valor"
}

# Importes, uno por línea, hasta un Enter vacío. Van como `--importe` (en pesos: 1234.50).
IMPORTES=()
pedir_importes() {
  local __cg_imp=""
  while :; do
    __cg_imp=""
    read -r -p "  importe en pesos (Enter = ya): " __cg_imp || __cg_imp=""
    [ -z "$__cg_imp" ] && break
    IMPORTES+=("--importe" "$__cg_imp")
  done
}

# Simula; si la regla entra y contestás `s`, la guarda.
simular_y_guardar() {
  node "$CLI" agregar --db "$DB" --local "$LOCAL" "$@" || return $?
  local __cg_ok=""
  read -r -p "¿guardar esta regla? (s/N): " __cg_ok || __cg_ok=""
  if [ "$__cg_ok" = "s" ]; then
    node "$CLI" agregar --db "$DB" --local "$LOCAL" "$@" --confirmar
  else
    echo "no se guardó nada."
  fi
}

case "${1:-}" in
  ver)
    node "$CLI" ver --db "$DB" --local "$LOCAL"
    ;;

  renta)
    echo "RENTA por retiro sin tarjeta — sólo las tandas de"
    echo "importe FIJO (un retiro de otro importe sigue"
    echo "siendo efectivo para gastar)."
    pedir_importes
    if [ "${#IMPORTES[@]}" -eq 0 ]; then echo "sin importes no hay regla de renta."; exit 2; fi
    simular_y_guardar --texto "sin tarjeta" --categoria gasto.vivienda \
      --lado cargo --debito "${IMPORTES[@]}" --nota "renta: tandas de importe fijo"
    ;;

  manten)
    echo "MANTENIMIENTO por transferencia — el banco no"
    echo "imprime al beneficiario: lo identifica su importe."
    pedir_importes
    if [ "${#IMPORTES[@]}" -eq 0 ]; then echo "sin importe no hay regla de mantenimiento."; exit 2; fi
    simular_y_guardar --texto "pago transf" --categoria gasto.vivienda \
      --lado cargo --debito "${IMPORTES[@]}" --nota "mantenimiento por transferencia"
    ;;

  vivienda)
    echo "VIVIENDA por TOTAL MENSUAL — renta en retiros"
    echo "sin tarjeta + mantenimiento por UNA"
    echo "transferencia; las piezas juntas suman tu"
    echo "total del mes, más o menos la tolerancia."
    preguntar total "total al mes en pesos"
    if [ -z "$total" ]; then echo "sin total no hay regla de vivienda."; exit 2; fi
    preguntar tol "tolerancia en pesos (Enter = 50)"
    vivienda_cli() {
      printf '%s\n%s\n' "$total" "$tol" | node "$CLI" vivienda \
        --db "$DB" --local "$LOCAL" --debito "$@"
    }
    vivienda_cli || exit $?
    ok=""
    read -r -p "¿guardar esta regla? (s/N): " ok || ok=""
    if [ "$ok" = "s" ]; then vivienda_cli --confirmar; else echo "no se guardó nada."; fi
    ;;

  cuenta-propia)
    echo "CUENTA TUYA — lo que le transfieres es un"
    echo "traspaso (vuelve o se ahorra), no gasto."
    preguntar term "terminación (4 dígitos de «CUENTA»)"
    if [ -z "$term" ]; then echo "sin terminación no hay cuenta."; exit 2; fi
    preguntar inst "carpeta en el ledger (Enter = fuera)"
    preguntar nota "nota (cuál es; sin cifras)"
    ARGS=()
    [ -n "$inst" ] && ARGS+=(--institucion "$inst")
    [ -n "$nota" ] && ARGS+=(--nota "$nota")
    cuenta_cli() {
      printf '%s\n' "$term" | node "$CLI" cuenta-propia \
        --db "$DB" --local "$LOCAL" ${ARGS[@]+"${ARGS[@]}"} "$@"
    }
    cuenta_cli || exit $?
    ok=""
    read -r -p "¿guardar esta cuenta? (s/N): " ok || ok=""
    if [ "$ok" = "s" ]; then cuenta_cli --confirmar; else echo "no se guardó nada."; fi
    ;;

  nombre-propio)
    echo "TU NOMBRE — lo que te mandas a ti mismo"
    echo "es traspaso, no gasto ni ingreso."
    preguntar part "participante (Enter = el único)"
    # Sin eco: el nombre no queda en la pantalla.
    nom=""
    read -rs -p "nombre completo, como lo imprime el banco: " nom || nom=""
    echo
    if [ -z "$nom" ]; then echo "sin nombre no hay nada que declarar."; exit 2; fi
    preguntar nota "nota (qué banco; sin el nombre)"
    ARGS=()
    [ -n "$part" ] && ARGS+=(--participante "$part")
    [ -n "$nota" ] && ARGS+=(--nota "$nota")
    nombre_cli() {
      printf '%s\n' "$nom" | node "$CLI" nombre-propio \
        --db "$DB" --local "$LOCAL" ${ARGS[@]+"${ARGS[@]}"} "$@"
    }
    nombre_cli || exit $?
    ok=""
    read -r -p "¿guardar este nombre? (s/N): " ok || ok=""
    if [ "$ok" = "s" ]; then nombre_cli --confirmar; else echo "no se guardó nada."; fi
    ;;

  marcar)
    # Un mes AMBIGUO: muestra sólo las transferencias que participan en una combinación
    # válida, guarda la elegida como vivienda y re-simula el mes en el mismo acto.
    preguntar mes "mes AMBIGUO (AAAA-MM)"
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" --store "$STORE" \
      --vivienda --mes "$mes"
    ;;

  boda)
    echo "BODA — marcas lo que fue pago de la boda:"
    echo "s = sí · Enter = no · q = salir. Es lo que"
    echo "YA salió del banco; la tabla de la boda"
    echo "dice lo que FALTA. No se suman."
    preguntar desde "desde (AAAA-MM)"
    preguntar hasta "hasta (AAAA-MM)"
    preguntar texto "texto para acotar (Enter = todo)"
    ARGS=(--marcar gasto.boda --lado cargo --limite 60
      --categoria "sin-categoria,gasto.*,mecanica.traspaso-propio")
    [ -n "$desde" ] && ARGS+=(--desde "$desde")
    [ -n "$hasta" ] && ARGS+=(--hasta "$hasta")
    [ -n "$texto" ] && ARGS+=(--texto "$texto")
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" \
      --store "$STORE" "${ARGS[@]}"
    ;;

  regla)
    echo "REGLA LOCAL — Enter vacío = no lo declaro"
    preguntar texto "texto tal como lo imprime el banco"
    preguntar categoria "categoría (ej: gasto.vivienda)"
    echo "lado: cargo (sale) | abono (entra) | ambos"
    preguntar lado "lado"
    preguntar inst "carpeta (Enter = tus cuentas de débito)"
    pedir_importes
    preguntar nota "nota (por qué; sin cifras)"
    ARGS=(--texto "$texto" --categoria "$categoria" --lado "$lado")
    if [ -n "$inst" ]; then ARGS+=(--institucion "$inst"); else ARGS+=(--debito); fi
    [ -n "$nota" ] && ARGS+=(--nota "$nota")
    simular_y_guardar "${ARGS[@]}" ${IMPORTES[@]+"${IMPORTES[@]}"}
    ;;

  quitar)
    node "$CLI" ver --db "$DB" --local "$LOCAL"
    preguntar n "número a quitar (v = vivienda, c2 = cuenta #2)"
    case "$n" in
      v) QUE=(--vivienda) ;;
      c*) QUE=(--cuenta "${n#c}" --db "$DB") ;;
      *) QUE=(--n "$n") ;;
    esac
    node "$CLI" quitar --db "$DB" --local "$LOCAL" "${QUE[@]}"
    preguntar ok "¿quitarla? (s/N)"
    if [ "$ok" = "s" ]; then node "$CLI" quitar --db "$DB" --local "$LOCAL" "${QUE[@]}" --confirmar; else echo "no se tocó nada."; fi
    ;;

  grupos)
    case "${2:-}" in
      "") EXTRA=() ;;
      montos) EXTRA=(--montos) ;;
      todos) EXTRA=(--todos) ;;
      *) echo "uso: sh ops/categorias.sh grupos [montos|todos]"; exit 2 ;;
    esac
    node scripts/categorizacion-grupos.mjs sesion --db "$DB" --local "$LOCAL" \
      --reclasificaciones "$STORE" --sesion "$SESION" ${EXTRA[@]+"${EXTRA[@]}"}
    ;;

  medir)
    node scripts/categorizacion-grupos.mjs medir --db "$DB" --local "$LOCAL" \
      --reclasificaciones "$STORE"
    ;;

  propuestas)
    # Las DOS generalizaciones que el sistema PROPONE (paso 5, D2): ampliar una
    # regla a otra tarjeta y convertir correcciones repetidas en regla. La memoria
    # nunca escribe; cada una se SIMULA y la aceptás o no.
    node scripts/propuestas.mjs sesion --db "$DB" --local "$LOCAL" \
      --reclasificaciones "$STORE"
    ;;

  pendientes)
    # Gastos sin categoría de cuentas Y tarjetas, por peso en dinero.
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" --store "$STORE" \
      --lado cargo --limite 30
    ;;

  sueltas)
    # Transferencias de tus CUENTAS que ningún grupo junta (el banco no imprime a nadie y el
    # importe sale una vez): una corrección por fila, la más grande primero.
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" --store "$STORE" \
      --lado cargo --convencion activo --limite 30
    ;;

  formas)
    case "${2:-}" in
      "") LADO=cargo ;;
      abonos) LADO=abono ;;
      *) echo "uso: sh ops/categorias.sh formas [abonos]"; exit 2 ;;
    esac
    node scripts/formas-transferencia.mjs --db "$DB" --local "$LOCAL" \
      --reclasificaciones "$STORE" --lado "$LADO"
    ;;

  liquidacion)
    # Lo que ENTRÓ a tus CUENTAS, lo más grande primero: la liquidación se marca
    # `ingreso.extraordinario` (un override por fila, data/reclasificaciones.json).
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" \
      --categoria ingreso.transferencia,sin-categoria \
      --lado abono --convencion activo --limite 10
    ;;

  finiquito)
    # Lo que entró a tus TARJETAS: el que fue un finiquito se marca
    # `ingreso.extraordinario`; los demás se dejan (son pago de deuda). Medido: de los
    # pagos sin origen, no todos cayeron en pago de deuda — por eso van las tres.
    node scripts/reclasificar.mjs --db "$DB" --local "$LOCAL" \
      --categoria mecanica.pago-deuda,ingreso.transferencia,sin-categoria \
      --lado abono --convencion deuda --limite 30
    ;;

  probar)
    node scripts/categorizar.mjs --db "$DB" --local "$LOCAL" --reclasificaciones "$STORE" \
      --dry-run
    ;;

  aplicar)
    # ESCRIBE la capa `categorizacion` del ledger (los próximos snapshots la leen) y registra con qué
    # la escribió (D9): así la app sabe que no queda nada pendiente de aplicar.
    node scripts/categorizar.mjs --db "$DB" --local "$LOCAL" --reclasificaciones "$STORE" \
      --aplicado "$APLICADO"
    ;;

  *)
    echo "uso:"
    echo "  sh ops/categorias.sh ver"
    echo "  sh ops/categorias.sh renta"
    echo "  sh ops/categorias.sh manten"
    echo "  sh ops/categorias.sh vivienda"
    echo "  sh ops/categorias.sh marcar"
    echo "  sh ops/categorias.sh cuenta-propia"
    echo "  sh ops/categorias.sh nombre-propio"
    echo "  sh ops/categorias.sh boda"
    echo "  sh ops/categorias.sh regla"
    echo "  sh ops/categorias.sh quitar"
    echo "  sh ops/categorias.sh grupos [montos|todos]"
    echo "  sh ops/categorias.sh propuestas"
    echo "  sh ops/categorias.sh medir"
    echo "  sh ops/categorias.sh pendientes"
    echo "  sh ops/categorias.sh sueltas"
    echo "  sh ops/categorias.sh formas [abonos]"
    echo "  sh ops/categorias.sh liquidacion"
    echo "  sh ops/categorias.sh finiquito"
    echo "  sh ops/categorias.sh probar"
    echo "  sh ops/categorias.sh aplicar"
    exit 2
    ;;
esac
