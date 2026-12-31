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
import { CARRILES, NOMBRES_DE_CARRIL, HECHAS_A_LA_VISTA } from "../ratos-libres.mjs";
import { pagina, fecha, oculto } from "./marco.mjs";
import { FUNCIONES_PARA_EL_NAVEGADOR, describirDestino } from "../mensaje.mjs";
import { accion, simulada, cifraDeMonto, CSS_POR_DECIDIR } from "./por-decidir.mjs";
import { avisoDePregunta, tarjetaDelCfo } from "./cfo-telefono.mjs";
import { CSS_HOGARES_MAC, seccionDeLaMac } from "./hogares-mac.mjs";

const NOMBRES_DE_ROL = Object.freeze({ capitan: "Administra", escritura: "Anota", lectura: "Solo lee" });
const FRASE_DE_ROL = Object.freeze({
  capitan: "Administras este hogar", escritura: "Anotas en este hogar", lectura: "Solo lees este hogar: ves las tarjetas, no las resuelves",
});

const A_TARJETAS = RUTAS.tarjetas;
const href = (q = {}) => { const p = new URLSearchParams(q).toString(); return p ? `${A_TARJETAS}?${p}` : A_TARJETAS; };

/** The figure of a payment card with the source the judge named, or the notice's own words. */
const cifra = (t) => {
  if (Number.isInteger(t.importe)) return `<p class="tj-cifra">${cifraDeMonto({ centavos: t.importe })}</p>`;
  if (!t.monto) return "";
  const m = t.monto;
  return m.pagado ? `<p class="tj-cifra">${cifraDeMonto(m.principal)} <small>pagado</small></p>`
    : `<p class="tj-cifra">${cifraDeMonto(m.principal)} <small>mín. ${cifraDeMonto(m.minimo)}</small></p>`;
};

const estadoDe = (t) => (t.hecho ? "hecha" : t.aviso ? "aviso" : t.clasificar ? "rato" : t.etiqueta === "Decide tú" ? "decide" : "espera");

/** What the page needs to draw a link back to itself: the lane, how many cards «Saltar» sent to the end, the view. */
const enlaceDe = (c, q = {}) => href({ ...(c.carril === "ratos" ? { c: "ratos" } : {}), ...(c.saltadas ? { r: c.saltadas } : {}), ...(c.vista === "lista" ? { vista: "lista" } : {}), ...q });

/**
 * The household's marks on the card's row, with its existing labels: each button simulates through `etiquetasSimular` and the
 * answer comes back here. Both dimensions travel on every press, because a missing field means «clear it» to that act.
 * `mes` and `limite` bring the row into the act's view, which lists the heaviest rows of one month.
 */
function marcas(m) {
  const forma = (padres, atribucion, texto, activa) => `<form class="pd-acto" method="post" action="${RUTAS.etiquetasSimular}">${oculto("origen", "tarjetas")}${oculto("mes", m.mes)}${oculto("limite", "500")}`
    + `${padres ? oculto(`b.${m.hash}`, "1") : ""}${oculto(`a.${m.hash}`, atribucion ?? "")}<button class="tj-marca" type="submit" aria-pressed="${activa}">${esc(texto)}</button></form>`;
  return `<div class="tj-marcas">${forma(!m.padres, m.atribucion, "Para mis padres", m.padres)}${forma(m.padres, m.atribucion === "hermano" ? null : "hermano", "Lo hizo mi hermano", m.atribucion === "hermano")}</div>`;
}

/** «Antes de guardar» of a mark: the same token the act made, tied to what the person saw. */
function marcaSimulada(e) {
  const dicha = [e.padres ? "Para mis padres" : null, e.atribucion === "hermano" ? "Lo hizo mi hermano" : e.atribucion === "propia" ? "Lo hizo la persona misma" : null].filter(Boolean);
  return `<div class="pd-sim" data-por-decidir-simulada><p class="sim"><b>Antes de guardar</b> · «${esc(e.descripcion)}» quedará ${dicha.length ? `con: ${esc(dicha.join(" · "))}` : "sin marcas"}. La categoría no cambia.</p>`
    + `<form class="pd-acto" method="post" action="${RUTAS.etiquetasGuardar}">${oculto("origen", "tarjetas")}${oculto("mes", e.mes)}${oculto("limite", "500")}${oculto("token", e.token)}`
    + `${oculto(`e.${e.hash}.b`, e.padres ? "padres" : "")}${oculto(`e.${e.hash}.a`, e.atribucion ?? "")}<div class="botones"><button class="k-boton is-filled" type="submit">Guardar</button></div></form>`
    + `<p class="meta"><a class="k-action" href="${A_TARJETAS}">No guardar</a></p></div>`;
}

