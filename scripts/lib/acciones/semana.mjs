// SPEC-finanzas§revision-semanal. La foto, su recomendación y el libro firman un solo acto.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerTableroHogar } from '../tablero-hogar-disco.mjs';
import { openLedger, migrate, exigirEscrituraSegura, tablaExiste, leerModeloMaterializado } from '../ledger.mjs';
import { estadoDeEntidad, estadoDeCampo, indexar, ENTIDADES_VERIFICABLES } from '../verificacion.mjs';
import { fotoSemanal, compararFotos, recomendarSemana, REGLAS_SEMANALES } from '../revision-semanal.mjs';
import { leer as leerRecurrentes, ver as verRecurrentes } from './recurrentes.mjs';
import { leerHistoriaSemanal, guardarRevision, responderDecision, validarRespuesta } from '../revision-semanal-disco.mjs';
import { hoyLocal } from '../fecha-local.mjs';
import { avisosDelTablero } from '../avisos-de-limite.mjs';
import { mapaDesdeDisco } from '../cobertura-disco.mjs';
import { leerPendientesDatos } from '../pendientes-datos-disco.mjs';
import { esperaPapel } from '../pendientes-datos.mjs';
import { agruparPorTarea, etapaDePendiente, viaDePendiente } from '../puesta-a-punto.mjs';
import { abrirPropuestas } from '../asesor/propuestas-disco.mjs';
import { conteosDePropuestas } from '../asesor/propuestas.mjs';
import { DIR_BITACORA_DEFAULT } from '../asesor/bitacora-disco.mjs';
import { consultarAlCFO, juzgarPregunta, pedidoDeJunta, JUNTA_COMPLETA } from '../asesor/consulta-cfo.mjs';
import { HILOS, cabeOtraVuelta } from '../asesor/hilo-cfo.mjs';
import { huellaDeSobre } from '../asesor/bitacora.mjs';
import { leerJunta } from '../asesor/junta-guardada.mjs';
import { bindAliases, conNombresReales, destinosEnPantalla, huellaDelMapa, mapaDelLibro } from '../asesor/nombres-en-pantalla.mjs';
import { leerClave } from '../asesor/bitacora-disco.mjs';
import { componerAsuntos } from '../asuntos-cfo.mjs';
import { leerCfoParaTablero, rutasDelCfoDeApp, deshacerCfo } from '../cfo-disco.mjs';
import { armarPlan, negativa, estable } from './comun.mjs';
import { shaDeArchivo, shaDeTexto } from './json-privado.mjs';
const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations');

