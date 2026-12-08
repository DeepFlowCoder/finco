// I9: revisión del MISMO casado que consume el seguimiento. No altera movimientos ni aserciones.
import { openLedger, exigirEscrituraSegura } from '../ledger.mjs';
import { compatibles, casarGastos } from '../casado-gastos.mjs';
import { guardarVinculo, leerCasado, sincronizarCasado } from '../casado-gastos-disco.mjs';
import { ver as verAnotaciones } from './anotar.mjs';
import { armarPlan, negativa, estable } from './comun.mjs';
import { conEscritura, autorDeEscritura } from '../escritura-real.mjs';
import { rutaDeAnotaciones } from '../gasto-anotado-disco.mjs';
import { normalizarEtiqueta } from '../identidad-entidad.mjs';

/** El transporte sólo recibe la revisión decidida por el acto; no invoca al juez. */
export function paresDeRevision(est) {
  const c = est.ctx.casado;
  if (!c) return [];
  const vista = (o) => ({ fuente: ({ estado: 'Estado de cuenta', csv: 'Actividad CSV', anotacion: 'Tu anotación' })[o.fuente],
    medio: est.medios.find((m) => est.ctx.institucionDe(m.entidad, normalizarEtiqueta(m.etiqueta)) === o.cuenta)?.etiqueta ?? 'Cuenta sin identificar',
    fecha: o.fecha, centavos: o.monto_centavos, moneda: o.moneda, concepto: o.descripcion });
  return [...c.candidatos, ...c.vinculos, ...c.rechazados.map((p) => ({ ...p, motivo: 'distintos' }))].map((p) => {
    const a = c.observaciones.find((o) => o.id === p.izquierda), b = c.observaciones.find((o) => o.id === p.derecha);
    return { izquierda: a.id, derecha: b.id, a: vista(a), b: vista(b), vinculada: p.motivo === undefined, rechazada: p.motivo === 'distintos',
      compatible: compatibles(a, b), motivo: p.motivo === 'importe-distinto' ? 'El importe difiere: puede ser un cargo dividido, una propina u otra compra.' : '¿Es la misma compra? Revisa ambas fechas y el concepto.' };
  });
}

export function simular(est, pedido) {
  const r = est?.ctx?.casado;
  const acto = pedido?.op;
  if (!est?.ok || !r || !['vincular', 'distintos', 'revertir'].includes(acto)) return negativa('plan-invalido');
  const a = r.observaciones.find((o) => o.id === pedido.izquierda);
  const b = r.observaciones.find((o) => o.id === pedido.derecha);
  if (!a || !b || a.fuente === b.fuente) return negativa('simulacion-caducada');
  const par = (p) => p.izquierda === a.id && p.derecha === b.id || p.izquierda === b.id && p.derecha === a.id;
  if (acto === 'revertir' ? ![...r.vinculos, ...r.rechazados].some(par) : !r.candidatos.some(par)) return negativa('simulacion-caducada');
  if (acto === 'vincular') {
    if (!compatibles(a, b)) return negativa('plan-invalido');
    const prueba = casarGastos({ ...r, eventos: [...r.eventos, { acto, izquierda: a.id, derecha: b.id }] });
    if (prueba.grupos.get(a.id) !== prueba.grupos.get(b.id)) return negativa('plan-invalido');
  }
  return armarPlan({ accion: 'gasto.confirmar', firma: { acto, izquierda: a.id, derecha: b.id, base: est.base, registro: est.sha }, est, acto, a, b });
}

export function aplicar(plan, { token, quien = 'titular:mac', via = 'app-local' } = {}) {
  if (!plan?.ok || plan.accion !== 'gasto.confirmar') return negativa('plan-invalido');
  if (token !== plan.token) return negativa('simulacion-caducada');
  const rutas = plan.est.rutas;
  return conEscritura([rutas.db, rutaDeAnotaciones(rutas)], { db: rutas.db, quien, via, acto: 'gasto.confirmar', entidad: 'actividad' }, () => {
    const est = verAnotaciones(rutas, { hoy: plan.est.hoy });
    if (!est.ok || est.base !== plan.est.base || est.sha !== plan.est.sha) return negativa('simulacion-caducada');
    const autor = autorDeEscritura({ quien, via, acto: 'gasto.confirmar', entidad: 'actividad' });
    const db = openLedger(rutas.db);
    try {
      exigirEscrituraSegura(db, 'gasto.confirmar');
      db.exec('BEGIN IMMEDIATE');
      try {
        // Revalidar también bajo el lock SQLite; ningún cambio entre revisión y escritura.
        const actual = leerCasado(db, { registro: est.registro, hoy: est.hoy });
        if (estable(actual.eventos) !== estable(est.ctx.casado.eventos)
          || estable(actual.observaciones) !== estable(est.ctx.casado.observaciones)) {
          db.exec('ROLLBACK'); return negativa('simulacion-caducada');
        }
        const id = guardarVinculo(db, plan.acto, plan.a, plan.b, `${autor.quien}:${autor.dispositivo}`, new Date().toISOString());
        sincronizarCasado(db, { registro: est.registro });
        db.exec('COMMIT');
        return { ok: true, id };
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    } finally { db.close(); }
  });
}
export const confirmarGastos = Object.freeze({ simular, aplicar });