/** The household's categories as buttons that simulate (never preselected); open when the merchant is new. */
function otrasCategorias(t) {
  const { nuevo, opciones, tipoDeActo, campos } = t.clasificar;
  const botones = opciones.map((o) => accion({ tipo: "acto", texto: o.nombre, tipoDeActo, campos: { ...campos, categoria: o.id } }, { acciones: [] }, false, "tarjetas")).join("");
  return `<details class="tj-otras"${nuevo ? " open" : ""}><summary>${nuevo ? "Elige una categoría" : "Otra categoría"}</summary><div class="tj-categorias">${botones}</div></details>`;
}

/**
 * One card. The first action is the card's own answer (`acciones[0]`): it goes last, after the quieter ones, filled only on the
 * card that holds the page's one main action (`c.llena`) and bordered on the others.
 */
function tarjeta(t, c) {
  const { simulacion, etiquetaSim } = c;
  if (simulacion && simulacion.id === t.id) {
    return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-estado="a-medias"><h2 class="tj-titulo">${esc(t.titulo)}</h2>${simulada(simulacion, { desde: "tarjetas", volver: A_TARJETAS })}</article>`;
  }
  if (etiquetaSim && etiquetaSim.id === t.id) {
    return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-estado="a-medias"><h2 class="tj-titulo">${esc(t.titulo)}</h2>${marcaSimulada(etiquetaSim)}</article>`;
  }
  const llenas = t.acciones.length ? [...t.acciones.slice(1), t.acciones[0]] : [];
  const saltar = t.clasificar || t.antiguo ? `<a class="k-action" rel="nofollow" href="${href({ c: "ratos", r: c.saltadas + 1, ...(c.vista === "lista" ? { vista: "lista" } : {}) })}">Saltar</a>` : "";
  const preguntar = t.preguntar
    ? `<form class="pd-acto" method="post" action="${RUTAS.tarjetasMensaje}">${oculto("texto", t.preguntar)}${oculto("accion", "preguntar")}<button class="k-action" type="submit" data-preguntar>Preguntar</button></form>` : "";
  const botones = saltar + preguntar + llenas.map((a) => accion(a, t, c.llena === t.id, "tarjetas")).join("");
  const contexto = [t.detalle, t.lista?.join(" · ")].filter(Boolean).join(" · ");
  const puedeAnotar = c.rol !== "lectura";
  const clasificar = t.clasificar && puedeAnotar ? `${t.clasificar.marcas ? marcas(t.clasificar.marcas) : ""}${otrasCategorias(t)}` : "";
  return `<article class="tj-tarjeta" data-tarjeta="${esc(t.id)}" data-fuente="${esc(t.fuente)}" data-estado="${estadoDe(t)}"${t.soloVentana ? " data-solo-ventana" : ""}>`
    + `<div class="tj-cab"><span class="tj-estado">${esc(t.etiqueta)}</span><span class="tj-juez">${esc(t.juez)}</span>${t.fecha ? `<span class="tj-fecha">${fecha(t.fecha)}</span>` : ""}</div>`
    + `<h2 class="tj-titulo">${esc(t.titulo)}</h2>${cifra(t)}${contexto ? `<p class="tj-detalle">${esc(contexto)}</p>` : ""}`
    + `<p class="tj-espera" data-espera="${esc(t.espera.estado)}">${esc(textoDeEspera(t.espera))}</p>${clasificar}`
    + `<div class="tj-acciones">${botones}</div></article>`;
}

