// I7 · Observaciones del portal: un hecho con fecha y alcance propios, fuera del presupuesto.
// PURO. Vacío es desconocido; cero sólo existe cuando la persona lo declara.
import { normalizarEtiqueta } from './identidad-entidad.mjs';

export const TIPOS_SALDO_HOY = Object.freeze({
  'deuda-total': 'Deuda total contabilizada',
  'saldo-contable': 'Saldo contable de débito',
  disponible: 'Saldo disponible',
  pngi: 'Pago para no generar intereses',
  desconocido: 'No sé qué saldo es',
});
export const COMPONENTES_SALDO_HOY = Object.freeze({
  tarjeta: Object.freeze({ pagos: 'Pagos', devoluciones: 'Devoluciones', intereses: 'Intereses', comisiones: 'Comisiones', otros_aumentos: 'Otros aumentos de deuda (incluidas disposiciones y diferimientos)' }),
  cuenta: Object.freeze({ ingresos: 'Ingresos', traspasos_entrada: 'Traspasos de entrada', traspasos_salida: 'Traspasos de salida', retiros: 'Retiros de efectivo', devoluciones: 'Devoluciones', intereses: 'Intereses abonados', comisiones: 'Comisiones', otros_abonos: 'Otros abonos', otros_cargos: 'Otros cargos' }),
});
export const GLOSAS_SALDO_HOY = Object.freeze({
  'saldo-invalido': 'Revisa el saldo, la fecha y las opciones de la captura.',
  'componente-invalido': 'Revisa los pagos y ajustes: escribe importes positivos, cero si sabes que no hubo, o deja vacío si no lo sabes.',
  'cuenta-no-esta': 'Esa cuenta ya no está disponible. Vuelve a Tu registro.',
  'saldo-ilegible': 'No se pudieron leer las observaciones de saldo. Se conserva lo guardado.',
  'sin-corte': 'Falta un saldo de corte utilizable de esta cuenta. La captura queda en espera.',
  'alcance-desconocido': 'Confirma la fecha, moneda y alcance del corte para compararlo. La captura queda en espera.',
  'tipo-distinto': 'El disponible y el pago sin intereses no equivalen al saldo total. La captura queda en espera.',
  'moneda-distinta': 'Las monedas no coinciden. No se convierte ni se calcula una diferencia.',
  pendientes: 'Falta separar las operaciones pendientes del saldo contabilizado. La captura queda en espera.',
  'fecha-incompatible': 'La fecha del corte debe ser anterior a la observación y corresponder al periodo mostrado.',
  'componentes-desconocidos': 'Faltan pagos, devoluciones u otros ajustes conocidos. Sólo se muestra el cambio neto.',
  'msi-desconocido': 'Falta conocer el tratamiento de MSI, disposiciones y diferimientos. Sólo se muestra el cambio neto.',
  'componentes-inconsistentes': 'Los componentes no sostienen una estimación de consumo. Revisa su alcance y sus importes.',
  'simulacion-caducada': 'Cambió la base o lo guardado. Vuelve a comparar antes de guardar.',
});
export const fechaDeSaldoValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && Number.isFinite(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v);
const entero = Number.isSafeInteger;
const moneda = (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const texto = (v) => typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\x00-\x1f]/.test(v);

/** Importe local, con signo opcional para un saldo a favor. Sin coerción de null a cero. */
export function importeDeSaldo(v, { negativo = false } = {}) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = v.trim().replace(/^\$\s*/, '');
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(t)) return NaN;
  const limpio = t.replaceAll(',', '');
  const [pesos, dec = ''] = limpio.replace(/^-/, '').split('.');
  const n = (Number(pesos) * 100 + Number(dec.padEnd(2, '0'))) * (limpio.startsWith('-') ? -1 : 1);
  return entero(n) && (negativo || n >= 0) ? n : NaN;
}

/** Sólo los campos tipados llegan al registro, nunca el cuerpo libre de una petición. */
export function capturaDeSaldo(p, { entidad, etiqueta, hoy }) {
  const componentes = {};
  for (const k of Object.keys(COMPONENTES_SALDO_HOY[entidad] ?? {})) {
    const n = importeDeSaldo(p[`c.${k}`]);
    if (Number.isNaN(n)) return { ok: false, motivo: 'componente-invalido' };
    componentes[k] = n;
  }
  const observacion = { entidad, etiqueta, clave: normalizarEtiqueta(etiqueta),
    fecha: p.fecha, moneda: p.moneda, tipo: p.tipo, centavos: importeDeSaldo(p.saldo, { negativo: true }),
    pendientes: p.pendientes, alcance: p.alcance, tratamiento: p.tratamiento,
    fecha_corte: p.fecha_corte || null, moneda_corte: p.moneda_corte || null,
    componentes, canal: 'usuario', evidencia: 'portal' };
  return validarCapturaSaldo(observacion, hoy) ? { ok: true, observacion } : { ok: false, motivo: 'saldo-invalido' };
}

