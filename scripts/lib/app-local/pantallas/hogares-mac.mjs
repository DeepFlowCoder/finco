// app-local/pantallas/hogares-mac — the Mac's part of «Tus hogares»: the households of this Mac and «Crear otro hogar». PURE
// view, no JavaScript. «Abrir» is a `finco-ventana:` link that only the window acts on, so it shows only in the window
// (`html[data-ventana]`); in a browser the page says where to open it.
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { oculto } from "./marco.mjs";
import { MAX_PERSONAS_LIBRO } from "../../libro-juez.mjs";

/** Rows of people the form shows open; «Más personas» holds the rest up to the book's own limit. */
const PERSONAS_A_LA_VISTA = 4;
const PERSONAS_DE_MAS = MAX_PERSONAS_LIBRO - PERSONAS_A_LA_VISTA;

const TIPOS = Object.freeze({
  hogar: { nombre: "Hogar", detalle: "Tus finanzas, como este: estados de cuenta, cuentas y tu CFO." },
  libro: { nombre: "Libro compartido", detalle: "Gastos que comparten varias personas, cada una con su peso. Sin estados de cuenta, cuentas, CFO ni sobres." },
});

/**
 * Another household of this Mac: its name, a state only while it cannot open, and what opens or finishes it. The one the
 * Terminal is making now offers nothing: «Terminar de crear» there would start a second Terminal over the first one's copy.
 */
function hogar(h, enLaTerminal) {
  const estado = h.estado === "sin-terminar" ? "Sin terminar" : h.estado === "sin-carpeta" ? "No encuentro su carpeta" : "";
  const accion = enLaTerminal ? "" : h.estado === "sin-terminar" ? `<a class="k-action" href="${RUTAS.hogares}?terminar=${h.fila}">Terminar de crear</a>`
    : h.estado === "listo" ? `<a class="k-boton is-filled" href="finco-ventana:cambiarhogar?fila=${h.fila}" data-solo-ventana>Abrir</a><span class="hm-fuera">Se abre desde la ventana de finco.</span>` : "";
  return `<li class="hm-hogar" data-fila="${h.fila}"><div><b>${esc(h.nombre ?? "Hogar sin nombre")}</b>${estado ? `<span class="tj-estado">${estado}</span>` : ""}</div>${accion ? `<div class="hm-accion">${accion}</div>` : ""}</li>`;
}

/** One person of the book. The column titles show once above the rows, so each field carries its own name for a screen reader. */
function filaDePersona(n) {
  return `<div class="hm-persona"><input type="text" name="persona_${n}_nombre" maxlength="80" autocomplete="off" aria-label="Nombre de la persona ${n}">`
    + `<input type="number" name="persona_${n}_peso" min="1" max="99" step="1" value="1" inputmode="numeric" aria-label="Peso de la persona ${n}">`
    + `<label class="hm-yo"><input type="radio" name="yo" value="${n}">Soy yo</label></div>`;
}

/** The book's people: name, weight and which one is the person creating it; «Nadie es yo» when the book is someone else's. */
function personasDelLibro() {
  const vista = Array.from({ length: PERSONAS_A_LA_VISTA }, (_, i) => filaDePersona(i + 1)).join("");
  const mas = Array.from({ length: PERSONAS_DE_MAS }, (_, i) => filaDePersona(PERSONAS_A_LA_VISTA + i + 1)).join("");
  return `<fieldset class="hm-libro"><legend>Personas del libro compartido</legend>`
    + `<p class="tj-detalle">El peso dice qué parte de cada gasto le toca: dos personas con peso 1 pagan mitad y mitad; una con peso 2 paga el doble. Marca cuál eres tú.</p>`
    + `<div class="hm-persona hm-columnas" aria-hidden="true"><span>Nombre</span><span>Peso</span></div>${vista}<details class="hm-mas"><summary>Más personas</summary>${mas}</details>`
    + `<label class="hm-yo"><input type="radio" name="yo" value="nadie" checked>Ninguna soy yo</label></fieldset>`;
}

function formularioDeCrear(m) {
  const t = m.terminar;
  const tipos = t ? oculto("fila", String(t.fila))
    : `<fieldset class="hm-tipos"><legend>¿Qué es?</legend>${Object.entries(TIPOS).map(([valor, x], i) => `<label class="hm-tipo"><input type="radio" name="tipo" value="${valor}"${i === 0 ? " checked" : ""} required><span><b>${esc(x.nombre)}</b><small>${esc(x.detalle)}</small></span></label>`).join("")}</fieldset>`;
  const nombres = t ? "" : `<label>Nombre del hogar nuevo<input type="text" name="nombre" maxlength="40" required autocomplete="off"></label>`
    + (m.sinNombre ? `<label>¿Cómo se llama este hogar?<input type="text" name="nombre_este" maxlength="40" required autocomplete="off"${m.nombreEste ? ` value="${esc(m.nombreEste)}"` : ""}></label>` : "");
  const libro = !t || t.tipo === "libro" ? personasDelLibro() : "";
  const contenido = `<p class="tj-detalle">Cada hogar guarda sus datos en su propio volumen cifrado, con su propio código de recuperación. Al seguir se abre la Terminal: ahí ves ese código una sola vez y lo tecleas para confirmar que lo guardaste.</p>`
    + (m.rechazo ? `<p class="hm-rechazo" role="alert">${esc(m.rechazo)}</p>` : "")
    + `<form method="post" action="${RUTAS.hogaresCrear}" class="hm-form">${nombres}${tipos}${libro}`
    + `<div class="tj-acciones"><button class="k-boton is-filled" type="submit">${t ? "Seguir en la Terminal" : "Crear y seguir en la Terminal"}</button></div></form>`;
  if (t) return `<article class="tj-tarjeta hm-crear" id="crear"><h2 class="tj-titulo">Terminar de crear «${esc(t.nombre)}»</h2>${contenido}</article>`;
  // Making a household is rare: the form waits folded in the page's own accordion, and opens again with its refusal.
  return `<details class="hm-crear hm-elige" id="crear"${m.rechazo ? " open" : ""}><summary>Crear otro hogar</summary><div class="cuerpo">${contenido}</div></details>`;
}

