#!/bin/sh
# corregir — arreglar un estado que no entra, en líneas que entran en tu terminal.
#
# POR QUÉ EXISTE. Cuando el lector se equivoca, el mes entero se queda afuera. Hay dos formas de
# arreglarlo, y las dos viven acá:
#
#   sh ops/dev/corregir.sh ver <emisor> <mes>      ← qué filas acusa el sistema (NO escribe nada)
#   sh ops/dev/corregir.sh auto <emisor> <mes>     ← que la MÁQUINA lo intente sola
#   sh ops/dev/corregir.sh ver <emisor> <mes> dpi 450 ← diagnóstico a resolución explícita
#   sh ops/dev/corregir.sh fila <emisor> <mes>     ← vos tecleás el importe de UNA fila
#   sh ops/dev/corregir.sh manual <emisor> <mes>   ← vos corregís lo que la máquina no pudo (5 causas)
#   sh ops/dev/corregir.sh manual <emisor> <mes> refuerzo  ← lo mismo, arrancando desde la lectura
#                                                         del REFUERZO que declara el perfil
#   sh ops/dev/corregir.sh resumen                 ← qué aprendió el sistema de tus correcciones
#
# `ver` y `auto` son DIAGNÓSTICO/reintento de la MÁQUINA: la doble lectura (otra segmentación del
# mismo ráster) y la cadena de saldo corrido. No escriben un byte salvo `auto` cuando con sus
# propuestas el mes CUADRA EXACTO. `fila` y `manual` son ESCRITURA del CAPITÁN: vos tenés el papel
# delante y tecleás la corrección. La diferencia entre diagnóstico y escritura es la que importa:
# la máquina PROPONE, vos DECIDÍS.
#
# `fila` es compatibilidad: equivale a entrar al flujo manual con `importe-mal-leido`
# preseleccionado. Es para una tarjeta SIN cadena de saldo que acuse la fila —la limitación que
# este carril levanta— y también para el débito. `manual` te deja elegir entre las CINCO causas
# cerradas (SPEC-F2§MANUAL): `fila-ausente`, `importe-mal-leido`, `fecha-mal-leida`,
# `sin-asercion` y `direccion-mal-leida` (un abono leído como cargo, o al revés: sólo pide la
# FILA y le invierte la dirección). Se combinan en la misma sesión, y desde `fila` también: después
# del importe vuelve a preguntar la causa. No hay motivo libre: si ninguna aplica, termina en
# `modo-no-soportado` sin escribir nada.
#
# EL JUEZ NO CAMBIA. Toda corrección —de la máquina o tuya— pasa por el MISMO árbitro de siempre:
# `asercionSeriaPosible`, `verificarContraTotales` con tolerancia CERO, y los dos lados de la
# composición. TODO O NADA: si el conjunto no cuadra EXACTO, no se escribe ni el ledger ni el
# aprendizaje. No hay bandera para forzarlo, y no la va a haber.
#
# EL AGENTE SIGUE CIEGO. Lo que sale de acá para él son referencias de fila, causas y conteos.
# Los IMPORTES los tecleás vos, en tu terminal, y van directo al ledger. El REGISTRO DE
# APRENDIZAJE (`resumen`) guarda la CAUSA y la FORMA del error —para los importes y fechas, sólo
# el glifo que cambió; para una dirección, hacia dónde y si la fila traía ancla de clase—, jamás el
# importe, la descripción, la fecha ni el token completo. El valor
# corregido vive UNA sola vez, en sus tablas normales.
#
# EL APRENDIZAJE. Cada corrección exitosa deja UNA fila en `aprendizaje_ingesta`, dentro del ledger
# privado. `resumen` la agrega por causa para orientar el próximo arreglo de OCR. Ingesta, aserción
# y aprendizaje se escriben en UNA transacción SQLite: un fallo a mitad revierte las dos partes.
#
# `refuerzo` (4ª palabra, sólo `manual` y `fila`): el carril arranca desde la lectura del
# REFUERZO del detalle que declara el PERFIL (`refuerzoDetalleOcr`; hoy Vision 600 en las tarjetas
# Santander) en vez de la de producción. MEDIDO (2026-10-04, meses pendientes de santander-crédito):
# la lectura de producción es la que más importes infla en esa familia, y corregir sobre ella pide
# un orden de magnitud más filas que sobre la del refuerzo. El motor y el dpi NO se escriben acá:
# `ingesta-pdf --base-refuerzo` los toma del perfil, así que este guion no puede discrepar de él.
# Un perfil sin refuerzo se rechaza nombrado (`perfil-sin-refuerzo`), sin escribir nada. Cuesta
# una lectura OCR pesada: no la corras en paralelo con otra. Si el perfil declara la franja
# (`relecturaFranjaOcr`, §B11-FRANJA), esa base llega con las celdas de fecha y descripción que el
# refuerzo dejó VACÍAS rellenadas por su relectura: es sólo relleno, y la terminal lo anuncia.
#
# LA RESOLUCIÓN ES DEL PLAN, NO DE ESTE GUION. El alias (`bbva`, `captacion`) lo resuelve
# `cargar.mjs plan-item`, igual que `ops/cargar.sh`. Dos listas que se derivan por separado se
# desalinean, y una desalineada corrige el documento equivocado.

