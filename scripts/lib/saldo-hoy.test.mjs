import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturaDeSaldo, puenteDeSaldo, COMPONENTES_SALDO_HOY, importeDeSaldo, pendientesDeSaldos, pedidoDeObservacion, validarRegistroSaldos } from './saldo-hoy.mjs';
import { pedidoSinteticoSaldo } from '../../tests/fixtures/saldo-hoy/sembrar.mjs';
const hoy = '2026-10-06';
const captura = (extra = {}) => capturaDeSaldo(pedidoSinteticoSaldo(extra), { entidad: extra.entidad ?? 'tarjeta', etiqueta: 'Alfa sint', hoy });
const base = (extra = {}) => ({ entidad: 'tarjeta', clave: 'alfa sint', centavos: 900000, periodo: '2026-09', sha: 'a'.repeat(64), ...extra });
const puente = (extra = {}, b = base()) => puenteDeSaldo(captura(extra).observacion, b);

test('I7 crédito: puente neto y consumo con TODOS los componentes; devolución y otros ajustes tienen signo', () => {
  assert.deepEqual(puente(), { estado: 'estimacion', motivo: null, neto_centavos: 110000, consumo_centavos: 180000 });
  assert.equal(puente({ 'c.devoluciones': '50', 'c.comisiones': '10', 'c.otros_aumentos': '20' }).consumo_centavos, 182000);
  assert.equal(puente({ saldo: '-100', 'c.pagos': '10000' }).consumo_centavos, 80000);
});

test('I7 crédito: un pago o devolución ausente NO es cero; ningún otro componente se rellena', () => {
  for (const k of Object.keys(COMPONENTES_SALDO_HOY.tarjeta)) {
    const r = puente({ [`c.${k}`]: '' });
    assert.equal(r.estado, 'cambio-neto');
    assert.equal(r.neto_centavos, 110000);
    assert.equal(r.consumo_centavos, null);
  }
});

test('I7 MSI desconocidos permiten sólo cambio neto; ajustes inconsistentes jamás se acotan a cero', () => {
  assert.equal(puente({ tratamiento: 'desconocido' }).motivo, 'msi-desconocido');
  assert.equal(puente({ 'c.otros_aumentos': '10000' }).motivo, 'componentes-inconsistentes');
});

test('I7 disponible, PNGI, desconocido, pendientes, divisa y fecha incompatible conservan captura en espera', () => {
  for (const extra of [{ tipo: 'disponible' }, { tipo: 'pngi' }, { tipo: 'desconocido' }, { tipo: 'saldo-contable' },
    { pendientes: 'incluidos' }, { pendientes: 'desconocidos' }, { moneda: 'USD' }, { alcance: 'desconocido' },
    { moneda_corte: '' }, { fecha_corte: '' }, { fecha_corte: hoy }, { fecha_corte: '2026-08-30' }]) {
    assert.equal(captura(extra).ok, true);
    const r = puente(extra);
    assert.equal(r.estado, 'en-espera');
    assert.equal(r.neto_centavos, null);
    assert.equal(r.consumo_centavos, null);
  }
  assert.equal(puente({}, null).motivo, 'sin-corte');
  assert.equal(puente({}, base({ clave: 'otra' })).motivo, 'sin-corte');
  assert.equal(puente({}, base({ entidad: 'cuenta' })).motivo, 'sin-corte');
});

test('I7 débito: caída de saldo no es consumo; requiere ingresos, traspasos, retiros y todos los ajustes', () => {
  const extras = { entidad: 'cuenta', tipo: 'saldo-contable', saldo: '8500', ...Object.fromEntries(Object.keys(COMPONENTES_SALDO_HOY.cuenta).map((k) => [`c.${k}`, '0'])),
    'c.ingresos': '1000', 'c.traspasos_entrada': '100', 'c.traspasos_salida': '200', 'c.retiros': '100', 'c.comisiones': '50' };
  const b = base({ entidad: 'cuenta' });
  const c = captura(extras).observacion;
  assert.equal(puenteDeSaldo(c, b).neto_centavos, -50000);
  assert.equal(puenteDeSaldo(c, b).consumo_centavos, 125000);
  for (const k of Object.keys(COMPONENTES_SALDO_HOY.cuenta)) assert.equal(puente({ ...extras, [`c.${k}`]: '' }, b).consumo_centavos, null);
});

test('I7 forma estricta: importe mal agrupado, fechas imposibles/futuras, catálogo hostil y overflow fallan', () => {
  for (const extra of [{ saldo: '' }, { saldo: '1,2' }, { saldo: '1e3' }, { saldo: '9007199254740992' }, { fecha: '2026-02-30' }, { fecha: '2026-10-07' },
    { tipo: '__proto__' }, { moneda: 'mxn' }, { pendientes: 'no' }, { 'c.pagos': '-1' }]) assert.equal(captura(extra).ok, false);
  assert.equal(importeDeSaldo('0'), 0);
  assert.equal(importeDeSaldo('1,234.50'), 123450);
  assert.equal(importeDeSaldo(''), null);
  assert.equal(puente({ saldo: '90071992547409.91', 'c.pagos': '90071992547409.91' }).motivo, 'componentes-inconsistentes');
  assert.equal(puente({ 'c.pagos': '90071992547409.91', 'c.intereses': '90071992547409.91' }).consumo_centavos, 110000);
});

test('I7 captura desconocida se retoma sin perder el valor; una resolución por mismo hecho y fecha conserva historia', () => {
  const o = { ...captura({ tipo: 'desconocido' }).observacion, base: base(), autor: 'pareja:telefono', capturado_en: '2026-10-06T15:00:00Z', id: 1 };
  const registro = { formato: 1, observaciones: [o] };
  assert.equal(validarRegistroSaldos(registro), true);
  assert.deepEqual(pendientesDeSaldos(registro), [{ entidad: 'tarjeta', clave: 'alfa sint', fecha: hoy }]);
  assert.deepEqual(capturaDeSaldo(pedidoDeObservacion(o), { entidad: o.entidad, etiqueta: o.etiqueta, hoy }).observacion, captura({ tipo: 'desconocido' }).observacion);
  registro.observaciones.push({ ...o, tipo: 'deuda-total', id: 2 });
  assert.deepEqual(pendientesDeSaldos(registro), []);
  assert.equal(registro.observaciones[0].tipo, 'desconocido');
});
