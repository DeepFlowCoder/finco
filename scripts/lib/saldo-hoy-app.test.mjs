import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saldoHoy, basesDelLibro, leerSaldos } from './acciones/saldo-hoy.mjs';
import { openLedger, leerModeloMaterializado, datosDeResolucion } from './ledger.mjs';
import { leerModeloPagos } from './pagos-disco.mjs';
import { manejar } from './app-local/app.mjs';
import { RUTAS, validarEstado } from './app-local/contrato.mjs';
import { juzgarPermisoHogar } from './personas-hogar.mjs';
import { crearPunto, verificarPunto, ARCHIVOS_RESTAURABLES } from './restauracion-disco.mjs';
import { restaurarParaVersion } from './version-restaurar.mjs';
import { leerPendientesDatos } from './pendientes-datos-disco.mjs';
import { componerPuestaAPunto } from './puesta-a-punto.mjs';
import { sembrarSaldoHoy, pedidoSinteticoSaldo } from '../../tests/fixtures/saldo-hoy/sembrar.mjs';

// Los nombres de pantalla salen de la lista del hogar y del libro de esta copia (`nombre-de-persona.mjs`): esta prueba
// afirma las palabras neutras, así que apunta ambas a un lugar vacío y no lee los de quien la corre.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);
process.env.FC_DB = join(tmpdir(), "sin-libro-" + process.pid, "l.sqlite");
const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const HOY = '2026-10-06';
async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'saldo-hoy-'));
  try { return await fn({ dir, rutas: await sembrarSaldoHoy(dir, RAIZ) }); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
const leer = (rutas) => saldoHoy.ver(rutas, { hoy: HOY });
const pedir = (rutas, metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, ctx: { rutas, hoy: HOY, quien: 'pareja:telefono', via: 'hogar' } });
function formulario(html, action) {
  const f = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find((m) => m[1] === action);
  assert.ok(f, `falta formulario ${action}`);
  return Object.fromEntries([...f[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v.replaceAll('&quot;', '"').replaceAll('&amp;', '&')]));
}

test('I7 guardar no toca NINGUNA tabla del libro: saldo, marcas, resoluciones, actividad y presupuesto idénticos', () => fixture(async ({ rutas }) => {
  const antes = readFileSync(rutas.db);
  const modeloAntes = leerModeloPagos({ dbPath: rutas.db, hoy: HOY, asesor: false });
  assert.equal(modeloAntes.ok, true);
  const est = leer(rutas);
  assert.equal(est.ok, true);
  assert.equal(est.cuentas.find((c) => c.entidad === 'tarjeta' && c.etiqueta === 'Alfa sint').base.centavos, 900000);
  const plan = saldoHoy.simular(est, pedidoSinteticoSaldo());
  assert.equal(plan.ok, true);
  assert.equal(plan.puente.consumo_centavos, 180000);
  assert.equal(existsSync(rutas.saldosHoy), false);
  assert.equal(saldoHoy.aplicar(plan, { token: 'incorrecto' }).motivo, 'simulacion-caducada');
  assert.equal(existsSync(rutas.saldosHoy), false);
  const r = saldoHoy.aplicar(plan, { token: plan.token, quien: 'pareja:telefono', via: 'hogar' });
  assert.equal(r.ok, true);
  assert.equal(r.observacion.autor, 'pareja:telefono');
  assert.deepEqual(readFileSync(rutas.db), antes);
  assert.deepEqual(leerModeloPagos({ dbPath: rutas.db, hoy: HOY, asesor: false }), modeloAntes);
  assert.equal(statSync(rutas.saldosHoy).mode & 0o777, 0o600);
  assert.equal(saldoHoy.aplicar(plan, { token: plan.token }).motivo, 'simulacion-caducada');
  assert.equal(leer(rutas).registro.observaciones.length, 1);
}));

