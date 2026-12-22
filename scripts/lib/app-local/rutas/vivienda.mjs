import { RUTAS } from "../contrato.mjs";
import { marcarMes, declarar as declararVivienda, quitar as quitarVivienda, montosDeTexto, ver as verVivienda, GLOSAS_DE_VIVIENDA } from "../../acciones/vivienda.mjs";
import { lineasDeMeses } from "../../vivienda-mensual.mjs";
import { mesLargo } from "../../fecha-palabras.mjs";
import { base, codigoDe, dibujar, filaVista, hueco, rechazo } from "./comun.mjs";
import { PARA_QUE_SURTA, carpetasDeEntrada, carpetasDelLibro, carpetasTecleadas, enteroODefault, negadaConErrores, negativaDeDespacho, textoODefault } from "./compartido.mjs";

const TECLEADO_DE_VIVIENDA = ["total", "tolerancia", "min_retiros", "max_retiros", "texto_retiro", "texto_transferencia", "nota"];

/** Lo tecleado de la vivienda, como vuelve a la página (y como viaja oculto al guardar). */
function tecleadoDeVivienda(c) {
  return { ...Object.fromEntries(TECLEADO_DE_VIVIENDA.map((k) => [k, typeof c[k] === "string" ? c[k] : ""])), ...carpetasTecleadas(c) };
}

/** EL FORMULARIO → LA ENTRADA de `vivienda.declarar` (la que la terminal arma de STDIN y banderas). */
function entradaDeVivienda(insumos, t) {
  const m = montosDeTexto(t.total, t.tolerancia);
  if (!m.ok) return m;
  const c = carpetasDeEntrada(insumos, t);
  if (!c.ok) return c;
  return {
    ok: true,
    entrada: {
      total_centavos: m.total_centavos, tolerancia_centavos: m.tolerancia_centavos, instituciones: c.instituciones,
      texto_retiro: textoODefault(t.texto_retiro), texto_transferencia: textoODefault(t.texto_transferencia),
      min_retiros: enteroODefault(t.min_retiros), max_retiros: enteroODefault(t.max_retiros), nota: textoODefault(t.nota),
    },
  };
}

/** La regla declarada, como la dibuja la página (el total va: es la pantalla del capitán, D2). */
function reglaDeViviendaVista(v) {
  if (!v) return null;
  return {
    total_centavos: v.total_centavos, tolerancia_centavos: v.tolerancia_centavos, min_retiros: v.min_retiros, max_retiros: v.max_retiros,
    instituciones: v.instituciones, texto_retiro: v.texto_retiro, texto_transferencia: v.texto_transferencia,
    nota: v.nota ?? null, declarada_en: v.declarada_en ?? null,
  };
}

/** Los cambios de categoría medidos (`antes→después` → n), del más grande al más chico. */
const cambiosVista = (conteo) => Object.entries(conteo ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .map(([k, n]) => { const [de, a] = k.split("→"); return { de, a, n }; });

/** La simulación de declarar, como la dibuja la página: los meses, el resumen, los cambios y la sensibilidad. */
function simulacionDeDeclarar(plan, tecleado) {
  if (!plan.ok) return negadaConErrores(plan, GLOSAS_DE_VIVIENDA);
  const sim = plan.simulacion;
  const r = sim?.vivienda;
  return {
    ok: true, token: plan.token, entrada: tecleado, reemplaza: plan.reemplaza, declaracion: reglaDeViviendaVista(plan.declaracion),
    medida: sim ? {
      lineas: lineasDeMeses(r.meses, mesLargo), meses: r.meses.map((m) => ({ mes: m.mes, estado: m.estado })),
      resueltos: r.resueltos, ambiguos: r.ambiguos, sinCombinacion: r.sinCombinacion, aVivienda: r.aVivienda, aEfectivo: r.aEfectivo,
      cambios: cambiosVista(sim.cambios), sensibilidad: sim.sensibilidad, sin_movimiento: sim.sinMovimiento,
    } : null,
  };
}

function estadoDeVivienda(insumos, mes, { simulacion = null, declarar = null, quitar = null, tecleado = null, acuse = null, huecos = [] } = {}) {
  if (!mes) {
    const declarada = insumos.viviendaMensual;
    const meses = declarada ? (verVivienda(insumos).meses ?? []).filter((m) => m.estado === "ambiguo")
      .map((m) => ({ mes: m.mes, linea: lineasDeMeses([m], mesLargo)[0] })) : [];
    return {
      estado: base("vivienda", {
        mes: null, meses, regla: reglaDeViviendaVista(declarada), carpetas: carpetasDelLibro(insumos),
        declarar, quitar, tecleado, acuse, huecos,
      }),
    };
  }
  if (!insumos.viviendaMensual) {
    return { negativa: dibujar(estadoDeVivienda(insumos, null, { huecos: [hueco("sin-vivienda")] }).estado, 409) };
  }
  const est = marcarMes.ver(insumos, { mes });
  if (!est.ok) return { negativa: dibujar(estadoDeVivienda(insumos, null, { huecos: [hueco(est.motivo)] }).estado, codigoDe(est.motivo) === 200 ? 409 : codigoDe(est.motivo)) };
  return {
    est,
    estado: base("vivienda", { mes, meses: [], candidatas: est.candidatas.map((f) => filaVista(f)), simulacion, acuse, huecos }),
  };
}

function verViviendaPagina(insumos, { consulta }) {
  const r = estadoDeVivienda(insumos, consulta.mes || null);
  return r.negativa ?? dibujar(r.estado);
}

function simularVivienda(insumos, { cuerpo }) {
  if (!cuerpo.mes) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = estadoDeVivienda(insumos, cuerpo.mes);
  if (r.negativa) return r.negativa;
  if (!cuerpo.linea_hash) return dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] });
  const plan = marcarMes.simular(r.est, { linea_hash: cuerpo.linea_hash });
  r.estado.simulacion = plan.ok
    ? { ok: true, token: plan.token, linea_hash: cuerpo.linea_hash, linea: lineasDeMeses([plan.mes], mesLargo)[0] }
    : { ok: false, linea_hash: cuerpo.linea_hash, huecos: [hueco(plan.motivo)] };
  return dibujar(r.estado, plan.ok ? 200 : codigoDe(plan.motivo));
}

