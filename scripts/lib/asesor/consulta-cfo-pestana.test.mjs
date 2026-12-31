// tanda: lenta
// FC-Entry 108: the conversation tab's own paths (model choice, progress page, receipts, stale tabs) on the same synthetic
// household and stand-in client as consulta-cfo.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { sembrarHogar, HOY } from "../../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../app-local/app.mjs";
import { huellaDeSobre, lineaDeBitacora, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { abrirBitacora, leerBitacora } from "./bitacora-disco.mjs";
import { argumentosDeClaude, entornoDeClaude, entradaDeLaConsulta, gastoDeLasLineas, juzgarPregunta, pedidoDeJunta, respuestaDeLaSalida, sobresDelPaso } from "./consulta-cfo.mjs";
import { instruccionesDelCFO, META_SOBRES_DE_LA_JUNTA, PASOS_DE_LA_JUNTA } from "./junta.mjs";
import { conNombresReales, mapaDeNombres } from "./nombres-en-pantalla.mjs";
import { cabeOtraVuelta, crearAlmacenDeHilos, MAX_CARACTERES_DEL_HILO, MAX_HILOS, MAX_VUELTAS, VIDA_SIN_USO_MS } from "./hilo-cfo.mjs";
import { lineasDeCondiciones } from "./condiciones.mjs";
import { esc } from "../pagina-local.mjs";
import { correrJuntaSola } from "./junta-sola.mjs";

import { entorno, servedForm, app, sembrarSobres, lineasDe, PREGUNTA, hiloDe, stdinVisto, changeDebtOrder, juntaSola, meetingLink, whilePaused } from "../../../tests/herramientas/arnes-consulta-cfo.mjs";


// FC-Entry 108: select the model once for both launches, without changing Claude Code's sign-in.
test('Model choice persists across visits and both the chat and weekly meeting use it', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const selected = async model => {
      await chat.preguntar(PREGUNTA);
      const { argv } = stdinVisto(e);
      assert.deepEqual(argv.flatMap((v, i) => v === '--model' ? [argv[i + 1]] : []), model ? [model] : []);
    };
    await selected('opus'); // nothing saved yet: the CFO starts on Opus (FC-Entry 116)
    for (const model of ['sonnet', 'opus', 'haiku']) {
      const saved = await chat.submit('/cfo/model', { model });
      assert.deepEqual([saved.codigo, saved.cabeceras.location], [303, '/cfo']);
      const reopened = await app({ ...e, visit: {} });
      assert.ok((await reopened.get('/cfo')).cuerpo.includes(`<option value="${model}" selected>`));
      await selected(model);
    }
    assert.equal((await chat.submit('/cfo/model', { model: 'fable' })).codigo, 400);
    assert.equal((await juntaSola(e)).ok, true);
    const { argv } = stdinVisto(e);
    assert.deepEqual(argv.slice(argv.indexOf('--model'), argv.indexOf('--model') + 2), ['--model', 'haiku']);
    await chat.submit('/cfo/model', { model: 'default' });
    await selected(null);
    rmSync(e.log);
    writeFileSync(join(e.bitacora, 'cfo-model'), 'unsupported');
    assert.match((await chat.preguntar(PREGUNTA)).cuerpo, /Elige y guarda un modelo válido/);
    assert.equal(existsSync(e.log), false);
  } finally { e.limpiar(); }
});

