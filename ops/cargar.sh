#!/bin/sh
# cargar — meter al ledger los estados que ya están en tu disco, con líneas que entran
# en tu terminal.
#
# POR QUÉ EXISTE. La invocación real de la ingesta mide más de 100 caracteres:
#
#   node scripts/ingesta-pdf.mjs --file data/estados_cuenta/bbva/2025-12.pdf \
#        --institucion bbva --periodo 2025-12
#
# Tu terminal mide ~56 columnas, así que al pegarla zsh mete un salto DE VERDAD y corre DOS
# comandos — el primero truncado y el segundo basura. Es el mismo defecto que ya cerraron
# `ops/verificar.sh`, `ops/dev/senalar-ocr.sh` y `ops/formulario.sh`; acá bloqueaba decenas de
# documentos a la vez, y por eso tus tableros miran una fracción de tu vida financiera.
#
# Uso (una línea, sin variables):
#   sh ops/cargar.sh                 ← qué se puede cargar hoy (no carga nada)
#   sh ops/cargar.sh bbva 2025-12    ← carga ESE mes de ESE emisor
#   sh ops/cargar.sh bbva 2025-12 19 ← …con día de corte, si la ingesta lo pide
#   sh ops/cargar.sh todo            ← todos los de la lista, uno por uno
#   sh ops/cargar.sh ocr sant 2026-01 ← un PDF de IMAGEN, leído por OCR (ver abajo)
#   sh ops/cargar.sh ocr sant 2026-01 dpi 450 ← …a una resolución explícita
#   sh ops/cargar.sh ocr todo        ← todos los de OCR, cada uno con SU cuadre
#   sh ops/cargar.sh pagina          ← el mapa por cuenta, para leerlo del teléfono
#   sh ops/cargar.sh medir           ← el fill rate de los pendientes (no carga nada)
#   sh ops/cargar.sh medir sant 2026-01 ← …de UN mes (con `rehacer` al final, lo relee)
#
# EL FILL RATE (`medir`). Lee en DRY-RUN cada mes que el plan ofrece, de a uno, con la lectura
# de producción de su perfil y la de refuerzo si la declara, y guarda por sha qué porcentaje de
# los totales que el estado declara explica su detalle, por lado (cargos y abonos). El mapa, el
# plan y la página lo muestran debajo de cada mes pendiente. Es una MEDICIÓN para saber qué
# tan cerca está cada mes, NO un veredicto: un 100% puede esconder filas mal leídas que se
# compensan. No escribe al ledger, no carga nada y no cambia la regla del cuadre exacto.
#
# LA PÁGINA (`pagina`). El mismo mapa que imprime este guion sin argumentos —qué meses de
# cada tarjeta y cada cuenta están adentro y cuáles no— escrito en `output/cobertura.html`:
# local, sin red, sin JavaScript, y sin un solo monto. No carga nada ni mueve un archivo;
# es la MISMA lectura, en una superficie que se lee con el teléfono en la mano.
#
# El emisor NO es la ruta de la carpeta: es el alias corto que imprime el plan (`bbva`,
# `amex2`). Lo resuelve `cargar.mjs plan-item`, nunca este guion — dos listas que se
# derivan por separado se desalinean, y una desalineada ingiere el archivo equivocado.
#
# ESTE GUION NO DECIDE NADA. Arma la línea larga y la corre; quién entra y quién no lo
# decide `ingesta-pdf` sobre los bytes: perfil, aserción de saldo, CUADRE contra los totales
# que declara el propio estado, dedup por hash y mes congelado. Un estado que no cuadra NO
# entra, acá tampoco. No existe un `--force` en este guion, a propósito.
#
# EL OCR (`ocr`). Santander y HSBC mandan PDFs de IMAGEN: sin capa de texto, el lector no ve
# nada, y así quedaban 43 de tus 47 documentos — listados con su motivo y sin puerta. La
# puerta es ésta, y NO afloja nada:
#   · Se ESCRIBE la palabra `ocr`. No hay default, no hay respaldo silencioso cuando la capa
#     de texto falla, y `todo` NO lo toca: el plan que consume la tanda ni siquiera ve los de
#     imagen. Una tanda que OCReara sola volvería decenas de archivos ilegibles en plausibles.
#   · El juez sigue siendo el mismo, sobre lo leído: perfil, aserción, CUADRE, dedup y
#     congelado. Un OCR que no cuadra NO entra, con su motivo, igual que cualquier otro.
#   · Un documento por OCR no vale menos, pero se mira distinto: es una LECTURA del estado,
#     no el estado. Por eso su saldo NUNCA nace verificado (`lectura-por-ocr`) y la ingesta
#     te dice cuántas palabras dudó. Si un dígito salió mal, el cuadre es lo que lo caza.
#   · Un mes que ya tiene un archivo CON capa de texto no se ofrece por OCR: leer el texto
#     siempre gana sobre una lectura.
#   · Algunos emisores se leen SIN SU CAPA DE TRAZOS (hoy sólo HSBC, y está medido por qué):
#     sus PDFs traen las rayas de la tabla como objetos vectoriales que el rasterizador pinta
#     ENCIMA del importe. Lo declara el PERFIL, no una bandera, y la ingesta lo IMPRIME: si
#     una corrida no dice "capa de trazos: QUITADA", se leyó con todas las capas.
# El plan te da la línea de cada uno; no hace falta que la inventes.
#
# CARGAR DOS VECES ES SEGURO. El dedup por hash del archivo rechaza el segundo intento
# ([estado-ya-ingerido]) sin escribir una fila. Por eso `todo` se puede repetir después de
# bajar estados nuevos: los ya cargados ni aparecen en el plan, y si aparecieran rebotarían.
#
# EL AGENTE SIGUE CIEGO: la salida de la ingesta es leak-safe por construcción (conteos,
# clases y motivos en kebab, cero montos y cero descripciones). Los nombres de archivo salen
# sólo acá, en TU terminal.