test('I7 base: homónimas no mezclan entidades; huella ajena, ambigüedad, backfill y MSI sin base se abstienen', () => fixture(async ({ rutas }) => {
  const db = openLedger(rutas.db);
  const tarjeta = { entidad: 'tarjeta', etiqueta: 'Homónima', institucion: 'bbva' };
  const cuenta = { entidad: 'cuenta', etiqueta: 'Homónima', institucion: 'banco-sint-debito' };
  try {
    const leerBases = (xs = [tarjeta, cuenta]) => basesDelLibro(db, xs);
    assert.equal(leerBases()[0].base.entidad, 'tarjeta');
    assert.equal(leerBases()[1].base.entidad, 'cuenta');
    assert.equal(leerBases([tarjeta, { ...tarjeta, etiqueta: 'Otra' }])[0].base, null);
    db.prepare("INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en) VALUES ('bbva', '2026-09', 'otro-sintetico.pdf', ?, 'pdf', '2026-10-01T00:00:00Z')").run('f'.repeat(64));
    assert.equal(leerBases()[0].base, null, 'dos estados vigentes del mismo periodo no eligen base por orden de filas');
    db.prepare("DELETE FROM estado_cuenta WHERE origen_sha256=?").run('f'.repeat(64));
    db.prepare("UPDATE asercion_saldo SET origen_sha256=? WHERE institucion='bbva' AND periodo='2026-09'").run('f'.repeat(64));
    assert.equal(leerBases()[0].base, null);
    db.prepare("UPDATE asercion_saldo SET origen_sha256=?, fuente='backfill' WHERE institucion='bbva' AND periodo='2026-09'").run('c'.repeat(64));
    assert.equal(leerBases()[0].base, null);
    db.prepare("UPDATE asercion_saldo SET fuente='documento', veredicto_tipo='descuadre-explicable' WHERE institucion='bbva' AND periodo='2026-09'").run();
    assert.equal(leerBases()[0].base, null);
    db.prepare("UPDATE asercion_saldo SET veredicto_tipo=NULL, institucion='amex', saldo_a_meses_centavos=NULL WHERE institucion='bbva'").run();
    db.prepare("UPDATE estado_cuenta SET institucion='amex' WHERE institucion='bbva'").run();
    assert.equal(leerBases([{ ...tarjeta, institucion: 'amex' }])[0].base, null);
  } finally { db.close(); }
}));

test('I7 dos pestañas y base cambiada dentro de WAL niegan el token sin escribir; JSON corrupto se conserva', () => fixture(async ({ rutas }) => {
  const est = leer(rutas);
  const plan = saldoHoy.simular(est, pedidoSinteticoSaldo());
  const db = openLedger(rutas.db);
  try {
    db.exec('PRAGMA journal_mode=WAL;');
    db.prepare("UPDATE asercion_saldo SET saldo_cierre_centavos=saldo_cierre_centavos+1 WHERE institucion='bbva'").run();
    assert.equal(saldoHoy.aplicar(plan, { token: plan.token }).motivo, 'simulacion-caducada');
  } finally { db.close(); }
  assert.equal(existsSync(rutas.saldosHoy), false);
  writeFileSync(rutas.saldosHoy, '{roto');
  assert.equal(readFileSync(rutas.saldosHoy, 'utf8'), '{roto');
  assert.equal(leer(rutas).motivo, 'saldo-ilegible');
  assert.equal(saldoHoy.aplicar(plan, { token: plan.token }).motivo, 'saldo-ilegible');
  assert.equal(readFileSync(rutas.saldosHoy, 'utf8'), '{roto');
}));

