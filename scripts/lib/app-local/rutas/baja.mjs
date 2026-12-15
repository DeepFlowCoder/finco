import { RUTAS } from "../contrato.mjs";
import { baja, ACCIONES_DE_BAJA } from "../../acciones/baja.mjs";
import { textoDeBaja } from "../pantallas/baja.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";
import { estadoDeFicha, estadoDeRegistro, leerRegistro, noEsta } from "./registro.mjs";

/**
 * LA PÁGINA DE LA BAJA: la cosa, sus bajas (`opciones`) y la simulación. `null` si la cosa ya no está
 * (ni activa ni retirada): el despacho lo dice con `ficha-no-esta`.
 */
function estadoDeBaja({ est, v }, { entidad, etiqueta, accion = null, simulacion = null, acuse = null, huecos = [] }) {
  const opciones = baja.opciones(est, entidad, etiqueta);
  if (!opciones.baja && opciones.motivo === "entidad-inexistente") return null;
  const canonica = opciones.etiqueta ?? null;
  if (!canonica) return null;
  const ficha = v.fichas[entidad]?.find((f) => f.etiqueta === canonica) ?? null;
  return base("baja", {
    acuse, huecos, hoy: v.hoy, entidad, etiqueta: canonica,
    accion: ACCIONES_DE_BAJA.includes(accion) ? accion : null,
    opciones, campos: ficha?.campos ?? null, simulacion,
  });
}

/** La simulación como la dibuja la página: el plan, o cada error con su glosa (la del acto). */
function simulacionDeBaja(plan) {
  if (!plan.ok) {
    const errores = (plan.errores?.length ? plan.errores : [plan.motivo]).map((cat, i) => ({ cat, glosa: plan.glosas?.[i] ?? glosa(cat) }));
    return { ok: false, huecos: [hueco(plan.motivo)], errores: errores.map((x) => ({ ...x, glosa: x.glosa.length >= 8 ? x.glosa : `la puerta lo negó: ${x.glosa}` })) };
  }
  return {
    ok: true, token: plan.token, baja: plan.baja, etiqueta: plan.etiqueta, cuentan: plan.cuentan, borra: plan.borra,
    antes: plan.antes, despues: plan.despues, huecos: plan.huecos.map((h) => hueco(h.clase)),
  };
}

const pedidoDeBaja = (c) => ({ entidad: c.entidad, etiqueta: c.etiqueta ?? "", accion: c.accion });

function simularBaja(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.accion) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const plan = baja.simular(r.est, pedidoDeBaja(cuerpo));
  const e = estadoDeBaja(r, { entidad: cuerpo.entidad, etiqueta: cuerpo.etiqueta, accion: cuerpo.accion, simulacion: simulacionDeBaja(plan) });
  return e ? dibujar(e, plan.ok ? 200 : codigoDe(plan.motivo)) : noEsta(r.v);
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token (y el segundo «sí») y escribe por el hijo. */
async function guardarBaja(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.accion) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const plan = baja.simular(r.est, pedidoDeBaja(cuerpo));
  const negar = (clase, codigo, simulacion = null, detalle = null) => {
    const e = estadoDeBaja(r, { entidad: cuerpo.entidad, etiqueta: cuerpo.etiqueta, accion: cuerpo.accion, simulacion, huecos: simulacion ? [] : [hueco(clase, detalle)] });
    return e ? dibujar(e, codigo) : noEsta(r.v);
  };
  if (!plan.ok) return negar(plan.motivo, 409, simulacionDeBaja(plan));
  const acuse = await baja.aplicar(plan, { token: cuerpo.token, segundoSi: cuerpo.segundo_si === "1" }, ejecutar);
  // Sin el segundo «sí», la página dice POR QUÉ lo pide (su clase), no la glosa de la regla que roba.
  if (!acuse.ok) {
    const clase = acuse.motivo === "falta-segundo-si" ? acuse.clase : acuse.motivo;
    return negar(clase, codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo), null, acuse.codigo != null ? `código ${acuse.codigo}` : null);
  }
  const despues = leerRegistro(ctx, hoy, { conBaja: true });
  if (despues.negativa) return despues.negativa;
  // Reactivada, vuelve a su ficha; retirada o quitada, a Tu registro (ya no tiene ficha).
  if (plan.baja === "reactivar") {
    const e = estadoDeFicha(despues, { entidad: plan.entidad, modo: "editar", etiqueta: plan.etiqueta, acuse: textoDeBaja(plan) });
    return e ? dibujar(e) : noEsta(despues.v);
  }
  return despues.v.dibujaConAgentes((v) => dibujar(estadoDeRegistro(v, { acuse: textoDeBaja(plan) })));
}

// ── «LOS HUECOS» (D-8 del capitán 2026-10-08, recibo 0319) ────────────────────────────────────────
//
// La pantalla de «Los Huecos» deja su puerto y vive acá, con la identidad, los nombres y la voz de la
// app, y con el ACTO de la app: simular no escribe; guardar vuelve a leer TODO, vuelve a simular el
// MISMO pedido y compara el token del formulario. El juez es el de siempre (`planDeCierre`, los CLI
// hijos); acá sólo se traduce el formulario al pedido y el plan a la página. Un dato se nombra por su
// IDENTIDAD (cosa · nombre · dato), jamás por su número, y la identidad viaja en el CUERPO.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_BAJA = Object.freeze({
  [`POST ${RUTAS.registroBajaSimular}`]: simularBaja,
  [`POST ${RUTAS.registroBajaGuardar}`]: guardarBaja,
});
