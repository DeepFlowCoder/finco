// app-local/preparados — the cards «Preparó tu CFO»: the drafts the CFO left, as cards that wait for the person's tap. A draft
// is NEVER saved from here: its button opens the act's own simulate-then-apply route (`rutas/preparados.mjs`) with what the
// person dictated, and that route asks before it writes. Reading is read-only except for deleting what expired.
import { RUTAS } from "./contrato.mjs";
import { preparadosPendientes } from "../acciones/preparados.mjs";
import { nombreDeCategoria } from "../nombres-del-hogar.mjs";

const JUEZ_DE_PREPARADOS = "Preparó tu CFO";
/** What follows «pago» for each kind, its preposition included: «de» + «el» is written «del». */
const TRAS_PAGO = Object.freeze({ minimo: "del mínimo", pngi: "para no generar intereses", previsto: "del pago previsto" });
const pesosDe = (monto) => `$${Number(monto).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** The card of one draft, by its act. The labels are the real ones: they are read here, for this screen only. */
function tarjetaDePreparado(p) {
  const c = p.campos;
  const cab = { id: `preparado|${p.id}`, fuente: "preparado", etiqueta: "Preparó tu CFO", juez: JUEZ_DE_PREPARADOS, soloAdmin: true };
  const acciones = (texto) => [
    { tipo: "linea", texto, ruta: RUTAS.tarjetasPreparadoAbrir, campos: { id: p.id } },
    { tipo: "linea", texto: "Descartar", ruta: RUTAS.tarjetasPreparadoDescartar, campos: { id: p.id } },
  ];
  if (p.acto === "pago-hecho") {
    const que = c.tipo === "otro" ? `de ${pesosDe(c.monto)}` : TRAS_PAGO[c.tipo];
    return { ...cab, titulo: `¿Ya pagaste ${c.etiqueta}?`, detalle: `Tu CFO entendió: pago ${que} hecho el ${c.fecha}. Revisa antes de guardar; no se paga nada.`, acciones: acciones("Revisar y guardar") };
  }
  if (p.acto === "gasto-dictado") {
    return { ...cab, titulo: `Gasto dictado: «${c.texto}»`, detalle: "Se anota como gasto provisional; hasta que lo guardes no cuenta.", acciones: acciones("Guardar gasto") };
  }
  return { ...cab, titulo: `Tope de ${nombreDeCategoria(c.categoria)}: ${pesosDe(c.monto)} al mes`, detalle: "Cambia el límite de esa categoría en tu plan. Revisa antes de guardar.", acciones: acciones("Revisar y guardar") };
}

/**
 * The cards of the drafts that still wait, newest first. A file that does not verify against the audit key, expired or already
 * handled is not a card; an unreadable folder is no card at all (never an error on the page).
 */
export function tarjetasPreparadas(ctx, ahora = ctx.ahora ?? new Date()) {
  return preparadosPendientes(ctx, ahora).map((p) => ({ ...tarjetaDePreparado(p), espera: { estado: "hogar", persona: null } }));
}
