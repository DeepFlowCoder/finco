import { semana, readChatTurns } from './semana.mjs';
import { propuestasAsesor } from './propuestas-asesor.mjs';
import { DIR_BITACORA_DEFAULT, leerBitacora } from '../asesor/bitacora-disco.mjs';
import { decidirSalida, TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from '../asesor/bitacora.mjs';

export { TOPE_SOBRES_POR_MES };
import { readCfoModel, saveCfoModel, CFO_MODEL_NAMES } from '../asesor/cfo-model.mjs';

import { juzgarPregunta, pedidoDeJunta } from '../asesor/consulta-cfo.mjs';

const auditDir = ctx => ctx.bitacora ?? DIR_BITACORA_DEFAULT;
const options = (ctx, hoy) => ({ bitacora: auditDir(ctx), hilos: ctx.hilos, hoy });

function audit(ctx) {
  try {
    const log = leerBitacora({ dir: auditDir(ctx) });
    return log.existe ? (log.ok ? log.lineas : null) : [];
  } catch { return null; }
}

// Keep only receipts here. The bounded, expiring thread store owns the only retained chat text.
function remember(visit, result) {
  const { pregunta, respuesta, vueltas, destinos, ...receipt } = result;
  visit.receipt = receipt;
  visit.hilo = result.hilo ?? null;
}

/** The conversation and the month's envelope count: all the phone's card reads. The Mac's tab adds the model and the proposals. */
export function conversationState(ctx, hoy) {
  const visit = ctx.cfoVisit ?? {};
  const opt = options(ctx, hoy);
  const turns = visit.hilo ? readChatTurns({ ...opt, hilo: visit.hilo }) : null;
  if (visit.hilo && !turns) { delete visit.receipt; delete visit.hilo; }
  const conversation = visit.receipt ? { ...visit.receipt, vueltas: turns ?? [] } : null;
  const lines = audit(ctx);
  const now = ctx.ahora ?? new Date();
  const lookups = visit.pending?.lookups ? visit.pending.lookups() : [];
  const progress = lookups && lookups.filter(l => l.resultado === 'emitido').map(l => l.herramienta);
  return { conversation, threadId: visit.hilo ?? null, revision: String(visit.revision ?? 0), busy: Boolean(visit.pending), pendingQuestion: visit.pending?.question, progress,
    warning: visit.warning ?? (visit.pending?.duplicate ? 'consulta-en-curso' : null), notice: visit.notice, count: lines && decidirSalida(lines, now).n_mes };
}

export function chatState(ctx, hoy, preview = false, warning = null) {
  const base = conversationState(ctx, hoy);
  const visit = ctx.cfoVisit ?? {};
  const opt = options(ctx, hoy);
  const now = ctx.ahora ?? new Date();
  let { conversation } = base;
  let reference = null;
  preview = Boolean(preview && !visit.pending);
  if (preview) {
    const saved = semana.juntaGuardada(ctx.rutas, opt);
    preview = Boolean(saved.ok && saved.nombresReales);
    reference = saved.reference ?? null;
    if (preview) conversation = { ok: true, sobreLaJunta: saved.junta.fecha, vueltas: [{ junta: saved.junta.fecha, respuesta: saved.junta.respuesta }] };
    else warning = 'junta-no-se-abre';
  }
  let proposals = null;
  if (!visit.pending) {
    try {
      proposals = propuestasAsesor.ver({ bitacora: opt.bitacora, ahora: now }).propuestas
        .filter(p => !p.ok || p.estado === 'pendiente')
        .map(p => p.ok ? { id: p.id, pregunta: p.pregunta, respuesta: String(p.respuesta) } : { id: p.id, unreadable: true });
    }
    catch { proposals = null; }
  }
  return { ...base, conversation, proposals, preview, reference, warning: warning ?? base.warning, model: readCfoModel(opt.bitacora) };
}

export function submitChat(ctx, hoy, cuerpo) {
  const visit = ctx.cfoVisit;
  if (visit.pending) { visit.pending.duplicate = true; return {}; }
  const opt = options(ctx, hoy);
  delete visit.notice;
  delete visit.warning;
  const hilo = visit.hilo ?? null;
  if ((cuerpo.hilo || null) !== hilo || (cuerpo.revision ?? '0') !== String(visit.revision ?? 0)) {
    visit.warning = 'stale-chat';
    return {};
  }
  if (cuerpo.nuevo) {
    semana.olvidarHilo({ ...opt, hilo });
    delete visit.hilo; delete visit.receipt;
    visit.revision = (visit.revision ?? 0) + 1;
    visit.notice = 'Conversación borrada de la memoria de finco.';
    return {};
  }
  if (cuerpo.junta_guardada) { visit.warning = 'junta-no-se-abre'; return {}; }
  const question = cuerpo.suggestion ?? cuerpo.pregunta;
  const intent = pedidoDeJunta(cuerpo.junta) ?? juzgarPregunta(question);
  const pending = { question: intent.pregunta ?? '' };
  visit.pending = pending;
  const fin = semana.preguntar(ctx.rutas, { ...opt, raiz: ctx.raiz ?? null, ...ctx.consultaCFO, pregunta: question, junta: cuerpo.junta, hilo,
    // The phone's notice promises at most this many envelopes per answer; the Mac's free chat keeps its own limit.
    ...(ctx.via === 'hogar' && { topeCorrida: TOPE_MAX_POR_CORRIDA }), meeting: cuerpo.followMeeting, onLookups: read => { pending.lookups = read; } })
    .then(result => {
      if (result.ok) visit.revision = (visit.revision ?? 0) + 1;
      remember(visit, result);
    }, () => remember(visit, { ok: false, motivo: 'claude-fallo', hilo }))
    .finally(() => { delete visit.pending; });
  return { fin };
}

/** The model the next question runs on (the saved choice, or the first one), by its name; `null` when the folder cannot be read. */
export function modelOfChat(ctx, hoy) {
  const model = readCfoModel(options(ctx, hoy).bitacora);
  return model && CFO_MODEL_NAMES[model] ? CFO_MODEL_NAMES[model] : null;
}

export function setChatModel(ctx, model) {
  try { return saveCfoModel(auditDir(ctx), model) ? null : 'invalid-cfo-model'; }
  catch { return 'model-not-saved'; }
}
