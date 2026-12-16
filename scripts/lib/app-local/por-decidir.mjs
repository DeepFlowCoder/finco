// «Por decidir»: lo abierto del hogar, como tarjetas sobre el tablero. PURO.
//
// No juzga y no agrega una lista: los asuntos son la salida de `componerAsuntos` (sus jueces, su orden)
// y las tres fuentes nuevas son las que NINGÚN juez dice todavía: una categoría dudosa, una versión
// nueva y traer tus datos (importar). Sin modelo y sin contador: se dibujan hasta `TOPE_DE_TARJETAS` y
// la puerta a la lista entera es «Ver todo».
//
// UNA TARJETA SE RESPONDE SEGÚN QUÉ TAN CORTA ES LA RESPUESTA (RS6, cambiada por pedido del capitán):
//   · cabe en botones ⇒ `acto`: el botón corre el MISMO acto que su pantalla de origen (simular y luego
//     aplicar con token); quien lo borra todo pide el segundo «sí» (lo exige el plan, no esta lib);
//   · es una acción de la ventana de la Mac ⇒ `ventana` (`finco-ventana:`), jamás una ruta HTTP;
//   · todo lo demás ⇒ `ir`: lleva a su puerta de siempre y la puerta confirma.
import { RUTAS } from './contrato.mjs';
import { JUECES, NOMBRES_DE_ESTADO, abiertos } from '../asuntos-cfo.mjs';

export const TOPE_DE_TARJETAS = 3;
/** Cuánto «Lo que falta» de una importación sigue pidiendo atención; después lo dice sólo «Tus datos». */
export const DIAS_DE_LO_QUE_FALTA = 14;
export const TIPOS_DE_ACTO = Object.freeze(['categoria']);

const MS_DIA = 86400000;

const deAsunto = (a) => ({
  id: a.id, fuente: 'asunto', etiqueta: NOMBRES_DE_ESTADO[a.estado], titulo: a.titulo,
  detalle: `Lo dice: ${JUECES[a.juez]}${a.nota ? ` · ${a.nota}` : ''}`,
  acciones: [{ tipo: 'ir', texto: a.boton, href: a.destino }],
});

const deImportar = ({ vacio, importacion, hoy }) => {
  const tarjetas = [];
  if (vacio) {
    tarjetas.push({
      id: 'importar|trae', fuente: 'importar', etiqueta: 'Empezar', titulo: 'Trae tus datos',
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
  id: `categoria|${c.linea_hash}`, fuente: 'categoria', etiqueta: 'Decide tú', titulo: `¿«${c.descripcion}» es ${c.nombre}?`,
  detalle: `${c.fecha ?? ''}${c.fecha ? ' · ' : ''}Tu libro lo recuerda de otras veces que lo confirmaste, pero sigue sin categoría.`,
  acciones: [
    { tipo: 'acto', texto: `Sí, es ${c.nombre}`, tipoDeActo: 'categoria', campos: { linea_hash: c.linea_hash, categoria: c.categoria } },
    { tipo: 'ir', texto: 'Elegir otra', href: `${RUTAS.cola}?c=pendientes` },
  ],
}] : []);

const deVersion = (v) => (v ? [{
  id: `version|${v}`, fuente: 'version', etiqueta: 'Te espera', titulo: `Hay una versión nueva: ${v}`,
  detalle: 'Se instala desde la ventana de la Mac, que te pide confirmar antes.',
  acciones: [{ tipo: 'ventana', texto: `Actualizar a ${v}`, href: `finco-ventana:instalar?v=${v}` }],
}] : []);

/**
 * Las tarjetas en su orden: primero lo que se despeja con un toque (traer tus datos, la categoría dudosa, la
 * versión nueva), que no se quedan detrás de una lista larga; luego los asuntos tal como los compone `componerAsuntos`.
 * Las fuentes de la ventana (`enMac`) no existen para un teléfono. Una fuente que no se pudo leer llega
 * `null` y no aporta tarjetas.
 */
export function componerTarjetas({ asuntos = null, categoria = null, version = null, vacio = false, importacion = null, enMac = false, hoy }) {
  const ventana = enMac ? deImportar({ vacio, importacion, hoy }) : [];
  const todas = [...ventana, ...deCategoria(categoria), ...(enMac ? deVersion(version) : []), ...abiertos(asuntos ?? []).map(deAsunto)];
  return todas.slice(0, TOPE_DE_TARJETAS);
}