test('A submitted suggestion redirects to a read-only progress page and keeps the answer in this visit', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: ['deuda-total'] });
    const other = await app({ ...e, visit: {} });
    const form = await chat.get('/cfo');
    const suggestions = [...form.cuerpo.matchAll(/name="suggestion" value="([^"]+)"/g)].map(m => m[1]);
    assert.equal(suggestions.length, 3);
    const pending = await chat.submit('/semana/preguntar', { suggestion: suggestions[0] });
    assert.deepEqual([pending.codigo, pending.cabeceras.location], [303, '/cfo']);
    const duplicate = await chat.submit('/semana/preguntar', { suggestion: suggestions[0] });
    assert.equal(duplicate.fin, undefined, 'no second consultation');
    const waiting = await chat.get('/cfo');
    assert.match(waiting.cuerpo, /<meta http-equiv="refresh" content="2">/);
    assert.doesNotMatch(waiting.cuerpo, /<script\b|name="pregunta"/);
    await pending.fin;
    for (let i = 0; i < 2; i++) {
      const completed = await chat.get('/cfo');
      assert.match(completed.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
      assert.doesNotMatch(completed.cuerpo, /<meta http-equiv="refresh"/);
      assert.equal((completed.cuerpo.match(/data-vuelta="/g) ?? []).length, 1);
    }
    assert.doesNotMatch((await other.get('/cfo')).cuerpo, /Respuesta de prueba|name="hilo"/);
    assert.equal(lineasDe(e.bitacora).length, 1);
  } finally { e.limpiar(); }
});

test('A proposed change links to its existing review and does not offer to apply it in chat', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: [['proponer-cambio', { respuestas: [{ pregunta_id: 'seguro-auto-sin-dato', respuesta: 'no-tenemos' }] }]] });
    const reply = await chat.preguntar('¿Qué seguros faltan?');
    const form = servedForm(reply, 'Revisar la propuesta');
    assert.ok(form.fields.propuesta, 'the real advisor created a reviewable proposal');
    assert.equal(form.route, '/asesor/propuestas');
    assert.ok(![...reply.cuerpo.matchAll(/href="([^"]+)"/g)].some(([, url]) => url.includes(form.fields.propuesta)));
    const review = await chat.submit(form.route, form.fields);
    assert.ok(review.cuerpo.includes(`name="propuesta" value="${form.fields.propuesta}"`));
    assert.doesNotMatch(reply.cuerpo, /action="\/asesor\/propuestas\/aplicar"/);
    const files = readdirSync(join(e.bitacora, 'propuestas'));
    const file = files.find(f => f.includes(form.fields.propuesta));
    assert.ok(file);
    writeFileSync(join(e.bitacora, 'propuestas', file), 'unreadable');
    const damaged = await chat.get('/cfo');
    assert.match(damaged.cuerpo, /No se pudo leer esta propuesta/);
    assert.equal(servedForm(damaged, 'Revisar la propuesta').fields.propuesta, form.fields.propuesta);
    const missing = await chat.submit(form.route, { propuesta: 'missing' });
    assert.match(missing.cuerpo, /esa propuesta ya no está/);
    assert.match(missing.cuerpo, /href="\/asesor\/propuestas">Ver todas las propuestas/);
    assert.doesNotMatch(missing.cuerpo, /no hay propuestas/);
  } finally { e.limpiar(); }
});

// FC-Entry 108: implicit submit sends what was typed; stale tabs cannot send or clear newer history.
test('Enter submits the typed question and an older tab cannot send or clear unseen turns', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const fresh = servedForm(await chat.get('/cfo'), 'name="pregunta"');
    const first = fresh.body.match(/<button\b([^>]*)>/)[1];
    assert.doesNotMatch(first, /name=/, 'Enter must not choose a suggestion or a meeting shortcut');
    const typed = '¿Qué conviene revisar hoy?';
    const ask = async (form, fields) => { const r = await chat.submit(form.route, { ...form.fields, ...fields }); await r.fin; return chat.get('/cfo'); };
    const one = await ask(fresh, { pregunta: typed });
    assert.equal(stdinVisto(e).pregunta, typed);
    const current = servedForm(one, 'name="pregunta"');
    const reset = servedForm(one, 'Nueva conversación');
    const two = await ask(current, { pregunta: '¿Y después?' });
    rmSync(e.log);
    for (const [form, fields] of [[fresh, { pregunta: 'Pregunta vieja' }], [current, { pregunta: 'Pregunta vieja' }], [reset, {}]]) {
      const unchanged = await ask(form, fields);
      assert.equal(hiloDe(unchanged), hiloDe(two));
      assert.match(unchanged.cuerpo, /conversación cambió/);
      assert.match(unchanged.cuerpo, /Vuelta 2 de 6/);
      assert.equal(existsSync(e.log), false);
    }
  } finally { e.limpiar(); }
});

