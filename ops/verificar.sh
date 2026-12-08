#!/bin/sh
# verificar — cerrar UN hueco del verificador con una línea que entra en tu terminal.
#
# POR QUÉ EXISTE. El plan imprimía la invocación entera de `onboarding-mantenimiento`:
# entre 125 y 188 caracteres. Tu terminal mide ~56 columnas, así que al pegarla se metía un
# salto DE VERDAD y zsh corría DOS comandos — el primero truncado y el segundo basura. Por
# eso la lista de huecos llevaba meses igual: la herramienta te entregaba algo que no se
# podía usar. Acá vos pegás un número y el guion arma la línea larga.
#
# Uso (una línea, sin variables):
#   node scripts/verificar.mjs listar --plan     ← de ahí sale el número
#   sh ops/verificar.sh 13                       ← campo que se SEÑALA en el PDF
#   sh ops/verificar.sh 18                       ← campo cuyo valor YA ESTÁ: se ATESTIGUA
#   sh ops/verificar.sh 20 4500                  ← campo que se TECLEA (o que querés CAMBIAR)
#
# El número es del CAMPO, no del renglón: cerrar uno no renumera los demás.
#
# ATESTIGUAR NO ES RETECLEAR (2026-09-06). Este guion EXIGÍA un valor: sin él, "sin valor no
# hay nada que escribir" y exit 2. Pero los ocho huecos de la mitad de teclear YA tenían su
# número —los tres gastos fijos su monto, los cuatro eventos su deadline, el préstamo su
# tasa—: lo único que les faltaba era la PROCEDENCIA. Con eso, sellar un número correcto
# obligaba a volver a escribirlo, y reteclear un valor bueno es una oportunidad de dedazo que
# cambia en silencio un dato que ya estaba bien, justo mientras se hace el gesto de darle más
# confianza — el acto de verificar corrompiendo lo verificado. Ahora, si el valor ya está, el
# guion te lo MUESTRA, vos lo confirmás, y se escribe SÓLO la procedencia.
#
# LA FUENTE NO SE REGALA, y CONFIRMAR PESA LO MISMO QUE TECLEAR. `estado-de-cuenta` es la
# marca más fuerte del sistema y sólo se usa donde un estado realmente trae ese dato. Donde
# puede venir de más de un lado, este guion PREGUNTA: sellar una declaración como si un
# documento la hubiera confirmado es lavarle la procedencia al dato, y lo haría tu propia
# herramienta. Atestiguar NO es un atajo para saltarse eso: es un atajo para no tocar el valor.
#
# EL AGENTE SIGUE CIEGO. Acá se imprimen etiquetas, campos y fuentes en TU terminal. El VALOR,
# cuando se muestra para que lo confirmes, NO lo imprime este guion: lo escribe
# `verificar mostrar-valor` abriendo /dev/tty directo. Ni stdout ni stderr lo tocan, así que un
# `> archivo`, un `| tee`, un log o un mensaje de estado no se lo pueden llevar — y sin
# terminal ese subcomando se niega en vez de caer a stdout.

set -eu

N="${1:-}"
VALOR="${2:-}"

case "$N" in
  ''|*[!0-9]*)
    echo "uso: sh ops/verificar.sh <numero> [valor]" >&2
    echo "     el numero sale de: node scripts/verificar.mjs listar --plan" >&2
    exit 2 ;;
esac
[ -f scripts/verificar.mjs ] || { echo "corre esto desde la raíz del repo" >&2; exit 2; }

