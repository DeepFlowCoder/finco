// ingesta-contrato - datos del carril no interactivo de ingesta (SPEC-app-local§4, PR 4).
//
// `--detalle-json` ensancha deliberadamente la lectura hasta lo que el capitán ya ve en la
// terminal manual: filas, descripciones, montos y geometría. Este módulo no imprime ni escribe;
// sólo arma el objeto que consume la acción. El acuse manual hace lo contrario: conserva causas,
// referencias y veredictos, pero elimina cualquier valor tecleado o leído del documento.

/** El detalle que una pantalla puede dibujar. Contiene datos sensibles a propósito. */
export function detalleDeIngesta({
  filas = [], perdidas = [], omitidas = [], totales = null, cuadre = null, lados = null,
  acusacion = null, base = "produccion", refuerzo = null,
} = {}) {
  return {
    version: 1,
    ok: true,
    filas: filas.map((f) => ({
      ref: f.ref, pagina: f.pagina ?? null, y0: f.y0 ?? null, y1: f.y1 ?? null,
      fecha: f.fecha ?? null, descripcion: f.descripcion ?? "",
      monto_centavos: Number.isFinite(f.monto_centavos) ? f.monto_centavos : null,
      perdida: false,
    })),
    perdidas: perdidas.map((f) => ({
      ref: f.ref, pagina: f.pagina ?? null, y0: f.y0 ?? null, y1: f.y1 ?? null,
      fecha: f.fecha ?? null, descripcion: f.descripcion ?? "",
      direccion: f.direccion ?? null, perdida: true,
    })),
    omitidas: omitidas.map((o) => ({ fila: o.fila ?? null, motivo: o.motivo ?? "desconocido" })),
    totales,
    cuadre,
    lados,
    acusadas: acusacion?.acusadas ?? [],
    implicaciones: acusacion?.implicaciones ?? [],
    base,
    refuerzo,
  };
}

/** Acuse leak-safe del plan manual. Nunca incluye importes, fechas ni descripciones. */
export function acuseDePlanManual({ hechos = [], simulacion = null, escrito = false, resultado = null } = {}) {
  const ok = simulacion?.ok === true;
  return {
    version: 1,
    ok,
    motivo: ok ? null : simulacion?.motivo ?? "simulacion-invalida",
    hechos: hechos.map((h) => ({
      modo: h.modo_fallo,
      operacion: h.operacion,
      direccion: h.direccion ?? null,
      ref: h.fila_ref ?? null,
      campo: h.campo_asercion ?? null,
    })),
    asercion_posible: simulacion?.asercion?.posible === true,
    cuadre_exacto: simulacion?.cuadre?.ok === true && simulacion?.cuadre?.delta_centavos === 0,
    composicion_cierra: simulacion?.lados?.ok === true,
    lados: simulacion?.lados ? {
      ok: simulacion.lados.ok === true,
      cargos: simulacion.lados.cargos ?? null,
      pagos: simulacion.lados.pagos ?? null,
      motivo: simulacion.lados.motivo ?? null,
    } : null,
    escrito: escrito === true,
    ...(resultado ? {
      resultado: {
        filas_nuevas: resultado.nuevas ?? 0,
        correcciones: hechos.length,
        aprendizaje: resultado.aprendizaje ?? 0,
      },
    } : {}),
  };
}

/** La entrada por stdin tiene una sola forma cerrada. */
export function correccionesDePlanJson(texto) {
  let valor;
  try { valor = JSON.parse(String(texto ?? "")); } catch { return { ok: false, motivo: "plan-json-invalido" }; }
  if (!valor || typeof valor !== "object" || Array.isArray(valor) || !Array.isArray(valor.correcciones)) {
    return { ok: false, motivo: "plan-json-invalido" };
  }
  return { ok: true, correcciones: valor.correcciones };
}