test('A replaced meeting cannot seed an unseen follow-up', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { extra: { env: e.env({ FINCO_PRUEBA_EXTRA: ' Paga primero la tarjeta A.' }) } });
    const original = await chat.preguntar(PREGUNTA);
    assert.match(original.cuerpo, /Paga primero la tarjeta Alfa sint/);
    await juntaSola(e);
    const form = servedForm(await chat.get('/cfo', { junta: '1' }), 'name="pregunta"');
    await juntaSola(e, { FINCO_PRUEBA_EXTRA: ' Otra junta sintética.' });
    rmSync(e.log);
    const replaced = await chat.submit(form.route, { ...form.fields, pregunta: '¿Y ahora?' });
    await replaced.fin;
    assert.equal(existsSync(e.log), false);
    const refused = await chat.get('/cfo');
    assert.match(refused.cuerpo, /Esta junta ya no se puede seguir/);
    assert.equal(hiloDe(refused), hiloDe(original));
  } finally { e.limpiar(); }
});

// Both clients use the same monthly budget, but a desktop write does not belong to the open chat.
test('Concurrent desktop usage counts for the month, not for this question', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: ['proximos-cortes'] });
    const form = servedForm(await chat.get('/cfo'), 'name="pregunta"');
    const posted = await chat.submit(form.route, { ...form.fields, pregunta: PREGUNTA });
    sembrarSobres(e.bitacora, 1);
    const waiting = await chat.get('/cfo');
    assert.doesNotMatch(waiting.cuerpo, /Consultas registradas: tus deudas/);
    await posted.fin;
    const page = await chat.get('/cfo');
    assert.match(page.cuerpo, /Gastó 1 sobre de 150 al mes/);
    assert.match(page.cuerpo, /Este mes: <b>2 de 150/);
    assert.match(page.cuerpo, /Herramientas: <code>proximos-cortes<\/code>\./);
    assert.equal(existsSync(stdinVisto(e).cwd), false, 'the per-run receipt expires with the temporary directory');
  } finally { e.limpiar(); }
});


// FC-Entry 109: losing the optional progress receipt must never cancel an audited delivery.
for (const fault of ['removed', 'read-only', 'restored']) test(`Loss of progress preserves delivery, the monthly audit, and proposal review: ${fault}`, async () => {
  const e = entorno();
  let directory;
  try {
    const chat = await app(e, { modo: fault === 'restored' ? 'restore-access' : 'inspect-receipt', llamadas: ['deuda-total', ['proponer-cambio', {
      respuestas: [{ pregunta_id: 'seguro-auto-sin-dato', respuesta: 'no-tenemos' }],
    }]] });
    const reply = await whilePaused(e, () => chat.preguntar(PREGUNTA), async cwd => {
      assert.equal(realpathSync(dirname(cwd)), realpathSync(tmpdir()));
      assert.match(basename(cwd), /^finco-cfo-[a-zA-Z0-9]{6}$/);
      assert.deepEqual(readdirSync(cwd), ['lookups']);
      directory = cwd;
      const file = join(cwd, 'lookups');
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { herramienta: 'deuda-total', resultado: 'emitido' });
      assert.match((await chat.get('/cfo')).cuerpo, /Consultas registradas: tus deudas/);
      if (fault === 'removed') rmSync(file);
      else { chmodSync(file, 0o400); chmodSync(cwd, 0o500); }
      const waiting = await chat.get('/cfo');
      assert.match(waiting.cuerpo, /Consulta en curso · detalle no disponible/);
      assert.match(waiting.cuerpo, /http-equiv="refresh"/);
    });
    assert.match(reply.cuerpo, /Respuesta de prueba: 2 llamadas, 0 negadas/);
    assert.match(reply.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.doesNotMatch(reply.cuerpo, /Gastó [01] sobres?|http-equiv="refresh"/);
    assert.match(reply.cuerpo, /Este mes: <b>2 de 150/);
    const review = servedForm(reply, 'Revisar la propuesta');
    assert.ok((await chat.submit(review.route, review.fields)).cuerpo.includes(`name="propuesta" value="${review.fields.propuesta}"`));
    if (fault === 'read-only') {
      assert.equal(JSON.parse(readFileSync(join(directory, 'lookups'), 'utf8')).herramienta, 'deuda-total');
      assert.match(reply.cuerpo, /No se pudo retirar la carpeta temporal/);
    } else assert.equal(existsSync(directory), false);
  } finally {
    if (directory && existsSync(directory)) {
      chmodSync(directory, 0o700); rmSync(join(directory, 'lookups'), { force: true }); rmdirSync(directory);
    }
    e.limpiar();
  }
});

