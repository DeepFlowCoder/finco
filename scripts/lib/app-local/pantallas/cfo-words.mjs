import { MAX_PREGUNTA } from '../../asesor/consulta-cfo.mjs';
import { TOPE_SOBRES_POR_MES } from '../../asesor/bitacora.mjs';
import { META_SOBRES_DE_LA_JUNTA } from '../../asesor/junta.mjs';

export const REFUSALS = Object.freeze({
  'thread-debts-changed': 'Ya no puedo confirmar que las deudas del hilo sigan siendo las mismas. Conservé la conversación sin enviar tu pregunta. Para seguir, elige Nueva conversación.',
  'stale-chat': 'La conversación cambió en otra página. Revisa el hilo actual antes de continuar.',
  'claude-signed-out': 'Inicia sesión en Claude Code en tu Mac y vuelve a preguntar.',
  'model-not-saved': 'No se pudo guardar el modelo. Comprueba si la carpeta de finco permite escribir.',
  'invalid-cfo-model': 'Elige y guarda un modelo válido antes de volver a preguntar.',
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
  'junta-no-se-abre': 'Esta junta ya no se puede seguir en una conversación: no hay una junta lista o tus deudas cambiaron desde ella. «Junta completa», en Tu CFO, hace una nueva.',
  'sin-respuesta': 'El CFO no dio una respuesta que se pueda mostrar.',
});

export const UNKNOWN_USAGE = 'El detalle de las consultas y los sobres de esta respuesta no está disponible.';
export const envelopesUsed = (count) => count === 1 ? 'Gastó 1 sobre' : `Gastó ${count} sobres`;

/** What each tool of the CFO consults, in the person's words; the Mac's chat and the phone's answer card both name a receipt with these. */
export const LOOKUPS = Object.freeze({
  'proximos-cortes': 'tus próximos cortes y pagos', 'alcanza-este-mes': 'tu foto del mes', 'deuda-total': 'tus deudas',
  'gasto-por-categoria': 'tu gasto por categoría', 'cuando-libre-de-deudas': 'tu plan de pagos', 'que-falta-verificar': 'los datos por confirmar',
  'siguiente-pregunta': 'la próxima pregunta de tu registro', 'por-que-subio-la-deuda': 'el cambio en tus deudas', 'escenario-de-recorte': 'el escenario de recorte',
  'proponer-cambio': 'una propuesta para revisar', 'propuestas-pendientes': 'tus propuestas pendientes', 'tus-tarjetas': 'tus tarjetas', 'preparar-acto': 'un acto preparado',
});

/** The exit notice: ONE text for every screen that can send a question to the model. */
export const EXIT_NOTICE = `Lo que preguntes y los totales que el CFO consulte salen a Anthropic mediante Claude Code, gastando de tus ${TOPE_SOBRES_POR_MES} sobres al mes. Los totales del libro salen en el sobre del asesor, bajo nombres inventados; de las condiciones de abajo, sólo la promesa de nombres inventados se refiere al libro. Lo que tú escribes sale tal como lo escribes, con los nombres, montos y fechas que lleve. Antes de salir, finco frena la pregunta si reconoce un posible dato sensible, por ejemplo un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta. No se envían movimientos ni archivos.`;