test('I7 recorrido real de formularios: confirmar, guardar, reiniciar y retomar; un solo pendiente por fecha', () => fixture(async ({ rutas }) => {
  assert.equal((await pedir(rutas, 'GET', RUTAS.saldoHoy)).codigo, 200);
  assert.equal(existsSync(rutas.saldosHoy), false);
  const abrir = await pedir(rutas, 'POST', RUTAS.saldoHoy, { entidad: 'tarjeta', etiqueta: 'Alfa sint' });
  assert.match(abrir.cuerpo, /¿Cuánto debes hoy en Alfa sint, según tu app\?/);
  const p = pedidoSinteticoSaldo({ tipo: 'desconocido' });
  const sim = await pedir(rutas, 'POST', RUTAS.saldoHoySimular, p);
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /Guardar observación en espera/);
  const form = formulario(sim.cuerpo, RUTAS.saldoHoyGuardar);
  const guardado = await pedir(rutas, 'POST', RUTAS.saldoHoyGuardar, form);
  assert.equal(guardado.codigo, 200);
  assert.match(guardado.cuerpo, /capturado por Pareja/);
  assert.doesNotMatch(guardado.cuerpo, /titular:mac|pareja:telefono/);
  assert.equal((await pedir(rutas, 'POST', RUTAS.saldoHoyGuardar, form)).codigo, 409);
  const pendientes = leerPendientesDatos(rutas, { hoy: HOY, mapa: null });
  const saldos = pendientes.lista.filter((p) => p.causa === 'saldo-hoy-en-espera');
  assert.equal(saldos.length, 1);
  const tarea = componerPuestaAPunto(pendientes, { participantes: [], hoy: HOY }).tareas.find((t) => t.via === 'saldo');
  assert.equal(tarea.n, 1);
  const vuelta = await pedir(rutas, 'POST', RUTAS.saldoHoy, { entidad: 'tarjeta', etiqueta: saldos[0].objeto.etiqueta, retomar_fecha: saldos[0].alcance });
  assert.equal(vuelta.codigo, 200);
  assert.match(vuelta.cuerpo, /name="saldo" value="10100.00"/);
  const resim = await pedir(rutas, 'POST', RUTAS.saldoHoySimular, pedidoSinteticoSaldo());
  assert.equal(resim.codigo, 200);
  const resuelto = await pedir(rutas, 'POST', RUTAS.saldoHoyGuardar, formulario(resim.cuerpo, RUTAS.saldoHoyGuardar));
  assert.equal(resuelto.codigo, 200);
  assert.match(resuelto.cuerpo, /Consumo estimado del periodo/);
  assert.equal(leer(rutas).registro.observaciones.length, 2);
  assert.equal(leerPendientesDatos(rutas, { hoy: HOY, mapa: null }).lista.filter((p) => p.causa === 'saldo-hoy-en-espera').length, 0);
  assert.ok(validarEstado({ version: 1, pagina: 'saldoHoy', huecos: [], acuse: null, saldo: {} }).length);
}));

test('I7 permisos explícitos por ruta: lectura 403 para escritura, Pareja escribe sin acceso al PDF', () => {
  const personas = (rol) => [{ login: 'pareja@ejemplo.invalid', persona: 'pareja', nombre: 'Persona sintética', rol }];
  for (const ruta of [RUTAS.saldoHoySimular, RUTAS.saldoHoyGuardar]) {
    const req = { login: 'pareja@ejemplo.invalid', metodo: 'POST', ruta, cuerpo: { rol: 'capitan' } };
    assert.equal(juzgarPermisoHogar(req, personas('lectura')).codigo, 403);
    assert.equal(juzgarPermisoHogar(req, personas('escritura')).ok, true);
  }
  assert.equal(juzgarPermisoHogar({ login: 'pareja@ejemplo.invalid', metodo: 'GET', ruta: RUTAS.recorte }, personas('escritura')).codigo, 403);
});

test('I7 punto de restauración conserva observación y procedencia, fuera del modelo', () => fixture(async ({ dir, rutas }) => {
  const plan = saldoHoy.simular(leer(rutas), pedidoSinteticoSaldo({ moneda: 'USD' }));
  assert.equal(saldoHoy.aplicar(plan, { token: plan.token }).ok, true);
  const punto = await crearPunto({ raizDatos: dir });
  const manifiesto = verificarPunto({ raizDatos: dir, id: punto.id });
  assert.ok(ARCHIVOS_RESTAURABLES.includes('saldos-hoy.json'));
  assert.ok(manifiesto.archivos.find((a) => a.ruta === 'saldos-hoy.json').sha256);
  const copia = join(dir, 'restauracion', punto.id, 'contenido/saldos-hoy.json');
  assert.deepEqual(leerSaldos(copia), leerSaldos(rutas.saldosHoy));
  const otra = saldoHoy.simular(leer(rutas), pedidoSinteticoSaldo());
  assert.equal(saldoHoy.aplicar(otra, { token: otra.token }).ok, true);
  assert.equal(leer(rutas).registro.observaciones.length, 2);
  restaurarParaVersion(dir, punto.id);
  assert.deepEqual(leerSaldos(rutas.saldosHoy), leerSaldos(copia));
  const db = openLedger(rutas.db);
  try {
    assert.equal(datosDeResolucion(db).observaciones.length, 0);
    assert.equal(leerModeloMaterializado(db).tarjeta[0].saldo_centavos, 900000);
  } finally { db.close(); }
}));

