// Vista pura de la revisión. Los veredictos y la recomendación llegan ya elegidos.
import { esc } from '../../pagina-local.mjs';
import { RUTAS, PASO_CONFIRMAR_UN_DATO } from '../contrato.mjs';
import { pagina, oculto, pesos, fecha, GUARDA_RECIBIR } from './marco.mjs';
import { nombreDeCampo, nombreDeEntidad, nombreDeTablero, nombreDeCarpeta, nombreDeCategoria, mesCorto } from '../../nombres-del-hogar.mjs';
import { hoyLocal } from '../../fecha-local.mjs';
import { listaDeAvisos } from '../../avisos-de-limite.mjs';
import { JUECES, NOMBRES_DE_ESTADO, ESTADOS_DE_ASUNTO, abiertos, botonA } from '../../asuntos-cfo.mjs';
import { MAX_PREGUNTA, JUNTA_COMPLETA, sobresDelPaso } from '../../asesor/consulta-cfo.mjs';
import { MAX_VUELTAS, VIDA_SIN_USO_MS } from '../../asesor/hilo-cfo.mjs';
import { PASOS_DE_LA_JUNTA, META_SOBRES_DE_LA_JUNTA } from '../../asesor/junta.mjs';
import { TOPE_SOBRES_POR_MES } from '../../asesor/bitacora.mjs';
import { condicionesHtml } from '../../asesor/condiciones.mjs';

const PALABRAS = Object.freeze({ subio: 'subió', bajo: 'bajó', igual: 'sin cambio', 'sin-dato': '⊘ sin dato comparable', 'sin-referencia': '⊘ sin revisión anterior', 'ventana-distinta': 'cambió el mes, la quincena o el nivel: no se compara' });
// La evidencia de D6=b es el CONTEO del estado derivado, dicho en palabras; el comercio se ve en
// /suscripciones, jamás acá (SPEC-app-local§suscripciones).
const ATENCION_DE_SUSCRIPCIONES = Object.freeze({
  'cancelar-sigue-cobrando': (n) => n === 1 ? 'Una suscripción cancelada volvió a cobrar después del ciclo de gracia.' : `${n} suscripciones canceladas volvieron a cobrar después del ciclo de gracia.`,
  'conservar-subio': (n) => n === 1 ? 'Una suscripción conservada subió de precio desde tu decisión.' : `${n} suscripciones conservadas subieron de precio desde tu decisión.`,
});
const ESTADOS = Object.freeze({ hecho: 'hecho', despues: 'después', no: 'no' });
const monto = (c) => c?.estado === 'sin-dato' || !Number.isInteger(c?.centavos)
  ? `<span class="marca-hueco">⊘ sin dato${c?.glosa ? ` · ${esc(c.glosa)}` : ''}</span>`
  : `<span class="sem-monto" title="${esc(c.supuesto ?? c.fuente ?? '')}">${esc(pesos(c.centavos))}${c.estado === 'declarado' ? ' · declarado' : c.estado === 'derivado' ? ' · calculado' : ''}</span>`;
