// Intención: FIC-60 / linea-de-gasto: «Anota un gasto» gana «Escríbelo en una línea» y la franja «Por revisar».
// Hogar INVENTADO (una tarjeta «Amex» sintética). Se ejerce la puerta real (`manejar`), con la identidad de
// Pareja por el hogar, y se lee lo que quedó en disco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLedger, abrirLedgerLectura, migrate, insertEstado, insertTransacciones, reemplazarActividadProvisional, leerAserciones } from './ledger.mjs';
import { anotar, rutaDeLineas, rutaDeApodos } from './acciones/anotar.mjs';
import { composicionDelLedger } from './presupuesto-disco.mjs';
import { registroDeAnotacionesDelDb } from './casado-gastos-disco.mjs';
import { manejar } from './app-local/app.mjs';
import { RUTAS } from './app-local/contrato.mjs';
import { juzgarPermisoHogar } from './personas-hogar.mjs';
import { ARCHIVOS_RESTAURABLES } from './restauracion-disco.mjs';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const HOY = '2026-11-26';
const sha = (n) => String(n).repeat(64);
async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'fc-linea-'));
  const rutas = { db: join(dir, 'base_datos/ledger.sqlite'), taxonomia: join(RAIZ, 'taxonomy.json'),
    local: join(dir, 'local.json'), store: join(dir, 'store.json'), sesiones: join(dir, 'sesiones.jsonl') };
  const db = openLedger(rutas.db);
  try {
    migrate(db, join(RAIZ, 'db/migrations'));
    db.prepare('INSERT INTO tarjeta (etiqueta, institucion, sesion_id) VALUES (?,?,?)').run('Amex', 'banco-sint', 's');
    return await fn({ db, rutas, dir });
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
}
const pedir = (rutas, ruta, cuerpo = {}, { quien = 'pareja:telefono', modoDeLinea } = {}) => manejar({ metodo: 'POST', ruta, cuerpo,
  ctx: { rutas, hoy: HOY, quien, via: quien.endsWith(':mac') ? 'app-local' : 'hogar', modoDeLinea } });
const escribir = (rutas, texto, opciones) => pedir(rutas, RUTAS.anotarLinea, { texto }, opciones);
const ver = (rutas) => anotar.ver(rutas, { hoy: HOY });
const eventosDeLineas = (rutas) => JSON.parse(readFileSync(rutaDeLineas(rutas), 'utf8')).eventos;
function formulario(html, action, indice = 0) {
  const f = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].filter((m) => m[1] === action)[indice];
  assert.ok(f, `falta formulario ${action}`);
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v.replaceAll('&quot;', '"').replaceAll('&amp;', '&')]));
}
function compuesta(db, dir) {
  const c = composicionDelLedger(db, { raiz: dir, hoy: HOY, anotaciones: registroDeAnotacionesDelDb(db) });
  assert.equal(c.ok, true);
  return c.filas;
}
const fila = (extra = {}) => ({ fecha: HOY, descripcion: 'Compra sintética', monto_centavos: -23000, moneda: 'MXN', ...extra });

test('«230 tacos amex» queda como $230 · tacos · Amex · hoy, firmada por la sesión, y no toca el libro', () => fixture(async ({ db, rutas }) => {
  const aserciones = leerAserciones(db);
  const r = await escribir(rutas, '230 tacos amex');
  assert.equal(r.codigo, 200, r.cuerpo);
  assert.match(r.cuerpo, /\$230 · tacos · Amex · hoy/);
  assert.match(r.cuerpo, /Gasto anotado como provisional/);
  const [a] = ver(rutas).vigentes;
  assert.deepEqual([a.centavos, a.concepto, a.medio, a.etiqueta, a.fecha, a.moneda, a.autor, a.estado], [23000, 'tacos', 'tarjeta', 'Amex', HOY, 'MXN', 'pareja:telefono', 'cuenta']);
  assert.equal(existsSync(rutaDeLineas(rutas)), false, 'nada por revisar: no se escribe esa franja');
  assert.deepEqual(leerAserciones(db), aserciones);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transaccion').get().n, 0);
}));