test('PP6 puerta simple: tres tipos visibles en palabras y dos plegados; el comparable marcado de entrada', () => fixture(async ({ rutas }) => {
  const radiosDeTipo = (html) => [...html.matchAll(/<input type="radio" name="tipo" value="([^"]+)"( checked)?>/g)].map((m) => ({ tipo: m[1], marcado: Boolean(m[2]) }));
  const abrir = await pedir(rutas, 'POST', RUTAS.saldoHoy, { entidad: 'tarjeta', etiqueta: 'Alfa sint' });
  assert.match(abrir.cuerpo, /¿Qué número de la app es\?/);
  for (const nombre of ['Lo que debo en total', 'Lo que pago para no generar intereses', 'No sé cuál es']) assert.match(abrir.cuerpo, new RegExp(nombre));
  const [visiblesT, plegadosT] = abrir.cuerpo.split('<details class="sh-tipos">');
  assert.deepEqual(radiosDeTipo(visiblesT).map((r) => r.tipo), ['deuda-total', 'pngi', 'desconocido']);
  assert.deepEqual(radiosDeTipo(plegadosT).map((r) => r.tipo), ['saldo-contable', 'disponible']);
  assert.deepEqual(radiosDeTipo(abrir.cuerpo).filter((r) => r.marcado).map((r) => r.tipo), ['deuda-total']);
  const debito = await pedir(rutas, 'POST', RUTAS.saldoHoy, { entidad: 'cuenta', etiqueta: 'Débito sintético' });
  assert.match(debito.cuerpo, /¿Cuánto hay hoy en Débito sintético, según tu app\?/);
  const [visiblesD, plegadosD] = debito.cuerpo.split('<details class="sh-tipos">');
  assert.deepEqual(radiosDeTipo(visiblesD).map((r) => r.tipo), ['saldo-contable', 'disponible', 'desconocido']);
  assert.deepEqual(radiosDeTipo(plegadosD).map((r) => r.tipo), ['deuda-total', 'pngi']);
  assert.deepEqual(radiosDeTipo(debito.cuerpo).filter((r) => r.marcado).map((r) => r.tipo), ['saldo-contable']);
}));

test('PP6 igual por byte al acto de I7: la puerta guarda exactamente la observación del juez', () => fixture(async ({ rutas }) => {
  const pedido = pedidoSinteticoSaldo();
  const directo = saldoHoy.simular(leer(rutas), pedido);
  assert.equal(directo.ok, true);
  const sim = await pedir(rutas, 'POST', RUTAS.saldoHoySimular, pedido);
  assert.equal(sim.codigo, 200, sim.cuerpo);
  const guardado = await pedir(rutas, 'POST', RUTAS.saldoHoyGuardar, formulario(sim.cuerpo, RUTAS.saldoHoyGuardar));
  assert.equal(guardado.codigo, 200, guardado.cuerpo);
  const [guardada] = leer(rutas).registro.observaciones;
  const { id, autor, capturado_en, ...hecho } = guardada;
  assert.equal(id, 1);
  assert.deepEqual(hecho, directo.observacion, 'los bytes guardados por la puerta son los del acto de I7');
}));

test('PP6 sin corte: la misma espera del acto (sin-corte), dentro y fuera de la puerta', () => fixture(async ({ rutas }) => {
  const db = openLedger(rutas.db);
  try { db.prepare("DELETE FROM asercion_saldo WHERE institucion='santander/Beta'").run(); } finally { db.close(); }
  const pedido = pedidoSinteticoSaldo({ etiqueta: 'Beta sint' });
  const directo = saldoHoy.simular(leer(rutas), pedido);
  assert.equal(directo.ok, true);
  assert.deepEqual(directo.puente, { estado: 'en-espera', motivo: 'sin-corte', neto_centavos: null, consumo_centavos: null });
  const abrir = await pedir(rutas, 'POST', RUTAS.saldoHoy, { entidad: 'tarjeta', etiqueta: 'Beta sint' });
  assert.equal(abrir.codigo, 200);
  assert.match(abrir.cuerpo, /Falta un saldo de corte utilizable\. Puedes guardar la observación en espera\./);
  const sim = await pedir(rutas, 'POST', RUTAS.saldoHoySimular, pedido);
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /Guardar observación en espera/);
  assert.match(sim.cuerpo, /Falta un saldo de corte utilizable de esta cuenta\. La captura queda en espera\./);
  const guardado = await pedir(rutas, 'POST', RUTAS.saldoHoyGuardar, formulario(sim.cuerpo, RUTAS.saldoHoyGuardar));
  assert.equal(guardado.codigo, 200, guardado.cuerpo);
  const pendientes = leerPendientesDatos(rutas, { hoy: HOY, mapa: null });
  assert.equal(pendientes.lista.filter((p) => p.causa === 'saldo-hoy-en-espera').length, 1);
}));
