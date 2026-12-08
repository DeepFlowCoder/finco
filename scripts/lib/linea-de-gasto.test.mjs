// Intención: FIC-60 / linea-de-gasto, «Escríbelo en una línea»: el lector PURO devuelve el pedido de
// `capturaDeAnotacion` o un motivo cerrado de duda. Hogar inventado; «hoy» fijo (jueves).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerLinea, leerLineas, MOTIVOS_DE_LINEA, MAXIMO_DE_LINEAS } from './linea-de-gasto.mjs';
import { capturaDeAnotacion } from './gasto-anotado.mjs';
import { validarRegistroLineas, validarApodos } from './linea-por-revisar.mjs';

const HOY = '2026-12-03';
const ctx = {
  hoy: HOY,
  medios: [
    { entidad: 'tarjeta', etiqueta: 'Amex', institucion: 'banco-amex-sint' },
    { entidad: 'tarjeta', etiqueta: 'Norte sint', institucion: 'banco-norte-sint' },
    { entidad: 'cuenta', etiqueta: 'Débito sintético', institucion: 'banco-norte-sint' },
  ],
  categorias: [{ id: 'gasto.supermercado', nombre: 'Súper' }, { id: 'gasto.gasolina', nombre: 'Gasolina' }],
  apodos: { 'la azul': 'tarjeta|Norte sint', nu: 'cuenta|Débito sintético' },
};
const leer = (t, extra = {}) => leerLinea(t, { ...ctx, ...extra });

test('una línea completa devuelve el pedido que capturaDeAnotacion acepta, con medio, fecha y concepto leídos', () => {
  const r = leer('230 tacos amex');
  assert.deepEqual(r, { ok: true, pedido: { medio: 'tarjeta|Amex', fecha: HOY, importe: '230.00', moneda: 'MXN', concepto: 'tacos', categoria: '', sustituye: '' } });
  const c = capturaDeAnotacion(r.pedido, { medios: ctx.medios, categorias: ctx.categorias.map((x) => x.id), hoy: HOY });
  assert.equal(c.ok, true);
  assert.equal(c.anotacion.centavos, 23000);
  assert.equal(c.anotacion.etiqueta, 'Amex');
});

test('el medio es «efectivo» o una palabra que nombra UNA tarjeta o cuenta: apodo, etiqueta o institución', () => {
  assert.equal(leer('50 café efectivo').pedido.medio, 'efectivo');
  assert.equal(leer('50 café la azul').pedido.medio, 'tarjeta|Norte sint', 'apodo de dos palabras');
  assert.equal(leer('50 café nu').pedido.medio, 'cuenta|Débito sintético', 'el apodo gana a una palabra de institución compartida');
  assert.equal(leer('50 café Amex').pedido.medio, 'tarjeta|Amex', 'etiqueta sin distinguir mayúsculas');
  assert.equal(leer('50 café banco-amex-sint').pedido.medio, 'tarjeta|Amex', 'institución');
});

test('medio ausente, desconocido o ambiguo: motivo cerrado y lo leído queda en parcial', () => {
  assert.deepEqual(leer('400 cena'), { ok: false, motivo: 'sin-medio', motivos: ['sin-medio'], parcial: { importe: '400.00', fecha: HOY, concepto: 'cena', moneda: 'MXN' } });
  assert.equal(leer('400 cena visa').motivo, 'medio-desconocido');
  assert.equal(leer('400 cena sint').motivo, 'medio-ambiguo', '«sint» está en Norte sint y en Débito sintético (institución)');
  assert.equal(leer('400 cena amex efectivo').motivo, 'medio-ambiguo');
});

test('importe: ausente, dos importes y «1.250» (miles o decimales) dudan; los claros se leen', () => {
  assert.equal(leer('tacos amex').motivo, 'sin-importe');
  assert.equal(leer('2 tacos 230 amex').motivo, 'dos-importes');
  assert.equal(leer('1.250 súper amex').motivo, 'importe-ambiguo');
  assert.equal(leer('1,250 súper amex').motivo, 'importe-ambiguo');
  assert.equal(leer('$1,250.50 súper amex').pedido.importe, '1250.50');
  assert.equal(leer('1.250,50 súper amex').pedido.importe, '1250.50');
  assert.equal(leer('12.5 agua efectivo').pedido.importe, '12.50');
  assert.equal(leer('1,250,000 coche amex').pedido.importe, '1250000.00');
  assert.equal(leer('0 nada amex').motivo, 'sin-importe');
});

test('«1.250 súper» sin medio queda por revisar con importe-ambiguo y la categoría leída por su nombre', () => {
  const r = leer('1.250 súper');
  assert.deepEqual(r.motivos, ['importe-ambiguo', 'sin-medio']);
  assert.equal(r.parcial.categoria, 'gasto.supermercado');
  assert.equal(r.parcial.importe, undefined, 'un importe dudoso no se adivina');
});

