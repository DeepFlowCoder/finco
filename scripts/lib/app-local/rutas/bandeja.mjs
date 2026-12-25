import { RUTAS, LISTA_DE_LA_BANDEJA } from "../contrato.mjs";
import { ordenar as actoOrdenar, hayBandeja } from "../../acciones/ordenar.mjs";
import { cargar as actoCargar } from "../../acciones/cargar.mjs";
import { textoDeMover } from "../pantallas/bandeja.mjs";
import { HTML, codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";
import { estadoEstados } from "./estados-base.mjs";

export const entradaBandeja = (ctx) => ({ raiz: ctx.raiz ?? null, db: ctx.rutas.db });

/** La carga en curso o la última, contada (sin nombres): lo que dice la línea de arriba. */
function progresoDe(c) {
  if (!c) return null;
  const hechos = c.items.filter((x) => x.fase === "hecho");
  return { estado: c.estado, de: c.items.length, hechos: hechos.length, entraron: hechos.filter((x) => x.ok).length, no_entraron: hechos.filter((x) => !x.ok).length };
}

// The reads of the page that are still running, by household and ledger. A read starts two node children
// and each of them reads every statement, so a burst of GETs (a refreshing tab, a member's request loop
// over the phone door) started two children per request. Concurrent GETs of one household now share one.
const LECTURAS_EN_VUELO = new Map();
// How many acts a household has made: part of the key of a shared read, so a read that started before an act
// (and may not show what it did) is never joined by a request that came after it.
const ACTOS = new Map();
const claveDe = (ctx) => JSON.stringify([ctx.raiz ?? null, ctx.rutas.db]);

/** Called by the dispatcher when an act (any request that is not a GET) starts and again when it ends. */
export function invalidarLecturasDeBandeja(ctx) {
  if (!ctx?.rutas?.db) return;
  ACTOS.set(claveDe(ctx), (ACTOS.get(claveDe(ctx)) ?? 0) + 1);
}

/**
 * Lo que la página muestra de la bandeja y de los estados; lo que no se pudo leer va como hueco.
 * `compartida` is for the page's own GET only. A shared read is joined only by requests made after the same
 * number of acts (`invalidarLecturasDeBandeja`), so a read that follows an act never joins one that started
 * before it, and a read that is not `compartida` never joins any.
 */
export function leerBandeja(ctx, ejecutar, { ordenar = null, compartida = false } = {}) {
  if (!compartida || ordenar) return leerBandejaAhora(ctx, ejecutar, { ordenar });
  const clave = `${claveDe(ctx)}|${ACTOS.get(claveDe(ctx)) ?? 0}`;
  let lectura = LECTURAS_EN_VUELO.get(clave);
  if (!lectura) {
    lectura = leerBandejaAhora(ctx, ejecutar, { ordenar }).finally(() => LECTURAS_EN_VUELO.delete(clave));
    LECTURAS_EN_VUELO.set(clave, lectura);
  }
  return lectura;
}

async function leerBandejaAhora(ctx, ejecutar, { ordenar }) {
  const entrada = entradaBandeja(ctx);
  // Con una carga corriendo no se clasifica la bandeja (otra lectura de PDF junto al OCR): se calla.
  const cargando = actoCargar.corridaActual()?.estado === "en-curso";
  const [o, p] = await Promise.all([
    ordenar ? { ok: true, dato: ordenar } : cargando ? null : !hayBandeja(entrada) ? { ok: true, dato: { clasificados: [], pendientes: [] } } : actoOrdenar.ver(entrada, ejecutar),
    actoCargar.ver(entrada, ejecutar),
  ]);
  const huecos = [];
  if (o && !o.ok) huecos.push(hueco(o.motivo, o.detalle ?? (o.codigo != null ? `código ${o.codigo}` : null)));
  if (!p.ok) huecos.push(hueco(p.motivo, p.codigo != null ? `código ${p.codigo}` : null));
  return {
    ordenar: o?.ok ? { clasificados: o.dato.clasificados, pendientes: o.dato.pendientes, pdftotext: o.dato.pdftotext ?? null } : null,
    filas: p.ok ? p.filas : null,
    todo: p.ok ? p.todo : null,
    progreso: p.ok ? progresoDe(p.corrida) : null,
    huecos,
  };
}

/** La parte «bandeja» del estado de «Tus estados de cuenta»: lo leído más lo que cada acto agrega. */
export function estadoDeBandeja(leido, { mover = null, carga = null, huecos = [] } = {}) {
  return { ordenar: leido.ordenar, filas: leido.filas, todo: leido.todo, progreso: leido.progreso, mover, carga, huecos: [...leido.huecos, ...huecos] };
}

export const bandejaNegada = (n) => ({ ok: false, huecos: [hueco(n.motivo, n.detalle ?? null)] });

/** «Acomodar» = simular el viaje: lo que se movería, con su token. No mueve nada. */
async function simularMover(_ins, { ctx, ejecutar }) {
  const plan = await actoOrdenar.simular(entradaBandeja(ctx), ejecutar);
  const leido = await leerBandeja(ctx, ejecutar, { ordenar: plan.dato ?? null });
  const mover = plan.ok ? { ok: true, token: plan.token, clasificados: plan.dato.clasificados } : bandejaNegada(plan);
  return dibujar(estadoEstados(ctx, { bandeja: estadoDeBandeja(leido, { mover }) }));
}

/** «Acomodar ya»: vuelve a simular, compara el token y deja que el hijo mueva. */
async function guardarMover(_ins, { cuerpo, ctx, ejecutar }) {
  if (!cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const plan = await actoOrdenar.simular(entradaBandeja(ctx), ejecutar);
  const acuse = plan.ok ? await actoOrdenar.aplicar(plan, { token: cuerpo.token }, ejecutar) : plan;
  // Movido o no, la página se relee: lo que dice es lo que HAY.
  const leido = await leerBandeja(ctx, ejecutar);
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    return dibujar(estadoEstados(ctx, { bandeja: estadoDeBandeja(leido, { huecos: [hueco(acuse.motivo, acuse.detalle ?? null)] }) }), c === 200 ? 409 : c);
  }
  return dibujar(estadoEstados(ctx, { bandeja: estadoDeBandeja(leido), acuse: textoDeMover(acuse.acuse) }));
}

/** «Cargar sólo este» (o «intentarlo otra vez») = simular: lo que se va a intentar, con su token. */
async function simularCarga(_ins, { cuerpo, ctx, ejecutar }) {
  const p = actoCargar.pedidoDeCarga(cuerpo);
  const plan = p.ok ? await actoCargar.simular(entradaBandeja(ctx), p.pedido, ejecutar) : p;
  const leido = await leerBandeja(ctx, ejecutar);
  const carga = plan.ok ? { ok: true, token: plan.token, pedido: plan.pedido, items: plan.vista } : bandejaNegada(plan);
  return dibujar(estadoEstados(ctx, { bandeja: estadoDeBandeja(leido, { carga }) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

/**
 * «Cargar todo» o «cargar ya»: el MISMO pedido, vuelto a simular BAJO EL CANDADO (lo toma
 * `manejarConCandado`, como a todo guardar); el token decide si lo visto es lo que hay. Si sí, la carga
 * sigue sola (`lanzar`) y esto devuelve `{respuesta, fin}`: la respuesta (un 303 a la página, que
 * muestra el progreso) sale en el acto y el candado se suelta cuando `fin` se cumple, al terminar la
 * última ingesta.
 */
async function guardarCarga(_ins, { cuerpo, ctx, ejecutar }) {
  const p = actoCargar.pedidoDeCarga(cuerpo);
  if (!p.ok || !cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const plan = await actoCargar.simular(entradaBandeja(ctx), p.pedido, ejecutar);
  const l = plan.ok ? actoCargar.lanzar(plan, { token: cuerpo.token }, ejecutar) : plan;
  if (!l.ok) {
    const leido = await leerBandeja(ctx, ejecutar);
    const c = codigoDe(l.motivo);
    return dibujar(estadoEstados(ctx, { bandeja: estadoDeBandeja(leido, { huecos: [hueco(l.motivo, l.detalle ?? null)] }) }), c === 200 ? 409 : c);
  }
  return { respuesta: { codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: LISTA_DE_LA_BANDEJA } }, fin: l.fin };
}

/** El ruteo de los actos de la bandeja, que viven en «Tus estados de cuenta»: «método ruta» → quien los atiende. */
export const RUTEO_BANDEJA = Object.freeze({
  [`POST ${RUTAS.bandejaOrdenarSimular}`]: simularMover,
  [`POST ${RUTAS.bandejaOrdenarGuardar}`]: guardarMover,
  [`POST ${RUTAS.bandejaCargarSimular}`]: simularCarga,
  [`POST ${RUTAS.bandejaCargarGuardar}`]: guardarCarga,
});
