import { RUTAS, LISTA_DE_LA_BANDEJA } from "../contrato.mjs";
import { leerTablero, leerInicio } from "../insumos.mjs";
import { propuestas } from "../../acciones/propuestas.mjs";
import { tableroCompleto, tableroCompacto, cabezaDelTablero } from "../../tablero-hogar-pantalla.mjs";
import { registro } from "../../acciones/registro.mjs";
import { nivel as actoNivel } from "../../acciones/nivel.mjs";
import { textoDeNivel } from "../pantallas/tablero.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";
import { rutasDePagos } from "./pagos.mjs";
import { reunirTarjetas, pedidoDeTarjeta, simulacionDeTarjeta, LECTURA_PARA_TARJETAS } from "./por-decidir.mjs";
import { bloqueDeDecidir } from "../pantallas/por-decidir.mjs";
import { estadoDelInicio, huecosDelTablero, panelDeInicio } from "../pantallas/inicio.mjs";
import { PARA_QUE_SURTA } from "./compartido.mjs";
import { dibujarTarjetas, EN_RATOS_LIBRES } from "./tarjetas.mjs";
import { libroDelPuente } from "../puente-tarjetas.mjs";
import { anotarResuelta, retirarResuelta } from "../hogar-de-tarjetas.mjs";

/** El enlace de un nivel del selector: un FILTRO en la URL (no escribe la declaración). */
export const hrefNivel = (nombre) => `${RUTAS.tablero}?nivel=${encodeURIComponent(nombre)}`;

/**
 * El tablero dibujado al nivel que se MIRA, con lo que traiga de fijar el nivel (su simulación, su
 * acuse o sus huecos). Lo lee su armado único (sólo lectura), entero y con sus montos (la cookie de
 * esta app es el permiso, D2), salvo con «Ocultar montos» en la Mac: entonces es el tablero de los teléfonos sin montos.
 * For the administrator it also reads the parents' shared book for «Con tus hermanos» (FC-Entry 153), never with the amounts
 * hidden: the answer is then a promise, because reading the book runs the other installation's command.
 */
export function dibujarTablero(ctx, hoy, opciones = {}, codigo = 200) {
  const libro = ctx.ocultarMontos ? null : libroDelPuente(ctx);
  return libro ? libro.then((puente) => tableroLeido(ctx, hoy, opciones, codigo, puente)) : tableroLeido(ctx, hoy, opciones, codigo, null);
}

