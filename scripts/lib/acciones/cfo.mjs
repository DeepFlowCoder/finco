import { semana, readChatTurns } from './semana.mjs';
import { propuestasAsesor } from './propuestas-asesor.mjs';
import { DIR_BITACORA_DEFAULT, leerBitacora } from '../asesor/bitacora-disco.mjs';
import { decidirSalida } from '../asesor/bitacora.mjs';
import { readCfoModel, saveCfoModel } from '../asesor/cfo-model.mjs';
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
  const { pregunta, respuesta, vueltas, ...receipt } = result;
  visit.receipt = receipt;
  visit.hilo = result.hilo ?? null;
}

export function chatState(ctx, hoy, preview = false, warning = null) {
  const visit = ctx.cfoVisit ?? {};
  const opt = options(ctx, hoy);
  const turns = visit.hilo ? readChatTurns(ctx.rutas, { ...opt, hilo: visit.hilo }) : null;
  if (visit.hilo && !turns) { delete visit.receipt; delete visit.hilo; }
  let conversation = visit.receipt ? { ...visit.receipt, ...turns } : null;
  if (preview && !visit.pending) {
    const saved = semana.juntaGuardada(ctx.rutas, opt);
    preview = Boolean(saved.ok && saved.nombresReales);
    if (preview) conversation = { ok: true, sobreLaJunta: saved.junta.fecha, vueltas: [{ junta: saved.junta.fecha, respuesta: saved.junta.respuesta }] };
    else warning = 'junta-no-se-abre';
  }
  const lines = audit(ctx);
  const now = ctx.ahora ?? new Date();
  let proposals = null;
  if (!visit.pending) {
    try {
      proposals = propuestasAsesor.ver({ bitacora: opt.bitacora, ahora: now }).propuestas
        .filter(p => p.ok && p.estado === 'pendiente')
        .map(({ id, pregunta, respuesta }) => ({ id, pregunta, respuesta: String(respuesta) }));
    }
    catch { proposals = null; }
  }
  const progress = visit.pending?.start != null && lines ? lines.slice(visit.pending.start).filter(l => l.resultado === 'emitido').map(l => l.herramienta) : [];
  return { conversation, proposals, preview, busy: Boolean(visit.pending), pendingQuestion: visit.pending?.question, progress,
    warning: warning ?? (visit.pending?.duplicate ? 'consulta-en-curso' : null), notice: visit.notice, model: readCfoModel(opt.bitacora), count: lines && decidirSalida(lines, now).n_mes };
}

export function submitChat(ctx, hoy, cuerpo) {
  const visit = ctx.cfoVisit;
  if (visit.pending) { visit.pending.duplicate = true; return {}; }
  const opt = options(ctx, hoy);
  delete visit.notice;
  if (cuerpo.nuevo) {
    semana.olvidarHilo({ ...opt, hilo: visit.hilo });
    delete visit.hilo; delete visit.receipt;
    visit.notice = 'Conversación borrada de la memoria de finco.';
    return {};
  }
  if (cuerpo.junta_guardada || cuerpo.followMeeting) {
    const seed = semana.preguntarSobreLaJunta(ctx.rutas, { ...opt, hilo: visit.hilo });
    remember(visit, seed);
    if (!seed.ok || !cuerpo.followMeeting) return {};
  }
  const question = cuerpo.suggestion ?? cuerpo.pregunta;
  const intent = pedidoDeJunta(cuerpo.junta) ?? juzgarPregunta(question);
  const pending = { start: audit(ctx)?.length, question: intent.pregunta ?? '' };
  visit.pending = pending;
  // A stale form may start a fresh thread, but its hidden field cannot select another visit's history.
  const hilo = cuerpo.hilo && cuerpo.hilo !== visit.hilo ? null : visit.hilo;
  const fin = semana.preguntar(ctx.rutas, { ...opt, ...ctx.consultaCFO, pregunta: question, junta: cuerpo.junta, hilo })
    .then(r => remember(visit, r), () => remember(visit, { ok: false, motivo: 'claude-fallo', hilo }))
    .finally(() => { delete visit.pending; });
  return { fin };
}

export function setChatModel(ctx, model) {
  try { return saveCfoModel(auditDir(ctx), model) ? null : 'invalid-cfo-model'; }
  catch { return 'model-not-saved'; }
}