set -eu

A="${1:-}"
B="${2:-}"
CORTE="${3:-}"
DPI=""

# El carril del OCR corre los argumentos uno a la derecha:
# `ocr <emisor> <mes> [corte] [dpi N]`. `dpi` se escribe para que N no pueda confundirse con
# el corte; ambos siguen siendo argumentos cortos del atajo. Sin `dpi`, la ingesta conserva su
# resolución de siempre. Se normaliza ACÁ, una vez, y `VIA` es lo único que el resto mira.
VIA=""
LOTE_OCR=""
if [ "$A" = "ocr" ]; then
  VIA="--ocr"
  if [ "${2:-}" = "todo" ]; then
    [ -z "${3:-}" ] || {
      echo "uso: sh ops/cargar.sh ocr todo" >&2
      exit 2
    }
    LOTE_OCR="1"
    A="todo"
    B=""
    CORTE=""
  else
    A="${2:-}"
    B="${3:-}"
    EXTRA1="${4:-}"
    EXTRA2="${5:-}"
    EXTRA3="${6:-}"
    EXTRA4="${7:-}"
    if [ "$EXTRA1" = "dpi" ]; then
      CORTE=""
      DPI="$EXTRA2"
      [ -z "$EXTRA3" ] && [ -z "$EXTRA4" ] || {
        echo "argumento inesperado después del dpi: '${EXTRA3:-$EXTRA4}'" >&2
        exit 2
      }
    else
      CORTE="$EXTRA1"
      if [ "$EXTRA2" = "dpi" ]; then
        DPI="$EXTRA3"
        [ -z "$EXTRA4" ] || {
          echo "argumento inesperado después del dpi: '$EXTRA4'" >&2
          exit 2
        }
      else
        [ -z "$EXTRA2" ] && [ -z "$EXTRA3" ] && [ -z "$EXTRA4" ] || {
          echo "argumento inesperado: '${EXTRA2:-${EXTRA3:-$EXTRA4}}'" >&2
          exit 2
        }
      fi
    fi
  fi
  [ -n "$LOTE_OCR" ] || { [ -n "$A" ] && [ -n "$B" ]; } || {
    echo "uso: sh ops/cargar.sh ocr <emisor> <YYYY-MM> [corte] [dpi N]" >&2
    echo "     sh ops/cargar.sh ocr todo" >&2
    echo "     (los emisores y meses que aceptan OCR salen en:" >&2
    echo "      sh ops/cargar.sh)" >&2
    exit 2
  }
  if [ -n "$DPI" ]; then
    case "$DPI" in *[!0-9]*)
      echo "dpi inválido: '$DPI' (debe ser un entero positivo)" >&2
      exit 2 ;;
    esac
    [ "$DPI" -gt 0 ] || {
      echo "dpi inválido: '$DPI' (debe ser un entero positivo)" >&2
      exit 2
    }
  elif [ "${EXTRA1:-}" = "dpi" ] || [ "${EXTRA2:-}" = "dpi" ]; then
    echo "dpi inválido: '' (debe ser un entero positivo)" >&2
    exit 2
  fi
fi

