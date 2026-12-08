// seguro — contrato puro de SPEC-finanzas§documentos-5.
// Sin sqlite, fs ni red: vocabularios, validación, mensualización y fechas de prima.

export const TIPOS_SEGURO = new Set(["vida", "gmm", "auto", "hogar", "otro"]);
export const ESTADOS_SEGURO = new Set(["contratado", "no-contratado", "cancelado"]);
export const PERIODICIDADES = new Set(["anual", "semestral", "trimestral", "mensual"]);

export const CAMPOS_SEGURO = {
  tipo:             { columna: "tipo",                      tipo: "texto", bandera: "tipo" },
  estado:           { columna: "estado",                    tipo: "texto", bandera: "estado" },
  aseguradora:      { columna: "aseguradora",               tipo: "texto", bandera: "aseguradora" },
  titular:          { columna: "participante_id",           tipo: "texto", bandera: "titular" },
  prima:            { columna: "prima_centavos",            tipo: "monto", bandera: "prima" },
  periodicidad_pago:{ columna: "periodicidad_pago",         tipo: "texto", bandera: "periodicidad-pago" },
  vigencia_desde:   { columna: "vigencia_desde",            tipo: "fecha", bandera: "vigencia-desde" },
  vigencia_hasta:   { columna: "vigencia_hasta",            tipo: "fecha", bandera: "vigencia-hasta" },
  suma_asegurada:   { columna: "suma_asegurada_centavos",   tipo: "monto", bandera: "suma-asegurada" },
  deducible:        { columna: "deducible_centavos",        tipo: "monto", bandera: "deducible" },
  coaseguro:        { columna: "coaseguro_pct",             tipo: "pct",   bandera: "coaseguro" },
  carpeta:          { columna: "carpeta",                   tipo: "texto", bandera: "carpeta" },
};

const AUSENCIAS = new Set(["no-contratado", "cancelado"]);
const CAMPOS_FINANCIEROS = [
  "prima", "periodicidad_pago", "vigencia_desde", "vigencia_hasta",
  "suma_asegurada", "deducible", "coaseguro",
];
const OCURRENCIAS = { anual: 1, semestral: 2, trimestral: 4, mensual: 12 };
const MESES = { anual: 12, semestral: 6, trimestral: 3, mensual: 1 };
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const vacio = (v) => v == null || String(v).trim() === "";
const enteroNoNegativo = (v) => Number.isInteger(v) && v >= 0;

