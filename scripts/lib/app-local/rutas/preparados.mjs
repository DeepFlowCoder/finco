// «Preparó tu CFO»: the two routes of a prepared card. Opening hands the draft to the act's OWN route, as if the person had filled
// its form: payments and caps stop at that route's «Antes de guardar», and a dictated expense is saved by this very tap through
// «Escríbelo en una línea» (the tap is the person's yes). Neither route here writes the ledger. A payment or a cap draft keeps
// waiting through its simulation and is settled when that route saves its act (`asentarPreparados`), so leaving the simulation
// without saving loses nothing; a dictated expense is settled by its tap.
import { RUTAS } from "../contrato.mjs";
import { preparadoPendiente } from "../../acciones/preparados.mjs";
import { dibujarTarjetas } from "./tarjetas.mjs";
import { RUTEO_PAGOS } from "./pagos.mjs";
import { RUTEO_PRESUPUESTO } from "./presupuesto.mjs";
import { RUTEO_ANOTAR_LINEA } from "./anotar-linea.mjs";

const SIMULAR_PAGO = `POST ${RUTAS.pagosSimular}`;
const SIMULAR_TOPE = `POST ${RUTAS.presupuestoLimitesSimular}`;
const LINEA = `POST ${RUTAS.anotarLinea}`;

const AVISO = Object.freeze({
  "no-esta": "Ese borrador ya no está: tu CFO puede preparar otro si se lo dictas de nuevo.",
  "ya-no-espera": "Ese borrador ya se guardó, se descartó o caducó; no se guardó nada otra vez.",
  "no-se-pudo-leer": "No se pudo leer el borrador, así que no se guardó nada.",
});

async function abrir(ins, o) {
  const { cuerpo = {}, ctx, hoy } = o;
  const ahora = ctx.ahora ?? new Date();
  const r = preparadoPendiente(ctx, cuerpo.id, ahora);
  if (!r.p) return dibujarTarjetas(ctx, hoy, { insumos: ins, acuse: AVISO[r.motivo] }, 409);
  const c = r.p.campos;
  const respuesta = r.p.acto === "pago-hecho" ? await RUTEO_PAGOS[SIMULAR_PAGO](ins, { ...o, cuerpo: { entidad: c.entidad, etiqueta: c.etiqueta, tipo: c.tipo, fecha: c.fecha, ...(c.monto ? { monto: c.monto } : {}) } })
    : r.p.acto === "tope-de-categoria" ? await RUTEO_PRESUPUESTO[SIMULAR_TOPE](ins, { ...o, cuerpo: { op: c.op, categoria: c.categoria, monto: c.monto } })
      : await RUTEO_ANOTAR_LINEA[LINEA](ins, { ...o, ruta: RUTAS.anotarLinea, cuerpo: { texto: c.texto, desde: "tarjetas" } });
  // The dictated expense was saved by its route's answer; a refusal of that route (a 4xx) leaves the draft waiting.
  if (r.p.acto === "gasto-dictado" && respuesta.codigo < 400) { try { r.marcar("abierto"); } catch { /* the draft then expires by itself */ } }
  return respuesta;
}

function descartar(ins, { cuerpo = {}, ctx, hoy }) {
  const r = preparadoPendiente(ctx, cuerpo.id, ctx.ahora ?? new Date());
  if (!r.p) return dibujarTarjetas(ctx, hoy, { insumos: ins, acuse: AVISO[r.motivo] }, 409);
  try { r.marcar("descartado"); } catch { return dibujarTarjetas(ctx, hoy, { insumos: ins, acuse: AVISO["no-se-pudo-leer"] }, 500); }
  return dibujarTarjetas(ctx, hoy, { insumos: ins, acuse: "Borrador descartado: no se guardó nada." });
}

export const RUTEO_PREPARADOS = Object.freeze({
  [`POST ${RUTAS.tarjetasPreparadoAbrir}`]: abrir,
  [`POST ${RUTAS.tarjetasPreparadoDescartar}`]: descartar,
});
