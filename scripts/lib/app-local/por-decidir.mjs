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
//   · a payment already marked ⇒ `deshacer`: it leads to the retire simulation, which asks before it retires the mark;
//   · everything else ⇒ `ir`: it leads to its usual door and the door confirms.
import { RUTAS } from './contrato.mjs';
import { JUECES, NOMBRES_DE_ESTADO, AVISO_DE_CORTE, abiertos } from '../asuntos-cfo.mjs';
import { origenDeCifra } from '../nombres-del-hogar.mjs';
import { pesos } from '../pesos.mjs';

export const TOPE_DE_TARJETAS = 3;
/** How long an import's «Lo que falta» keeps asking for attention; after that only «Tus datos» says it. */
export const DIAS_DE_LO_QUE_FALTA = 14;

const MS_DIA = 86400000;

// FIC-99: the statements door is the captain's; `data-guarda` lets the household face drop the link for a role that cannot use it.
const PAGABLES = new Set(['tarjeta', 'prestamo']);

/**
 * What the payments judge says about a due date, read from the SAME events as «Próximos 7 días» (`tablero.proximos`):
 * what avoids interest first (`pngi`, else the plain amount, as that panel reads it) and the minimum second. A date the
 * panel's window does not reach, or a cell it could not fill, arrives as `null`: the row draws the gap, never a zero.
 */
const montoDeAgenda = (ref, fecha, eventos) => {
  const e = (eventos ?? []).find((x) => x.clase === 'limite' && x.etiqueta === ref.etiqueta && x.fecha === fecha);
  return { principal: e ? (e.pngi ?? e.monto ?? null) : null, minimo: e?.minimo ?? null };
};

/**
 * The row's one line of context: what the amount is, why it is missing when the judge could not give it (its own gloss,
 * the words «Próximos 7 días» shows), and who says it. A figure names its origin in the board's words (`origenDeCifra`:
 * the statement and its month, «lo dijiste tú», «calculado»); without a figure, the judge that raised the matter is
 * named, as «Tu semana» names it.
 */
const contextoDeAgenda = ({ que, principal = null, juez }) => {
  const sinCifra = !principal || principal.estado === 'sin-dato';
  const porQue = principal?.estado === 'sin-dato' && principal.glosa ? `: ${principal.glosa}` : '';
  return `${que}${porQue} · ${sinCifra ? `Lo dice: ${JUECES[juez]}` : origenDeCifra(principal)}`;
};

/** An agenda matter in plain words, with its amount and who says it; a due card or loan opens «Ya lo pagué» at that payment. */
const deAgendaSencillo = (a, eventos) => {
  const { ref } = a;
  const limite = ref.clase === 'limite';
  const pagable = limite && PAGABLES.has(ref.entidad);
  const card = ref.entidad === 'tarjeta';
  const bruto = limite ? montoDeAgenda(ref, a.fecha, eventos) : null;
  const parcial = a.parcial?.centavos ?? 0;
  // After a partial mark the amounts are the matter's own cells (`asuntos-cfo.mjs`): derived when the mark was taken off, the statement's own
  // when the statement already holds it, and a gap for a minimum with no statement to take the mark off.
  const monto = bruto && parcial ? { principal: a.parcial.principal ?? bruto.principal, minimo: a.parcial.minimo ?? bruto.minimo } : bruto;
  const que = !limite ? 'lo que compres después entra al siguiente estado'
    : card ? 'fecha límite · para no pagar intereses' : 'fecha límite · tu mensualidad';
  return {
    titulo: limite ? `Paga ${ref.etiqueta}` : `Corta ${ref.etiqueta}`,
    detalle: `${contextoDeAgenda({ que, principal: monto?.principal, juez: a.juez })}${parcial ? ` · ya marcaste ${pesos(parcial, { formato: 'pago' })}; el monto es lo que falta` : ''}`,
    ...(monto ? { monto } : {}),
    ...(pagable ? { acciones: [{ tipo: 'pago', texto: 'Ya lo pagué', entidad: ref.entidad, etiqueta: ref.etiqueta }] } : {}),
  };
};

/** A payment the person already marked, sunk below the rows still due: what was marked, who confirms it, and the way back. */
const deHecho = (a) => ({
  id: a.id, fuente: 'asunto', etiqueta: NOMBRES_DE_ESTADO.hecho, titulo: `Pagaste ${a.pagado.etiqueta}`, fecha: a.fecha, detalle: a.nota, hecho: true,
  monto: { principal: { centavos: a.pagado.centavos }, pagado: true },
  acciones: [{ tipo: 'deshacer', texto: 'Deshacer', marca: a.pagado.marca }],
});

/** A cut-off notice: date and title, the notice in its own words, no amount and no act. */
const deAviso = (a) => ({ id: a.id, fuente: 'asunto', etiqueta: NOMBRES_DE_ESTADO[a.estado], titulo: a.titulo, fecha: a.fecha, juez: JUECES[a.juez], detalle: AVISO_DE_CORTE, aviso: true, acciones: [],
  ...(a.ref ? { cuenta: { entidad: a.ref.entidad, etiqueta: a.ref.etiqueta } } : {}) });