set -eu

MODO="${1:-}"
EMISOR="${2:-}"
MES="${3:-}"
ARG4="${4:-}"
ARG5="${5:-}"
ARG6="${6:-}"
BASE=""
DPI=""
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"

[ -f scripts/cargar.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

# FC_RAIZ / FC_DB — para el FALSADOR (tests/herramientas/falsar-correccion-manual.sh), que corre
# este guion contra un árbol SINTÉTICO y una db de /tmp. Vacíos = el repo y su ledger.
mapa() {
  if [ -n "${FC_RAIZ:-}" ] && [ -n "${FC_DB:-}" ]; then node scripts/cargar.mjs "$@" --raiz "$FC_RAIZ" --db "$FC_DB"
  elif [ -n "${FC_RAIZ:-}" ]; then node scripts/cargar.mjs "$@" --raiz "$FC_RAIZ"
  elif [ -n "${FC_DB:-}" ]; then node scripts/cargar.mjs "$@" --db "$FC_DB"
  else node scripts/cargar.mjs "$@"; fi
}

case "$MODO" in
  ver|auto|fila|manual|resumen) ;;
  *)
    echo "uso:" >&2
    echo "  sh ops/dev/corregir.sh ver    <emisor> <mes> [dpi N]" >&2
    echo "  sh ops/dev/corregir.sh auto   <emisor> <mes> [dpi N]" >&2
    echo "  sh ops/dev/corregir.sh fila   <emisor> <mes> [dpi N]" >&2
    echo "  sh ops/dev/corregir.sh manual <emisor> <mes> [refuerzo]" >&2
    echo "  sh ops/dev/corregir.sh resumen [--por-perfil] [--glifos]" >&2
    echo "" >&2
    echo "  ver     = qué filas acusa el sistema (NO escribe nada)" >&2
    echo "  auto    = que lo intente la máquina (doble lectura + cadena de saldo)" >&2
    echo "  fila    = tecleas el importe de UNA fila, incluso PERDIDA si aparece listada" >&2
    echo "            (compatibilidad, = manual con importe-mal-leido)" >&2
    echo "  manual  = corriges tú contra el papel, con las CINCO causas cerradas" >&2
    echo "  refuerzo = (manual|fila) arrancar desde la lectura de refuerzo del perfil" >&2
    echo "  dpi N   = usar una resolución OCR explícita (entero positivo)" >&2
    echo "  resumen = qué aprendió el sistema de tus correcciones (sólo lectura)" >&2
    echo "ej:" >&2
    echo "  sh ops/dev/corregir.sh manual captacion 2026-01" >&2
    echo "  sh ops/dev/corregir.sh ver corriente 2026-01 dpi 450" >&2
    echo "  sh ops/dev/corregir.sh manual likeu 2026-03 refuerzo" >&2
    echo "  sh ops/dev/corregir.sh resumen --glifos" >&2
    exit 2 ;;
esac

# `resumen` no pide emisor ni mes: es la lectura agregada del aprendizaje.
if [ "$MODO" = "resumen" ]; then
  shift
  node scripts/aprendizaje-ingesta.mjs --db "$DB" "$@"
  exit $?
fi

