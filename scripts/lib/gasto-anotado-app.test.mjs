import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anotar, leerAnotaciones, rutaDeAnotaciones } from './acciones/anotar.mjs';
import { anotacionesDelLibro } from './gasto-anotado-disco.mjs';
import { abrirLedgerLectura, openLedger, leerAserciones } from './ledger.mjs';
import { composicionDelLedger } from './presupuesto-disco.mjs';
import { leerModeloPagos } from './pagos-disco.mjs';
import { manejar } from './app-local/app.mjs';
import { RUTAS, validarEstado } from './app-local/contrato.mjs';
import { juzgarPermisoHogar } from './personas-hogar.mjs';
import { crearPunto, verificarPunto, ARCHIVOS_RESTAURABLES } from './restauracion-disco.mjs';
import { restaurarParaVersion } from './version-restaurar.mjs';
import { sembrarSaldoHoy } from '../../tests/fixtures/saldo-hoy/sembrar.mjs';
import { pedidoSinteticoGasto } from '../../tests/fixtures/gasto-anotado/pedido.mjs';

// Los nombres de pantalla salen de la lista del hogar y del libro de esta copia (`nombre-de-persona.mjs`): esta prueba
// afirma las palabras neutras, así que apunta ambas a un lugar vacío y no lee los de quien la corre.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);
process.env.FC_DB = join(tmpdir(), "sin-libro-" + process.pid, "l.sqlite");
const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const HOY = '2026-10-06';
async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'gasto-anotado-'));
  try { return await fn({ dir, rutas: await sembrarSaldoHoy(dir, RAIZ) }); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
const leer = (rutas) => anotar.ver(rutas, { hoy: HOY });
const guardar = (rutas, pedido, opciones = {}) => {
  const plan = anotar.simular(leer(rutas), pedido);
  assert.equal(plan.ok, true, JSON.stringify(plan));
  return { plan, r: anotar.aplicar(plan, { token: plan.token, ...opciones }) };
};
/** Lo que el seguimiento provisional suma en octubre, por cubeta, y cuántas filas provisionales lleva. */
function octubre(rutas, dir) {
  const db = abrirLedgerLectura(rutas.db);
  try {
    const g = composicionDelLedger(db, { raiz: dir, hoy: HOY, anotaciones: anotacionesDelLibro(rutas.db) });
    assert.equal(g.ok, true);
    const m = g.porMes['2026-10'];
    return { sin: m['sin-categoria'], porCategoria: m.porCategoria, n_provisional: m.n_provisional, n: m.n };
  } finally { db.close(); }
}
/** El gasto por mes con que se arma el plan (`ModeloPagos`): la MISMA apertura del armado único. */
const gastoDelPlan = (rutas) => {
  const l = leerModeloPagos({ dbPath: rutas.db, hoy: HOY, categorizacion: { localPath: rutas.local, storePath: rutas.store }, extra: (_db, insumos) => ({ insumos }) });
  assert.equal(l.ok, true, JSON.stringify(l.errores ?? l.motivo));
  return l.insumos.presupuesto.gasto_por_mes;
};
const pedir = (rutas, metodo, ruta, cuerpo = {}, quien = 'pareja:telefono') => manejar({ metodo, ruta, cuerpo, ctx: { rutas, hoy: HOY, quien, via: quien.endsWith(':mac') ? 'app-local' : 'hogar' } });
function formulario(html, action, indice = 0, op = null) {
  const f = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].filter((m) => m[1] === action && (!op || m[2].includes(`name="op" value="${op}"`)))[indice];
  assert.ok(f, `falta formulario ${action}`);
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v.replaceAll('&quot;', '"').replaceAll('&amp;', '&')]));
}

test('I8 anotar no toca el libro: bytes, aserciones (E1/E2/E3) y transacciones idénticos; registro 0600, autor de la sesión, replay negado', () => fixture(async ({ rutas }) => {
  const antes = readFileSync(rutas.db);
  const db = abrirLedgerLectura(rutas.db);
  const asercionesAntes = leerAserciones(db);
  const transacciones = db.prepare('SELECT COUNT(*) AS n FROM transaccion').get().n;
  db.close();
  const ruta = rutaDeAnotaciones(rutas);
  assert.equal(ruta, join(rutas.db, '..', '..', 'gastos-anotados.json'));
  const plan = anotar.simular(leer(rutas), pedidoSinteticoGasto());
  assert.equal(plan.ok, true);
  assert.equal(plan.anotacion.estado, 'cuenta');
  assert.equal(existsSync(ruta), false, 'revisar no escribe');
  assert.equal(anotar.aplicar(plan, { token: 'otro' }).motivo, 'simulacion-caducada');
  const r = anotar.aplicar(plan, { token: plan.token, quien: 'pareja:telefono', via: 'hogar' });
  assert.equal(r.ok, true);
  assert.equal(r.evento.autor, 'pareja:telefono');
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.deepEqual(readFileSync(rutas.db), antes);
  const despues = abrirLedgerLectura(rutas.db);
  try {
    assert.deepEqual(leerAserciones(despues), asercionesAntes);
    assert.equal(despues.prepare('SELECT COUNT(*) AS n FROM transaccion').get().n, transacciones);
  } finally { despues.close(); }
  assert.equal(anotar.aplicar(plan, { token: plan.token }).motivo, 'simulacion-caducada', 'el mismo plan dos veces no anota dos veces');
  assert.equal(leer(rutas).registro.eventos.length, 1);
}));