const fila = (titulo, actual, anterior, cambio) => `<li><b>${esc(titulo)}</b><div>Hoy: ${monto(actual)}${anterior ? ` · Antes: ${monto(anterior)}` : ''}</div><p class="meta">${esc(PALABRAS[cambio] ?? '')}</p></li>`;
function respuestaForm(revision = '') {
  return `<form method="post" action="${RUTAS.semanaSimular}">${oculto('revision', revision)}
<label>Tu decisión <select name="respuesta" required><option value="">Elige</option><option value="hecho">hecho</option><option value="despues">después</option><option value="no">no</option></select></label>
<label>Una línea de por qué <input name="porque" maxlength="280" required autocomplete="off"></label>
<button${revision ? "" : ' class="k-boton is-preview"'} type="submit">Revisar mi respuesta</button></form>`;
}
function identidadHueco(clave) {
  const [entidad, etiqueta, campo] = clave.split('|');
  return `<li title="${esc(clave)}">${esc(nombreDeEntidad(entidad))} · ${esc(etiqueta)} · ${esc(nombreDeCampo(entidad, campo.replaceAll('_', '-')))}</li>`;
}
// El tablero del CFO: cada asunto dice de qué sección viene y su botón nombra el lugar al que lleva.
function tablero(asuntos) {
  const abierto = abiertos(asuntos).length;
  const fila = (a) => `<li data-asunto="${esc(a.id)}" data-estado="${a.estado}"><span class="asu-estado asu-${a.estado}">${esc(NOMBRES_DE_ESTADO[a.estado])}</span> <b>${esc(a.titulo)}</b>${a.fecha ? ` · ${fecha(a.fecha)}` : ''}
<p class="meta">Viene de: ${esc(JUECES[a.juez])}${a.nota ? ` · ${esc(a.nota)}` : ''}</p><p><a class="sem-ir" href="${esc(a.destino)}"${a.destino === RUTAS.estados ? GUARDA_RECIBIR : ""}>${esc(a.boton)} →</a></p></li>`;
  const grupos = ESTADOS_DE_ASUNTO.map((est) => ({ est, lista: asuntos.filter((a) => a.estado === est) })).filter((g) => g.lista.length);
  return `<section class="caja" data-tablero-cfo><h2>Tus asuntos abiertos</h2>${abierto ? `<p>${abierto === 1 ? 'Hay un asunto abierto' : `Hay ${abierto} asuntos abiertos`}. Cada uno sigue abierto hasta que su sección lo dé por resuelto.</p>` : '<p>Ningún juez tiene asuntos abiertos hoy.</p>'}
${grupos.map((g) => `<h3>${esc(NOMBRES_DE_ESTADO[g.est])}</h3><ul class="sem-lista">${g.lista.map(fila).join('')}</ul>`).join('')}</section>`;
}
const ACTOS_DEL_CFO_EN_PALABRAS = Object.freeze({
  cargar: (r) => `Cargó el estado de ${nombreDeCarpeta(r.institucion)} de ${mesCorto(r.periodo)}: cuadró exacto contra sus propios totales.`,
  regla: (r) => `Volvió regla la categoría «${nombreDeCategoria(r.categoria)}»: la confirmaste cinco veces sin corregirla.`,
});
// Lo que tu CFO hizo solo: cada acto es reversible y el botón lo deshace por la puerta de siempre.
function hechoPorElCfo(cfo) {
  if (!cfo) return '';
  if (!cfo.ok) return '<section class="caja" data-cfo-hecho><h2>Lo que hizo tu CFO</h2><p class="vacio">⊘ El historial del CFO no se pudo verificar; no dibujo nada de él hasta que lo revises.</p></section>';
  if (!cfo.actos.length) return '';
  const fila = (a) => `<li data-cfo-acto="${a.n}" data-estado="${a.estado}"><b>${esc(ACTOS_DEL_CFO_EN_PALABRAS[a.acto](a.ref))}</b><p class="meta">${fecha(hoyLocal(new Date(a.inicio)))} · ${a.estado === 'hecho' ? 'se puede deshacer' : 'deshecho'}</p>${a.estado === 'hecho' ? `<form method="post" action="${RUTAS.semanaDeshacerGuardar}">${oculto('n', a.n)}<button class="otra" type="submit">Deshacer</button></form>` : ''}</li>`;
  return `<section class="caja" data-cfo-hecho><h2>Lo que hizo tu CFO</h2><p>Sólo hace estas dos cosas por su cuenta, y las dos se deshacen: cargar un estado que cuadra exacto y volver regla lo que confirmaste cinco veces. Nada de dinero, cuentas ni importes.</p><ul class="sem-lista">${cfo.actos.map(fila).join('')}</ul></section>`;
}
const NEGATIVAS_DE_LA_CONSULTA = Object.freeze({
  'pregunta-vacia': 'Escribe una pregunta.',
  'pregunta-larga': `La pregunta pasa de ${MAX_PREGUNTA} caracteres: acórtala.`,
  'pregunta-con-datos': 'La pregunta parece traer un dato sensible que finco reconoce (por ejemplo, un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta), así que no salió. Quítalo y vuelve a preguntar: el CFO ya ve tus totales por su cuenta.',
  'tope-del-mes': `Ya se gastaron los ${TOPE_SOBRES_POR_MES} sobres de este mes: el CFO no consulta hasta el mes que viene.`,
  'bitacora-ilegible': 'No se pudo leer la bitácora de sobres, así que no se consultó nada.',
  'claude-no-encontrado': 'No encuentro el programa claude en esta Mac. Instálalo e inicia sesión con tu cuenta, y vuelve a preguntar.',
  'tiempo-agotado': 'El CFO tardó demasiado y se cortó la consulta.',
  'claude-fallo': 'El programa claude terminó con un error y no hubo respuesta.',
  'consulta-en-curso': 'Ya hay una consulta al CFO en curso: espera a que termine.',
  'sin-sobres-libres': `Al mes le quedaban menos de ${META_SOBRES_DE_LA_JUNTA} sobres libres, así que el CFO no hizo la junta.`,
  'junta-ilegible': 'No se pudo leer la última junta guardada.',
  'junta-no-se-abre': 'Esta junta ya no se puede seguir en una conversación: no hay una junta lista o tus deudas cambiaron desde ella. «Junta completa», abajo, hace una nueva.',
  'sin-respuesta': 'El CFO no dio una respuesta que se pueda mostrar.',
});
// La última junta que el CFO hizo solo (§asesor-A9, FC-Entry 080): la única conversación que finco guarda. «Preguntar sobre esta
// junta» (FC-Entry 081) sólo sale si sus seudónimos siguen siendo los de hoy; lleva el hilo vivo para borrarlo, nunca el texto.
function juntaDeLaSemana(junta, hilo) {
  if (!junta?.existe) return '';
  const aviso = '<p class="meta">Consulta del CFO, no veredicto.';
  if (!junta.ok || !junta.junta.ok) {
    const j = junta.junta;
    const motivo = esc(NEGATIVAS_DE_LA_CONSULTA[junta.ok ? j.motivo : junta.motivo] ?? NEGATIVAS_DE_LA_CONSULTA['sin-respuesta']);
    return `<section class="caja" data-junta-cfo-negada><h2>La junta de tu CFO</h2>${aviso}${junta.ok ? ` Del ${fecha(j.fecha)}.` : ''}</p><p class="vacio">⊘ ${motivo}${junta.ok && j.sobres ? ` ${gastado(j)} antes de fallar.` : ''}</p></section>`;
  }
  const j = junta.junta;
  const h = j.herramientas.length ? j.herramientas.map((x) => `<code>${esc(x)}</code>`).join(', ') : 'ninguna';
  const preguntar = junta.nombresReales ? `<form method="post" action="${RUTAS.semanaPreguntar}" data-junta-cfo-preguntar>${hilo ? oculto('hilo', hilo) : ''}${oculto('junta_guardada', '1')}<button class="otra" type="submit">Preguntar sobre esta junta</button></form>
<p class="meta">Abre la conversación de abajo con esta junta como primera vuelta. Abrirla no gasta sobres; tu pregunta sí, y sale a Anthropic junto con la junta.</p>` : '';
  return `<section class="caja" data-junta-cfo><h2>La junta de tu CFO</h2>${aviso} La hizo solo el ${fecha(j.fecha)}.</p><p style="white-space:pre-wrap">${esc(j.respuesta)}</p>
<p class="meta">Herramientas que usó: ${h}. ${gastado(j)} de ${TOPE_SOBRES_POR_MES} al mes.${j.tope ? ' Se alcanzó un tope y una llamada se negó.' : ''} ${junta.nombresReales ? 'El modelo sólo vio seudónimos (tarjeta A, préstamo 1); finco puso tus nombres en esta pantalla.' : junta.deudasCambiaron ? 'Tus deudas cambiaron desde la junta (alguna se agregó, se dio de baja o se renombró), así que van como seudónimos (tarjeta A, préstamo 1): el orden ya no es el de ese día. Por eso tampoco se puede preguntar sobre ella; «Junta completa», abajo, hace una nueva.' : 'Los nombres de tus deudas siguen como seudónimos (tarjeta A, préstamo 1).'} Sólo se guarda la última junta, en esta Mac; la siguiente la reemplaza.</p>${condicionesHtml(esc)}${preguntar}</section>`;
}
const gastado = (c) => c.sobres === 1 ? 'Gastó 1 sobre' : `Gastó ${c.sobres} sobres`;
const hiloVivo = (consulta) => consulta?.hilo && consulta.vueltas?.length ? consulta.hilo : '';
// La consulta es del capitán: sale por el programa `claude` y por el mismo servidor del asesor
// (SPEC-finanzas§asesor-A9). Lo que dice de herramientas y sobres sale de la bitácora; el hilo vive sólo en memoria (asesor/hilo-cfo.mjs).
function consultaAlCfo(consulta) {
  const hilo = hiloVivo(consulta);
  const sobreLaJunta = consulta?.ok && consulta.sobreLaJunta;
  // Recién abierta desde la caja de la junta, que queda arriba: el foco baja a la pregunta sin JavaScript.
  const form = `<form method="post" action="${RUTAS.semanaPreguntar}">${hilo ? oculto('hilo', hilo) : ''}<label>${sobreLaJunta ? 'Tu pregunta sobre la junta' : hilo ? 'Tu siguiente pregunta' : 'Tu pregunta'} <input name="pregunta" maxlength="${MAX_PREGUNTA}" required autocomplete="off" placeholder="¿Cómo voy con la deuda?"${sobreLaJunta ? ' autofocus' : ''}></label>
<button type="submit">Preguntarle al CFO</button>
<details><summary>La junta de la semana</summary><div class="cuerpo"><p class="meta">Cada botón corre el guion del CFO sin que escribas nada; cada herramienta gasta un sobre.</p>
<p><button type="submit" name="junta" value="${JUNTA_COMPLETA}" formnovalidate>Junta completa (${PASOS_DE_LA_JUNTA.length} sobres, hasta ${META_SOBRES_DE_LA_JUNTA})</button></p>
${PASOS_DE_LA_JUNTA.map((x) => `<p><button class="otra" type="submit" name="junta" value="${esc(x.herramienta)}" formnovalidate>Sólo: ${esc(x.para)} (${sobresDelPaso(x.herramienta)} ${sobresDelPaso(x.herramienta) > 1 ? 'sobres' : 'sobre'})</button></p>`).join('')}</div></details></form>`;
  let resultado = '';
  const vueltas = consulta?.vueltas ?? [];
  // La junta ya está entera en su caja de arriba: en el hilo va plegada.
  const vuelta = (v, i) => v.junta
    ? `<li data-vuelta="${i + 1}" data-vuelta-junta><p class="meta">La junta que tu CFO hizo solo el ${fecha(v.junta)}.</p><details><summary>Ver la junta</summary><div class="cuerpo"><p style="white-space:pre-wrap">${esc(v.respuesta)}</p></div></details></li>`
    : `<li data-vuelta="${i + 1}"><p class="meta">Tú: ${esc(v.pregunta)}</p><p style="white-space:pre-wrap">${esc(v.respuesta)}</p></li>`;
  const hilo_html = vueltas.length ? `<ol data-consulta-cfo-hilo class="sem-lista">${vueltas.map(vuelta).join('')}</ol>` : '';
  const nombres = consulta?.nombresReales ? 'En los totales del libro el modelo sólo vio seudónimos (tarjeta A, préstamo 1); finco puso tus nombres en esta pantalla.' : 'En los totales del libro, los nombres de tus deudas siguen como seudónimos (tarjeta A, préstamo 1).';
  const memoria = `Esta conversación vive sólo en la memoria de finco: hasta ${MAX_VUELTAS} vueltas, se borra tras ${VIDA_SIN_USO_MS / 60000} minutos sin uso, al cerrar finco o con «Empezar de nuevo», y no se guarda en disco. Cada pregunta nueva vuelve a mandar las vueltas anteriores a Anthropic.`;
  if (sobreLaJunta) {
    resultado = `<article data-consulta-cfo-sobre-la-junta><p class="meta"><b>Conversación sobre la junta del ${fecha(consulta.sobreLaJunta)}.</b> Vuelta ${vueltas.length} de ${MAX_VUELTAS}. Abrirla no consultó al CFO ni gastó sobres.</p>${hilo_html}
<p class="meta">${nombres} ${memoria}</p></article>`;
  } else if (consulta?.ok) {
    const h = consulta.herramientas.length ? consulta.herramientas.map((x) => `<code>${esc(x)}</code>`).join(', ') : 'ninguna';
    const limitNotice = consulta.limitReason === 'tope-de-la-corrida' ? ' Se alcanzó el tope de la junta y una consulta se negó.' : ' Se alcanzó el tope del mes y una consulta se negó.';
    resultado = `<article data-consulta-cfo-respuesta><p class="meta"><b>Consulta, no veredicto.</b> Vuelta ${vueltas.length} de ${MAX_VUELTAS}.${consulta.hiloNuevoPorTope ? ' El hilo anterior llegó a su tope y esta pregunta abrió uno nuevo, sin lo anterior.' : ''}</p>${hilo_html}
<p class="meta">Herramientas que usó: ${h}. ${gastado(consulta)} de ${TOPE_SOBRES_POR_MES} al mes.${consulta.tope ? limitNotice : ''} ${nombres} ${memoria} Recargar vuelve a preguntar y gasta sobres.</p></article>`;
  } else if (consulta) {
    resultado = `${hilo_html}<p class="vacio" data-consulta-cfo-negada>⊘ ${esc(NEGATIVAS_DE_LA_CONSULTA[consulta.motivo] ?? NEGATIVAS_DE_LA_CONSULTA['sin-respuesta'])}${consulta.sobres ? ` ${gastado(consulta)} antes de fallar.` : ''}</p>`;
  }
  const nuevo = hilo ? `<form method="post" action="${RUTAS.semanaPreguntar}" data-consulta-cfo-nuevo>${oculto('hilo', hilo)}${oculto('nuevo', '1')}<button class="otra" type="submit">Empezar de nuevo</button></form>` : '';
  return `<section class="caja" data-consulta-cfo><h2>Pregúntale a tu CFO</h2>
<p class="meta">Lo que preguntes y los totales que el CFO consulte salen a Anthropic, gastando de tus ${TOPE_SOBRES_POR_MES} sobres al mes. Los totales del libro salen en el sobre del asesor, bajo nombres inventados; de las condiciones de abajo, sólo la promesa de nombres inventados se refiere al libro. Lo que tú escribes sale tal como lo escribes, con los nombres, montos y fechas que lleve. Antes de salir, finco frena la pregunta si reconoce un posible dato sensible, por ejemplo un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta.</p>${condicionesHtml(esc)}${resultado}${form}${nuevo}</section>`;
}
export function paginaSemana(e) {
  const s = e.semana, f = s.foto, antes = s.anterior, c = s.comparacion, r = s.recomendacion;
  const primera = c.estado === 'primera-revision' ? '<p class="vacio">Primera revisión: guarda esta foto; se comparará cuando tenga al menos siete días.</p>' : `<p>Desde ${fecha(c.desde)} hasta ${fecha(f.hoy)}.</p>`;
  const cambios = `<section class="caja"><h2>Qué cambió</h2>${primera}<ul class="sem-lista">
${fila(nombreDeTablero('deuda-total'), f.deuda, antes?.deuda, c.deuda)}
${fila('Esta quincena · gasto libre', f.gasto, c.gasto === 'ventana-distinta' ? null : antes?.gasto, c.gasto)}
${fila('Esta quincena · tope', f.tope, c.tope === 'ventana-distinta' ? null : antes?.tope, c.tope)}
<li><b>Este mes · gasto libre contra el tope</b><div>${monto(f.gasto_mes)} de ${monto(f.tope_mes)}</div></li>${s.avisos_de_limite ? `<li data-avisos-limite><b>Tus límites este mes</b>${listaDeAvisos(s.avisos_de_limite)}</li>` : ''}</ul>
<h3>Huecos nuevos</h3>${c.huecos_nuevos == null ? '<p class="vacio">⊘ Sin referencia anterior para comparar huecos.</p>' : c.huecos_nuevos.length ? `<ul>${c.huecos_nuevos.map(identidadHueco).join('')}</ul>` : '<p>No hay huecos nuevos respecto de la revisión anterior.</p>'}<p><a class="sem-ir" href="${PASO_CONFIRMAR_UN_DATO}">Confirmar un dato →</a></p></section>`;
  const ag = f.agenda;
  const eventos = ag.eventos.filter((x) => (x.clase === 'limite' || x.entidad === 'seguro' || x.clase === 'corte') && (x.entidad !== 'tarjeta' || ag.compuerta.estado === 'confiable'));
  const agenda = `<section class="caja"><h2>Los próximos catorce días</h2>
<p class="meta">${ag.compuerta.estado === 'confiable' ? '✓ Fechas de tarjetas verificadas.' : ag.compuerta.estado === 'sin-datos' ? '⊘ Sin datos de fechas de tarjetas.' : `⚠ Fechas de tarjetas sin confirmar: <a href="${PASO_CONFIRMAR_UN_DATO}">confirma esos datos en Tu registro</a>.`}</p>
<ul class="sem-lista">${eventos.map((x) => `<li>${fecha(x.fecha)} · ${esc(x.clase === 'corte' ? 'Corte' : 'Vence')} · ${esc(nombreDeEntidad(x.entidad))} · ${esc(x.etiqueta)}${x.monto ? `<div>${monto(x.monto)}</div>` : ''}</li>`).join('')}</ul>
${!eventos.length ? '<p class="vacio">No hay fechas conocidas en esta ventana; revisa abajo lo que sigue sin fecha.</p>' : ''}
${ag.sin_fecha.length ? `<h3>⊘ Sin fecha</h3><ul>${ag.sin_fecha.map((x) => `<li>${esc(x.etiqueta)} · ${esc(x.glosa)}</li>`).join('')}</ul>` : ''}</section>`;
  const evidencia = r.evidencia.map((x) => `<li>${x.etiqueta ? esc(x.etiqueta) : ''}${x.fecha ? ` · ${fecha(x.fecha)}` : ''}${x.monto ? ` · ${monto(x.monto)}` : ''}${x.ultima !== undefined ? (x.ultima == null ? '⊘ No hay fecha conocida del export.' : `Export con movimientos hasta ${fecha(x.ultima)}.`) : ''}${ATENCION_DE_SUSCRIPCIONES[x.estado] ? esc(ATENCION_DE_SUSCRIPCIONES[x.estado](x.n)) : ''}</li>`).join('');
  const recomendacion = `<section class="caja"><h2>Una recomendación para esta semana</h2><p><b>${esc(r.texto)}</b></p><p>${esc(r.porque)}</p><ul>${evidencia}</ul><p><a class="sem-ir" href="${esc(r.destino)}">${esc(botonA(r.destino))} para revisarlo →</a></p>
<details><summary>Cómo se eligió</summary><ol>${s.reglas.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p>${esc(r.regla)}</p><p>${esc(r.limites)}</p></details>
${respuestaForm()}<form method="post" action="${RUTAS.semanaSimular}"><button class="otra" type="submit">Sólo guardar esta revisión</button></form></section>`;
  const pendientes = s.historia.pendientes.length ? `<section class="caja"><h2>Pendiente de revisiones anteriores</h2>${s.historia.pendientes.map((p) => `<article data-pendiente="${p.id}"><p>${fecha(p.fecha)} · ${esc(p.recomendacion.texto)}</p><p>${p.respuesta ? 'Después' : 'Sin respuesta'}${p.porque ? ` · ${esc(p.porque)}` : ''}</p>${respuestaForm(p.id)}</article>`).join('')}</section>` : '';
  const historial = s.historia.revisiones.length ? `<details><summary>Tu bitácora de decisiones</summary>${s.historia.revisiones.map((p) => `<p>${fecha(p.fecha)} · ${esc(p.recomendacion.texto)} · ${esc(ESTADOS[p.respuesta] ?? 'sin respuesta')}${p.porque ? ` · ${esc(p.porque)}` : ''}</p>`).join('')}</details>` : '';
  const p = e.simulacion;
  const sim = p?.ok ? `<section class="caja sim"><h2>Antes de guardar</h2><p>${p.pedido.revision ? 'Responder a la revisión pendiente.' : esc(r.texto)}</p><p>${esc(ESTADOS[p.pedido.respuesta] ?? 'Sólo guardar revisión')}${p.pedido.porque ? ` · ${esc(p.pedido.porque)}` : ''}</p>
<form method="post" action="${RUTAS.semanaGuardar}">${oculto('token', p.token)}${oculto('revision', p.pedido.revision ?? '')}${oculto('respuesta', p.pedido.respuesta ?? '')}${oculto('porque', p.pedido.porque)}<button class="k-boton is-filled" type="submit">Guardar en mi bitácora</button></form></section>` : '';
  return pagina({ titulo: 'finco · tu semana', encabezado: 'Tu semana', ceja: "Tu hogar", actual: 'tablero', volver: { href: RUTAS.tablero, texto: "Volver al tablero" },
    cuerpo: `<p class="meta">${esc(f.cobertura.frase)} · la actividad es provisional y no cubre el efectivo ni los movimientos que faltan.</p>${sim}${tablero(s.asuntos ?? [])}${juntaDeLaSemana(e.junta, hiloVivo(e.consulta))}${consultaAlCfo(e.consulta)}${hechoPorElCfo(s.cfo)}${pendientes}${recomendacion}${cambios}${agenda}${historial}`,
    css: '.asu-estado{font-size:var(--t-xs);font-weight:600}.sem-ir{display:inline-flex;align-items:center;min-height:44px}.sem-lista{list-style:none;padding:0}.sem-lista>li{padding:12px 0;border-top:1px solid var(--linea)}.sem-monto{font-family:var(--t-cifra);font-weight:600;font-size:var(--t-md);font-variant-numeric:tabular-nums}article+article{border-top:1px solid var(--linea);margin-top:16px}label{display:block;margin:10px 0}input,select{max-width:100%}',
    acuse: e.acuse, huecos: e.huecos });
}