test('fechas: hoy, ayer, antier, día de la semana y «3 dic» se resuelven con hoy; futura y ambigua dudan', () => {
  const f = (t) => leer(`${t} 50 café efectivo`);
  assert.equal(f('ayer').pedido.fecha, '2026-12-02');
  assert.equal(f('antier').pedido.fecha, '2026-12-01');
  assert.equal(f('hoy').pedido.fecha, HOY);
  assert.equal(f('el lunes pasado').pedido.fecha, '2026-11-30');
  assert.equal(f('viernes').pedido.fecha, '2026-11-27');
  assert.equal(f('1 dic').pedido.fecha, '2026-12-01');
  assert.equal(f('1 de diciembre').pedido.fecha, '2026-12-01');
  assert.equal(f('2026-11-20').pedido.fecha, '2026-11-20');
  assert.equal(f('15 dic').motivo, 'fecha-futura');
  assert.equal(f('jueves').motivo, 'fecha-ambigua', 'decir el día de hoy puede ser hoy o hace una semana');
  assert.equal(f('ayer hoy').motivo, 'fecha-ambigua');
  assert.equal(f('3/11').motivo, 'fecha-ambigua', 'día/mes o mes/día');
  assert.equal(f('20/11').pedido.fecha, '2026-11-20');
  assert.equal(f('31 feb').motivo, 'fecha-ambigua');
});

test('USD se conserva sin convertir; la categoría sólo se reconoce por su nombre', () => {
  const r = leer('20 usd netflix amex');
  assert.equal(r.pedido.moneda, 'USD');
  assert.equal(r.pedido.importe, '20.00');
  assert.equal(leer('300 gasolina amex').pedido.categoria, 'gasto.gasolina');
  assert.equal(leer('300 tanque lleno amex').pedido.categoria, '', 'sin nombre de categoría no se infiere');
  assert.equal(leer('20 usd 30 mxn netflix amex').ok, false);
});

test('muy larga: la línea o el concepto que pasa el tope no se leen a medias', () => {
  assert.equal(leer(`50 ${'x'.repeat(210)} amex`).motivo, 'muy-larga');
  assert.equal(leer(`50 ${'tacos '.repeat(15)}amex`).motivo, 'muy-larga', 'concepto de más de 80 caracteres');
  assert.deepEqual(leerLineas(Array.from({ length: MAXIMO_DE_LINEAS + 1 }, () => '50 café efectivo').join('\n'), ctx).map((l) => l.motivo), ['muy-larga']);
});

test('varias líneas, varios gastos; las vacías se saltan y cada una trae su texto', () => {
  const r = leerLineas('230 tacos amex\n\n  80 café efectivo  \n1.250 súper', ctx);
  assert.deepEqual(r.map((l) => [l.texto, l.ok]), [['230 tacos amex', true], ['80 café efectivo', true], ['1.250 súper', false]]);
  assert.deepEqual(leerLineas('   \n', ctx), []);
});

test('todo motivo del lector está en el catálogo cerrado con su glosa; el registro de «Por revisar» sólo admite ese catálogo', () => {
  const vistos = new Set();
  for (const t of ['tacos', '1.250 x', '1 2 amex', '5 x visa', '5 x sint', '5 ayer hoy amex', '5 15 dic amex', `5 ${'x'.repeat(210)}`]) for (const m of leer(t).motivos ?? []) vistos.add(m);
  for (const m of vistos) assert.ok(Object.hasOwn(MOTIVOS_DE_LINEA, m), m);
  const e = { id: 1, tipo: 'linea', texto: '1.250 súper', motivos: ['importe-ambiguo'], parcial: { concepto: 'súper' }, autor: 'titular:mac', capturado_en: '2026-12-03T10:00:00.000Z' };
  assert.equal(validarRegistroLineas({ formato: 1, eventos: [e] }), true);
  assert.equal(validarRegistroLineas({ formato: 1, eventos: [{ ...e, motivos: ['inventado'] }] }), false);
  assert.equal(validarRegistroLineas({ formato: 1, eventos: [e, { id: 2, tipo: 'descarte', retira: 1, autor: 'titular:mac', capturado_en: e.capturado_en }, { id: 3, tipo: 'descarte', retira: 1, autor: 'titular:mac', capturado_en: e.capturado_en }] }), false, 'una línea se cierra una vez');
  assert.equal(validarApodos({ formato: 1, apodos: { nu: 'cuenta|Débito sintético' } }), true);
  assert.equal(validarApodos({ formato: 1, apodos: { nu: 'efectivo' } }), false);
});