/** The households of this Mac and the way to make another, or why neither can be shown. */
export function seccionDeLaMac(m) {
  if (!m.disponible) return `<article class="tj-tarjeta"><p class="hm-rechazo" role="alert">${esc(m.rechazo)}</p></article>`;
  const curso = m.enCurso ? `<article class="tj-tarjeta hm-curso" role="status"><h2 class="tj-titulo">Sigue en la Terminal</h2><p class="tj-detalle">Ahí se crea «${esc(m.enCurso.nombre)}» y ves su código de recuperación una sola vez. Cuando la Terminal diga «Listo», vuelve a cargar esta página y elige «Abrir».</p>`
    + `<div class="tj-acciones"><a class="k-boton is-filled" href="${RUTAS.hogares}">Volver a cargar</a></div></article>` : "";
  const otros = m.hogares.filter((h) => !h.este);
  const lista = otros.length ? `<article class="tj-tarjeta"><h2 class="tj-titulo">También en esta Mac</h2><ul class="hm-hogares">${otros.map((h) => hogar(h, h.fila === m.enCurso?.fila)).join("")}</ul>`
    + (otros.some((h) => h.estado === "listo") ? `<p class="tj-detalle">Al abrir otro hogar, este se cierra y aquel se abre en esta ventana. Los avisos y el teléfono de cada hogar siguen como estaban.</p>` : "") + `</article>` : "";
  const crear = m.terminar || (m.libre && !m.enCurso) ? formularioDeCrear(m)
    : m.rechazo ? `<article class="tj-tarjeta"><p class="hm-rechazo" role="alert">${esc(m.rechazo)}</p></article>` : "";
  return `${curso}${lista}${crear}`;
}

export const CSS_HOGARES_MAC = `.hm-hogares{list-style:none;margin:0;padding:0;display:grid}
.hm-hogar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);padding:var(--sp-3) 0;border-top:1px solid var(--t-linea)}
.hm-hogar>div:first-child{display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2);min-width:0}
.hm-hogar .tj-estado{font-size:var(--t-xs);background:var(--t-bg);color:var(--t-suave);border:1px solid var(--t-linea)}
.hm-accion{display:flex;align-items:center;gap:var(--sp-2)}.hm-accion .k-boton,.hm-accion .k-action{min-height:var(--ctl)}
.hm-accion [data-solo-ventana]{display:none}html[data-ventana] .hm-accion [data-solo-ventana]{display:inline-flex}
.hm-fuera{font-size:var(--t-xs);color:var(--t-suave)}html[data-ventana] .hm-fuera{display:none}
details.hm-crear{margin:0}details.hm-crear .cuerpo{display:grid;gap:var(--sp-3);padding-bottom:var(--sp-3)}
.hm-form{display:grid;gap:var(--sp-3)}
.hm-form>label{display:grid;gap:var(--sp-1);font-size:var(--t-sm)}
.hm-form fieldset{display:grid;gap:var(--sp-2);margin:0;padding:0;border:0;min-width:0}
.hm-form legend{padding:0;margin-bottom:var(--sp-2);font-size:var(--t-sm);font-weight:600}
.hm-tipo{display:flex;align-items:flex-start;gap:var(--sp-2);padding:var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);cursor:pointer}
.hm-tipo:has(input:checked){border-color:var(--t-acento-texto);background:var(--t-acento-suave)}
.hm-tipo input{margin-top:3px}.hm-tipo span{display:grid;gap:2px}.hm-tipo small{color:var(--t-suave);font-size:var(--t-xs)}
/* Each row is a grid of its own and the title row has no «Soy yo»: the third column's floor, wider than «Soy yo» with its
   radio, gives every row the same columns so «Peso» stands over the weights. */
.hm-persona{display:grid;grid-template-columns:minmax(0,1fr) 5.5rem minmax(5.5rem,auto);align-items:center;gap:var(--sp-2)}
.hm-persona>input{width:100%}
.hm-columnas{font-size:var(--t-sm);margin-bottom:calc(-1 * var(--sp-1))}
.hm-yo{display:flex;align-items:center;gap:var(--sp-2);min-height:var(--ctl);font-size:var(--t-sm)}
.hm-mas,.hm-mas[open]{margin:0;padding:0;border:0;border-radius:0;background:none;overflow:visible}
.hm-mas>summary{min-height:var(--ctl);padding:0;display:flex;align-items:center;gap:var(--sp-2);cursor:pointer;color:var(--t-acento-texto);font-weight:600}
/* The page's accordion marks every summary inside an open details: the fold of «Más personas» says its own state. */
.hm-crear .hm-mas>summary::after{content:"+";margin-left:0;color:inherit}.hm-crear .hm-mas[open]>summary::after{content:"\\2212"}
.hm-mas[open]{display:grid;gap:var(--sp-2)}
.hm-elige .hm-libro{display:none}.hm-elige:has(input[name=tipo][value=libro]:checked) .hm-libro{display:grid}
.hm-rechazo{margin:0;padding:var(--sp-2) var(--sp-3);border-radius:var(--r-2);background:var(--t-bg);border:1px solid var(--t-linea-fuerte);font-weight:600}
@media (max-width:480px){.hm-persona{grid-template-columns:minmax(0,1fr) 4.5rem}.hm-persona .hm-yo{grid-column:1/-1}}
`;
