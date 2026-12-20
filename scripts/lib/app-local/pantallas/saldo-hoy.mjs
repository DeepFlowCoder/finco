// I7 · Vista pura del acto de actualidad, con el kit común y formularios GET/POST.
// PP6 · La puerta simple del paso «saldo de hoy» (SPEC-onboarding§puesta-a-punto): tres tipos
// visibles en palabras (los dos restantes plegados), el comparable marcado de entrada, y el MISMO
// acto de I7 detrás — guarda byte a byte lo que `capturaDeSaldo` juzga.
import { esc, panel, franja } from '../../pagina-local.mjs';
import { RUTAS } from '../contrato.mjs';
import { pagina, oculto, pesos, fecha } from './marco.mjs';
import { mesLargo } from '../../fecha-palabras.mjs';

const CSS = `
.sh-hoja{display:grid;gap:20px}.sh-hoja p{margin:0}.sh-hoja form{margin:0;display:grid;gap:16px}
.sh-hoja .sh-campos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.sh-hoja .k-par{align-items:start}.sh-hoja label:has(select),.sh-hoja fieldset{grid-column:1/-1}
.sh-hoja fieldset{min-width:0;margin:0;padding:0;border:0}.sh-hoja legend{font-size:14px;margin-bottom:8px}
.sh-hoja label.marcar{display:flex;flex-direction:row;align-items:center;white-space:normal;min-height:44px;gap:12px;margin:0}
.sh-hoja label.marcar input{width:22px;height:22px;min-height:0;flex:none;margin:0;accent-color:var(--t-acento)}
.sh-hoja label{display:flex;flex-direction:column;gap:6px;font-size:14px;color:var(--t-tinta)}
.sh-hoja input,.sh-hoja select{width:100%;min-width:0;min-height:48px;font-size:16px}
.sh-hoja select{white-space:normal}.sh-hoja .sh-glosa{font-size:14px;color:var(--t-suave)}
.sh-hoja .sh-acciones{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.sh-hoja a{display:inline-flex;align-items:center;min-height:44px}.sh-hoja button{margin:0;min-height:48px}
.sh-hoja dl{margin:0;display:grid;gap:0}.sh-hoja dl>div{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--t-linea)}
.sh-hoja dd{margin:0;flex-shrink:0;font-family:var(--t-cifra);font-weight:600;font-size:var(--t-md);font-variant-numeric:tabular-nums}.sh-hoja dt{font-size:14px}
.sh-hoja .sh-total{font-weight:600}.sh-hoja .sh-total dd{font-size:var(--t-xl)}
.sh-hoja summary{min-height:48px}.sh-hoja .sh-dentro{padding:0 16px 16px;display:grid;gap:16px}
.sh-hoja .sh-espera{border-left:3px solid var(--t-ojo);padding:12px;font-size:14px}
.sh-hoja .sh-cuenta{display:flex;justify-content:space-between;gap:16px;align-items:center;flex-wrap:wrap}
.sh-hoja .sh-op{align-items:flex-start}.sh-hoja .sh-op span{display:grid;gap:2px;min-width:0}
.sh-hoja .sh-op small{font-size:13px;color:var(--t-suave);white-space:normal}
@media(max-width:760px){.sh-hoja .sh-campos{grid-template-columns:minmax(0,1fr)}.sh-hoja dl>div{flex-wrap:wrap}.sh-hoja .sh-cuenta form{width:100%}}
`;
// PP6 · Los nombres en palabras de los cinco tipos de I7 (la llave cerrada es la de TIPOS_SALDO_HOY;
// acá sólo se DICE). Tres se ven de entrada por entidad; los otros dos van plegados.
const NOMBRE_DE_TIPO = Object.freeze({
  'deuda-total': ['Lo que debo en total', '«Saldo actual» o «Saldo total». Es el que más sirve.'],
  'saldo-contable': ['Lo que tengo contabilizado', '«Saldo» o «Saldo del día», ya asentado. Es el que más sirve.'],
  disponible: ['Lo disponible', 'Lo guardamos, pero no se compara con el saldo contabilizado.'],
  pngi: ['Lo que pago para no generar intereses', 'Lo guardamos, pero no se compara con el saldo total.'],
  desconocido: ['No sé cuál es', 'Lo guardamos y no calculamos nada con él.'],
});
const TIPOS_VISIBLES = Object.freeze({
  tarjeta: Object.freeze(['deuda-total', 'pngi', 'desconocido']),
  cuenta: Object.freeze(['saldo-contable', 'disponible', 'desconocido']),
});
const opcion = (v, nombre, actual) => `<option value="${esc(v)}"${v === actual ? ' selected' : ''}>${esc(nombre)}</option>`;
const elegir = (nombre, titulo, opciones, valor) => ['alcance', 'tratamiento'].includes(nombre)
  ? `<fieldset><legend>${esc(titulo)}</legend>${opciones.map(([v, n]) => `<label class="marcar"><input type="radio" name="${esc(nombre)}" value="${esc(v)}"${v === valor ? ' checked' : ''}>${esc(n)}</label>`).join('')}</fieldset>`
  : `<label>${esc(titulo)}<select name="${esc(nombre)}">${opciones.map(([v, n]) => opcion(v, n, valor)).join('')}</select></label>`;