[ -f scripts/cargar.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

# FC_RAIZ / FC_DB — existen para el FALSADOR (`tests/herramientas/falsar-cargar.sh`), que
# corre este guion entero contra un árbol SINTÉTICO y una db de /tmp. Sin ellos no habría
# forma de probar el guion sin abrir un estado real. Vacíos = el repo y su ledger, que es lo
# que pasa siempre que el capitán lo corre. Misma convención que `FC_NODE` en el canary.
# Se arman con condicionales y no interpolando una cadena de banderas: una ruta con espacios se
# partiría en dos argumentos y `--raiz` se quedaría con la mitad.
mapa() {
  if [ -n "${FC_RAIZ:-}" ] && [ -n "${FC_DB:-}" ]; then node scripts/cargar.mjs "$@" --raiz "$FC_RAIZ" --db "$FC_DB"
  elif [ -n "${FC_RAIZ:-}" ]; then node scripts/cargar.mjs "$@" --raiz "$FC_RAIZ"
  elif [ -n "${FC_DB:-}" ]; then node scripts/cargar.mjs "$@" --db "$FC_DB"
  else node scripts/cargar.mjs "$@"; fi
}
ingerir() {
  if [ -z "${FC_DB:-}" ]; then node scripts/ingesta-pdf.mjs "$@" </dev/null
  else node scripts/ingesta-pdf.mjs "$@" --db "$FC_DB" </dev/null; fi
}

plan() { mapa plan; }

# ── una carga: emisor + mes ──────────────────────────────────────────────────
# La ruta, la institución REAL (la carpeta, que no es lo mismo que el alias ni que la
# cuenta) y el perfil los resuelve el plan. Acá sólo se arma la línea.
#
# La VÍA (`$VIA`: vacío o `--ocr`) se le pasa TAMBIÉN al resolutor, no sólo a la ingesta. Las
# dos listas del plan son disjuntas, así que pedir por la vía equivocada no cae a la otra: se
# rechaza nombrado. Sin eso, `ocr bbva 2025-12` habría rasterizado un PDF que ya tiene texto.
cargar_uno() {
  _alias="$1"; _mes="$2"
  # shellcheck disable=SC2086
  _linea=$(mapa plan-item --emisor "$_alias" --periodo "$_mes" $VIA) || return 2
  _file=$(printf '%s\n' "$_linea" | cut -f1)
  _inst=$(printf '%s\n' "$_linea" | cut -f2)
  _perf=$(printf '%s\n' "$_linea" | cut -f3)
  if [ -n "$VIA" ]; then
    echo "cargando por OCR: $_inst $_mes (perfil $_perf)"
    echo "  lo que entra es una LECTURA del estado, no el estado. El cuadre contra sus"
    echo "  propios totales decide igual, y el saldo no va a nacer verificado."
  else
    echo "cargando: $_inst $_mes (perfil $_perf)"
  fi
  set -- --file "$_file" --institucion "$_inst" --periodo "$_mes"
  [ -z "$CORTE" ] || set -- "$@" --corte "$CORTE"
  [ -z "$DPI" ] || set -- "$@" --dpi "$DPI"
  [ -z "$VIA" ] || set -- "$@" "$VIA"
  ingerir "$@"
}

# ── una tanda: la lista cambia de carril; el juez, no ────────────────────────────────────
# `_via` sólo puede ser vacío o `--ocr`, y llega desde dos despachos escritos abajo.
# Cada vuelta invoca `ingesta-pdf` por separado: un rechazo se resume y la siguiente sigue.
cargar_lote() {
  _via="$1"
  TSV=$(mktemp -t cargar-plan) || exit 1
  trap 'rm -f "$TSV"' EXIT INT TERM HUP
  chmod 600 "$TSV"
  # shellcheck disable=SC2086
  mapa plan --tsv $_via > "$TSV"
  N=$(wc -l < "$TSV" | tr -d ' ')
  if [ "$N" = "0" ]; then
    echo "no hay nada que cargar. El plan completo:"
    echo
    plan
    return 0
  fi

  echo "van a intentarse $N documento(s), uno por uno:"
  cut -f1,2 "$TSV" | sed 's/	/ /; s/^/  /'
  printf 'seguir? [s/N]: '
  read -r OK
  case "$OK" in s|S|si|SI|Si|y|Y) ;; *) echo "cancelado. Cero cambios."; return 0 ;; esac
  echo

  OK_N=0; MAL_N=0; FALLOS=""
  # PERF se lee sin usarse a propósito: es el 5º campo del TSV, y sin nombrarlo `read` se lo
  # metería dentro de INST. El plan ya resolvió el perfil; la ingesta lo vuelve a derivar sola.
  # shellcheck disable=SC2034
  while IFS='	' read -r ALIAS MES FILE INST PERF; do
    [ -n "${FILE:-}" ] || continue
    # Una invocación por documento conserva SU cuadre y SU transacción. La salida completa vive
    # sólo en memoria: el resumen extrae metadatos leak-safe y jamás escribe un log con montos.
    # shellcheck disable=SC2086
    SALIDA=$(ingerir --file "$FILE" --institucion "$INST" --periodo "$MES" $_via 2>&1) && RC=0 || RC=$?
    # El acuse lo lee UNA función (`acuseDeIngesta`, la misma de la app local): una línea
    # `filas⇥motivo`. Antes eran dos `sed` acá, y un segundo lector del mismo texto se separa.
    ACUSE=$(printf '%s\n' "$SALIDA" | node scripts/cargar.mjs acuse --codigo "$RC")
    if [ "$RC" = "0" ]; then
      FILAS=$(printf '%s\n' "$ACUSE" | cut -f1)
      echo "  ✓ $INST $MES  (${FILAS:-?} filas)"
      OK_N=$((OK_N + 1))
    else
      MOTIVO=$(printf '%s\n' "$ACUSE" | cut -f2)
      echo "  ✗ $INST $MES  [${MOTIVO:-rechazado}]  — NO entró, cero filas"
      MAL_N=$((MAL_N + 1))
      FALLOS="$FALLOS
    $ALIAS $MES  [${MOTIVO:-rechazado}]"
    fi
  done < "$TSV"

  echo
  echo "resumen: $OK_N ingerido(s) · $MAL_N rechazado(s) de $N"
  if [ "$MAL_N" != "0" ]; then
    echo "  los que NO entraron (y siguen sin entrar — nada se forzó):$FALLOS"
    echo
    echo "  para ver el porqué completo de uno, córrelo solo:"
    if [ -n "$_via" ]; then echo "    sh ops/cargar.sh ocr <emisor> <mes>"
    else echo "    sh ops/cargar.sh <emisor> <mes>"; fi
  fi
  echo
  echo "  el mapa después de esto:  node scripts/cargar.mjs"
  [ "$MAL_N" = "0" ]
}