test('I8 seguimiento: cuenta UNA vez sin categoría; lo cubierto por la actividad, el efectivo y otra moneda no se suman; retirar vuelve al inicio', () => fixture(async ({ dir, rutas }) => {
  const base = octubre(rutas, dir);
  const { r } = guardar(rutas, pedidoSinteticoGasto({ concepto: 'uber sintético' }));
  assert.equal(r.ok, true);
  const uno = octubre(rutas, dir);
  assert.equal(uno.sin - base.sin, 32000, 'sin categoría conserva su hueco: ninguna regla lee tu concepto');
  assert.equal(uno.n_provisional - base.n_provisional, 1);
  for (const p of [{ medio: 'tarjeta|Alfa sint', fecha: '2026-10-03' }, { medio: 'efectivo', importe: '50' }, { medio: 'tarjeta|Beta sint', moneda: 'USD', importe: '7' }]) {
    const { plan, r: x } = guardar(rutas, pedidoSinteticoGasto(p));
    assert.equal(x.ok, true);
    assert.notEqual(plan.anotacion.estado, 'cuenta', JSON.stringify(p));
  }
  assert.deepEqual(octubre(rutas, dir), uno);
  const alfa = guardar(rutas, pedidoSinteticoGasto({ medio: 'cuenta|Débito sintético', fecha: '2026-10-06', categoria: 'gasto.educacion', importe: '10' }));
  assert.equal(alfa.plan.anotacion.estado, 'cuenta', 'I9: sin compra candidata, sí cuenta; la fecha sola no confirma');
  assert.equal(octubre(rutas, dir).porCategoria['gasto.educacion'] - (base.porCategoria['gasto.educacion'] ?? 0), 1000);
  const primera = leer(rutas).vigentes.find((a) => a.concepto === 'uber sintético');
  const retiro = anotar.simular(leer(rutas), { op: 'retirar', id: String(primera.id) });
  assert.equal(anotar.aplicar(retiro, { token: retiro.token }).ok, true);
  assert.equal(octubre(rutas, dir).sin, base.sin);
  assert.equal(anotar.simular(leer(rutas), { op: 'retirar', id: String(primera.id) }).motivo, 'no-vigente');
  assert.equal(leer(rutas).registro.eventos.length, 6, 'retirar es otro evento: nada se borra');
}));

test('I9 una carpeta compartida por dos medios no certifica la anotación; sin identidad inequívoca se conserva sin sumar', () => fixture(async ({ dir, rutas }) => {
  const plan = () => gastoDelPlan(rutas)['2026-10']['sin-categoria'];
  const antes = plan();
  assert.equal(guardar(rutas, pedidoSinteticoGasto()).r.ok, true);
  assert.equal(plan() - antes, 32000);
  const db = openLedger(rutas.db);
  try {
    db.prepare("UPDATE tarjeta SET institucion='bbva' WHERE etiqueta='Beta sint'").run();
  } finally { db.close(); }
  assert.equal(leer(rutas).vigentes[0].estado, 'sin-carpeta');
  assert.equal(plan(), antes);
  assert.equal(leer(rutas).vigentes.length, 1);
}));

test('I8 captura duplicada y dos personas: la misma compra pide un «sí, es otra»; con él se guardan las dos', () => fixture(async ({ dir, rutas }) => {
  assert.equal(guardar(rutas, pedidoSinteticoGasto(), { quien: 'titular:mac' }).r.ok, true);
  const base = octubre(rutas, dir);
  const { plan, r } = guardar(rutas, pedidoSinteticoGasto(), { quien: 'pareja:telefono', via: 'hogar' });
  assert.deepEqual(plan.duplicados, [1]);
  assert.equal(r.motivo, 'falta-segundo-si');
  assert.deepEqual(octubre(rutas, dir), base, 'sin confirmar no se suma dos veces');
  const otra = anotar.aplicar(plan, { token: plan.token, otra: true, quien: 'pareja:telefono', via: 'hogar' });
  assert.equal(otra.ok, true);
  assert.deepEqual(leer(rutas).vigentes.map((a) => a.autor), ['titular:mac', 'pareja:telefono']);
  assert.equal(octubre(rutas, dir).sin - base.sin, 32000);
}));

