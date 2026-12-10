// SPEC-finanzas§revision-semanal-RS1. La pantalla bloqueada recibe sólo miembros exactos.
export const TEXTOS_AVISO = Object.freeze([
  'Pronto vence una tarjeta: abre el tablero', 'Hoy vence una tarjeta: abre el tablero',
  'Pronto vence un préstamo: abre el tablero', 'Hoy vence un préstamo: abre el tablero',
  'Pronto vence una prima de seguro: abre el tablero', 'Hoy vence una prima de seguro: abre el tablero',
  'Hoy corta una tarjeta: abre el tablero', 'Hay fechas sin confirmar: abre el tablero',
  'No se pudo revisar el calendario: abre el tablero',
  // SPEC-finanzas§revision-semanal-RS6: el aviso semanal del CFO no dice cuántos asuntos ni de qué juez.
  'Tu CFO tiene asuntos nuevos',
  // FIC-94: el CFO avisa tras una pasada programada en la que hizo algo; sin cuántas cosas ni cuáles.
  'Tu CFO hizo algo por su cuenta: ábrelo en Tu semana',
  // FC-Entry 080: la junta de los lunes quedó lista en «Tu semana»; no dice nada de lo que contiene.
  'Tu CFO dejó la junta de la semana: ábrela en Tu semana',
]);
/** El aviso de que el CFO actuó por su cuenta. */
export const AVISO_CFO_ACTUO = 'Tu CFO hizo algo por su cuenta: ábrelo en Tu semana';
/** El aviso de que la junta de los lunes quedó lista. */
export const AVISO_JUNTA_LISTA = 'Tu CFO dejó la junta de la semana: ábrela en Tu semana';
/** El aviso del CFO sale una vez por semana: el lunes del calendario local, con algún asunto abierto. */
export const esLunes = (hoy) => /^\d{4}-\d{2}-\d{2}$/.test(hoy ?? '') && new Date(`${hoy}T12:00:00Z`).getUTCDay() === 1;
export function textoDeAvisoSeguro(texto) {
  if (!TEXTOS_AVISO.includes(texto) || /\p{N}/u.test(texto)) throw new Error('texto-no-admitido');
  return texto;
}
export function textosDeAviso(modelo, { dias = 3, cfo = false } = {}) {
  const semanal = cfo === true ? [TEXTOS_AVISO[9]] : [];
  if (!Number.isInteger(dias) || dias < 1 || dias > 14) throw new Error('anticipacion-invalida');
  if (!Array.isArray(modelo?.agenda?.eventos)) return [TEXTOS_AVISO[8], ...semanal];
  const textos = new Set();
  for (const e of modelo.agenda.eventos) {
    if (e.clase === 'corte' && e.entidad === 'tarjeta' && e.dias === 0) textos.add(TEXTOS_AVISO[6]);
    if (e.dias !== dias && e.dias !== 0) continue;
    const indice = e.clase === 'limite' && e.entidad === 'tarjeta' ? 0
      : e.clase === 'limite' && e.entidad === 'prestamo' ? 2
        : e.clase === 'necesario' && e.entidad === 'seguro' ? 4 : null;
    if (indice != null) textos.add(TEXTOS_AVISO[indice + (e.dias === 0 ? 1 : 0)]);
  }
  if (modelo.agenda.sin_fecha?.some((e) => ['tarjeta', 'prestamo', 'seguro'].includes(e.entidad))) textos.add(TEXTOS_AVISO[7]);
  return [...textos, ...semanal].map(textoDeAvisoSeguro);
}
