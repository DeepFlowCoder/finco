// Vista pura de la revisión. Los veredictos y la recomendación llegan ya elegidos.
import { esc } from '../../pagina-local.mjs';
import { RUTAS, PASO_CONFIRMAR_UN_DATO } from '../contrato.mjs';
import { pagina, oculto, pesos, fecha, GUARDA_RECIBIR } from './marco.mjs';
import { nombreDeCampo, nombreDeEntidad, nombreDeTablero, nombreDeCarpeta, nombreDeCategoria, mesCorto } from '../../nombres-del-hogar.mjs';
import { hoyLocal } from '../../fecha-local.mjs';
import { listaDeAvisos } from '../../avisos-de-limite.mjs';
import { JUECES, NOMBRES_DE_ESTADO, ESTADOS_DE_ASUNTO, botonA, AVISO_DE_CORTE } from '../../asuntos-cfo.mjs';
import { REFUSALS, envelopesUsed, UNKNOWN_USAGE } from './cfo-words.mjs';
import { TOPE_SOBRES_POR_MES } from '../../asesor/bitacora.mjs';
import { condicionesHtml } from '../../asesor/condiciones.mjs';
import { fraseSemanalDeCobertura } from '../../cobertura-declarada.mjs';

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
// A figure of a due date: the amount alone (its origin is one tap away in «Cómo se eligió» and «Los próximos catorce días»); a gap stays a gap.
const cifra = (c) => c?.estado === 'sin-dato' || !Number.isInteger(c?.centavos)
  ? '<span class="marca-hueco">⊘ sin dato</span>'
  : `<span class="sem-monto">${esc(pesos(c.centavos, { formato: 'pago' }))}</span>`;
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
// The amounts of a due date, as «Próximos 7 días» reads them: what avoids interest first and the minimum second; after a
// partial mark, the matter's own cells (what is left). A cell the judge could not fill stays a gap, never a zero.
function montosDeVencimiento(a, eventos) {
  const e = eventos.find((x) => x.clase === 'limite' && x.etiqueta === a.ref.etiqueta && x.fecha === a.fecha);
  const bruto = { principal: e ? (e.pngi ?? e.monto ?? null) : null, minimo: e?.minimo ?? null };
  return a.parcial ? { principal: a.parcial.principal ?? bruto.principal, minimo: a.parcial.minimo ?? bruto.minimo } : bruto;
}
// One row per matter. A due card or loan carries its date, amount and minimum and leads to «Ya lo pagué»; a cut-off is a
// notice with nothing to press; the rest keep the judge that raised them. The state is not a chip: only «Hecho» gets a group.
function filaDeAsunto(a, eventos) {
  const atributos = `data-asunto="${esc(a.id)}" data-estado="${a.estado}"`;
  if (a.aviso) {
    return `<li ${atributos} data-aviso><b>Corta ${esc(a.ref.etiqueta)}</b>${a.fecha ? ` · ${fecha(a.fecha)}` : ''}<p class="meta">${esc(AVISO_DE_CORTE)}</p></li>`;
  }
  if (a.juez === 'agenda' && a.estado !== 'hecho' && a.ref.clase === 'limite') {
    const { principal, minimo } = montosDeVencimiento(a, eventos);
    const pagable = a.ref.entidad === 'tarjeta' || a.ref.entidad === 'prestamo';
    const detalle = a.ref.entidad === 'tarjeta' ? `fecha límite · mínimo ${cifra(minimo)}` : a.ref.entidad === 'prestamo' ? 'fecha límite · tu mensualidad' : 'fecha límite';
    return `<li ${atributos}><b>Paga ${esc(a.ref.etiqueta)}</b> · ${fecha(a.fecha)} · ${cifra(principal)}<p class="meta">${detalle}</p>
<p><a class="sem-ir" href="${esc(a.destino)}">${pagable ? 'Ya lo pagué' : esc(a.boton)} →</a></p></li>`;
  }
  const origen = `Viene de: ${esc(JUECES[a.juez])}`;
  const nota = [a.estado === 'decide-tu' ? 'decide tú' : null, a.nota ? esc(a.nota) : null].filter(Boolean).join(' · ');
  return `<li ${atributos}><b>${esc(a.titulo)}</b>${a.fecha ? ` · ${fecha(a.fecha)}` : ''}
<p class="meta">${origen}${nota ? ` · ${nota}` : ''}</p><p><a class="sem-ir" href="${esc(a.destino)}"${a.destino === RUTAS.estados ? GUARDA_RECIBIR : ""}>${esc(a.boton)} →</a></p></li>`;
}
function tablero(asuntos, eventos) {
  // The judges' order inside each state is kept; the states keep the order of `ESTADOS_DE_ASUNTO`, with «Hecho» last.
  const porEstado = ESTADOS_DE_ASUNTO.flatMap((est) => asuntos.filter((a) => a.estado === est));
  const abiertos_ = porEstado.filter((a) => a.estado !== 'hecho');
  const hechos = porEstado.filter((a) => a.estado === 'hecho');
  const n = abiertos_.length;
  return `<section class="caja" data-tablero-cfo><h2>Tus asuntos abiertos</h2>${n ? `<p>${n === 1 ? 'Hay un asunto abierto' : `Hay ${n} asuntos abiertos`}. Cada uno sigue abierto hasta que su sección lo dé por resuelto.</p>` : '<p>No hay asuntos abiertos hoy.</p>'}
${n ? `<ul class="sem-lista">${abiertos_.map((a) => filaDeAsunto(a, eventos)).join('')}</ul>` : ''}${hechos.length ? `<h3>${esc(NOMBRES_DE_ESTADO.hecho)}</h3><ul class="sem-lista">${hechos.map((a) => filaDeAsunto(a, eventos)).join('')}</ul>` : ''}</section>`;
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
function juntaDeLaSemana(junta) {
  if (!junta?.existe) return '';
  const aviso = '<p class="meta">Consulta del CFO, no veredicto.';
  if (!junta.ok || !junta.junta.ok) {
    const j = junta.junta;
    const motivo = esc(REFUSALS[junta.ok ? j.motivo : junta.motivo] ?? REFUSALS['sin-respuesta']);
    return `<section class="caja" data-junta-cfo-negada><h2>La junta de tu CFO</h2>${aviso}${junta.ok ? ` Del ${fecha(j.fecha)}.` : ''}</p><p class="vacio">⊘ ${motivo}${junta.ok && j.sobres === null ? ` ${UNKNOWN_USAGE}` : junta.ok && j.sobres ? ` ${envelopesUsed(j.sobres)} antes de fallar.` : ''}</p></section>`;
  }
  const j = junta.junta;
  const h = j.herramientas?.length ? j.herramientas.map((x) => `<code>${esc(x)}</code>`).join(', ') : 'ninguna';
  const preguntar = junta.nombresReales ? `<a class="sem-ir" data-junta-cfo-preguntar href="${RUTAS.cfo}?junta=1">Preguntar sobre esta junta →</a>` : '';
  return `<section class="caja" data-junta-cfo><h2>La junta de tu CFO</h2>${aviso} La hizo solo el ${fecha(j.fecha)}.</p><p style="white-space:pre-wrap">${esc(j.respuesta)}</p>
<p class="meta">${j.sobres === null ? UNKNOWN_USAGE : `Herramientas que usó: ${h}. ${envelopesUsed(j.sobres)} de ${TOPE_SOBRES_POR_MES} al mes.`}${j.tope ? ' Se alcanzó un tope y una llamada se negó.' : ''} ${junta.nombresReales ? 'El modelo sólo vio seudónimos (tarjeta A, préstamo 1); finco puso tus nombres en esta pantalla.' : junta.deudasCambiaron ? 'Tus deudas cambiaron desde la junta (alguna se agregó, se dio de baja o se renombró), así que van como seudónimos (tarjeta A, préstamo 1): el orden ya no es el de ese día. Por eso tampoco se puede preguntar sobre ella; «Junta completa», en Tu CFO, hace una nueva.' : 'Los nombres de tus deudas siguen como seudónimos (tarjeta A, préstamo 1).'} Sólo se guarda la última junta, en esta Mac; la siguiente la reemplaza.</p>${condicionesHtml(esc)}${preguntar}</section>`;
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
  // The recommended payment is said as a sentence with its amount and date; the judge's own wording moves into «Cómo se eligió».
  const pago = r.id === 'pagar-sin-intereses' ? r.evidencia[0] : null;
  const cuerpoRec = pago
    ? `<p>${cifra(pago.pngi ?? pago.monto)} antes del ${fecha(pago.fecha)}, para no generar intereses.</p><p><a class="sem-ir" href="${esc(r.destino)}">Marcarlo en «Ya lo pagué» →</a></p>`
    : `<p>${esc(r.porque)}</p><ul>${evidencia}</ul><p><a class="sem-ir" href="${esc(r.destino)}">${esc(botonA(r.destino))} para revisarlo →</a></p>`;
  const recomendacion = `<section class="caja" data-recomendacion><h2>${pago ? `Esta semana: paga ${esc(pago.etiqueta)}` : esc(r.texto)}</h2>${cuerpoRec}
<details><summary>Cómo se eligió</summary>${pago ? `<p>${esc(r.porque)}</p>` : ''}<ol>${s.reglas.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p>${esc(r.regla)}</p><p>${esc(r.limites)}</p></details>
${respuestaForm()}<form method="post" action="${RUTAS.semanaSimular}"><button class="otra" type="submit">Sólo guardar esta revisión</button></form></section>`;
  const pendientes = s.historia.pendientes.length ? `<section class="caja"><h2>Pendiente de revisiones anteriores</h2>${s.historia.pendientes.map((p) => `<article data-pendiente="${p.id}"><p>${fecha(p.fecha)} · ${esc(p.recomendacion.texto)}</p><p>${p.respuesta ? 'Después' : 'Sin respuesta'}${p.porque ? ` · ${esc(p.porque)}` : ''}</p>${respuestaForm(p.id)}</article>`).join('')}</section>` : '';
  const historial = s.historia.revisiones.length ? `<details><summary>Tu bitácora de decisiones</summary>${s.historia.revisiones.map((p) => `<p>${fecha(p.fecha)} · ${esc(p.recomendacion.texto)} · ${esc(ESTADOS[p.respuesta] ?? 'sin respuesta')}${p.porque ? ` · ${esc(p.porque)}` : ''}</p>`).join('')}</details>` : '';
  // The open recommendation is the headline above; repeating it as a matter would list the same payment twice.
  const asuntos = tablero((s.asuntos ?? []).filter((a) => a.id !== `semanal|${r.id}`), f.agenda.eventos);
  const p = e.simulacion;
  const sim = p?.ok ? `<section class="caja sim"><h2>Antes de guardar</h2><p>${p.pedido.revision ? 'Responder a la revisión pendiente.' : esc(r.texto)}</p><p>${esc(ESTADOS[p.pedido.respuesta] ?? 'Sólo guardar revisión')}${p.pedido.porque ? ` · ${esc(p.pedido.porque)}` : ''}</p>
<form method="post" action="${RUTAS.semanaGuardar}">${oculto('token', p.token)}${oculto('revision', p.pedido.revision ?? '')}${oculto('respuesta', p.pedido.respuesta ?? '')}${oculto('porque', p.pedido.porque)}<button class="k-boton is-filled" type="submit">Guardar en mi bitácora</button></form></section>` : '';
  return pagina({ titulo: 'finco · tu semana', encabezado: 'Tu semana', ceja: "Tu hogar", actual: 'tablero', volver: { href: RUTAS.tablero, texto: "Volver al tablero" },
    cuerpo: `<p class="meta">${esc(fraseSemanalDeCobertura(f.cobertura))}</p>${sim}${recomendacion}${pendientes}${asuntos}${juntaDeLaSemana(e.junta)}<p><a class="sem-ir" data-consulta-cfo href="${RUTAS.cfo}">Pregúntale a tu CFO →</a></p>${hechoPorElCfo(s.cfo)}${cambios}${agenda}${historial}`,
    css: '.asu-estado{font-size:var(--t-xs);font-weight:600}.sem-ir{display:inline-flex;align-items:center;min-height:44px}.sem-lista{list-style:none;padding:0}.sem-lista>li{padding:12px 0;border-top:1px solid var(--linea)}.sem-monto{font-family:var(--t-cifra);font-weight:600;font-size:var(--t-md);font-variant-numeric:tabular-nums}article+article{border-top:1px solid var(--linea);margin-top:16px}label{display:block;margin:10px 0}input,select{max-width:100%}',
    acuse: e.acuse, huecos: e.huecos });
}
