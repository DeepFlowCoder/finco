// Part of `contrato.mjs`: the state of «Tu gasto».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { DIRECCIONES_DE_MESES, esMonto, esMes } from "./contrato-comun.mjs";

/**
 * «Tu gasto»: las fugas, las palabras de una diferencia contra tu promedio y las cubetas. Las MISMAS
 * de `gasto-modelo.mjs` (un test las cruza; acá se repiten porque este módulo no importa nada).
 */
export const CLASES_DE_FUGA_APP = Object.freeze(["nuevo", "posible-doble", "msi-nueva"]);
export const DIRECCIONES_DE_GASTO = Object.freeze(["arriba", "abajo", "igual"]);
export const CUBETAS_DE_GASTO = Object.freeze(["necesario", "discrecional", "mixto", "deuda", "sin-categoria"]);
// «Explorar» (D-GASTO 2026-11-11): el periodo, los hábitos y a qué gráfica enlaza cada uno. Las
// MISMAS de `gasto-modelo.mjs` (un test las cruza; acá se repiten porque este módulo no importa nada).
export const TIPOS_DE_PERIODO_APP = Object.freeze(["mes", "semana", "rango"]);
export const CLASES_DE_HABITO_APP = Object.freeze(["dia-caro", "tendencia-tres-meses", "disparo-tras-pago", "concentracion-comercio", "sin-categoria-alta"]);
export const GRAFICAS_DE_HABITO_APP = Object.freeze(["ritmo", "tendencia", "detalle", "categorias"]);

/**
 * «Tu gasto». FAIL-CLOSED: cada bloque llega `ok` con su forma, o con un motivo GLOSADO (se dibuja
 * como «todavía no» con su porqué, jamás un panel de ceros); todo monto es entero o `null`.
 */
