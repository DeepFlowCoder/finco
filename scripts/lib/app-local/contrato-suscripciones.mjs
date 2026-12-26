// Part of `contrato.mjs`: the state of «Suscripciones y comisiones».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { DIRECCIONES_DE_MESES, DIRECCIONES_DE_INTERES, errorDeToken, esMonto, esMes } from "./contrato-comun.mjs";

/**
 * «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6): los MISMOS catálogos de
 * `recurrentes-modelo.mjs` (`CONFIANZAS`, `CUMPLE`), `decisiones-recurrentes.mjs` (`DECISIONES`,
 * `ESTADOS_DE_DECISION`), `comisiones-modelo.mjs` (`CLASES_DE_COMISION`, `LUGARES_DE_LA_APP`) y del
 * acto (`TIPOS_DE_RECURRENTE`); un test los cruza: acá se repiten porque este módulo no importa nada.
 */
export const CONFIANZAS_APP = Object.freeze(["segura", "probable", "posible"]);
export const DECISIONES_APP = Object.freeze(["conservar", "cancelar", "revisar"]);
export const ESTADOS_DE_DECISION_APP = Object.freeze(["sin-decidir", "conservar", "conservar-subio", "cancelar-esperando", "cancelar-confirmada", "cancelar-sigue-cobrando", "revisar", "huerfana"]);
export const TIPOS_DE_RECURRENTE_APP = Object.freeze(["suscripcion", "comision"]);
export const CLASES_DE_COMISION_APP = Object.freeze(["anualidad", "pago-tardio", "manejo-de-cuenta", "cajero", "disposicion-de-efectivo", "sobregiro", "otra"]);
export const CUMPLE_APP = Object.freeze(["si", "no", "sin-observar"]);
export const LUGARES_DE_EVITAR_APP = Object.freeze(["plan", "semana"]);
export const VIDAS_APP = Object.freeze(["activa", "sin-confirmar", "ya-no-cobra"]);
/** Las secciones de la pantalla, en su orden (el del mock aprobado). */
export const SECCIONES_DE_SUSCRIPCIONES = Object.freeze(["atencion", "por-decidir", "comisiones", "decididas", "ya-no-cobran", "posibles"]);

/**
 * DÓNDE SE VE cada cargo: la columna «Dónde se ve» de la tabla de estados de la cláusula, más la
 * confianza (lo posible va plegado, D5) y la vida (lo que ya no cobra se lista aparte). Es FORMA, no
 * juicio: el estado y la confianza ya los decidieron el acto y el detector; esto sólo dice en qué
 * sección se dibujan. La vista la pide acá y el contrato la exige a cada cargo.
 */
export function seccionDeRecurrente(it) {
  if (it.estado === "cancelar-sigue-cobrando" || it.estado === "conservar-subio") return "atencion";
  if (["conservar", "cancelar-esperando", "cancelar-confirmada"].includes(it.estado)) return "decididas";
  if (it.vida === "ya-no-cobra") return "ya-no-cobran";
  if (it.confianza === "posible") return "posibles";
  return it.tipo === "comision" ? "comisiones" : "por-decidir";
}

const esDia = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const esAncla = (x) => typeof x === "string" && /^[0-9a-f]{16,}$/i.test(x);

/**
 * «Suscripciones y comisiones». FAIL-CLOSED y SIN SEMÁFORO: cada cargo llega con su tipo, su ancla,
 * su confianza y su estado de los catálogos cerrados, su costo en centavos enteros (o `null`, un
 * hueco), su evidencia criterio por criterio, y sin pastilla ni color propio; un motivo se dice con
 * su glosa; un formulario de guardar sin token no existe.
 */
