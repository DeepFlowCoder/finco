// I10: sólo fixtures; enlaces viejos, foco estable y permisos por método/ruta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { manejar } from './app-local/app.mjs';
import { RUTAS } from './app-local/contrato.mjs';
import { claseDeRuta } from './rutas-hogar.mjs';
import { permiteClase } from './personas-hogar.mjs';
import { sembrarSaldoHoy } from '../../tests/fixtures/saldo-hoy/sembrar.mjs';
import { fileURLToPath } from "node:url";
const raiz = fileURLToPath(new URL('../../', import.meta.url));
const formularios = (html) => [...html.matchAll(/<form method="post" action="\/registro">([^]*?)<\/form>/g)].map(([, f]) =>
  Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v])));

test('I10: el tablero abre el mismo pendiente por POST; GET no acepta su identidad', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i10-menus-'));
  try {
    const rutas = await sembrarSaldoHoy(dir, raiz);
    const ctx = { rutas, raiz: dir, bitacora: join(dir, 'asesor'), hoy: '2026-10-06', apagar() {} };
    const pedir = (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
    const antes = readFileSync(rutas.db);
    const tablero = await pedir('GET', RUTAS.tablero);
    assert.equal(tablero.codigo, 200);
    const fs = formularios(tablero.cuerpo);
    assert.ok(fs.length > 0);
    assert.doesNotMatch(tablero.cuerpo, /href="[^\"]*pendiente=/);
    for (const cuerpo of fs) {
      assert.match(cuerpo.pendiente, /^p-[a-f0-9]{64}$/);
      const reg = await pedir('POST', RUTAS.registro, cuerpo);
      assert.equal(reg.codigo, 200);
      assert.match(reg.cuerpo, /data-foco="sigue"/);
      assert.match(reg.cuerpo, /Aquí te quedaste/);
    }
    const get = await pedir('GET', RUTAS.registro, {}, fs[0]);
    assert.doesNotMatch(get.cuerpo, /data-foco=/);
    const caduco = await pedir('POST', RUTAS.registro, { de: 'todo', pendiente: 'p-' + 'f'.repeat(64) });
    assert.equal(caduco.codigo, 200);
    assert.match(caduco.cuerpo, /data-foco="desconocido"/, "sin todas las fuentes, desaparecer no prueba resolución");
    assert.deepEqual(readFileSync(rutas.db), antes);
    const portada = await pedir('GET', RUTAS.portada);
    assert.doesNotMatch(portada.cuerpo, /href="\/actividad"/);
    const csv = await pedir('GET', RUTAS.anotar, {}, { via: 'csv' });
    assert.equal(csv.codigo, 200);
    assert.match(csv.cuerpo, /aria-current="page"[^>]*>[^]*?Tu registro/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('I10: compatibilidad sin leer el libro; rutas nuevas y antiguas conservan sus roles', () => {
  const r = manejar({ metodo: 'GET', ruta: RUTAS.actividad, consulta: { via: '//externo', token: 'no' }, ctx: {} });
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, '/anotar?via=csv');
  for (const [vieja, nueva] of [[RUTAS.actividadSimular, RUTAS.actividadCsvSimular], [RUTAS.actividadGuardar, RUTAS.actividadCsvGuardar]]) {
    assert.equal(claseDeRuta('POST', vieja), claseDeRuta('POST', nueva));
    assert.equal(permiteClase('lectura', claseDeRuta('POST', nueva)), false);
    assert.equal(permiteClase('escritura', claseDeRuta('POST', nueva)), true);
  }
  assert.equal(claseDeRuta('POST', RUTAS.registro), 'lectura');
  assert.equal(claseDeRuta('GET', RUTAS.corregir), 'solo-mac');
  assert.equal(claseDeRuta('POST', RUTAS.bandejaCargarGuardar), 'solo-mac');
});
