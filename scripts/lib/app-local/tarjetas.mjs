// «Tus tarjetas»: the phone's one page. PURE. It judges nothing and adds no list: the open cards are `filasAbiertas`
// (`por-decidir.mjs`) with no cap, plus the board's headline as a notice; this module only puts them in order, says whom each
// waits for and joins the done ones with who resolved them.
import { JUECES } from "../asuntos-cfo.mjs";
import { titularDeDato } from "../pendientes-datos.mjs";
import { asuntosPagados } from "./por-decidir.mjs";
import { pesosRedondos } from "../pagina-local.mjs";
import { RUTAS } from "./contrato.mjs";

const NOMBRE_DE_LA_CUENTA_DEL_HOGAR = "Cuenta del hogar";
const SIN_TITULAR = "Sin titular declarado";
const SIN_AUTOR = "No se registró quién";
const JUEZ_DEL_TABLERO = "Tablero del hogar";

/**
 * The order the person reads them in: what falls due, by its date; then what asks for something with no date; then what asks
 * them to decide; then notices, which ask for nothing. `filasAbiertas` already puts notices last; the stable sort keeps the
 * order its judges gave inside each group.
 */
const grupo = (t) => (t.aviso ? 3 : t.vence ? 0 : t.etiqueta === "Decide tú" ? 2 : 1);
export const ordenarTarjetas = (tarjetas) => tarjetas.map((t, i) => [t, i])
  .sort(([a, i], [b, j]) => grupo(a) - grupo(b) || (grupo(a) === 0 ? a.vence.localeCompare(b.vence) : 0) || i - j).map(([t]) => t);

/**
 * `titulares`: a Map «entidad|etiqueta» → `titularDeDato`'s answer, read from the ledger, or null when it could not be read.
 * A card with no account (a doubtful category, the statements) is the household's; a payment whose holder is not declared says
 * so rather than being given to somebody.
 */
export function conEspera(tarjetas, titulares) {
  return tarjetas.map((t) => {
    if (!t.cuenta) return { ...t, espera: { estado: "hogar", persona: null } };
    const d = titulares?.get(`${t.cuenta.entidad}|${t.cuenta.etiqueta}`);
    return { ...t, espera: d ?? { estado: "por-asignar", persona: null } };
  });
}

export const textoDeEspera = (e) => (e.estado === "persona" ? `Espera a ${e.persona}` : e.estado === "por-asignar" ? SIN_TITULAR : NOMBRE_DE_LA_CUENTA_DEL_HOGAR);

/**
 * A card whose button opens the statement door gets the button that sends the PDF from the card, and keeps the door beside it
 * as a quieter link; a link that already reads «Subir el PDF» (the missing-statement cards) is replaced, not repeated.
 */
export const conSubidaDePdf = (t) => {
  const subir = { tipo: "subir", texto: "Subir el PDF" };
  if (!t.acciones?.some((a) => a.tipo === "ir" && a.href === RUTAS.estados)) return t;
  return { ...t, acciones: [subir, ...t.acciones.filter((a) => !(a.tipo === "ir" && a.href === RUTAS.estados && a.texto === subir.texto))] };
};

/** The questions the cards «Preguntar» put in the box: general on purpose, the CFO reads the account by its pseudonym from `tus-tarjetas`. */
const PREGUNTA_DE_PAGO = "¿Qué pago me conviene hacer primero y para cuándo?";
const PREGUNTA_DE_ESTADO = "¿Qué estados de cuenta me faltan y cómo los subo?";

const esPago = (t) => t.fuente === "asunto" && t.cuenta && !t.hecho && !t.aviso;
const esEstado = (t) => t.fuente === "estado-faltante" || t.id.startsWith("cobertura|estado");

/**
 * Payment and statement cards gain «Preguntar»: the question the button puts to the CFO. The classification cards never do (the
 * merchant is theirs alone and no model sees it), and nobody who may not ask gets the button.
 */
export const conPreguntar = (t, puedePreguntar) => (puedePreguntar && (esPago(t) || esEstado(t)) ? { ...t, preguntar: esPago(t) ? PREGUNTA_DE_PAGO : PREGUNTA_DE_ESTADO } : t);

/**
 * The card a button «Ir a» of the CFO's answer leads to (`?ir=`): `pago:<label>` the payment of that account, or a kind of card
 * (`estado`, `clasificar`, `preparado`). A token that is none of those, or finds nothing, leads nowhere (the page opens as usual).
 */