function adicionales(db, insumos, hoy) {
  const filas = leerModeloMaterializado(db);
  const idx = indexar(insumos.verificaciones);
  const huecos = ENTIDADES_VERIFICABLES.flatMap((entidad) => estadoDeEntidad(entidad, filas[entidad] ?? [], idx, hoy)
    .flatMap((e) => e.campos.filter((c) => estadoDeCampo(c) !== 'verificado').map((c) => `${entidad}|${e.etiqueta}|${c.campo}`)));
  // Sólo la fecha de movimiento del export; no se confunde ingerido_en (UTC) con calendario local.
  const ultima = tablaExiste(db, 'actividad_provisional') ? db.prepare('SELECT MAX(fecha) ultima FROM actividad_provisional WHERE fecha <= ?').get(hoy).ultima : null;
  return { historia: leerHistoriaSemanal(db, hoy), actividad: { ultima }, huecos };
}
// D6=b (SPEC-app-local§suscripciones, recibo 0398): los dos estados derivados que «Tu semana»
// recomienda, contados por el MISMO juez del acto de recurrentes (armado único, sólo lectura).
// SÓLO conteos de suscripciones: el comercio se ve en /suscripciones, jamás acá, y una comisión no
// dispara un texto que dice «suscripción». Una lectura que falla devuelve null y las dos
// recomendaciones no salen (fail-closed): la recomendación exige el estado derivado, no su ausencia.
function atencionDeSuscripciones(rutas, hoy) {
  try {
    const est = leerRecurrentes(rutas, { hoy });
    if (!est.ok) return null;
    const sus = verRecurrentes(est).items.filter((i) => i.tipo === 'suscripcion');
    return {
      sigue_cobrando: sus.filter((i) => i.estado === 'cancelar-sigue-cobrando').length,
      subio: sus.filter((i) => i.estado === 'conservar-subio').length,
    };
  } catch { return null; }
}
// Las tareas de la puesta a punto y la cobertura: la MISMA lista de I1 que «Tu registro», sin
// lo que sólo espera papel. Una lectura que falla es null y no aporta asuntos (jamás «todo al día»).
function tareasDePuesta(rutas, raiz, hoy) {
  try {
    const mapa = raiz ? mapaDesdeDisco({ raiz, dbPath: rutas.db, hoy, medirLegibilidad: false }) : null;
    const p = leerPendientesDatos({ ...rutas, reclasificaciones: rutas.store }, { hoy, mapa });
    return agruparPorTarea(p.lista.filter((x) => !esperaPapel(x)).map((x) => ({ ...x, entidad: x.objeto.entidad, etiqueta: x.objeto.etiqueta, etapa: etapaDePendiente(x), ...viaDePendiente(x) })));
  } catch { return null; }
}
// Sólo el CONTEO de propuestas pendientes del asesor; la propuesta se decide en su propia puerta.
function propuestasPendientes(bitacora, ahora) {
  try {
    const legibles = abrirPropuestas({ dir: bitacora }).listar().filter((x) => x.propuesta).map((x) => x.propuesta);
    return { pendientes: conteosDePropuestas(legibles, ahora).por_estado.pendiente };
  } catch { return null; }
}
/**
 * The weekly composition over an ALREADY-READ board (`r`: a `leerTableroHogar` result for the 14-day window with the
 * `adicionales` extra). `ver` and the «Por decidir» cards share it, so the matters are the same by construction.
 * `vigente()` is asked between the steps that take time: `ver` uses it to refuse a ledger that changed meanwhile.
 * @returns {object|null} null when `vigente()` says the reading is stale
 */
