// Costo observado de tarjetas: intereses e IVA que el estado ya imprimió.
//
// Esto REPORTA datos propios; no estima impuestos, no interpreta obligaciones fiscales y
// no recomienda una estrategia fiscal. Una descripción ambigua queda fuera de las sumas.
// Funciones puras, sin I/O.

const normalizar = (s) => String(s || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\s+/g, " ").trim();

/** Clasifica sólo cargos cuyo texto nombra de forma explícita el concepto. */
export function clasificarCostoExplicito(descripcion) {
  const d = normalizar(descripcion);
  if (!d || /pago para no generar intereses/.test(d)) return null;
  const interes = /\binteres(?:es)?\b/.test(d);
  const iva = /\biva\b|impuesto al valor agregado/.test(d);
  if (iva && interes) {
    // "IVA de intereses" nombra la base del IVA; el importe entero sigue siendo IVA.
    if (/^iva\b|\biva\s+(?:de|del|sobre|por)\s+/.test(d)) return "iva";
    return "mixto-no-separable";
  }
  if (iva) return "iva";
  if (interes) return "intereses";
  return null;
}

const claveInstitucion = (s) => String(s || "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/**
 * Agrupa los renglones explícitos por tarjeta y periodo.
 *
 * El vínculo es EXACTO por `tarjeta.institucion` ↔ `estado_cuenta.institucion`. Dos tarjetas
 * con la misma ruta se niegan: elegir una convertiría el costo de una en el de la otra.
 * El costo neto es `-monto`: un cargo suma y una devolución explícita resta.
 */
export function costosPorTarjetaPeriodo(tarjetas = [], movimientos = []) {
  const porInstitucion = new Map();
  const problemas = [];
  for (const t of tarjetas) {
    const k = claveInstitucion(t.institucion);
    if (!k) {
      problemas.push({ tarjeta: t.etiqueta, motivo: "sin-institucion" });
      continue;
    }
    if (!porInstitucion.has(k)) porInstitucion.set(k, []);
    porInstitucion.get(k).push(t);
  }
  for (const [institucion, ts] of porInstitucion) {
    if (ts.length > 1) problemas.push({ institucion, motivo: "tarjeta-ambigua", tarjetas: ts.length });
  }

  const grupos = new Map();
  for (const m of movimientos) {
    const kInst = claveInstitucion(m.institucion);
    const candidatas = porInstitucion.get(kInst) || [];
    if (candidatas.length !== 1) continue;
    const periodo = String(m.periodo || "");
    const clave = `${kInst}|${periodo}`;
    if (!grupos.has(clave)) grupos.set(clave, {
      tarjeta: candidatas[0].etiqueta,
      institucion: m.institucion,
      periodo,
      _estados: new Set(),
      n_intereses: 0,
      n_iva: 0,
      n_mixtos: 0,
      intereses_centavos: 0,
      iva_centavos: 0,
    });
    const g = grupos.get(clave);
    if (m.estado_id != null) g._estados.add(m.estado_id);
    if (!Number.isInteger(m.monto_centavos)) continue;
    const clase = clasificarCostoExplicito(m.descripcion);
    if (clase === "intereses") {
      g.n_intereses++;
      g.intereses_centavos -= m.monto_centavos;
    } else if (clase === "iva") {
      g.n_iva++;
      g.iva_centavos -= m.monto_centavos;
    } else if (clase === "mixto-no-separable") {
      g.n_mixtos++;
    }
  }

  const filas = [...grupos.values()]
    .map(({ _estados, ...g }) => ({
      tarjeta: g.tarjeta,
      institucion: g.institucion,
      periodo: g.periodo,
      estados: _estados.size,
      n_intereses: g.n_intereses,
      n_iva: g.n_iva,
      n_mixtos: g.n_mixtos,
      intereses_centavos: g.intereses_centavos,
      iva_centavos: g.iva_centavos,
    }))
    .sort((a, b) => a.tarjeta.localeCompare(b.tarjeta) || a.periodo.localeCompare(b.periodo));
  return { ok: problemas.length === 0, filas, problemas };
}