function fechaValida(v) {
  if (!RE_FECHA.test(String(v ?? ""))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
}

/** Valida la fila RESULTANTE, en espacio de columnas del ledger. */
export function validarSeguro(fila = {}) {
  const f = fila || {};
  const errores = [];
  const tipo = String(f.tipo ?? "").trim();
  const estado = String(f.estado ?? "").trim();
  if (!TIPOS_SEGURO.has(tipo)) errores.push(vacio(tipo) ? "tipo-requerido" : "tipo-invalido");
  if (!ESTADOS_SEGURO.has(estado)) errores.push(vacio(estado) ? "estado-requerido" : "estado-invalido");
  if (AUSENCIAS.has(estado) && CAMPOS_FINANCIEROS.some((c) => !vacio(f[CAMPOS_SEGURO[c].columna]))) errores.push("estado-con-prima");
  for (const c of ["prima_centavos", "suma_asegurada_centavos", "deducible_centavos"]) {
    if (!vacio(f[c]) && !enteroNoNegativo(f[c])) errores.push(`${c.replace(/_centavos$/, "")}-invalido`);
  }
  if (!vacio(f.periodicidad_pago) && !PERIODICIDADES.has(String(f.periodicidad_pago))) errores.push("periodicidad-invalida");
  for (const c of ["vigencia_desde", "vigencia_hasta"]) if (!vacio(f[c]) && !fechaValida(f[c])) errores.push(`${c}-invalida`);
  if (fechaValida(f.vigencia_desde) && fechaValida(f.vigencia_hasta) && f.vigencia_desde > f.vigencia_hasta) errores.push("vigencia-invertida");
  const coaseguro = Number(f.coaseguro_pct);
  if (!vacio(f.coaseguro_pct) && (!Number.isFinite(coaseguro) || coaseguro < 0 || coaseguro > 100)) errores.push("coaseguro-invalido");
  return { ok: errores.length === 0, errores };
}

/** Prima POR OCURRENCIA → promedio mensual. Sin periodicidad no inventa frecuencia. */
export function primaMensualizada(seguro = {}) {
  const prima = seguro.prima_centavos;
  if (!enteroNoNegativo(prima)) return { ok: false, motivo: "prima-invalida" };
  const periodicidad = String(seguro.periodicidad_pago ?? "").trim();
  if (!PERIODICIDADES.has(periodicidad)) return { ok: false, motivo: "sin-periodicidad" };
  const ocurrencias_anuales = OCURRENCIAS[periodicidad];
  return { ok: true, centavos: Math.round(prima * ocurrencias_anuales / 12), ocurrencias_anuales };
}

/** Vigencia contractual; separada de la caducidad de la marca. */
export function vigenciaDeSeguro(seguro = {}, hoy) {
  const hasta = seguro.vigencia_hasta;
  if (!fechaValida(hasta) || !fechaValida(hoy)) return { estado: "sin-vigencia", dias: null };
  const dias = Math.floor((new Date(`${hasta}T00:00:00Z`) - new Date(`${hoy}T00:00:00Z`)) / 86400000);
  return { estado: dias < 0 ? "vencido" : dias <= 30 ? "por-vencer" : "vigente", dias };
}

function sumarMesesISO(fecha, n) {
  const [a, m, d] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + n;
  const aa = Math.floor(total / 12), mm = total % 12;
  const ultimo = new Date(Date.UTC(aa, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(aa, mm, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/**
 * Cada prima por ocurrencia, desde `vigencia_desde` y ANTES de `vigencia_hasta`.
 *
 * Cada fecha se cuenta desde `vigencia_desde` (k × periodo), no desde la anterior: encadenar
 * corría el día (un 31 se volvía 28 en febrero y se quedaba en 28). Y `vigencia_hasta` es el FIN
 * de la cobertura: el recibo que cae ese día es el de la RENOVACIÓN (otra póliza, otro monto), así
 * que no se lista — con «al 15/03/2027» una mensual daba trece recibos en un año (PR 5).
 */
export function vencimientosDePrima(seguro = {}) {
  const p = primaMensualizada(seguro);
  if (!p.ok) return { ok: false, motivo: p.motivo, vencimientos: [] };
  if (!fechaValida(seguro.vigencia_desde) || !fechaValida(seguro.vigencia_hasta)) {
    return { ok: false, motivo: "sin-vigencia", vencimientos: [] };
  }
  if (seguro.vigencia_desde > seguro.vigencia_hasta) return { ok: false, motivo: "vigencia-invertida", vencimientos: [] };
  const paso = MESES[seguro.periodicidad_pago];
  const vencimientos = [];
  for (let k = 0; ; k++) {
    const fecha = sumarMesesISO(seguro.vigencia_desde, k * paso);
    if (fecha >= seguro.vigencia_hasta && k > 0) break;
    vencimientos.push({ fecha, centavos: seguro.prima_centavos, fuente: "poliza" });
  }
  return { ok: true, vencimientos };
}

/**
 * EL DEDUCIBLE DE GASTOS MÉDICOS MAYORES que el colchón del plan debe cubrir (D-G (a) de
 * `SPEC-finanzas§documentos`): el MAYOR deducible entre los seguros `gmm` CONTRATADOS que lo
 * declaran — un siniestro paga UN deducible, y el colchón tiene que cubrir el peor. Sin ninguno,
 * `null` con su motivo (`sin-gmm` · `gmm-sin-deducible`): jamás un cero, que diría «el GMM no
 * cobra deducible». No mira la vigencia: un GMM vencido sigue siendo el que el hogar tiene que
 * renovar, y la vigencia la juzga `vigenciaDeSeguro` en otro lado.
 */
export function deducibleDeGmm(seguros = []) {
  const gmm = (seguros || []).filter((s) => s?.tipo === "gmm" && s?.estado === "contratado");
  if (!gmm.length) return { centavos: null, etiqueta: null, motivo: "sin-gmm", n: 0 };
  const con = gmm.filter((s) => enteroNoNegativo(s.deducible_centavos));
  if (!con.length) return { centavos: null, etiqueta: null, motivo: "gmm-sin-deducible", n: gmm.length };
  const peor = con.reduce((a, s) => (s.deducible_centavos > a.deducible_centavos ? s : a));
  return { centavos: peor.deducible_centavos, etiqueta: peor.etiqueta, motivo: null, n: gmm.length };
}
