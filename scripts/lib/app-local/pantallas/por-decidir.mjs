// app-local/pantallas/por-decidir — the «Por decidir» block above the board. PURE view, no JavaScript.
//
// It receives the cards already composed (`app-local/por-decidir.mjs`) and, if one is half answered, its
// simulation. An act button SIMULATES; the save button exists only after a simulation and carries its
// token. What a card cannot settle with buttons leads to its door, and the window actions are
// `finco-ventana:` links (the Mac window serves them, never a route of this app).
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pesos } from "../../pesos.mjs";
import { oculto, categoria, fecha, anclaDePago } from "./marco.mjs";
import { MAX_CONCEPTO } from "../../puente-contrato.mjs";

const campos = (o) => Object.entries(o).map(([k, v]) => oculto(k, v)).join("");

const relleno = (llena) => (llena ? " is-filled" : "");

/** `desde` is the page that asked for the act: the card's act answers there instead of on the board. */
export const accion = (a, tarjeta, llena, desde = null) => {
  const principal = tarjeta.acciones[0] === a;
  const clase = principal ? `k-boton${relleno(llena)}` : "k-action";
  if (a.tipo === "pago") {
    // A link, not a form: «Ya lo pagué» is its own page, which simulates and asks before it writes. `data-guarda` lets the household face drop it for a role that cannot save there.
    return `<a class="${clase}" href="${RUTAS.pagos}#${anclaDePago(a.entidad, a.etiqueta)}" data-guarda="${esc(RUTAS.pagosSimular)}">${esc(a.texto)}</a>`;
  }
  if (a.tipo === "deshacer") {
    // Not a write: the retire simulation shows what undoing changes and asks again before it retires the mark. The form keeps the exact shape `caraDelHogar` judges per role.
    return `<span class="pd-tag-hecho">✓ Hecho</span><form class="pd-acto" method="post" action="${RUTAS.pagosRetirarSimular}">${oculto("id", a.marca)}${oculto("motivo", "error-de-captura")}`
      + `<button class="k-action" type="submit">${esc(a.texto)}</button></form>`;
  }
  // A line the message box could not save whole: its buttons are the routes of «Escríbelo en una línea», answering back on the cards.
  if (a.tipo === "linea") {
    return `<form class="pd-acto" method="post" action="${a.ruta}">${campos(a.campos)}${oculto("desde", "tarjetas")}`
      + `<button class="k-boton${relleno(llena && principal)}" type="submit">${esc(a.texto)}</button></form>`;
  }
  // «Mandar al hogar de tus padres»: the concept to confirm, prefilled with the category's name, and for «Lo hizo mi hermano»
  // which sibling it goes to; no sibling is preselected.
  if (a.tipo === "puente") {
    const para = a.hermanos ? `<label class="pd-campo">Le toca a <select name="para" required><option value="">Elige</option>`
      + `${a.hermanos.map((h) => `<option value="${esc(h.id)}">${esc(h.nombre)}</option>`).join("")}</select></label>` : "";
    return `<form class="pd-acto pd-puente" method="post" action="${a.ruta}">${campos(a.campos)}`
      + `<label class="pd-campo">Qué fue <input type="text" name="concepto" value="${esc(a.concepto)}" maxlength="${MAX_CONCEPTO}" required autocomplete="off"></label>${para}`
      + `<button class="k-boton${relleno(llena && principal)}" type="submit">${esc(a.texto)}</button></form>`;
  }
  // «Subir el PDF» on a card that asks for a statement: the same reception as the clip, answering back on the cards.
  if (a.tipo === "subir") {
    return `<form class="pd-subir" method="post" action="${RUTAS.estadosRecibirGuardar}?desde=tarjetas" enctype="multipart/form-data">`
      + `<input type="file" name="pdf" accept="application/pdf,.pdf" multiple required data-subir-pdf aria-label="PDF del estado de cuenta">`
      + `<button class="k-boton${relleno(llena && principal)}" type="submit">${esc(a.texto)}</button></form>`;
  }
  if (a.tipo === "ir") return `<a class="${clase}" href="${esc(a.href)}"${a.guarda ? ` data-guarda="${esc(a.guarda)}"` : ""}>${esc(a.texto)}</a>`;
  if (a.tipo === "ventana") return `<a class="${clase}" href="${esc(a.href)}">${esc(a.texto)}</a>`;
  return `<form class="pd-acto" method="post" action="${RUTAS.decidirSimular}">${oculto("tipo", a.tipoDeActo)}${campos(a.campos)}${desde ? oculto("desde", desde) : ""}`
    + `<button class="k-boton${relleno(llena && principal)}" type="submit">${esc(a.texto)}</button></form>`;
};