# FC_DB / FC_STORE — existen para el FALSADOR, igual que `FC_RAIZ`/`FC_DB` en `ops/cargar.sh`.
# Sin ellos, este guion sólo se puede probar contra el ledger REAL del capitán, y entonces no se
# prueba: la app de huecos afirma escribir "exactamente lo mismo" que este camino, y esa
# afirmación no se puede medir sin correr los dos sobre la MISMA base sintética. Vacíos = el
# ledger de siempre, que es lo que pasa cada vez que el capitán lo corre.
#
# VIAJAN JUNTOS EN LO QUE RE-PROYECTA. `--store` sin `--db` materializa en una base un modelo
# armado desde otra memoria (medido el 2026-09-06: borró la cuenta, el gasto fijo y el evento
# REPORTANDO ÉXITO), así que `set-*` recibe los dos o ninguno.
# Se arman con condicionales y no interpolando una cadena: una ruta con espacios se partiría.
verificador() {
  if [ -n "${FC_DB:-}" ]; then node scripts/verificar.mjs "$@" --db "$FC_DB"
  else node scripts/verificar.mjs "$@"; fi
}
mantenimiento() {
  if [ -n "${FC_DB:-}" ] && [ -n "${FC_STORE:-}" ]; then
    node scripts/onboarding-mantenimiento.mjs "$@" --db "$FC_DB" --store "$FC_STORE"
  elif [ -n "${FC_DB:-}" ] || [ -n "${FC_STORE:-}" ]; then
    # D3 (a) — el par viaja junto: con UNO solo, `set-*` escribiría el que falta en el archivo REAL.
    echo "ops/verificar.sh: FC_DB y FC_STORE viajan juntos: pasa los DOS o ninguno." >&2
    exit 2
  else node scripts/onboarding-mantenimiento.mjs "$@"; fi
}

# ── 1. qué campo es ese número (lo resuelve el verificador, no este guion) ────
# Reimplementar la numeración acá sería tener DOS listas que se desalinean, y desalineadas
# escriben en el campo equivocado.
LINEA=$(verificador plan-item --n "$N")

campo() { printf '%s\n' "$LINEA" | cut -f"$1"; }
VIA=$(campo 1)
ENTIDAD=$(campo 2)
ETQ=$(campo 3)
CAMPO=$(campo 4)
FUENTES=$(campo 5)
SUB=$(campo 6)
EMISOR=$(campo 7)
# La BANDERA no es el nombre del campo: `dia_pago` se escribe `--dia-pago`, y la lista blanca
# de `onboarding-mantenimiento` rechaza `--dia_pago` con exit 2. La resuelve el verificador
# (perfil-laboral.mjs), no este guion, para que no haya dos traducciones que se separen.
BANDERA=$(campo 8)
# EL ACOMPAÑANTE (SPEC-finanzas§CAT). Hay campos que NO se pueden escribir solos: un CAT sin su
# supuesto lo rechaza `onboarding-mantenimiento`, así que pedir sólo el número sería ofrecer
# una cura que siempre falla. QUÉ campo lo necesita y QUÉ preguntarle lo dice el PLAN, no este
# guion: un `if [ "$CAMPO" = cat ]` acá sería la regla escrita por segunda vez, en el idioma
# que menos se testea. '-' = este campo no necesita compañía.
COMP_BANDERA=$(campo 9)
COMP_PREGUNTA=$(campo 10)
# DE CUÁNDO ES LA MARCA QUE ESTE HUECO AFIRMA TENER, y de qué CLASE es el campo. Las dos frases
# las escribe el verificador (`rastroDeMarca` / `rastroDeContador`, las MISMAS del plan, de
# `listar` y de las dos pantallas): este guion las IMPRIME, no las redacta. '-' = no hay nada
# que decir (un hueco que nunca se marcó no afirma ninguna marca, y un campo normal no decrece).
R_MARCA=$(campo 11)
R_CONTADOR=$(campo 12)
# QUÉ HAY GUARDADO, cuando lo que hay NO SIRVE. El carril de teclear de este guion pide el
# valor diciendo que el modelo no lo tiene, y de un `limite` en CERO eso es falso: el número
# está, y es justo el que hace que `verificar marcar` rechace `[limite-en-cero]` si el capitán
# teclea ese mismo cero — mandándolo a teclearlo otra vez. La frase la escribe el verificador
# (`rastroDeSinValor`); '-' = no hay nada guardado, que es lo que el carril ya dice.
R_SIN_VALOR=$(campo 13)
# PARA QUÉ SIRVE ESTE CAMPO. La única prosa del repo que contesta «¿por qué me estás pidiendo
# esto?» sale de `CAMPOS` (`sostenDeCampo`, la MISMA que dibujan las dos pantallas en cada
# renglón y la que el contrato publica en `porque`). Este guion es la ÚLTIMA pantalla antes de
# escribir y no la decía: la escribe el verificador, acá sólo se imprime. '-' = no declarada.
R_PORQUE=$(campo 14)
# CUÁNTO CUESTA CERRARLO: hay campos que NO SE PUEDEN ESCRIBIR SOLOS (SPEC-finanzas§CAT). Las
# columnas 9 y 10 lo dicen desde siempre y este guion las lee SÓLO en su carril de teclear —
# que para el único campo que hoy tiene acompañante (`cat`, que es señalable) es INALCANZABLE.
# La frase ya redactada llega en la 15 y se imprime para los TRES carriles, arriba de todo, para
# que el capitán no descubra el segundo dato después del OCR. '-' = este campo se escribe solo.
R_ACOMPANANTE=$(campo 15)
# UN CAMPO SEÑALABLE QUE ADMITE TAMBIÉN TECLEARSE (PR 2b, D3 de SPEC-tablero§14). Hoy es sólo
# `tarjeta.pago_minimo`: una cifra de CADA corte que, si su fila no se deja anclar, no tendría
# otra puerta que la línea de comandos. QUIÉN lo admite lo dice el verificador (columna 16,
# `admiteTeclear`), no este guion. 'teclear' = se pregunta; '-' = se cierra sólo señalando.
TECLEABLE=$(campo 16)

