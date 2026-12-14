// I8 · Vista pura de «Anota un gasto», con el kit común y formularios GET/POST, sin JavaScript.
import { esc, panel, franja } from '../../pagina-local.mjs';
import { RUTAS } from '../contrato.mjs';
import { pagina, oculto, pesos, fecha } from './marco.mjs';
import { listaDeAvisos } from '../../avisos-de-limite.mjs';

const CSS = `
.ag-hoja{display:grid;gap:20px}.ag-hoja p{margin:0}.ag-hoja form{margin:0;display:grid;gap:16px}
.ag-hoja .ag-campos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.ag-hoja .k-par{align-items:start}.ag-hoja .ag-ancho{grid-column:1/-1}
.ag-hoja label{display:flex;flex-direction:column;gap:6px;font-size:14px;color:var(--t-tinta)}
.ag-hoja input,.ag-hoja select,.ag-hoja textarea{width:100%;min-width:0;min-height:48px;font-size:16px}.ag-hoja textarea{resize:vertical;font-family:inherit}
.ag-hoja select{white-space:normal}.ag-hoja .ag-glosa{font-size:14px;color:var(--t-suave)}
.ag-hoja label.marcar{display:flex;flex-direction:row;align-items:center;white-space:normal;min-height:44px;gap:12px;margin:0}
.ag-hoja label.marcar input{width:22px;height:22px;min-height:0;flex:none;margin:0;accent-color:var(--t-acento)}
.ag-hoja .ag-acciones{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.ag-hoja a{display:inline-flex;align-items:center;min-height:44px}.ag-hoja button{margin:0;min-height:48px}
.ag-hoja dl{margin:0;display:grid;gap:0}.ag-hoja dl>div{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--t-linea)}
.ag-hoja dd{margin:0;flex-shrink:0;font-family:var(--t-cifra);font-weight:600;font-size:var(--t-md);font-variant-numeric:tabular-nums}.ag-hoja dt{font-size:14px;min-width:0;overflow-wrap:anywhere}
.ag-hoja .ag-total dd{font-size:var(--t-xl);font-weight:600}
.ag-hoja .ag-espera{border-left:3px solid var(--t-ojo);padding:12px;font-size:14px}
.ag-hoja ul.ag-lista{list-style:none;margin:0;padding:0;display:grid;gap:0}
.ag-hoja ul.ag-lista>li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 16px;padding:12px 0;border-bottom:1px solid var(--t-linea)}
.ag-hoja .ag-que{font-size:var(--t-md);overflow-wrap:anywhere}.ag-hoja .ag-monto{font-family:var(--t-cifra);font-weight:600;font-size:var(--t-md);text-align:right;font-variant-numeric:tabular-nums}
.ag-hoja .ag-sub{grid-column:1/-1;font-size:14px;color:var(--t-suave)}
.ag-hoja .ag-botones{grid-column:1/-1;display:flex;gap:12px;flex-wrap:wrap}
.ag-hoja .ag-cuenta{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:14px}
.ag-hoja #ag-casados li>*{grid-column:1/-1}
.ag-hoja .ag-conectar{display:grid;gap:12px}.ag-hoja .ag-conectar a{justify-self:start;justify-content:center;border:1px solid currentColor;border-radius:8px;padding:0 16px;font-size:var(--t-md);text-decoration:none}
@media(max-width:760px){.ag-hoja .ag-campos{grid-template-columns:minmax(0,1fr)}.ag-hoja dl>div{flex-wrap:wrap}.ag-hoja .ag-botones form,.ag-hoja .ag-botones button{width:100%}}
`;
const opcion = (v, nombre, actual) => `<option value="${esc(v)}"${v === actual ? ' selected' : ''}>${esc(nombre)}</option>`;
const input = (nombre, titulo, p, atributos = '', clase = '') => `<label${clase ? ` class="${clase}"` : ''}>${esc(titulo)}<input name="${esc(nombre)}" value="${esc(p[nombre] ?? '')}" autocomplete="off" ${atributos}></label>`;
const fila = (titulo, valor, clase = '') => `<div${clase ? ` class="${clase}"` : ''}><dt>${titulo}</dt><dd>${valor}</dd></div>`;
const dinero = (a) => `${pesos(a.centavos)}${a.moneda === 'MXN' ? '' : ` ${esc(a.moneda)}`}`;
const queEs = (a) => esc(a.concepto ?? 'Sin concepto');
const sub = (a) => `${fecha(a.fecha)} · ${esc(a.nombre_medio)} · ${esc(a.nombre_categoria)} · anotado por ${esc(a.autor)}`;
const NOMBRES_CASADO = Object.freeze({ vincular: 'Confirmar que es la misma compra', distintos: 'Son compras distintas', revertir: 'Reabrir esta coincidencia' });
function comparacion(p) {
  return `<dl>${[p.a, p.b].map((o) => fila(`${esc(o.fuente)} · ${fecha(o.fecha)}<br><span class="ag-glosa">${esc(o.medio)} · ${esc(o.concepto)}</span>`, `${pesos(Math.abs(o.centavos))} ${esc(o.moneda)}`)).join('')}</dl>`;
}
function formularioCasado(p, op, token = null) {
  return `<form method="post" action="${token ? RUTAS.anotarGuardar : RUTAS.anotarSimular}">${oculto('op', op)}${oculto('izquierda', p.izquierda)}${oculto('derecha', p.derecha)}${token ? oculto('token', token) : ''}<button class="${token ? 'k-boton is-filled' : 'otra'}" type="submit">${NOMBRES_CASADO[op]}</button></form>`;
}

