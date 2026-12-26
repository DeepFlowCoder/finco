// SPEC-finanzas§revision-semanal-RS6 (encargo «Tu semana» como tablero del CFO): cada asunto sale de un
// juez que ya existe, dice cuál, y sigue abierto hasta que ese juez lo da por resuelto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sembrarHogar, HOY } from '../../tests/fixtures/tablero-hogar/sembrar.mjs';
import { semana } from './acciones/semana.mjs';
import { componerAsuntos, abiertos, ESTADOS_DE_ASUNTO, botonA } from './asuntos-cfo.mjs';
import { CATALOGO_SEMANAL, REGLAS_SEMANALES } from './revision-semanal.mjs';
import { manejar } from './app-local/app.mjs';
const raiz = fileURLToPath(new URL('../../', import.meta.url));
async function hogar() {
  const dir = mkdtempSync(join(tmpdir(), 'fc-asuntos-'));
  const rutas = { db: join(dir, 's.sqlite'), local: join(dir, 'local.json'), store: join(dir, 'store.json'), sesion: join(dir, 'sesion.json'), taxonomia: join(raiz, 'taxonomy.json'), raiz: dir, etiquetas: join(dir, 'etiquetas.json'), recurrentes: join(dir, 'recurrentes.json') };
  await sembrarHogar(rutas.db, { raiz });
  return { rutas, bitacora: join(dir, 'bitacora') };
}
const tokenDe = (html) => /name="token" value="([0-9a-f]{64})"/.exec(html)?.[1];

test('un hogar inventado lista los asuntos de la agenda, la revisión semanal y la puesta a punto', async () => {
  const { rutas, bitacora } = await hogar();
  const est = semana.ver(rutas, { hoy: HOY, bitacora });
  assert.equal(est.ok, true);
  const jueces = new Set(est.asuntos.map((a) => a.juez));
  for (const j of ['agenda', 'semanal', 'puesta']) assert.ok(jueces.has(j), `falta el juez ${j}`);
  assert.ok(est.asuntos.every((a) => ESTADOS_DE_ASUNTO.includes(a.estado) && a.destino.startsWith('/')));
  // Las dos tarjetas con vencimiento del fixture y el corte de la segunda.
  assert.deepEqual(est.asuntos.filter((a) => a.juez === 'agenda').map((a) => a.titulo),
    ['Vence Tarjeta · Alfa sint', 'Vence Tarjeta · Beta sint', 'Corta Tarjeta · Beta sint']);
  assert.equal(est.asuntos.find((a) => a.juez === 'semanal').titulo, est.recomendacion.texto);
});

test('el corte de una tarjeta es un aviso: sin botón; el vencimiento sigue pidiendo un acto', async () => {
  const { rutas, bitacora } = await hogar();
  const agenda = semana.ver(rutas, { hoy: HOY, bitacora }).asuntos.filter((a) => a.juez === 'agenda');
  const corte = agenda.find((a) => a.ref.clase === 'corte');
  assert.equal(corte.aviso, true);
  assert.equal(corte.boton, null);
  for (const a of agenda.filter((x) => x.ref.clase === 'limite')) assert.deepEqual([a.aviso, typeof a.boton], [false, 'string']);
});

test('el orden sigue REGLAS_SEMANALES y luego la fecha; lo sin regla va después', async () => {
  const { rutas, bitacora } = await hogar();
  const { asuntos, recomendacion } = semana.ver(rutas, { hoy: HOY, bitacora });
  const regla = REGLAS_SEMANALES.indexOf(recomendacion.regla);
  const pos = (juez) => asuntos.findIndex((a) => a.juez === juez);
  assert.equal(regla, 0);
  assert.ok(pos('agenda') < pos('puesta'));
  const fechas = asuntos.filter((a) => a.juez === 'agenda').map((a) => a.fecha);
  assert.deepEqual(fechas, [...fechas].sort());
});

