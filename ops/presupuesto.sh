#!/usr/bin/env bash
# ops/presupuesto.sh — el plan de salida de deudas en una línea.
#
# Uso (todas las líneas caben en 40 columnas):
#   sh ops/presupuesto.sh
#   sh ops/presupuesto.sh --montos
#   sh ops/presupuesto.sh declarar
#   sh ops/presupuesto.sh ver
#
# No calcula: compone los modelos de `presupuesto.mjs` y `pagos.mjs`. Las tres
# declaraciones se preguntan y viajan por STDIN; ninguna cifra entra en argv.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"
DB="${FC_DB:-$(node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite)}"
HOY="${FC_HOY:-$(date +%F)}"
MES="${HOY%-*}"
COBERTURA=()
DATOS_PRESUPUESTO=()
if [ -n "${FC_RAIZ:-}" ]; then
  COBERTURA=(--raiz "$FC_RAIZ")
  DATOS_PRESUPUESTO=(--local "$(FC_HOGAR_RAIZ="$FC_RAIZ" node scripts/hogar-unidad.mjs ruta data/categorizacion-local.json)"
    --reclasificaciones "$(FC_HOGAR_RAIZ="$FC_RAIZ" node scripts/hogar-unidad.mjs ruta data/reclasificaciones.json)")
fi

preguntar() {
  local __pr_destino="$1" __pr_texto="$2" __pr_valor=""
  read -r -p "$__pr_texto: " __pr_valor || __pr_valor=""
  printf -v "$__pr_destino" '%s' "$__pr_valor"
}

guardar_pct() {
  local __pr_valor="$1" __pr_clase="$2"
  printf '%s\n' "$__pr_valor" | node scripts/onboarding-mantenimiento.mjs \
    set-declaracion --clase "$__pr_clase" --mes "$MES" \
    --fecha "$HOY" --db "$DB"
}

declarar() {
  local nivel mixto sincat fallas=0
  echo "PRESUPUESTO — porcentajes de 0 a 100"
  echo "Enter vacío = conservar lo declarado"
  echo ""
  echo "Nivel: % del gasto libre que conservas."
  echo "100 conservador · 60 moderado"
  echo "30 agresivo"
  preguntar nivel "nivel de ajuste"
  [ -z "$nivel" ] || guardar_pct "$nivel" nivel-de-ajuste || fallas=$((fallas + 1))
  echo ""
  echo "Qué parte cuenta como necesaria:"
  preguntar mixto "% necesario de lo mixto"
  [ -z "$mixto" ] || guardar_pct "$mixto" pct-mixto-necesario || fallas=$((fallas + 1))
  preguntar sincat "% necesario sin categoría"
  [ -z "$sincat" ] || guardar_pct "$sincat" pct-sincat-necesario || fallas=$((fallas + 1))
  [ "$fallas" -eq 0 ] || { echo "NO guardado: $fallas respuesta(s) inválida(s)." >&2; return 1; }
  echo "listo: declaraciones vigentes desde $MES."
}

plan() {
  local permiso=() json
  [ "${1:-}" = "--montos" ] && permiso=(--montos)
  node scripts/presupuesto.mjs --db "$DB" --hoy "$HOY" \
    ${DATOS_PRESUPUESTO[@]+"${DATOS_PRESUPUESTO[@]}"} ${permiso[@]+"${permiso[@]}"}
  json="$(node scripts/pagos.mjs --db "$DB" --hoy "$HOY" --json \
    ${COBERTURA[@]+"${COBERTURA[@]}"} ${permiso[@]+"${permiso[@]}"})"
  printf '%s' "$json" | node --input-type=module -e '
    let s=""; for await (const c of process.stdin) s+=c;
    const m=JSON.parse(s), p=m.plan;
    // `—` no hay número · `·····` hay número y los montos están apagados (dos símbolos distintos).
    const dinero=(c)=>!c||c.estado==="sin-dato"?"—":Number.isInteger(c.centavos)
      ? new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(c.centavos/100)
      : "·····";
    console.log("\n5 · PLAN DE SALIDA");
    console.log(`  orden: ${p.orden.ok ? "declarado" : `[${p.orden.motivo}]`}`);
    // De dónde sale lo que va a deuda: la declaración GANA; sin ella, lo calculado por el plan.
    const k=p.presupuesto.capacidad, nv=k.nivel, v=m.veredicto, ab=p.horizonte.supuestos[0];
    const origen=(o,c)=>o==="declarado"?"declarado":o==="calculado"?"calculado":`sin número [${c?.motivo}]`;
    console.log(`  nivel ${nv.nombre} (${nv.pct}%, ${nv.fuente==="declarado"?"declarado":"por defecto"})`);
    if (nv.fuente!=="declarado") console.log("    elígelo: sh ops/presupuesto.sh declarar");
    console.log(`  sobra para deuda/mes (calculado): ${k.a_deuda.estado==="sin-dato"?`[${k.a_deuda.motivo}]`:dinero(k.a_deuda)}`);
    console.log(`  disponible ${v.mes}: ${dinero(v.disponible)} · ${origen(v.disponible_origen,v.disponible)}`);
    console.log(`  abono extra: ${dinero(ab?.valor)} · ${origen(ab?.origen,ab?.valor)}`);
    for (const e of p.escenarios) {
      console.log(`  ${e.elegido ? "★" : " "} ${e.nombre} (${e.pct}%)`);
      if (e.motivo) { console.log(`    [${e.motivo}]`); continue; }
      for (const o of e.ordenes) console.log(`    ${o.clave}: libre ${o.libre_en ?? "—"} · ${o.meses ?? "—"} meses · interés ${dinero(o.interes)}`);
    }
    const r=p.recomendacion, c=r.costo_alternativa;
    console.log("  recomendación: " + (r.marcada
      ? "abono fijo al compromiso; avalancha al resto"
      : "avalancha a tarjetas; después préstamos"));
    if (c.motivo) console.log(`  alternativa: [${c.motivo}]`);
    else console.log(`  costo alternativa: interés ${dinero(c.interes)} (${c.interes_direccion}) · ${c.meses ?? 0} meses (${c.meses_direccion})`);
  '
}

case "${1:-}" in
  "") plan ;;
  --montos) plan --montos ;;
  declarar)
    [ -z "${2:-}" ] || { echo "declarar no recibe argumentos." >&2; exit 2; }
    declarar
    ;;
  ver)
    [ -z "${2:-}" ] || { echo "ver no recibe argumentos." >&2; exit 2; }
    sh ops/app.sh abrir
    ;;
  *)
    echo "uso:"
    echo "  sh ops/presupuesto.sh"
    echo "  sh ops/presupuesto.sh --montos"
    echo "  sh ops/presupuesto.sh declarar"
    echo "  sh ops/presupuesto.sh ver"
    exit 2
    ;;
esac