const input = (nombre, titulo, p, atributos = '') => `<label>${esc(titulo)}<input name="${esc(nombre)}" value="${esc(p[nombre] ?? '')}" autocomplete="off" ${atributos}></label>`;
const fila = (titulo, valor) => `<div><dt>${esc(titulo)}</dt><dd>${valor}</dd></div>`;
const dinero = (n, moneda) => `${pesos(n)} ${esc(moneda)}`;

/** El tipo de saldo como tres opciones en palabras + dos plegadas (PP6). La llave viaja intacta al acto. */
function elegirTipo(elegida, tipos, valor) {
  const visibles = TIPOS_VISIBLES[elegida.entidad] ?? TIPOS_VISIBLES.tarjeta;
  const nombreDe = (t) => NOMBRE_DE_TIPO[t] ?? [tipos.find(([k]) => k === t)?.[1] ?? t, null];
  const opcion = (t) => {
    const [nombre, ayuda] = nombreDe(t);
    return `<label class="marcar sh-op"><input type="radio" name="tipo" value="${esc(t)}"${t === valor ? ' checked' : ''}><span><b>${esc(nombre)}</b>${ayuda ? `<small>${esc(ayuda)}</small>` : ''}</span></label>`;
  };
  const plegados = tipos.map(([t]) => t).filter((t) => !visibles.includes(t));
  return `<fieldset><legend>¿Qué número de la app es?</legend>${visibles.map(opcion).join('')}<details class="sh-tipos"><summary>Otro tipo de saldo</summary><div class="sh-dentro">${plegados.map(opcion).join('')}</div></details></fieldset>`;
}

function comparacion(s) {
  const { observacion: o, puente: p, glosa, componentes } = s;
  const base = o.base;
  const filas = [fila('Saldo copiado del portal', dinero(o.centavos, o.moneda))];
  if (base) filas.unshift(fila(`Saldo del estado · ${mesLargo(base.periodo)}`, dinero(base.centavos, o.moneda_corte ?? 'moneda por confirmar')));
  if (p.neto_centavos !== null) filas.push(fila('Cambio neto · hoy menos corte', dinero(p.neto_centavos, o.moneda)));
  if (p.consumo_centavos !== null) {
    for (const c of componentes) filas.push(fila(c.nombre, dinero(o.componentes[c.campo], o.moneda)));
    filas.push(`<div class="sh-total"><dt>Consumo estimado del periodo</dt><dd>${dinero(p.consumo_centavos, o.moneda)}</dd></div>`);
  }
  return `<p class="sh-glosa">Portal del banco · capturado por ${esc(o.autor ?? 'ti')} · al ${fecha(o.fecha)}. Alcance y componentes declarados por ti.</p>
<dl>${filas.join('')}</dl>${glosa ? `<p class="sh-espera">⊘ ${esc(glosa)} Consumo: no estimable con estos datos.</p>` : '<p class="sh-glosa">Estimación bajo los componentes declarados: no certifica el consumo del periodo.</p>'}
<p>Esta comparación orienta. No crea movimientos ni categorías y no se suma al presupuesto.</p>`;
}

