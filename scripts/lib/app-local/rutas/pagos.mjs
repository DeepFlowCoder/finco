import { RUTAS } from "../contrato.mjs";
import { nombreDeEntidad } from "../../nombres-del-hogar.mjs";
import { fechaConAnio } from "../../fecha-palabras.mjs";
import { CARA_DE_MARCA, MOTIVO_DE_RETIRO, POR_DE_MARCA } from "../../pagos-palabras.mjs";
import { pagosHechos } from "../../acciones/pagos-hechos.mjs";
import { atribucionDelConflicto } from "../../escritura-real.mjs";
import { anotarResuelta } from "../hogar-de-tarjetas.mjs";
import { asentarPreparados } from "../../acciones/preparados.mjs";
import { base, codigoDe, dibujar as dibujarComun, glosa, hueco, rechazo } from "./comun.mjs";

/** Las rutas del acto: las de la app más la RAÍZ de la cobertura y del presupuesto (la de `ctx`, como `/tablero`). */
export const rutasDePagos = (ctx) => ({ ...ctx.rutas, raiz: ctx.raiz ?? null });

/**
 * The glosas this screen says in its own words; the shared ones speak to the terminal («vuelve a simular»).
 * A stale preview's glosa says only what happened: its 409 always carries the author line, which says which button to press.
 */
