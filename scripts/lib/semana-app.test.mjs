import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sembrarHogar, HOY } from '../../tests/fixtures/tablero-hogar/sembrar.mjs';
import { manejar } from './app-local/app.mjs';
import { semana } from './acciones/semana.mjs';
import { leer as leerRecurrentes, ver as verRecurrentes } from './acciones/recurrentes.mjs';
import { abrirLedgerLectura } from './ledger.mjs';
import { fileURLToPath } from "node:url";
const raiz = fileURLToPath(new URL('../../', import.meta.url));
async function hogar() {
  const dir = mkdtempSync(join(tmpdir(), 'fc-semana-app-'));
  // `raiz` (y las rutas de los stores) apuntan al temporal: ningún test lee el `data/` real.
  const rutas = { db: join(dir, 's.sqlite'), local: join(dir, 'local.json'), store: join(dir, 'store.json'), sesion: join(dir, 'sesion.json'), taxonomia: join(raiz, 'taxonomy.json'), raiz: dir, etiquetas: join(dir, 'etiquetas.json'), recurrentes: join(dir, 'recurrentes.json') };
  await sembrarHogar(rutas.db, { raiz });
  return rutas;
}
const tokenDe = (html) => /name="token" value="([0-9a-f]{64})"/.exec(html)?.[1];
test('semana en la app: leer no escribe, simular y guardar atan la recomendación; pendiente se recuerda', async () => {
  const rutas = await hogar();
  const ctx = { rutas, hoy: HOY, apagar() {} };
  const pedir = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, ctx });
  const antes = readFileSync(rutas.db);
  const vista = await pedir('GET', '/semana');
  assert.equal(vista.codigo, 200);
  assert.match(vista.cuerpo, /Tu semana/);
  assert.match(vista.cuerpo, /Primera revisión/);
  assert.deepEqual(readFileSync(rutas.db), antes);
  const cuerpo = { respuesta: 'despues', porque: 'Busco el export' };
  const sim = await pedir('POST', '/semana/simular', cuerpo);
  assert.equal(sim.codigo, 200);
  assert.ok(tokenDe(sim.cuerpo));
  assert.deepEqual(readFileSync(rutas.db), antes);
  const mala = await pedir('POST', '/semana/guardar', { ...cuerpo, token: 'a'.repeat(64) });
  assert.equal(mala.codigo, 409);
  assert.deepEqual(readFileSync(rutas.db), antes);
  const guardada = await pedir('POST', '/semana/guardar', { ...cuerpo, token: tokenDe(sim.cuerpo) });
  assert.equal(guardada.codigo, 200);
  assert.match(guardada.cuerpo, /Busco el export/);
  const db = abrirLedgerLectura(rutas.db);
  assert.equal(db.prepare('SELECT count(*) n FROM decision').get().n, 1);
  const revision = db.prepare('SELECT id FROM revision_semanal').get().id;
  db.close();
  ctx.hoy = '2026-10-10';
  const siguiente = await pedir('GET', '/semana');
  assert.match(siguiente.cuerpo, /Pendiente/);
  const p = { revision: String(revision), respuesta: 'hecho', porque: 'Ya lo revisé' };
  const s = await pedir('POST', '/semana/simular', p);
  const fin = await pedir('POST', '/semana/guardar', { ...p, token: tokenDe(s.cuerpo) });
  assert.equal(fin.codigo, 200);
  assert.doesNotMatch(fin.cuerpo, /data-pendiente=/);
});
test('acto: rechazo sin respuesta válida y token cambia con el libro', async () => {
  const rutas = await hogar();
  const est = semana.ver(rutas, { hoy: HOY });
  assert.equal(est.ok, true);
  assert.equal(semana.simular(est, { respuesta: 'si', porque: 'x' }).ok, false);
  assert.equal(semana.simular(est, { revision: 99, respuesta: 'no', porque: 'x' }).ok, false);
});
// D6=b (SPEC-app-local§suscripciones, recibo 0398): «Tu semana» recomienda la suscripción que
// volvió a cobrar SÓLO con el estado derivado `cancelar-sigue-cobrando`, con el conteo como
// evidencia y jamás el comercio; sin decisiones, la recomendación no sale.
test('D6=b: la suscripción cancelada que volvió a cobrar sale sólo con su estado derivado', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fc-semana-sus-'));
  const rutas = { db: join(dir, 's.sqlite'), local: join(dir, 'local.json'), store: join(dir, 'store.json'), sesion: join(dir, 'sesion.json'), taxonomia: join(raiz, 'taxonomy.json'), raiz: dir, etiquetas: join(dir, 'etiquetas.json'), recurrentes: join(dir, 'recurrentes.json') };
  await sembrarHogar(rutas.db, { raiz, variante: 'categorias' });
  const hoy = '2026-10-23'; // sin vencimiento a ≤14 días ni quincena rebasada: la regla 2 es alcanzable
  const sin = semana.ver(rutas, { hoy });
  assert.equal(sin.ok, true);
  assert.equal(sin.recomendacion.id, 'cargar-export', 'sin decisiones no hay estado derivado: no sale');
  const est = leerRecurrentes(rutas, { hoy });
  assert.equal(est.ok, true);
  const sus = verRecurrentes(est).items.find((i) => i.categoria === 'gasto.suscripciones');
  assert.ok(sus && sus.cobros.length >= 3, 'el fixture trae un recurrente sintético con racha');
  writeFileSync(rutas.recurrentes, `${JSON.stringify({ version: 1, decisiones: [{ ancla: sus.cobros.at(-3).linea_hash, decision: 'cancelar', fecha: '2026-08-15' }] })}\n`);
  const con = semana.ver(rutas, { hoy });
  assert.equal(con.ok, true);
  assert.equal(con.recomendacion.id, 'suscripcion-sigue-cobrando');
  assert.deepEqual(con.recomendacion.evidencia, [{ estado: 'cancelar-sigue-cobrando', n: 1 }]);
  const vista = await manejar({ metodo: 'GET', ruta: '/semana', cuerpo: {}, ctx: { rutas, hoy, apagar() {} } });
  assert.equal(vista.codigo, 200);
  assert.match(vista.cuerpo, /volvió a cobrar/);
  assert.match(vista.cuerpo, /Una suscripción cancelada volvió a cobrar después del ciclo de gracia/);
  assert.match(vista.cuerpo, /href="\/suscripciones"/);
  assert.doesNotMatch(vista.cuerpo, /netflix/i, 'el comercio no sale de /suscripciones');
});

test('FIC-100: con las fechas de tarjetas sin confirmar, Tu semana lleva al paso «Confirmar un dato» con un enlace que existe', async () => {
  const rutas = await hogar();
  const est = semana.ver(rutas, { hoy: HOY, raiz: rutas.raiz, bitacora: join(rutas.raiz, 'bitacora'), ahora: new Date(`${HOY}T12:00:00Z`) });
  assert.equal(est.ok, true);
  est.foto.agenda.compuerta.estado = 'no-confiable';
  const { paginaSemana } = await import('./app-local/pantallas/semana.mjs');
  const html = paginaSemana({ version: 1, pagina: 'semana', huecos: [], acuse: null, semana: est });
  assert.ok(html.includes('href="/registro#confirmar-un-dato"'), 'el enlace dice la ruta, no la plantilla sin evaluar');
  assert.doesNotMatch(html, /\$\{|Los Huecos/);
});