/** An amount cell from the payments judge: a known figure, or the gap (never a zero); a masked figure keeps its dots. */
export const cifraDeMonto = (c) => {
  if (Number.isInteger(c?.centavos)) return esc(pesos(c.centavos, { formato: "pago" }));
  return c && c.estado !== "sin-dato" && !("centavos" in c) ? `<span class="apagado" title="monto oculto">·····</span>` : `<span class="nd">—</span>`;
};

/** The amount column: what avoids interest first, the minimum second and smaller; a matter with no amount draws the gap. */
const monto = (m) => m?.pagado ? `<span class="pd-monto">${cifraDeMonto(m.principal)}<small>pagado</small></span>` : `<span class="pd-monto">${cifraDeMonto(m?.principal)}${m ? `<small>mín. ${cifraDeMonto(m.minimo)}</small>` : `<small>sin monto</small>`}</span>`;

/** «Antes de guardar»: what the simulation says would change, with its button tied to the token. */
export function simulada(s, { desde = null, volver = RUTAS.tablero } = {}) {
  const efecto = s.efecto.length
    ? `<ul class="pd-efecto">${s.efecto.map((x) => `<li>${esc(x.n)} ${x.n === 1 ? "movimiento pasa" : "movimientos pasan"} de ${categoria(x.de)} a ${categoria(x.a)}</li>`).join("")}</ul>`
    : "";
  const segundo = s.segundoSi
    ? `<label class="pd-segundo"><input type="checkbox" name="segundo_si" value="1" required> ${esc(s.segundoSi)}</label>` : "";
  return `<div class="pd-sim" data-por-decidir-simulada><p class="sim"><b>Antes de guardar</b> · ${esc(s.frase)}</p>${efecto}`
    + `<form class="pd-acto" method="post" action="${RUTAS.decidirGuardar}">${oculto("tipo", s.tipoDeActo)}${campos(s.campos)}${oculto("token", s.token)}${desde ? oculto("desde", desde) : ""}${segundo}`
    + `<div class="botones"><button class="k-boton is-filled" type="submit">Guardar</button></div></form>`
    + `<p class="meta"><a class="k-action" href="${volver}">No guardar</a> · el botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p></div>`;
}

/** A notice's amount column says it asks for no payment; it is not a gap in a figure. */
const SIN_PAGO = `<span class="pd-monto pd-sin-pago">sin pago</span>`;

const fila = (t, simulacion, llena) => {
  const aMedias = simulacion && simulacion.id === t.id;
  const marca = `<article class="pd-tarjeta${aMedias ? " pd-a-medias" : ""}${t.hecho ? " pd-hecha" : ""}" data-por-decidir-tarjeta${t.soloVentana ? " data-solo-ventana" : ""} data-fuente="${esc(t.fuente)}" data-tarjeta="${esc(t.id)}">`;
  if (aMedias) return `${marca}<h3>${esc(t.titulo)}</h3>${simulada(simulacion)}</article>`;
  const contexto = [t.detalle, t.lista?.join(" · ")].filter(Boolean).join(" · ");
  return `${marca}<span class="pd-cuando">${t.fecha ? fecha(t.fecha) : ""}</span>`
    + `<div class="pd-que"><h3>${esc(t.titulo)}</h3><small>${esc(contexto)}</small></div>${t.aviso ? SIN_PAGO : monto(t.monto)}`
    + (t.aviso ? "" : `<div class="botones">${t.acciones.map((a) => accion(a, t, llena)).join("")}</div>`) + `</article>`;
};