/** «1 de N» with the arrows as links; the list view is one link away and so is the single card. */
function paginador(c, total) {
  const { indice } = c;
  const aqui = (q) => enlaceDe({ ...c, vista: "una" }, q);
  if (c.vista === "lista") return `<p class="tj-pie"><a class="k-action" href="${enlaceDe({ ...c, vista: "una" })}">Ver una a la vez</a></p>`;
  const antes = indice > 0 ? `<a class="k-action" rel="prev" href="${aqui({ n: indice })}">← Anterior</a>` : `<span class="tj-sin">← Anterior</span>`;
  const despues = indice < total - 1 ? `<a class="k-action" rel="next" href="${aqui({ n: indice + 2 })}">Siguiente →</a>` : `<span class="tj-sin">Siguiente →</span>`;
  return `<nav class="tj-pagina" aria-label="Tus tarjetas">${antes}<b>${indice + 1} de ${total}</b>${despues}</nav>`
    + `<p class="tj-pie"><a class="k-action" href="${enlaceDe({ ...c, vista: "lista" }, { vista: "lista" })}">Ver todas en lista</a></p>`;
}

/** The two-button switch: each lane says how many cards it holds. */
const interruptor = (t) => `<nav class="tj-carriles" aria-label="Tus tarjetas por carril">${CARRILES.map((c) => `<a class="tj-carril" data-carril="${c}" href="${href({ c })}"${t.carril === c ? ` aria-current="page"` : ""}>${esc(NOMBRES_DE_CARRIL[c])} <b>${t.conteos[c]}</b></a>`).join("")}</nav>`;

const tarjetasEn = (n) => `${n} ${n === 1 ? "tarjeta" : "tarjetas"}`;

/**
 * The progress strip of «Ratos libres»: what the person resolved today out of that plus what is left, as words and a bar, and
 * today's answers by name. It only says what the card journal holds; nothing here is a score or is kept anywhere.
 */
function avance(a) {
  if (!a) return "";
  if (!a.legible) return `<div class="tj-avance" data-avance="ilegible"><p class="marca-hueco">⊘ No se pudo leer lo que resolviste hoy.</p></div>`;
  const total = a.llevas + a.quedan;
  if (!total) return "";
  const titulo = a.quedan ? `Hoy llevas <b class="tj-avance-n">${a.llevas}</b> de ${total}` : `<b>Terminaste tus ratos libres.</b> Hoy resolviste ${tarjetasEn(a.llevas)}.`;
  const lista = a.hechas.slice(0, HECHAS_A_LA_VISTA).map((h) => `<li><span aria-hidden="true">✓</span> ${esc(h.titulo)}</li>`).join("");
  const resto = a.hechas.length > HECHAS_A_LA_VISTA ? `<a class="k-action" href="${href({ hechas: 1 })}">Ver las ${a.hechas.length} en «Hechas»</a>` : "";
  return `<div class="tj-avance" data-avance="${a.llevas}/${total}"${a.quedan ? "" : " data-terminado"}><p class="tj-avance-t">${titulo}</p>`
    + `<progress value="${a.llevas}" max="${total}" aria-label="Ratos libres resueltos hoy"></progress>${lista ? `<ul class="tj-llevas">${lista}</ul>` : ""}${resto}</div>`;
}

/** The deck holds the heaviest cards only: when the lane holds more, one line under «1 de N» says so, so it and the count agree. */
const aLaVista = (t) => (t.carril === "ratos" && t.conteos.ratos > t.abiertas.length && t.abiertas.length
  ? `<p class="tj-pie tj-detalle" data-a-la-vista>Ves ${t.abiertas.length} a la vez; al resolverlas llegan las que siguen.</p>` : "");

const formaDeDeshacer = (campos) => `<form class="pd-acto" method="post" action="${RUTAS.decidirSimular}">${campos}${oculto("desde", "tarjetas")}<button class="k-action" type="submit">Deshacer</button></form>`;
const BOTON_DE_DESHACER = (h) => (h.deshacer.categoria ? formaDeDeshacer(`${oculto("tipo", "quitar-categoria")}${oculto("linea_hash", h.deshacer.categoria)}`)
  : h.deshacer.regla ? formaDeDeshacer(`${oculto("tipo", "quitar-grupo")}${oculto("grupo", h.deshacer.grupo)}${oculto("regla", h.deshacer.regla)}`)
  : accion({ tipo: "deshacer", texto: "Deshacer", marca: h.deshacer.marca }, { acciones: [] }, false));

