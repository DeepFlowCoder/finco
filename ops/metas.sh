#!/bin/sh
# ops/metas.sh — el atajo del capitán para sus METAS (SPEC-finanzas§horizontes-H2, GO 2026-10-08).
#
# POR QUÉ EXISTE: `set-meta` es la única puerta de `meta`, y su invocación completa no cabe en una
# terminal angosta. Además el OBJETIVO no puede ir en la línea de comandos (D3): este guion lo
# pregunta y lo manda por STDIN con `printf` (un builtin: no queda en el historial del shell ni a
# la vista en `ps`), como `ops/pagos.sh declarar`.
#
# NO decide nada. Arma la invocación y se la pasa al carril auditado; TODOS los guards (forma del
# plazo, orden ≥ 1 y único, estado cerrado, `depende_de` y `cuenta` que tienen que EXISTIR —o el
# valor reservado `libre-de-deudas`—, sin ciclos) viven en `scripts/lib/meta.mjs` y
# `validarMetaUpdate`, en un solo lugar.
# Enter vacío = no lo declaro (o no lo cambio): un campo no declarado queda AUSENTE, nunca en cero.
#
# Uso (cada línea cabe en 40 columnas):
#   sh ops/metas.sh nueva
#   sh ops/metas.sh ver
#
# POSIX a propósito (sin `pipefail`, sin arreglos, sin `read -p`): en Linux `sh` es dash, y el
# capitán lo invoca con `sh`.
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
# El capitán NO pasa nada más que el subcomando: los dos argumentos extra existen SÓLO para
# poder probar este guion contra archivos de descarte, sin tocar su base ni su store.
DB="${2:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
STORE="${3:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
CLI="scripts/onboarding-mantenimiento.mjs"

# Pregunta y deja la respuesta en $RESP. Enter vacío (o fin de la entrada) ⇒ vacía ⇒ bandera omitida.
preguntar() {
  printf '%s: ' "$1"
  RESP=""
  IFS= read -r RESP || RESP=""
}

ver() {
  # La ÚNICA salida de este guion que puede volver entera al agente: etiquetas, orden, estado,
  # dependencia, cuenta y plazo. Del objetivo sólo SI está declarado, jamás cuánto.
  node --input-type=module -e "
    import { abrirLedgerLectura, leerMetasModelo, leerCuentas } from './scripts/lib/ledger.mjs';
    import { targetDeMeta } from './scripts/lib/meta.mjs';
    const db = abrirLedgerLectura('$DB');
    const metas = leerMetasModelo(db);
    console.log('metas: ' + metas.length);
    for (const m of metas) {
      const t = targetDeMeta(m);
      console.log('  ' + (m.orden ?? '·') + ' · ' + m.etiqueta + ' · ' + (m.estado ?? 'sin estado'));
      console.log('    plazo ' + (m.deadline ?? 'sin plazo') + ' · objetivo ' + (t.ok ? 'declarado' : 'NO declarado'));
      if (m.depende_de) console.log('    espera a ' + m.depende_de);
      if (m.cuenta) console.log('    avanza con la cuenta ' + m.cuenta);
    }
    const c = leerCuentas(db).map((x) => x.etiqueta);
    console.log('cuentas (para la cuenta de una meta):');
    console.log('  ' + (c.length ? c.join(', ') : '(ninguna)'));
  "
}

case "${1:-}" in
  nueva)
    echo "META — Enter vacío = no lo declaro"
    echo "(sobre una meta que ya existe:"
    echo " Enter vacío = no lo cambio)"
    preguntar "etiqueta (ej: viaje-2031)"; etiqueta="$RESP"
    echo "el objetivo NO va en la línea de"
    echo "comandos: se manda por STDIN"
    preguntar "objetivo en pesos"; objetivo="$RESP"
    preguntar "plazo AAAA-MM"; plazo="$RESP"
    preguntar "lugar en la cadena (1, 2…)"; orden="$RESP"
    echo "de qué meta depende (tiene que"
    echo "existir; míralas con: ver)"
    echo "o libre-de-deudas: empieza cuando"
    echo "el camino deja la deuda en cero"
    preguntar "depende de"; depende="$RESP"
    echo "estado: activa | pausada | cerrada"
    echo "(una meta nueva nace activa)"
    preguntar "estado"; estado="$RESP"
    echo "si es de ahorro: con qué cuenta"
    echo "avanza (tiene que existir)"
    preguntar "cuenta"; cuenta="$RESP"
    preguntar "descripción (opcional)"; descr="$RESP"
    # Las banderas se arman sobre los parámetros posicionales (POSIX no tiene arreglos); cada valor
    # viaja citado, así una descripción con espacios es UN argumento.
    set -- set-meta --etiqueta "$etiqueta" --db "$DB" --store "$STORE"
    [ -n "$plazo" ] && set -- "$@" --deadline "$plazo"
    [ -n "$orden" ] && set -- "$@" --orden "$orden"
    [ -n "$depende" ] && set -- "$@" --depende-de "$depende"
    [ -n "$estado" ] && set -- "$@" --estado "$estado"
    [ -n "$cuenta" ] && set -- "$@" --cuenta "$cuenta"
    [ -n "$descr" ] && set -- "$@" --descripcion "$descr"
    if [ -n "$objetivo" ]; then
      printf '%s\n' "$objetivo" | node "$CLI" "$@"
    else
      # Sin objetivo, la entrada NO es la terminal ni lo que quede de este guion: así el CLI no
      # lee nada y el objetivo que la meta ya tenga no cambia.
      node "$CLI" "$@" </dev/null
    fi
    ;;

  ver)
    ver
    ;;

  *)
    echo "uso:"
    echo "  sh ops/metas.sh nueva"
    echo "  sh ops/metas.sh ver"
    exit 2
    ;;
esac
