// app-local/pantallas/libro — «Tus tarjetas» of a shared book, its sheets and its message box. PURE view.
//
// It draws the state `rutas/libro.mjs` composed: each card's buttons are the acts the book's judge already accepted, each
// carrying that judge's token, so nothing here decides who may do what. A card is shown one at a time with «1 de N» or as a
// list, by links; the page works with no script, which only rewrites the line under the box, sends a card's receipt once it
// is chosen and copies the month's summary.
// The household has no CFO, so the page carries no section bar and no line to a model.
import { esc, cabezaDePagina } from "../../pagina-local.mjs";
import { pesos } from "../../pesos.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, fecha, oculto } from "./marco.mjs";
import { CSS_TARJETAS, SCRIPT_DE_TARJETAS } from "./tarjetas.mjs";
import { CSS_POR_DECIDIR } from "./por-decidir.mjs";
import { leerLineaDelLibro, destinoDelLibro } from "../libro-linea.mjs";
import { MAX_RECIBO_BYTES } from "../../recibos-hogar.mjs";

const FRASE_DE_ROL = Object.freeze({ capitan: "Administras este hogar", escritura: "Anotas en este hogar", lectura: "Solo ves este hogar" });
const TITULOS = Object.freeze({ tarjetas: "Tus tarjetas", saldos: "Saldos", resumen: "Resumen del mes", hechas: "Hechas" });
const SIN_CFO = "Sin CFO en este hogar: su libro no sale de la Mac.";
const CLIP = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const enlace = (ruta, q = {}) => { const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v != null)).toString(); return p ? `${ruta}?${p}` : ruta; };
const campos = (o) => Object.entries(o).map(([k, v]) => oculto(k, v)).join("");
const TIPOS_DE_RECIBO = "image/jpeg,image/png,application/pdf";
const estadoDe = (t) => (t.aviso ? "aviso" : t.etiqueta === "Para revisar" ? "revisar" : "espera");

/**
 * One button of a card. `i` is the card's place in the deck, so an answer lands where the person was. The judge's filled answer
 * stays filled only on the card that holds the page's one main action (`llena`); elsewhere it is bordered.
 */
function boton(a, t, i, total, llena) {
  const relleno = a.lleno && llena ? " is-filled" : "";
  if (a.tipo === "enlace") {
    const destino = a.destino === "saldos" ? RUTAS.libroSaldos
      : a.destino === "elegir" ? enlace(RUTAS.tarjetas, { elegir: t.id, n: i + 1 })
        : enlace(RUTAS.tarjetas, { n: ((i + 1) % total) + 1 });
    return `<a class="${a.lleno ? `k-boton${relleno}` : "k-action"}" href="${esc(destino)}">${esc(a.texto)}</a>`;
  }
  // «Adjuntar recibo» posts to the box's own route, the one that takes a file: with a script, choosing the file sends it.
  if (a.tipo === "recibo") {
    return `<form class="pd-acto lb-recibo" method="post" action="${RUTAS.libroAnotar}" enctype="multipart/form-data">${campos(a.campos)}${oculto("n", String(i + 1))}`
      + `<label class="k-action lb-adjuntar">${CLIP}${esc(a.texto)}<input type="file" name="recibo" accept="${TIPOS_DE_RECIBO}" required data-libro-adjuntar></label>`
      + `<button class="k-boton" type="submit" data-libro-adjuntar-enviar>Guardar recibo</button></form>`;
  }
  const accion = a.tipo === "confirmar" ? RUTAS.libroSimular : a.tipo === "visto" ? RUTAS.libroVistoGuardar : RUTAS.libroActo;
  const datos = a.tipo === "visto" ? { gasto: a.gasto } : a.campos;
  return `<form class="pd-acto" method="post" action="${accion}">${campos(datos)}${oculto("n", String(i + 1))}<button class="k-boton${relleno}" type="submit">${esc(a.texto)}</button></form>`;
}

