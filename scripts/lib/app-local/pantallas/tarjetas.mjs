// app-local/pantallas/tarjetas — «Tus tarjetas» and «Tus hogares»: the phone's entry. PURE view, no JavaScript.
//
// It draws the state already composed (`app-local/tarjetas.mjs`): each card says its state and judge, its title, its figure
// with the source the judge gave, whom it waits for and its buttons, the filled one last. A card's act button SIMULATES on the
// board's route (`desde=tarjetas` brings the answer back here); what a button cannot settle leads to its usual door. A card is
// shown one at a time with `?n=` and «1 de N», or as a list with `?vista=lista`: both are links, so the page needs no script.
// The household's face (`caraDelHogar`) takes out the buttons a role cannot use and leaves the cards in place.
import { esc, cabezaDePagina } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { textoDeEspera } from "../tarjetas.mjs";
import { pagina, fecha } from "./marco.mjs";
import { accion, simulada, cifraDeMonto, CSS_POR_DECIDIR } from "./por-decidir.mjs";

const NOMBRES_DE_ROL = Object.freeze({ capitan: "Administra", escritura: "Anota", lectura: "Solo lee" });
const FRASE_DE_ROL = Object.freeze({
  capitan: "Administras este hogar", escritura: "Anotas en este hogar", lectura: "Solo lees este hogar: ves las tarjetas, no las resuelves",
});

const A_TARJETAS = RUTAS.tarjetas;
const href = (q = {}) => { const p = new URLSearchParams(q).toString(); return p ? `${A_TARJETAS}?${p}` : A_TARJETAS; };

/** The figure of a payment card with the source the judge named, or the notice's own words. */
const cifra = (t) => {
  if (!t.monto) return "";
  const m = t.monto;
  return m.pagado ? `<p class="tj-cifra">${cifraDeMonto(m.principal)} <small>pagado</small></p>`
    : `<p class="tj-cifra">${cifraDeMonto(m.principal)} <small>mín. ${cifraDeMonto(m.minimo)}</small></p>`;
};

const estadoDe = (t) => (t.hecho ? "hecha" : t.aviso ? "aviso" : t.etiqueta === "Decide tú" ? "decide" : "espera");

