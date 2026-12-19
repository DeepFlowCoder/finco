// SPEC-finanzas§revision-semanal-RS6. PURO: junta lo que YA dicen los jueces en una lista de asuntos.
// No juzga, no escribe y no agrega una regla: un asunto es la salida de un juez con su nombre, y el
// orden es el de `REGLAS_SEMANALES` y luego la fecha. Un asunto sigue abierto hasta que SU juez deja de
// decirlo; la respuesta hecho/después/no de RS4 se conserva pero no lo cierra.
import { RUTAS, LISTA_DE_LA_BANDEJA, PASO_CONFIRMAR_UN_DATO } from './app-local/contrato.mjs';
import { CATALOGO_SEMANAL, REGLAS_SEMANALES } from './revision-semanal.mjs';
import { NOMBRES_DE_PENDIENTE } from './pendientes-datos.mjs';
import { nombreDeEntidad } from './nombres-del-hogar.mjs';
import { diasEntre } from './tarjetas.mjs';

export const ESTADOS_DE_ASUNTO = Object.freeze(['te-espera', 'decide-tu', 'despues', 'hecho']);
export const NOMBRES_DE_ESTADO = Object.freeze({ 'te-espera': 'Te espera', 'decide-tu': 'Decide tú', despues: 'Después', hecho: 'Hecho' });
export const JUECES = Object.freeze({
  agenda: 'Agenda de pagos', semanal: 'Revisión semanal', cobertura: 'Cobertura de estados',
  puesta: 'Puesta a punto', asesor: 'Propuestas del asesor',
});
/**
 * The usual door of each setup path. A matter only leads there and the door confirms. On the board, «Por decidir»
 * (`app-local/por-decidir.mjs`) changes rule RS6 at the captain's request: only where the answer fits in buttons does
 * the card bring them and run the door's act; no matter of this lib does so yet.
 */
const PUERTA_DE_VIA = Object.freeze({
  ficha: RUTAS.registro, alta: RUTAS.registro, perfil: RUTAS.registro, documentos: RUTAS.registro,
  bandeja: LISTA_DE_LA_BANDEJA, portal: RUTAS.estados, huecos: PASO_CONFIRMAR_UN_DATO, saldo: RUTAS.saldoHoy, anotar: RUTAS.anotar,
});
/** El botón de un asunto nombra el lugar al que lleva; un destino sin nombre cae en «Abrir» a secas. */
const NOMBRE_DE_DESTINO = Object.freeze({
  [RUTAS.pagos]: 'Abrir «Ya lo pagué»', [RUTAS.tablero]: 'Abrir el tablero', [RUTAS.suscripciones]: 'Abrir tus suscripciones',
  [RUTAS.registro]: 'Abrir Tu registro', [RUTAS.estados]: 'Abrir tus estados de cuenta', [LISTA_DE_LA_BANDEJA]: 'Abrir tus estados por cargar',
  [PASO_CONFIRMAR_UN_DATO]: 'Confirmar un dato', [RUTAS.saldoHoy]: 'Poner el saldo de hoy', [RUTAS.anotar]: 'Anotar un gasto',
  [RUTAS.semana]: 'Abrir Tu semana', [`${RUTAS.anotar}?via=csv`]: 'Cargar la actividad',
});
export const botonA = (destino) => NOMBRE_DE_DESTINO[destino] ?? 'Abrir';

const SIN_REGLA = REGLAS_SEMANALES.length;
const DIAS_DE_HECHO = 30;
const MAX_HECHOS = 5;

const asunto = (a) => Object.freeze({ nota: null, fecha: null, revision: null, ref: null, ...a });

function deAgenda(agenda) {
  if (!agenda?.eventos) return [];
  return agenda.eventos
    .filter((x) => x.dias >= 0 && (x.clase === 'limite' || x.entidad === 'seguro' || x.clase === 'corte') && (x.entidad !== 'tarjeta' || agenda.compuerta?.estado === 'confiable'))
    .map((x) => asunto({
      id: `agenda|${x.entidad}|${x.clase}|${x.etiqueta}|${x.fecha}`, juez: 'agenda', estado: 'te-espera', regla: 0, fecha: x.fecha,
      ref: Object.freeze({ entidad: x.entidad, clase: x.clase, etiqueta: x.etiqueta }),
      titulo: `${x.clase === 'corte' ? 'Corta' : 'Vence'} ${nombreDeEntidad(x.entidad)} · ${x.etiqueta}`,
      destino: x.entidad === 'tarjeta' || x.entidad === 'prestamo' ? RUTAS.pagos : RUTAS.tablero, boton: botonA(x.entidad === 'tarjeta' || x.entidad === 'prestamo' ? RUTAS.pagos : RUTAS.tablero),
    }));
}

