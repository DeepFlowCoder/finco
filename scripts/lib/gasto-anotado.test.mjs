import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturaDeAnotacion, validarRegistroAnotaciones, anotacionesVigentes, posiblesDuplicados, estadoDeAnotacion,
  movimientosDeAnotaciones, pedidoDeAnotacion, ESTADOS_DE_ANOTACION } from './gasto-anotado.mjs';
import { observacionDelGasto } from './gasto-observacion.mjs';

const HOY = '2026-10-06';
const MEDIOS = [{ entidad: 'tarjeta', etiqueta: 'Norte sint' }, { entidad: 'cuenta', etiqueta: 'Lago sint' }];
const CATS = ['gasto.educacion', 'gasto.transporte'];
const captura = (extra = {}) => capturaDeAnotacion({ medio: 'tarjeta|Norte sint', fecha: '2026-10-04', importe: '320.00', moneda: 'MXN', concepto: 'Librería sintética', categoria: '', ...extra }, { medios: MEDIOS, categorias: CATS, hoy: HOY });
let n = 0;
const evento = (a, autor = 'titular:mac') => ({ id: ++n, ...a, autor, capturado_en: '2026-10-06T12:00:00Z' });
const CTX = { institucionDe: (medio, clave) => ({ 'tarjeta|norte sint': 'norte', 'cuenta|lago sint': '_cuentas/lago/l' })[`${medio}|${clave}`] ?? null,
  cortes: { norte: '2026-09-28' }, fotos: { norte: '2026-10-02' }, hoy: HOY };

test('I8 captura: medio activo, fecha no futura, importe positivo; concepto y categoría opcionales; sin campos libres', () => {
  const c = captura();
  assert.equal(c.ok, true);
  assert.deepEqual(c.anotacion, { tipo: 'anotacion', medio: 'tarjeta', etiqueta: 'Norte sint', clave: 'norte sint', fecha: '2026-10-04', moneda: 'MXN',
    centavos: 32000, concepto: 'Librería sintética', categoria: null, sustituye: null, canal: 'usuario', evidencia: 'declarado' });
  assert.equal(captura({ concepto: '', categoria: 'gasto.educacion' }).anotacion.concepto, null);
  assert.equal(captura({ medio: 'efectivo' }).anotacion.etiqueta, null);
  assert.equal(captura({ medio: 'tarjeta|Ajena' }).motivo, 'medio-no-esta');
  assert.equal(captura({ categoria: 'mecanica.traspaso' }).motivo, 'categoria-no-esta');
  for (const malo of [{ fecha: '2026-10-07' }, { importe: '0' }, { importe: '-5' }, { importe: '' }, { importe: '12,34' }, { fecha: '2026-02-30' }, { moneda: 'pesos' }, { concepto: 'x'.repeat(81) }, { medio: 'cheque' }]) {
    assert.equal(captura(malo).ok, false, JSON.stringify(malo));
  }
  assert.equal(captura({ moneda: 'usd' }).anotacion.moneda, 'USD');
  assert.equal(captura({ extra: 'nada' }).anotacion.extra, undefined);
});

test('I8 registro append-only: corregir sustituye, retirar saca; una corrección retirada no revive la original; sin referencias hacia adelante', () => {
  n = 0;
  const a1 = evento(captura().anotacion);
  const a2 = evento(captura({ medio: 'efectivo', sustituye: '1' }).anotacion, 'pareja:telefono');
  const r = { id: ++n, tipo: 'retiro', retira: 2, autor: 'titular:mac', capturado_en: '2026-10-06T13:00:00Z' };
  const registro = { formato: 1, eventos: [a1, a2] };
  assert.equal(validarRegistroAnotaciones(registro), true);
  assert.deepEqual(anotacionesVigentes(registro).map((a) => a.id), [2]);
  const conRetiro = { formato: 1, eventos: [a1, a2, r] };
  assert.equal(validarRegistroAnotaciones(conRetiro), true);
  assert.deepEqual(anotacionesVigentes(conRetiro), []);
  assert.equal(validarRegistroAnotaciones({ formato: 1, eventos: [{ ...a1, sustituye: 2 }, { ...a2, sustituye: null }] }), false);
  assert.equal(validarRegistroAnotaciones({ formato: 1, eventos: [{ ...r, id: 1, retira: 1 }] }), false);
  assert.equal(validarRegistroAnotaciones({ formato: 1, eventos: [{ ...a1, centavos: 0 }] }), false);
  assert.equal(validarRegistroAnotaciones({ formato: 1, eventos: [{ ...a1, id: 2 }] }), false);
  assert.equal(validarRegistroAnotaciones({ formato: 1, eventos: [{ ...r, id: 3, extra: 1 }] }), false);
  assert.deepEqual(pedidoDeAnotacion(a1), { medio: 'tarjeta|Norte sint', fecha: '2026-10-04', moneda: 'MXN', importe: '320.00', concepto: 'Librería sintética', categoria: '', sustituye: '1' });
});