echo "hueco $N: $ENTIDAD / $ETQ"
echo "  campo: $CAMPO"
# LA MARCA VA ROTULADA porque la palabra `fuente:` ya está tomada en esta pantalla por
# `elegir_fuente`, que habla de con qué se VA A ESCRIBIR — un hecho DISTINTO del de la marca
# vieja (la colisión medida en el recibo 0183). El contador NO se rotula: su frase ya abre con
# su propio rótulo, y va PEGADO abajo porque `no caduca` es lo último que dice la línea de
# arriba y es cierto de la MARCA y lo contrario de lo que el repo declara del CAMPO.
[ "$R_MARCA" = "-" ] || echo "  marca actual — $R_MARCA"
[ "$R_CONTADOR" = "-" ] || echo "  $R_CONTADOR"
[ "$R_SIN_VALOR" = "-" ] || echo "  $R_SIN_VALOR"
# Y AL FINAL, PARA QUÉ SIRVE: el mismo orden que el plan y que las dos pantallas. Va ARRIBA de
# toda pregunta —igual que las tres de arriba—, porque dicho después llega cuando la decisión
# ya se tomó. Sin rótulo: la frase ya abre nombrando el campo.
[ "$R_PORQUE" = "-" ] || echo "  $R_PORQUE"
# Y LO ÚLTIMO DE LA CABECERA: si este campo arrastra otro. Va acá y no en cada carril porque los
# TRES lo necesitan y sólo uno lo tenía; sin rótulo, porque la frase ya abre con el suyo.
[ "$R_ACOMPANANTE" = "-" ] || echo "  $R_ACOMPANANTE"

# ── LA FUENTE, en un solo lugar ──────────────────────────────────────────────
# La usan los DOS caminos que escriben (teclear y atestiguar), y por eso vive en una función:
# dos copias de esta decisión se separan, y la copia que se quede atrás es la que termina
# regalando la fuente fuerte. Deja el resultado en $FUENTE. Una sola posible ⇒ se usa y se
# dice cuál. Varias ⇒ elegís vos, SIN default: el default sería el sello que miente.
elegir_fuente() {
  NF=$(printf '%s' "$FUENTES" | tr ',' '\n' | grep -c .)
  if [ "$FUENTES" = "-" ]; then
    echo "este campo no tiene tabla de fuentes: no puedo sugerirte ninguna." >&2
    exit 2
  elif [ "$NF" = "1" ]; then
    FUENTE="$FUENTES"
    echo "  fuente: $FUENTE (es la única que puede confirmar este campo)"
  else
    echo
    echo "¿de dónde salió el valor? (ninguna es el default)"
    printf '%s\n' "$FUENTES" | tr ',' '\n' | nl -w3 -s'.  '
    printf 'número de la fuente: '
    read -r k || k=""
    case "$k" in ''|*[!0-9]*) echo "no elegiste una fuente de la lista — no se escribió nada" >&2; exit 2 ;; esac
    FUENTE=$(printf '%s\n' "$FUENTES" | tr ',' '\n' | sed -n "${k}p")
    [ -n "$FUENTE" ] || { echo "número fuera de la lista — no se escribió nada" >&2; exit 2; }
    [ "$FUENTE" != "declarado" ] || echo "  ojo: declarado se REGISTRA y NO verifica (nadie lo confirmó)"
  fi
}

