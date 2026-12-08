// app-local/contrato-limites — el contrato de los LÍMITES por categoría (pieza 2 del plan del
// presupuesto): las filas de «Tu presupuesto» con su límite, la simulación de poner o retirar uno, y
// los avisos que llegan a anotar, a cargar actividad y a «Tu semana». Parte de `contrato.mjs`: este
// módulo no importa nada.

const PALABRAS = ["dentro", "cerca", "pasado"];
const OPS = ["poner", "propuesta", "todas"];
const esCentavos = (x) => Number.isInteger(x) && x >= 0;
const esMonto = (x) => x === null || Number.isInteger(x);
const esMes = (x) => typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
const esGlosa = (g) => typeof g === "string" && g.length >= 8;

/**
 * Una fila con límite propio: la propuesta entera, el límite de hoy (o null si sólo rigió en el mes
 * comparado), la palabra cerrada y presente sólo con un límite que juzgar. Una fila que admite
 * límite lo dice con un booleano; «sin categoría» nunca lo lleva.
 */
function erroresDeFila(f, donde, { admite = true } = {}) {
  const e = [];
  if (!admite) {
    if ("admite_limite" in (f ?? {}) || "limite_centavos" in (f ?? {})) e.push(`${donde}:sin-categoria-con-limite`);
    return e;
  }
  if (typeof f?.admite_limite !== "boolean") e.push(`${donde}:sin-admite-limite`);
  if (!("limite_centavos" in (f ?? {}))) return e;
  if (!Number.isInteger(f.propuesta_centavos)) e.push(`${donde}:propuesta`);
  if (f.limite_centavos !== null && !esCentavos(f.limite_centavos)) e.push(`${donde}:limite`);
  if ("limite_del_mes_centavos" in f && f.limite_del_mes_centavos !== null && !esCentavos(f.limite_del_mes_centavos)) e.push(`${donde}:limite-del-mes`);
  if ("limite_desde" in f && f.limite_desde !== null && !esMes(f.limite_desde)) e.push(`${donde}:limite-desde`);
  if (f.limite_centavos !== null && f.admite_limite !== true) e.push(`${donde}:limite-sin-admitir`);
  const delMes = "limite_del_mes_centavos" in f ? f.limite_del_mes_centavos : f.limite_centavos;
  if (delMes === null ? f.estado !== null : !PALABRAS.includes(f.estado)) e.push(`${donde}:palabra:${f.estado}`);
  if (f.pct_del_limite !== null && (typeof f.pct_del_limite !== "number" || f.pct_del_limite < 0)) e.push(`${donde}:pct`);
  return e;
}

/** La foto del antes o del después: lo que va a deuda y el tope (enteros o null) y cada categoría tocada. */
function erroresDeFoto(x, donde) {
  if (!x || !esMonto(x.a_deuda?.centavos ?? null) || !esMonto(x.tope?.centavos ?? null) || !Array.isArray(x.categorias)) return [`${donde}:sin-forma`];
  return x.categorias.flatMap((c, i) => (typeof c?.categoria === "string" && c.categoria && ["limite", "propuesta"].includes(c.fuente)
    && esMonto(c.rige_centavos ?? null) && esMonto(c.propuesta_centavos ?? null) ? [] : [`${donde}#${i}:sin-forma`]));
}

/** La simulación: el plan con su token y sus declaraciones del mes, o cada error con su glosa. */
function erroresDeSimulacion(s) {
  if (typeof s?.ok !== "boolean" || !s.pedido || !OPS.includes(s.pedido.op)) return ["presupuesto.simulacion:sin-forma"];
  if (!s.ok) return Array.isArray(s.errores) && s.errores.length && s.errores.every(esGlosa) ? [] : ["presupuesto.simulacion:errores-sin-glosa"];
  const e = [];
  if (!OPS.includes(s.op)) e.push("presupuesto.simulacion:op");
  if (typeof s.token !== "string" || !/^[0-9a-f]{64}$/.test(s.token)) e.push("presupuesto.simulacion:token");
  if (!Array.isArray(s.declaraciones) || !s.declaraciones.length
    || !s.declaraciones.every((d) => typeof d?.sujeto === "string" && d.sujeto && esMes(d.mes) && (d.centavos === null || esCentavos(d.centavos)))) e.push("presupuesto.simulacion:declaraciones");
  e.push(...erroresDeFoto(s.antes, "presupuesto.simulacion.antes"), ...erroresDeFoto(s.despues, "presupuesto.simulacion.despues"));
  return e;
}

/** Los avisos: cuántas categorías llevan palabra y las que van cerca o pasadas, nunca más que esas. */
function erroresDeAvisos(a, donde) {
  if (a === undefined) return [];
  if (!a || !Number.isInteger(a.n) || a.n < 1 || !Array.isArray(a.avisos) || a.avisos.length > a.n) return [`${donde}:sin-forma`];
  return a.avisos.flatMap((x, i) => (typeof x?.categoria === "string" && x.categoria && ["cerca", "pasado"].includes(x.estado)
    && esMonto(x.gastado ?? null) && esMonto(x.limite ?? null) && (x.pct === null || typeof x.pct === "number") ? [] : [`${donde}#${i}:sin-forma`]));
}

/** EL VALIDADOR de los límites, fail-closed, en las páginas que los llevan. */
export function erroresDeLimites(estado) {
  const e = [];
  if (estado.pagina === "presupuesto") {
    const pc = estado.presupuesto?.por_categoria;
    if (pc?.ok) {
      for (const [lista, nombre] of [["libres", "libres"], ["no_recorta", "no-recorta"]]) {
        if (Array.isArray(pc[lista])) pc[lista].forEach((f, i) => e.push(...erroresDeFila(f, `presupuesto.por-categoria.${nombre}#${i}`)));
      }
      if (pc.sin_categoria) e.push(...erroresDeFila(pc.sin_categoria, "presupuesto.por-categoria.sin-categoria", { admite: false }));
    }
    if (estado.simulacion !== undefined) e.push(...erroresDeSimulacion(estado.simulacion));
  }
  if (estado.pagina === "anotar" || estado.pagina === "actividad") e.push(...erroresDeAvisos(estado.avisos_de_limite, `${estado.pagina}.avisos-de-limite`));
  if (estado.pagina === "semana") e.push(...erroresDeAvisos(estado.semana?.avisos_de_limite, "semana.avisos-de-limite"));
  return e;
}