function hechas(lista) {
  if (!lista.length) return `<p class="tj-vacio">Todavía no has resuelto ninguna tarjeta.</p>`;
  return `<ul class="tj-hechas">${lista.map((h) => `<li class="tj-hecha" data-tarjeta="${esc(h.id)}"><div><b>${esc(h.titulo)}</b>`
    + `<small>${esc(h.quien)}${h.dia ? ` · ${fecha(h.dia)}` : ""}${h.detalle ? ` · ${esc(h.detalle)}` : ""}</small></div>`
    + `${h.deshacer ? BOTON_DE_DESHACER(h) : ""}</li>`).join("")}</ul>`;
}

/** The answer to a line the box did not send on: a guide, the CFO notice, or «no se envió» with its separate button. */
function respuesta(m) {
  if (m.cfo) return avisoDePregunta(m);
  const pregunta = m.tipo === "nada" && m.texto?.trim() && m.puedePreguntar !== false
    ? `<form class="pd-acto" method="post" action="${RUTAS.tarjetasMensaje}">${oculto("texto", m.texto)}${oculto("accion", "preguntar")}<button class="k-action" type="submit">Preguntar al CFO</button></form>` : "";
  const boton = m.boton ? `<a class="k-boton is-filled" href="${esc(m.boton.href)}">${esc(m.boton.texto)}</a>` : "";
  return `<article class="tj-tarjeta" data-respuesta="${esc(m.tipo)}" data-estado="aviso"><div class="tj-cab"><span class="tj-estado">Tu mensaje</span>${m.texto ? `<span class="tj-juez">«${esc(m.texto)}»</span>` : ""}</div>`
    + `<h2 class="tj-titulo">${esc(m.titulo)}</h2><p class="tj-detalle">${esc(m.cuerpo)}</p>${pregunta || boton ? `<div class="tj-acciones">${pregunta}${boton}</div>` : ""}</article>`;
}

/** One PDF received: the account and month the plan named, the person's note beside it, and what happens to it next. */
const recibido = (r) => `<article class="tj-tarjeta" data-recibido="${r.ok ? "si" : "no"}" data-estado="${r.ok ? "decide" : "aviso"}"><div class="tj-cab"><span class="tj-estado">${r.ok ? "PDF recibido" : "No llegó"}</span><span class="tj-juez">${esc(r.archivo)}</span></div>`
  + `<h2 class="tj-titulo">${r.ok ? `${esc(r.cuenta ?? "Cuenta sin identificar")} · ${esc(r.mes ?? "mes sin identificar")}` : esc(r.archivo)}</h2>`
  + `${r.nota ? `<p class="tj-detalle" data-nota>Tu nota: ${esc(r.nota)}</p>` : ""}<p class="tj-espera">${esc(r.linea)}</p></article>`;

/**
 * The message box, always at the foot of the page: 48 px, clip at the left (only whoever administers: the household's face
 * drops its form for any other role), send at the right, and ONE line that says where the text goes and in which household.
 * It works with plain forms; the script only rewrites that line and sends a chosen PDF at once. The wrapper carries the data
 * because a `<form>` of this app takes no attribute beyond class, method, action and enctype.
 */
function caja(hogar, cfo, sinCfo) {
  const clip = `<form class="tj-clip" method="post" action="${RUTAS.estadosRecibirGuardar}?desde=tarjetas" enctype="multipart/form-data"><details>`
    + `<summary aria-label="Subir un PDF"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>`
    + `<div class="tj-clip-panel"><label>PDF<input type="file" name="pdf" accept="application/pdf,.pdf" multiple required data-subir-pdf data-con-nota></label>`
    + `<label>Nota para este PDF (opcional)<input type="text" name="nota" maxlength="500" autocomplete="off"></label>`
    + `<button class="k-boton" type="submit">Subir el PDF</button></div></details></form>`;
  const texto = `<form class="tj-texto" method="post" action="${RUTAS.tarjetasMensaje}">${oculto("desde", "tarjetas")}`
    + `<input class="tj-campo" type="text" name="texto" data-caja-texto placeholder="Escribe aquí" aria-label="Gasto, función o pregunta" autocomplete="off" maxlength="1000">`
    + `<button class="tj-enviar" type="submit" data-caja-enviar>Enviar</button>`
    + (sinCfo ? "" : `<button class="k-action" type="submit" name="accion" value="preguntar" data-caja-preguntar hidden>Preguntar al CFO</button>`) + `</form>`;
  return `<div class="tj-caja" data-caja data-funciones="${esc(JSON.stringify(FUNCIONES_PARA_EL_NAVEGADOR))}" data-hogar="${esc(hogar)}"${cfo ? ` data-cfo="${esc(cfo.frase)}"` : sinCfo ? " data-sin-cfo" : ""} data-gasto="${RUTAS.anotarLinea}" data-mensaje="${RUTAS.tarjetasMensaje}">`
    + `<div class="tj-fila">${clip}${texto}</div><p class="tj-destino" data-caja-destino>${esc(describirDestino({ tipo: "vacio" }, "", hogar))}</p></div>`;
}

