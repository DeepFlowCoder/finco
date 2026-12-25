import { esc } from '../../pagina-local.mjs';
import { RUTAS } from '../contrato.mjs';
import { pagina, oculto, fecha } from './marco.mjs';
import { REFUSALS, envelopesUsed, UNKNOWN_USAGE } from './cfo-words.mjs';
import { ripples, RIPPLE_CSS } from './cfo-ripples.mjs';
import { CFO_MODELS } from '../../asesor/cfo-model.mjs';
import { MAX_PREGUNTA, JUNTA_COMPLETA, sobresDelPaso } from '../../asesor/consulta-cfo.mjs';
import { TOPE_SOBRES_POR_MES } from '../../asesor/bitacora.mjs';
import { condicionesHtml } from '../../asesor/condiciones.mjs';
import { MAX_VUELTAS, VIDA_SIN_USO_MS } from '../../asesor/hilo-cfo.mjs';
import { PASOS_DE_LA_JUNTA, META_SOBRES_DE_LA_JUNTA } from '../../asesor/junta.mjs';

const SUGGESTIONS = ['¿Me alcanza este mes?', '¿Cuándo termino de pagar mis deudas?', '¿Por qué gasté más esta semana?'];
const MODEL_LABELS = { default: 'Predeterminado de Claude Code', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
const LOOKUPS = {
  'proximos-cortes': 'tus próximos cortes y pagos', 'alcanza-este-mes': 'tu foto del mes', 'deuda-total': 'tus deudas',
  'gasto-por-categoria': 'tu gasto por categoría', 'cuando-libre-de-deudas': 'tu plan de pagos', 'que-falta-verificar': 'los datos por confirmar',
  'siguiente-pregunta': 'la próxima pregunta de tu registro', 'por-que-subio-la-deuda': 'el cambio en tus deudas', 'escenario-de-recorte': 'el escenario de recorte',
  'proponer-cambio': 'una propuesta para revisar', 'propuestas-pendientes': 'tus propuestas pendientes',
};
const refusal = key => esc(REFUSALS[key] ?? REFUSALS['sin-respuesta']);
const css = `${RIPPLE_CSS}
.cf-chat{max-width:760px;margin:0 auto}.cf-stage{text-align:center;display:grid;justify-items:center;margin:0 auto var(--sp-4)}.cf-stage h1{margin:0}.cf-stage p{margin:.2rem 0;color:var(--t-suave)}
.cf-tools{display:flex;gap:var(--sp-2);align-items:center;justify-content:space-between;flex-wrap:wrap}.cf-tools form,.cf-tools details{margin:0}.cf-tools summary{min-height:44px;cursor:pointer;align-content:center;gap:var(--sp-3)}.cf-tools select{max-width:100%}
.cf-turns{list-style:none;padding:0}.cf-turns>li{margin:var(--sp-4) 0}.cf-question{background:var(--t-acento-suave);border-radius:var(--r-2);margin:0 0 var(--sp-2) auto;padding:var(--sp-2) var(--sp-3);max-width:80%;width:fit-content}.cf-answer{white-space:pre-wrap;overflow-wrap:anywhere;max-width:66ch;margin:0;line-height:1.55}.cf-question,.cf-card{overflow-wrap:anywhere}
.cf-chips,.cf-compose,.cf-pick{display:flex;gap:var(--sp-2);align-items:center;flex-wrap:wrap}.cf-chat button{width:auto;margin:0}.cf-pick select{width:auto}.cf-chips button{background:transparent;font-size:var(--t-xs);border-radius:2rem}.cf-compose input{width:auto;flex:1 1 22ch;min-width:0;max-width:100%;box-sizing:border-box}.cf-compose button{margin:0}.cf-compose label{font-weight:600;flex:0 0 100%}
.cf-foot{font-size:var(--t-sm);color:var(--t-suave);margin-top:var(--sp-3)}.cf-form{background:var(--t-sup);border:1px solid var(--linea);padding:var(--sp-4);border-radius:var(--r-2)}.cf-form p{margin:.5rem 0}.cf-compose,.cf-form details{margin-top:var(--sp-3)}.cf-form details{margin-bottom:0}.cf-pick{padding:var(--sp-2)}.cf-card{border-left:3px solid var(--t-acento);padding:var(--sp-2) var(--sp-3);margin:var(--sp-3) 0}.cf-card p{margin:0}.cf-chat a{display:inline-flex;align-items:center;min-height:44px}
@media(max-width:420px){.cf-form{padding:var(--sp-3)}.cf-tools{align-items:flex-start}}
`;

function renderTurn(turn, index) {
  const number = index + 1;
  if (turn.junta) return `<li data-vuelta="${number}" data-vuelta-junta>
    <details><summary>La junta del ${fecha(turn.junta)}</summary><p class="cf-answer">${esc(turn.respuesta)}</p></details></li>`;
  return `<li data-vuelta="${number}"><p class="cf-question">${esc(turn.pregunta)}</p><p class="cf-answer">${esc(turn.respuesta)}</p></li>`;
}

function receipt(c) {
  if (c.sobres === null) return `<p>${UNKNOWN_USAGE}</p>`;
  if (c.sobres === undefined) return '';
  const tools = (c.herramientas ?? []).map(h => `<code>${esc(h)}</code>`).join(', ');
  const names = c.nombresReales ? 'En los totales del libro el modelo sólo vio seudónimos; finco muestra tus nombres sólo en esta pantalla.' : 'En los totales del libro las deudas aparecen como tarjeta A, préstamo 1 y otros seudónimos.';
  return `<details><summary>Qué consultó · ${envelopesUsed(c.sobres)}</summary>
    <p>Herramientas: ${tools || 'ninguna'}. ${envelopesUsed(c.sobres)} de ${TOPE_SOBRES_POR_MES} al mes.${c.tope ? (c.limitReason === 'tope-de-la-corrida' ? ' Se alcanzó el tope de la junta.' : ' Se alcanzó el tope del mes.') : ''}
    ${names} La bitácora conserva los nombres de las consultas, no sus importes.</p></details>`;
}

function thread(c) {
  if (!c) return '';
  const turns = c.vueltas ?? [];
  const status = c.sobreLaJunta ? `Conversación sobre la junta del ${fecha(c.sobreLaJunta)}. Abrirla no gasta sobres.` : 'Consulta, no veredicto.';
  const kind = !c.ok ? 'negada' : c.sobreLaJunta ? 'sobre-la-junta' : 'respuesta';
  const caption = c.ok ? `<p class="cf-foot">${status} Vuelta ${turns.length} de ${MAX_VUELTAS}.${c.hiloNuevoPorTope ? ' El hilo anterior llegó a su tope y esta pregunta abrió uno nuevo.' : ''}</p>`
    : `<p role="alert">${refusal(c.motivo)}</p>`;
  return `<article data-consulta-cfo-${kind}>${turns.length ? `<ol class="cf-turns" data-consulta-cfo-hilo>${turns.map(renderTurn).join('')}</ol>` : ''}${caption}${receipt(c)}${c.cleanupFailed ? '<p role="alert">No se pudo retirar la carpeta temporal de esta consulta.</p>' : ''}</article>`;
}

function meetingButtons() {
  const steps = PASOS_DE_LA_JUNTA.map(step => {
    const cost = sobresDelPaso(step.herramienta);
    return `<p><button type="submit" name="junta" value="${esc(step.herramienta)}" formnovalidate>${esc(step.para)} (${cost} ${cost === 1 ? 'sobre' : 'sobres'})</button></p>`;
  });
  return `<details><summary>Hacer la junta de la semana</summary><p>Cada botón pide una consulta nueva.</p>
    <button type="submit" name="junta" value="${JUNTA_COMPLETA}" formnovalidate>Junta completa (hasta ${META_SOBRES_DE_LA_JUNTA} sobres)</button>${steps.join('')}</details>`;
}

function composer(c, reference, binding) {
  const meeting = reference || c?.sobreLaJunta;
  const chips = SUGGESTIONS.map(q => `<button type="submit" name="suggestion" value="${esc(q)}" formnovalidate>${esc(q)}</button>`);
  const context = binding + (reference ? oculto('followMeeting', reference) : '');
  return `<div class="cf-form"><form method="post" action="${RUTAS.semanaPreguntar}">
    ${context}<div class="cf-chips">${chips.join('')}</div></form>
    <form method="post" action="${RUTAS.semanaPreguntar}">${context}<div class="cf-compose">
    <label for="cf-input">${meeting ? 'Tu pregunta sobre la junta' : 'Tu pregunta'}</label>
    <input id="cf-input" type="text" name="pregunta" maxlength="${MAX_PREGUNTA}" required autocomplete="off" placeholder="Pregúntale a tu CFO"${meeting ? ' autofocus' : ''}>
    <button class="k-boton is-filled" type="submit">Preguntar</button></div></form>
    <form method="post" action="${RUTAS.semanaPreguntar}">${binding}${meetingButtons()}</form></div>`;
}

function controls(model, c, binding) {
  const reset = c?.hilo ? `<form method="post" action="${RUTAS.semanaPreguntar}">${binding}${oculto('nuevo', '1')}<button type="submit">Nueva conversación</button></form>` : '';
  const choices = CFO_MODELS.map(m => `<option value="${m}"${m === model ? ' selected' : ''}>${MODEL_LABELS[m]}</option>`);
  return `<div class="cf-tools"><details><summary>Modelo: ${esc(MODEL_LABELS[model] ?? 'elige uno')}</summary>
    <form method="post" action="${RUTAS.cfoModel}"><div class="cf-pick"><label for="cf-model">Para el chat y la junta</label>
    <select name="model" id="cf-model">${choices.join('')}</select><button type="submit">Guardar modelo</button></div></form></details>${reset}</div>`;
}

function proposalCards(proposals) {
  if (proposals === null) return `<p>Las propuestas no se pudieron leer. <a href="${RUTAS.asesorPropuestas}">Revisar propuestas</a></p>`;
  return proposals.map(p => `<aside class="cf-card"><strong>${p.unreadable ? 'No se pudo leer esta propuesta' : 'Propuesta para revisar'}</strong>
    ${p.unreadable ? '' : `<p>${esc(p.pregunta)} · ${esc(p.respuesta)}</p>`}
    <form method="post" action="${RUTAS.asesorPropuestas}">${oculto('propuesta', p.id)}<button type="submit">Revisar la propuesta →</button></form></aside>`).join('');
}

function waiting(question, progress) {
  const log = progress?.map(h => esc(LOOKUPS[h] ?? h)).join(' · ');
  return `<p class="cf-question">${esc(question)}</p>${log ? `<p class="cf-foot">Consultas registradas: ${log}.</p>` : ''}
    <p>La respuesta aparecerá aquí. <a href="${RUTAS.cfo}">Ver avance</a></p>`;
}

export function cfoPage({ conversation: c, proposals, busy, pendingQuestion, progress, reference, threadId, revision, count, model, notice, warning }) {
  const binding = oculto('revision', revision) + (threadId ? oculto('hilo', threadId) : '');
  const working = progress === null ? 'Consulta en curso · detalle no disponible' : progress.length ? `Consulta ${LOOKUPS[progress.at(-1)] ?? 'los datos de la pregunta'}` : 'Preparando la consulta';
  const current = busy ? working : c?.ok ? 'Listo' : 'En reposo';
  const monthly = count === null ? 'No se pudo leer el conteo de sobres.' : `Este mes: <b>${count} de ${TOPE_SOBRES_POR_MES}</b> sobres.`;
  const content = `<section class="cf-chat ${busy ? 'cf-busy' : !c?.vueltas?.length ? 'cf-empty' : ''}">
    ${busy ? '' : controls(model, c, binding)}<header class="cf-stage">${ripples()}<h1>Tu CFO</h1>
    <p role="status"><span class="cf-default">${esc(current)}</span><span class="cf-listening">Te escucha</span></p></header>
    ${notice ? `<p role="status">${esc(notice)}</p>` : ''}${warning ? `<p role="alert">${refusal(warning)}</p>` : ''}${thread(c)}
    ${busy ? waiting(pendingQuestion, progress) : proposalCards(proposals) + composer(c, reference, binding)}
    <p class="cf-foot">Lo que preguntes y los totales que el CFO consulte salen a Anthropic mediante Claude Code, gastando de tus ${TOPE_SOBRES_POR_MES} sobres al mes. Los totales del libro salen en el sobre del asesor, bajo nombres inventados; de las condiciones de abajo, sólo la promesa de nombres inventados se refiere al libro. Lo que tú escribes sale tal como lo escribes, con los nombres, montos y fechas que lleve. Antes de salir, finco frena la pregunta si reconoce un posible dato sensible, por ejemplo un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta. No se envían movimientos ni archivos.</p>${condicionesHtml(esc, 'cf-foot')}
    <p class="cf-foot">${monthly} La conversación sólo vive en memoria: ${MAX_VUELTAS} vueltas y ${VIDA_SIN_USO_MS / 60000} minutos sin uso.</p></section>`;
  return pagina({ titulo: 'finco · Tu CFO', encabezado: 'Tu CFO', actual: 'cfo', cabecera: '', css, cuerpo: content, refrescar: busy ? 2 : null });
}