test('the screen says which section each matter comes from and its button names the place it leads to', async () => {
  const { rutas, bitacora } = await hogar();
  const r = await manejar({ metodo: 'GET', ruta: '/semana', cuerpo: {}, ctx: { rutas, hoy: HOY, bitacora, apagar() {} } });
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Tus asuntos abiertos/);
  assert.match(r.cuerpo, /Viene de: Puesta a punto/);
  // A due payment states its date, amount and minimum itself and leads to «Ya lo pagué»; the screen's recommendation is not repeated as a row.
  assert.match(r.cuerpo, /data-asunto="agenda\|tarjeta\|limite\|Alfa sint\|2026-10-09"[^>]*><b>Paga Alfa sint<\/b> · <span title="[^"]*">9 oct<\/span> · <span class="sem-monto">\$8,000<\/span>/);
  assert.match(r.cuerpo, /class="sem-ir" href="\/pagos">Ya lo pagué →/);
  assert.doesNotMatch(r.cuerpo, /data-asunto="semanal\|pagar-sin-intereses"/);
  const texto = r.cuerpo.replace(/<style>[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(texto, /\bjuez\b|denominador|derivad[oa]|Abrir la (?:puerta|vista)/i);
  assert.match(r.cuerpo, /data-estado="te-espera"/);
  assert.match(r.cuerpo, /href="\/pagos"/);
});

test('un asunto se cierra cuando su juez lo da por resuelto, no cuando se responde «hecho»', async () => {
  const { rutas, bitacora } = await hogar();
  const guardar = (hoy, pedido) => {
    const plan = semana.simular(semana.ver(rutas, { hoy, bitacora }), pedido);
    assert.equal(semana.aplicar(plan, { token: plan.token }).ok, true);
  };
  guardar(HOY, { respuesta: 'hecho', porque: 'Ya pagué' });
  // Mismo día: el juez sigue diciéndolo, así que el asunto sigue abierto con la respuesta a la vista.
  const igual = semana.ver(rutas, { hoy: HOY, bitacora }).asuntos.find((a) => a.id === 'semanal|pagar-sin-intereses');
  assert.equal(igual.estado, 'te-espera');
  assert.match(igual.nota, /Dijiste «hecho»/);
  // Sin vencimiento a ≤14 días el juez ya no lo dice: cambia la recomendación y el asunto queda hecho.
  const despues = semana.ver(rutas, { hoy: '2026-10-23', bitacora });
  assert.equal(despues.recomendacion.id, 'cargar-export');
  const cerrado = despues.asuntos.find((a) => a.id === 'semanal|pagar-sin-intereses');
  assert.equal(cerrado.estado, 'hecho');
  assert.ok(!abiertos(despues.asuntos).some((a) => a.id === 'semanal|pagar-sin-intereses'));
  assert.equal(despues.asuntos.at(-1).estado, 'hecho');
});

test('«después» se conserva sobre el asunto que su juez sigue diciendo', async () => {
  const { rutas, bitacora } = await hogar();
  const plan = semana.simular(semana.ver(rutas, { hoy: HOY, bitacora }), { respuesta: 'despues', porque: 'Esta tarde' });
  semana.aplicar(plan, { token: plan.token });
  const a = semana.ver(rutas, { hoy: HOY, bitacora }).asuntos.find((x) => x.juez === 'semanal');
  assert.equal(a.estado, 'despues');
  assert.equal(abiertos([a]).length, 1);
});

// Los jueces de cobertura y asesor llegan ya juzgados: acá sólo se prueba cómo se nombran y ordenan.
test('cobertura y propuestas del asesor son asuntos de su juez; una fuente ilegible no aporta ninguno', () => {
  const recomendacion = { ...CATALOGO_SEMANAL[3], regla: REGLAS_SEMANALES[3] };
  const tareas = [{ tarea: 'estado|portal', clase: 'estado', via: 'portal', n: 2, bloquean: 0 }, { tarea: 'diferencia|ficha', clase: 'dato', via: 'ficha', n: 1, bloquean: 1 }];
  const a = componerAsuntos({ agenda: null, recomendacion, historia: { revisiones: [] }, tareas, asesor: { pendientes: 3 }, hoy: HOY });
  assert.deepEqual(a.map((x) => [x.juez, x.estado]), [['semanal', 'te-espera'], ['asesor', 'decide-tu'], ['cobertura', 'te-espera'], ['puesta', 'decide-tu']]);
  assert.equal(a.find((x) => x.juez === 'cobertura').destino, '/estados');
  const nada = componerAsuntos({ agenda: null, recomendacion: null, historia: null, tareas: null, asesor: null, hoy: HOY });
  assert.deepEqual(nada, []);
});

test('el aviso del lunes suma «Tu CFO tiene asuntos nuevos» sólo cuando hay un asunto abierto', async () => {
  const { rutas } = await hogar();
  const correr = (hoy) => execFileSync(process.execPath, ['scripts/avisos.mjs', '--db', rutas.db, '--hoy', hoy], { cwd: raiz, encoding: 'utf8' }).trim();
  // 2026-10-05 es lunes y 2026-10-06 martes; en los dos hay las mismas tarjetas por vencer.
  assert.equal(correr('2026-10-05'), 'avisos: 3 aviso(s) previstos; sin notificar');
  assert.equal(correr('2026-10-06'), 'avisos: 2 aviso(s) previstos; sin notificar');
});

test('a destination without a name falls back to a bare «Abrir», never a blank', () => {
  assert.equal(botonA('/tablero'), 'Abrir el tablero');
  assert.equal(botonA('/ruta-que-no-existe'), 'Abrir');
});