/**
 * The card that holds the page's one filled button: none while a save waits on a shown card or the reply to the person's message
 * carries its own, else the first shown card still due: a done card or a notice never takes it, as on the board.
 */
function duenaDelLleno(t, visibles) {
  if (t.mensaje?.cfo || t.mensaje?.boton || visibles.some((x) => x.id === t.simulacion?.id || x.id === t.etiquetaSim?.id)) return null;
  return visibles.find((x) => !x.hecho && !x.aviso && x.acciones.length)?.id ?? null;
}

const cuenta = (n, a) => `${n} por resolver${a ? ` · ${a} ${a === 1 ? "aviso" : "avisos"}` : ""}`;

export function paginaTarjetas(estado) {
  const t = estado.tarjetas;
  const avisos = t.abiertas.filter((x) => x.aviso).length;
  const barra = `<div class="tj-barra"><a class="tj-hogar" href="${RUTAS.hogares}" title="Tus hogares">${esc(t.hogar)} <span aria-hidden="true">▾</span></a>`
    + `<a class="tj-hechas-enlace" href="${href({ hechas: 1 })}">Hechas ${t.hechas.length}</a></div>`;
  const frase = esc(FRASE_DE_ROL[t.rol]);
  const limpia = t.lectura === true && !estado.huecos?.length && !t.mensaje && !t.recibidos?.length && !t.verHechas && !t.simulacion && !t.etiquetaSim && !estado.acuse;
  const cfo = tarjetaDelCfo(t.cfo, limpia);
  const antes = `${t.mensaje ? respuesta(t.mensaje) : ""}${(t.recibidos ?? []).map(recibido).join("")}`;
  let cuerpo;
  if (t.verHechas) {
    cuerpo = `<section class="tj" data-hechas><p class="tj-persona">${frase}</p><p><a class="k-action" href="${A_TARJETAS}">← Tus tarjetas</a></p>${hechas(t.hechas)}</section>`;
  } else if (!t.abiertas.length) {
    const terminado = t.avance?.legible && t.avance.llevas > 0 && !t.avance.quedan;
    const vacio = terminado ? "" : `<p class="tj-vacio">${t.carril === "ratos" ? "No hay ratos libres pendientes." : "No tienes nada por resolver."}</p>`;
    cuerpo = `<section class="tj" data-tarjetas data-carril="${esc(t.carril)}"><p class="tj-persona">${frase}</p>${interruptor(t)}${antes}${avance(t.avance)}${vacio}${cfo}</section>`;
  } else {
    const indice = Math.min(t.indice, t.abiertas.length - 1);
    const visibles = t.vista === "lista" ? t.abiertas : [t.abiertas[indice]];
    const c = { ...t, indice, simulacion: t.simulacion, etiquetaSim: t.etiquetaSim, llena: duenaDelLleno(t, visibles) };
    cuerpo = `<section class="tj" data-tarjetas data-carril="${esc(t.carril)}" data-vista="${esc(t.vista)}"><p class="tj-persona">${frase} · ${esc(cuenta(t.conteos[t.carril] - avisos, avisos))}</p>${interruptor(t)}`
      + `${antes ? `<div class="tj-baraja">${antes}</div>` : ""}${avance(t.avance)}<div class="tj-baraja">${visibles.map((x) => tarjeta(x, c)).join("")}</div>${paginador(c, t.abiertas.length)}${aLaVista(t)}${cfo}</section>`;
  }
  return pagina({
    titulo: "Tus tarjetas", encabezado: "Tus tarjetas", aTarjetas: false, sinDestino: true, css: `${CSS_POR_DECIDIR}\n${CSS_TARJETAS}`, acuse: estado.acuse, huecos: estado.huecos,
    cabecera: cabezaDePagina({ ceja: "", titulo: "Tus tarjetas", debajo: barra }), cuerpo: `${cuerpo}${caja(t.hogar, t.cfo, t.telefono && !t.cfo)}${SCRIPT_DE_TARJETAS}`,
  });
}