# ── 2A'. señalar O teclear — sólo donde el verificador lo declara ─────────────
# El importe NUNCA viaja en la línea (`sh ops/verificar.sh <n> <valor>` queda en el historial):
# acá se teclea cuando el guion lo pregunta, por stdin. Si vino uno, se niega en vez de usarlo.
# Sin respuesta no hay default: elegir por el capitán es la forma de escribir sin que mire.
if [ "$VIA" = "señalar" ] && [ "$TECLEABLE" = "teclear" ]; then
  if [ -n "$VALOR" ]; then
    echo "este importe no va en la línea: te lo pregunto. Corre sólo: sh ops/verificar.sh $N" >&2
    echo "no se escribió nada" >&2
    exit 2
  fi
  echo "  se puede SEÑALAR en el estado o TECLEAR leyéndolo del estado."
  printf '¿señalar [s] o teclear [t]?: '
  read -r modo || modo=""
  case "$modo" in
    s|S) ;;
    t|T) VIA="teclear"
         echo "  tecleas el valor LEYÉNDOLO del estado de cuenta (de ahí sale la fuente)." ;;
    *) echo "no elegiste s ni t — no se escribió nada" >&2; exit 2 ;;
  esac
fi

# ── 2A. el camino que NO teclea: el valor está en el PDF ─────────────────────
if [ "$VIA" = "señalar" ]; then
  echo "  se cierra SEÑALANDO el dato en tu estado de cuenta."
  echo "  (el valor sale del documento ⇒ queda verificado por eso)"
  if [ "$EMISOR" = "-" ]; then
    echo
    echo "esta tarjeta no declara su carpeta de estados (institucion)."
    printf 'banco / carpeta (ej: hsbc): '
    read -r EMISOR || EMISOR=""
    [ -n "$EMISOR" ] || { echo "sin banco no sé dónde buscar el estado — no se escribió nada" >&2; exit 2; }
  fi
  echo
  exec sh ops/dev/senalar-ocr.sh "$CAMPO" "$EMISOR" "$ETQ"
fi

# ── 2B. el camino que ATESTIGUA: el valor ya está y es correcto ──────────────
# Sólo si NO pasaste un valor. Pasar uno significa que querés CAMBIARLO, y eso es el camino
# de abajo (que además invalida la marca vieja: una marca no puede quedar pegada a un valor
# nuevo). Acá no se toca el valor: se escribe SÓLO la procedencia.
if [ "$VIA" = "atestiguar" ] && [ -z "$VALOR" ]; then
  echo "  el valor YA está registrado. Lo que falta es la PROCEDENCIA."
  echo "  (no se re-teclea: míralo y confirma que está bien)"
  echo
  echo "valor guardado de $CAMPO:"
  # El valor sale por /dev/tty desde el node, NO por la salida de este guion: así ni un
  # `sh ops/verificar.sh 18 > salida.log` ni un `| tee` se lo llevan. Sin terminal, se niega.
  verificador mostrar-valor --n "$N" || {
    echo "no se pudo mostrar el valor — no se escribió nada" >&2; exit 2; }
  echo
  printf '¿ese valor es correcto TAL COMO ESTÁ? [s/N]: '
  read -r vok || vok=""
  case "$vok" in
    s|si|sí|S|SI) ;;
    *)
      echo "no se escribió nada."
      echo "si el valor está mal, corrígelo y séllalo en un solo acto:"
      echo "  sh ops/verificar.sh $N <valor>"
      exit 0 ;;
  esac

  # CONFIRMAR ES DECLARAR. Confirmar en pantalla pesa exactamente lo mismo que teclear, así
  # que exige la misma procedencia: la fuente sigue siendo obligatoria y sigue sin default.
  elegir_fuente

  echo
  echo "vas a escribir SÓLO la procedencia de $ENTIDAD/$ETQ.$CAMPO"
  echo "  el valor NO se toca."
  echo "  fuente: $FUENTE"
  printf '¿confirmas? [s/N]: '
  read -r ok || ok=""
  case "$ok" in
    s|si|sí|S|SI) ;;
    *) echo "cancelado. No se escribió nada."; exit 0 ;;
  esac

  echo
  # Sin `exec`: `verificador` es una FUNCIÓN del guion, y `exec` sólo reemplaza el proceso con
  # un EJECUTABLE ("exec: mantenimiento: not found"). Como es el último comando de esta rama, el
  # exit code sigue siendo el suyo, que es lo único que `exec` aportaba acá.
  verificador marcar \
    --entidad "$ENTIDAD" --etiqueta "$ETQ" --campo "$CAMPO" --fuente "$FUENTE"
  # EL `exit` ES LOAD-BEARING: `exec` no sólo entregaba el proceso, también CORTABA el guion.
  # Sin él, este camino sigue de largo hasta el bloque que TECLEA y, como acá `$VALOR` está
  # vacío a propósito, le pediría al capitán que re-teclee el número que acaba de atestiguar —
  # el dedazo que este carril entero existe para impedir, servido por la propia herramienta.
  exit $?
