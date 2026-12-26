// SPEC-finanzas§revision-semanal-RS2/RS3. PURO: selecciona hechos y compara fotos; no simula.
// Los dos miembros de suscripciones (D6=b de SPEC-app-local§suscripciones, recibo 0398) salen SÓLO
// con su estado derivado (`cancelar-sigue-cobrando` · `conservar-subio`), que llega ya contado en
// `suscripciones`; la evidencia es el conteo, jamás el comercio (se ve en /suscripciones).
import { diasEntre } from './tarjetas.mjs';
import { celda } from './pagos-contrato.mjs';
import { marcadoQueCubre } from './pago-hecho.mjs';
export const CATALOGO_SEMANAL = Object.freeze([
  Object.freeze({ id: 'pagar-sin-intereses', texto: 'Paga el monto para no generar intereses antes de la fecha límite.', porque: 'Primero se atiende una tarjeta con vencimiento en los próximos catorce días y un monto conocido del modelo.', destino: '/pagos' }),
  Object.freeze({ id: 'tope-quincena', texto: 'Vas arriba del tope de la quincena: revisa tu gasto libre.', porque: 'La revisión de la quincena del tablero ya dijo «pasado»; esta revisión conserva su veredicto.', destino: '/tablero' }),
  Object.freeze({ id: 'suscripcion-sigue-cobrando', texto: 'Revisa la suscripción que cancelaste: volvió a cobrar.', porque: 'Pasado el ciclo de gracia de tu decisión, los cobros continuaron; en Suscripciones ves cuál es y qué hacer.', destino: '/suscripciones' }),
  Object.freeze({ id: 'cargar-export', texto: 'Carga tus movimientos recientes para ver el gasto de hoy', porque: 'El archivo que descargas de la app de tu banco actualiza sólo lo provisional; sin él no se afirma que el gasto de hoy esté completo.', destino: '/anotar?via=csv' }),
  Object.freeze({ id: 'suscripcion-subio', texto: 'Revisa la suscripción que conservas: subió de precio.', porque: 'Desde que la conservaste, un cobro se alejó del precio de tu decisión más de lo acotado; en Suscripciones ves cuál es y cuánto.', destino: '/suscripciones' }),
  Object.freeze({ id: 'minimo-domiciliado', texto: 'Domicilia al menos el mínimo de esta tarjeta si aún no lo haces.', porque: 'Con actividad reciente y sin otra urgencia conocida, el mínimo conocido permite recordar esta red de seguridad; el sistema no sabe si ya la tienes.', destino: '/pagos' }),
]);
export const REGLAS_SEMANALES = Object.freeze([
  'Primero: tarjeta con vencimiento cercano y monto conocido.',
  'Después: quincena que el tablero ya juzgó arriba del tope.',
  'Después: una suscripción que cancelaste volvió a cobrar.',
  'Después: export ausente o con al menos siete días desde su último movimiento conocido.',
  'Después: una suscripción que conservas subió de precio.',
  'Después: mínimo conocido como recordatorio, sin suponer domiciliación.',
  'Sin otra evidencia: cargar el export, declarando lo que falta.',
]);
const conocida = (c) => c?.estado !== 'sin-dato' && c?.vigente !== false && Number.isInteger(c?.centavos);
const conteo = (n) => Number.isInteger(n) && n > 0 ? n : 0;
const ausente = () => celda({ estado: 'sin-dato', motivo: 'dato-no-disponible', glosa: 'Este dato todavía no está disponible.' });
export function recomendarSemana({ modelo, tablero, actividad, suscripciones, hoy }) {
  const agenda = modelo?.agenda;
  const pagos = agenda?.compuerta?.estado === 'confiable' && agenda.compuerta.n_evaluados > 0
    ? agenda.eventos.filter((e) => e.entidad === 'tarjeta' && e.clase === 'limite' && e.dias >= 0 && e.dias <= 14 && conocida(e.monto) && e.monto.centavos > 0 && !marcadoQueCubre(modelo.pagos_hechos, e)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.etiqueta.localeCompare(b.etiqueta)) : [];
  const q = tablero?.hoy_?.quincena;
  const edad = actividad?.ultima ? diasEntre(actividad.ultima, hoy) : null;
  const minimo = modelo?.fichas?.find((f) => f.compuerta?.estado === 'confiable' && f.compuerta.n_evaluados > 0 && conocida(f.tras_pagos?.minimo) && f.tras_pagos.minimo.centavos > 0);
  // Fail-closed: sin la lectura de recurrentes (`suscripciones` null) los conteos son 0 y las dos
  // recomendaciones de D6=b no salen; una comisión no dispara ninguna (el texto dice «suscripción»).
  const sigue = conteo(suscripciones?.sigue_cobrando);
  const subio = conteo(suscripciones?.subio);
  const indice = pagos.length ? 0 : q?.estado === 'pasado' && conocida(q.gastado) && conocida(q.tope) ? 1
    : sigue > 0 ? 2
    : edad == null || edad < 0 || edad >= 7 ? 3
    : subio > 0 ? 4 : minimo ? 5 : 3;
  const evidencia = indice === 0 ? [pagos[0]] : indice === 1 ? [q]
    : indice === 2 ? [{ estado: 'cancelar-sigue-cobrando', n: sigue }]
    : indice === 4 ? [{ estado: 'conservar-subio', n: subio }]
    : indice === 5 ? [{ etiqueta: minimo.etiqueta, monto: minimo.tras_pagos.minimo }] : [{ ultima: actividad?.ultima ?? null, dias: edad }];
  return { ...CATALOGO_SEMANAL[indice], regla: REGLAS_SEMANALES[indice === 3 && edad != null && edad >= 0 && edad < 7 ? 6 : indice], evidencia,
    limites: 'No se infieren facturas médicas ni aguinaldo: el modelo de esta revisión no aporta esos hechos.' };
}
/** Sólo celdas ya compuestas, con la ventana exacta. El cuerpo se queda en el libro local. */
export function fotoSemanal({ hoy, modelo, tablero, huecos, actividad }) {
  const seg = tablero.hoy_.seguimiento;
  return {
    version: 1, hoy, nivel: tablero.nivel.elegido,
    ventana: seg ? `${seg.mes}|${seg.quincena}|${tablero.nivel.elegido}` : null,
    deuda: tablero.deuda?.compuerta?.estado === 'confiable' && tablero.deuda.compuerta.n_evaluados > 0 ? tablero.hoy_.deuda.total : ausente(),
    gasto: tablero.hoy_.quincena.gastado, tope: tablero.hoy_.quincena.tope,
    gasto_mes: modelo.plan?.presupuesto?.seguimiento?.gastado_mes ?? ausente(), tope_mes: tablero.mes.tope,
    huecos: huecos == null ? null : [...new Set(huecos)].sort(),
    agenda: modelo.agenda, cobertura: modelo.cobertura, actividad,
  };
}
const direccion = (ahora, antes) => !conocida(ahora) || !conocida(antes) ? 'sin-dato'
  : ahora.centavos > antes.centavos ? 'subio' : ahora.centavos < antes.centavos ? 'bajo' : 'igual';
export function compararFotos(ahora, antes) {
  if (!antes) return { estado: 'primera-revision', desde: null, deuda: 'sin-referencia', gasto: 'sin-referencia', tope: 'sin-referencia', huecos_nuevos: null };
  const misma = ahora.ventana != null && ahora.ventana === antes.ventana;
  return { estado: 'comparado', desde: antes.hoy, deuda: direccion(ahora.deuda, antes.deuda),
    gasto: misma ? direccion(ahora.gasto, antes.gasto) : 'ventana-distinta',
    tope: misma ? direccion(ahora.tope, antes.tope) : 'ventana-distinta',
    huecos_nuevos: ahora.huecos == null || antes.huecos == null ? null : ahora.huecos.filter((h) => !antes.huecos.includes(h)),
  };
}
