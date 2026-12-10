// tanda: rapida
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { textosDeAviso, TEXTOS_AVISO, textoDeAvisoSeguro, esLunes } from './avisos.mjs';

const evento = (entidad, clase, dias) => ({ entidad, clase, dias, etiqueta: 'NOMBRE PRIVADO', monto: { centavos: 987654321 } });
test('aviso: límite, préstamo, prima y corte usan sólo cadenas cerradas', () => {
  const eventos = [evento('tarjeta', 'limite', 3), evento('prestamo', 'limite', 3), evento('seguro', 'necesario', 3), evento('tarjeta', 'corte', 0), evento('gasto_fijo', 'necesario', 3)];
  const textos = textosDeAviso({ agenda: { eventos, sin_fecha: [] } }, { dias: 3 });
  assert.equal(textos.length, 4);
  for (const t of textos) {
    assert.ok(TEXTOS_AVISO.includes(t));
    assert.doesNotMatch(t, /\p{N}|NOMBRE|PRIVADO|\$|centavos/iu);
  }
  assert.equal(textosDeAviso({ agenda: { eventos: [evento('tarjeta', 'limite', 2)], sin_fecha: [] } }, { dias: 3 }).length, 0);
});
test('el catálogo exacto impide añadir nombres o cifras a la notificación', () => {
  assert.deepEqual(TEXTOS_AVISO, [
    'Pronto vence una tarjeta: abre el tablero', 'Hoy vence una tarjeta: abre el tablero',
    'Pronto vence un préstamo: abre el tablero', 'Hoy vence un préstamo: abre el tablero',
    'Pronto vence una prima de seguro: abre el tablero', 'Hoy vence una prima de seguro: abre el tablero',
    'Hoy corta una tarjeta: abre el tablero', 'Hay fechas sin confirmar: abre el tablero',
    'No se pudo revisar el calendario: abre el tablero',
    'Tu CFO tiene asuntos nuevos',
    'Tu CFO hizo algo por su cuenta: ábrelo en Tu semana',
    'Tu CFO dejó la junta de la semana: ábrela en Tu semana',
  ]);
  for (const t of TEXTOS_AVISO) assert.equal(textoDeAvisoSeguro(t), t);
  for (const t of ['BBVA', 'Amex', 'Santander', 'tarjeta 9', '$10', 'Hoy vence una tarjeta: abre el tablero 2']) {
    assert.throws(() => textoDeAvisoSeguro(t), /texto-no-admitido/);
  }
  assert.deepEqual(textosDeAviso(null), ['No se pudo revisar el calendario: abre el tablero']);
  assert.throws(() => textosDeAviso({}, { dias: 0 }), /anticipacion-invalida/);
});
test('plantilla: diario, sin corrida al instalar y sin datos del hogar', () => {
  const t = readFileSync(new URL('../../ops/com.finanzas-control.avisos.plist.plantilla', import.meta.url), 'utf8');
  assert.match(t, /StartCalendarInterval/);
  assert.match(t, /<key>RunAtLoad<\/key>\s*<false\/>/);
  assert.doesNotMatch(t, /KeepAlive|ledger|estado_cuenta|osascript/);
});
test('el punto de salida conserva el título fijo y valida el texto antes de llamar a osascript', () => {
  const fuente = readFileSync(new URL('../avisos.mjs', import.meta.url), 'utf8');
  assert.match(fuente, /with title "finco"/);
  assert.match(fuente, /execFileSync\('osascript', \['-e', '[^']+', textoDeAvisoSeguro\(texto\)\]/);
  assert.doesNotMatch(fuente, /execSync\(|display notification.*\$\{/);
});
// SPEC-finanzas§revision-semanal-RS6: el aviso semanal del CFO no lleva cifras, comercios ni fechas.
test('aviso semanal del CFO: texto fijo sin cifras, sólo si se pide, y los lunes', () => {
  const modelo = { agenda: { eventos: [evento('tarjeta', 'limite', 3)], sin_fecha: [] } };
  assert.ok(!textosDeAviso(modelo, { dias: 3 }).includes('Tu CFO tiene asuntos nuevos'));
  const con = textosDeAviso(modelo, { dias: 3, cfo: true });
  assert.deepEqual(con, ['Pronto vence una tarjeta: abre el tablero', 'Tu CFO tiene asuntos nuevos']);
  assert.deepEqual(textosDeAviso(null, { cfo: true }), ['No se pudo revisar el calendario: abre el tablero', 'Tu CFO tiene asuntos nuevos']);
  assert.doesNotMatch(TEXTOS_AVISO[9], /\p{N}|\$/u);
  assert.equal(esLunes('2026-10-05'), true);
  assert.equal(esLunes('2026-10-06'), false);
  assert.equal(esLunes('mañana'), false);
});