function tarjeta(t, i, total, llena) {
  return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-estado="${estadoDe(t)}">`
    + `<div class="tj-cab"><span class="tj-estado">${esc(t.etiqueta)}</span><span class="tj-juez">${esc(t.fuente)}</span></div>`
    + `<h2 class="tj-titulo">${esc(t.titulo)}</h2>${t.pre ? `<p class="tj-detalle lb-pre">${esc(t.pre)}</p>` : ""}`
    + `${t.cifra ? `<p class="tj-cifra">${esc(t.cifra)}</p>` : ""}<p class="tj-detalle">${esc(t.nota)}</p>`
    + `<div class="tj-acciones">${t.acciones.map((a) => boton(a, t, i, total, llena)).join("")}</div></article>`;
}

/** «Antes de guardar» of a withdrawal, in the card's place: the save carries the token the book's simulation gave. */
const confirmacion = (c, i) => `<article class="tj-tarjeta" data-tarjeta="${esc(c.id)}" data-estado="a-medias"><h2 class="tj-titulo">${esc(c.titulo)}</h2>`
  + `<div class="pd-sim" data-libro-confirmar><p class="sim"><b>Antes de guardar</b> · ${esc(c.frase)}</p>`
  + `<form class="pd-acto" method="post" action="${RUTAS.libroActo}">${campos(c.campos)}${oculto("n", String(i + 1))}<div class="botones"><button class="k-boton is-filled" type="submit">${esc(c.boton)}</button></div></form>`
  + `<p class="meta"><a class="k-action" href="${enlace(RUTAS.tarjetas, { n: i + 1 })}">No retirarlo</a></p></div></article>`;

function cuenta(l) {
  const esperan = l.tarjetas.filter((t) => !t.aviso).length, avisos = l.tarjetas.length - esperan;
  const primero = l.rol === "lectura" ? `${esperan} para ti` : `${esperan} ${esperan === 1 ? "te espera" : "te esperan"}`;
  return `${primero} · ${avisos} ${avisos === 1 ? "aviso" : "avisos"}`;
}

function deck(l) {
  if (!l.tarjetas.length) return `<p class="tj-vacio">No tienes nada por resolver en este hogar.</p>`;
  const total = l.tarjetas.length, i = Math.min(l.indice, total - 1);
  const suelta = l.confirmar && !l.tarjetas.some((t) => t.id === l.confirmar.id) ? confirmacion(l.confirmar, i) : "";
  // The page's one filled button: a withdrawal waiting for its «sí», else the first shown card whose judge fills an answer.
  const vistas = l.vista === "lista" ? l.tarjetas : [l.tarjetas[i]];
  const llena = suelta || vistas.some((t) => t.id === l.confirmar?.id) ? null : vistas.find((t) => t.acciones.some((a) => a.lleno))?.id;
  const dibujada = (t, k) => (l.confirmar?.id === t.id ? confirmacion(l.confirmar, k) : tarjeta(t, k, total, t.id === llena));
  if (l.vista === "lista") {
    return `${suelta}<div class="tj-baraja">${l.tarjetas.map(dibujada).join("")}</div><p class="tj-pie"><a class="k-action" href="${RUTAS.tarjetas}">Ver una a la vez</a></p>`;
  }
  const antes = i > 0 ? `<a class="k-action" rel="prev" href="${enlace(RUTAS.tarjetas, { n: i })}">← Anterior</a>` : `<span class="tj-sin">← Anterior</span>`;
  const despues = i < total - 1 ? `<a class="k-action" rel="next" href="${enlace(RUTAS.tarjetas, { n: i + 2 })}">Siguiente →</a>` : `<span class="tj-sin">Siguiente →</span>`;
  return `${suelta}<div class="tj-baraja">${dibujada(l.tarjetas[i], i)}</div><nav class="tj-pagina" aria-label="Tus tarjetas">${antes}<b>${i + 1} de ${total}</b>${despues}</nav>`
    + `<p class="tj-pie"><a class="k-action" href="${enlace(RUTAS.tarjetas, { vista: "lista" })}">Ver todas en lista</a></p>`;
}

const volver = (ruta = RUTAS.tarjetas, texto = "← Tus tarjetas") => `<p><a class="k-action" href="${ruta}">${esc(texto)}</a></p>`;
const fila = (nombre, valor, extra = "") => `<li><b>${nombre}</b><span>${valor}</span>${extra}</li>`;

const monto = (etiqueta) => `<label class="lb-campo"><span>${esc(etiqueta)}</span><input class="tj-campo" type="text" name="monto" inputmode="decimal" placeholder="500" autocomplete="off" maxlength="20" required></label>`;

/** The fund's notes, folded under its line: what the person put in and, for whoever administers, what it gave back. */
function notasDelFondo(a) {
  if (!a) return "";
  const puse = a.puse ? `<form class="lb-forma lb-fondo-forma" method="post" action="${RUTAS.libroFondo}">${oculto("que", "puse")}${monto("Cuánto pusiste")}`
    + `<button class="k-boton" type="submit">Lo puse en el fondo</button></form>` : "";
  const devolvio = a.devolvio.length ? `<form class="lb-forma lb-fondo-forma" method="post" action="${RUTAS.libroFondo}">${oculto("que", "devolvio")}`
    + `<label class="lb-campo"><span>El fondo le devolvió a</span><select class="tj-campo" name="a_id">${a.devolvio.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("")}</select></label>`
    + `${monto("Cuánto")}<button class="k-boton" type="submit">Anotar lo que devolvió</button></form>` : "";
  return `<details class="lb-fondo"><summary>Anotar en el fondo</summary>${puse}${devolvio}`
    + `<p class="tj-detalle">Un gasto que pagó el fondo va en la caja, con «fondo» al final: «300 pan fondo».</p></details>`;
}

function saldos(s) {
  const gente = s.personas.map((p) => fila(`${esc(p.nombre)}${p.yo ? " (tú)" : ""}${p.retirada ? " · ya no está" : ""}`, `puso ${esc(p.puso)} · le tocan ${esc(p.toca)}<br><b>${esc(p.saldo)}</b>`)).join("")
    + s.fondo.map((f) => `<li data-fondo><b>${esc(f.nombre)}</b><span>${esc(f.frase)}</span></li>`).join("");
  const pasos = s.pasos.length
    ? `<ul class="lb-filas">${s.pasos.map((x) => fila(`${esc(x.de)} → ${esc(x.a)}`, esc(x.cifra), x.boton ? `<form class="pd-acto" method="post" action="${RUTAS.libroActo}">${campos(x.boton.campos)}${oculto("volver", "saldos")}<button class="k-boton${x.boton.lleno ? " is-filled" : ""}" type="submit">${esc(x.boton.texto)}</button></form>` : "")).join("")}</ul>`
    : `<p class="tj-detalle">Están a mano.</p>`;
  const mes = s.mes.movimientos.length
    ? `<ul class="lb-filas">${s.mes.movimientos.map((m) => `<li${m.cuenta ? "" : " data-no-cuenta"}><b>${esc(m.texto)}</b><span>${esc(m.cifra)} · ${fecha(m.fecha)} · ${esc(m.estado)}</span></li>`).join("")}</ul>`
    : `<p class="tj-detalle">Nada anotado este mes.</p>`;
  return `<section class="tj lb-hoja" data-libro-hoja="saldos">${volver()}`
    + `<div class="tj-tarjeta lb-panel"><h3>Entre los ${s.gente}</h3><p class="tj-cifra">${esc(s.total)}</p><p class="tj-detalle">lo anotado que cuenta, hasta hoy</p></div>`
    + `<div class="tj-tarjeta lb-panel"><h3>Cada quien</h3><ul class="lb-filas lb-gente">${gente}</ul>${notasDelFondo(s.fondoActos)}</div>`
    + `<div class="tj-tarjeta lb-panel"><h3>Para quedar a mano</h3>${pasos}<p class="tj-detalle">finco no mueve dinero: cada quien paga por su lado y lo anota aquí.</p></div>`
    + `<div class="tj-tarjeta lb-panel"><h3>En ${esc(s.mes.nombre)}</h3>${mes}<p><a class="k-action" href="${RUTAS.libroResumen}">Resumen del mes</a></p></div></section>`;
}

function resumen(r) {
  const meses = `<nav class="tj-pagina" aria-label="Otros meses"><a class="k-action" href="${enlace(RUTAS.libroResumen, { mes: r.anterior })}">← Mes anterior</a>`
    + (r.siguiente ? `<a class="k-action" href="${enlace(RUTAS.libroResumen, { mes: r.siguiente })}">Mes siguiente →</a>` : `<span class="tj-sin">Mes siguiente →</span>`) + `</nav>`;
  return `<section class="tj lb-hoja" data-libro-hoja="resumen">${volver(RUTAS.libroSaldos, "← Saldos")}`
    + `<div class="tj-tarjeta lb-panel"><h3>${esc(r.nombre)}</h3><pre class="lb-resumen" data-libro-resumen>${esc(r.texto)}</pre>`
    + `<div class="tj-acciones"><button class="k-boton is-filled" type="button" data-libro-copiar hidden>Copiar</button></div>`
    + `<p class="tj-detalle" data-libro-copiado>Lo copias tú; finco no lo manda.</p></div>${meses}</section>`;
}

const hechas = (lista) => `<section class="tj lb-hoja" data-libro-hoja="hechas">${volver()}`
  + (lista.length ? `<ul class="tj-hechas">${lista.map((h) => `<li class="tj-hecha" data-tarjeta="${esc(h.id)}"><div><b>${esc(h.titulo)}</b><small>${esc(h.quien)}${h.dia ? ` · ${fecha(h.dia)}` : ""}</small></div></li>`).join("")}</ul>`
    : `<p class="tj-vacio">Aún nada en este hogar.</p>`) + `</section>`;

/**
 * The box, for whoever writes: «monto qué [quién pagó]» and a clip for one receipt photo or PDF, in ONE form. The line under
 * it says where the expense goes before it is sent; the wrapper carries the book's people because a `<form>` of this app
 * takes no attribute beyond class, method, action and enctype. Whoever only reads gets the two lines and no form.
 */
function caja(l) {
  if (!l.caja) return `<div class="tj-caja lb-caja"><p class="tj-destino">Solo ves este hogar: no anotas ni confirmas.</p><p class="tj-destino">${SIN_CFO}</p></div>`;
  const { personas, yo, texto, fondo = null } = l.caja;
  const otra = personas.find((p) => p.id !== yo)?.nombre.split(" ")[0];
  const linea = destinoDelLibro(leerLineaDelLibro(texto, personas, yo, fondo), { hogar: l.hogar, personas, conRecibo: false, fondo }, pesos);
  return `<div class="tj-caja lb-caja" data-libro-caja data-tope="${MAX_RECIBO_BYTES}" data-personas="${esc(JSON.stringify(personas))}" data-yo="${yo ?? ""}" data-fondo="${fondo ? esc(JSON.stringify(fondo)) : ""}" data-hogar="${esc(l.hogar)}">`
    + `<form class="lb-forma" method="post" action="${RUTAS.libroAnotar}" enctype="multipart/form-data">`
    + `<p class="lb-archivo" data-libro-archivo hidden><span><b data-libro-archivo-nombre></b> · se guarda con el gasto</span><button class="k-action" type="button" data-libro-quitar>Quitar</button></p>`
    + `<div class="tj-fila"><label class="lb-clip" title="Adjuntar un recibo">${CLIP}<span class="lb-oculto">Adjuntar un recibo</span>`
    + `<input type="file" name="recibo" accept="${TIPOS_DE_RECIBO}" data-libro-recibo></label>`
    + `<input class="tj-campo" type="text" name="texto" value="${esc(texto)}" placeholder="${esc(`1200 luz${otra ? ` ${otra}` : ""}`)}" aria-label="Gasto: monto, qué fue y quién pagó" autocomplete="off" maxlength="1000" required data-libro-texto>`
    + `<button class="tj-enviar" type="submit">Enviar</button></div></form>`
    + `<p class="tj-destino" data-libro-destino>${esc(linea)}</p><p class="tj-destino">${SIN_CFO}</p></div>`;
}

export function paginaLibro(estado) {
  const l = estado.libro;
  const barra = `<div class="tj-barra"><a class="tj-hogar" href="${RUTAS.hogares}" title="Tus hogares">${esc(l.hogar)} <span aria-hidden="true">▾</span></a>`
    + `<a class="tj-hechas-enlace" href="${enlace(RUTAS.tarjetas, { hechas: 1 })}">Hechas ${l.hechasN}</a></div>`;
  const persona = `<p class="tj-persona">${l.yo ? `${esc(l.yo)} · ` : ""}${esc(FRASE_DE_ROL[l.rol])}${l.hoja === "tarjetas" ? ` · ${esc(cuenta(l))}` : ""}</p>`;
  const cuerpo = l.hoja === "saldos" ? saldos(l.saldos) : l.hoja === "resumen" ? resumen(l.resumen) : l.hoja === "hechas" ? hechas(l.hechas)
    : `<section class="tj" data-tarjetas data-libro-hoja="tarjetas" data-vista="${esc(l.vista)}">${persona}${deck(l)}</section>`;
  return pagina({
    titulo: TITULOS[l.hoja], encabezado: TITULOS[l.hoja], aTarjetas: false, soloTarjetas: true, css: `${CSS_POR_DECIDIR}\n${CSS_TARJETAS}\n${CSS_LIBRO}`, acuse: estado.acuse, huecos: estado.huecos,
    cabecera: cabezaDePagina({ ceja: l.hoja === "tarjetas" ? "" : l.hogar, titulo: TITULOS[l.hoja], debajo: l.hoja === "tarjetas" ? barra : "" }),
    cuerpo: `${l.hoja === "tarjetas" ? "" : persona}${cuerpo}${caja(l)}${SCRIPT_DE_TARJETAS}`,
  });
}

// Tokens only. The clip is a 48 px label around its file input, which stays in the page for the keyboard and the form; the
// panels are the cards' own surface, and a movement that does not count is drawn quieter, never hidden.
const CSS_LIBRO = `.lb-pre{margin-bottom:calc(var(--sp-2)*-1)}
.tj-tarjeta[data-estado="revisar"] .tj-estado{background:var(--t-sup);color:var(--t-tinta);border:1px solid var(--t-linea)}
.lb-hoja{gap:var(--sp-3)}.lb-panel h3{margin:0;font-size:var(--t-sm);color:var(--t-suave);font-weight:600}
.lb-filas{list-style:none;margin:0;padding:0;display:grid}
.lb-filas li{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--sp-1) var(--sp-3);padding:var(--sp-2) 0;border-top:1px solid var(--t-linea)}
.lb-filas li:first-child{border-top:0}.lb-filas span{font-size:var(--t-sm);text-align:right;font-variant-numeric:tabular-nums}
.lb-gente span{flex-basis:100%;text-align:left}.lb-panel>p{margin:0}.lb-filas li[data-no-cuenta]{color:var(--t-suave)}.lb-filas form{flex:1 1 100%;display:flex;justify-content:flex-end;margin:0}
.lb-resumen{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:var(--t-sm);line-height:1.5}
.lb-forma{display:grid;gap:var(--sp-2);margin:0}
.lb-clip{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:48px;height:48px;border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);cursor:pointer}
.lb-clip:focus-within{outline:2px solid var(--t-acento);outline-offset:2px}
.lb-clip input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.lb-oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.lb-archivo{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);margin:0;padding:var(--sp-2) var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);font-size:var(--t-sm)}
.lb-archivo[hidden]{display:none}
.lb-recibo{flex:1 1 100%;margin:0;display:flex;align-items:center;gap:var(--sp-2)}.lb-recibo [hidden]{display:none}
.lb-adjuntar{position:relative;display:inline-flex;align-items:center;gap:var(--sp-1);min-height:48px;cursor:pointer;color:var(--t-acento-texto);font-weight:600}
.lb-adjuntar svg{width:18px;height:18px}.lb-adjuntar:focus-within{outline:2px solid var(--t-acento);outline-offset:2px}
.lb-adjuntar input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.lb-fondo,.lb-fondo[open]{border:0;border-top:1px solid var(--t-linea);border-radius:0;margin:0;padding:0;background:transparent;overflow:visible}
.lb-fondo summary{min-height:var(--ctl);display:flex;align-items:center;cursor:pointer;color:var(--t-acento-texto);font-weight:600}
.lb-fondo-forma{grid-template-columns:1fr auto;align-items:end;margin:0 0 var(--sp-4)}.lb-fondo>p{margin:0 0 var(--sp-2)}
.lb-campo{display:grid;gap:var(--sp-1);font-size:var(--t-sm);color:var(--t-suave)}.lb-fondo-forma .lb-campo:first-of-type:not(:last-of-type){grid-column:1/-1}
`;