test('I8 cambio de medio: corregir sustituye; la tarjeta deja de sumar y el efectivo no se suma; la historia conserva ambas', () => fixture(async ({ dir, rutas }) => {
  const base = octubre(rutas, dir);
  assert.equal(guardar(rutas, pedidoSinteticoGasto()).r.ok, true);
  const { plan, r } = guardar(rutas, pedidoSinteticoGasto({ medio: 'efectivo', sustituye: '1' }));
  assert.deepEqual(plan.duplicados, []);
  assert.equal(r.ok, true);
  assert.deepEqual(leer(rutas).vigentes.map((a) => [a.id, a.medio, a.estado]), [[2, 'efectivo', 'efectivo']]);
  assert.deepEqual(octubre(rutas, dir), base);
  assert.equal(leer(rutas).registro.eventos.length, 2);
  assert.equal(anotar.simular(leer(rutas), pedidoSinteticoGasto({ sustituye: '1' })).motivo, 'no-vigente', 'no se corrige dos veces lo ya corregido');
  const cuenta = guardar(rutas, pedidoSinteticoGasto({ medio: 'cuenta|Débito sintético', sustituye: '2' }));
  assert.equal(cuenta.plan.anotacion.estado, 'cuenta');
  assert.equal(octubre(rutas, dir).sin - base.sin, 32000);
}));

test('I8 dos pestañas, base cambiada y registro corrupto niegan sin escribir; ilegible no se compone en silencio', () => fixture(async ({ dir, rutas }) => {
  const ruta = rutaDeAnotaciones(rutas);
  const a = anotar.simular(leer(rutas), pedidoSinteticoGasto());
  const b = anotar.simular(leer(rutas), pedidoSinteticoGasto({ importe: '1' }));
  assert.equal(anotar.aplicar(a, { token: a.token }).ok, true);
  assert.equal(anotar.aplicar(b, { token: b.token }).motivo, 'simulacion-caducada');
  const c = anotar.simular(leer(rutas), pedidoSinteticoGasto({ importe: '2' }));
  const db = openLedger(rutas.db);
  try { db.prepare("UPDATE tarjeta SET institucion='bbva' WHERE etiqueta='Beta sint'").run(); } finally { db.close(); }
  assert.equal(anotar.aplicar(c, { token: c.token }).motivo, 'simulacion-caducada');
  writeFileSync(ruta, '{roto');
  assert.equal(leer(rutas).motivo, 'anotaciones-ilegibles');
  assert.equal(anotar.aplicar(c, { token: c.token }).motivo, 'anotaciones-ilegibles');
  assert.equal(readFileSync(ruta, 'utf8'), '{roto');
  assert.throws(() => anotacionesDelLibro(rutas.db), /anotaciones-ilegibles/);
  assert.equal(gastoDelPlan(rutas), null, 'el plan no se arma «sin ellas»: el gasto queda no medido');
}));

