#!/usr/bin/env bash
# ops/perfil.sh — el atajo del capitán para el lado del INGRESO (SPEC-PL§E1/§E2/§E3).
#
# POR QUÉ EXISTE: la invocación real no cabe en su terminal (~56 columnas) — sólo
# `node scripts/onboarding-mantenimiento.mjs` ya son 41 caracteres, y al pegar una línea
# larga la terminal la parte en dos y el comando se ejecuta a medias. Mismo criterio y
# misma forma que `ops/dev/senalar-ocr.sh`.
#
# PREGUNTA CAMPO POR CAMPO en vez de recibir banderas: así los montos no quedan en el
# historial del shell, y cada pregunta cabe en una línea de su terminal.
#
# NO decide nada. Arma la invocación y se la pasa al carril auditado; TODOS los guards
# (vocabularios, modalidad obligatoria, titular y cuenta que tienen que existir) viven en
# `scripts/lib/perfil-laboral.mjs`, en un solo lugar. Enter vacío = no declaro ese campo,
# y un campo no declarado se queda AUSENTE — nunca en cero.
#
# Uso (una línea por vez, todas caben):
#   ops/perfil.sh migrar
#   ops/perfil.sh ingreso
#   ops/perfil.sh prestacion
#   ops/perfil.sh ver
#   ops/perfil.sh recuperar   (el ingreso del HOGAR de la entrevista vieja → `ingreso` por
#                              persona, sólo con tu confirmación; recibo 0260)
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
# El capitán NO pasa nada más que el subcomando: los dos argumentos extra existen SÓLO para
# poder probar este guion contra archivos de descarte, sin tocar su base ni su store.
DB="${2:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
STORE="${3:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
CLI="scripts/onboarding-mantenimiento.mjs"

# Pregunta y guarda en la variable $1. Enter vacío ⇒ variable vacía ⇒ bandera omitida.
# Las locales llevan prefijo `__pl_` A PROPÓSITO: `printf -v` escribe en la variable que le
# nombran, y si una local se llamara igual que el destino (p.ej. `destino`) escribiría en la
# LOCAL — la global quedaba sin definir y `set -u` mataba el guion a mitad del formulario.
# Medido: pasó con `preguntar destino "cuenta destino…"`.
preguntar() {
  local __pl_destino="$1" __pl_texto="$2" __pl_valor=""
  read -r -p "$__pl_texto: " __pl_valor || __pl_valor=""
  printf -v "$__pl_destino" '%s' "$__pl_valor"
}
# Agrega `--bandera valor` sólo si el valor no está vacío.
agregar() { [ -n "$2" ] && ARGS+=("--$1" "$2"); return 0; }