export function componerSobreLectura(r, { rutas, raiz = null, hoy, bitacora = DIR_BITACORA_DEFAULT, ahora = new Date(), vigente = () => true }) {
  const suscripciones = atencionDeSuscripciones({ ...rutas, raiz: raiz ?? rutas.raiz ?? null }, hoy);
  if (!vigente()) return null;
  const i = { hoy, modelo: r.modelo, tablero: r.tablero, suscripciones, ...r.adicional };
  const foto = fotoSemanal(i);
  const recomendacion = recomendarSemana(i);
  const historia = r.adicional.historia;
  // Los límites que van cerca o pasados se nombran; sin límites el estado queda como siempre.
  const avisos = avisosDelTablero(r.tablero.categorias);
  const tareas = tareasDePuesta(rutas, raiz ?? rutas.raiz ?? null, hoy);
  const asuntos = componerAsuntos({ agenda: foto.agenda, recomendacion, historia, hoy, modelo: r.modelo, tareas, asesor: propuestasPendientes(bitacora, ahora) });
  if (!vigente()) return null;
  return { foto, recomendacion, historia, avisos, asuntos, tareas };
}
export const LECTURA_SEMANAL = Object.freeze({ ventanaDias: 14, asesor: false });
export const extraSemanal = (db, insumos, hoy) => adicionales(db, insumos, hoy);
export function ver(rutas, { hoy = hoyLocal(), raiz = null, bitacora = DIR_BITACORA_DEFAULT, ahora = new Date() } = {}) {
  try {
    const hashAntes = shaDeArchivo(rutas.db);
    const r = leerTableroHogar({ dbPath: rutas.db, raiz, hoy, ...LECTURA_SEMANAL,
      categorizacion: { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store },
      extra: (db, insumos) => adicionales(db, insumos, hoy), quien: 'semana' });
    if (!r.ok || !r.tablero) return negativa('semana-ilegible');
    if (shaDeArchivo(rutas.db) !== hashAntes) return negativa('simulacion-caducada');
    const c = componerSobreLectura(r, { rutas, raiz, hoy, bitacora, ahora, vigente: () => shaDeArchivo(rutas.db) === hashAntes });
    if (!c) return negativa('simulacion-caducada');
    const { foto, recomendacion, historia, avisos, asuntos } = c;
    // Lo que el CFO hizo solo, para el botón «Deshacer»; una bitácora que no verifica se dice, no se esconde.
    const cfo = leerCfoParaTablero(rutasDelCfoDeApp(rutas));
    return { ok: true, rutas, raiz, hoy, ledger: hashAntes, foto, recomendacion, asuntos, cfo, reglas: REGLAS_SEMANALES,
      comparacion: compararFotos(foto, historia.anterior?.foto ?? null), anterior: historia.anterior?.foto ?? null,
      historia, metas: r.tablero.metas, ...(avisos ? { avisos_de_limite: avisos } : {}) };
  } catch { return negativa('semana-ilegible'); }
}
export function simular(est, pedido = {}) {
  if (!est?.ok) return negativa('semana-ilegible');
  const responder = pedido.revision != null && pedido.revision !== '';
  const revision = responder ? Number(pedido.revision) : null;
  if (responder && (!Number.isSafeInteger(revision) || !est.historia.revisiones.some((r) => r.id === revision))) return negativa('revision-no-esta');
  if (pedido.respuesta && !validarRespuesta({ ...pedido, fecha: est.hoy }).ok) return negativa('respuesta-invalida');
  if (responder && !pedido.respuesta) return negativa('respuesta-invalida');
  const p = { revision, respuesta: pedido.respuesta || null, porque: pedido.porque?.trim() ?? '' };
  const firma = { ledger: est.ledger, foto: est.foto, recomendacion: est.recomendacion, pedido: p };
  return armarPlan({ accion: 'semana.guardar', firma, est, pedido: p });
}
export function aplicar(plan, { token } = {}) {
  if (!plan?.ok || plan.accion !== 'semana.guardar') return negativa('plan-invalido');
  if (token !== plan.token || shaDeArchivo(plan.est.rutas.db) !== plan.est.ledger) return negativa('simulacion-caducada');
  const db = openLedger(plan.est.rutas.db);
  try {
    exigirEscrituraSegura(db, 'semana');
    migrate(db, MIGRACIONES);
    const hash = shaDeArchivo(plan.est.rutas.db);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (shaDeArchivo(plan.est.rutas.db) !== hash) throw new Error('simulacion-caducada');
      const { est, pedido } = plan;
      const id = pedido.revision ?? guardarRevision(db, { foto: est.foto, recomendacion: est.recomendacion, huella: shaDeTexto(estable({ foto: est.foto, recomendacion: est.recomendacion })) });
      if (pedido.respuesta) responderDecision(db, { revision: id, respuesta: pedido.respuesta, porque: pedido.porque, fecha: est.hoy });
      db.exec('COMMIT');
      const guardada = db.prepare('SELECT id FROM revision_semanal WHERE id = ?').get(id);
      if (!guardada) throw new Error('revision-no-verificada');
      return { ok: true, revision: id };
    } catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); return negativa(e.message === 'simulacion-caducada' ? e.message : 'semana-rechazo'); }
  } finally { db.close(); }
}
/** Deshace un acto del CFO por la puerta del CFO; `{ ok: false }` si el número no es de un acto o no se pudo. */
export function deshacer(rutas, { n, quien, hoy = hoyLocal() } = {}) {
  return deshacerCfo(n, { ...rutasDelCfoDeApp(rutas), hoy, quien });
}

