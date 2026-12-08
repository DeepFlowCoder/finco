import { RUTAS } from "../contrato.mjs";
import { nombres } from "../../acciones/nombres.mjs";
import { saldoHoy as actoSaldoHoy, TIPOS_SALDO_HOY, COMPONENTES_SALDO_HOY, GLOSAS_SALDO_HOY, puenteDeSaldo, cuentaDeSaldo, pedidoDeObservacion, pendientesDeSaldos } from "../../acciones/saldo-hoy.mjs";
import { base, dibujar, glosa, rechazo } from "./comun.mjs";

function manejarSaldoHoy(_ins, { metodo, ruta, cuerpo, ctx, hoy }) {
  const est = actoSaldoHoy.ver({ ...ctx.rutas, raiz: ctx.raiz ?? null }, { hoy });
  const error = (a, codigo = 400) => rechazo('Revisa la observación', [{ clase: 'respuesta-invalida', glosa: GLOSAS_SALDO_HOY[a.motivo] ?? 'No se pudo guardar la observación.' }], codigo);
  if (!est.ok) return error(est, 500);
  const elegida = cuentaDeSaldo(est, cuerpo);
  const componentes = Object.entries(COMPONENTES_SALDO_HOY[elegida?.entidad] ?? {}).map(([campo, nombre]) => ({ campo, nombre }));
  const llaves = ['entidad', 'etiqueta', 'tipo', 'saldo', 'fecha', 'moneda', 'pendientes', 'alcance', 'tratamiento', 'fecha_corte', 'moneda_corte', ...componentes.map((c) => `c.${c.campo}`)];
  const pedido = Object.fromEntries(llaves.map((k) => [k, typeof cuerpo[k] === 'string' ? cuerpo[k] : '']));
  const anterior = elegida ? est.registro.observaciones.findLast((o) => o.entidad === elegida.entidad && o.etiqueta === elegida.etiqueta && (!cuerpo.retomar_fecha || o.fecha === cuerpo.retomar_fecha)) : null;
  const esperas = pendientesDeSaldos(est.registro);
  const personas = nombres.conLibro(ctx.rutas);
  const resultado = (o, puente) => ({ observacion: { ...o, autor: o.autor ? (nombres.de(o.autor.split(':')[0], personas) ?? 'autor no documentado') : 'ti' }, puente, componentes, glosa: puente.motivo ? GLOSAS_SALDO_HOY[puente.motivo] : null });
  const estado = (extra = {}, res = null) => base('saldoHoy', { hoy, pedido,
    saldo: { cuentas: est.cuentas.map((c) => ({ ...c, esperas: esperas.filter((o) => o.entidad === c.entidad && o.clave === c.clave) })), elegida, componentes, tipos: Object.entries(TIPOS_SALDO_HOY), cobertura: est.cobertura,
      nombreBase: elegida?.entidad === 'tarjeta' ? 'Deuda total · estado de cuenta' : 'Saldo contable · estado de cuenta',
      confirmacionAlcance: elegida?.entidad === 'tarjeta' ? 'Sí: deuda total, incluido todo el saldo a meses' : 'Sí: saldo contable de débito',
      resultado: res }, ...extra });
  if (metodo === 'GET' || ruta === RUTAS.saldoHoy) {
    // PP6: el comparable va marcado de entrada (deuda total en tarjeta, saldo contable en débito).
    Object.assign(pedido, { fecha: hoy, tipo: elegida?.entidad === 'tarjeta' ? 'deuda-total' : elegida?.entidad === 'cuenta' ? 'saldo-contable' : 'desconocido', pendientes: 'desconocidos', alcance: 'desconocido', tratamiento: 'desconocido' });
    if (cuerpo.retomar_fecha && anterior) Object.assign(pedido, pedidoDeObservacion(anterior));
    return dibujar(estado({}, anterior ? resultado(anterior, puenteDeSaldo(anterior, anterior.base)) : null));
  }
  const plan = actoSaldoHoy.simular(est, pedido);
  if (!plan.ok) return dibujar(estado({ huecos: [{ clase: 'respuesta-invalida', glosa: GLOSAS_SALDO_HOY[plan.motivo] }] }), 400);
  if (ruta === RUTAS.saldoHoySimular) return dibujar(estado({ simulacion: { token: plan.token } }, resultado(plan.observacion, plan.puente)));
  const a = actoSaldoHoy.aplicar(plan, { token: cuerpo.token, quien: ctx.quien ?? 'titular:mac', via: ctx.via ?? 'app-local' });
  if (!a.ok) return error(a, a.motivo === 'simulacion-caducada' ? 409 : 400);
  return dibujar(estado({ acuse: 'Observación guardada. El saldo del corte y el presupuesto se conservan.' }, resultado(a.observacion, a.puente)));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_SALDO_HOY = Object.freeze({
  [`GET ${RUTAS.saldoHoy}`]: manejarSaldoHoy,
  [`POST ${RUTAS.saldoHoy}`]: manejarSaldoHoy,
  [`POST ${RUTAS.saldoHoySimular}`]: manejarSaldoHoy,
  [`POST ${RUTAS.saldoHoyGuardar}`]: manejarSaldoHoy,
});