/** The block, or nothing: with no cards not even an empty title is drawn. */
export function bloqueDeDecidir(tarjetas, { simulacion = null, primary = true } = {}) {
  // A half-answered simulation is not lost because its card fell out of the first ones: it is drawn on its own.
  if (simulacion && !tarjetas?.some((t) => t.id === simulacion.id)) {
    tarjetas = [{ id: simulacion.id, fuente: simulacion.tipoDeActo, etiqueta: "Decide tú", titulo: simulacion.frase, detalle: "Tu respuesta espera tu confirmación.", acciones: [] }, ...(tarjetas ?? [])];
  }
  if (!tarjetas?.length) return "";
  // The filled button goes to the first row still due: a done row or a notice never takes it.
  const primera = tarjetas.findIndex((t) => !t.hecho && !t.aviso);
  return `<section class="caja pd-bloque" data-por-decidir aria-labelledby="pd-t"><div class="pd-cab"><h2 id="pd-t">Por decidir</h2>`
    + `<a class="k-action" href="${RUTAS.semana}">Ver todo</a></div><div class="pd-filas">${tarjetas.map((t, i) => fila(t, simulacion, primary && i === primera)).join("")}</div></section>`;
}

// A browser without the Mac window would show dead `finco-ventana:` links: window-only cards (and a block left with only them) stay hidden until the window marks the page with `data-ventana`, as the header does.
export const CSS_POR_DECIDIR = `.pd-tarjeta[data-solo-ventana]{display:none}html[data-ventana] .pd-tarjeta[data-solo-ventana]{display:grid}
html:not([data-ventana]) .pd-bloque:not(:has(.pd-tarjeta:not([data-solo-ventana]))){display:none}
.pd-bloque{display:grid;gap:var(--sp-3)}.pd-cab{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--sp-2)}
.pd-filas{display:grid}
.pd-tarjeta{display:grid;grid-template-columns:4.5rem minmax(0,1fr) auto auto;align-items:center;gap:var(--sp-1) var(--sp-4);padding:var(--sp-2) 0;border-top:1px solid var(--t-linea)}
.pd-tarjeta:first-child{border-top:0}.pd-tarjeta.pd-a-medias{display:block}
.pd-cuando{font-weight:600;font-variant-numeric:tabular-nums;color:var(--t-suave);font-size:var(--t-sm)}
.pd-que h3{margin:0;font-size:var(--t-md);line-height:1.25}.pd-que small{color:var(--t-suave);font-size:var(--t-xs)}
.pd-monto{font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-lg);text-align:right;min-width:6rem}
.pd-sin-pago{font-weight:400;font-size:var(--t-sm);color:var(--t-suave)}
.pd-monto small{display:block;font-size:var(--t-xs);font-weight:400;color:var(--t-suave)}
.pd-tarjeta .botones{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--sp-3)}.pd-tarjeta form{margin:0}
@media (max-width:640px){.pd-tarjeta{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"que monto" "cuando botones";padding:var(--sp-3) 0}
.pd-tarjeta .botones{max-width:9rem}.pd-tarjeta .botones>*{white-space:normal;text-align:center}.pd-cuando{grid-area:cuando}.pd-que{grid-area:que}.pd-monto{grid-area:monto}.pd-tarjeta .botones{grid-area:botones}.pd-cuando:empty{display:none}}
.pd-hecha .pd-que h3,.pd-hecha .pd-monto,.pd-hecha .pd-cuando{color:var(--t-suave)}
.pd-tarjeta button.k-action{border:0;background:none;padding:0 var(--sp-1);min-width:0;font-weight:400;font-size:inherit;color:var(--t-acento-texto);text-decoration:underline;cursor:pointer}
.pd-tag-hecho{font-size:var(--t-xs);font-weight:600;padding:2px var(--sp-2);border-radius:var(--r-2);background:var(--t-acento-suave);color:var(--t-acento-texto);white-space:nowrap}
.pd-puente{display:flex;flex-wrap:wrap;align-items:flex-end;gap:var(--sp-2)}.pd-campo{display:grid;gap:2px;font-size:var(--t-sm);color:var(--t-suave)}
.pd-campo input,.pd-campo select{font:inherit;color:var(--t-tinta);min-width:12rem}
.pd-lista,.pd-efecto{margin:0;padding-left:var(--sp-4)}.pd-segundo{display:flex;gap:var(--sp-2);align-items:flex-start;margin-block:var(--sp-2)}`;
