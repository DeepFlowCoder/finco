import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLedger, migrate } from './ledger.mjs';
import { guardarRevision, responderDecision, leerHistoriaSemanal, validarRespuesta } from './revision-semanal-disco.mjs';
import { fileURLToPath } from "node:url";
const migraciones = fileURLToPath(new URL('../../db/migrations', import.meta.url));
test('bitácora: revisión durable, después pendiente, última respuesta prevalece', () => {
  const db = openLedger(join(mkdtempSync(join(tmpdir(), 'fc-semana-')), 's.sqlite'));
  try {
    migrate(db, migraciones);
    const foto = { version: 1, hoy: '2026-11-01' };
    const id = guardarRevision(db, { foto, recomendacion: { id: 'cargar-export' }, huella: 'a'.repeat(64) });
    assert.equal(guardarRevision(db, { foto, recomendacion: { id: 'cargar-export' }, huella: 'a'.repeat(64) }), id);
    responderDecision(db, { revision: id, respuesta: 'despues', porque: 'Busco el export', fecha: '2026-11-01' });
    assert.equal(leerHistoriaSemanal(db, '2026-11-10').pendientes.length, 1);
    assert.equal(leerHistoriaSemanal(db, '2026-11-10').anterior.foto.hoy, foto.hoy);
    responderDecision(db, { revision: id, respuesta: 'hecho', porque: 'Ya lo cargué', fecha: '2026-11-10' });
    assert.equal(leerHistoriaSemanal(db, '2026-11-10').pendientes.length, 0);
    assert.equal(db.prepare('SELECT count(*) n FROM decision').get().n, 2);
    assert.throws(() => db.prepare('DELETE FROM decision').run(), /inmutable/);
    assert.throws(() => responderDecision(db, { revision: id, respuesta: 'otro', porque: 'x', fecha: '2026-11-10' }), /respuesta-invalida/);
    assert.equal(db.prepare('SELECT count(*) n FROM decision').get().n, 2);
    assert.equal(leerHistoriaSemanal(db, '2026-11-02').anterior, null);
  } finally { db.close(); }
});
test('una línea de por qué, respuesta cerrada y fecha real', () => {
  for (const porque of ['', '   ', 'dos\nlíneas', 'a'.repeat(281)]) assert.equal(validarRespuesta({ respuesta: 'no', porque, fecha: '2026-11-10' }).ok, false);
  assert.equal(validarRespuesta({ respuesta: 'no', porque: 'Cambio de plan', fecha: '2026-02-31' }).ok, false);
  assert.equal(validarRespuesta({ respuesta: 'no', porque: 'Cambio de plan', fecha: '2026-11-10' }).ok, true);
});
