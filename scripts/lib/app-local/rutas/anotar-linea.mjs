import { RUTAS } from "../contrato.mjs";
import { GLOSAS_DE_LINEA, MODO_DE_LINEA } from "../contrato-linea.mjs";
import { hoyLocal } from "../../fecha-local.mjs";
import { pesos } from "../pantallas/marco.mjs";
import { anotar as actoAnotar, GLOSAS_ANOTAR, MOTIVOS_DE_LINEA, pedidoDeLinea } from "../../acciones/anotar.mjs";
import { atajoGasto, MOTIVOS_DE_ATAJO } from "../../acciones/atajo-gasto.mjs";
import { dibujar, rechazo } from "./comun.mjs";
import { estadoDeAnotar, vistaDeAnotacion } from "./anotar.mjs";
import { nombres } from "../../acciones/nombres.mjs";
import { dibujarTarjetas } from "./tarjetas.mjs";

// «Escríbelo en una línea»: leer es el lector puro, escribir es SÓLO `acciones/anotar.mjs`. Completar sólo
// abre el formulario ya llenado; descartar y retirar son eventos que quedan en el historial.
const ayerDe = (hoy) => { const [a, m, d] = hoy.split("-").map(Number); return hoyLocal(new Date(a, m - 1, d - 1)); };
const hoyODia = (fecha, hoy) => (fecha === hoy ? "hoy" : fecha === ayerDe(hoy) ? "ayer" : fecha);
const sinCeros = (centavos) => pesos(centavos).replace(/\.00$/, "");
const resumenDe = (a, hoy) => `${sinCeros(a.centavos)}${a.moneda === "MXN" ? "" : ` ${a.moneda}`} · ${a.concepto ?? "sin concepto"} · ${a.medio === "efectivo" ? "Efectivo" : a.etiqueta} · ${hoyODia(a.fecha, hoy)}`;
const glosaDe = (motivo) => GLOSAS_DE_LINEA[motivo] ?? GLOSAS_ANOTAR[motivo] ?? "No se pudo guardar la línea.";

const JSON_UTF8 = "application/json; charset=utf-8";
const enJson = (codigo, valor) => ({ codigo, tipo: JSON_UTF8, cuerpo: JSON.stringify(valor) });
const ESTADOS_DEL_ATAJO = Object.freeze({ anotada: "anotado", "por-revisar": "por-revisar", negada: "negado", pendiente: "pendiente" });

/**
 * El atajo «Gasto» del iPhone: llega con una llave (el receptor ya verificó canal, identidad, rol y Origin) y
 * recibe JSON, no una página. Un id ya contestado vuelve con su respuesta sin escribir de nuevo (`atajo-gasto.mjs`).
 */
function manejarAtajo({ cuerpo, ctx, hoy }) {
  const r = atajoGasto.enviar({ atajo: ctx.atajo, rutas: ctx.rutas, lineas: cuerpo.lineas, hoy, via: ctx.via });
  if (r.llave === false) return enJson(403, { estado: "negado", motivo: r.motivo });
  if (!r.ok) return enJson(400, { estado: "negado", motivo: r.motivo, glosa: MOTIVOS_DE_ATAJO[r.motivo] });
  const resultados = r.resultados.map((x) => {
    const estado = ESTADOS_DEL_ATAJO[x.estado];
    if (x.estado === "anotada") return { id: x.id, estado, resumen: resumenDe(x.anotacion, hoy), glosa: vistaDeAnotacion(x.anotacion).glosa_estado };
    if (x.estado === "por-revisar") return { id: x.id, estado, motivos: x.motivos, falta: x.motivos.length ? x.motivos.map((m) => MOTIVOS_DE_LINEA[m]) : ["Revísala antes de guardar."] };
    return { id: x.id, estado, motivo: x.motivo, glosa: MOTIVOS_DE_ATAJO[x.motivo] ?? glosaDe(x.motivo) };
  });
  return enJson(200, { resultados });
}