case "${1:-}" in
  migrar)
    node --input-type=module -e "
      import { openLedger, migrate, exigirEscrituraSegura } from './scripts/lib/ledger.mjs';
      const db = openLedger('$DB');
      exigirEscrituraSegura(db, 'ops/perfil.sh migrar');
      console.log('migraciones aplicadas ahora: ' + migrate(db, 'db/migrations'));
    "
    echo "listo: el modelo ya tiene dónde vivir el ingreso."
    ;;

  ingreso)
    echo "INGRESO — Enter vacío = no lo declaro (queda ausente)"
    preguntar etiqueta   "etiqueta (ej: pareja)"
    preguntar modalidad  "modalidad (modelo|observado)"
    preguntar bruto      "bruto mensual (si modalidad=modelo)"
    preguntar neto       "neto mensual (si modalidad=observado)"
    echo "periodicidad: mensual | quincenal"
    preguntar periodo    "cada cuando le pagan"
    preguntar diapago    "dia de pago (1-31; el 1o si es quincena)"
    preguntar diapago2   "2o dia de pago (solo si es quincena)"
    preguntar inicio     "fecha de ingreso (AAAA-MM-DD)"
    preguntar agdias     "dias de aguinaldo (ej: 15)"
    preguntar vacdias    "dias de vacaciones (ej: 12)"
    preguntar primapct   "prima vacacional % (ej: 25)"
    preguntar destpct    "% del aguinaldo al prestamo (0-100)"
    echo "fuente: recibo-nomina | carta-oferta | declarado"
    preguntar fuente     "fuente (vacio = sin verificar)"
    ARGS=(set-ingreso --etiqueta "$etiqueta" --db "$DB" --store "$STORE")
    agregar modalidad "$modalidad"
    agregar bruto "$bruto"
    agregar neto "$neto"
    agregar periodicidad-pago "$periodo"
    agregar dia-pago "$diapago"
    agregar dia-pago-2 "$diapago2"
    agregar inicio "$inicio"
    agregar aguinaldo-dias "$agdias"
    agregar dias-vacaciones "$vacdias"
    agregar prima-pct "$primapct"
    agregar pct-destinado-aguinaldo "$destpct"
    agregar fuente "$fuente"
    node "$CLI" "${ARGS[@]}"
    ;;

  prestacion)
    echo "PRESTACION — Enter vacío = no lo declaro"
    preguntar etiqueta  "etiqueta (ej: fondo-pareja)"
    preguntar titular   "titular (etiqueta de un ingreso ya dado)"
    echo "tipo: fondo_ahorro | vales | prima_vacacional | bono"
    preguntar tipo      "tipo"
    echo "clase: entrada-real | transferencia-interna"
    echo "       reduce-vida | latente"
    preguntar clase     "clase de flujo"
    preguntar monto     "monto (si es un importe fijo)"
    preguntar pctpropia "% aporte propio (ej: 6.5)"
    preguntar pctpatron "% aporte patronal"
    preguntar cadencia  "cadencia (quincenal|mensual|anual|AAAA-MM)"
    preguntar desde     "desde (AAAA-MM; obliga en reduce-vida)"
    preguntar destino   "cuenta destino (si transferencia-interna)"
    echo "base: neto-ya-descuenta-aporte"
    echo "      neto-incluye-aporte"
    preguntar baseneto  "base del neto (si es fondo de ahorro)"
    echo "meses en que se puede sacar: MM[,MM] (ej: 12,01)"
    preguntar disponen  "dispone en (meses; vacio = no declarado)"
    preguntar dispo     "otra condicion para sacarlo (texto libre)"
    preguntar fuente    "fuente (vacio = sin verificar)"
    ARGS=(set-prestacion --etiqueta "$etiqueta" --db "$DB" --store "$STORE")
    agregar titular "$titular"
    agregar tipo "$tipo"
    agregar clase-flujo "$clase"
    agregar monto "$monto"
    agregar pct-propia "$pctpropia"
    agregar pct-patronal "$pctpatron"
    agregar cadencia "$cadencia"
    agregar desde "$desde"
    agregar cuenta-destino "$destino"
    agregar base-neto "$baseneto"
    agregar dispone-en "$disponen"
    agregar disponibilidad "$dispo"
    agregar fuente "$fuente"
    node "$CLI" "${ARGS[@]}"
    ;;

  recuperar)
    # El valor de agosto sale en TU pantalla (/dev/tty), no por la salida de este guion. Pregunta
    # todo lo que la entidad nueva necesita y agosto no tiene, y escribe por `set-ingreso` sólo
    # con tu «sí». Las reglas viven en `scripts/lib/ingreso-legado.mjs`, no acá.
    node scripts/recuperar-ingreso.mjs --db "$DB" --store "$STORE"
    ;;

  ver)
    # La ÚNICA salida de este guion que puede volver entera al agente: etiquetas, nombres
    # de campo y marcas de verificación. Ni un peso (mismo criterio que `senalar-ocr.sh ver`).
    node scripts/verificar.mjs listar --db "$DB"
    ;;

  *)
    echo "uso:"
    echo "  ops/perfil.sh migrar"
    echo "  ops/perfil.sh ingreso"
    echo "  ops/perfil.sh prestacion"
    echo "  ops/perfil.sh ver"
    echo "  ops/perfil.sh recuperar"
    exit 2
    ;;
esac
