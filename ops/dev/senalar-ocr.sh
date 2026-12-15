#!/bin/sh
# senalar-ocr — señalar un dato en un estado que llega como IMAGEN (Santander, HSBC),
# en comandos que entran en una terminal angosta.
#
# POR QUÉ EXISTE. La invocación real de `señalar` no cabe en 40 columnas: lleva ruta,
# etiqueta, campo, emisor y banderas. Pegada a mano se parte en dos líneas y la segunda
# mitad se ejecuta como otro comando. Todo lo que este script hace es preguntar en TU
# terminal lo que el agente no puede saber (cuál carpeta, cuál mes, cuál tarjeta) y
# armar la línea larga por vos. No lee, no guarda y no imprime nada por su cuenta.
#
# EL AGENTE SIGUE CIEGO: lo único que sale de acá para él es la salida de `ver`
# (--inspeccionar, formas y conteos, cero contenido) y el "listo" de señalar.
#
# Uso (una línea, sin variables):
#   sh ops/dev/senalar-ocr.sh ver hsbc
#   sh ops/dev/senalar-ocr.sh tasa hsbc
#   sh ops/dev/senalar-ocr.sh saldo santander
#
# El tercer argumento (la etiqueta de la tarjeta o cuenta en el modelo) es OPCIONAL: si no
# viene, se pregunta. `ops/verificar.sh` sí lo pasa, porque ya sabe de qué entidad es el hueco.
#
#   ver   → perfila el archivo (leak-safe): páginas, filas y FORMAS de fila. Es lo único
#           de esta lista que se le puede pasar al agente entero.
#   tasa | corte | pago | cat | pago_minimo → campos de una TARJETA DE CRÉDITO. Te lista los candidatos y
#           vos elegís el número. El script escribe solo (perfiles.json + el modelo).
#   saldo → el ÚNICO campo de una CUENTA CORRIENTE (débito): la de Santander por donde
#           entra el sueldo. No tiene corte ni tasa que señalar, así que no se piden.
#           Guarda con `set-cuenta`, no con `set-tarjeta`.
#
# El CAMINO (capa de texto vs OCR) NO se elige a mano: se mide sobre el archivo elegido.
# Un PDF con texto se lee por su texto —siempre mejor que una lectura— y uno de imagen
# por OCR. Así el mismo comando sirve para los dos bancos sin que nadie adivine cuál es cuál.

set -eu

CAMPO="${1:-}"
EMISOR="${2:-}"
ETQ="${3:-}"
RAIZ="$(node scripts/hogar-unidad.mjs ruta data/estados_cuenta)"

case "$CAMPO" in
  ver|tasa|corte|pago|cat|pago_minimo|saldo) ;;
  *)
    echo "uso:" >&2
    echo "  sh ops/dev/senalar-ocr.sh <campo> <emisor> [etq]" >&2
    echo "campos: ver tasa corte pago cat" >&2
    echo "        pago_minimo saldo" >&2
    echo "  tasa|corte|pago|cat = tarjeta" >&2
    echo "  pago_minimo         = tarjeta" >&2
    echo "  saldo               = cuenta debito" >&2
    echo "ej:" >&2
    echo "  sh ops/dev/senalar-ocr.sh saldo santander" >&2
    exit 2 ;;
esac
[ -n "$EMISOR" ] || { echo "falta el emisor (ej: hsbc, santander)" >&2; exit 2; }
[ -d "$RAIZ" ] || { echo "no encuentro $RAIZ — corre esto desde la raíz del repo" >&2; exit 2; }

# ── 1. la entidad, ANTES de buscar sus documentos ────────────────────────────
# La ENTIDAD depende del campo: `saldo` vive en una cuenta, el resto en una tarjeta. `ver`
# sólo perfila un PDF y puede seguir sin etiqueta cuando la carpeta es plana; ante subcarpetas
# no resueltas, el buscador se niega en vez de elegir una.
if [ "$CAMPO" = "saldo" ]; then
  QUE="cuenta"
else
  QUE="tarjeta"