test('I8 captura duplicada: misma compra por la misma persona o por dos se detecta; la que se corrige no es su propio duplicado', () => {
  n = 0;
  const a1 = evento(captura().anotacion);
  const vigentes = [a1];
  assert.deepEqual(posiblesDuplicados(vigentes, captura().anotacion), [1]);
  assert.deepEqual(posiblesDuplicados(vigentes, { ...captura().anotacion, autor: 'pareja:telefono' }), [1]);
  assert.deepEqual(posiblesDuplicados(vigentes, captura({ sustituye: '1' }).anotacion), []);
  assert.deepEqual(posiblesDuplicados(vigentes, captura({ importe: '320.01' }).anotacion), []);
  assert.deepEqual(posiblesDuplicados(vigentes, captura({ medio: 'efectivo' }).anotacion), []);
});

test('I8 juez: estado → export → anotación; efectivo y otra moneda jamás se suman; sin carpeta no adivina; fuera de ventana se conserva', () => {
  const a = (extra) => captura(extra).anotacion;
  assert.equal(estadoDeAnotacion(a({ fecha: '2026-09-28' }), CTX), 'cubierta-por-estado');
  assert.equal(estadoDeAnotacion(a({ fecha: '2026-10-02' }), CTX), 'cubierta-por-actividad');
  assert.equal(estadoDeAnotacion(a({ fecha: '2026-10-03' }), CTX), 'cuenta');
  assert.equal(estadoDeAnotacion(a({ medio: 'efectivo' }), CTX), 'efectivo');
  assert.equal(estadoDeAnotacion(a({ moneda: 'USD' }), CTX), 'otra-moneda');
  assert.equal(estadoDeAnotacion(a({ medio: 'cuenta|Lago sint', fecha: '2026-10-01' }), CTX), 'cuenta');
  assert.equal(estadoDeAnotacion(a({ medio: 'cuenta|Lago sint', fecha: '2026-09-30' }), CTX), 'fuera-de-ventana');
  assert.equal(estadoDeAnotacion(a(), { ...CTX, institucionDe: () => null }), 'sin-carpeta');
  for (const k of ['cuenta', 'cubierta-por-estado', 'cubierta-por-actividad', 'fuera-de-ventana', 'efectivo', 'otra-moneda', 'sin-carpeta']) assert.ok(ESTADOS_DE_ANOTACION[k]);
});

test('I8 filas del seguimiento: sólo lo que cuenta, una vez, con SU categoría o sin categoría; jamás evidencia de observación', () => {
  n = 0;
  const registro = { formato: 1, eventos: [
    evento(captura({ fecha: '2026-10-03', concepto: 'uber sintético' }).anotacion),
    evento(captura({ fecha: '2026-10-04', categoria: 'gasto.educacion' }).anotacion, 'pareja:telefono'),
    evento(captura({ medio: 'efectivo' }).anotacion),
    evento(captura({ fecha: '2026-10-01' }).anotacion),
  ] };
  const filas = movimientosDeAnotaciones(registro, CTX);
  assert.deepEqual(filas.map((f) => [f.id, f.monto_centavos, f.categoria, f.institucion]), [['a:1', -32000, 'sin-categoria', 'norte'], ['a:2', -32000, 'gasto.educacion', 'norte']]);
  assert.ok(filas.every((f) => f.provisional === true && f.anotada === true && f.origen === 'anotacion' && f.lado === 'cargo'));
  assert.equal(filas[0].descripcion, 'uber sintético', 'el concepto se conserva; ninguna regla lo categoriza');
  assert.deepEqual(movimientosDeAnotaciones(null, CTX), []);
  const banco = [{ fecha: '2026-10-01', institucion: 'norte', monto_centavos: -100 }];
  const obs = observacionDelGasto({ filas: [...banco, ...filas, { ...filas[0], institucion: null }], hoy: HOY });
  assert.deepEqual(obs.instituciones, ['norte']);
  assert.equal(obs.observado('2026-10-03'), false, 'una compra anotada no prueba que el día esté visto');
  assert.equal(obs.observado('2026-10-01'), true);
});