export function paginaHogares(estado) {
  const h = estado.hogares;
  const mac = h.mac ? seccionDeLaMac(h.mac) : "";
  const lista = h.legible && h.personas.length
    ? `<ul class="tj-personas">${h.personas.map((p) => `<li><b>${esc(p.nombre)}</b><span class="tj-rol" data-rol="${esc(p.rol)}">${esc(NOMBRES_DE_ROL[p.rol])}</span></li>`).join("")}</ul>`
    : `<p class="tj-vacio">${h.legible ? "Todavía no hay personas en este hogar: se agregan en «Aparatos», en la Mac." : "No se pudo leer la lista de personas de este hogar."}</p>`;
  return pagina({
    titulo: "Tus hogares", encabezado: "Tus hogares", sinDestino: true, css: h.mac ? `${CSS_TARJETAS}\n${CSS_HOGARES_MAC}` : CSS_TARJETAS, acuse: estado.acuse, huecos: estado.huecos,
    cuerpo: `<section class="tj tj-hogares"><article class="tj-tarjeta" data-hogar><div class="tj-cab"><span class="tj-estado">Hogar actual</span></div>`
      + `<h2 class="tj-titulo">${esc(h.nombre)}</h2>${lista}<p class="tj-detalle">Cada hogar tiene su propio libro y sus propias personas. Los papeles son tres: administra, anota y solo lee.</p></article>${mac}</section>`,
  });
}

// Tokens only (`--t-*`, `--sp-*`, `--r-*`): the card is one raised surface with a quiet head, the figure in the numeric face,
// and the actions in a row that wraps, the filled one last. A card sets 44 px targets for every control. «Enviar» is tinted, never
// filled: the page's one solid accent belongs to a card's answer.
// The clip's panel opens above its own `<details>` box, so the clip undoes the base sheet's accordion rules for every
// details and summary: their `overflow:hidden` cut the whole panel away, and the summary's padding and +/− marker hid the icon.
// A mark drops the base sheet's button margin (8 px above, 12 px below), which stood a card's two marks far apart, and its
// narrower padding keeps both, unpressed, on one row at 390 px even in the wide fallback font (DejaVu Sans).
// The page's one script, same-origin and deferred; the shared book's page loads the same file rather than a fourth `src=`.
export const SCRIPT_DE_TARJETAS = `<script src="${RUTAS.tarjetasJs}" defer></script>`;

