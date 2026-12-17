// «Por decidir»: the household's open matters as cards above the board. PURE.
//
// It judges nothing and adds no list: the matters are the output of `componerAsuntos` (its judges, its
// order); the three extra sources are the ones NO judge says yet: a doubtful category, a new version and
// bringing your data in (import). No model, no counter: at most `TOPE_DE_TARJETAS` cards are drawn and
// the door to the whole list is «Ver todo».
//
// A CARD IS ANSWERED ACCORDING TO HOW SHORT ITS ANSWER IS (RS6, changed at the captain's request):
//   · it fits in buttons ⇒ `acto`: the button runs the SAME act as its source screen (simulate, then apply
//     with a token); a plan that asks for the second «sí» gets it from the plan, not from this lib;
//   · it is an action of the Mac window ⇒ `ventana` (`finco-ventana:`), never an HTTP route;
//   · everything else ⇒ `ir`: it leads to its usual door and the door confirms.
import { RUTAS } from './contrato.mjs';
import { JUECES, NOMBRES_DE_ESTADO, abiertos } from '../asuntos-cfo.mjs';

export const TOPE_DE_TARJETAS = 3;
/** How long an import's «Lo que falta» keeps asking for attention; after that only «Tus datos» says it. */
export const DIAS_DE_LO_QUE_FALTA = 14;

const MS_DIA = 86400000;

// FIC-99: the statements door is the captain's; `data-guarda` lets the household face drop the link for a role that cannot use it.
const deAsunto = (a) => ({
  id: a.id, fuente: 'asunto', etiqueta: NOMBRES_DE_ESTADO[a.estado], titulo: a.titulo, fecha: a.fecha,
  detalle: `Lo dice: ${JUECES[a.juez]}${a.nota ? ` · ${a.nota}` : ''}`,
  acciones: [{ tipo: 'ir', texto: a.boton, href: a.destino, ...(a.destino === RUTAS.estados ? { guarda: RUTAS.estadosRecibirGuardar } : {}) }],
});

const deImportar = ({ vacio, importacion, hoy }) => {
  const tarjetas = [];
  if (vacio) {
    tarjetas.push({
      id: 'importar|trae', fuente: 'importar', etiqueta: 'Empezar', titulo: 'Trae tus datos', soloVentana: true,
      detalle: 'Tu registro está vacío. Si ya usabas finco en otra carpeta o en otra Mac, importa su carpeta o su .zip.',
      acciones: [{ tipo: 'ventana', texto: 'Importar una carpeta o un .zip', href: 'finco-ventana:importar' }],
    });
  }
  const falta = importacion?.falta ?? [];
  const dias = (Date.parse(`${hoy}T12:00:00Z`) - Date.parse(importacion?.importado_en ?? '')) / MS_DIA;
  if (falta.length && dias <= DIAS_DE_LO_QUE_FALTA) {
    tarjetas.push({
      id: 'importar|falta', fuente: 'importar', etiqueta: 'Te espera', titulo: 'Lo que falta', detalle: 'Tu importación quedó completa, pero esto no viaja:',
      lista: falta, acciones: [{ tipo: 'ir', texto: 'Abrir Tu registro', href: RUTAS.registro }],
    });
  }
  return tarjetas;
};

const deCategoria = (c) => (c ? [{
  id: `categoria|${c.linea_hash}`, fuente: 'categoria', etiqueta: 'Decide tú', titulo: `¿«${c.descripcion}» es ${c.nombre}?`, fecha: c.fecha,
  detalle: 'Tu libro lo recuerda de otras veces que lo confirmaste, pero sigue sin categoría.',
  acciones: [
    { tipo: 'acto', texto: `Sí, es ${c.nombre}`, tipoDeActo: 'categoria', campos: { linea_hash: c.linea_hash, categoria: c.categoria } },
    { tipo: 'ir', texto: 'Elegir otra', href: `${RUTAS.cola}?c=pendientes` },
  ],
}] : []);

const deVersion = (v) => (v ? [{
  id: `version|${v}`, fuente: 'version', etiqueta: 'Te espera', titulo: `Hay una versión nueva: ${v}`, soloVentana: true,
  detalle: 'Se instala desde la ventana de la Mac, que te pide confirmar antes.',
  acciones: [{ tipo: 'ventana', texto: `Actualizar a ${v}`, href: `finco-ventana:instalar?v=${v}` }],
}] : []);

/**
 * The cards in their order: first what one tap clears (bring your data, the doubtful category, the new
 * version), which must not sit behind a long list; then the matters as `componerAsuntos` composes them.
 * The window sources (`enMac`) do not exist for a phone. A source that could not be read arrives `null`
 * and adds no cards.
 */
export function componerTarjetas({ asuntos = null, categoria = null, version = null, vacio = false, importacion = null, enMac = false, hoy }) {
  const ventana = enMac ? deImportar({ vacio, importacion, hoy }) : [];
  const todas = [...ventana, ...deCategoria(categoria), ...(enMac ? deVersion(version) : []), ...abiertos(asuntos ?? []).map(deAsunto)];
  return todas.slice(0, TOPE_DE_TARJETAS);
}