export function paginaSaldoHoy(e) {
  const s = e.saldo;
  const p = e.pedido;
  const elegida = s.elegida;
  const elegirCuenta = s.cuentas.map((c) => `<div class="sh-cuenta"><b>${esc(c.etiqueta)}</b><form method="post" action="${RUTAS.saldoHoy}">${oculto('entidad', c.entidad)}${oculto('etiqueta', c.etiqueta)}<button class="otra" type="submit">Actualizar hoy</button></form>${c.esperas.map((o) => `<form method="post" action="${RUTAS.saldoHoy}">${oculto('entidad', c.entidad)}${oculto('etiqueta', c.etiqueta)}${oculto('retomar_fecha', o.fecha)}<button class="otra" type="submit">Retomar captura del ${fecha(o.fecha)}</button></form>`).join('')}</div>`).join('');
  const resultado = s.resultado ? panel(e.simulacion ? 'Antes de guardar' : 'La observación guardada', '', `${comparacion(s.resultado)}${e.simulacion ? `<form method="post" action="${RUTAS.saldoHoyGuardar}">${Object.entries(p).map(([k, v]) => oculto(k, v)).join('')}${oculto('token', e.simulacion.token)}<button class="k-boton is-filled" type="submit">Guardar observación${s.resultado.puente.estado === 'en-espera' ? ' en espera' : ''}</button></form>` : ''}`) : '';
  let form = '';
  if (elegida) {
    const base = elegida.base;
    const resumen = base ? `<dl>${fila(`Estado de ${mesLargo(base.periodo)}`, pesos(base.centavos))}</dl><p class="sh-glosa">${esc(s.nombreBase)} · moneda y fecha del corte por confirmar abajo. El saldo del corte se conserva.</p>` : '<p class="sh-espera">⊘ Falta un saldo de corte utilizable. Puedes guardar la observación en espera.</p>';
    const campos = `<div class="sh-campos">${input('saldo', 'Saldo del portal (admite saldo a favor)', p, 'inputmode="decimal" required')}${input('fecha', 'Fecha de la observación', p, `type="date" required max="${esc(e.hoy)}"`)}${input('moneda', 'Moneda del portal (código de tres letras)', p, 'pattern="[A-Z]{3}" maxlength="3" required')}${elegir('pendientes', 'Operaciones pendientes', [['desconocidos', 'No sé si están incluidas'], ['excluidos', 'No están incluidas en este saldo'], ['incluidos', 'Este saldo incluye pendientes']], p.pendientes)}</div>`;
    const alcance = `<div class="sh-campos">${input('fecha_corte', 'Fecha de corte que dice ese estado', p, 'type="date"')}${input('moneda_corte', 'Moneda que dice ese estado', p, 'pattern="[A-Z]{3}" maxlength="3"')}${elegir('alcance', '¿Es el mismo tipo de saldo en ambas fechas?', [['desconocido', 'Todavía no lo sé'], ['equivalente', s.confirmacionAlcance]], p.alcance)}${elegida.entidad === 'tarjeta' ? elegir('tratamiento', 'MSI, disposiciones y diferimientos del periodo', [['desconocido', 'No conozco todos sus efectos'], ['conocido', 'Conozco sus efectos; están en los ajustes']], p.tratamiento) : oculto('tratamiento', 'desconocido')}</div>`;
    const componentes = `<details><summary>Pagos y ajustes para estimar consumo (opcional)</summary><div class="sh-dentro"><p class="sh-glosa">Sólo entre el corte y la observación, en la misma moneda. Vacío significa desconocido; escribe cero sólo si sabes que no hubo. Incluye cada efecto una sola vez.</p><div class="sh-campos">${s.componentes.map((c) => input(`c.${c.campo}`, c.nombre, p, 'inputmode="decimal"')).join('')}</div></div></details>`;
    const pregunta = elegida.entidad === 'tarjeta' ? `¿Cuánto debes hoy en ${elegida.etiqueta}, según tu app?` : `¿Cuánto hay hoy en ${elegida.etiqueta}, según tu app?`;
    form = `<div class="k-par">${panel(pregunta, '', `<form method="post" action="${RUTAS.saldoHoySimular}">${oculto('entidad', elegida.entidad)}${oculto('etiqueta', elegida.etiqueta)}${campos}${elegirTipo(elegida, s.tipos, p.tipo)}<h3>El alcance del corte</h3>${alcance}${componentes}<button class="k-boton is-preview" type="submit">Ver comparación</button></form>`)}${panel('Lo que podemos comparar', '', `${resumen}<p>La comparación requiere la misma cuenta, moneda y tipo de saldo contabilizado. El disponible y el pago sin intereses son cifras distintas.</p><p class="sh-glosa">El portal es tu observación actual. El estado conserva su propia fecha y evidencia.</p>`)}</div>`;
  }
  return pagina({ actual: 'registro', titulo: 'finco · saldo de hoy', encabezado: 'Saldo de hoy', ceja: 'Tu registro · Actualizar hoy', css: CSS,
    cuerpo: `<div class="sh-hoja"><p>Actualiza lo que ves hoy en el banco sin esperar otro estado.</p><p class="sh-glosa">${esc(s.cobertura)} Esta comparación sólo habla de las dos observaciones mostradas.</p>${resultado}${form}${franja('sh-cuentas', 'Tus cuentas', 'elige cuál actualizar', elegirCuenta || '<p>No hay cuentas todavía. Añade una en Tu registro.</p>')}<div class="sh-acciones"><a href="${RUTAS.registro}">Volver a Puesta a punto →</a><a href="${RUTAS.anotar}">Anotar un gasto →</a><a href="${RUTAS.anotar}?via=csv">Cargar actividad desde CSV →</a></div></div>`, acuse: e.acuse, huecos: e.huecos });
}
