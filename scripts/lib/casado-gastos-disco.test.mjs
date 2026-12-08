import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLedger, abrirLedgerLectura, migrate, insertEstado, insertTransacciones, reemplazarActividadProvisional, borrarEstado } from './ledger.mjs';
import { anotar } from './acciones/anotar.mjs';
import { confirmarGastos } from './acciones/confirmar-gastos.mjs';
import { registroDeAnotacionesDelDb, leerCasado, sincronizarCasado } from './casado-gastos-disco.mjs';
import { composicionDelLedger } from './presupuesto-disco.mjs';
import { manejar } from './app-local/app.mjs';
import { RUTAS } from './app-local/contrato.mjs';
import { crearPunto } from './restauracion-disco.mjs';
import { restaurarParaVersion } from './version-restaurar.mjs';
import { datosDelLibro } from './pendientes-datos-disco.mjs';
import { componerPendientesDatos } from './pendientes-datos.mjs';
import { viaDePendiente } from './puesta-a-punto.mjs';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const HOY = '2026-11-26';
const sha = (n) => String(n).repeat(64);
const fila = (extra = {}) => ({ fecha: '2026-11-02', descripcion: 'Compra sintética', monto_centavos: -1000, moneda: 'MXN', ...extra });
async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'fc-i9-'));
  const rutas = { db: join(dir, 'base_datos/ledger.sqlite'), taxonomia: join(RAIZ, 'taxonomy.json'),
    local: join(dir, 'local.json'), store: join(dir, 'store.json'), sesiones: join(dir, 'sesiones.jsonl') };
  const db = openLedger(rutas.db);
  try {
    migrate(db, join(RAIZ, 'db/migrations'));
    db.prepare('INSERT INTO tarjeta (etiqueta, institucion, sesion_id) VALUES (?,?,?)').run('Norte sint', 'banco-sint', 's');
    return await fn({ db, rutas, dir });
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
}
const ver = (rutas) => anotar.ver(rutas, { hoy: HOY });
function anotarUna(rutas, extra = {}) {
  const p = anotar.simular(ver(rutas), { medio: 'tarjeta|Norte sint', fecha: '2026-11-02', importe: '10', moneda: 'MXN',
    categoria: 'gasto.educacion', concepto: 'Nota sintética', ...extra });
  assert.equal(p.ok, true);
  const r = anotar.aplicar(p, { token: p.token, otra: true, quien: 'pareja:telefono', via: 'hogar' });
  assert.equal(r.ok, true);
  return r;
}
function estado(db, n, filas) {
  db.exec('BEGIN');
  try {
    const id = insertEstado(db, { institucion: 'banco-sint', periodo: `2026-${String(n).padStart(2, '0')}`,
      archivo: 'sintetico.pdf', origen_sha256: sha(n), formato: 'pdf', ingerido_en: '2026-11-26T12:00:00Z' });
    insertTransacciones(db, id, filas, sha(n)); db.exec('COMMIT'); return id;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const csv = (db, n, filas) => reemplazarActividadProvisional(db, { institucion: 'banco-sint', archivo: 'sintetico.csv', origen_sha256: sha(n), ingerido_en: '2026-11-26T12:00:00Z' }, filas);
const casado = (db) => leerCasado(db, { registro: registroDeAnotacionesDelDb(db), hoy: HOY });
const numeroDeVinculos = (db) => db.prepare('SELECT COUNT(*) n FROM casado_gasto').get().n;
function compuesta(db, dir) {
  const c = composicionDelLedger(db, { raiz: dir, hoy: HOY, anotaciones: registroDeAnotacionesDelDb(db) });
  assert.equal(c.ok, true);
  return c.filas;
}
function resolver(rutas, op, p) {
  const plan = confirmarGastos.simular(ver(rutas), { op, izquierda: p.izquierda, derecha: p.derecha });
  assert.equal(plan.ok, true, plan.motivo);
  assert.equal(confirmarGastos.aplicar(plan, { token: plan.token, quien: 'pareja:telefono', via: 'hogar' }).ok, true);
  return plan;
}
test('I9 integración: anotación → CSV → estado cuentan UNA vez, conservan categoría/autor y evidencia; repetir casado es idempotente', () => fixture(({ db, rutas, dir }) => {
  anotarUna(rutas);
  assert.equal(compuesta(db, dir).length, 1);
  csv(db, 1, [fila({ fecha: '2026-11-03' })]);
  assert.equal(ver(rutas).vigentes[0].estado, 'confirmada');
  assert.equal(compuesta(db, dir).length, 1);
  const id = estado(db, 2, [fila({ fecha: '2026-11-04' })]);
  const filas = compuesta(db, dir);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].categoria, 'gasto.educacion');
  assert.equal(filas[0].anotacion_confirmada.autor, 'pareja:telefono');
  const n = numeroDeVinculos(db);
  assert.ok(n > 0);
  insertTransacciones(db, id, [fila({ fecha: '2026-11-04' })], sha(2));
  sincronizarCasado(db);
  assert.equal(numeroDeVinculos(db), n);
  const eventos = db.prepare('SELECT * FROM casado_gasto').all();
  assert.ok(eventos.every((e) => e.evidencia_izquierda && e.evidencia_derecha));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM asercion_saldo').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transaccion').get().n, 1);
  assert.equal(compuesta(db, dir).length, 1);
}));
test('I9 CSV: export parcial conserva lo anterior; reexport y reorden no duplican; dos importes repetidos conservan multiplicidad', () => fixture(({ db, dir }) => {
  csv(db, 1, [fila(), fila(), fila({ fecha: '2026-11-15', monto_centavos: -3000 })]);
  assert.equal(compuesta(db, dir).length, 3);
  csv(db, 2, [fila({ fecha: '2026-11-15', monto_centavos: -3000 }), fila(), fila()]);
  assert.equal(compuesta(db, dir).length, 3);
  csv(db, 3, [fila({ fecha: '2026-11-15', monto_centavos: -3000 })]);
  assert.equal(compuesta(db, dir).length, 3);
  const id = estado(db, 4, [fila(), fila()]);
  assert.equal(casado(db).vinculos.length, 0, 'repetidos requieren revisión; nunca se asignan por orden');
  assert.equal(compuesta(db, dir).length, 3, 'el estado cuenta y los CSV candidatos no se añaden');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM actividad_observada').get().n, 7, 'evidencia completa de las tres fotos');
  borrarEstado(db, id);
  assert.equal(compuesta(db, dir).length, 3, 'retirar el documento devuelve la provisional sin perderla');
}));
test('I9 retiro/reingesta y evidencia cambiada: vínculo conservado, totales iguales; un estado en espera o rechazado no borra nada', () => fixture(({ db, rutas, dir }) => {
  anotarUna(rutas);
  csv(db, 1, [fila()]);
  const id = estado(db, 2, [fila()]);
  const antes = numeroDeVinculos(db);
  borrarEstado(db, id);
  assert.equal(ver(rutas).vigentes[0].estado, 'confirmada', 'CSV sigue confirmando provisionalmente');
  assert.equal(compuesta(db, dir).length, 1);
  estado(db, 2, [fila()]);
  assert.equal(numeroDeVinculos(db), antes);
  assert.equal(compuesta(db, dir).length, 1);
  db.exec('BEGIN');
  const espera = insertEstado(db, { institucion: 'banco-sint', periodo: '2026-11', archivo: 'espera.pdf', origen_sha256: sha(3), formato: 'pdf', ingerido_en: '2026-11-26T12:00:00Z' });
  assert.ok(espera);
  db.exec('ROLLBACK');
  assert.equal(compuesta(db, dir).length, 1);
  assert.equal(numeroDeVinculos(db), antes);
}));
test('I9 ambigüedad: elegir uno, revertir, rechazar y reabrir; nunca altera el estado ni acepta un token viejo', () => fixture(({ db, rutas, dir }) => {
  anotarUna(rutas);
  estado(db, 1, [fila(), fila()]);
  const r = casado(db);
  assert.equal(r.candidatos.length, 2);
  const datos = datosDelLibro(db, rutas);
  assert.equal(datos.compras.length, 1, 'una anotación ambigua es UN pendiente, aunque haya dos candidatos');
  assert.doesNotMatch(JSON.stringify(datos.compras), /centavos|Nota sintética/);
  const pendientes = componerPendientesDatos({ porEntidad: { tarjeta: [{ etiqueta: 'Norte sint', institucion: 'banco-sint' }] }, participantes: [], datos });
  const compra = pendientes.lista.filter((p) => p.causa === 'compra-por-confirmar');
  assert.equal(compra.length, 1);
  assert.equal(viaDePendiente(compra[0]).via, 'anotar');
  const viejo = confirmarGastos.simular(ver(rutas), { op: 'vincular', ...r.candidatos[1] });
  const bytes = readFileSync(rutas.db);
  assert.equal(confirmarGastos.aplicar(viejo, { token: 'otro' }).motivo, 'simulacion-caducada');
  assert.deepEqual(readFileSync(rutas.db), bytes);
  resolver(rutas, 'vincular', r.candidatos[0]);
  assert.equal(confirmarGastos.aplicar(viejo, { token: viejo.token }).motivo, 'simulacion-caducada');
  assert.equal(compuesta(db, dir).length, 2);
  resolver(rutas, 'revertir', casado(db).vinculos[0]);
  assert.equal(ver(rutas).vigentes[0].estado, 'en-revision');
  for (const p of [...casado(db).candidatos]) {
    const vinculada = casado(db).vinculos.find((v) => v.izquierda === p.izquierda && v.derecha === p.derecha);
    if (vinculada) resolver(rutas, 'revertir', vinculada);
    resolver(rutas, 'distintos', p);
  }
  assert.equal(ver(rutas).vigentes[0].estado, 'cuenta');
  assert.equal(compuesta(db, dir).length, 3);
  resolver(rutas, 'revertir', casado(db).rechazados[0]);
  assert.equal(ver(rutas).vigentes[0].estado, 'en-revision');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transaccion').get().n, 2);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM casado_gasto WHERE autor='pareja:telefono'").get().n > 0);
}));
test('I9 V2: restaurar conserva evidencia CSV y vínculos, fuera del modelo; revierte las resoluciones posteriores', () => fixture(async ({ db, rutas, dir }) => {
  anotarUna(rutas);
  csv(db, 1, [fila()]);
  const antes = db.prepare('SELECT * FROM casado_gasto').all();
  const punto = await crearPunto({ raizDatos: dir });
  resolver(rutas, 'revertir', casado(db).vinculos[0]);
  assert.ok(numeroDeVinculos(db) > antes.length);
  restaurarParaVersion(dir, punto.id);
  const restaurado = abrirLedgerLectura(rutas.db);
  try {
    assert.deepEqual(restaurado.prepare('SELECT * FROM casado_gasto').all(), antes);
    assert.equal(restaurado.prepare('SELECT COUNT(*) n FROM actividad_observada').get().n, 1);
  } finally { restaurado.close(); }
}));
test('I9 HTTP: revisar, confirmar y reabrir por POST, sin identidad en URL ni acceso al PDF', () => fixture(async ({ db, rutas }) => {
  anotarUna(rutas);
  estado(db, 1, [fila(), fila()]);
  const pedir = (ruta, cuerpo = {}, metodo = 'POST') => manejar({ metodo, ruta, cuerpo, ctx: { rutas, hoy: HOY, quien: 'pareja:telefono', via: 'hogar' } });
  const p = casado(db).candidatos[0];
  const vista = await pedir(RUTAS.anotar, {}, 'GET');
  assert.equal(vista.codigo, 200);
  assert.match(vista.cuerpo, /Confirmar sin duplicar/);
  assert.doesNotMatch(vista.cuerpo, /href="[^\"]*(?:izquierda|derecha)=|src="\/recorte/);
  const sim = await pedir(RUTAS.anotarSimular, { op: 'vincular', ...p });
  assert.equal(sim.codigo, 200);
  assert.match(sim.cuerpo, /Antes de guardar la revisión/);
  const token = /name="token" value="([a-f0-9]{64})"/.exec(sim.cuerpo)?.[1];
  assert.ok(token);
  const guardado = await pedir(RUTAS.anotarGuardar, { op: 'vincular', ...p, token });
  assert.equal(guardado.codigo, 200);
  assert.match(guardado.cuerpo, /Revisión guardada/);
  assert.equal((await pedir(RUTAS.anotarGuardar, { op: 'vincular', ...p, token })).codigo, 409);
}));