const deAsunto = (eventos) => (a) => a.aviso ? deAviso(a) : ({
  id: a.id, fuente: 'asunto', etiqueta: NOMBRES_DE_ESTADO[a.estado], titulo: a.titulo, fecha: a.fecha, juez: JUECES[a.juez],
  // Only a payment limit is DUE on its date; a cut-off is a notice and a weekly matter has no date of its own.
  ...(a.ref?.clase === 'limite' ? { vence: a.fecha } : {}),
  // The account a payment matter is about: «Tus tarjetas» reads its declared holder to say whom the card waits for.
  ...(a.ref ? { cuenta: { entidad: a.ref.entidad, etiqueta: a.ref.etiqueta } } : {}),
  detalle: `Viene de: ${JUECES[a.juez]}${a.nota ? ` · ${a.nota}` : ''}`,
  acciones: [{ tipo: 'ir', texto: a.boton, href: a.destino, ...(a.destino === RUTAS.estados ? { guarda: RUTAS.estadosRecibirGuardar } : {}) }],
  ...(a.ref ? deAgendaSencillo(a, eventos) : {}),
});

const deImportar = ({ vacio, importacion, hoy }) => {
  const tarjetas = [];
  if (vacio) {
    tarjetas.push({
      id: 'importar|trae', fuente: 'importar', etiqueta: 'Empezar', titulo: 'Trae tus datos', soloVentana: true, juez: 'Tu registro',
      detalle: 'Tu registro está vacío. Si ya usabas finco en otra carpeta o en otra Mac, importa su carpeta o su .zip.',
      acciones: [{ tipo: 'ventana', texto: 'Importar una carpeta o un .zip', href: 'finco-ventana:importar' }],
    });
  }
  const falta = importacion?.falta ?? [];
  const dias = (Date.parse(`${hoy}T12:00:00Z`) - Date.parse(importacion?.importado_en ?? '')) / MS_DIA;
  if (falta.length && dias <= DIAS_DE_LO_QUE_FALTA) {
    tarjetas.push({
      id: 'importar|falta', fuente: 'importar', etiqueta: 'Te espera', titulo: 'Lo que falta', juez: 'Tu registro', detalle: 'Tu importación quedó completa, pero esto no viaja:',
      lista: falta, acciones: [{ tipo: 'ir', texto: 'Abrir Tu registro', href: RUTAS.registro }],
    });
  }
  return tarjetas;
};

const deCategoria = (c) => (c ? [{
  id: `categoria|${c.linea_hash}`, fuente: 'categoria', etiqueta: 'Decide tú', titulo: `¿«${c.descripcion}» es ${c.nombre}?`, fecha: c.fecha, juez: 'Memoria de categorías',
  detalle: 'Tu libro lo recuerda de otras veces que lo confirmaste, pero sigue sin categoría.',
  acciones: [
    { tipo: 'acto', texto: `Sí, es ${c.nombre}`, tipoDeActo: 'categoria', campos: { linea_hash: c.linea_hash, categoria: c.categoria } },
    { tipo: 'ir', texto: 'Elegir otra', href: `${RUTAS.cola}?c=pendientes` },
  ],
}] : []);

const deVersion = (v) => (v ? [{
  id: `version|${v}`, fuente: 'version', etiqueta: 'Te espera', titulo: `Hay una versión nueva: ${v}`, soloVentana: true, juez: 'Novedades',
  detalle: 'Se instala desde la ventana de la Mac, que te pide confirmar antes.',
  acciones: [{ tipo: 'ventana', texto: `Actualizar a ${v}`, href: `finco-ventana:instalar?v=${v}` }],
}] : []);

/**
 * Every open card in its order, with no cap: first what one tap clears (bring your data, the doubtful category, the new
 * version); then the matters as `componerAsuntos` composes them, with the notices after every row that asks for an act, so a
 * cut-off never takes a place ahead of something to do. `proximos` is the board's «Próximos 7 días» reading: the amounts of a
 * payment matter are read from it, never computed; only after a partial mark are they the matter's own cells (what is left:
 * derived, or the statement's own when it already holds the mark). The window sources (`enMac`) do not exist for a phone. A
 * source that could not be read arrives `null` and adds no cards.
 */
export function filasAbiertas({ asuntos = null, categoria = null, version = null, vacio = false, importacion = null, enMac = false, proximos = null, hoy }) {
  const ventana = enMac ? deImportar({ vacio, importacion, hoy }) : [];
  const filas = [...ventana, ...deCategoria(categoria), ...(enMac ? deVersion(version) : []), ...abiertos(asuntos ?? []).map(deAsunto(proximos?.eventos))];
  return [...filas.filter((t) => !t.aviso), ...filas.filter((t) => t.aviso)];
}

/** The payments the person marked in full, the most recently marked first. */
export const asuntosPagados = (asuntos) => (asuntos ?? []).filter((a) => a.estado === 'hecho' && a.pagado).sort((a, b) => b.pagado.marca - a.pagado.marca);

/**
 * The board's block: the open cards up to `TOPE_DE_TARJETAS`; a payment the person marked in full is a done row (`Pagaste …`,
 * «Deshacer») and the most recent one takes the last slot, so the cap holds and the due rows lose at most one to it.
 */
export function componerTarjetas(entrada) {
  const porDecidir = filasAbiertas(entrada);
  const hecho = asuntosPagados(entrada.asuntos)[0];
  return hecho
    ? [...porDecidir.slice(0, TOPE_DE_TARJETAS - 1), deHecho(hecho)]
    : porDecidir.slice(0, TOPE_DE_TARJETAS);
}