# El lote OCR sólo existe detrás de las DOS palabras explícitas `ocr todo`. `todo` a secas
# llega al otro despacho y le pasa una vía vacía a la misma mecánica.
if [ -n "$LOTE_OCR" ]; then
  cargar_lote "--ocr"
  exit $?
fi

# Una carga OCR individual NO pasa por el despacho de abajo: después de separar `ocr todo`,
# cualquier otra forma `ocr <emisor> <mes>` se resuelve aquí. Un emisor que se llama igual que
# un subcomando no puede desviar la corrida.
if [ -n "$VIA" ]; then
  cargar_uno "$A" "$B"
  exit $?
fi

case "$A" in
  ""|plan)
    plan
    exit 0 ;;

  # `pagina` va en el despacho y no cae al comodín de abajo a propósito: ahí se lo tomaría por
  # un EMISOR y pediría un mes. Sólo lectura, como `plan`; lo único que escribe es output/.
  pagina)
    mapa pagina --abrir
    exit $? ;;

  # `medir` también va antes del comodín. Sólo lectura de los PDFs y del ledger; lo único que
  # escribe es el caché de mediciones (data/, gitignored). Un OCR a la vez: `cargar.mjs` es
  # síncrono, así que nunca hay dos rasterizaciones en paralelo.
  # Acá los posicionales se leen otra vez: `medir <emisor> <mes> [rehacer]` (B = emisor y
  # CORTE = mes, porque el atajo de siempre los reparte así).
  medir)
    REHACER="${4:-}"
    if [ -n "$REHACER" ] && [ "$REHACER" != "rehacer" ] || [ -n "${5:-}" ] || { [ -n "$B" ] && [ -z "$CORTE" ]; }; then
      echo "uso: sh ops/cargar.sh medir [<emisor> <YYYY-MM> [rehacer]]" >&2
      exit 2
    fi
    if [ -z "$B" ]; then mapa medir
    elif [ -z "$REHACER" ]; then mapa medir --emisor "$B" --periodo "$CORTE"
    else mapa medir --emisor "$B" --periodo "$CORTE" --rehacer
    fi
    exit $? ;;

  todo)
    cargar_lote ""
    exit $? ;;

  -h|--help|ayuda)
    sed -n '2,64p' "$0" | sed 's/^# \{0,1\}//'
    exit 0 ;;

  *)
    case "$B" in
      ''|*[!0-9-]*)
        echo "uso: sh ops/cargar.sh <emisor> <YYYY-MM> [corte]" >&2
        echo "     sh ops/cargar.sh todo" >&2
        echo "     sh ops/cargar.sh ocr <emisor> <YYYY-MM> [corte] [dpi N]" >&2
        echo "     sh ops/cargar.sh ocr todo" >&2
        echo "         (un PDF de IMAGEN; nunca solo)" >&2
        echo "     sh ops/cargar.sh pagina   (el mapa por cuenta)" >&2
        echo "     sh ops/cargar.sh medir    (fill rate de los pendientes)" >&2
        echo "     sh ops/cargar.sh          (ver el plan)" >&2
        exit 2 ;;
    esac
    cargar_uno "$A" "$B"
    exit $? ;;
esac