test('«1.250 súper» queda en «Por revisar» diciendo qué falta, sin anotar ni contar', () => fixture(async ({ db, rutas, dir }) => {
  const r = await escribir(rutas, '1.250 súper');
  assert.equal(r.codigo, 200, r.cuerpo);
  assert.match(r.cuerpo, /El importe se puede leer de dos maneras/);
  assert.match(r.cuerpo, /No dice con qué pagaste/);
  assert.match(r.cuerpo, /1 línea quedó por revisar|Una línea quedó por revisar/);
  assert.equal(ver(rutas).vigentes.length, 0);
  assert.deepEqual(ver(rutas).porRevisar.map((l) => [l.texto, l.motivos, l.autor]), [['1.250 súper', ['importe-ambiguo', 'sin-medio'], 'pareja:telefono']]);
  assert.equal(compuesta(db, dir).length, 0, 'no cuenta');
  assert.equal(existsSync(join(dir, 'gastos-anotados.json')), false);
}));

test('Completar abre el formulario llenado; al guardar la anotación la línea queda resuelta; Descartar es un evento', () => fixture(async ({ rutas }) => {
  await escribir(rutas, '1.250 súper');
  await escribir(rutas, 'algo raro');
  const [primera, segunda] = ver(rutas).porRevisar.map((l) => l.id);
  const abrir = await pedir(rutas, RUTAS.anotarLineaCompletar, { id: String(primera) });
  assert.equal(abrir.codigo, 200, abrir.cuerpo);
  assert.match(abrir.cuerpo, /Completa lo que falta/);
  assert.match(abrir.cuerpo, /name="concepto" value="súper"/);
  assert.match(abrir.cuerpo, new RegExp(`name="linea" value="${primera}"`));
  const campos = formulario(abrir.cuerpo, RUTAS.anotarSimular); // sólo los ocultos: `op` y `linea`
  const sim = await pedir(rutas, RUTAS.anotarSimular, { ...campos, fecha: HOY, moneda: 'MXN', concepto: 'súper', categoria: '', importe: '1250', medio: 'tarjeta|Amex' });
  assert.match(sim.cuerpo, /Antes de anotar el gasto/);
  assert.equal(ver(rutas).vigentes.length, 0, 'revisar no escribe');
  const hecho = await pedir(rutas, RUTAS.anotarGuardar, formulario(sim.cuerpo, RUTAS.anotarGuardar));
  assert.equal(hecho.codigo, 200, hecho.cuerpo);
  const est = ver(rutas);
  assert.deepEqual(est.vigentes.map((a) => [a.centavos, a.concepto]), [[125000, 'súper']]);
  assert.deepEqual(est.porRevisar.map((l) => l.texto), ['algo raro']);
  assert.equal(eventosDeLineas(rutas).at(-1).tipo, 'resuelta');
  const des = await pedir(rutas, RUTAS.anotarLineaDescartar, { id: String(segunda) });
  assert.equal(des.codigo, 200, des.cuerpo);
  assert.equal(ver(rutas).porRevisar.length, 0);
  assert.deepEqual(eventosDeLineas(rutas).map((e) => e.tipo), ['linea', 'linea', 'resuelta', 'descarte']);
  assert.equal((await pedir(rutas, RUTAS.anotarLineaDescartar, { id: String(segunda) })).codigo, 409, 'una línea se cierra una vez');
}));

test('una línea que repite una anotación vigente no se guarda sola: va a «Por revisar» como posible duplicado', () => fixture(async ({ rutas }) => {
  await escribir(rutas, '230 tacos amex');
  const r = await escribir(rutas, '230 tacos amex');
  assert.match(r.cuerpo, /Ya hay una anotación igual/);
  assert.equal(ver(rutas).vigentes.length, 1);
  assert.deepEqual(ver(rutas).porRevisar[0].motivos, ['posible-duplicado']);
}));

test('varias líneas, varios gastos: se leen una a una contra lo ya guardado y las dudosas quedan aparte', () => fixture(async ({ rutas }) => {
  const r = await escribir(rutas, '230 tacos amex\n80 café efectivo ayer\n230 tacos amex\nsin importe amex');
  assert.equal(r.codigo, 200, r.cuerpo);
  assert.deepEqual(ver(rutas).vigentes.map((a) => [a.centavos, a.medio, a.fecha]), [[23000, 'tarjeta', HOY], [8000, 'efectivo', '2026-11-25']]);
  assert.match(r.cuerpo, /\$80 · café · Efectivo · ayer/);
  assert.deepEqual(ver(rutas).porRevisar.map((l) => [l.texto, l.motivos]), [['230 tacos amex', ['posible-duplicado']], ['sin importe amex', ['sin-importe']]]);
}));