export function validarCapturaSaldo(o, hoy) {
  return Object.hasOwn(COMPONENTES_SALDO_HOY, o?.entidad) && texto(o.etiqueta) && o.clave === normalizarEtiqueta(o.etiqueta)
    && fechaDeSaldoValida(o.fecha) && (!hoy || o.fecha <= hoy) && moneda(o.moneda)
    && Object.hasOwn(TIPOS_SALDO_HOY, o.tipo) && entero(o.centavos)
    && ['excluidos', 'incluidos', 'desconocidos'].includes(o.pendientes)
    && ['equivalente', 'desconocido'].includes(o.alcance) && ['conocido', 'desconocido'].includes(o.tratamiento)
    && (o.fecha_corte === null || fechaDeSaldoValida(o.fecha_corte)) && (o.moneda_corte === null || moneda(o.moneda_corte))
    && o.canal === 'usuario' && o.evidencia === 'portal'
    && o.componentes && Object.keys(o.componentes).length === Object.keys(COMPONENTES_SALDO_HOY[o.entidad]).length
    && Object.keys(COMPONENTES_SALDO_HOY[o.entidad]).every((k) => o.componentes[k] === null || entero(o.componentes[k]) && o.componentes[k] >= 0);
}

/** El saldo del estado YA normalizado por tresNumeros; jamás se usa el saldo editable del modelo. */
export function puenteDeSaldo(observacion, base) {
  const o = observacion;
  const sin = (motivo, neto = null) => ({ estado: neto === null ? 'en-espera' : 'cambio-neto', motivo, neto_centavos: neto, consumo_centavos: null });
  if (!base || !entero(base.centavos)) return sin('sin-corte');
  if (base.entidad !== o.entidad || base.clave !== o.clave) return sin('sin-corte');
  const tipo = o.entidad === 'tarjeta' ? 'deuda-total' : 'saldo-contable';
  if (o.tipo !== tipo) return sin('tipo-distinto');
  if (o.pendientes !== 'excluidos') return sin('pendientes');
  if (o.alcance !== 'equivalente' || !o.moneda_corte || !o.fecha_corte) return sin('alcance-desconocido');
  if (o.moneda !== o.moneda_corte) return sin('moneda-distinta');
  // La fecha se TRANSCRIBE del papel, porque el libro sólo conserva el mes del estado. Admite el
  // desfase documentado de un mes; la fecha del último movimiento NO se inventa como corte.
  const mesCorte = o.fecha_corte.slice(0, 7);
  const siguiente = new Date(`${base.periodo}-01T12:00:00Z`);
  siguiente.setUTCMonth(siguiente.getUTCMonth() + 1);
  if (o.fecha_corte >= o.fecha || ![base.periodo, siguiente.toISOString().slice(0, 7)].includes(mesCorte)) return sin('fecha-incompatible');
  const neto = o.centavos - base.centavos;
  if (!entero(neto)) return sin('componentes-inconsistentes');
  if (o.entidad === 'tarjeta' && o.tratamiento !== 'conocido') return sin('msi-desconocido', neto);
  if (Object.values(o.componentes).some((v) => v === null)) return sin('componentes-desconocidos', neto);
  // BigInt conserva el centavo incluso cuando sumas intermedias exceden el entero seguro y luego
  // se compensan. Sólo la salida de dominio vuelve a Number, tras medir su rango.
  const c = Object.fromEntries(Object.entries(o.componentes).map(([k, n]) => [k, BigInt(n)]));
  const total = o.entidad === 'tarjeta'
    ? BigInt(neto) + c.pagos + c.devoluciones - c.intereses - c.comisiones - c.otros_aumentos
    : -BigInt(neto) + c.ingresos + c.traspasos_entrada + c.devoluciones + c.intereses + c.otros_abonos
      - c.traspasos_salida - c.retiros - c.comisiones - c.otros_cargos;
  if (total < 0n || total > BigInt(Number.MAX_SAFE_INTEGER)) return sin('componentes-inconsistentes', neto);
  const consumo = Number(total);
  return { estado: 'estimacion', motivo: null, neto_centavos: neto, consumo_centavos: consumo };
}

export const registroSaldosVacio = () => ({ formato: 1, observaciones: [] });
export function pedidoDeObservacion(o) {
  const importe = (n) => n === null ? '' : `${n < 0 ? '-' : ''}${Math.floor(Math.abs(n) / 100)}.${String(Math.abs(n) % 100).padStart(2, '0')}`;
  return { entidad: o.entidad, etiqueta: o.etiqueta, fecha: o.fecha, moneda: o.moneda, tipo: o.tipo,
    saldo: importe(o.centavos), pendientes: o.pendientes, alcance: o.alcance, tratamiento: o.tratamiento,
    fecha_corte: o.fecha_corte ?? '', moneda_corte: o.moneda_corte ?? '',
    ...Object.fromEntries(Object.entries(o.componentes).map(([k, n]) => [`c.${k}`, importe(n)])) };
}
/** Un pendiente por cuenta/fecha, sin cifras: lo último conserva la captura anterior como historia. */
export function pendientesDeSaldos(registro) {
  const ultimas = new Map();
  for (const o of registro.observaciones) ultimas.set(`${o.entidad}|${o.clave}|${o.fecha}`, o);
  return [...ultimas.values()].filter((o) => puenteDeSaldo(o, o.base).estado === 'en-espera')
    .map((o) => ({ entidad: o.entidad, clave: o.clave, fecha: o.fecha }));
}
export function validarRegistroSaldos(r) {
  return r?.formato === 1 && Array.isArray(r.observaciones) && r.observaciones.every((o, i) =>
    validarCapturaSaldo(o) && o.id === i + 1 && texto(o.autor) && Number.isFinite(Date.parse(o.capturado_en))
    && (o.base === null || o.base.entidad === o.entidad && o.base.clave === o.clave && entero(o.base.centavos)
      && /^\d{4}-(0[1-9]|1[0-2])$/.test(o.base.periodo) && /^[a-f0-9]{64}$/.test(o.base.sha)));
}