export function erroresDeRecurrentes(estado) {
  const e = [];
  const s = estado.suscripciones;
  if (!s || typeof s !== "object") return ["suscripciones:sin-modelo"];
  const glosado = (m, donde) => { if (m != null && (typeof estado.glosas?.[m] !== "string" || estado.glosas[m].length < 8)) e.push(`${donde}:motivo-sin-glosa:${m}`); };
  const entero = (x) => Number.isInteger(x) && x >= 0;
  if (!esDia(s.hoy)) e.push("suscripciones:hoy");
  const t = s.se_cobra;
  if (!t || !Number.isInteger(t.al_mes_centavos) || !Number.isInteger(t.al_anio_centavos) || !entero(t.suscripciones) || !entero(t.comisiones)
    || typeof t.aproximado !== "boolean" || !t.fuera || !["posibles", "ya_no_cobran", "confirmadas"].every((k) => entero(t.fuera[k]))) e.push("suscripciones:se-cobra-sin-forma");
  if (!Array.isArray(s.banda) || s.banda.some((b) => typeof b?.institucion !== "string" || !(b.hasta === null || esDia(b.hasta)) || !entero(b.esperados) || b.esperados < 1)) e.push("suscripciones:banda-sin-forma");
  if (!Array.isArray(s.carpetas) || s.carpetas.some((c) => typeof c?.institucion !== "string" || !(c.hasta === null || esDia(c.hasta)))) e.push("suscripciones:carpetas-sin-forma");
  if (!Array.isArray(s.etiquetadas) || s.etiquetadas.some((x) => !["padres", "hermano"].includes(x?.etiqueta) || !entero(x.n) || !Number.isInteger(x.al_mes_centavos))) e.push("suscripciones:etiquetadas-sin-forma");
  if (s.contexto != null && (!esMonto(s.contexto.intereses_centavos) || !esMonto(s.contexto.iva_centavos) || !entero(s.contexto.n_meses_medidos ?? 0))) e.push("suscripciones:contexto-sin-forma");
  if (!entero(s.debiles)) e.push("suscripciones:debiles");
  if (!Array.isArray(s.comisiones_posibles) || s.comisiones_posibles.some((p) => !esDia(p?.fecha) || !Number.isInteger(p.importe_centavos) || !CLASES_DE_COMISION_APP.includes(p.clase))) e.push("suscripciones:comisiones-posibles-sin-forma");
  if (!Array.isArray(s.huerfanas) || s.huerfanas.some((h) => !esAncla(h?.ancla) || !DECISIONES_APP.includes(h.decision) || !esDia(h.fecha))) e.push("suscripciones:huerfanas-sin-forma");
  if (!Array.isArray(s.items)) return [...e, "suscripciones:items-no-lista"];
  const anclas = new Set();
  s.items.forEach((it, i) => {
    const d = `suscripciones#${i}`;
    if (!it || typeof it !== "object") { e.push(`${d}:no-objeto`); return; }
    if ("semaforo" in it || "pastilla" in it || "color" in it) e.push(`${d}:semaforo`);
    if (!TIPOS_DE_RECURRENTE_APP.includes(it.tipo)) e.push(`${d}:tipo:${it.tipo}`);
    if (!esAncla(it.ancla) || anclas.has(it.ancla)) e.push(`${d}:ancla`);
    anclas.add(it.ancla);
    if (!CONFIANZAS_APP.includes(it.confianza)) e.push(`${d}:confianza:${it.confianza}`);
    if (!ESTADOS_DE_DECISION_APP.includes(it.estado) || it.estado === "huerfana") e.push(`${d}:estado:${it.estado}`);
    if (it.decision !== null && !DECISIONES_APP.includes(it.decision)) e.push(`${d}:decision:${it.decision}`);
    if ((it.decision === null) !== (it.estado === "sin-decidir")) e.push(`${d}:decision-sin-estado`);
    if (it.vida !== null && !VIDAS_APP.includes(it.vida)) e.push(`${d}:vida:${it.vida}`);
    if (it.tipo === "comision" && !CLASES_DE_COMISION_APP.includes(it.clase)) e.push(`${d}:clase:${it.clase}`);
    if (it.nombre !== null && (typeof it.nombre !== "string" || !it.nombre)) e.push(`${d}:nombre`);
    if (typeof it.institucion !== "string" && it.institucion !== null) e.push(`${d}:institucion`);
    if (typeof it.suma !== "boolean" || (it.suma && it.confianza === "posible")) e.push(`${d}:suma`);
    const c = it.costo;
    if (c !== null && (!c || !Number.isInteger(c.al_mes_centavos) || !Number.isInteger(c.al_anio_centavos) || typeof c.aproximado !== "boolean")) e.push(`${d}:costo`);
    if (it.suma && c === null) e.push(`${d}:suma-sin-costo`);
    if (!it.ultimo || !esDia(it.ultimo.fecha) || !Number.isInteger(it.ultimo.importe_centavos) || !entero(it.cobros_n) || !entero(it.cobros_despues)) e.push(`${d}:cobros`);
    if (!Array.isArray(it.evidencia) || !it.evidencia.length || it.evidencia.some((x) => typeof x?.criterio !== "string" || !CUMPLE_APP.includes(x.cumple) || typeof x.dicho !== "string" || !x.dicho)) e.push(`${d}:evidencia`);
    const a = it.avisos;
    if (!a || typeof a.nueva !== "boolean" || !Array.isArray(a.tambien_en)
      || (a.subio !== null && (!Number.isInteger(a.subio?.antes_centavos) || !Number.isInteger(a.subio?.ahora_centavos) || !esDia(a.subio?.desde)))) e.push(`${d}:avisos`);
    if (it.como_se_evita !== null && (typeof it.como_se_evita?.texto !== "string" || /:\/\//.test(it.como_se_evita.texto) || !Array.isArray(it.como_se_evita.lleva_a) || it.como_se_evita.lleva_a.some((l) => !LUGARES_DE_EVITAR_APP.includes(l)))) e.push(`${d}:como-se-evita`);
    const f = it.efecto;
    if (f != null) {
      if (!esMonto(f.deja_de_salir_centavos) || !esMonto(f.interes_centavos) || !esMes(f.libre_antes) || !esMes(f.libre_despues)) e.push(`${d}:efecto`);
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push(`${d}:efecto-meses`);
      if (f.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(f.interes_direccion)) e.push(`${d}:efecto-interes`);
      glosado(f.motivo, `${d}.efecto`);
    }
    if (!SECCIONES_DE_SUSCRIPCIONES.includes(seccionDeRecurrente(it))) e.push(`${d}:sin-seccion`);
  });
  const sim = estado.simulacion;
  if (sim != null) {
    const x = errorDeToken(sim.token, "suscripciones.simulacion");
    if (x) e.push(x);
    if (!sim.conteos || ![...DECISIONES_APP, "quitar"].every((k) => entero(sim.conteos[k]))) e.push("suscripciones.simulacion:conteos");
    if (!Array.isArray(sim.deseadas) || !sim.deseadas.length || sim.deseadas.some((r) => !esAncla(r?.ancla) || !(r.decision === null || DECISIONES_APP.includes(r.decision)))) e.push("suscripciones.simulacion:deseadas");
    if (!entero(sim.invalidas)) e.push("suscripciones.simulacion:invalidas");
    const f = sim.efecto;
    if (!f || !esMonto(f.deja_de_salir_centavos) || !esMonto(f.abono_suma_centavos) || !esMonto(f.ya_lo_pedia_centavos ?? null) || !esMonto(f.interes_centavos) || !esMes(f.libre_antes) || !esMes(f.libre_despues) || !entero(f.fuera)) e.push("suscripciones.simulacion:efecto");
    else {
      if (f.meses_direccion != null && !DIRECCIONES_DE_MESES.includes(f.meses_direccion)) e.push("suscripciones.simulacion:efecto-meses");
      if (f.interes_direccion != null && !DIRECCIONES_DE_INTERES.includes(f.interes_direccion)) e.push("suscripciones.simulacion:efecto-interes");
      if (f.plan != null && (typeof f.plan !== "object" || Object.values(f.plan).some((v) => typeof v !== "string"))) e.push("suscripciones.simulacion:plan-sin-forma");
      glosado(f.motivo, "suscripciones.simulacion.efecto");
    }
  }
  return e;
}