export function tarjetaDeDestino(tarjetas, ir) {
  const [tipo, ...resto] = String(ir ?? "").split(":");
  if (tipo === "pago") return tarjetas.find((t) => esPago(t) && t.cuenta.etiqueta === resto.join(":")) ?? null;
  if (tipo === "estado") return tarjetas.find(esEstado) ?? null;
  if (tipo === "clasificar") return tarjetas.find((t) => t.fuente === "clasificar" || t.fuente === "grupo") ?? null;
  if (tipo === "preparado") return tarjetas.find((t) => t.fuente === "preparado") ?? null;
  return null;
}

/** The holder of each card or loan, read once from the ledger rows. */
export function mapaDeTitulares({ tarjetas, prestamos, participantes }) {
  const m = new Map();
  for (const [entidad, filas] of [["tarjeta", tarjetas], ["prestamo", prestamos]]) {
    for (const f of filas ?? []) m.set(`${entidad}|${f.etiqueta}`, titularDeDato(f, participantes ?? []));
  }
  return m;
}

/**
 * The board's headline as a notice card: what the board says first, with nothing the board does not say. Without the day's
 * free amount (a gap, not a zero) there is no card.
 */
export function avisoDelTablero(t) {
  const d = t?.hoy_?.diario;
  const [min, max] = [d?.minimo?.centavos, d?.maximo?.centavos];
  if (!Number.isInteger(min) || !Number.isInteger(max)) return null;
  const agotado = Number.isInteger(d.disponible?.centavos) && d.disponible.centavos <= 0;
  const enDeficit = agotado && min <= 0 && max <= 0;
  const dicho = enDeficit
    ? (Math.abs(max) < 50 ? "Ya no hay libre en esta quincena" : `Te pasas entre ${pesosRedondos(-max)} y ${pesosRedondos(-min)} por día`)
    : `Entre ${pesosRedondos(min)} y ${pesosRedondos(max)} por día`;
  return {
    id: "tablero|titular", fuente: "tablero", etiqueta: "Aviso", titulo: enDeficit ? "Ya no hay libre para gastar" : "Hoy puedes gastar en lo libre",
    juez: JUEZ_DEL_TABLERO, detalle: `${dicho} · calculado por el tablero con tus movimientos del mes`, aviso: true,
    acciones: [{ tipo: "ir", texto: "Abrir el tablero", href: RUTAS.tablero }],
  };
}

/**
 * What was resolved, newest first: payments the person marked (their mark still stands, so «Deshacer» still applies), category
 * answers given on a card, and matters whose judge stopped saying them. Who resolved is the journal's; a payment marked before
 * the journal, or from the terminal, says it was not recorded, and a matter closed by its judge names the judge.
 * `diario` is `{ok, hechas}` from `leerHechas`; `ok:false` means the journal could not be read.
 */
export function componerHechas({ asuntos, diario }) {
  const anotadas = diario?.ok ? diario.hechas : [];
  const sinLeer = !diario?.ok;
  const quienDe = (h) => (h ? h.quien : sinLeer ? "No se pudo leer quién" : SIN_AUTOR);
  const pagos = asuntosPagados(asuntos).map((a) => {
    const h = anotadas.find((x) => x.tipo === "pago" && x.marca === a.pagado.marca);
    return { id: a.id, titulo: `Pagaste ${a.pagado.etiqueta}`, detalle: a.nota, quien: quienDe(h), dia: h?.dia ?? null, orden: h?.en ?? "", deshacer: { marca: a.pagado.marca } };
  });
  const categorias = anotadas.filter((h) => h.tipo === "categoria").map((h) => ({ id: h.id, titulo: h.titulo, detalle: null, quien: h.quien, dia: h.dia, orden: h.en,
    // A single row's answer is an override that is taken off; a merchant's group wrote a rule, found by the fingerprint kept
    // with its answer (an answer saved before the journal kept it has none, so it has no «Deshacer»).
    deshacer: h.id.startsWith("categoria|") ? { categoria: h.id.slice("categoria|".length) }
      : h.id.startsWith("grupo|") && h.regla ? { grupo: h.id.slice("grupo|".length), regla: h.regla } : null }));
  const porJuez = (asuntos ?? []).filter((a) => a.estado === "hecho" && !a.pagado).map((a) => ({ id: a.id, titulo: a.titulo, detalle: a.nota, quien: JUECES[a.juez], dia: a.fecha ?? null, orden: a.fecha ?? "", deshacer: null }));
  return [...pagos, ...categorias, ...porJuez].sort((a, b) => b.orden.localeCompare(a.orden)).map(({ orden, ...h }) => h);
}