/** One card. The first action is the card's own answer (`acciones[0]`): it goes last and filled, after the quieter ones. */
function tarjeta(t, simulacion) {
  if (simulacion && simulacion.id === t.id) {
    return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-estado="a-medias"><h2 class="tj-titulo">${esc(t.titulo)}</h2>${simulada(simulacion, { desde: "tarjetas", volver: A_TARJETAS })}</article>`;
  }
  const llenas = t.acciones.length ? [...t.acciones.slice(1), t.acciones[0]] : [];
  const botones = llenas.map((a) => accion(a, t, a === t.acciones[0] && !t.aviso, "tarjetas")).join("");
  const contexto = [t.detalle, t.lista?.join(" · ")].filter(Boolean).join(" · ");
  return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-fuente="${esc(t.fuente)}" data-estado="${estadoDe(t)}"${t.soloVentana ? " data-solo-ventana" : ""}>`
    + `<div class="tj-cab"><span class="tj-estado">${esc(t.etiqueta)}</span><span class="tj-juez">${esc(t.juez)}</span>${t.fecha ? `<span class="tj-fecha">${fecha(t.fecha)}</span>` : ""}</div>`
    + `<h2 class="tj-titulo">${esc(t.titulo)}</h2>${cifra(t)}${contexto ? `<p class="tj-detalle">${esc(contexto)}</p>` : ""}`
    + `<p class="tj-espera" data-espera="${esc(t.espera.estado)}">${esc(textoDeEspera(t.espera))}</p>`
    + `<div class="tj-acciones">${botones}</div></article>`;
}

/** «1 de N» with the arrows as links; the list view is one link away and so is the single card. */
function paginador(indice, total, vista) {
  if (vista === "lista") return `<p class="tj-pie"><a class="k-action" href="${href()}">Ver una a la vez</a></p>`;
  const antes = indice > 0 ? `<a class="k-action" rel="prev" href="${href({ n: indice })}">← Anterior</a>` : `<span class="tj-sin">← Anterior</span>`;
  const despues = indice < total - 1 ? `<a class="k-action" rel="next" href="${href({ n: indice + 2 })}">Siguiente →</a>` : `<span class="tj-sin">Siguiente →</span>`;
  return `<nav class="tj-pagina" aria-label="Tus tarjetas">${antes}<b>${indice + 1} de ${total}</b>${despues}</nav>`
    + `<p class="tj-pie"><a class="k-action" href="${href({ vista: "lista" })}">Ver todas en lista</a></p>`;
}

function hechas(lista) {
  if (!lista.length) return `<p class="tj-vacio">Todavía no has resuelto ninguna tarjeta.</p>`;
  return `<ul class="tj-hechas">${lista.map((h) => `<li class="tj-hecha" data-tarjeta="${esc(h.id)}"><div><b>${esc(h.titulo)}</b>`
    + `<small>${esc(h.quien)}${h.dia ? ` · ${fecha(h.dia)}` : ""}${h.detalle ? ` · ${esc(h.detalle)}` : ""}</small></div>`
    + `${h.deshacer ? accion({ tipo: "deshacer", texto: "Deshacer", marca: h.deshacer.marca }, { acciones: [] }, false) : ""}</li>`).join("")}</ul>`;
}

const cuenta = (n, a) => `${n} por resolver${a ? ` · ${a} ${a === 1 ? "aviso" : "avisos"}` : ""}`;

export function paginaTarjetas(estado) {
  const t = estado.tarjetas;
  const avisos = t.abiertas.filter((x) => x.aviso).length;
  const barra = `<div class="tj-barra"><a class="tj-hogar" href="${RUTAS.hogares}" title="Tus hogares">${esc(t.hogar)} <span aria-hidden="true">▾</span></a>`
    + `<a class="tj-hechas-enlace" href="${href({ hechas: 1 })}">Hechas ${t.hechas.length}</a></div>`;
  let cuerpo;
  if (t.verHechas) {
    cuerpo = `<section class="tj" data-hechas><p class="tj-persona">${esc(FRASE_DE_ROL[t.rol])}</p><p><a class="k-action" href="${A_TARJETAS}">← Tus tarjetas</a></p>${hechas(t.hechas)}</section>`;
  } else if (!t.abiertas.length) {
    cuerpo = `<section class="tj"><p class="tj-persona">${esc(FRASE_DE_ROL[t.rol])}</p><p class="tj-vacio">No tienes nada por resolver.</p></section>`;
  } else {
    const visibles = t.vista === "lista" ? t.abiertas : [t.abiertas[Math.min(t.indice, t.abiertas.length - 1)]];
    cuerpo = `<section class="tj" data-tarjetas data-vista="${esc(t.vista)}"><p class="tj-persona">${esc(FRASE_DE_ROL[t.rol])} · ${esc(cuenta(t.abiertas.length - avisos, avisos))}</p>`
      + `<div class="tj-baraja">${visibles.map((x) => tarjeta(x, t.simulacion)).join("")}</div>${paginador(Math.min(t.indice, t.abiertas.length - 1), t.abiertas.length, t.vista)}</section>`;
  }
  return pagina({
    titulo: "Tus tarjetas", encabezado: "Tus tarjetas", aTarjetas: false, css: `${CSS_POR_DECIDIR}\n${CSS_TARJETAS}`, acuse: estado.acuse, huecos: estado.huecos,
    cabecera: cabezaDePagina({ ceja: "", titulo: "Tus tarjetas", debajo: barra }), cuerpo,
  });
}

export function paginaHogares(estado) {
  const h = estado.hogares;
  const lista = h.legible && h.personas.length
    ? `<ul class="tj-personas">${h.personas.map((p) => `<li><b>${esc(p.nombre)}</b><span class="tj-rol" data-rol="${esc(p.rol)}">${esc(NOMBRES_DE_ROL[p.rol])}</span></li>`).join("")}</ul>`
    : `<p class="tj-vacio">${h.legible ? "Todavía no hay personas en este hogar: se agregan en «Aparatos», en la Mac." : "No se pudo leer la lista de personas de este hogar."}</p>`;
  return pagina({
    titulo: "Tus hogares", encabezado: "Tus hogares", css: CSS_TARJETAS,
    cuerpo: `<section class="tj tj-hogares"><article class="tj-tarjeta" data-hogar><div class="tj-cab"><span class="tj-estado">Hogar actual</span></div>`
      + `<h2 class="tj-titulo">${esc(h.nombre)}</h2>${lista}<p class="tj-detalle">Cada hogar tiene su propio libro y sus propias personas. Los papeles son tres: administra, anota y solo lee.</p></article></section>`,
  });
}

// Tokens only (`--t-*`, `--sp-*`, `--r-*`): the card is one raised surface with a quiet head, the figure in the numeric face,
// and the actions in a row that wraps, the filled one last. A card sets 44 px targets for every control.
const CSS_TARJETAS = `.tj{display:grid;gap:var(--sp-3)}.tj-persona{margin:0;color:var(--t-suave);font-size:var(--t-sm)}
.tj-barra{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);margin-top:var(--sp-1)}
.tj-hogar,.tj-hechas-enlace{display:inline-flex;align-items:center;gap:var(--sp-1);min-height:var(--ctl);padding:0 var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font-weight:600;text-decoration:none}
.tj-baraja{display:grid;gap:var(--sp-3)}
.tj-tarjeta{display:grid;gap:var(--sp-2);padding:var(--sp-4);border:1px solid var(--t-linea);border-radius:var(--r-3);background:var(--t-sup);min-width:0;overflow-wrap:anywhere}
.tj-tarjeta[data-solo-ventana]{display:none}html[data-ventana] .tj-tarjeta[data-solo-ventana]{display:grid}
.tj-cab{display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2);font-size:var(--t-xs);color:var(--t-suave)}
.tj-estado{font-weight:600;padding:2px var(--sp-2);border-radius:var(--r-2);background:var(--t-acento-suave);color:var(--t-acento-texto)}
[data-estado="aviso"] .tj-estado{background:var(--t-bg);color:var(--t-suave);border:1px solid var(--t-linea)}
.tj-titulo{margin:0;font-size:var(--t-lg);line-height:1.25}
.tj-cifra{margin:0;font-family:var(--t-cifra);font-weight:600;font-size:1.5rem;font-variant-numeric:tabular-nums}.tj-cifra small{font-size:var(--t-xs);font-weight:400;color:var(--t-suave)}
.tj-detalle{margin:0;color:var(--t-suave);font-size:var(--t-sm)}.tj-espera{margin:0;font-size:var(--t-sm);font-weight:600}
.tj-acciones{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--sp-3);margin-top:var(--sp-2)}.tj-acciones:empty{display:none}.tj-acciones form{margin:0}
.tj-acciones .k-boton,.tj-acciones .k-action{min-height:var(--ctl)}
.tj-pagina{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-2)}.tj-sin{color:var(--t-suave);opacity:.5;padding:0 var(--sp-2)}
.tj-pie{margin:0;text-align:center}
.tj-vacio{color:var(--t-suave)}
.tj-hechas,.tj-personas{list-style:none;margin:0;padding:0;display:grid;gap:var(--sp-2)}
.tj-hecha,.tj-personas li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);padding:var(--sp-3) 0;border-top:1px solid var(--t-linea)}
.tj-hecha small{display:block;color:var(--t-suave);font-size:var(--t-xs)}.tj-hecha form{margin:0}
.tj-rol{font-size:var(--t-xs);font-weight:600;padding:2px var(--sp-2);border-radius:var(--r-2);background:var(--t-acento-suave);color:var(--t-acento-texto)}
`;