test('modo «revisar»: una línea completa se muestra antes de guardar y no escribe; varias van a «Por revisar» listas', () => fixture(async ({ rutas }) => {
  const una = await escribir(rutas, '230 tacos amex', { modoDeLinea: 'revisar' });
  assert.match(una.cuerpo, /Antes de anotar el gasto/);
  assert.equal(ver(rutas).vigentes.length, 0);
  assert.equal(existsSync(rutaDeLineas(rutas)), false);
  assert.equal((await pedir(rutas, RUTAS.anotarGuardar, formulario(una.cuerpo, RUTAS.anotarGuardar))).codigo, 200);
  assert.equal(ver(rutas).vigentes.length, 1);
  const dos = await escribir(rutas, '10 agua efectivo\n20 pan efectivo', { modoDeLinea: 'revisar' });
  assert.equal(dos.codigo, 200, dos.cuerpo);
  assert.equal(ver(rutas).vigentes.length, 1);
  assert.deepEqual(ver(rutas).porRevisar.map((l) => l.motivos), [[], []]);
  assert.match(dos.cuerpo, /Se leyó completa; revísala antes de guardar/);
}));

test('retirar lo que anotó la línea es un toque y queda registrado', () => fixture(async ({ rutas }) => {
  const r = await escribir(rutas, '230 tacos amex');
  const quitada = await pedir(rutas, RUTAS.anotarLineaRetirar, formulario(r.cuerpo, RUTAS.anotarLineaRetirar));
  assert.equal(quitada.codigo, 200, quitada.cuerpo);
  assert.equal(ver(rutas).vigentes.length, 0);
  assert.deepEqual(ver(rutas).registro.eventos.map((e) => e.tipo), ['anotacion', 'retiro']);
  assert.equal((await pedir(rutas, RUTAS.anotarLineaRetirar, { id: '1' })).codigo, 409);
}));

test('la anotación de una línea casa con el CSV y el estado y cuenta una sola vez', () => fixture(async ({ db, rutas, dir }) => {
  await escribir(rutas, '230 tacos amex');
  assert.equal(compuesta(db, dir).length, 1);
  reemplazarActividadProvisional(db, { institucion: 'banco-sint', archivo: 'sintetico.csv', origen_sha256: sha(1), ingerido_en: '2026-11-26T12:00:00Z' }, [fila()]);
  assert.equal(ver(rutas).vigentes[0].estado, 'confirmada');
  assert.equal(compuesta(db, dir).length, 1);
  db.exec('BEGIN');
  const id = insertEstado(db, { institucion: 'banco-sint', periodo: '2026-11', archivo: 'sintetico.pdf', origen_sha256: sha(2), formato: 'pdf', ingerido_en: '2026-11-26T12:00:00Z' });
  insertTransacciones(db, id, [fila()], sha(2));
  db.exec('COMMIT');
  const filas = compuesta(db, dir);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].anotacion_confirmada.autor, 'pareja:telefono');
}));

test('un apodo del archivo local nombra un medio; un archivo de apodos ilegible niega la línea sin escribir', () => fixture(async ({ rutas }) => {
  writeFileSync(rutaDeApodos(rutas), JSON.stringify({ formato: 1, apodos: { platino: 'tarjeta|Amex' } }));
  const r = await escribir(rutas, '99 cine platino');
  assert.match(r.cuerpo, /\$99 · cine · Amex · hoy/);
  writeFileSync(rutaDeApodos(rutas), '{roto');
  const mala = await escribir(rutas, '99 cine amex');
  assert.equal(mala.codigo, 400);
  assert.match(mala.cuerpo, /archivo de apodos/);
  assert.equal(ver(rutas).vigentes.length, 1);
  assert.equal((await pedir(rutas, RUTAS.anotarLinea, { texto: '' })).codigo, 400);
}));

test('en la puerta del hogar leer es lectura y escribir es cotidiana; los archivos nuevos entran al punto de restauración', () => {
  const personas = (rol) => [{ login: 'pareja@ejemplo.invalid', persona: 'pareja', nombre: 'Persona sintética', rol }];
  const req = (ruta) => ({ login: 'pareja@ejemplo.invalid', metodo: 'POST', ruta, cuerpo: {} });
  for (const ruta of [RUTAS.anotarLinea, RUTAS.anotarLineaDescartar, RUTAS.anotarLineaRetirar]) {
    assert.equal(juzgarPermisoHogar(req(ruta), personas('lectura')).codigo, 403, ruta);
    assert.equal(juzgarPermisoHogar(req(ruta), personas('escritura')).ok, true, ruta);
  }
  assert.equal(juzgarPermisoHogar(req(RUTAS.anotarLineaCompletar), personas('lectura')).ok, true);
  assert.ok(ARCHIVOS_RESTAURABLES.includes('lineas-por-revisar.json') && ARCHIVOS_RESTAURABLES.includes('apodos-medios.json'));
});
