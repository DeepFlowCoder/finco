import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casarGastos, ausenciaProbada } from './casado-gastos.mjs';
const o = (id, fuente, extra = {}) => ({ id, fuente, cuenta: 'banco-sint', fecha: '2026-11-02', moneda: 'MXN', monto_centavos: -1000, ...extra });
const e = o('e', 'estado'), c = o('c', 'csv'), a = o('a', 'anotacion');
const casar = (observaciones, eventos = []) => casarGastos({ observaciones, eventos, hoy: '2026-11-26' });
const total = (r, obs) => obs.filter((o) => r.estados.get(o.id).cuenta).reduce((n, o) => n - o.monto_centavos, 0);
test('I9 prioridad estado → CSV → anotación: exacto, uno a uno, desfase permitido; concepto no certifica', () => {
  const obs = [e, { ...c, fecha: '2026-11-03', descripcion: 'otra descripción' }, a];
  const r = casar(obs);
  assert.equal(total(r, obs), 1000);
  assert.equal(r.vinculos.length, 2);
  assert.equal(r.estados.get('a').principal, 'e');
  assert.equal(total(casar([c, a]), [c, a]), 1000);
});
test('I9 importes repetidos no se casan por orden ni se consumen en cascada; ambigüedad no suma encima del estado', () => {
  for (const obs of [[e, { ...e, id: 'e2' }, a], [e, a, { ...a, id: 'a2' }], [e, { ...e, id: 'e2' }, a, { ...a, id: 'a2' }]]) {
    const r = casar(obs);
    assert.equal(r.vinculos.length, 0);
    assert.equal(total(r, obs), obs.filter((o) => o.fuente === 'estado').length * 1000);
    assert.equal(r.estados.get('a').estado, 'en-revision');
    assert.deepEqual([...casar([...obs].reverse()).estados].sort(), [...r.estados].sort());
  }
});
test('I9 dividido, propina y desfase fuera del margen: nunca se fuerza una suma; moneda y dirección distintas no casan', () => {
  const divididos = [o('e1', 'estado', { monto_centavos: -600 }), o('e2', 'estado', { monto_centavos: -400 }), a];
  assert.equal(casar(divididos).estados.get('a').estado, 'en-revision');
  assert.equal(total(casar(divididos), divididos), 1000);
  for (const extra of [{ fecha: '2026-10-01' }, { moneda: 'USD' }, { monto_centavos: 1000 }, { cuenta: 'otra' }]) {
    const r = casar([e, { ...a, ...extra }]);
    assert.equal(r.vinculos.length, 0);
    assert.equal(r.estados.get('a').estado, 'cuenta');
  }
});
test('I9 resolución explícita, rechazo y reversión; retirar/reingestar evidencia reevalúa, sin borrar el vínculo', () => {
  const link = { acto: 'vincular', izquierda: 'e', derecha: 'a' };
  assert.equal(casar([e, a], [link]).estados.get('a').estado, 'confirmada');
  assert.equal(casar([a], [link]).estados.get('a').estado, 'cuenta');
  assert.equal(casar([e, a], [link]).estados.get('a').estado, 'confirmada');
  const rechazo = { ...link, acto: 'distintos' };
  assert.equal(total(casar([e, a], [link, rechazo]), [e, a]), 2000);
  assert.equal(casar([e, a], [link, { ...link, acto: 'revertir' }]).estados.get('a').estado, 'en-revision');
});
test('I9 una compra nueva tras el tramo observado no se suspende por un importe distinto cercano al último corte', () => {
  const anteriores = [o('e', 'estado', { fecha: '2026-10-28', monto_centavos: -2500 })];
  const nueva = o('c', 'csv', { fecha: '2026-11-01', monto_centavos: -6000 });
  const r = casar([...anteriores, nueva]);
  assert.equal(r.estados.get('c').estado, 'cuenta');
  assert.equal(r.candidatos.length, 0);
  const exacta = { ...nueva, monto_centavos: -2500 };
  assert.equal(casar([...anteriores, exacta]).estados.get('c').estado, 'confirmada', 'el casado exacto sí admite el desfase de aplicación');
});
test('I9 PDF en espera/rechazado, estado parcial y export parcial no desmienten una compra; no encontrado exige TODA la ventana', () => {
  const v = { cuenta: 'banco-sint', moneda: 'MXN', desde: '2026-11-01', hasta: '2026-11-15', completa: true, sin_huecos: true, en_espera: false };
  assert.equal(ausenciaProbada(a, [v], '2026-11-26'), true);
  for (const cambio of [{ completa: false }, { sin_huecos: false }, { en_espera: true }, { desde: '2026-11-03' }, { hasta: '2026-11-02' }, { moneda: 'USD' }])
    assert.equal(ausenciaProbada(a, [{ ...v, ...cambio }], '2026-11-26'), false);
  assert.equal(casar([a]).estados.get('a').estado, 'cuenta');
  assert.equal(casarGastos({ observaciones: [a], ventanas: [v], hoy: '2026-11-26' }).estados.get('a').estado, 'no-encontrada');
});
