// Metadatos de observación: rutas de institución persistidas y fechas, nunca nombres visibles.
// El contrato de custodia es rutaDeArchivo: banco/tarjeta o _cuentas/banco/cuenta.
export function bancoDeInstitucion(institucion) {
  const p = String(institucion ?? "").split("/").filter(Boolean);
  return (p[0] === "_cuentas" ? p[1] : p[0]) ?? null;
}
export const mesSiguienteDe = (m) => `${Number(m.slice(0, 4)) + (m.endsWith("-12") ? 1 : 0)}-${m.endsWith("-12") ? "01" : String(Number(m.slice(5, 7)) + 1).padStart(2, "0")}`;
export function mesesEntre(desde, hasta) {
  const meses = [];
  for (let m = desde; m <= hasta; m = mesSiguienteDe(m)) meses.push(m);
  return meses;
}
export const juliano = (f) => Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10))) / 86400000;
export const iso = (j) => new Date(j * 86400000).toISOString().slice(0, 10);
export function diasDeMes(m) {
  return Array.from({ length: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate() }, (_, d) => `${m}-${String(d + 1).padStart(2, "0")}`);
}
// Dos estados consecutivos delimitan (corte anterior, corte actual]. Un hueco no se rellena.
export function intervalosDeEstados(estados = []) {
  const por = Map.groupBy(estados.filter(e => e.ultima), e => e.institucion);
  return [...por.entries()].flatMap(([institucion, lista]) => {
    const orden = lista.toSorted((a,b) => a.periodo.localeCompare(b.periodo));
    return orden.slice(1).flatMap((e,i) => mesSiguienteDe(orden[i].periodo) === e.periodo && orden[i].ultima < e.ultima
      ? [{ institucion, desde: iso(juliano(orden[i].ultima) + 1), hasta: e.ultima }] : []);
  });
}
/** Ausencia de movimiento NO prueba gasto cero. Sólo fechas presentes o intervalos documentados. */
export function observacionDelGasto({ filas: todas, instituciones, intervalos = [], hoy, banco = null }) {
  // I8: una compra anotada no es evidencia de que su día o su carpeta estén vistos.
  const filas = todas.filter(f => f.anotada !== true);
  const todasInstituciones = [...new Set([...filas.map(f => f.institucion ?? null), ...intervalos.map(v => v.institucion)])];
  instituciones ??= todasInstituciones.filter(i => !banco || bancoDeInstitucion(i) === banco);
  const fechasDeEvidencia = [...filas.filter(f => instituciones.includes(f.institucion ?? null)).map(f => f.fecha),
    ...intervalos.filter(v => instituciones.includes(v.institucion)).flatMap(v => [v.desde, v.hasta < hoy ? v.hasta : hoy])].filter(f => f <= hoy);
  const meses = [...new Set([...fechasDeEvidencia.map(f => f.slice(0, 7)),
    ...intervalos.filter(v => instituciones.includes(v.institucion) && v.desde <= hoy).flatMap(v => mesesEntre(v.desde.slice(0, 7), (v.hasta < hoy ? v.hasta : hoy).slice(0, 7)))])].sort();
  const fechas = new Map(instituciones.map(i => [i, new Set(filas.filter(f => (f.institucion ?? null) === i && f.fecha <= hoy).map(f => f.fecha))]));
  const cubre = (i, fecha) => intervalos.some(v => v.institucion === i && fecha >= v.desde && fecha <= v.hasta);
  const observado = (fecha) => fecha <= hoy && instituciones.length > 0 && instituciones.every(i =>
    fechas.get(i).has(fecha) || cubre(i, fecha));
  return { observado, completo: (mes) => diasDeMes(mes).every(observado), instituciones, todasInstituciones, meses, fechas: fechasDeEvidencia };
}

/** Traducción única del contrato GET a los parámetros del modelo. */
export function entradaDeGasto(q = {}) {
  return { tipo: q.p, mes: q.mes, semana: q.sem, desde: q.de, hasta: q.a, institucion: q.banco, categoria: q.cat };
}
