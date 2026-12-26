// Part of `contrato.mjs`: the state of «Tu presupuesto».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { esMonto, esMes } from "./contrato-comun.mjs";

/**
 * «Tu presupuesto». FAIL-CLOSED: el nivel con su fuente, el tope con su monto o su motivo glosado, la
 * capacidad por nivel (el tope SIEMPRE entero; el abono entero o `null` con su motivo), lo gastado
 * contra su referencia por categoría (dirección cerrada), la cobertura declarada y los apartados
 * (entero o `null`: sin medir, jamás un cero inventado). Todo monto entero o `null`.
 */
export function erroresDePresupuesto(estado) {
  const e = [];
  const g = estado.presupuesto;
  if (!g || typeof g !== "object") return ["presupuesto:sin-modelo"];
  const glosa = (m, donde) => { if (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const monto = (x, k, donde) => { if (!esMonto(x?.[k] ?? null)) e.push(`${donde}:${k}`); };
  if (!g.nivel || typeof g.nivel.nombre !== "string" || (g.nivel.pct !== null && !Number.isInteger(g.nivel.pct)) || typeof g.nivel.fuente !== "string") e.push("presupuesto:nivel-sin-forma");
  for (const b of ["tope", "a_deuda"]) {
    if (!g[b] || typeof g[b].ok !== "boolean") { e.push(`presupuesto.${b}:sin-ok`); continue; }
    if (!g[b].ok) glosa(g[b].motivo, `presupuesto.${b}`);
    monto(g[b], "centavos", `presupuesto.${b}`);
  }
  if (g.a_deuda?.libre_en !== null && !esMes(g.a_deuda?.libre_en)) e.push("presupuesto.a_deuda:libre-en");
  if (!g.diario || !esMonto(g.diario.minimo) || !esMonto(g.diario.maximo) || !esMonto(g.diario.tope_quincena)) e.push("presupuesto:diario-sin-forma");
  if (!g.capacidad || typeof g.capacidad.ok !== "boolean") e.push("presupuesto.capacidad:sin-ok");
  else if (!g.capacidad.ok) glosa(g.capacidad.motivo, "presupuesto.capacidad");
  else {
    if (!Array.isArray(g.capacidad.niveles) || !g.capacidad.niveles.length) e.push("presupuesto.capacidad:sin-niveles");
    else g.capacidad.niveles.forEach((n, i) => {
      if (typeof n?.nombre !== "string" || !Number.isInteger(n?.nivel) || !Number.isInteger(n?.tope_centavos)) e.push(`presupuesto.capacidad#${i}:forma`);
      monto(n, "abono_centavos", `presupuesto.capacidad#${i}`);
      if (n?.abono_centavos === null && n?.motivo == null) e.push(`presupuesto.capacidad#${i}:abono-sin-motivo`);
      if (n?.motivo != null) glosa(n.motivo, `presupuesto.capacidad#${i}`);
    });
  }
  const filaCat = (f, donde) => {
    if (typeof f?.categoria !== "string" || !f.categoria) e.push(`${donde}:sin-categoria`);
    monto(f, "gastado_centavos", donde);
    monto(f, "referencia_centavos", donde);
    if (f?.direccion !== "encima" && f?.direccion !== "dentro") e.push(`${donde}:direccion:${f?.direccion}`);
  };
  if (!g.por_categoria || typeof g.por_categoria.ok !== "boolean") e.push("presupuesto.por-categoria:sin-ok");
  else if (!g.por_categoria.ok) glosa(g.por_categoria.motivo, "presupuesto.por-categoria");
  else {
    const c = g.por_categoria.comparado;
    if (!c || !esMes(c?.mes) || !["en-curso", "ultimo-cerrado"].includes(c?.tipo) || !Number.isInteger(c?.n_filas) || typeof c?.provisional !== "boolean" || typeof c?.a_medio_ingerir !== "boolean") e.push("presupuesto.por-categoria:comparado-sin-forma");
    for (const [lista, nombre] of [["libres", "libres"], ["no_recorta", "no-recorta"]]) {
      if (!Array.isArray(g.por_categoria[lista])) { e.push(`presupuesto.por-categoria:${nombre}-no-lista`); continue; }
      g.por_categoria[lista].forEach((f, i) => filaCat(f, `presupuesto.por-categoria.${nombre}#${i}`));
    }
    const s = g.por_categoria.sin_categoria;
    if (!s) e.push("presupuesto.por-categoria:sin-sin-categoria");
    else {
      filaCat(s, "presupuesto.por-categoria.sin-categoria");
      const pr = s.proporcion;
      if (!pr || (pr.mes !== null && typeof pr.mes !== "number") || (pr.ventana !== null && typeof pr.ventana !== "number") || typeof pr.difieren !== "boolean") e.push("presupuesto.por-categoria:proporcion-sin-forma");
    }
  }
  if (!g.cobertura || (g.cobertura.pct !== null && typeof g.cobertura.pct !== "number") || (g.cobertura.hasta !== null && !esMes(g.cobertura.hasta))) e.push("presupuesto:cobertura-sin-forma");
  else if (g.cobertura.pct === null) glosa(g.cobertura.motivo ?? "sin-raiz", "presupuesto.cobertura");
  monto(g, "apartados_centavos", "presupuesto");
  // «Llevas gastado» + la proyección «a este ritmo»: el mes con su base de días, montos enteros o
  // `null` (callada: día 1–2, sin gasto, o el comparado no es el mes en curso).
  const py = g.proyeccion ?? null;
  if (py !== null && (!esMes(py.mes) || !Number.isInteger(py.gastado_centavos) || py.gastado_centavos < 0
    || !esMonto(py.proyectado_centavos) || (py.pct_tope !== null && (typeof py.pct_tope !== "number" || py.pct_tope < 0 || py.pct_tope > 1000))
    || (py.transcurridos !== null && (!Number.isInteger(py.transcurridos) || py.transcurridos < 1 || py.transcurridos > 31))
    || (py.dias_mes !== null && (!Number.isInteger(py.dias_mes) || py.dias_mes < 28 || py.dias_mes > 31)))) e.push("presupuesto:proyeccion-sin-forma");
  return e;
}