export function erroresDeGasto(estado) {
  const e = [];
  const g = estado.gasto;
  if (!g || typeof g !== "object") return ["gasto:sin-modelo"];
  const glosado = (b, donde) => {
    if (!b || typeof b.ok !== "boolean") { e.push(`${donde}:sin-ok`); return false; }
    if (!b.ok && (typeof estado.glosas?.[b.motivo] !== "string" || estado.glosas[b.motivo].length < 8)) e.push(`${donde}:motivo-sin-glosa:${b.motivo}`);
    return b.ok;
  };
  const montos = (x, claves, donde) => { for (const k of claves) if (!esMonto(x?.[k] ?? null)) e.push(`${donde}:${k}`); };
  if (glosado(g.mes, "gasto.mes")) {
    if (!esMes(g.mes.comparado?.mes) || !Array.isArray(g.mes.ventana?.meses)) e.push("gasto.mes:sin-comparado");
    for (const [i, c] of [...(g.mes.cubetas ?? []), ...(g.mes.categorias ?? [])].entries()) {
      montos(c, ["mes_centavos", "promedio_centavos", "diferencia_centavos"], `gasto.mes#${i}`);
      if (!DIRECCIONES_DE_GASTO.includes(c.direccion)) e.push(`gasto.mes#${i}:direccion:${c.direccion}`);
      if ("semaforo" in c || "pastilla" in c) e.push(`gasto.mes#${i}:semaforo`);
    }
    if (!(g.mes.cubetas ?? []).every((c) => CUBETAS_DE_GASTO.includes(c.cubeta))) e.push("gasto.mes:cubeta-desconocida");
  }
  if (glosado(g.recortable, "gasto.recortable")) {
    g.recortable.filas.forEach((f, i) => {
      montos(f, ["libera_centavos", "interes_centavos"], `gasto.recortable#${i}`);
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push(`gasto.recortable#${i}:meses:${f.meses_direccion}`);
      if (f.escenario != null && (typeof f.escenario !== "object" || Object.values(f.escenario).some((t) => typeof t !== "string"))) e.push(`gasto.recortable#${i}:escenario-sin-forma`);
    });
  }
  if (glosado(g.comercios, "gasto.comercios")) {
    g.comercios.categorias.forEach((c, i) => {
      if (!Array.isArray(c.comercios)) { e.push(`gasto.comercios#${i}:no-lista`); return; }
      c.comercios.forEach((m, j) => { if (typeof m.comercio !== "string" || !m.comercio || !Number.isInteger(m.total_centavos) || !Array.isArray(m.movimientos)) e.push(`gasto.comercios#${i}.${j}:forma`); });
    });
  }
  if (glosado(g.banco, "gasto.banco")) {
    g.banco.meses.forEach((m, i) => { if (!esMes(m.mes) || !Number.isInteger(m.estados)) e.push(`gasto.banco#${i}:forma`); montos(m, ["intereses_centavos", "iva_centavos", "comisiones_centavos", "total_centavos"], `gasto.banco#${i}`); });
  }
  if (glosado(g.fugas, "gasto.fugas")) {
    g.fugas.lista.forEach((f, i) => { if (!CLASES_DE_FUGA_APP.includes(f.clase)) e.push(`gasto.fugas#${i}:clase:${f.clase}`); });
  }
  if (!g.ciegos || !Array.isArray(g.ciegos.carpetas)) e.push("gasto.ciegos:sin-forma");
  if (glosado(g.ritmo, "gasto.ritmo")) {
    if (!["pago", "calendario"].includes(g.ritmo.base)) e.push(`gasto.ritmo:base:${g.ritmo.base}`);
    for (const k of ["quincena", "semana"]) if (!Array.isArray(g.ritmo[k]) || g.ritmo[k].some((x) => !Number.isInteger(x?.promedio_centavos))) e.push(`gasto.ritmo:${k}`);
  }
  // «Explorar» (D-GASTO): el periodo y sus gráficas. Todo monto entero o `null`; un hueco NUNCA es
  // un cero, y ninguna fila de categoría trae semáforo (D1 = a sigue igual, decisión 2026-11-11).
  if (glosado(g.explorar, "gasto.explorar")) {
    const x = g.explorar;
    if (!TIPOS_DE_PERIODO_APP.includes(x.periodo?.tipo)) e.push(`gasto.explorar:tipo:${x.periodo?.tipo}`);
    if (x.periodo?.tipo === "mes" && !esMes(x.periodo.mes)) e.push("gasto.explorar:mes-forma");
    if (x.periodo?.tipo === "semana" && x.periodo.semana !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(x.periodo.semana))) e.push("gasto.explorar:semana-forma");
    if (x.periodo?.tipo === "rango" && (!esMes(x.periodo.desde) || !esMes(x.periodo.hasta))) e.push("gasto.explorar:rango-forma");
    montos(x.resumen ?? {}, ["total_centavos", "promedio_centavos", "diferencia_centavos"], "gasto.explorar.resumen");
    // La proyección «a este ritmo»: entera con su base de días, o `null` (callada: mes pasado,
    // periodo que no es un mes, o muy pocos días — nunca una cifra sin su porqué).
    const proy = x.resumen?.proyeccion ?? null;
    if (proy !== null && (!Number.isInteger(proy.proyectado_centavos) || proy.proyectado_centavos < 1
      || !Number.isInteger(proy.transcurridos) || proy.transcurridos < 1 || proy.transcurridos > 31
      || !Number.isInteger(proy.dias_mes) || proy.dias_mes < 28 || proy.dias_mes > 31)) e.push("gasto.explorar.resumen:proyeccion");
    if (!Number.isInteger(x.resumen?.n) || !DIRECCIONES_DE_GASTO.includes(x.resumen?.direccion)) e.push("gasto.explorar:resumen-forma");
    if (typeof x.resumen?.parcial !== "boolean") e.push("gasto.explorar:parcial");
    if (!esMonto(x?.media_mensual_centavos ?? null)) e.push("gasto.explorar:media-mensual");
    // La división del periodo (vida vs servicio de deuda, 0348→v2) y las alertas de tendencia:
    // siempre presentes (un cero observado es un dato, no un hueco), montos enteros.
    const vd = x.vida_deuda;
    if (!vd || !Number.isInteger(vd.consumo_centavos) || !Number.isInteger(vd.deuda_centavos) || !Number.isInteger(vd.n_consumo) || !Number.isInteger(vd.n_deuda)) e.push("gasto.explorar:vida-deuda-sin-forma");
    if (!Array.isArray(x.alertas)) e.push("gasto.explorar:alertas-no-lista");
    else x.alertas.forEach((a, i) => {
      if (typeof a?.categoria !== "string" || !a.categoria || !Number.isInteger(a?.meses_alza) || a.meses_alza < 1 || !Number.isInteger(a?.desde_centavos) || !Number.isInteger(a?.ahora_centavos)) e.push(`gasto.explorar.alertas#${i}:forma`);
    });
    if (!Array.isArray(x.referencia?.meses) || x.referencia.meses.some(m => !esMes(m)) || !Array.isArray(x.referencia?.parciales)) e.push("gasto.explorar:referencia");
    (x.categorias ?? []).forEach((c, i) => {
      montos(c, ["total_centavos", "promedio_centavos", "diferencia_centavos"], `gasto.explorar.categorias#${i}`);
      if (!DIRECCIONES_DE_GASTO.includes(c.direccion)) e.push(`gasto.explorar.categorias#${i}:direccion`);
      if ("semaforo" in c || "pastilla" in c) e.push(`gasto.explorar.categorias#${i}:semaforo`);
    });
    const t = x.tendencia ?? {};
    if (!["mes", "semana"].includes(t.unidad) || !Array.isArray(t.puntos) || !Array.isArray(t.series)) e.push("gasto.explorar:tendencia-forma");
    else t.series.forEach((s, i) => {
      if (!Array.isArray(s.datos) || s.datos.length !== t.puntos.length || s.datos.some((d) => !esMonto(d))) e.push(`gasto.explorar.tendencia#${i}:datos`);
    });
    (x.bancos ?? []).forEach((b, i) => {
      montos(b, ["total_centavos"], `gasto.explorar.bancos#${i}`);
      if (!Array.isArray(b.cuentas) || b.cuentas.some(c => !Number.isInteger(c.total_centavos))) e.push(`gasto.explorar.bancos#${i}:cuentas`);
      (b.principales ?? []).forEach((p, j) => montos(p, ["total_centavos"], `gasto.explorar.bancos#${i}.${j}`));
    });
    const cal = x.calor ?? {};
    if (!["pago", "calendario"].includes(cal.base) || !Array.isArray(cal.celdas) || cal.celdas.length !== 7
      || cal.celdas.some((f) => !Array.isArray(f) || f.length !== 5 || f.some((v) => !esMonto(v)))) e.push("gasto.explorar:calor-forma");
    const estadosDeDia = ["observado", "parcial", "sin-observar", "futuro", "fuera-del-periodo"];
    if (!Array.isArray(cal.estados) || cal.estados.length !== 7 || cal.estados.some(f => !Array.isArray(f) || f.length !== 5 || f.some(v => !estadosDeDia.includes(v)))) e.push("gasto.explorar:observacion");
    for (const campo of ["dias_observados", "dias_periodo"]) {
      if (!Array.isArray(cal[campo]) || cal[campo].length !== 7 || cal[campo].some(f => !Array.isArray(f) || f.length !== 5 || f.some(v => !Number.isInteger(v) || v < 0))) e.push(`gasto.explorar:${campo}`);
    }
    (x.habitos ?? []).forEach((h, i) => {
      if (!CLASES_DE_HABITO_APP.includes(h.clase)) e.push(`gasto.explorar.habitos#${i}:clase:${h.clase}`);
      if (!GRAFICAS_DE_HABITO_APP.includes(h.grafica)) e.push(`gasto.explorar.habitos#${i}:grafica:${h.grafica}`);
      const prueba = h.evidencia;
      const porDia = h.clase === "dia-caro" || h.clase === "disparo-tras-pago";
      if (prueba?.periodo?.tipo !== "rango" || !esMes(prueba.periodo.desde) || !esMes(prueba.periodo.hasta) || !prueba.filtros || !Array.isArray(prueba.filas)
        || prueba.filas.some(f => !Number.isInteger(f.centavos) || f.centavos < 0)
        || (prueba.comparacion !== null && (!Array.isArray(prueba.comparacion) || prueba.comparacion.some(f => !Number.isInteger(f.centavos) || f.centavos < 0)))
        || (porDia && [...prueba.filas, ...(prueba.comparacion ?? [])].some(f => !Number.isInteger(f.dias) || f.dias < 1))) e.push(`gasto.explorar.habitos#${i}:evidencia`);

    });
    if (x.detalle != null) {
      montos(x.detalle, ["total_centavos"], "gasto.explorar.detalle");
      if (!Array.isArray(x.detalle.comercios) || !Array.isArray(x.detalle.movimientos)) e.push("gasto.explorar:detalle-forma");
    }
    const o = x.opciones ?? {};
    if (!Array.isArray(o.meses) || !Array.isArray(o.semanas) || !Array.isArray(o.instituciones) || !Array.isArray(o.categorias)) e.push("gasto.explorar:opciones-forma");
  }
  return e;
}