function guardarVivienda(insumos, { cuerpo, releer }) {
  if (!cuerpo.mes || !cuerpo.linea_hash || !cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = estadoDeVivienda(insumos, cuerpo.mes);
  if (r.negativa) return r.negativa;
  const negar = (motivo) => dibujar({ ...r.estado, huecos: [hueco(motivo)] }, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  const plan = marcarMes.simular(r.est, { linea_hash: cuerpo.linea_hash });
  if (!plan.ok) return negar(plan.motivo);
  const acuse = marcarMes.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  const texto = `✓ ${lineasDeMeses([plan.mes])[0]} · guardado. ${PARA_QUE_SURTA}`;
  return dibujar(estadoDeVivienda(despues.insumos, null, { acuse: texto }).estado);
}

/** Declarar: el plan de la acción sobre lo tecleado (o la negativa de lo tecleado, con su motivo). */
function planDeDeclarar(insumos, tecleado) {
  const e = entradaDeVivienda(insumos, tecleado);
  if (!e.ok) return negativaDeDespacho(e.motivo);
  return declararVivienda.simular(declararVivienda.ver(insumos), e.entrada);
}

function simularDeclararVivienda(insumos, { cuerpo }) {
  const tecleado = tecleadoDeVivienda(cuerpo);
  const plan = planDeDeclarar(insumos, tecleado);
  return dibujar(estadoDeVivienda(insumos, null, { tecleado, declarar: simulacionDeDeclarar(plan, tecleado) }).estado, plan.ok ? 200 : 400);
}

function guardarDeclararVivienda(insumos, { cuerpo, releer }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const tecleado = tecleadoDeVivienda(cuerpo);
  const plan = planDeDeclarar(insumos, tecleado);
  if (!plan.ok) return dibujar(estadoDeVivienda(insumos, null, { tecleado, declarar: simulacionDeDeclarar(plan, tecleado) }).estado, 400);
  const acuse = declararVivienda.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return dibujar(estadoDeVivienda(insumos, null, { tecleado, huecos: [hueco(acuse.motivo)] }).estado, codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeVivienda(despues.insumos, null, { acuse: `✓ Guardaste la regla de vivienda por total mensual${plan.reemplaza ? " (reemplaza la que había)" : ""}. ${PARA_QUE_SURTA}` }).estado);
}

function simularQuitarVivienda(insumos) {
  const plan = quitarVivienda.simular(quitarVivienda.ver(insumos));
  const quitar = plan.ok ? { ok: true, token: plan.token } : { ok: false, huecos: [hueco(plan.motivo)] };
  return dibujar(estadoDeVivienda(insumos, null, { quitar }).estado, plan.ok ? 200 : 409);
}

function guardarQuitarVivienda(insumos, { cuerpo, releer }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = quitarVivienda.simular(quitarVivienda.ver(insumos));
  const negar = (motivo) => dibujar(estadoDeVivienda(insumos, null, { huecos: [hueco(motivo)] }).estado, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!plan.ok) return negar(plan.motivo);
  const acuse = quitarVivienda.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeVivienda(despues.insumos, null, { acuse: `✓ Quitaste la regla de vivienda por total mensual. ${PARA_QUE_SURTA}` }).estado);
}

// ── P5 · LAS REGLAS LOCALES (PR 3) ──────────────────────────────────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_VIVIENDA = Object.freeze({
  [`GET ${RUTAS.vivienda}`]: verViviendaPagina,
  [`POST ${RUTAS.viviendaSimular}`]: simularVivienda,
  [`POST ${RUTAS.viviendaGuardar}`]: guardarVivienda,
  [`POST ${RUTAS.viviendaDeclararSimular}`]: simularDeclararVivienda,
  [`POST ${RUTAS.viviendaDeclararGuardar}`]: guardarDeclararVivienda,
  [`POST ${RUTAS.viviendaQuitarSimular}`]: simularQuitarVivienda,
  [`POST ${RUTAS.viviendaQuitarGuardar}`]: guardarQuitarVivienda,
});