export const CSS_TARJETAS = `.tj{display:grid;gap:var(--sp-3)}.tj-persona{margin:0;color:var(--t-suave);font-size:var(--t-sm)}
.tj-barra{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);margin-top:var(--sp-1)}
.tj-hogar,.tj-hechas-enlace{display:inline-flex;align-items:center;gap:var(--sp-1);min-height:var(--ctl);padding:0 var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font-weight:600;text-decoration:none}
.tj-baraja{display:grid;gap:var(--sp-3)}
.tj-carriles{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-2)}
.tj-carril{display:flex;align-items:center;justify-content:center;gap:var(--sp-2);min-height:var(--ctl);padding:0 var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font-weight:600;text-decoration:none}
.tj-carril[aria-current="page"]{background:var(--t-acento-suave);color:var(--t-acento-texto);border-color:var(--t-acento-texto)}
.tj-avance{display:grid;gap:var(--sp-2);padding:var(--sp-1) 0}
.tj-avance-t{margin:0;font-size:var(--t-sm)}.tj-avance-n{font-family:var(--t-cifra);font-size:var(--t-lg);font-variant-numeric:tabular-nums}
.tj-avance progress{width:100%;height:8px;appearance:none;color:var(--t-acento);background:var(--t-pista);border:0;border-radius:var(--r-1);overflow:hidden}
.tj-avance progress::-webkit-progress-bar{background:var(--t-pista)}.tj-avance progress::-webkit-progress-value{background:var(--t-acento)}.tj-avance progress::-moz-progress-bar{background:var(--t-acento)}
.tj-llevas{list-style:none;margin:0;padding:0;display:grid;gap:var(--sp-1);font-size:var(--t-sm);color:var(--t-suave)}.tj-llevas span{color:var(--t-acento-texto);font-weight:600}
.tj-avance .k-action{justify-self:start;font-size:var(--t-sm)}
.tj-marcas{display:flex;flex-wrap:wrap;gap:var(--sp-2)}.tj-marcas form{margin:0}
.tj-marca{min-height:var(--ctl);margin:0;padding:0 var(--sp-2);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font:inherit;cursor:pointer}
.tj-marca[aria-pressed="true"]{background:var(--t-acento-suave);color:var(--t-acento-texto);border-color:var(--t-acento-texto);font-weight:600}
.tj-otras summary{min-height:var(--ctl);display:flex;align-items:center;cursor:pointer;color:var(--t-acento-texto);font-weight:600}
.tj-categorias{display:flex;flex-wrap:wrap;gap:var(--sp-2)}.tj-categorias form{margin:0}
.tj-categorias .k-boton{min-height:var(--ctl);font-weight:400}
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
.tj-caja{position:sticky;bottom:0;z-index:2;display:grid;gap:var(--sp-1);margin-top:var(--sp-4);padding:var(--sp-2) 0;background:var(--t-bg);border-top:1px solid var(--t-linea)}
.tj-fila{display:flex;align-items:flex-start;gap:var(--sp-2)}.tj-fila form{margin:0}
.tj-texto{display:flex;flex:1;flex-wrap:wrap;gap:var(--sp-2);min-width:0}
.tj-texto [data-caja-preguntar]{flex:1 1 100%;width:auto}
.tj-campo{flex:1 1 8rem;width:auto;min-width:0;height:48px;padding:0 var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font:inherit}
.tj-enviar{flex:none;width:auto;height:48px;margin:0;padding:0 var(--sp-3);border:0;border-radius:var(--r-2);background:var(--t-acento-suave);color:var(--t-acento-texto);font:inherit;font-weight:600}
.tj-caja [hidden]{display:none}
.tj-clip details,.tj-clip details[open]{position:relative;overflow:visible;margin:0;padding:0;border:0;border-radius:0;background:none}
.tj-clip summary{display:flex;align-items:center;justify-content:center;width:48px;height:48px;min-height:0;padding:0;list-style:none;cursor:pointer;border:1px solid var(--t-linea);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta)}
.tj-clip summary::-webkit-details-marker{display:none}.tj-clip summary::after,.tj-clip details[open] summary::after{content:none}
.tj-clip-panel{position:absolute;bottom:calc(100% + var(--sp-2));left:0;z-index:3;display:grid;gap:var(--sp-2);width:min(20rem,calc(100vw - 2rem));padding:var(--sp-3);border:1px solid var(--t-linea);border-radius:var(--r-3);background:var(--t-sup)}
.tj-clip-panel label{display:grid;gap:var(--sp-1);font-size:var(--t-sm)}
.tj-respuesta{display:block;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
.tj-turno{display:grid;gap:var(--sp-1);min-width:0}
.tj-previas>:not(summary){margin:var(--sp-2) 0 0;padding:0 var(--sp-3)}
.tj-destino{margin:0;font-size:var(--t-xs);color:var(--t-suave)}
.pd-subir{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--sp-2);margin:0}.pd-subir input[type=file]{max-width:100%;font-size:var(--t-sm)}
.tj-hechas,.tj-personas{list-style:none;margin:0;padding:0;display:grid;gap:var(--sp-2)}
.tj-hecha,.tj-personas li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2);padding:var(--sp-3) 0;border-top:1px solid var(--t-linea)}
.tj-hecha small{display:block;color:var(--t-suave);font-size:var(--t-xs)}.tj-hecha form{margin:0}
.tj-rol{font-size:var(--t-xs);font-weight:600;padding:2px var(--sp-2);border-radius:var(--r-2);background:var(--t-acento-suave);color:var(--t-acento-texto)}
`;