[ -n "$EMISOR" ] || { echo "falta el emisor (ej: captacion, bbva)" >&2; exit 2; }
[ -n "$MES" ] || { echo "falta el mes (YYYY-MM)" >&2; exit 2; }
# La 4ª palabra es cerrada: `refuerzo` cambia la base de lectura y `dpi N` conserva la base pero
# fija su resolución. No pueden combinarse: `--base-refuerzo` toma motor y dpi del perfil.
case "$ARG4" in
  "") ;;
  refuerzo)
    BASE="refuerzo"
    [ -z "$ARG5" ] && [ -z "$ARG6" ] || {
      echo "argumento inesperado después de refuerzo: '${ARG5:-$ARG6}'" >&2; exit 2
    }
    case "$MODO" in manual|fila) ;; *)
      echo "'refuerzo' sólo vale con manual o fila." >&2; exit 2 ;;
    esac ;;
  dpi)
    DPI="$ARG5"
    [ -z "$ARG6" ] || {
      echo "argumento inesperado después del dpi: '$ARG6'" >&2; exit 2
    }
    case "$DPI" in ""|*[!0-9]*)
      echo "dpi inválido: '$DPI' (debe ser un entero positivo)" >&2; exit 2 ;;
    esac
    [ "$DPI" -gt 0 ] || {
      echo "dpi inválido: '$DPI' (debe ser un entero positivo)" >&2; exit 2
    } ;;
  *) echo "palabra desconocida: '$ARG4' (válidas: refuerzo, dpi N)" >&2; exit 2 ;;
esac

# ── la resolución, del PLAN compartido (nunca una heurística de carpetas) ──
# La vía (capa de texto vs OCR) la deciden las DOS listas disjuntas del plan: primero se resuelve
# por la vía de siempre (`pegar`), y si no está ahí, por OCR. `plan-item` emite `ruta` TAB
# `institucion` TAB `perfil`; la institución es la CARPETA (lo que `ingesta-pdf` espera).
VIA=""
if ! _linea=$(mapa plan-item --emisor "$EMISOR" --periodo "$MES" 2>/dev/null); then
  VIA="--ocr"
  _linea=$(mapa plan-item --emisor "$EMISOR" --periodo "$MES" --ocr 2>/dev/null) || {
    echo "no se pudo resolver '$EMISOR' '$MES' por ninguna vía del plan." >&2
    echo "mira qué se puede corregir HOY:  sh ops/cargar.sh" >&2
    exit 1
  }
fi
FILE=$(printf '%s\n' "$_linea" | cut -f1)
INST=$(printf '%s\n' "$_linea" | cut -f2)
[ -n "$FILE" ] && [ -n "$INST" ] || { echo "la resolución del plan vino vacía." >&2; exit 1; }
if [ -n "$DPI" ] && [ -z "$VIA" ]; then
  echo "dpi sin OCR: '$EMISOR' '$MES' tiene capa de texto; no se usa resolución." >&2
  exit 2
fi
echo "documento: $INST $MES"

set -- --file "$FILE" --institucion "$INST" --periodo "$MES"
[ -n "$VIA" ] && set -- "$@" "$VIA"
[ -n "$DPI" ] && set -- "$@" --dpi "$DPI"
[ -n "$BASE" ] && set -- "$@" --base-refuerzo

case "$MODO" in
  ver)
    # Sólo mirar. `--corregir` con una fila imposible dispararía un rechazo antes de mostrar nada,
    # así que se usa `--doble-lectura`, que imprime la acusación y después se planta.
    node scripts/ingesta-pdf.mjs "$@" --db "$DB" --dry-run --doble-lectura --tercer-lector --reconstruir || true
    ;;
  auto)
    echo "el 2o lector relee SOLO las filas acusadas,"
    echo "la columna de saldo del estado propone aparte,"
    echo "y una fila PERDIDA entera se reconstruye si"
    echo "sus dos mitades existen (nunca se inventa)."
    echo "si con eso el mes cuadra EXACTO, se ingiere."
    printf 'sigo? [s/N]: '
    read -r OK
    [ "$OK" = "s" ] || [ "$OK" = "S" ] || { echo "cancelado."; exit 0; }
    node scripts/ingesta-pdf.mjs "$@" --db "$DB" --doble-lectura --tercer-lector --reconstruir
    ;;
  fila)
    # Compatibilidad: el flujo manual con la causa `importe-mal-leido` ya preseleccionada. La
    # evidencia de ENTRADA es tu revisión contra el papel —no la cadena de saldo, que una tarjeta
    # no tiene— y el juez de SALIDA es el mismo de siempre.
    node scripts/ingesta-pdf.mjs "$@" --db "$DB" --manual --manual-modo importe-mal-leido
    ;;
  manual)
    node scripts/ingesta-pdf.mjs "$@" --db "$DB" --manual
    ;;
esac