function tableroLeido(ctx, hoy, { mira = null, simulacion = null, acuse = null, huecos = [], insumos = null, decidida = null }, codigo, puente) {
  // The «Por decidir» matters are composed over THIS reading (the weekly view's 14-day window comes from the same photo of the ledger), not over a second read.
  const r = leerTablero(ctx.rutas, { hoy, nivel: mira, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora, puente, ...(insumos ? LECTURA_PARA_TARJETAS(hoy) : {}) });
  if (!r.ok) return rechazo("No se pudo dibujar el tablero", [hueco("tablero-ilegible", r.motivo)], 500);
  const t = r.tablero;
  // `tableroCompacto` without amounts never receives a figure (`proyectarSinMontos`) and draws no chart. The level
  // selector, «Por decidir» and the guided start stay out: they print amounts or lead to forms that do not run while hidden.
  if (ctx.ocultarMontos) return dibujar(base("tablero", { cuerpo: tableroCompacto(t, { montos: false }), ceja: cabezaDelTablero(t).ceja, remoto: false }));
  // I10: la clave viaja por POST, desde la MISMA foto de I1 que dio el conteo.
  // Sin un pendiente conocido se abre la lista, nunca se inventa un expediente.
  const pendienteEn = (predicado) => {
    const p = r.pendientes?.lista.find(predicado);
    return p ? { ruta: RUTAS.registro, pendiente: p.clave } : RUTAS.registro;
  };
  const camposEn = pendienteEn((p) => p.clase === "dato" && ["dato-por-confirmar", "diferencia-de-fuentes"].includes(p.causa));
  const estadosEn = r.estado_por_bajar ? { ruta: RUTAS.registro, pendiente: r.estado_por_bajar.clave } : RUTAS.registro;
  // The guided start: while a step of the three is missing, one panel and a dashed line per section that waits for
  // it replace those sections; with all three done the board is drawn whole, as always.
  const inicio = estadoDelInicio(leerInicio(ctx.rutas.db));
  const guiado = !inicio.completo;
  // One filled button per board. A pending confirmation (a level or a «Por decidir» preview) owns it; otherwise the
  // guided start's next step does while it is up, and the «Por decidir» rows stay available as secondary controls.
  const confirmando = Boolean(simulacion?.ok || decidida);
  const cuerpo = tableroCompleto(t, {
    ...(guiado ? { antes: panelDeInicio(inicio, { donde: "tablero", ventana: ctx.via !== "hogar", primary: !confirmando }), reemplazos: huecosDelTablero(inicio) } : {}),
    hrefNivel, fijarEn: RUTAS.nivelSimular, montos: true, fichaEn: RUTAS.registro, registroEn: RUTAS.registro,
    enlaces: { pendientes: pendienteEn(() => true), campos: camposEn, propuestas: RUTAS.asesorPropuestas, diferido: `${RUTAS.registro}#pap-diferido`, estados: estadosEn },
    // «La cuenta, paso a paso» (recibo 0390): a dónde lleva cada operando de un plegable.
    vinculos: { gasto: RUTAS.gasto, ficha: RUTAS.registroFicha, bandeja: LISTA_DE_LA_BANDEJA, registro: RUTAS.registro, presupuesto: RUTAS.presupuesto, escenario: RUTAS.escenario },
  });
  // La cabeza del diseño (recibo 0357): ceja y título; el selector de nivel va en el cuerpo, bajo «Hoy».
  const { ceja } = cabezaDelTablero(t);
  // «Por decidir» comes from the usual judges and is read on every render: without insumos (a board that does not bring them) it is not drawn.
  // With the guided start up, «Trae tus datos» is its secondary link, and while nothing is done «Por decidir» would only compete with the first step.
  const tarjetas = insumos ? reunirTarjetas(ctx, insumos, hoy, r).filter((x) => !(guiado && x.id === "importar|trae")) : [];
  const decidir = insumos && !(guiado && inicio.hechos === 0) ? bloqueDeDecidir(tarjetas, { simulacion: decidida, primary: !confirmando && !guiado }) : "";
  return dibujar(base("tablero", { cuerpo, ceja, acuse, huecos, nivel: simulacion, nivelMirado: t.nivel.elegido, remoto: ctx.via === "hogar", decidir }), codigo);
}

/** `/tablero`: `?nivel=` sólo ELIGE qué nivel se mira. */
function verTablero(insumos, { consulta, ctx, hoy }) {
  return dibujarTablero(ctx, hoy, { mira: typeof consulta.nivel === "string" ? consulta.nivel : null, insumos });
}

// ── D-9 · FIJAR EL NIVEL DESDE EL TABLERO (recibo 0315) ──────────────────────────────────────────
//
// El MISMO acto (`acciones/nivel.mjs`) y la MISMA puerta de escritura que `sh ops/presupuesto.sh
// declarar` (el CLI hijo `set-declaracion --clase nivel-de-ajuste`, el % por STDIN). Simular no
// escribe; guardar vuelve a leer TODO, vuelve a simular el MISMO nivel y compara el token.

/** La simulación como la dibuja el tablero: el plan, o cada error con su glosa (la del acto). */
function simulacionDeNivel(plan) {
  if (!plan.ok) return { ok: false, huecos: [hueco(plan.motivo, plan.detalle ?? null)], errores: plan.glosas?.length ? plan.glosas : [glosa(plan.motivo)] };
  return { ok: true, token: plan.token, nivel: plan.nivel, pct: plan.declaracion.pct, desde: plan.declaracion.mes, antes: plan.antes, despues: plan.despues };
}