function deSemanal(recomendacion, historia, hoy) {
  const regla = Math.max(0, REGLAS_SEMANALES.indexOf(recomendacion.regla));
  const previa = (historia?.revisiones ?? []).find((r) => r.recomendacion.id === recomendacion.id && r.respuesta);
  const ultima = (historia?.revisiones ?? []).find((r) => r.recomendacion.id === recomendacion.id);
  const abierto = asunto({
    id: `semanal|${recomendacion.id}`, juez: 'semanal', regla, destino: recomendacion.destino, boton: botonA(recomendacion.destino),
    estado: previa?.respuesta === 'despues' ? 'despues' : recomendacion.id.startsWith('suscripcion-') ? 'decide-tu' : 'te-espera',
    titulo: recomendacion.texto, revision: ultima?.id ?? null,
    nota: previa ? { hecho: 'Dijiste «hecho»; sigue abierto hasta que deje de aparecer en tu revisión', despues: 'Lo dejaste para después', no: 'Dijiste «no»; sigue abierto hasta que deje de aparecer en tu revisión' }[previa.respuesta] : null,
  });
  // Un asunto de una revisión anterior que su juez YA no dice está resuelto, hable o no su respuesta.
  const vistos = new Set([recomendacion.id]);
  const hechos = [];
  for (const r of historia?.revisiones ?? []) {
    if (vistos.has(r.recomendacion.id) || diasEntre(r.fecha, hoy) > DIAS_DE_HECHO) continue;
    vistos.add(r.recomendacion.id);
    const texto = CATALOGO_SEMANAL.find((c) => c.id === r.recomendacion.id)?.texto ?? r.recomendacion.texto;
    hechos.push(asunto({ id: `semanal|${r.recomendacion.id}`, juez: 'semanal', estado: 'hecho', regla, fecha: r.fecha, titulo: texto, destino: r.recomendacion.destino ?? RUTAS.semana, boton: botonA(r.recomendacion.destino ?? RUTAS.semana), nota: 'Ya no aparece en tu revisión' }));
  }
  return [abierto, ...hechos.slice(0, MAX_HECHOS)];
}

/** `tareas`: la salida de `agruparPorTarea` sobre la lista de la puesta a punto (una por clase y vía). */
function dePuesta(tareas) {
  return (tareas ?? []).map((g) => {
    const estados = g.clase === 'estado';
    return asunto({
      id: `${estados ? 'cobertura' : 'puesta'}|${g.tarea}`, juez: estados ? 'cobertura' : 'puesta', regla: SIN_REGLA,
      estado: g.tarea.startsWith('diferencia|') ? 'decide-tu' : 'te-espera', bloquean: g.bloquean,
      titulo: `${g.tarea.startsWith('diferencia|') ? 'Diferencia entre tu respuesta y un documento' : NOMBRES_DE_PENDIENTE[g.clase]} · ${g.n}`,
      destino: PUERTA_DE_VIA[g.via] ?? RUTAS.registro, boton: botonA(PUERTA_DE_VIA[g.via] ?? RUTAS.registro),
    });
  });
}

function deAsesor(asesor) {
  const n = Number.isInteger(asesor?.pendientes) ? asesor.pendientes : 0;
  return n > 0 ? [asunto({ id: 'asesor|propuestas', juez: 'asesor', estado: 'decide-tu', regla: SIN_REGLA, titulo: `Propuestas del asesor por decidir · ${n}`, destino: RUTAS.asesorPropuestas, boton: 'Ver las propuestas' })] : [];
}

const rango = (a) => (a.estado === 'hecho' ? 1 : 0);
/**
 * Los asuntos del hogar. Insumos ya juzgados: `agenda` (ModeloPagos), `recomendacion` e `historia`
 * (RS3/RS4), `tareas` (puesta a punto y cobertura) y `asesor` ({pendientes}). Una fuente que no se pudo
 * leer llega `null` y no aporta asuntos: jamás se inventa uno ni se da algo por resuelto.
 */
export function componerAsuntos({ agenda, recomendacion, historia, tareas, asesor, hoy }) {
  const todos = [...deAgenda(agenda), ...(recomendacion ? deSemanal(recomendacion, historia, hoy) : []), ...dePuesta(tareas), ...deAsesor(asesor)];
  return todos.sort((a, b) => rango(a) - rango(b) || a.regla - b.regla || String(a.fecha ?? '9999').localeCompare(String(b.fecha ?? '9999')) || a.id.localeCompare(b.id));
}
export const abiertos = (asuntos) => asuntos.filter((a) => a.estado !== 'hecho');
