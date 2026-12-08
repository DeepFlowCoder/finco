// onboarding-modelo — reporte leak-safe del modelo del hogar (SPEC-onboarding§reporte).
//
// v2: el modelo se deriva de una PROYECCIÓN de entidades (`proyectarEntidades` sobre el estado
// vigente). Este módulo sólo REPORTA (conteos + inventario de campos sensibles); la
// materialización sqlite la hace `persistirModelo` (ledger.mjs). Función PURA, sin red.
//
// LEAK-SAFE: conteos + slot-ids + inventario (qué entidades cargan valores monetarios), NUNCA
// el valor.

// Campos monetarios/sensibles por entidad (para el inventario leak-safe).
const SENSIBLES = {
  tarjeta: ["saldo_centavos", "limite_centavos"],
  prestamo: ["monto_centavos"],
  meta: ["target_centavos"],
  gasto_fijo: ["monto_centavos"],
  // SPEC-PL§E1/§E2 — el lado del ingreso carga montos, así que entra al inventario sensible.
  ingreso: ["bruto_centavos", "neto_centavos"],
  prestacion: ["monto_centavos"],
};

/**
 * Reporte del modelo instanciado para ESTE hogar desde una proyección. LEAK-SAFE.
 * @param {ReturnType<import("./onboarding-proyeccion.mjs").proyectarEntidades>} proy
 */
export function reporteModelo(proy) {
  const p = proy || {};
  const inventario = [];
  for (const [ent, campos] of Object.entries(SENSIBLES)) {
    const lista = { tarjeta: p.tarjetas, prestamo: p.prestamos, meta: p.metas, gasto_fijo: p.gastosFijos,
      ingreso: p.ingresos, prestacion: p.prestaciones }[ent] || [];
    const conValor = lista.filter((inst) => campos.some((c) => inst[c] != null)).length;
    if (conValor > 0) inventario.push(`${ent}:${conValor}`);
  }
  return {
    participantes: (p.participantes || []).length,
    cuentas: (p.cuentas || []).length,
    tarjetas: (p.tarjetas || []).length,
    prestamos: (p.prestamos || []).length,
    metas: (p.metas || []).length,
    gastos_fijos: (p.gastosFijos || []).length,
    eventos: (p.eventos || []).length,
    ingresos: (p.ingresos || []).length,
    prestaciones: (p.prestaciones || []).length,
    perfil_campos: Object.values(p.perfil || {}).filter((v) => v != null && v !== "").length,
    deprecados_ignorados: p.deprecadosIgnorados || 0,
    inventario_sensible: inventario, // ["tarjeta:3", "meta:1", ...] — conteos, nunca el valor
  };
}