fi
if [ "$CAMPO" != "ver" ]; then
  # `ops/verificar.sh` ya pasa la etiqueta ($3). La invocación manual la pregunta AQUÍ,
  # antes de resolver la carpeta: pedirla después permitía listar estados de una hermana.
  if [ -z "$ETQ" ]; then
    printf 'etiqueta de la %s EN EL MODELO: ' "$QUE"
    read -r ETQ
  fi
  [ -n "$ETQ" ] || { echo "sin etiqueta no sé qué documentos corresponden — no se escribió nada" >&2; exit 2; }
fi

# ── 2. la carpeta y sus PDFs, por la MISMA regla que usa el formulario ────────
# Coincidencia exacta de institución y de etiqueta; soporta carpeta plana y subcarpeta por
# tarjeta. El CLI nombra banco ausente, carpeta vacía y ambigüedad como casos distintos.
ARCHIVOS=$(node scripts/documentos-verificacion.mjs \
  --raiz "$RAIZ" --institucion "$EMISOR" --etiqueta "$ETQ")
CARPETA=$(dirname "$(printf '%s\n' "$ARCHIVOS" | head -n 1)")
echo "estados en $CARPETA:"
printf '%s\n' "$ARCHIVOS" | nl -w3 -s'.  '
printf 'número del estado (Enter = el último): '
read -r j
if [ -z "$j" ]; then
  FILE=$(printf '%s\n' "$ARCHIVOS" | tail -n 1)
else
  FILE=$(printf '%s\n' "$ARCHIVOS" | sed -n "${j}p")
fi
[ -n "$FILE" ] || { echo "número fuera de la lista" >&2; exit 2; }

# ── 3. el camino, MEDIDO sobre ese archivo (no declarado) ────────────────────
# Mismo criterio que checklist.mjs: si el PDF no entrega texto, es una imagen.
LETRAS=$(pdftotext "$FILE" - 2>/dev/null | tr -d '[:space:]' | wc -c | tr -d ' ')
if [ "$LETRAS" -gt 200 ]; then
  MODO=""
  echo "camino: CAPA DE TEXTO ($LETRAS caracteres) — no hace falta OCR."
else
  MODO="--ocr"
  echo "camino: OCR (el PDF no trae texto: es una imagen)."
fi

# ── 4. correr ────────────────────────────────────────────────────────────────
if [ "$CAMPO" = "ver" ]; then
  echo
  # shellcheck disable=SC2086
  exec node scripts/ingesta-pdf.mjs --file "$FILE" --inspeccionar $MODO
fi

echo "$QUE EN EL MODELO: $ETQ"
# El emisor es la BOLSA donde vive la regla aprendida, y dos tarjetas del mismo banco la
# comparten (likeu y Fiesta Rewards → santander). Por eso se pregunta aparte de la etiqueta:
# confundirlas es lo que hacía que la regla de un banco pisara la del otro.
# La carpeta de una cuenta de débito es
# `_cuentas/<banco>`: su PRIMER segmento es
# `_cuentas`, que como emisor sale `-cuentas`
# y RE_EMISOR lo rechaza (empieza con guión)
# ⇒ señalar abortaba antes de preguntar
# nada. El banco es el 2º segmento, misma
# regla 1 que `claveDePerfil`.
REL=$(printf '%s' "$CARPETA" | sed "s|^$RAIZ/||")
case "$REL" in
  _cuentas/*) SEG=$(printf '%s' "$REL" | cut -d/ -f2) ;;
  *)          SEG=$(printf '%s' "$REL" | cut -d/ -f1) ;;
esac
SUG=$(printf '%s' "$SEG" | tr '[:upper:]' '[:lower:]' | tr ' _' '--')
printf 'emisor (bolsa de la regla) [%s]: ' "$SUG"
read -r EMI
[ -n "$EMI" ] || EMI="$SUG"

echo
# shellcheck disable=SC2086
exec node scripts/señalar.mjs --file "$FILE" --etiqueta "$ETQ" --campo "$CAMPO" --emisor "$EMI" $MODO
