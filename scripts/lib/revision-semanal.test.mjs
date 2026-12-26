import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recomendarSemana, CATALOGO_SEMANAL, compararFotos, fotoSemanal } from './revision-semanal.mjs';
const c = (centavos) => ({ centavos, estado: centavos == null ? 'sin-dato' : 'medido', motivo: centavos == null ? 'sin-dato' : null });
const insumos = () => ({
  hoy: '2026-11-10',
  tablero: { deuda: { compuerta: { estado: 'confiable', n_evaluados: 1 } }, nivel: { elegido: 'moderado' }, hoy_: { deuda: { total: c(90000) }, seguimiento: { mes: '2026-11', quincena: 1 }, quincena: { gastado: c(3000), tope: c(5000), estado: 'dentro' } }, mes: { tope: c(10000) }, categorias: { gastado: c(3000) } },
  modelo: { agenda: { compuerta: { estado: 'confiable', n_evaluados: 1 }, sin_fecha: [], eventos: [] }, cobertura: { nivel: 'ciego', frase: 'sin mapa' } },
  huecos: [], actividad: { ultima: null },
});
test('catálogo cerrado: una recomendación, regla y derivación visibles', () => {
  const i = insumos();
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  assert.equal(recomendarSemana(i).texto, 'Carga tus movimientos recientes para ver el gasto de hoy');
  assert.match(recomendarSemana(i).porque, /^El archivo que descargas de la app de tu banco/);
  i.tablero.hoy_.quincena.estado = 'pasado';
  assert.equal(recomendarSemana(i).id, 'tope-quincena');
  i.modelo.agenda.eventos.push({ entidad: 'tarjeta', clase: 'limite', etiqueta: 'tarjeta sintética', fecha: '2026-11-12', dias: 2, monto: c(1000) });
  const r = recomendarSemana(i);
  assert.equal(r.id, 'pagar-sin-intereses');
  assert.ok(r.porque.length > 15);
  assert.ok(CATALOGO_SEMANAL.some((x) => x.id === r.id && x.texto === r.texto));
  assert.equal(r.evidencia[0].fecha, '2026-11-12');
});
test('no recomienda pagos sin cifra confiable, ni interpreta un hueco como cero', () => {
  const i = insumos();
  i.modelo.agenda.eventos.push({ entidad: 'tarjeta', clase: 'limite', dias: 0, monto: c(null) });
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  i.modelo.agenda.eventos[0].monto = c(1000);
  i.modelo.agenda.compuerta.estado = 'no-confiable';
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  const f = fotoSemanal(i);
  assert.equal(f.deuda.centavos, 90000);
  const antes = { ...f, hoy: '2026-11-03', deuda: c(null) };
  assert.equal(compararFotos(f, antes).deuda, 'sin-dato');
});
test('comparación: sólo ventanas iguales; huecos nuevos por identidad', () => {
  const f = fotoSemanal(insumos());
  assert.equal(compararFotos(f, null).estado, 'primera-revision');
  const anterior = { ...f, hoy: '2026-11-03', deuda: c(100000), huecos: ['a'] };
  f.huecos = ['a', 'b'];
  const d = compararFotos(f, anterior);
  assert.equal(d.deuda, 'bajo');
  assert.deepEqual(d.huecos_nuevos, ['b']);
  assert.equal(d.gasto, 'igual');
  assert.equal(compararFotos({ ...f, ventana: 'otra' }, anterior).gasto, 'ventana-distinta');
});
test('la foto calla deuda sin compuerta confiable y no inventa un cero', () => {
  for (const estado of ['sin-datos', 'no-confiable']) {
    const i = insumos();
    i.tablero.deuda = { compuerta: { estado, n_evaluados: estado === 'sin-datos' ? 0 : 1 } };
    const f = fotoSemanal(i);
    assert.equal(f.deuda.estado, 'sin-dato');
    assert.equal(f.deuda.centavos, null);
  }
});
test('las ramas de menor prioridad muestran su evidencia y su regla exacta', () => {
  const i = insumos();
  i.actividad.ultima = '2026-11-09';
  i.modelo.fichas = [{ etiqueta: 'Sintética', compuerta: { estado: 'confiable', n_evaluados: 1 }, tras_pagos: { minimo: c(1000) } }];
  const r = recomendarSemana(i);
  assert.equal(r.id, 'minimo-domiciliado');
  assert.equal(r.evidencia[0].etiqueta, 'Sintética');
  i.modelo.fichas = [];
  assert.match(recomendarSemana(i).regla, /Sin otra evidencia/);
});
test('D6=b: las dos recomendaciones de suscripciones salen sólo con su estado derivado', () => {
  const i = insumos();
  // Sin lectura de recurrentes (undefined o null) o con conteos en cero: ninguna sale (fail-closed).
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  i.suscripciones = null;
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  i.suscripciones = { sigue_cobrando: 0, subio: 0 };
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  // Sigue cobrando: sale con su evidencia contada, su regla y su destino; jamás el comercio.
  i.suscripciones = { sigue_cobrando: 1, subio: 0 };
  const r = recomendarSemana(i);
  assert.equal(r.id, 'suscripcion-sigue-cobrando');
  assert.deepEqual(r.evidencia, [{ estado: 'cancelar-sigue-cobrando', n: 1 }]);
  assert.match(r.regla, /cancelaste volvió a cobrar/);
  assert.equal(r.destino, '/suscripciones');
  assert.ok(CATALOGO_SEMANAL.some((x) => x.id === r.id && x.texto === r.texto));
  // Las urgencias de arriba le ganan: el tope rebasado y el vencimiento cercano.
  i.tablero.hoy_.quincena.estado = 'pasado';
  assert.equal(recomendarSemana(i).id, 'tope-quincena');
  i.tablero.hoy_.quincena.estado = 'dentro';
  i.modelo.agenda.eventos.push({ entidad: 'tarjeta', clase: 'limite', etiqueta: 'tarjeta sintética', fecha: '2026-11-12', dias: 2, monto: c(1000) });
  assert.equal(recomendarSemana(i).id, 'pagar-sin-intereses');
  i.modelo.agenda.eventos = [];
  // La que subió: con export fresco le gana al mínimo; con export viejo, el export va primero.
  i.actividad.ultima = '2026-11-09';
  i.modelo.fichas = [{ etiqueta: 'Sintética', compuerta: { estado: 'confiable', n_evaluados: 1 }, tras_pagos: { minimo: c(1000) } }];
  i.suscripciones = { sigue_cobrando: 0, subio: 2 };
  const s = recomendarSemana(i);
  assert.equal(s.id, 'suscripcion-subio');
  assert.deepEqual(s.evidencia, [{ estado: 'conservar-subio', n: 2 }]);
  assert.match(s.regla, /conservas subió de precio/);
  assert.equal(s.destino, '/suscripciones');
  i.actividad.ultima = null;
  assert.equal(recomendarSemana(i).id, 'cargar-export');
  // Sin estados derivados, el mínimo y el fallback siguen su curso con su regla exacta.
  i.actividad.ultima = '2026-11-09';
  i.suscripciones = { sigue_cobrando: 0, subio: 0 };
  assert.equal(recomendarSemana(i).id, 'minimo-domiciliado');
  i.modelo.fichas = [];
  const f = recomendarSemana(i);
  assert.equal(f.id, 'cargar-export');
  assert.match(f.regla, /Sin otra evidencia/);
});