function manejarLinea(ins, { ruta, cuerpo, ctx, hoy }) {
  if (ctx.atajo?.llave) return manejarAtajo({ cuerpo, ctx, hoy });
  const quien = ctx.quien ?? "titular:mac";
  const via = ctx.via ?? "app-local";
  const leer = () => actoAnotar.ver({ ...ctx.rutas }, { hoy });
  const personas = nombres.conLibro(ctx.rutas);
  const verAnotacion = (a) => vistaDeAnotacion(a, undefined, personas);
  const vacio = { medio: "", importe: "", concepto: "", categoria: "", sustituye: "", linea: "", fecha: hoy, moneda: "MXN" };
  const error = (r, codigo = 400) => rechazo("Revisa la línea", [{ clase: "respuesta-invalida", glosa: glosaDe(r.motivo) }], codigo);
  const est = leer();
  if (!est.ok) return error(est, 500);
  // The message box of «Tus tarjetas» sends `desde=tarjetas`: its answer comes back to the cards, where a line left «por revisar» is a card.
  const desdeTarjetas = cuerpo.desde === "tarjetas";
  const aTarjetas = (acuse, enfocar = null) => dibujarTarjetas(ctx, hoy, { insumos: ins, acuse, enfocar });

  if (ruta === RUTAS.anotarLineaCompletar) {
    const l = est.porRevisar.find((x) => x.id === Number(cuerpo.id));
    if (!l) return error({ motivo: "no-vigente" }, 409);
    return dibujar(estadoDeAnotar(est, { hoy, via, personas, pedido: pedidoDeLinea(l, hoy) }));
  }

  if (ruta === RUTAS.anotarLineaDescartar) {
    const r = actoAnotar.descartarLinea(ctx.rutas, cuerpo.id, { quien, via });
    if (!r.ok) return error(r, r.motivo === "no-vigente" ? 409 : 400);
    const despues = leer();
    if (despues.ok && desdeTarjetas) return aTarjetas("Línea descartada. Queda en el historial; no cuenta en tu seguimiento.");
    return despues.ok ? dibujar(estadoDeAnotar(despues, { hoy, via, personas, pedido: vacio }, { acuse: "Línea descartada. Queda en el historial; no cuenta en tu seguimiento." })) : error(despues, 500);
  }

  if (ruta === RUTAS.anotarLineaRetirar) {
    // Un toque: lo que la línea anotó se retira sin pedir otra confirmación, y el evento queda registrado.
    const plan = actoAnotar.simular(est, { op: "retirar", id: cuerpo.id });
    if (!plan.ok) return error(plan, 409);
    const r = actoAnotar.aplicar(plan, { token: plan.token, quien, via });
    if (!r.ok) return error(r, 409);
    const despues = leer();
    return despues.ok ? dibujar(estadoDeAnotar(despues, { hoy, via, personas, pedido: vacio }, { acuse: "Anotación retirada de tu seguimiento provisional. Queda en el historial." })) : error(despues, 500);
  }

  const r = actoAnotar.lineas(ctx.rutas, cuerpo.texto, { hoy, modo: ctx.modoDeLinea ?? MODO_DE_LINEA, quien, via });
  if (!r.ok) return error(r, r.motivo === "anotaciones-ilegibles" ? 500 : 400);
  const despues = leer();
  if (!despues.ok) return error(despues, 500);
  const [una] = r.resultados;
  if (una.estado === "para-confirmar") {
    // Modo «revisar»: se muestra antes de guardar, con el mismo token y el mismo formulario de siempre.
    const pedido = { ...vacio, ...una.pedido };
    const plan = actoAnotar.simular(despues, pedido);
    if (!plan.ok) return error(plan, 400);
    const duplicados = plan.duplicados.map((id) => verAnotacion(despues.vigentes.find((a) => a.id === id)));
    return dibujar(estadoDeAnotar(despues, { hoy, via, personas, pedido }, { simulacion: { token: plan.token } }, { op: "anotar", anotacion: verAnotacion({ ...plan.anotacion, autor: null }), duplicados }));
  }
  const resultados = r.resultados.map((x) => (x.estado === "anotada"
    ? { texto: x.texto, estado: "anotada", id: x.evento.id, resumen: resumenDe(x.anotacion, hoy), glosa_estado: verAnotacion(x.anotacion).glosa_estado }
    : { texto: x.texto, estado: "por-revisar", falta: x.motivos.length ? x.motivos.map((m) => MOTIVOS_DE_LINEA[m]) : ["Se leyó completa; revísala antes de guardar."] }));
  const n = resultados.filter((x) => x.estado === "anotada").length;
  const m = resultados.length - n;
  const acuse = [n ? `${n === 1 ? "Gasto anotado" : `${n} gastos anotados`} como provisional.` : "", m ? `${m === 1 ? "Una línea quedó" : `${m} líneas quedaron`} por revisar: no cuentan hasta que las completes.` : ""].filter(Boolean).join(" ");
  if (desdeTarjetas) return aTarjetas([acuse, ...resultados.filter((x) => x.estado === "anotada").map((x) => x.resumen)].join(" · "), m ? "linea|" : null);
  return dibujar(estadoDeAnotar(despues, { hoy, via, personas, pedido: vacio }, { acuse, linea: { modo: ctx.modoDeLinea ?? MODO_DE_LINEA, resultados } }));
}

/** El ruteo de «Escríbelo en una línea»: «método ruta» → quien la atiende. */
export const RUTEO_ANOTAR_LINEA = Object.freeze({
  [`POST ${RUTAS.anotarLinea}`]: manejarLinea,
  [`POST ${RUTAS.anotarLineaCompletar}`]: manejarLinea,
  [`POST ${RUTAS.anotarLineaDescartar}`]: manejarLinea,
  [`POST ${RUTAS.anotarLineaRetirar}`]: manejarLinea,
});