test('A missing transmitter directory cannot stop delivery or certify an empty receipt', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { modo: 'lost-on-startup', llamadas: ['deuda-total'] });
    const reply = await chat.preguntar(PREGUNTA);
    assert.match(reply.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
    assert.match(reply.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido']);
  } finally { e.limpiar(); }
});

for (const surface of ['chat', 'meeting']) test(`A debt renamed during the ${surface} cannot be emitted under its old alias`, async () => {
  const e = entorno();
  try {
    const calls = ['deuda-total', 'deuda-total'];
    const env = { FINCO_PRUEBA_MODO: 'inspect-receipt', FINCO_PRUEBA_LLAMADAS: JSON.stringify(calls), FINCO_PRUEBA_EXTRA: ' Paga primero la tarjeta A.' };
    const chat = await app(e, { extra: { env: e.env(env) } });
    const run = surface === 'chat' ? () => chat.preguntar(PREGUNTA) : () => juntaSola(e, env);
    const result = await whilePaused(e, run, () => changeDebtOrder(chat.rutas.db));
    const page = surface === 'chat' ? result : await chat.ver();
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido', 'rechazado']);
    assert.match(page.cuerpo, /Respuesta de prueba: 2 llamadas, 1 negadas/);
    assert.equal(JSON.stringify(stdinVisto(e)).includes('Alfa sint'), false);
    if (surface === 'chat') assert.match(page.cuerpo, /Paga primero la tarjeta Alfa sint/);
    else {
      assert.match(page.cuerpo, /Paga primero la tarjeta A\./);
      assert.equal(meetingLink(page.cuerpo), null, 'the saved map belongs to the first, successful lookup');
    }
  } finally { e.limpiar(); }
});

test('A saved weekly answer with missing progress never claims zero envelopes', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const { registro } = await juntaSola(e, { FINCO_PRUEBA_MODO: 'missing-receipt' });
    assert.deepEqual([registro.ok, registro.sobres, registro.herramientas, registro.tope], [true, null, null, null]);
    const week = await chat.ver();
    assert.match(week.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
    assert.match(week.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.doesNotMatch(week.cuerpo, /Gastó 0 sobres/);
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido']);
  } finally { e.limpiar(); }
});

test('An expired visit cannot read the chat or save a preference', async () => {
  const e = entorno();
  try {
    const { rutas } = await app(e);
    for (const [metodo, ruta] of [['GET', '/cfo'], ['POST', '/cfo/model'], ['POST', '/semana/preguntar']]) {
      const r = await manejar({ metodo, ruta, consulta: {}, cuerpo: { model: 'opus', pregunta: PREGUNTA }, ctx: { rutas, bitacora: e.bitacora, hoy: HOY } });
      assert.equal(r.codigo, 403);
      assert.doesNotMatch(r.cuerpo, /id="cf-input"/);
    }
    assert.equal(existsSync(join(e.bitacora, 'cfo-model')), false);
    assert.equal(existsSync(e.log), false);
  } finally { e.limpiar(); }
});

// FINC-218 part cfo-orden: the title opens the screen and the model picker sits below the chat form.
test('Tu CFO shows its title before the model picker, which follows the chat form', async () => {
  const e = entorno();
  try {
    const { cuerpo } = await (await app(e)).get('/cfo');
    const at = marker => cuerpo.indexOf(marker);
    const order = ['<h1>Tu CFO</h1>', 'class="cf-form"', 'class="cf-tools"', 'Modelo: '].map(at);
    assert.ok(order.every(i => i >= 0), `missing marker in ${order}`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.ok(at('Lo que preguntes y los totales') > order[2], 'conditions text stays on the page after the picker');
  } finally { e.limpiar(); }
});
