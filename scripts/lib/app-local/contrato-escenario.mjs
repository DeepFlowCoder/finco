// Part of `contrato.mjs`: the state of «Armar escenario».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { DIRECCIONES_DE_MESES, DIRECCIONES_DE_INTERES, errorDeToken, esMonto, esMes } from "./contrato-comun.mjs";

/**
 * «Armar escenario»: los órdenes, las direcciones de una diferencia y las variables que se mueven.
 * Los MISMOS de `escenario.mjs` (un test los cruza; acá se repiten porque este módulo no importa nada).
 */
export const ORDENES_DE_ESCENARIO_APP = Object.freeze(["recomendado", "manual"]);
export const VARIABLES_DE_ESCENARIO = Object.freeze(["nivel", "pct_mixto", "pct_sincat", "recortes", "bajas", "plazo", "extra", "colchon", "extraordinarios", "orden"]);

/**
 * «Armar escenario». FAIL-CLOSED: un monto que no es entero (o `null`), un mes sin forma, un motivo
 * dicho sin su glosa, una variable movida que no se guarda sin su porqué, o un formulario de guardar
 * sin token, y la página no se dibuja. La vista dibuja lo que llega; acá se exige que llegue entero.
 */
export function erroresDeEscenario(estado) {
  const e = [];
  const glosado = (m, donde) => { if (m != null && (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8)) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const v = estado.vigente;
  if (!v || typeof v !== "object") return ["escenario:sin-vigente"];
  if (!esMes(v.libre_en) || !esMonto(v.interes_centavos) || !esMonto(v.tope_centavos) || !esMonto(v.a_deuda_centavos)) e.push("escenario.vigente:forma");
  if (!Array.isArray(v.calendario) || v.calendario.some((c) => !esMes(c?.mes) || !Number.isInteger(c?.saldo_centavos))) e.push("escenario.vigente:calendario");
  glosado(v.motivo, "escenario.vigente");
  const x = estado.variables;
  if (!x || !Number.isInteger(x.nivel) || !Number.isInteger(x.pct_mixto) || !Number.isInteger(x.pct_sincat) || !Number.isInteger(x.extra_centavos)) e.push("escenario:variables-sin-forma");
  else if (!ORDENES_DE_ESCENARIO_APP.includes(x.orden)) e.push(`escenario:orden-desconocido:${x.orden}`);
  if (!Array.isArray(estado.errores)) e.push("escenario:errores-no-lista");
  else estado.errores.forEach((r, i) => { if (typeof r?.campo !== "string" || typeof r?.glosa !== "string" || r.glosa.length < 8) e.push(`escenario:error#${i}:sin-glosa`); });
  if (!Array.isArray(estado.categorias) || !Array.isArray(estado.bajables) || !Array.isArray(estado.ordenables)) e.push("escenario:controles-sin-forma");
  if (typeof estado.identidad?.ok !== "boolean" || !Array.isArray(estado.identidad?.campos)) e.push("escenario:sin-identidad");
  glosado(estado.motivo, "escenario");
  const s = estado.escenario;
  if (s == null) { if (!estado.motivo) e.push("escenario:sin-escenario-ni-motivo"); }
  else {
    for (const k of ["libre_en"]) if (!esMes(s[k])) e.push(`escenario.escenario:${k}`);
    for (const k of ["interes_centavos", "tope_centavos", "a_deuda_centavos", "abono_centavos", "necesario_centavos", "gasto_libre_centavos"]) if (!esMonto(s[k] ?? null)) e.push(`escenario.escenario:${k}`);
    if (s.diario && (!Number.isInteger(s.diario.minimo) || !Number.isInteger(s.diario.maximo))) e.push("escenario.escenario:diario-sin-rango");
    if (!Array.isArray(s.calendario) || s.calendario.some((c) => !esMes(c?.mes) || !Number.isInteger(c?.saldo_centavos))) e.push("escenario.escenario:calendario");
    if (!Array.isArray(s.recortes)) e.push("escenario.escenario:recortes-no-lista");
    if (!Array.isArray(s.bajas) || s.bajas.some((b) => !Number.isInteger(b?.centavos) || !Number.isInteger(b?.menos_al_mes_centavos))) e.push("escenario.escenario:bajas-sin-forma");
    glosado(s.motivo, "escenario.escenario");
    glosado(s.extraordinarios?.motivo, "escenario.extraordinarios");
  }
  const d = estado.diferencia;
  if (d != null) {
    if (d.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(d.meses_direccion)) e.push(`escenario.diferencia:meses:${d.meses_direccion}`);
    if (d.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(d.interes_direccion)) e.push(`escenario.diferencia:interes:${d.interes_direccion}`);
    if (!esMonto(d.interes_centavos) || (d.meses !== null && !Number.isInteger(d.meses))) e.push("escenario.diferencia:forma");
    glosado(d.motivo, "escenario.diferencia");
  }
  if (!Array.isArray(estado.movidas)) e.push("escenario:movidas-no-lista");
  else estado.movidas.forEach((m, i) => {
    if (!VARIABLES_DE_ESCENARIO.includes(m?.variable)) e.push(`escenario:movida#${i}:desconocida`);
    else if (!m.guardable && (typeof m.glosa !== "string" || m.glosa.length < 8)) e.push(`escenario:movida#${i}:sin-porque`);
  });
  if (estado.usar != null && (typeof estado.usar !== "object" || Object.values(estado.usar).some((t) => typeof t !== "string"))) e.push("escenario:usar-sin-forma");
  const sim = estado.simulacion;
  if (sim != null) {
    if (typeof sim.ok !== "boolean") e.push("escenario.simulacion:sin-ok");
    else if (sim.ok) {
      const t = errorDeToken(sim.token, "escenario.simulacion");
      if (t) e.push(t);
      if (!Array.isArray(sim.declaraciones) || !sim.declaraciones.length || sim.declaraciones.some((x) => typeof x?.clase !== "string" || !Number.isInteger(x?.pct))) e.push("escenario.simulacion:sin-declaraciones");
      for (const k of ["antes", "despues"]) if (!sim[k]?.nivel || !sim[k]?.a_deuda || !sim[k]?.libre_en) e.push(`escenario.simulacion.${k}:sin-forma`);
      if (!sim.usar || typeof sim.usar !== "object") e.push("escenario.simulacion:sin-variables");
    } else if (!Array.isArray(sim.errores) || !sim.errores.length) e.push("escenario.simulacion:rechazo-sin-errores");
    else sim.errores.forEach((g, i) => { if (typeof g !== "string" || g.length < 8) e.push(`escenario.simulacion:error#${i}:sin-glosa`); });
    if (sim.no_se_guarda != null && (!Array.isArray(sim.no_se_guarda) || sim.no_se_guarda.some((n) => typeof n?.glosa !== "string" || n.glosa.length < 8))) e.push("escenario.simulacion:no-se-guarda-sin-porque");
  }
  return e;
}