const GLOSAS_DE_PAGOS = Object.freeze({
  "simulacion-caducada": "Algo cambió desde que viste este pago (tus pagos o tus cuentas), así que no se guardó nada.",
  "pago-rechazado": "Este pago no entra, y no se guardó nada.",
  "monto-sin-dato": "El modelo no tiene ese monto: usa «Otro monto» y escríbelo.",
  "tiempo-agotado": "El guardado tardó demasiado y no sabemos si terminó: abre la lista y revisa antes de volver a marcar.",
  "escritura-en-curso": "Ya se está guardando otro cambio. Espera a que termine y vuelve a intentarlo.",
  "modelo-ilegible": "No se pudo armar el modelo de pagos desde tus movimientos, así que no se puede marcar ni retirar nada.",
  "marca-duplicada": "Ese mismo pago ya está marcado (misma deuda, día y monto): no se cuenta dos veces.",
});
const DETALLE_DE_PAGOS = Object.freeze({
  "tipo-no-aplica": "ese tipo de pago no es de esta deuda", "monto-invalido": "el monto debe ser mayor que cero", "fecha-futura": "el día no puede ser después de hoy",
  "fecha-invalida": "el día no es válido", "fecha-requerida": "falta el día", "traspaso-no-aplica": "un traspaso no se marca aquí",
  "motivo-invalido": "el motivo del retiro no es uno de la lista",
  "libro-ausente": "no se encuentra tu libro", "sin-modelo-del-hogar": "finco no pudo leer tus deudas y gastos para armar el modelo", "modelo-invalido": "el modelo de pagos no pasó su revisión",
  "sin-ledger": "no se encuentra tu libro", "entidad-desconocida": "esa deuda ya no está en tu registro",
  "marca-inexistente": "no hay un pago marcado con ese número", "ya-retirada": "ese pago ya está retirado", "id-invalido": "falta el número del pago marcado",
  "entidad-invalida": "ese tipo de deuda no se marca aquí", "etiqueta-requerida": "falta el nombre de la deuda", "tipo-invalido": "ese tipo de pago no existe",
});
/** A 409 here names its author in the screen's words, never «vuelve a simular». */
const dibujar = (estado, codigo = 200) => dibujarComun(estado, codigo, [], codigo === 409 ? atribucionDelConflicto({ enPalabras: true }) : null);
const huecoDePago = (motivo, detalle = null) => {
  const codigos = [detalle].flat().filter(Boolean);
  const dicho = codigos.map((c) => DETALLE_DE_PAGOS[c] ?? (motivo === "marca-duplicada" && /^#\d+$/.test(c) ? `es el pago ${c}` : /\s/.test(c) ? c : null)).filter(Boolean).join("; ");
  const h = hueco(motivo, dicho || null);
  return GLOSAS_DE_PAGOS[motivo] ? { ...h, glosa: GLOSAS_DE_PAGOS[motivo] } : h;
};
/** Every reason a refusal names beyond its code: each emitted error code (several can hold at once), the model's own words for a missing amount, or the number of the duplicate mark. */
const detalleDe = (r) => {
  const codigos = (r.errores ?? []).filter((c) => DETALLE_DE_PAGOS[c]);
  if (codigos.length) return codigos;
  if (typeof r.palabras === "string") return r.palabras;
  const dicho = typeof r.detalle === "string" ? r.detalle : null;
  return dicho && (DETALLE_DE_PAGOS[dicho] || /^#\d+$/.test(dicho)) ? dicho : null;
};

function estadoDePagos(est, { simulacion = null, acuse = null, huecos = [] } = {}) {
  const v = est.modelo.veredicto;
  return base("pagos", {
    acuse, huecos, hoy: est.hoy, simulacion,
    veredicto: {
      mes: v.mes, cabe: v.cabe, motivo: v.motivo,
      disponible_centavos: v.disponible.centavos ?? null, disponible_origen: v.disponible_origen ?? null, pagado_centavos: v.pagado.centavos ?? null, queda_centavos: v.queda.centavos ?? null,
    },
    cobertura: est.modelo.cobertura ? { nivel: est.modelo.cobertura.nivel, frase: est.modelo.cobertura.frase } : null,
    por_pagar: est.porPagar,
    marcas: est.marcas.map((x) => ({
      id: x.id, entidad: x.entidad, etiqueta: x.etiqueta, fecha: x.fecha, tipo: x.tipo, estado: x.estado, por: x.por,
      glosa: x.glosa, efecto_glosa: x.efecto_glosa ?? null, monto_centavos: x.monto.centavos,
    })),
  });
}

/** La simulación como la dibuja la página (o sus huecos, si se negó). */
function simulacionDePago(plan) {
  if (!plan.ok) return { ok: false, huecos: [huecoDePago(plan.motivo, detalleDe(plan))] };
  return { ok: true, accion: plan.accion, id: plan.id ?? null, motivo: plan.motivo ?? null, token: plan.token, marca: plan.marca, interes: plan.interes ?? null, antes: plan.antes, despues: plan.despues, estado: plan.estado ?? null };
}

function verPagosHechos(_ins, { ctx, hoy, acuse = null, huecos = [], codigo = 200 }) {
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [huecoDePago(est.motivo, est.detalle ?? null)], 500);
  return dibujar(estadoDePagos(est, { acuse, huecos }), codigo);
}

const pedidoDe = (c) => ({ entidad: c.entidad, etiqueta: c.etiqueta, tipo: c.tipo, fecha: c.fecha || null, monto: c.monto ?? null });

function simularPagoHecho(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.tipo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [huecoDePago(est.motivo, est.detalle ?? null)], 500);
  const plan = pagosHechos.simular(est, pedidoDe(cuerpo));
  return dibujar(estadoDePagos(est, { simulacion: simulacionDePago(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

function simularRetiroPago(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.id || !cuerpo.motivo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [huecoDePago(est.motivo, est.detalle ?? null)], 500);
  const plan = pagosHechos.simularRetiro(est, { id: cuerpo.id, motivo: cuerpo.motivo });
  return dibujar(estadoDePagos(est, { simulacion: simulacionDePago(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR (marcar o retirar): re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarPago(cuerpo, { ctx, hoy, ejecutar }, retirar) {
  if (!cuerpo.token || (retirar ? !cuerpo.id || !cuerpo.motivo : !cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.tipo)) {
    return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  }
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [huecoDePago(est.motivo, est.detalle ?? null)], 500);
  const negar = (motivo, detalle = null) => dibujar(estadoDePagos(est, { huecos: [huecoDePago(motivo, detalle)] }), codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  const plan = retirar ? pagosHechos.simularRetiro(est, { id: cuerpo.id, motivo: cuerpo.motivo }) : pagosHechos.simular(est, pedidoDe(cuerpo));
  if (!plan.ok) return negar(plan.motivo, detalleDe(plan));
  const acuse = await pagosHechos.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return negar(acuse.motivo, detalleDe(acuse));
  const a = acuse.acuse;
  // «Hechas» of «Tus tarjetas» says who marked it; the ledger does not, and a retired mark is simply gone from there.
  if (!retirar) anotarResuelta(ctx, { tipo: "pago", id: `pago|${a.id}`, titulo: `Pagaste ${a.etiqueta}`, marca: a.id });
  // A draft of «Preparó tu CFO» for this very payment is done now, whether it was saved from the draft or by hand.
  if (!retirar) asentarPreparados(ctx, "pago-hecho", plan.marca);
  const cara = CARA_DE_MARCA[a.estado] ?? a.estado;
  // The neutral state's glyph is itself a «·»: a separator before it would print «· ·».
  const separador = cara.startsWith("· ") ? " " : " · ";
  const texto = retirar
    ? `✓ Pago #${a.id} retirado (${MOTIVO_DE_RETIRO[a.motivo] ?? a.motivo}): queda en tu historia y no mueve ninguna cifra`
    : `✓ Marcado: pago #${a.id} · ${nombreDeEntidad(a.entidad)} ${a.etiqueta} · el ${fechaConAnio(a.fecha)}${separador}${cara}${a.por ? ` (${POR_DE_MARCA[a.por] ?? a.por})` : ""}${a.aplica ? "" : " — no resta nada: el documento ya decide esa cifra"}`;
  return verPagosHechos(null, { ctx, hoy, acuse: texto });
}

// ── ALTAS PR 3 · «TU REGISTRO» Y LA FICHA (recibo 0312) ──────────────────────────────────────────
//
// El MISMO acto que la terminal (`acciones/registro.mjs`) y la MISMA puerta de escritura (los CLI
// hijos `set-*` y `verificar marcar`). La lista es un GET sin identidad; abrir una ficha, simularla y
// guardarla son POST con la identidad EN EL CUERPO (qué cosa, qué nombre). Simular no escribe;
// guardar vuelve a leer TODO, vuelve a simular el MISMO pedido y compara el token del formulario.
// Lo que se decide (qué cambia, qué papel vale, qué se niega) lo contesta el acto; acá sólo se
// traduce el formulario al pedido y el plan a la página.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_PAGOS = Object.freeze({
  [`GET ${RUTAS.pagos}`]: verPagosHechos,
  [`POST ${RUTAS.pagosSimular}`]: simularPagoHecho,
  [`POST ${RUTAS.pagosGuardar}`]: (_ins, o) => guardarPago(o.cuerpo, o, false),
  [`POST ${RUTAS.pagosRetirarSimular}`]: simularRetiroPago,
  [`POST ${RUTAS.pagosRetirarGuardar}`]: (_ins, o) => guardarPago(o.cuerpo, o, true),
});
