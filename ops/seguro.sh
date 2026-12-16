#!/usr/bin/env bash
# Atajo de `seguro` (SPEC-finanzas§documentos-5). Los importes viajan por STDIN, nunca argv.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
STORE="${FC_STORE:-$(node scripts/hogar-unidad.mjs ruta data/onboarding/sesiones.jsonl)}"
CLI=scripts/onboarding-mantenimiento.mjs

preguntar() {
  local __sg_destino="$1" __sg_texto="$2" __sg_valor=""
  read -r -p "$__sg_texto: " __sg_valor || __sg_valor=""
  printf -v "$__sg_destino" '%s' "$__sg_valor"
}

guardar_monto() {
  local etiqueta="$1" bandera="$2" valor="$3"
  [ -z "$valor" ] || printf '%s\n' "$valor" | node "$CLI" set-seguro \
    --etiqueta "$etiqueta" "--$bandera" - --fuente declarado --db "$DB" --store "$STORE"
}

case "${1:-}" in
  alta)
    echo "SEGURO — Enter vacío = campo ausente"
    preguntar etiqueta "etiqueta sintética/corta"
    preguntar tipo "tipo (vida|gmm|auto|hogar|otro)"
    preguntar estado "estado (contratado|no-contratado|cancelado)"
    ARGS=(set-seguro --etiqueta "$etiqueta" --tipo "$tipo" --estado "$estado"
      --fuente declarado --db "$DB" --store "$STORE")
    if [ "$estado" = contratado ]; then
      preguntar aseguradora "aseguradora"
      preguntar periodicidad "periodicidad (anual|semestral|trimestral|mensual)"
      preguntar desde "vigencia desde (AAAA-MM-DD)"
      preguntar hasta "vigencia hasta (AAAA-MM-DD)"
      preguntar carpeta "carpeta"
      [ -z "$aseguradora" ] || ARGS+=(--aseguradora "$aseguradora")
      [ -z "$periodicidad" ] || ARGS+=(--periodicidad-pago "$periodicidad")
      [ -z "$desde" ] || ARGS+=(--vigencia-desde "$desde")
      [ -z "$hasta" ] || ARGS+=(--vigencia-hasta "$hasta")
      [ -z "$carpeta" ] || ARGS+=(--carpeta "$carpeta")
    fi
    node "$CLI" "${ARGS[@]}"
    if [ "$estado" = contratado ]; then
      preguntar prima "prima por ocurrencia"
      preguntar suma "suma asegurada"
      preguntar deducible "deducible"
      preguntar coaseguro "coaseguro (0-100)"
      guardar_monto "$etiqueta" prima "$prima"
      guardar_monto "$etiqueta" suma-asegurada "$suma"
      guardar_monto "$etiqueta" deducible "$deducible"
      [ -z "$coaseguro" ] || node "$CLI" set-seguro --etiqueta "$etiqueta" \
        --coaseguro "$coaseguro" --fuente declarado --db "$DB" --store "$STORE"
    fi
    ;;
  ver)
    node --input-type=module -e '
      import { abrirLedgerLectura, leerSeguros } from "./scripts/lib/ledger.mjs";
      const filas = leerSeguros(abrirLedgerLectura(process.argv[1]));
      console.log(`seguros: ${filas.length}`);
      for (const s of filas) console.log(`  ${s.etiqueta} · ${s.tipo ?? "sin-tipo"} · ${s.estado}`);
    ' "$DB"
    ;;
  *)
    echo "uso:"
    echo "  sh ops/seguro.sh alta"
    echo "  sh ops/seguro.sh ver"
    exit 2
    ;;
esac