// A meeting becomes part of the thread only after Claude answers. Until then the displayed
// thread remains intact, including when the meeting changed, the budget is exhausted or Claude fails.
export async function preguntar(rutas, { pregunta, junta = null, meeting = null, hilo = null, hilos = HILOS, bitacora = DIR_BITACORA_DEFAULT, hoy = hoyLocal(), ...options } = {}) {
  const previous = hilos.leer(hilo);
  const request = junta ? pedidoDeJunta(junta) : juzgarPregunta(pregunta);
  const unchanged = result => ({ ...result, hilo: previous ? hilo : null, vueltas: hilos.leer(hilo, { display: true }) ?? [] });
  if (!request?.pregunta) return unchanged({ ok: false, motivo: request?.motivo ?? 'pregunta-vacia' });
  const names = mapaDelLibro({ db: rutas.db, hoy });
  const saved = meeting ? verifiedMeeting(bitacora, names) : null;
  if (meeting && (!saved?.reference || saved.reference !== meeting)) return unchanged({ ok: false, motivo: 'junta-no-se-abre' });
  const seed = saved ? { pregunta: pedidoDeJunta(JUNTA_COMPLETA).pregunta, respuesta: saved.junta.respuesta, junta: saved.junta.fecha } : null;
  const full = Boolean(previous && !junta && !seed && !cabeOtraVuelta(previous, request.pregunta));
  const continues = Boolean(previous && !junta && !seed && !full);
  if (continues && !hilos.matchesAliases(hilo, names)) return unchanged({ ok: false, motivo: 'thread-debts-changed' });
  const result = await consultarAlCFO({ pregunta, junta, bind: bindAliases(names, bitacora), historial: seed ? [seed] : continues ? previous : [], db: rutas.db, bitacora, hoy, ...options });
  if (!result.ok) return unchanged(result);
  const screen = answer => names ? conNombresReales(answer, names) : answer;
  const append = (id, turn) => hilos.agregar(id, turn, screen(turn.respuesta));
  const turn = { pregunta: result.pregunta, respuesta: result.respuesta, destinos: destinosEnPantalla(result.destinos, names) };
  let id = hilo;
  if (!(continues && append(id, turn))) {
    if (previous) hilos.borrar(hilo);
    id = hilos.abrir(names);
    if (seed) append(id, seed);
    append(id, turn);
  }
  const turns = hilos.leer(id, { display: true });
  return { ...result, hilo: id, hiloNuevoPorTope: full, respuesta: turns.at(-1).respuesta, vueltas: turns, nombresReales: Boolean(names),
    ...(turns[0]?.junta ? { sobreLaJunta: turns[0].junta } : {}) };
}

export function olvidarHilo({ hilo, hilos = HILOS } = {}) { return hilos.borrar(hilo); }

export const readChatTurns = ({ hilo, hilos = HILOS }) => hilos.leer(hilo, { display: true });

function verifiedMeeting(bitacora, names, saved = leerJunta(bitacora)) {
  if (!saved.junta?.ok || !names) return saved;
  let key;
  try { key = leerClave({ dir: bitacora }); } catch { return saved; }
  if (!key || saved.junta.mapa !== huellaDelMapa(names, key)) return { ...saved, deudasCambiaron: true };
  return { ...saved, reference: huellaDeSobre(estable(saved.junta), key) };
}

export function juntaGuardada(rutas, { bitacora = DIR_BITACORA_DEFAULT, hoy = hoyLocal() } = {}) {
  const saved = leerJunta(bitacora);
  if (!saved.junta?.ok) return saved;
  const names = mapaDelLibro({ db: rutas.db, hoy });
  const checked = verifiedMeeting(bitacora, names, saved);
  return checked.reference ? { ...checked, nombresReales: true, junta: { ...saved.junta, respuesta: conNombresReales(saved.junta.respuesta, names) } } : checked;
}
export const semana = Object.freeze({ ver, simular, aplicar, deshacer, preguntar, olvidarHilo, juntaGuardada });