function resumen(r) {
  const a = r.anotacion;
  const filas = [fila(`${queEs(a)}<br><span class="ag-glosa">${sub(a)}</span>`, dinero(a), 'ag-total')];
  const dup = r.duplicados.length
    ? `<p class="ag-espera">⊘ Ya hay ${r.duplicados.length === 1 ? 'una anotación igual' : `${r.duplicados.length} anotaciones iguales`}: mismo medio, fecha e importe (${r.duplicados.map((d) => `anotada por ${esc(d.autor)}`).join(', ')}). Si es la misma compra, no la guardes otra vez.</p>` : '';
  const efecto = r.op === 'retirar'
    ? '<p>Retirarla la saca de tu seguimiento provisional. Queda en el historial; no se borra.</p>'
    : `<p>${esc(a.glosa_estado)}.</p><p class="ag-glosa">Provisional: no es una fila del estado de cuenta ni entra a su cuadre, y no cambia tu presupuesto.</p>`;
  return `<dl>${filas.join('')}</dl>${dup}${efecto}`;
}

export function paginaAnotar(e) {
  const s = e.anotar;
  const p = e.pedido;
  const r = s.resultado;
  const titulo = r ? (e.simulacion ? (r.op === 'retirar' ? 'Antes de retirarla' : 'Antes de anotar el gasto') : (r.op === 'retirar' ? 'Anotación retirada' : 'Gasto anotado')) : '';
  const guardar = e.simulacion ? `<form method="post" action="${RUTAS.anotarGuardar}">${Object.entries(p).map(([k, v]) => oculto(k, v)).join('')}${oculto('op', r.op)}${r.op === 'retirar' ? oculto('id', String(r.anotacion.id)) : ''}${oculto('token', e.simulacion.token)}${r.duplicados.length ? '<label class="marcar"><input type="checkbox" name="otra" value="si">Sí, es otra compra</label>' : ''}<button class="k-boton is-filled" type="submit">${r.op === 'retirar' ? 'Retirar anotación' : 'Anotar gasto provisional'}</button></form>` : '';
  const av = e.avisos_de_limite;
  const avisos = av ? `<div data-avisos-limite style="border-left:3px solid var(--t-linea);padding:4px 12px"><p><b>Tus límites este mes</b></p>${listaDeAvisos(av)}<a href="${RUTAS.presupuesto}">Ver tu presupuesto →</a></div>` : '';
  const resultado = r ? panel(titulo, '', `${resumen(r)}${avisos}${guardar}`) : '';

  const c = e.conectarAtajo;
  const botonConectar = (texto) => `<form method="post" action="${RUTAS.atajoConectar}"><button type="submit">${texto}</button></form>`;
  const conectar = !c ? '' : c.enlace
    ? panel('Conectar el atajo «Gasto»', '', `<div class="ag-conectar"><p>Toca el botón: se abre Atajos y conecta este iPhone.</p><p><a href="${esc(c.enlace)}">Abrir «Gasto emparejar»</a></p><p class="ag-glosa">El enlace sirve una sola vez, sólo en este iPhone, y vence en 2 minutos. Si venció, pide otro.</p>${botonConectar('Pedir otro enlace')}</div>`)
    : panel('Atajo «Gasto»', '', `<p class="ag-glosa">Anota gastos dictando desde el iPhone. Si este iPhone aún no tiene el atajo conectado, conéctalo aquí.</p>${botonConectar('Conectar el atajo «Gasto»')}`);
  const corrigiendo = Boolean(p.sustituye);
  const medios = [opcion('', 'Elige con qué pagaste', p.medio), ...s.medios.map((m) => opcion(m.valor, m.nombre, p.medio))].join('');
  const categorias = [opcion('', 'Sin asignar', p.categoria), ...s.categorias.map((c) => opcion(c.id, c.nombre, p.categoria))].join('');
  const campos = `<div class="ag-campos">${input('fecha', 'Fecha', p, `type="date" required max="${esc(e.hoy)}"`)}${input('importe', 'Importe', p, 'inputmode="decimal" required')}`
    + `<label class="ag-ancho">Con qué pagaste<select name="medio" required>${medios}</select></label>`
    + `${input('concepto', 'Concepto (opcional)', p, 'maxlength="80"', 'ag-ancho')}`
    + `<label>Categoría (opcional)<select name="categoria">${categorias}</select></label>${input('moneda', 'Moneda (código de tres letras)', p, 'pattern="[A-Z]{3}" maxlength="3" required')}</div>`;
  const form = panel(corrigiendo ? 'Corrige la anotación' : p.linea ? 'Completa lo que falta' : 'Lo que compraste', '', `<form method="post" action="${RUTAS.anotarSimular}">${oculto('op', 'anotar')}${corrigiendo ? oculto('sustituye', p.sustituye) : ''}${p.linea ? oculto('linea', p.linea) : ''}${campos}<p class="ag-glosa">Quien anota queda identificado por su sesión. ${corrigiendo ? 'La corrección sustituye a la anotación anterior, que queda en el historial.' : 'Una compra en efectivo no espera un estado de tarjeta.'}</p><button class="k-boton is-preview" type="submit">Revisar gasto provisional</button></form>`);
  const linea = panel('Escríbelo en una línea', '', `<form method="post" action="${RUTAS.anotarLinea}"><label>Una línea por gasto<textarea name="texto" rows="3" maxlength="2000" autocomplete="off" placeholder="230 tacos amex ayer" required></textarea></label><p class="ag-glosa">Importe, qué fue y con qué pagaste («efectivo» o el nombre de una tarjeta o cuenta). La fecha es hoy, a menos que digas ayer, antier, un día de la semana o «3 dic». Lo que no se lee completo queda por revisar.</p><button type="submit">Anotar</button></form>`);
  const resultadosLinea = e.linea ? panel('Lo que leí', '', `<ul class="ag-lista">${e.linea.resultados.map((x) => (x.estado === 'anotada'
    ? `<li><span class="ag-que">${esc(x.resumen)}</span><span class="ag-monto">Anotado</span><span class="ag-sub">${esc(x.glosa_estado)}</span><span class="ag-botones"><form method="post" action="${RUTAS.anotarLineaRetirar}">${oculto('id', String(x.id))}<button class="otra" type="submit">Retirar</button></form></span></li>`
    : `<li><span class="ag-que">${esc(x.texto)}</span><span class="ag-monto">Por revisar</span><span class="ag-sub">${x.falta.map(esc).join(' ')}</span></li>`)).join('')}</ul>`) : '';
  const porRevisar = franja('ag-por-revisar', 'Por revisar', 'líneas que no se leyeron completas · no cuentan',
    s.por_revisar.length
      ? `<ul class="ag-lista">${s.por_revisar.map((l) => `<li><span class="ag-que">${esc(l.texto)}</span><span class="ag-monto">anotada por ${esc(l.autor)}</span><span class="ag-sub">${l.falta.map(esc).join(' ')}</span><span class="ag-botones"><form method="post" action="${RUTAS.anotarLineaCompletar}">${oculto('id', String(l.id))}<button type="submit">Completar</button></form><form method="post" action="${RUTAS.anotarLineaDescartar}">${oculto('id', String(l.id))}<button class="otra" type="submit">Descartar</button></form></span></li>`).join('')}</ul>`
      : '<p>No hay líneas por revisar.</p>');
  const lado = panel('Qué pasa con lo que anotas', '', '<p>Una compra cuenta una sola vez: primero el estado, después la actividad CSV y después tu anotación.</p><p>Se confirma sólo una coincidencia exacta y única. Si hay varias posibilidades o el importe difiere, queda por revisar y tu anotación no se suma encima de la compra del banco. Pasar la fecha del corte no la borra.</p><p class="ag-glosa">En efectivo, el retiro del cajero ya cuenta ese dinero; tu anotación dice en qué se fue. En otra moneda se conserva sin convertirla.</p>');
  const revision = e.revisionCasado;
  const confirmar = revision ? panel('Antes de guardar la revisión', '', `${comparacion(revision)}<p>${revision.op === 'vincular' ? 'La compra del banco contará una sola vez y conservarás tu anotación, autor y categoría.' : revision.op === 'distintos' ? 'Las dos compras se conservarán por separado. El seguimiento volverá a incluir la provisional.' : 'La coincidencia vuelve a revisión. La evidencia y tu anotación se conservan.'}</p>${formularioCasado(revision, revision.op, revision.token)}<a href="${RUTAS.anotar}">Dejar en espera →</a>`) : '';
  const pendientes = (s.casados ?? []).filter((p) => !p.vinculada && !p.rechazada);
  const vinculadas = (s.casados ?? []).filter((p) => p.vinculada);
  const rechazadas = (s.casados ?? []).filter((p) => p.rechazada);
  const pintarPar = (p) => `<li>${comparacion(p)}${p.vinculada ? '<p>Coincidencia confirmada · una sola compra.</p>' : p.rechazada ? '<p>Marcadas como compras distintas.</p>' : `<p class="ag-espera">${esc(p.motivo)}</p>`}<div class="ag-acciones">${p.vinculada || p.rechazada ? formularioCasado(p, 'revertir') : `${p.compatible ? formularioCasado(p, 'vincular') : ''}${formularioCasado(p, 'distintos')}`}</div></li>`;
  const casados = franja('ag-casados', 'Confirmar sin duplicar', 'estado · actividad CSV · anotación',
    `${pendientes.length ? `<p>Por revisar: ${pendientes.length}. Las compras del banco cuentan; las candidatas provisionales quedan en espera.</p><ul class="ag-lista">${pendientes.map(pintarPar).join('')}</ul>` : '<p>No hay coincidencias por resolver. Esto no demuestra que ya estén todos tus documentos.</p>'}${vinculadas.length ? `<details><summary>Coincidencias confirmadas: ${vinculadas.length}</summary><ul class="ag-lista">${vinculadas.map(pintarPar).join('')}</ul></details>` : ''}${rechazadas.length ? `<details><summary>Compras distintas: ${rechazadas.length}</summary><ul class="ag-lista">${rechazadas.map(pintarPar).join('')}</ul></details>` : ''}`);

  const conteo = s.estados.filter((x) => x.n > 0).map((x) => `<span>${esc(x.nombre)}: <b>${x.n}</b></span>`).join('');
  const lista = s.vigentes.map((a) => `<li><span class="ag-que">${queEs(a)}</span><span class="ag-monto">${dinero(a)}</span><span class="ag-sub">${sub(a)}<br>${esc(a.glosa_estado)}</span><span class="ag-botones">`
    + `<form method="post" action="${RUTAS.anotar}">${oculto('corregir', String(a.id))}<button class="otra" type="submit">Corregir</button></form>`
    + `<form method="post" action="${RUTAS.anotarSimular}">${oculto('op', 'retirar')}${oculto('id', String(a.id))}<button class="otra" type="submit">Retirar</button></form></span></li>`).join('');
  const anotados = franja('ag-anotados', 'Lo que has anotado', 'gastos provisionales vigentes', s.vigentes.length
    ? `<div class="ag-cuenta">${conteo}</div><ul class="ag-lista">${lista}</ul>`
    : '<p>Todavía no hay gastos anotados.</p>');

  return pagina({ actual: 'registro', titulo: 'finco · anotar gasto', encabezado: 'Anota un gasto', ceja: 'Tu registro · Actualizar hoy', css: CSS,
    cuerpo: `<div class="ag-hoja"><p>Anota una compra sin esperar el estado. Se conserva hasta poder contrastarla con el banco.</p>${conectar}${confirmar}${resultado}${linea}${resultadosLinea}${porRevisar}<div class="k-par">${form}${lado}</div>${casados}${anotados}<div class="ag-acciones"><a href="${RUTAS.registro}">Volver a Puesta a punto →</a><a href="${RUTAS.saldoHoy}">Aportar saldo de hoy →</a><a href="${RUTAS.anotar}?via=csv">Cargar actividad desde CSV →</a></div></div>`,
    acuse: e.acuse, huecos: e.huecos });
}