function leerNivel(ctx, hoy) {
  const est = actoNivel.leer(rutasDePagos(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo dibujar el tablero", [hueco("tablero-ilegible", est.detalle ?? est.motivo)], 500) };
}

function simularNivel(insumos, { cuerpo, ctx, hoy }) {
  if (!cuerpo.nivel) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerNivel(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoNivel.simular(r.est, { nivel: cuerpo.nivel });
  return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, simulacion: simulacionDeNivel(plan), insumos }, plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarNivel(insumos, { cuerpo, ctx, hoy, ejecutar, releer }) {
  if (!cuerpo.token || !cuerpo.nivel) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerNivel(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoNivel.simular(r.est, { nivel: cuerpo.nivel });
  if (!plan.ok) return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, simulacion: simulacionDeNivel(plan), insumos }, 409);
  const acuse = await actoNivel.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    return dibujarTablero(ctx, hoy, { mira: cuerpo.nivel, huecos: [hueco(acuse.motivo, acuse.codigo != null ? `código ${acuse.codigo}` : null)], insumos }, c === 200 ? 409 : c);
  }
  // Guardado: el tablero se relee del disco, ya al nivel fijado (sin `?nivel=`: rige el declarado).
  return dibujarTablero(ctx, hoy, { acuse: textoDeNivel(acuse), insumos: releer().insumos ?? insumos });
}

// ── «POR DECIDIR»: THE ANSWER IN BUTTONS RUNS ITS SOURCE SCREEN'S ACT ───────────────────────────
//
// A card's button SIMULATES through the SAME act as its source screen and draws «Antes de guardar» inside
// the card; saving simulates again over what is there TODAY, compares the token and writes. A token that
// no longer matches (the ledger changed meanwhile) writes nothing and the card is shown again.

/**
 * The card was asked for from «Tus tarjetas» (`desde`): its answer is drawn there, in «Ratos libres», where every card these acts
 * answer lives, so the person sees the lane's progress and its next card; from the board, on the board.
 */
const dibujarDesde = (cuerpo, ctx, hoy, opciones, codigo = 200) => (cuerpo.desde === "tarjetas" ? dibujarTarjetas(ctx, hoy, { consulta: EN_RATOS_LIBRES, ...opciones }, codigo) : dibujarTablero(ctx, hoy, opciones, codigo));

function simularTarjeta(insumos, { cuerpo, ctx, hoy }) {
  const pedido = pedidoDeTarjeta(cuerpo, ctx);
  if (!pedido) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = pedido.acto.simular(insumos, pedido.campos);
  const sim = simulacionDeTarjeta(pedido, plan);
  if (!sim.ok) return dibujarDesde(cuerpo, ctx, hoy, { huecos: [hueco(sim.motivo)], insumos }, codigoDe(sim.motivo) === 200 ? 400 : codigoDe(sim.motivo));
  return dibujarDesde(cuerpo, ctx, hoy, { decidida: sim, insumos });
}

function guardarTarjeta(insumos, { cuerpo, ctx, hoy, releer }) {
  const pedido = pedidoDeTarjeta(cuerpo, ctx);
  if (!pedido || !cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = pedido.acto.simular(insumos, pedido.campos);
  const sim = simulacionDeTarjeta(pedido, plan);
  const negar = (motivo, decidida = null) => dibujarDesde(cuerpo, ctx, hoy, { huecos: [hueco(motivo)], insumos, decidida }, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!sim.ok) return negar(sim.motivo);
  const acuse = pedido.acto.aplicar(plan, { token: cuerpo.token, segundoSi: cuerpo.segundo_si === "1" });
  // Without the second «sí» the card stays half answered with the same token: what was seen is still what is there.
  if (!acuse.ok) return negar(acuse.motivo, acuse.motivo === "falta-segundo-si" ? { ...sim, token: cuerpo.token } : null);
  if (pedido.acto.retira) retirarResuelta(ctx, { tipo: "categoria", id: sim.id });
  else anotarResuelta(ctx, { tipo: "categoria", id: sim.id, titulo: sim.hecha ?? sim.frase, ...pedido.acto.paraDeshacer?.(plan) });
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujarDesde(cuerpo, ctx, hoy, { acuse: pedido.acto.acuse ? `${pedido.acto.acuse} ${PARA_QUE_SURTA}` : `✓ Corrección guardada. ${PARA_QUE_SURTA}`, insumos: despues.insumos });
}

// ── P6 · «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho-4) ──────────────────────────────────────────────
//
// El MISMO acto que la terminal (`acciones/pagos-hechos.mjs`) y la MISMA puerta de escritura (el CLI
// hijo). Simular no escribe; guardar vuelve a leer TODO, vuelve a simular el MISMO pedido y compara
// el token que trajo el formulario: si el ledger cambió en el medio, 409 `simulacion-caducada` y
// nada escrito. Guardar es ASÍNCRONO (el hijo corre con su techo, sin bloquear el receptor).

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_TABLERO = Object.freeze({
  [`GET ${RUTAS.tablero}`]: verTablero,
  [`POST ${RUTAS.nivelSimular}`]: simularNivel,
  [`POST ${RUTAS.nivelGuardar}`]: guardarNivel,
  [`POST ${RUTAS.decidirSimular}`]: simularTarjeta,
  [`POST ${RUTAS.decidirGuardar}`]: guardarTarjeta,
});