test('I8 recorrido de formularios: abrir, revisar, anotar, corregir y retirar; Pareja firma; la entrada vive en la portada y el CSV en Anota un gasto', () => fixture(async ({ rutas }) => {
  const abrir = await pedir(rutas, 'GET', RUTAS.anotar);
  assert.equal(abrir.codigo, 200, abrir.cuerpo);
  assert.match(abrir.cuerpo, /Anota un gasto/);
  assert.match(abrir.cuerpo, /<option value="efectivo">Efectivo<\/option>/);
  assert.match(abrir.cuerpo, /Cargar actividad desde CSV/);
  const sim = await pedir(rutas, 'POST', RUTAS.anotarSimular, { op: 'anotar', ...pedidoSinteticoGasto() });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /Antes de anotar el gasto/);
  assert.match(sim.cuerpo, /Cuenta una vez en tu seguimiento provisional/);
  assert.equal(existsSync(rutaDeAnotaciones(rutas)), false);
  const form = formulario(sim.cuerpo, RUTAS.anotarGuardar);
  const hecho = await pedir(rutas, 'POST', RUTAS.anotarGuardar, form);
  assert.equal(hecho.codigo, 200, hecho.cuerpo);
  assert.match(hecho.cuerpo, /anotado por Pareja/);
  assert.doesNotMatch(hecho.cuerpo, /pareja:telefono|titular:mac/);
  assert.equal((await pedir(rutas, 'POST', RUTAS.anotarGuardar, form)).codigo, 409);
  const dup = await pedir(rutas, 'POST', RUTAS.anotarSimular, { op: 'anotar', ...pedidoSinteticoGasto() }, 'titular:mac');
  assert.match(dup.cuerpo, /Ya hay una anotación igual/);
  assert.match(dup.cuerpo, /name="otra" value="si"/);
  assert.equal((await pedir(rutas, 'POST', RUTAS.anotarGuardar, formulario(dup.cuerpo, RUTAS.anotarGuardar), 'titular:mac')).codigo, 409);
  const corregir = await pedir(rutas, 'POST', RUTAS.anotar, formulario(hecho.cuerpo, RUTAS.anotar));
  assert.match(corregir.cuerpo, /Corrige la anotación/);
  assert.match(corregir.cuerpo, /name="importe" value="320.00"/);
  assert.match(corregir.cuerpo, /name="sustituye" value="1"/);
  const quitar = await pedir(rutas, 'POST', RUTAS.anotarSimular, formulario(hecho.cuerpo, RUTAS.anotarSimular, 0, 'retirar'));
  assert.match(quitar.cuerpo, /Antes de retirarla/);
  const quitado = await pedir(rutas, 'POST', RUTAS.anotarGuardar, formulario(quitar.cuerpo, RUTAS.anotarGuardar));
  assert.equal(quitado.codigo, 200, quitado.cuerpo);
  assert.match(quitado.cuerpo, /Todavía no hay gastos anotados/);
  assert.equal((await pedir(rutas, 'POST', RUTAS.anotar, { corregir: '1' })).codigo, 409);
  // FIC-17 pieza 2: «Tu registro» es sólo la puesta a punto; anotar vive en la portada; el CSV (con la frescura de la actividad provisional) es la vía de Anota un gasto.
  const portada = await pedir(rutas, 'GET', RUTAS.portada, {}, 'titular:mac');
  assert.match(portada.cuerpo, new RegExp(`href="${RUTAS.anotar}"`));
  assert.equal(portada.cuerpo.includes('/salud'), false, 'Tus tareas ya no enlaza Salud');
  const salud = await pedir(rutas, 'GET', RUTAS.salud, {}, 'titular:mac');
  assert.equal(salud.codigo, 303);
  assert.ok(validarEstado({ version: 1, pagina: 'anotar', huecos: [], acuse: null, anotar: {} }).length);
}));

test('I8 permisos por ruta: lectura 403 al escribir, Pareja con escritura anota sin acceso al PDF', () => {
  const personas = (rol) => [{ login: 'pareja@ejemplo.invalid', persona: 'pareja', nombre: 'Persona sintética', rol }];
  for (const ruta of [RUTAS.anotarSimular, RUTAS.anotarGuardar]) {
    const req = { login: 'pareja@ejemplo.invalid', metodo: 'POST', ruta, cuerpo: {} };
    assert.equal(juzgarPermisoHogar(req, personas('lectura')).codigo, 403);
    assert.equal(juzgarPermisoHogar(req, personas('escritura')).ok, true);
  }
  assert.equal(juzgarPermisoHogar({ login: 'pareja@ejemplo.invalid', metodo: 'GET', ruta: RUTAS.anotar }, personas('lectura')).ok, true);
});

test('I8 restauración: el punto conserva las anotaciones con su autor; volver deshace las posteriores', () => fixture(async ({ dir, rutas }) => {
  assert.equal(guardar(rutas, pedidoSinteticoGasto(), { quien: 'pareja:telefono', via: 'hogar' }).r.ok, true);
  const punto = await crearPunto({ raizDatos: dir });
  assert.ok(ARCHIVOS_RESTAURABLES.includes('gastos-anotados.json'));
  assert.ok(verificarPunto({ raizDatos: dir, id: punto.id }).archivos.find((a) => a.ruta === 'gastos-anotados.json').sha256);
  const copia = join(dir, 'restauracion', punto.id, 'contenido/gastos-anotados.json');
  const ruta = rutaDeAnotaciones(rutas);
  assert.deepEqual(leerAnotaciones(copia), leerAnotaciones(ruta));
  assert.equal(guardar(rutas, pedidoSinteticoGasto({ importe: '5' })).r.ok, true);
  restaurarParaVersion(dir, punto.id);
  assert.deepEqual(leerAnotaciones(ruta), leerAnotaciones(copia));
  assert.deepEqual(leer(rutas).vigentes.map((a) => a.autor), ['pareja:telefono']);
}));