fi

# ── 2C. el camino que teclea ─────────────────────────────────────────────────
# Toda lectura de stdin trata el EOF (tubería cerrada, terminal que se va) como un NO
# EXPLÍCITO y con mensaje. Colgarse esperando una respuesta que no puede llegar, o darla por
# buena, son las dos formas de que un campo se selle sin que nadie lo haya mirado.
if [ -z "$VALOR" ]; then
  printf 'valor de %s: ' "$CAMPO"
  read -r VALOR || VALOR=""
  [ -n "$VALOR" ] || { echo "sin valor no hay nada que escribir — no se escribió nada" >&2; exit 2; }
fi

# El acompañante se pide ANTES de la fuente y ANTES de confirmar: si no lo vas a dar, que se
# corte acá y no después de haber elegido la procedencia de algo que no se va a escribir.
COMP_ARG=""
if [ "$COMP_BANDERA" != "-" ]; then
  echo
  echo "este campo no se puede escribir solo."
  printf '%s: ' "$COMP_PREGUNTA"
  read -r COMP_VALOR || COMP_VALOR=""
  [ -n "$COMP_VALOR" ] || { echo "sin eso el valor no significa nada — no se escribió nada" >&2; exit 2; }
fi

elegir_fuente

# Un monto negativo significa que TE DEBEN. `onboarding-mantenimiento` lo rechaza sin la
# marca explícita, y desde acá no habría forma de agregarla: se pregunta.
EXTRA=""
case "$VALOR" in
  -*) if [ "$TECLEABLE" = "teclear" ]; then
        # Un mínimo no tiene «a favor»: preguntar por el saldo a favor sería la pregunta de otro campo.
        echo "el $CAMPO no lleva signo — no se escribió nada" >&2; exit 2
      fi
    printf '¿%s NEGATIVO = te deben a ti (saldo a favor)? [s/N]: ' "$CAMPO"
    read -r sf || sf=""
    case "$sf" in s|si|sí|S|SI) EXTRA="--saldo-a-favor" ;; *) echo "quita el signo menos si querías una deuda — no se escribió nada" >&2; exit 2 ;; esac ;;
esac

# MOSTRAR ANTES DE ESCRIBIR. Si volviste a correr el plan y los números se movieron (una
# entidad nueva los corre), esta línea es donde se ve — antes de sellar el campo equivocado.
echo
echo "vas a escribir $ENTIDAD/$ETQ.$CAMPO"
echo "  fuente: $FUENTE"
printf '¿confirmas? [s/N]: '
read -r ok || ok=""
case "$ok" in
  s|si|sí|S|SI) ;;
  *) echo "cancelado. No se escribió nada."; exit 0 ;;
esac

echo
# El acompañante viaja con comillas propias (su valor es texto libre y lleva espacios), así que
# no puede ir dentro de $EXTRA, que va sin comillas a propósito para las banderas sueltas.
if [ "$COMP_BANDERA" != "-" ]; then
  # shellcheck disable=SC2086
  mantenimiento "$SUB" \
    --etiqueta "$ETQ" --"$BANDERA" "$VALOR" --"$COMP_BANDERA" "$COMP_VALOR" --fuente "$FUENTE" $EXTRA
  # Mismo motivo que arriba: sin el corte, el campo se escribiría DOS veces — la segunda SIN su
  # acompañante, que el CLI rechaza. Una escritura buena seguida de un error es peor que las dos.
  exit $?
fi
# shellcheck disable=SC2086
mantenimiento "$SUB" \
  --etiqueta "$ETQ" --"$BANDERA" "$VALOR" --fuente "$FUENTE" $EXTRA
