// tablero-hogar-pantalla — la VISTA del «Tablero del hogar». PURA: tablero → HTML.
//
// Dibuja el objeto que armó `tablero-hogar-modelo.mjs` con el diseño que el capitán aprobó
// (2026-10-07, «I love the design. I just want it to be real.»): TRES bloques con encabezado y
// subtítulo — HOY (la tarjeta del día y los próximos 7 días lado a lado; debajo las alertas),
// ESTE MES (ingreso contra gasto y el presupuesto por categoría; debajo el gasto libre del mes) y
// A FUTURO (la deuda por cuenta y el camino a libre de deudas; debajo las metas de ahorro). Las
// cifras salen de las `Celda`s; la vista NO suma, NO elige un nivel y NO decide un estado: la
// palabra de la quincena, el orden y los escenarios ya vienen decididos.
//
// UN ESTADO VACÍO NO ES UN HUECO. Lo que el modelo todavía no tiene (una primera meta) va en borde
// punteado `linea` con el texto del diseño; un HUECO (un dato que debería estar y falta) sigue en
// borde `ojo` con su razón.
//
// EL PRESUPUESTO POR CATEGORÍA es el tope del nivel DESGLOSADO, la propuesta de finco, que los
// límites propios del hogar mueven sólo donde se pusieron: una sola pastilla (la del renglón juez,
// lo libre del mes) y barras NEUTRAS por categoría, del color de su cubeta, sin rojo. Vive en la
// app de la Mac. La versión compacta del teléfono lleva sólo los AVISOS de las categorías con límite
// propio que van cerca o pasadas (FC-Entry 058, que retira D2 = a del 2026-10-08), con el glifo, la
// palabra y el orden de `avisos-de-limite.mjs`, los mismos que en la Mac.
//
// LAS METAS (M3) dicen el VEREDICTO de `progresoDeHorizonte` y, en la Mac, el CHOQUE con el abono
// (D-R3 enmienda D5: el plan ya descontó los apartados) y la referencia del colchón. El teléfono lleva una
// línea por meta activa que la NOMBRA (D2 = a), y nada más de esta sección.
//
// SIN JAVASCRIPT (SPEC-app-local): el selector de nivel son ENLACES `?nivel=` que el servidor vuelve
// a dibujar; mirar no guarda nada. FIJAR el nivel es otro acto (`fijarEn`, recibo 0315): un
// formulario que simula antes de guardar. Sin nada de afuera (`pagina-local`): ni
// fuentes remotas ni `url(`; las tipografías son pilas del sistema que se parecen a las del
// prototipo, y las gráficas son el SVG en línea de `graficas.mjs`.
//
// REUSA, NO REDIBUJA: la cifra es la `celda` de `pagos-pantalla` (con su hueco `— sin dato` y su
// marca `~ declarado`), el hueco de una compuerta cerrada es su `hueco`, y la frase de la
// recomendación es su `fraseDeRecomendacion`. Una segunda forma de dibujar la misma cifra es cómo
// dos pantallas terminan diciendo dos cosas.
//
// LAS CIFRAS COMO LAS DEL DISEÑO (D1 = a, recibo 0358): pesos REDONDOS en todo lo que se lee, salvo lo
// que se PAGA (límite, mínimo, mensualidad, gasto fijo: centavos si no son cero, `formato:"pago"`). La
// cifra estimada no lleva `≈n` en pantalla: su supuesto se anota igual y vive en «De dónde sale cada
// cifra», plegado al pie de CADA panel que calcula (`notasDelTablero` + `deDonde`).
//
// EL BLOQUE HOY COMO EL DISEÑO (PR 3 del informe de la comparación, GO del capitán 2026-11-18; recibo
// 0359): la tarjeta trae TRES indicadores de una línea de glosa; la derivación, lo provisional,
// la palabra del mes y el detalle de cada indicador van al plegable. «Próximos 7 días» no lleva «en N días» ni glifos por tipo, y el «~ declarado» suelto se
// dice con la etiqueta de origen del diseño. Los pagos «sin fecha» son UN renglón («N pagos sin fecha
// → Completar en Tu registro», que enlaza a `/registro`; su detalle, al plegable) en vez de un
// renglón con botón por cada uno. Los chips de alertas son ENLACES a su pantalla, jamás un comando.
//
// EL BLOQUE ESTE MES COMO EL DISEÑO (PR 4 del informe de la comparación, GO del capitán 2026-11-18):
// las gráficas no repiten su título dentro (`sinTitulo`), los meses van como «may» y el mes en curso
// al 55 % con `*` (jamás la caja punteada: con datos hay barra), la línea de ingreso y las del gasto
// libre llevan RÓTULO DIRECTO («ingreso $X», «hoy · $X», «tope moderado $Y») en vez de leyenda, y la
// leyenda de «Ingreso contra gasto» tiene las CUATRO cubetas (el costo de deuda se mide aparte, en
// «Tu gasto»: se dice en el plegable). «Presupuesto por categoría» viste la forma de barras del
// mockup de Presupuesto: nombre con su cubeta | pista con la barra y la RAYA de la referencia | «de
// $ref» y la dirección en palabras, con UNA escala común y su leyenda.
//
// EL BLOQUE A FUTURO COMO EL DISEÑO (PR 5 del informe de la comparación, GO del capitán 2026-11-18;
// recibo 0361): «Deuda por cuenta» es la LISTA NUMERADA del diseño —número y nombre, la barra del
// color de su cubeta sobre UNA escala común y «monto · tasa» por renglón— y la recomendación se lee
// como nota; las tarjetas de nivel son de TRES líneas (nivel, fecha e intereses: lo que va a deuda
// al mes va al plegable del panel); y las metas no muestran comando (va plegado, a un toque) ni el
// colchón suelto (va al plegable del panel).
//
// LOS MONTOS: la app local los dibuja siempre (la cookie de su portero es el permiso). La versión
// COMPACTA del teléfono recibe `montos:false` cuando la puerta no los permite: entonces dibuja la
// proyección SIN montos (`proyectarSinMontos`) — la cara enmascarada no RECIBE un `centavos` — y
// las gráficas no se dibujan (su forma también es una cifra).

import { avanceDeDeuda } from "./tablero-hogar-saldadas.mjs";
import { esc, pesosRedondos, plural, tabs, chip, ruler } from "./pagina-local.mjs";
import { panel, plegableTel } from "./tablero-hogar-piezas.mjs";
import { seccionEspera } from "./tablero-hogar-espera.mjs";
import { seccionHermanos } from "./tablero-hogar-hermanos.mjs";
import { nombreDeCategoria, nombreDeCifra, nombreDeCampo, nombreDeOperando, origenDeCifra, NOMBRES_DE_DESTINO, COMPLETALO, COMPLETALO_EN_LA_MAC, BOTON_COMPLETAR } from "./nombres-del-hogar.mjs";
import { proyectarSinMontos } from "./pagos-contrato.mjs";
import { celda, hueco, fraseDeRecomendacion, notas, notaProvisional } from "./pagos-pantalla.mjs";
import { esLibreDeDeudas } from "./meta.mjs";
import { MOTIVOS_DE_VENTANA } from "./ventana-de-pagos.mjs";
import { NIVELES_DE_AJUSTE } from "./presupuesto-modelo.mjs";
import { svgBarrasApiladas, svgLineas, svgPresupuestoDiario, figuraVacia, COLOR_DE_CUBETA } from "./graficas.mjs";
import { fechaCorta as fechaDePalabras, mesCorto as mesDePalabras, nombreDelMes, nombreCortoDelMes } from "./fecha-palabras.mjs";
import { avisosDelComparado, avisosDelTablero, lineaDeAviso, palabraDeLimite, todosDentro, PALABRAS_DE_LIMITE } from "./avisos-de-limite.mjs";


/** `2026-10-22` → `22 oct`, HTML-escaped. */
export const fechaCorta = (f) => esc(fechaDePalabras(f));
/** `2027-03` → `mar 2027`, escapado para HTML. */
export const mesCorto = (m) => esc(mesDePalabras(m));
const capital = (x) => String(x ?? "").replace(/^./, (c) => c.toUpperCase());

/**
 * La palabra de LO LIBRE, con glifo: el color solo no sobrevive al gris ni al sol. La palabra NUNCA
 * sale sola: la dice `veredictoDeLoLibre` con su VENTANA delante («Esta quincena te pasaste del
 * tope», «en octubre vas dentro del rango»). Sin ventana, un «pasaste» de la quincena y un «dentro»
 * del mes en la misma pantalla se contradicen (recibo 0308, hallazgo A2 de la auditoría UX).
 */
export const CARAS_DE_LO_LIBRE = Object.freeze({
  dentro: { glifo: "✓", palabra: "vas dentro del rango" },
  cerca: { glifo: "◐", palabra: "vas cerca del tope" },
  pasado: { glifo: "✕", palabra: "te pasaste del tope" },
});

/** Las ventanas de lo libre: la quincena del seguimiento o un mes NOMBRADO (`2026-10` → «en octubre»). */
export const ventanaDeQuincena = () => "esta quincena";
export const ventanaDeMes = (mes) => `en ${nombreDelMes(String(mes))}`;

/** «Esta quincena te pasaste del tope»: la ventana SIEMPRE delante de la palabra. Null sin estado. */
export function veredictoDeLoLibre(estado, ventana) {
  const cara = CARAS_DE_LO_LIBRE[estado];
  if (!cara) return null;
  if (!(typeof ventana === "string" && ventana.trim())) throw new Error("tablero-hogar: [veredicto-sin-ventana]");
  return `${ventana} ${cara.palabra}`;
}

/** Las clases de renglón de «próximos días» y cómo se dicen (SIN glifo, recibo 0359: la palabra basta). */
export const CLASES_DE_RENGLON = Object.freeze({
  limite: { palabra: "fecha límite", sub: "para no generar intereses · mínimo" },
  corte: { palabra: "corte", sub: "empieza su ciclo; el monto llega con el estado" },
  ingreso: { palabra: "ingreso esperado", sub: "del registro de ingresos" },
  evento: { palabra: "compromiso", sub: "fecha límite declarada" },
  mensualidad: { palabra: "mensualidad", sub: "" },
  "gasto-fijo": { palabra: "gasto fijo", sub: "" },
  tarjeta: { palabra: "tarjeta", sub: "" },
});

const COLORES = { necesario: COLOR_DE_CUBETA.necesario, recortable: COLOR_DE_CUBETA.recortable, mixto: COLOR_DE_CUBETA.mixto, sin: COLOR_DE_CUBETA["sin-categoria"], deuda: COLOR_DE_CUBETA.deuda };
const COLOR_NIVEL = { conservador: "var(--t-unk)", moderado: "var(--acento)", agresivo: "var(--t-cut)", otro: "var(--t-nec)" };

/**
 * PP8: «Completar» abre el paso de cuenta por POST, con la identidad en el cuerpo. `fichaEn`
 * conserva el nombre de la opción histórica; la app pasa la puerta de Tu registro, que deriva
 * el destino de COMPLETAR_POR_MOTIVO. Sin esa puerta (teléfono de sólo lectura), se dice «en la Mac».
 */
function botonCompletar(c, fichaEn) {
  const oculto = (k, v) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`;
  return `<form method="post" action="${esc(fichaEn)}">${oculto("entidad", c.entidad)}${oculto("modo", "editar")}${oculto("etiqueta", c.etiqueta)}${oculto("campo", c.campo)}`
    + `<button class="completar" type="submit" data-completar="${esc(`${c.entidad}|${c.etiqueta}|${c.campo}`)}">${esc(BOTON_COMPLETAR)}</button></form>`;
}
/** La glosa de un dato que se completa, dicha en el teléfono: dónde, en la Mac. */
const enLaMac = (glosa) => (glosa.endsWith(COMPLETALO) ? `${glosa.slice(0, -COMPLETALO.length)}${COMPLETALO_EN_LA_MAC}` : `${glosa} · ${COMPLETALO_EN_LA_MAC}`);

/** Un ESTADO VACÍO del diseño: lo que todavía no existe en el modelo (borde `linea`, no `ojo`). */
const vacioDeDiseno = (que, titulo, texto, puerta = "") => `<div class="vacio-e" data-vacio="${esc(que)}"><b>${esc(titulo)}</b>${puerta ? `<span>${puerta}</span>` : ""}<span>${esc(texto)}</span></div>`;

/** Un bloque del tablero: encabezado + subtítulo y sus paneles. */
const bloque = (id, titulo, sub, cuerpo) => `<section class="franja" aria-labelledby="b-${id}" data-bloque="${id}">`
  + `<div class="bloque-cab"><h2 id="b-${id}">${esc(titulo)}</h2><span>${esc(sub)}</span></div>${cuerpo}</section>`;
/**
 * Un bloque que en el teléfono llega PLEGADO: el encabezado es su resumen (un toque lo abre) y a lo
 * ancho se ve abierto, igual que `bloque`. Lo urgente (Hoy) no se pliega.
 */
const bloquePlegable = (id, titulo, sub, cuerpo) => `<details class="franja plegable-bloque" data-bloque="${id}">`
  + `<summary class="bloque-cab"><h2 id="b-${id}">${esc(titulo)}</h2><span>${esc(sub)}</span></summary>${cuerpo}</details>`;
const par = (a, b) => `<div class="grid2">${a}${b}</div>`;

const sinGraficas = `<p class="nota-g">Las gráficas sólo se dibujan con los montos encendidos: su forma también es una cifra.</p>`;

/** Una etiqueta del ORIGEN de una cifra: calculada por el plan o declarada por el capitán. */
const etqOrigen = (c) => (c?.estado === "declarado" ? `<span class="etq decl">declarado</span>` : c?.estado === "derivado" ? `<span class="etq calc">calculado</span>` : "");

// ── 2 · el selector de nivel: ENLACES, sin JavaScript ──────────────────────────────────────

/** El botón que FIJA un nivel (D-9, recibo 0315): un formulario a `fijarEn`, que SIMULA antes de guardar. */
export const botonFijarNivel = (nombre) => `Fijar ${nombre} como mi nivel`;

/**
 * El selector: mirar otro nivel es un ENLACE (no escribe). En la app, `fijarEn` es la ruta que lo
 * FIJA por la misma puerta que `sh ops/presupuesto.sh declarar` (simular → guardar): el botón sale
 * sólo para uno de los tres niveles ratificados que aún no está fijado, BAJO el selector (recibo
 * 0357). Sin `fijarEn` no hay botón y la frase dice dónde se fija. Viste el SELECTOR del kit
 * (`k-selector`, `pagina-local.mjs`): va en el lado derecho de la cabeza de la página.
 */
export function selectorDeNivel(t, hrefNivel, { fijarEn = null } = {}) {
  const n = t.nivel;
  const fuente = n.fuente === "declarado" ? "declarado" : "por defecto";
  const levels = tabs("Nivel de ajuste", n.opciones.map((o) => ({
    href: hrefNivel(o.nombre), text: capital(o.nombre) + (o.declarado ? " ★" : ""), current: o.nombre === n.elegido,
  })), { current: "true" });
  const aviso = n.desconocido ? `<p class="k-apunte aviso">Ese nivel no existe: se muestra el ${esc(fuente)} (${esc(n.declarado)}).</p>` : "";
  const ratificado = NIVELES_DE_AJUSTE.some((x) => x.nombre === n.elegido);
  const fijable = Boolean(fijarEn) && ratificado && !(n.fuente === "declarado" && n.elegido === n.declarado);
  const dondeSeFija = fijarEn ? "" : " Se fija en la Mac, en el tablero de la app.";
  const fijar = fijable
    ? `<form method="post" action="${esc(fijarEn)}"><input type="hidden" name="nivel" value="${esc(n.elegido)}">`
      + `<button class="k-boton" type="submit" data-fijar="${esc(n.elegido)}">${esc(botonFijarNivel(n.elegido))}</button></form>`
    : "";
  return `<div class="k-control" data-seccion="nivel">${levels}`
    + `<div class="k-pie-lado"><p class="k-apunte">★ el nivel ${esc(fuente)}: <b>${esc(n.declarado ?? "—")}</b>. Mirar otro aquí no lo cambia.${dondeSeFija}</p>${fijar}</div>${aviso}</div>`;
}

/** La ceja de la página: el mes y la quincena del seguimiento (o el mes de hoy, si no hay). */
export function cejaDelTablero(t) {
  const s = t.hoy_.seguimiento;
  const mes = s?.mes ?? t.hoy.slice(0, 7);
  const nombre = `${nombreDelMes(mes)} ${mes.slice(0, 4)}`;
  const q = s?.ventana?.origen === "pagos" ? ` · entre pagos del ${fechaCorta(s.desde)} al ${fechaCorta(s.hasta)}`
    : s ? ` · ${s.quincena === 1 ? "primera" : "segunda"} quincena` : "";
  return `Hogar · ${nombre}${q}`;
}

// ── 1 · hoy ────────────────────────────────────────────────────────────────────────────────

/** Las notas de una sección del tablero: cifras redondas y sin `≈n` en pantalla (D1 = a). */
export const notasDelTablero = () => notas({ marcas: false, formato: "redondo" });

/**
 * Los supuestos de las cifras de UN panel, PLEGADOS (sin JavaScript: `<details>`): la respuesta va
 * primero y de dónde sale cada cifra queda a un toque, no se pierde. `extra` es lo que el diseño no
 * muestra y el panel tampoco quiere perder (la derivación del rango, el detalle de los sin fecha).
 */
const deDonde = (n, extra = "", cuentas = "") => {
  const lista = n.html();
  return lista || extra || cuentas ? `<details class="de-donde"><summary>De dónde sale cada cifra</summary>${cuentas}${lista}${extra}</details>` : "";
};

/**
 * LA CUENTA, PASO A PASO (T2 de la puesta a punto, recibo 0390). Una cifra que el modelo armó con
 * su `traza` (pagos-contrato v5) se REHACE en el plegable: un renglón por operando —qué es (de
 * `nombres-del-hogar`, sin ids), de dónde salió (su clase: del estado de cuenta, lo dijiste tú,
 * calculado), su valor y a dónde lleva— y el renglón `=` con la cifra. La vista NO suma: dibuja
 * operandos que el contrato ya midió al centavo. Las cifras van EXACTAS (con centavos) aunque el
 * tablero redondee: una cuenta redondeada no se puede rehacer con lápiz.
 *
 * `vinculos` son las rutas de la app (la vista no sabe de rutas): `gasto` (GET con su periodo),
 * `ficha` (un formulario POST: la identidad viaja en el cuerpo, como pide la ficha), `bandeja`,
 * `registro` y `presupuesto`. Sin `vinculos` (el teléfono, de sólo lectura) no se dibuja la cuenta:
 * la cara compacta queda como estaba.
 */
const SIGNO_DE_PASO = Object.freeze({ base: "", mas: "+", menos: "−", por: "×", entre: "÷" });

function enlaceDePaso(a, vinculos) {
  const ruta = a ? vinculos?.[a.destino] : null;
  if (!ruta) return "";
  const texto = esc(NOMBRES_DE_DESTINO[a.destino]);
  if (a.destino === "ficha") {
    const oculto = (k, v) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`;
    return `<form method="post" action="${esc(ruta)}">${oculto("entidad", a.entidad)}${oculto("modo", "editar")}${oculto("etiqueta", a.etiqueta)}${a.campo ? oculto("campo", a.campo) : ""}`
      + `<button class="ir" type="submit">${texto}</button></form>`;
  }
  const href = a.destino !== "gasto" ? ruta
    : a.desde === a.hasta ? `${ruta}?p=mes&mes=${encodeURIComponent(a.desde)}` : `${ruta}?p=rango&de=${encodeURIComponent(a.desde)}&a=${encodeURIComponent(a.hasta)}`;
  return `<a class="ir" href="${esc(href)}">${texto}</a>`;
}

/** La cuenta de UNA celda, o "" si no trae `traza` o no hay `vinculos`. `clave` nombra la cifra (`NOMBRES_DE_CIFRA`). */
export function cuentaDeCifra(clave, c, vinculos, { cola = "" } = {}) {
  if (!vinculos || !c?.traza) return "";
  const exacta = (x) => celda(x, null, { formato: "exacto", marca: false });
  const nombre = nombreDeCifra(clave, { mayuscula: true });
  const renglones = c.traza.pasos.map((p) => {
    const valor = p.celda ? exacta(p.celda) : `<span class="num">${esc(p.op === "por" ? `${p.pct} %` : String(p.n))}</span>`;
    const origen = p.celda ? `<span class="org">${esc(origenDeCifra(p.celda))}</span>` : "";
    return `<li data-op="${esc(p.op)}"><span class="signo" aria-hidden="true">${SIGNO_DE_PASO[p.op]}</span><span class="nom">${esc(nombreDeOperando(p.clave, p.etiqueta))}${origen}</span>`
      + `<span class="v">${valor}</span>${enlaceDePaso(p.a, vinculos)}</li>`;
  }).join("");
  return `<div class="cuenta-paso" data-cuenta="${esc(clave)}"><p class="cuenta-t">La cuenta: ${esc(nombre)}</p>`
    + `<ol>${renglones}<li data-op="igual"><span class="signo" aria-hidden="true">=</span><span class="nom">${esc(nombre)}</span><span class="v">${exacta(c)}</span></li></ol>${cola}</div>`;
}

/**
 * El mes EN CURSO, dicho en el plegable de la tarjeta (recibo 0359: ya no va junto a la pastilla):
 * la palabra del juez del presupuesto (la MISMA de su panel, con la MISMA ventana) y, con montos, su
 * %. Vacío si el mes comparado no es el en curso o no hay con qué juzgarlo: entonces el panel del
 * mes dice lo suyo con su propia ventana.
 */
function lineaDelMes(t) {
  const c = t.categorias;
  if (!c || c.motivo || c.comparado?.tipo !== "en-curso") return "";
  const j = c.juez;
  const v = veredictoDeLoLibre(j.estado, ventanaDeMes(c.comparado.mes));
  if (!v) return "";
  // El % es una PROPORCIÓN de dos montos: sin montos no se dice (como la barra).
  const pct = Number.isFinite(j.pct) && "centavos" in (j.gastado ?? {}) ? ` (${j.pct} % del tope)` : "";
  return `<span class="mes-v" data-estado="${esc(j.estado)}">${esc(v)}${esc(pct)}</span>`;
}

export function seccionHoy(t, n = notasDelTablero(), { derivacion = true, vinculos = null, plegable = true, overview = false } = {}) {
  const pl = plegable ? plegableTel : (_resumen, cuerpo) => cuerpo;
  const h = t.hoy_;
  const s = h.seguimiento;
  const q = h.quincena;
  const disp = h.diario.disponible;
  const agotado = Number.isInteger(disp?.centavos) && disp.centavos <= 0;
  const daysLeft = (prefix = "") => plural(s.dias_restantes, "queda 1 día", `${prefix}los ${esc(s.dias_restantes)} días que quedan`);
  const notaDia = () => `por día, ${daysLeft()} de la quincena (del ${fechaCorta(s.desde)} al ${fechaCorta(s.hasta)})`;
  // UN DÉFICIT SE DICE EN UNA FRASE (recibo 0449): dos negativos unidos con guion («−$121 – −$89»)
  // se leen como una resta. Las cifras son las MISMAS de siempre —lo que falta repartido por día entre
  // los días que quedan, ±margen—, dichas como lo que se pasa cada día; jamás como el exceso total.
  const enDeficit = agotado && [h.diario.minimo, h.diario.maximo].every((c) => Number.isInteger(c.centavos) && c.centavos <= 0);
  const positiva = (c) => celda({ ...c, centavos: -c.centavos }, n);
  const deficit = () => {
    const dias = Number.isInteger(s?.dias_restantes) ? `, ${daysLeft("en ")}` : "";
    const redondea0 = (c) => Math.abs(c.centavos) < 50;
    if (redondea0(h.diario.minimo)) return `<div class="grande deficit" data-deficit>Ya no hay libre para hoy${dias}</div>`;
    const [cerca, lejos] = [positiva(h.diario.maximo), positiva(h.diario.minimo)];
    const rango = redondea0(h.diario.maximo) ? `hasta ${lejos}` : cerca === lejos ? cerca : `entre ${cerca} y ${lejos}`;
    if (overview) {
      const period = s?.dias_restantes === 1 ? ": queda 1 día" : dias.replace(/^, /, " ");
      const single = redondea0(h.diario.maximo) || cerca === lejos;
      return `<h3 class="day-headline" data-deficit>Ya no hay libre${period}</h3><p class="day-unit">Te pasas, por día${single ? "" : ", entre"}</p>`
        + `<div class="grande">${single ? rango : `${cerca} y ${lejos}`}</div>`;
    }
    return `<div class="grande deficit" data-deficit>Ya no hay libre${dias}: te pasas ${rango} por día</div>`;
  };
  // Sin dato de lo libre de hoy: no se dibuja el guion grande, sino UNA línea punteada; la razón del
  // hueco sigue declarada (en el plegable) y las cifras que sí existen suben al inicio de Hoy.
  const sinLibre = h.diario.minimo.estado === "sin-dato";
  const grande = sinLibre
    ? `<p class="sin-libre" data-sin-libre>Lo libre de hoy aparece con tus movimientos del mes: ${derivacion ? "cárgalos en «Actualizar hoy»" : "cárgalos en la Mac, en «Actualizar hoy»,"} o espera el estado de cuenta.</p>`
    : (enDeficit ? deficit() : `<div class="grande">${celda(h.diario.minimo, n)} <span class="guion">–</span> ${celda(h.diario.maximo, n)}</div>`)
      + `<p class="nota-dia">${agotado ? "El libre de hoy ya se agotó: esto no es un permiso para gastar." : notaDia()}</p>`;
  // Keep the time window in the judgement: the month and the pay period can disagree.
  const cara = CARAS_DE_LO_LIBRE[q.estado];
  const pill = cara ? `<span class="pill ${esc(q.estado)}"><i class="pto" aria-hidden="true"></i>${esc(capital(veredictoDeLoLibre(q.estado, ventanaDeQuincena())))}</span>`
    : `<span class="pill nose">? No hay con qué juzgar la quincena</span>`;
  const ancho = Number.isFinite(q.pct) ? Math.max(0, Math.min(100, q.pct)) : 0;
  // La barra es una PROPORCIÓN de dos montos: sin montos no se dibuja (su forma también es una cifra).
  const barra = Number.isFinite(q.pct) && "centavos" in q.gastado ? `<div class="barra ${esc(q.estado)}" role="img" aria-label="${esc(`${q.pct} % del tope de la quincena`)}"><i style="width:${ancho}%"></i></div>` : "";
  const a = h.a_deuda;
  const deuda = h.deuda;
  const cambio = deuda.cambio.estado === "sin-dato"
    ? `<div class="s">cambio: ${celda(deuda.cambio, n)}</div>`
    : `<div class="s">${celda(deuda.cambio, n)} desde el ${fechaCorta(deuda.desde)}</div>`;
  const libre = h.libre;
  const quincena = `<div class="kpi quin" data-kpi="quincena"><div class="s">Gasto libre de la quincena</div><div class="v">${celda(q.gastado, n)}</div>${barra}<div class="s">de ${celda(q.tope, n)} de tope</div></div>`;
  const periodRule = () => {
    const spent = q.gastado.centavos, cap = q.tope.centavos;
    const measured = [spent, cap].every(value => Number.isSafeInteger(value) && value >= 0);
    const scale = Math.max(1, spent, cap);
    const delta = measured ? spent - cap : null;
    const excess = delta > 0 ? ` Exceso: ${delta < 100 ? "menos de $1" : pesosRedondos(delta)}.` : "";
    const percent = measured && Number.isFinite(q.pct) ? ` (${q.pct} % del tope)` : "";
    const comparison = measured ? `Llevas ${pesosRedondos(spent)} de ${pesosRedondos(cap)}${percent}.${excess}` : "";
    const track = measured ? ruler({ value: spent / scale * 100, label: comparison, here: `llevas ${pesosRedondos(spent)}`,
      marks: [{ at: cap / scale * 100, text: `tope ${pesosRedondos(cap)}` }], tone: "calm" }) : "";
    const basis = `<p class="apunte">Llevas ${celda(q.gastado, n)} de ${celda(q.tope, n)} de tope${percent}.${excess}${delta != null && delta < 0 ? " La diferencia no es un permiso para gastar." : ""}</p>`;
    // The judgement must survive closing the ruler on a narrow screen, without repeating it when open.
    return `<div class="period-rule" data-kpi="quincena"${delta > 0 ? ` style="--cap:${cap / spent * 100}%"` : ""}><div class="period-top"><b>Gasto libre de la quincena</b>`
      + chip(cara ? capital(veredictoDeLoLibre(q.estado, ventanaDeQuincena())) : "No hay con qué juzgar la quincena", { dentro: "ok", cerca: "warn", pasado: "bad" }[q.estado])
      + `</div>${pl("Tu quincena", track + basis)}</div>`;
  };
  const stamp = (source) => `<span class="k-stamp">${esc(source)}</span>`;
  // TRES indicadores de UNA línea de glosa (el diseño). Lo que la glosa larga decía —la derivación
  // completa, lo de pagar este mes, lo que ya restó lo pagado— va al plegable, no se pierde.
  const datos = [
    `<div class="kpi" data-kpi="a-deuda"><div class="s">${esc(nombreDeCifra("a-deudas-plan", { mayuscula: true }))} ${overview && a.calculado.estado !== "sin-dato" ? stamp(origenDeCifra(a.calculado)) : etqOrigen(a.calculado)}</div><div class="v">${celda(a.calculado, n)}</div><div class="s">ingreso − necesario − libre conservado − apartados</div></div>`,
    `<div class="kpi" data-kpi="deuda"><div class="s">${esc(nombreDeCifra("deuda-total", { mayuscula: true }))}${overview && deuda.total.estado !== "sin-dato" ? ` ${stamp(origenDeCifra(deuda.total))}` : ""}</div><div class="v">${celda(deuda.total, n)}</div>${cambio}</div>`,
    `<div class="kpi" data-kpi="libre"><div class="s">Libre de deudas · nivel ${esc(t.nivel.elegido)}${overview && libre.mes ? ` ${stamp("proyección")}` : ""}</div><div class="v">${libre.mes ? esc(mesCorto(libre.mes)) : `<span class="nd">— sin dato</span>`}</div>`
      + `<div class="s">${libre.mes ? `${celda(libre.interes, n)} de intereses en el camino${libre.por_lo_que_se_sabe ? " · por lo que se sabe" : ""}` : esc(libre.glosa ?? "")}</div></div>`,
  ].join("");
  // EL PLEGABLE: la palabra del mes en curso, lo provisional, el detalle de los indicadores y (sólo
  // en la Mac, `derivacion`) la derivación del rango — la ventana entre pagos, el piso de caja y los
  // apartados. Lo de pagar este mes (`pagos_mes`) es lo que se PAGA: lleva sus centavos (D1 = a).
  const pliegue = [
    sinLibre ? `<p class="apunte">${esc(h.glosa ?? h.diario.minimo.glosa)}</p>` : "",
    lineaDelMes(t) ? `<p class="apunte">${lineaDelMes(t)}</p>` : "",
    s?.provisional ? `<p class="apunte"><span class="etq prov">PROVISIONAL</span> ${esc(s.n_provisional)} ${plural(s.n_provisional, "fila provisional", "filas provisionales")} (export de actividad o gasto anotado): lo del mes en curso viene de ahí, a la espera del estado.</p>` : "",
    agotado ? `<p class="apunte">${notaDia()}.</p>` : "",
    a.pagos_mes ? `<p class="apunte" data-cifra="pagos-mes">${esc(nombreDeCifra("pagos-mes", { mayuscula: true }))}: ${celda(a.pagos_mes, n, { formato: "pago" })} ${etqOrigen(a.pagos_mes)} — la misma cifra de «ya lo pagué». «${esc(nombreDeCifra("a-deudas-plan"))}» es ingreso − necesario − gasto libre conservado − apartados, mensualidades incluidas, al nivel ${esc(t.nivel.elegido)}.</p>` : "",
    deuda.pagado ? `<p class="apunte">La deuda ya restó lo que marcaste ${etqOrigen(deuda.pagado)}: ${celda(deuda.pagado, n, { marca: false })} (por eso «${esc(nombreDeCifra("deuda-total", { mayuscula: true }))}» va tras lo pagado).</p>` : "",
    `<p class="apunte">Rango ±${esc(h.margen_pct)} % · nivel ${esc(t.nivel.elegido)}.</p>`,
    derivacion && s?.ventana ? `<p class="apunte" data-ventana="${esc(s.ventana.origen)}">${s.ventana.motivo
      ? esc(MOTIVOS_DE_VENTANA[s.ventana.motivo])
      : `Entre tus pagos declarados: del ${fechaCorta(s.desde)} al ${fechaCorta(s.hasta)}; próximo pago ${fechaCorta(s.ventana.proximo_pago)}. Se usa el día declarado, sin adelantarlo por fin de semana.`}</p>` : "",
    derivacion ? derivacionDeCaja(h, n) + derivacionDeApartados(h, n) : "",
  ].join("");
  // On narrow screens the ruler and supporting figures can collapse, but the judgement stays visible.
  const cifras = pl("Deuda y camino a libre de deudas", `<div class="datos">${datos}</div>`);
  // Sin lo libre de hoy, las cifras que sí existen abren Hoy y la línea punteada va después.
  return `<section class="hoy" aria-labelledby="t-hoy" data-seccion="hoy">`
    + (sinLibre ? `<div class="hoy-cifras">${cifras}</div>` : "")
    + `<div class="hoy-arriba"><div class="izq"><p class="ceja" id="t-hoy">${enDeficit ? "Lo libre de la quincena" : "Hoy puedes gastar en lo libre"}</p>${grande}</div>${overview ? periodRule() : pl("Tu quincena", quincena)}</div>`
    + `<div class="hoy-resto">${sinLibre ? "" : cifras}${overview ? "" : `<div class="pills">${pill}</div>`}`
    + `${deDonde(n, pliegue, cuentasDeHoy(h, vinculos))}</div></section>`;
}

/** Las cuentas del bloque Hoy: lo disponible (y de ahí el rango), lo que va a deuda, la deuda y su cambio. */
function cuentasDeHoy(h, vinculos) {
  const d = h.diario;
  const rango = h.seguimiento && d.minimo.estado !== "sin-dato"
    ? `<p class="apunte">÷ ${esc(h.seguimiento.dias_restantes)} ${plural(h.seguimiento.dias_restantes, "día que queda", "días que quedan")} = de ${celda(d.minimo, null, { formato: "exacto", marca: false })} a ${celda(d.maximo, null, { formato: "exacto", marca: false })} por día (±${esc(h.margen_pct)} %).</p>` : "";
  return cuentaDeCifra("disponible-ventana", d.disponible, vinculos, { cola: rango })
    + cuentaDeCifra("a-deudas-plan", h.a_deuda.calculado, vinculos)
    + cuentaDeCifra("deuda-total", h.deuda.total, vinculos)
    + cuentaDeCifra("cambio-deuda", h.deuda.cambio, vinculos);
}

function derivacionDeCaja(h, n) {
  const p = h.piso_caja;
  if (!p) return "";
  if (p.motivo) return `<p class="apunte" data-piso-caja="no-disponible">${esc(p.saldo.glosa)}</p>`;
  return `<p class="apunte" data-piso-caja="${h.diario.manda_la_caja ? "manda" : "vigente"}">${h.diario.manda_la_caja
    ? `Hoy manda la cuenta: hay ${celda(p.saldo, n)} para gasto, menos que los ${celda(h.diario.antes_de_caja, n)} que deja el presupuesto en esta ventana. El rango usa ese saldo entre los días restantes.`
    : `Piso de caja vigente: ${celda(p.saldo, n)}. ${h.diario.antes_de_caja?.estado === "sin-dato" || !h.diario.antes_de_caja ? "Aún falta margen del presupuesto para calcular el rango." : "El presupuesto deja gastar lo mismo o menos en esta ventana y conserva su rango."}`}${p.n_excluidas_meta ? " Las cuentas reservadas para metas quedaron excluidas." : ""}</p>`;
}

/** D-R3: el modelo ya restó; la pantalla sólo nombra los operandos y dibuja sus celdas. */
function derivacionDeApartados(h, n) {
  const a = h.apartados;
  if (!a || (!a.lista.length && !a.no_exigibles.length && a.total.estado !== "sin-dato")) return "";
  return `<details data-apartados><summary>${esc(nombreDeCifra("apartados-mes", { mayuscula: true }))}: ${celda(a.total, n)}</summary>`
    + `<p class="apunte">El margen de hoy descuenta ${h.diario.apartado ? celda(h.diario.apartado, n) : "— sin dato"} de ${esc(nombreDeCifra("apartados-ventana"))}: tope − gastado − apartado, entre días restantes. El abono mensual descuenta ${celda(a.total, n)}. El tope histórico por categoría sigue siendo la referencia; el margen diario es más prudente. Son reservas propuestas: tú apartas el dinero.</p>`
    + `<ul>${a.lista.map((x) => `<li>${esc(x.etiqueta)}: ${celda(x.aportacion, n)} al mes${x.plazo ? ` hasta ${plazoCorto(x.plazo)}` : ""}${x.meses_restantes ? ` · ${esc(x.meses_restantes)} mes(es), incluido éste` : ""}${x.supuesto ? ` · ${esc(x.supuesto)}` : ""}</li>`).join("")}</ul>`
    + a.no_exigibles.map((x) => `<p class="apunte">${esc(x.etiqueta)}: ${esc(x.glosa ?? "sin aportación exigible hoy")}</p>`).join("") + `</details>`;
}

// ── 3 · ingreso contra gasto · el camino a libre de deudas ───────────────────────────────────

export function seccionIngresoGasto(t, { montos = true, vinculos = null } = {}) {
  const g = t.gasto;
  const enCurso = g.motivo ? null : (g.meses.find((m) => m.en_curso) ?? null);
  const sub = `últimos 6 meses${enCurso ? ` · ${nombreDelMes(enCurso.mes)} en curso` : ""}`;
  if (g.motivo) return panel("t-gasto", "Ingreso contra gasto", sub, figuraVacia({ titulo: "Ingreso contra gasto", motivo: g.glosa, sinTitulo: true }));
  if (!montos) return panel("t-gasto", "Ingreso contra gasto", sub, sinGraficas);
  const meses = g.meses.map((m) => m.mes);
  const datos = (k) => g.meses.map((m) => (m.con_datos ? m[k] : null));
  // La LEYENDA DE 4 del diseño (PR 4 del plan de la comparación): las cuatro cubetas del gasto. El
  // COSTO DE DEUDA no entra a esta gráfica (se mide aparte, en «Tu gasto») y la línea de INGRESO no
  // va en la leyenda: la nombra su rótulo directo («ingreso $X»).
  const series = [
    { nombre: "Necesario", color: COLORES.necesario, datos: datos("necesario_centavos") },
    { nombre: "Recortable", color: COLORES.recortable, datos: datos("recortable_centavos") },
    { nombre: "Mixto", color: COLORES.mixto, datos: datos("mixto_centavos") },
    { nombre: nombreDeCategoria("sin-categoria"), color: COLORES.sin, datos: datos("sin_categoria_centavos") },
  ];
  const huecos = g.meses.flatMap((m, i) => (!m.con_datos ? [{ indice: i, motivo: "sin movimientos cargados" }]
    : m.a_medio_ingerir ? [{ indice: i, motivo: "a medio ingerir" }] : []));
  const actuales = g.meses.flatMap((m, i) => (m.en_curso && m.con_datos ? [i] : []));
  const linea = Number.isInteger(g.ingreso.centavos)
    ? { nombre: "Ingreso (registro de hoy)", color: "var(--tinta)", datos: meses.map(() => g.ingreso.centavos), etiqueta: `Ingreso ${pesosRedondos(g.ingreso.centavos)}` }
    : null;
  // The point of the chart is a figure the payments judge already says (the “pagos-mes” figure, the
  // same cell «ya lo pagué» uses); with no such figure the chart carries no annotation.
  const pagos = t.hoy_?.a_deuda?.pagos_mes;
  const anotacion = Number.isInteger(pagos?.centavos) && pagos.centavos > 0
    ? { cifra: `${pagos.estado === "derivado" ? "≈ " : ""}${pesosRedondos(pagos.centavos)}`, texto: nombreDeCifra("pagos-mes") } : null;
  const notaIngreso = linea ? "" : `<p class="hueco-g">⊘ La línea de INGRESO no se dibuja: ${esc(g.ingreso.glosa)}.</p>`;
  const vacios = g.meses.filter((m) => !m.con_datos).map((m) => mesCorto(m.mes));
  const notaVacios = vacios.length ? `<p class="apunte">Sin movimientos cargados: ${esc(vacios.join(", "))} (sin dato, no es cero).</p>` : "";
  const prov = g.meses.filter((m) => m.provisional).map((m) => mesCorto(m.mes));
  const notaProv = prov.length ? `<p class="apunte"><span class="etq prov">PROVISIONAL</span> ${esc(prov.join(", "))} lleva filas provisionales (export de actividad o gasto anotado), a la espera del estado.</p>` : "";
  return panel("t-gasto", "Ingreso contra gasto", sub,
    svgBarrasApiladas({ meses, etiquetas: meses.map((m) => nombreCortoDelMes(m)), actuales, series, linea, huecos, rotuloGasto: true, anotacion, titulo: "Ingreso contra gasto por mes", montos: true, sinTitulo: true })
    + notaIngreso + notaVacios + notaProv
    + deDonde(notasDelTablero(), `<p class="apunte">El costo de deuda (comisiones e intereses) no entra a esta gráfica: se mide aparte, en «Tu gasto».</p>`, cuentaDeCifra("ingreso-mes", g.ingreso, vinculos)));
}

export function seccionCamino(t, hrefNivel, { montos = true, vinculos = null } = {}) {
  const c = t.camino;
  const n = notasDelTablero();
  // Keep the monthly payment in the disclosure so every level fits the same three rows.
  const tarjetas = `<div class="freedom">${c.niveles.map((x) => {
    const cuerpo = `<span class="n">${esc(capital(x.nombre))}${x.declarado ? " ★" : ""}</span>`
      + `<span class="d">${x.libre_en ? esc(mesCorto(x.libre_en)) : "—"}</span>`
      + `<span class="i">${x.libre_en ? `${celda(x.interes, n)} de intereses` : esc(x.glosa ?? "no se simuló")}</span>`;
    return hrefNivel
      ? `<a class="lv${x.elegido ? " on" : ""}" href="${esc(hrefNivel(x.nombre))}"${x.elegido ? ` aria-current="true"` : ""}>${cuerpo}</a>`
      : `<div class="lv${x.elegido ? " on" : ""}">${cuerpo}</div>`;
  }).join("")}</div>`;
  const sub = "lo medido (fotos de la deuda) · la proyección de cada nivel con el orden recomendado";
  const tusLimites = c.limites ? `<p class="apunte" data-cifra="tus-limites">★ tus ${esc(c.limites.n)} límite(s) por categoría rigen en cada nivel: la comparación es con ellos puestos.</p>` : "";
  if (!montos) return panel("t-camino", "El camino a libre de deudas", sub, sinGraficas + tarjetas + tusLimites);
  const conCal = c.niveles.filter((x) => x.calendario.length);
  const meses = [...new Set([...c.medido.map((p) => p.mes), ...conCal.flatMap((x) => x.calendario.map((k) => k.mes))])].sort();
  let figura;
  if (!meses.length) {
    figura = figuraVacia({ titulo: "Deuda por mes", motivo: "ni fotos medidas de la deuda ni un nivel que se pueda simular todavía." });
  } else {
    const medidoPor = new Map(c.medido.map((p) => [p.mes, p.deuda.centavos]));
    const lineas = [];
    if (c.medido.length) lineas.push({ nombre: "Deuda medida", color: "var(--tinta)", grueso: 2.5, datos: meses.map((m) => (medidoPor.has(m) ? medidoPor.get(m) : null)) });
    for (const x of conCal) {
      const por = new Map(x.calendario.map((k) => [k.mes, k.saldo.centavos]));
      const ultimo = x.calendario[x.calendario.length - 1].mes;
      // Después del mes libre la deuda ES cero (se saldó); antes de que empiece la proyección no hay dato.
      lineas.push({
        // La leyenda nombra el nivel a secas (la del diseño, en UN renglón): la línea del nivel que
        // se mira es la GRUESA y su tarjeta va marcada; decirlo también en palabras la desbordaba.
        nombre: capital(x.nombre), color: COLOR_NIVEL[x.nombre] ?? "var(--t-nec)", grueso: x.elegido ? 3 : 1.5, punteada: true,
        datos: meses.map((m) => (por.has(m) ? por.get(m) : m > ultimo && x.libre_en ? 0 : null)),
      });
    }
    // Los meses «may» y sin título repetido dentro (el territorio de esta gráfica que el 0360
    // dejó a esta fila); el `aria-label` la sigue nombrando.
    figura = svgLineas({ meses, etiquetas: meses.map((m) => nombreCortoDelMes(m)), lineas, titulo: "Deuda por mes: lo medido y la proyección de cada nivel", montos: true, sinTitulo: true });
  }
  const notaMedido = c.medido.length ? "" : `<p class="hueco-g">⊘ La serie MEDIDA no se dibuja: todavía no hay fotos guardadas de la deuda.</p>`;
  const aDeuda = `<p class="apunte">${esc(nombreDeCifra("a-deudas-plan", { mayuscula: true }))} por nivel: ${c.niveles.map((x) => `${esc(x.nombre)} ${celda(x.a_deuda, n)}`).join(" · ")}.</p>`;
  return panel("t-camino", "El camino a libre de deudas", sub, figura + notaMedido + tarjetas + tusLimites + deDonde(n, aDeuda, cuentaDeCifra("a-deudas-plan", c.niveles.find((x) => x.elegido)?.a_deuda, vinculos)));
}

// ── 4 · los próximos días ──────────────────────────────────────────────────────────────────

/** La cuenta de cada cobro, UNA por ingreso (los cobros de un mismo ingreso comparten cuenta). */
function cuentasDeCobros(eventos, vinculos) {
  const vistos = new Set();
  return eventos.filter((e) => e.clase === "ingreso" && e.monto?.traza && !vistos.has(e.etiqueta) && vistos.add(e.etiqueta))
    .map((e) => cuentaDeCifra("cobro", e.monto, vinculos)).join("");
}

export function seccionProximos(t, n = notasDelTablero(), { h = 3, fichaEn = null, registroEn = null, vinculos = null, plegable = true } = {}) {
  const p = t.proximos;
  const abierta = p.compuerta.estado === "confiable";
  const eventos = abierta ? p.eventos : p.eventos.filter((e) => e.clase === "ingreso");
  // LA COLUMNA DEL MONTO LLEVA CIFRAS, NO FRASES (recibo 0324): un hueco con su glosa larga ahí se
  // comía el ancho y aplastaba el concepto a una letra por renglón. El hueco va DEBAJO, a lo ancho
  // (`.debajo`); en el monto queda la raya. Su glosa dice dónde se completa; en la Mac, con su botón.
  const sinDato = (c) => c?.estado === "sin-dato";
  const fila = (e) => {
    const c = CLASES_DE_RENGLON[e.clase] ?? { palabra: e.clase, sub: "" };
    const raya = `<span class="nd">—</span>`;
    let monto = raya;
    let origen = null;
    const huecos = [];
    // Lo que se PAGA lleva sus centavos (D1 = a); el ingreso se lee, redondo. El «~ declarado» suelto
    // se fue (recibo 0359): el origen se dice con la ETIQUETA del diseño, junto al monto.
    const pago = { formato: "pago", marca: false };
    if (e.clase === "limite") {
      const principal = e.pngi ?? e.monto;
      if (sinDato(principal)) huecos.push(["a pagar", principal]);
      if (sinDato(e.minimo)) huecos.push(["mínimo", e.minimo]);
      monto = `${principal && !sinDato(principal) ? celda(principal, n, pago) : raya}<small>mín. ${e.minimo && !sinDato(e.minimo) ? celda(e.minimo, n, pago) : "—"}</small>`;
      origen = principal;
    } else if (e.clase === "ingreso") monto = `<span class="mas">+</span>${celda(e.monto, n, { marca: false })}`;
    else if (e.monto) { monto = celda(e.monto, n, pago); origen = e.monto; }
    const etq = origen?.estado === "declarado" ? etqOrigen(origen) : "";
    // En el teléfono (sin `fichaEn`) no hay botón: la glosa dice «…, en la Mac».
    const decir = (k) => (!fichaEn && (k.glosa ?? "").endsWith(COMPLETALO) ? { ...k, glosa: enLaMac(k.glosa) } : k);
    const debajo = huecos.map(([que, k]) => `<span class="debajo"><b>${esc(que)}</b> ${celda(decir(k), n)}</span>`).join("");
    // La fila del diseño: fecha | «qué · su clase» con la glosa debajo | monto. Sin «en N días» y
    // sin glifos (recibo 0359).
    return `<li data-clase="${esc(e.clase)}"><span class="fecha-c">${fechaCorta(e.fecha)}</span>`
      + `<span class="que"><b>${esc(e.etiqueta)} · ${esc(c.palabra)}</b><small>${esc(c.sub)}${e.persona ? ` · ${esc(e.persona)}` : ""}</small></span>`
      + `<span class="monto">${monto}${etq}</span>${debajo}${e.completar && fichaEn ? botonCompletar(e.completar, fichaEn) : ""}</li>`;
  };
  // LOS «SIN FECHA» EN UN RENGLÓN (recibo 0359): se completan en Tu registro, donde ya están listados
  // con su botón; su detalle (qué le falta a cada uno y su monto) va al plegable. En el teléfono no
  // hay enlace: el renglón dice «se completan en Tu registro, en la Mac».
  const sf = p.sin_fecha;
  const renglonSinFecha = sf.length
    ? `<li data-clase="sin-fecha"><span class="fecha-c">sin fecha</span>`
      + `<span class="que"><b>${sf.length === 1 ? "1 pago sin fecha" : `${sf.length} pagos sin fecha`}</b>`
      + (registroEn ? ` <a class="ir" href="${esc(registroEn)}">Completar en Tu registro →</a>` : "")
      + `<small>${esc(sf.map((x) => x.etiqueta).join(" · "))}${registroEn ? "" : " · se completan en Tu registro, en la Mac"}</small></span>`
      + `<span class="monto"><span class="nd">—</span></span></li>`
    : "";
  const detalleSinFecha = sf.map((x) => {
    const c = CLASES_DE_RENGLON[x.clase] ?? { palabra: x.clase };
    const glosa = x.glosa ?? x.motivo;
    const dicha = x.completar && !fichaEn ? enLaMac(glosa) : glosa;
    return `<li><b>${esc(x.etiqueta)}</b> · ${esc(c.palabra)} <span class="etq falta">falta dato</span>`
      + `${x.monto ? ` ${celda(x.monto, n, { formato: "pago", marca: false })}${x.monto.estado === "declarado" ? ` ${etqOrigen(x.monto)}` : ""}` : ""}`
      + `<br><small>${esc(dicha)}</small></li>`;
  }).join("");
  // «Nada con fecha» sólo se puede decir cuando se MIRÓ: con la compuerta cerrada, el hueco de arriba
  // ya lo dice y un «nada» acá se leería como «no hay nada que pagar».
  const vacio = !eventos.length && abierta ? `<li class="vacio-l"><span class="fecha-c">—</span><span class="que">Nada con fecha en los próximos ${esc(p.ventana_dias)} días.${p.proximo ? ` Lo siguiente: ${esc(fechaCorta(p.proximo))}.` : ""}</span><span></span></li>` : "";
  const cerrada = abierta ? "" : hueco(p.compuerta, "Las fechas de las tarjetas");
  // En el teléfono la lista llega hasta EL PRÓXIMO PAGO (el primer renglón que no es un ingreso); lo
  // que sigue y los «sin fecha» se pliegan. A lo ancho el plegable se abre solo.
  const primerPago = eventos.findIndex((e) => e.clase !== "ingreso");
  const visibles = plegable ? (primerPago >= 0 ? primerPago + 1 : Math.min(1, eventos.length)) : eventos.length;
  const pliega = plegable && eventos.length > visibles;
  const lista = pliega
    ? `<ul class="lista">${eventos.slice(0, visibles).map(fila).join("")}</ul>`
      + plegableTel(`Ver ${eventos.length - visibles + (sf.length ? 1 : 0)} más`, `<ul class="lista continua">${eventos.slice(visibles).map(fila).join("")}${renglonSinFecha}</ul>`)
    : `<ul class="lista">${eventos.map(fila).join("")}${vacio}${renglonSinFecha}</ul>`;
  return panel("t-proximos", `Próximos ${p.ventana_dias} días`, `del ${fechaCorta(t.hoy)} en adelante`,
    `${cerrada}${lista}${deDonde(n, sf.length ? `<ul class="supuestos" aria-label="detalle de los pagos sin fecha">${detalleSinFecha}</ul>` : "", cuentasDeCobros(eventos, vinculos))}`, { h });
}

// ── 5 · la deuda por cuenta ────────────────────────────────────────────────────────────────

export function seccionDeuda(t, { montos = true, vinculos = null } = {}) {
  const d = t.deuda;
  const n = notasDelTablero();
  const sub = "en el orden recomendado de pago";
  if (d.compuerta.estado !== "confiable") return panel("t-deuda", "Deuda por cuenta", sub, hueco(d.compuerta, "La deuda por cuenta"));
  if (!d.orden.ok) return panel("t-deuda", "Deuda por cuenta", sub, `<p class="hueco-g">⊘ sin orden: ${esc(d.orden.glosa ?? d.orden.motivo)}</p>`);
  // LA LISTA NUMERADA DEL DISEÑO (PR 5 del plan de la comparación): número y nombre (la ★ de la
  // marcada) | la barra del color de su cubeta sobre UNA escala común (la mayor deuda: las barras se
  // comparan entre sí) | «monto · tasa» por renglón. La tasa 0 de un préstamo es un hecho (recibo
  // 0295), no un hueco. La barra es una proporción de dos montos: sin montos no se dibuja.
  const escala = Math.max(1, ...d.orden.filas.map((f) => (Number.isInteger(f.saldo?.centavos) ? f.saldo.centavos : 0)));
  const cubetaDe = (f) => (f.prioritaria ? "sin-categoria" : f.entidad === "tarjeta" ? "deuda" : "necesario");
  const fila = (f, i) => {
    const dibuja = montos && Number.isInteger(f.saldo?.centavos);
    const pct = dibuja ? Math.max(0, Math.min(100, (f.saldo.centavos / escala) * 100)) : 0;
    const pista = dibuja
      ? `<div class="barra pista c-${cubetaDe(f)}" role="img" aria-label="${esc(`${Math.round(pct)} % de la deuda mayor`)}"><i style="width:${pct.toFixed(1)}%"></i></div>`
      : "";
    const marcas = [
      f.entidad === "tarjeta" && f.diferido?.estado === "sin-dato" ? "diferido a meses sin medir" : "",
      f.traspaso?.liquidada_por ? `la pagó ${f.traspaso.liquidada_por.join(" y ")}` : f.pagado ? "tras lo pagado" : "",
      f.traspaso?.liquido ? `liquidó ${f.traspaso.liquido.length} ${f.traspaso.liquido.length === 1 ? "tarjeta" : "tarjetas"}` : "",
    ].filter(Boolean).join(" · ");
    return `<li data-cuenta="${esc(f.etiqueta)}" class="hbarra${dibuja ? "" : " sin-pista"}">`
      + `<span class="n"><b>${i + 1} · ${f.prioritaria ? "★ " : ""}${esc(f.etiqueta)}</b>${marcas ? `<small>${esc(marcas)}</small>` : ""}</span>${pista}`
      + `<span class="v">${celda(f.saldo, n)} <span class="de">· ${f.tasa != null ? `${esc(f.tasa)}%` : "sin tasa"}</span></span></li>`;
  };
  const lista = montos
    ? `<ul class="hbarras deuda">${d.orden.filas.map(fila).join("")}</ul>`
    : `<ol class="orden-l">${d.orden.filas.map((f) => `<li>${f.prioritaria ? "★ " : ""}${esc(f.etiqueta)} · ${celda(f.saldo, n)}${f.pagado ? " tras lo pagado" : ""}</li>`).join("")}</ol>`;
  // «Ya lo pagué» y el costo al nivel que se mira: se DICEN (cuánto y que es la palabra del
  // capitán) PLEGADOS (PR 5: a la vista queda la lista y la nota de la recomendación, el diseño).
  const pagado = d.pagado ? `<p class="apunte">Los saldos ya restan lo que marcaste como pagado ${etqOrigen(d.pagado)}: `
    + `${d.orden.filas.filter((f) => f.pagado).map((f) => `${esc(f.etiqueta)} ${celda(f.pagado, n)}`).join(" · ")}.</p>` : "";
  // EL REFINANCIAMIENTO (recibo 0402): la deuda que se mudó de las tarjetas al préstamo, dicha.
  const mudanzas = d.orden.filas.filter((f) => f.traspaso?.liquido);
  const mudanza = mudanzas.length ? `<p class="apunte">${mudanzas.map((f) => `${esc(f.etiqueta)} liquidó ${esc(f.traspaso.liquido.join(", "))}: esa deuda se mudó al préstamo, no salió de lo disponible y no se cuenta dos veces. Se confirma cuando llegue el estado de cuenta de cada tarjeta.`).join(" ")}</p>` : "";
  const al = d.al_nivel;
  const otro = al.es_el_de_la_recomendacion ? ""
    : `<p class="apunte">Al nivel que miras (${esc(al.nombre)}): con el orden recomendado ${celda(al.recomendado, n)} de intereses; pagando primero al préstamo marcado, ${celda(al.alternativa, n)}.</p>`;
  // Sin `vinculos` (el teléfono, de sólo lectura) no hay a dónde ir: la pantalla de escenarios vive en la Mac.
  // Lo que se guarda son las tres variables de `GUARDABLES` (`escenario.mjs`); esta vista no importa ese módulo.
  const moverlo = vinculos?.escenario
    ? `<p class="apunte" data-armar-escenario>¿Quieres mover esta propuesta? <a class="ir" href="${esc(vinculos.escenario)}">Armar escenario →</a> Al guardar sólo se conserva el nivel y cuánto de lo mixto y de lo sin categoría cuenta como necesario; lo demás, como el orden, sirve para mirar y no se guarda.</p>`
    : "";
  return panel("t-deuda", "Deuda por cuenta", sub, `${lista}${avanceDeDeuda(d.progreso, { montos })}${fraseDeRecomendacion(d.recomendacion, n)}${moverlo}${deDonde(n, pagado + mudanza + otro, cuentaDeCifra("deuda-total", t.hoy_.deuda.total, vinculos))}`);
}

// ── 6 · el gasto libre del mes contra el tope ───────────────────────────────────────────────

/**
 * `ancho`/`alto` son los del lienzo del SVG: a todo lo ancho del tablero la gráfica va más
 * apaisada (el diseño), en el teléfono la de siempre.
 */
export function seccionMes(t, { montos = true, h = 3, ancho = 640, alto = 220 } = {}) {
  const m = t.mes;
  const s = m.seguimiento;
  const titulo = s ? `Gasto libre de ${nombreDelMes(s.mes)}` : "Gasto libre del mes";
  const sub = `acumulado contra el tope del nivel ${esc(t.nivel.elegido)}, banda ±${esc(m.margen_pct)} %`;
  if (!s) return panel("t-mes", titulo, sub, figuraVacia({ titulo, motivo: m.glosa, sinTitulo: true }), { h });
  if (!montos) return panel("t-mes", titulo, sub, sinGraficas, { h });
  const porDia = Object.fromEntries(m.por_dia.map((d) => [d.dia, d.gasto.centavos]));
  // La banda de CONFIANZA va ANTES que la gráfica (recibo 0350): primero se dice que el mes va a
  // medias, después se mira la cifra.
  const prov = notaProvisional(s);
  // Los RÓTULOS DIRECTOS del diseño (PR 4): nombran las dos líneas y reemplazan la leyenda. Las
  // cifras salen del MODELO (`gastado_mes`, `tope`), redondas (D1 = a); la vista no suma.
  const rotuloHoy = Number.isInteger(s.gastado_mes?.centavos) ? `hoy · ${pesosRedondos(s.gastado_mes.centavos)}` : null;
  const rotuloTope = Number.isInteger(m.tope?.centavos) ? `tope ${t.nivel.elegido} ${pesosRedondos(m.tope.centavos)}` : null;
  return panel("t-mes", titulo, sub, prov + svgPresupuestoDiario({
    porDia, dias: m.dias, hastaDia: s.dia, tope: Number.isInteger(m.tope?.centavos) ? m.tope.centavos : null,
    rotuloHoy, rotuloTope, titulo: `${titulo}, acumulado contra el tope${s.provisional ? " (provisional)" : ""}`, montos: true, ancho, alto, sinTitulo: true,
  }), { h });
}

// ── 6b · el presupuesto por categoría: el tope del nivel, desglosado ───────────────────────

/** Cuántas categorías libres se ven sin desplegar (más el renglón sin categoría: 3-5 grupos, §7.5). */
export const RENGLONES_VISIBLES = 4;

/** Cómo se dice cada cubeta en un renglón (la palabra va junto al color: el color solo no basta). */
export const CUBETAS_DE_CATEGORIA = Object.freeze({
  discrecional: "recortable",
  mixto: "mixto",
  "sin-categoria": "sin categoría",
  necesario: "necesario",
  deuda: "costo de deuda",
});

export function seccionPresupuesto(t, { montos = true, vinculos = null } = {}) {
  const c = t.categorias;
  const titulo = "Presupuesto por categoría";
  if (c.motivo) return panel("t-presupuesto", titulo, "lo gastado contra lo que el nivel le deja a cada categoría", `<p class="hueco-g">⊘ ${esc(c.glosa)}</p>`);
  const n = notasDelTablero();
  const k = c.comparado;
  const sub = `lo gastado contra lo que el nivel ${esc(c.nivel)} le deja a cada categoría · ${esc(mesCorto(k.mes))}${k.tipo === "en-curso" ? ", en curso" : ", último mes cerrado"}`;

  const j = c.juez;
  // SIN pastilla (A2): el único veredicto con pastilla de la pantalla es el de la quincena. El del mes
  // se DICE con su ventana nombrada («en octubre te pasaste del tope»), en texto y con su glifo.
  const cara = CARAS_DE_LO_LIBRE[j.estado];
  const pill = cara ? `<span class="juez-palabra" data-estado="${esc(j.estado)}">${cara.glifo} ${esc(capital(veredictoDeLoLibre(j.estado, ventanaDeMes(k.mes))))}</span>`
    : `<span class="juez-palabra" data-estado="nose">? No hay con qué juzgar ${esc(ventanaDeMes(k.mes).replace(/^en /, ""))}</span>`;
  // Las barras son PROPORCIONES de dos montos: sin montos no se dibujan (su forma también es una cifra).
  const conBarra = (celdaA, pct) => montos && Number.isFinite(pct) && "centavos" in celdaA;
  const ancho = (pct) => Math.max(0, Math.min(100, pct));
  const ritmo = k.tipo === "en-curso" && Number.isFinite(j.ritmo_pct) ? `<b class="ritmo" style="left:${ancho(j.ritmo_pct)}%"></b>` : "";
  const barraJuez = conBarra(j.gastado, j.pct)
    ? `<div class="barra cat" role="img" aria-label="${esc(`${j.pct} % del tope del mes`)}"><i style="width:${ancho(j.pct)}%"></i>${ritmo}</div>` : "";
  const dia = t.mes.seguimiento?.dia;
  const juez = `<div class="juez" data-juez="libre-del-mes"><div class="juez-cab"><b>Lo libre del mes</b>${pill}</div>`
    + `<div class="juez-v">${celda(j.gastado, n)} <small>de ${celda(j.tope, n)}</small></div>${barraJuez}`
    + `<p class="apunte">Es el mismo ${esc(nombreDeCifra("tope-libre-mes"))}: no es otro número.${ritmo && dia ? ` La raya marca el ritmo del día ${esc(dia)}.` : ""}</p></div>`;
  // LOS AVISOS de los límites propios (pieza 2 del plan del presupuesto), bajo el juez y sin
  // pastilla: las categorías con límite que van cerca o pasadas, o que todas van dentro.
  const av = avisosDelTablero(c);
  const avisos = !av ? "" : av.avisos.length
    ? av.avisos.map((a) => `<p class="apunte" data-aviso-limite="${esc(a.estado)}">${lineaDeAviso(a, { montos })}</p>`).join("")
    : `<p class="apunte" data-aviso-limite="dentro">${esc(todosDentro(av.n))}</p>`;

  // LA FORMA DE BARRAS DEL MOCKUP DE PRESUPUESTO (PR 4 del plan de la comparación): nombre con la
  // cubeta debajo | pista con la barra del color de su cubeta y la RAYA de su referencia | «gastado
  // de $referencia» y cómo va. Una ESCALA común para las filas LIBRES (el mayor de
  // gastado/referencia): las barras se comparan entre sí. Lo que NO se recorta (necesario y deuda)
  // va en su plegable SIN barra, como el «Fuera del recorte» del mockup. SIN semáforo por categoría
  // mientras no haya límite propio (recibo 0284): la dirección se DICE en palabras («arriba de su
  // referencia»), nunca en color. La palabra dentro/cerca/pasado es de las categorías con límite
  // propio (SPEC-tablero§4).
  const filasLibres = [...c.libres, c.sin_categoria];
  // Con límite propio juzgado, la fila se mide contra el límite que regía en el mes comparado: la
  // raya va en él, la escala lo incluye y la palabra sustituye a la dirección.
  const juezDe = (f) => (f.estado != null ? f.limite_del_mes ?? f.limite ?? null : null);
  const escala = Math.max(1, ...filasLibres.flatMap((f) => [f.gastado.centavos ?? 0, f.referencia.centavos ?? 0, juezDe(f)?.centavos ?? 0]));
  const dichoDe = (f) => (f.direccion === "encima" ? "arriba de su referencia" : f.cubeta === "sin-categoria" ? "en su referencia" : "dentro de su referencia");
  const renglon = (f, nota, { conPista = true } = {}) => {
    const juez = juezDe(f);
    const contra = juez ?? f.referencia;
    const dibuja = conPista && montos && (juez ? true : Number.isFinite(f.pct_de_referencia)) && "centavos" in f.gastado && f.gastado.centavos != null && contra.centavos != null;
    // La raya de la referencia se queda a 99 % cuando ES el tope de la escala: a 100 la mitad de su
    // trazo se la comería el `overflow:hidden` de la pista.
    const pista = dibuja
      ? `<div class="barra pista c-${esc(f.cubeta)}" role="img" aria-label="${esc(juez ? `${f.pct_del_limite ?? "—"} % de tu límite` : `${f.pct_de_referencia} % de su referencia`)}"><i style="width:${ancho((f.gastado.centavos / escala) * 100).toFixed(1)}%"></i><span class="ref" style="left:${Math.min(99, ancho((contra.centavos / escala) * 100)).toFixed(1)}%"></span></div>`
      : "";
    const dicho = juez ? palabraDeLimite(f.estado, montos ? f.pct_del_limite : null) : dibuja ? esc(dichoDe(f)) : "";
    return `<li data-categoria="${esc(f.categoria)}" data-cubeta="${esc(f.cubeta)}" class="hbarra${dibuja ? "" : " sin-pista"}">`
      + `<span class="n"><b title="${esc(f.categoria)}">${esc(nombreDeCategoria(f.categoria))}</b><small>${esc(nota)}${f.limite ? " · tu límite" : ""}</small></span>${pista}`
      + `<span class="v">${celda(f.gastado, n)} <span class="de">de ${celda(contra, n)}</span>${dicho ? `<small>${dicho}</small>` : ""}</span></li>`;
  };
  const notaDe = (f) => (f.cubeta === "mixto" ? `mixto · ${100 - f.pct_libre} % necesario` : CUBETAS_DE_CATEGORIA[f.cubeta] ?? f.cubeta);
  const sc = c.sin_categoria;
  const notaSc = `cuenta ${sc.cuenta_libre.pct} % como libre (${sc.cuenta_libre.fuente === "declarado" ? "declarado" : "por defecto"}) · nunca se reparte`;
  const lista = (filas, extra = "", ops = {}) => `<ul class="hbarras">${filas.map((f) => renglon(f, notaDe(f), ops)).join("")}${extra}</ul>`;
  const visibles = lista(c.libres.slice(0, RENGLONES_VISIBLES), renglon(sc, notaSc));
  const resto = c.libres.slice(RENGLONES_VISIBLES);
  const mas = resto.length ? `<details class="mas-cats"><summary>${esc(resto.length)} categoría(s) libre(s) más</summary>${lista(resto)}</details>` : "";
  const fijo = c.no_recorta.length ? `<details class="mas-cats"><summary>Lo que no se recorta: necesario y deuda</summary>${lista(c.no_recorta, "", { conPista: false })}</details>` : "";
  // La leyenda de la forma de barras: las cubetas LIBRES dibujadas y la raya de la referencia. Sin
  // montos no hay barras que descifrar: no hay leyenda.
  const COLOR_DE_CUBETA_DE_FILA = { necesario: COLORES.necesario, discrecional: COLORES.recortable, mixto: COLORES.mixto, "sin-categoria": COLORES.sin, deuda: COLORES.deuda };
  const dibujadas = new Set(filasLibres.map((f) => f.cubeta));
  const leyenda = montos
    ? `<div class="leyenda">${["necesario", "discrecional", "mixto", "sin-categoria", "deuda"].filter((b) => dibujadas.has(b))
      .map((b) => `<span class="ley"><i style="background:${COLOR_DE_CUBETA_DE_FILA[b]}"></i>${esc(capital(CUBETAS_DE_CATEGORIA[b]))}</span>`).join("")}<span class="ley"><i class="raya-ref"></i>su referencia${filasLibres.some(juezDe) ? " o tu límite" : ""}</span></div>`
    : "";

  const p = sc.proporcion;
  const pie = `<p class="apunte">${esc(nombreDeCategoria("sin-categoria"))}: ${esc(p.mes ?? "—")} % del gasto del mes · ${esc(p.ventana ?? "—")} % en la ventana. Lo gastado por categoría es un piso.</p>`
    + (p.difieren ? `<p class="apunte aviso">Las referencias se midieron con otra proporción sin categoría: compáralas con cuidado.</p>` : "")
    + (k.provisional ? `<p class="nota-g">PROVISIONAL · ${esc(k.n_provisional)} ${plural(k.n_provisional, "fila provisional", "filas provisionales")} (export de actividad o gasto anotado); las cuentas sin export llegan con su estado.</p>` : "")
    + (k.a_medio_ingerir ? `<p class="apunte aviso">${esc(mesCorto(k.mes))} viene a medio ingerir: lo gastado se queda corto.</p>` : "");
  // El COMANDO no va en pantalla (§3.6 del informe): va plegado, a un toque.
  // Con límites propios el tope ya es el ajustado (FC-Entry 057): las referencias son las propuestas y ya no suman ese tope.
  const deDondeExtra = t.camino.limites
    ? `<p class="apunte">Lo gastado por categoría sale de cómo categorizaste cada movimiento. La referencia es la propuesta de finco: tu promedio de los últimos meses recortado a tu nivel. Tu tope ya lleva la parte libre de lo que tus ${esc(t.camino.limites.n)} límite(s) propio(s) mueven frente a ella.</p>`
    : `<p class="apunte">Lo gastado por categoría sale de cómo categorizaste cada movimiento. La referencia es tu promedio de los últimos meses recortado a tu nivel: suman tu tope al centavo; no es otro presupuesto.</p>`;
  return panel("t-presupuesto", titulo, sub, `${juez}${avisos}${visibles}${mas}${fijo}${leyenda}${pie}${deDonde(n, deDondeExtra, cuentaDeCifra("tope-libre-mes", t.mes.tope, vinculos))}`);
}

// ── 6c · las metas de ahorro: las del libro (M3), o el ESTADO VACÍO con su puerta ─────────────

/** Cómo se dice el VEREDICTO de una meta (el de `progresoDeHorizonte`, sin redecidirlo). */
export const CARAS_DE_META = Object.freeze({
  "pide-aporte": { glifo: "◐", palabra: "pide aporte" },
  alcanzada: { glifo: "✓", palabra: "alcanzada" },
  "en-espera": { glifo: "⧗", palabra: "en espera" },
  "sin-plazo": { glifo: "○", palabra: "sin plazo" },
  vencida: { glifo: "✕", palabra: "vencida" },
  "sin-objetivo": { glifo: "?", palabra: "sin objetivo" },
  "sin-medida": { glifo: "⊘", palabra: "sin medida" },
  "no-activa": { glifo: "‖", palabra: "no activa" },
});

/** La cara de una meta: la de su veredicto; una que no está activa dice su estado. */
function caraDeMeta(x) {
  const cara = CARAS_DE_META[x.veredicto] ?? { glifo: "·", palabra: x.veredicto };
  return x.veredicto === "no-activa" && (x.estado === "pausada" || x.estado === "cerrada") ? { glifo: cara.glifo, palabra: x.estado } : cara;
}

/** `2027-03` → `mar 2027`; `2027-03-31` → `31 mar 2027`; lo demás, tal cual. */
const plazoCorto = (p) => (/^\d{4}-\d{2}$/.test(String(p ?? "")) ? mesCorto(p)
  : /^\d{4}-\d{2}-\d{2}$/.test(String(p ?? "")) ? `${fechaCorta(p)} ${String(p).slice(0, 4)}` : esc(p));

/**
 * Lo que dice `tras_deuda` (M5, D7 = a): cuándo la cubre el abono que se libera al quedar libre de
 * deudas, al nivel que se mira, o por qué no hay fecha. Vacío si la meta no espera a la deuda.
 */
function lineaTrasDeuda(td, n) {
  if (!td) return "";
  if (!td.fecha_estimada) return ` · ${esc(td.glosa)}`;
  const plazo = td.despues_del_plazo ? ", después de su plazo" : "";
  return ` · con lo de «${esc(nombreDeCifra("a-deudas-plan"))}» (${celda(td.abono, n)}, nivel ${esc(td.nivel)}) llega en <b>${mesCorto(td.fecha_estimada)}</b>${plazo}`;
}

/** La línea del veredicto, debajo de la meta: qué pide, o por qué no pide nada. */
function lineaDeMeta(x, n) {
  const td = x.tras_deuda ?? null;
  if (x.veredicto === "pide-aporte") return `pide ${celda(x.aportacion, n)} al mes hasta ${plazoCorto(x.plazo)}${lineaTrasDeuda(td, n)}`;
  if (x.veredicto === "en-espera" && esLibreDeDeudas(x.depende_de)) {
    return `empieza cuando quedes libre de deudas${td?.inicio ? ` (${mesCorto(td.inicio)})` : ""}${lineaTrasDeuda(td, n)}`;
  }
  if (x.veredicto === "en-espera") return `empieza cuando se alcance <b>${esc(x.depende_de)}</b>${td?.inicio ? ` (≈ ${mesCorto(td.inicio)})` : ""}${lineaTrasDeuda(td, n)}`;
  if (x.veredicto === "sin-plazo" && td) return `sin plazo declarado${lineaTrasDeuda(td, n)}`;
  if (x.veredicto === "sin-objetivo") return esc(x.objetivo.glosa);
  // `sin-medida`: el hueco del avance ya dice su razón en la cifra.
  if (x.veredicto === "sin-medida") return "";
  return esc(x.aportacion.glosa ?? "");
}

/** Lo que le falta a la cuenta de una meta para medir su avance, y dónde se completa (recibo 0313). */
function completarDeMeta(x, fichaEn) {
  const c = x.completar;
  if (!c) return "";
  const que = `La cuenta <b>${esc(c.etiqueta)}</b> no tiene «${esc(nombreDeCampo(c.entidad, c.campo))}»`;
  return fichaEn
    ? `<p class="apunte veredicto falta-dato">${que}: ${esc(COMPLETALO)}.</p>${botonCompletar(c, fichaEn)}`
    : `<p class="apunte veredicto falta-dato">${que}: ${esc(COMPLETALO_EN_LA_MAC)}.</p>`;
}

/** D-R3 enmienda D5: estos aportes ya redujeron el plan, no son otra exigencia encima. */
function lineaDelChoque(ch, n) {
  if (!ch) return "";
  const hasta = ch.libre_en ? ` hasta ${mesCorto(ch.libre_en)}` : "";
  return `<p class="choque" data-choque="si">Tus metas con fecha piden ${celda(ch.aportacion, n)} al mes. Sus apartados ya bajan el margen diario y el abono `
    + `(«${esc(nombreDeCifra("a-deudas-plan"))}»: ${celda(ch.a_deuda, n)}${hasta}, nivel ${esc(ch.nivel)}). Son reservas propuestas: tú decides apartarlas.</p>`;
}

/** La REFERENCIA del colchón del plan (D-C): lo que el plan cuenta hoy, y quién lo fija (D6: la meta `colchon` o la regla). */
function lineaDelColchon(c, n) {
  if (!c) return "";
  const meses = Number.isInteger(c.meses_previos) ? ` (${esc(c.meses_previos)} mes(es) de abono al nivel ${esc(c.nivel)})` : "";
  return `<p class="apunte" data-colchon="plan">El plan ya aparta un colchón: ${celda(c.previo, n)} antes de acelerar${meses}, y hasta ${celda(c.objetivo, n)} `
    + `en paralelo con el ${esc(c.paralelo_pct)} % del abono. `
    + (c.fuente === "meta" ? `Lo fija tu meta <b>${esc(c.meta)}</b>, y lo ya apartado en ella cuenta.</p>` : `Hoy lo fija la regla del plan, no una meta.</p>`);
}

export function seccionMetas(t, { montos = true, fichaEn = null, vinculos = null } = {}) {
  const m = t.metas;
  const sub = "objetivos y progreso";
  if (!m.leidas) return panel("t-metas", "Metas de ahorro", sub, `<p class="hueco-g">⊘ ${esc(m.glosa)}</p>`);
  const n = notasDelTablero();
  if (!m.lista.length) {
    // SIN COMANDO en pantalla (PR 5 del plan de la comparación): el estado vacío es el del diseño;
    // dónde se define la primera meta y la referencia del colchón van al plegable, a un toque.
    return panel("t-metas", "Metas de ahorro", sub, vacioDeDiseno("sin-metas", "Define tu primera meta de ahorro",
      "Aquí aparecerá su objetivo, su avance y lo que pide al mes.")
      + deDonde(n, `<p class="apunte">Tu primera meta se crea en la Mac, al final de «Tu registro», en «Para quien mantiene la app».</p>` + lineaDelColchon(m.colchon, n), cuentaDeCifra("colchon-previo", m.colchon?.previo, vinculos)));
  }
  const fila = (x) => {
    const cara = caraDeMeta(x);
    const conObjetivo = x.objetivo.estado !== "sin-dato";
    // La barra es una proporción de dos montos: sólo con los montos encendidos.
    const ancho = Number.isFinite(x.progreso_pct) ? Math.max(0, Math.min(100, x.progreso_pct)) : null;
    const barra = ancho != null && montos && "centavos" in x.avance
      ? `<div class="barra" role="img" aria-label="${esc(`${x.progreso_pct} % del objetivo`)}"><i style="width:${ancho}%"></i></div>` : "";
    const donde = x.medida === "cuenta" ? `en la cuenta ${esc(x.cuenta)}` : `${esc(x.n_movimientos ?? 0)} movimiento(s) categorizado(s)`;
    const plazo = x.plazo ? `plazo ${plazoCorto(x.plazo)}` : "sin plazo declarado";
    const linea = lineaDeMeta(x, n);
    return `<li data-meta="${esc(x.veredicto)}"${x.activa ? "" : ` class="no-activa"`}><span class="que"><b>${x.orden != null ? `${esc(x.orden)} · ` : ""}${esc(x.etiqueta)}</b> `
      + `<span class="tipo">${cara.glifo} ${esc(cara.palabra)}</span><small>${plazo} · ${donde}</small></span>`
      + (conObjetivo ? `<span class="monto">${celda(x.avance, n)}<small>de ${celda(x.objetivo, n)}</small></span>` : "")
      + barra + (linea ? `<p class="apunte veredicto">${linea}</p>` : "") + completarDeMeta(x, fichaEn) + `</li>`;
  };
  // En el orden de la página: las metas y su choque; la referencia del colchón va al plegable (PR 5).
  const filas = m.lista.map(fila).join("");
  const choque = lineaDelChoque(m.choque, n);
  return panel("t-metas", "Metas de ahorro", sub, `<ul class="lista metas">${filas}</ul>${choque}${deDonde(n, lineaDelColchon(m.colchon, n), cuentaDeCifra("colchon-previo", m.colchon?.previo, vinculos))}`);
}

/**
 * LAS METAS EN EL TELÉFONO (D2 = a): una línea por meta ACTIVA que la nombra (las pausadas y las
 * cerradas no van). Sin montos, sólo el nombre y la palabra del veredicto; con montos, además el %
 * y lo que pide al mes. El estado vacío no lleva comando (se define en la Mac).
 */
export function seccionMetasCompacta(t, { montos = false, h = 2 } = {}) {
  const m = t.metas;
  const sub = "una línea por meta";
  if (!m.leidas) return panel("t-metas", "Metas de ahorro", sub, `<p class="hueco-g">⊘ ${esc(m.glosa)}</p>`, { h });
  const activas = m.lista.filter((x) => x.activa);
  if (!activas.length) {
    const que = m.lista.length ? "Ninguna meta activa" : "Todavía no hay metas de ahorro";
    return panel("t-metas", "Metas de ahorro", sub, vacioDeDiseno("sin-metas", que, "Se definen en la Mac."), { h });
  }
  const linea = (x) => {
    const cara = caraDeMeta(x);
    const pct = montos && Number.isFinite(x.progreso_pct) ? ` · ${esc(x.progreso_pct)} %` : "";
    const pide = montos && x.veredicto === "pide-aporte" ? ` · pide ${celda(x.aportacion, null, { formato: "redondo" })}/mes` : "";
    const falta = x.completar ? `<small class="falta-dato">la cuenta ${esc(x.completar.etiqueta)} no tiene «${esc(nombreDeCampo(x.completar.entidad, x.completar.campo))}»: ${esc(COMPLETALO_EN_LA_MAC)}</small>` : "";
    return `<li data-meta="${esc(x.veredicto)}"><b>${esc(x.etiqueta)}</b> <span class="tipo">${cara.glifo} ${esc(cara.palabra)}</span>${pct}${pide}${falta}</li>`;
  };
  return panel("t-metas", "Metas de ahorro", sub, `<ul class="metas-tel">${activas.map(linea).join("")}</ul>`, { h });
}

// ── 6d · los avisos de tus límites en el teléfono (FC-Entry 058) ─────────────────────────────

/** Cuántas categorías con aviso nombra la portada antes de «y N más». */
export const AVISOS_VISIBLES = 3;

/**
 * LOS AVISOS DE TUS LÍMITES EN EL TELÉFONO (FC-Entry 058): las categorías con límite propio que van
 * cerca o pasadas en el mes comparado, hasta `AVISOS_VISIBLES` y «y N más», o «Todas dentro de su
 * límite». Cuáles avisan, en qué orden y con qué glifo y palabra lo dice `avisos-de-limite.mjs`, el
 * módulo de los avisos de la Mac: la misma categoría no se nombra distinto en las dos superficies.
 * Sin límites propios no hay panel: la portada queda byte a byte la de antes, y por eso la lista viste
 * las clases de la de metas (una regla nueva de estilo cambiaría la hoja de toda página). Sin
 * comercios: la fila sólo trae su categoría. El % y los montos van sólo con `montos`: son la
 * proporción de dos montos. Los límites se cambian en la Mac.
 */
export function seccionLimitesCompacta(t, { montos = false, h = 2 } = {}) {
  const c = t.categorias;
  const titulo = "Tus límites";
  // Con el desglose negado no hay filas que leer: sólo si hay límites que rigen hoy se dice por qué.
  if (c.motivo) return t.camino.limites ? panel("t-limites", titulo, "se cambian en la Mac", `<p class="hueco-g">⊘ ${esc(c.glosa)}</p>`, { h }) : "";
  const conLimite = [...c.libres, ...c.no_recorta].filter((f) => "estado" in f);
  if (!conLimite.length) return "";
  const k = c.comparado;
  // A medio ingerir, lo gastado se queda corto: «Todas dentro» todavía no es definitivo.
  const sub = `${esc(mesCorto(k.mes))}${k.tipo === "en-curso" ? ", en curso" : ", último mes cerrado"}${k.provisional ? ", provisional" : ""}${k.a_medio_ingerir ? ", a medio ingerir" : ""} · se cambian en la Mac`;
  const av = avisosDelComparado(c);
  const juzgadas = av?.n ?? 0;
  const avisos = av?.avisos ?? [];
  // El aviso trae centavos; la portada dibuja las celdas de su fila (con su hueco si falta el dato).
  const fila = new Map(conLimite.map((f) => [f.categoria, f]));
  const linea = (a) => {
    const f = fila.get(a.categoria);
    const { glifo, palabra } = PALABRAS_DE_LIMITE[a.estado];
    const pct = montos && Number.isFinite(a.pct) ? ` · ${esc(a.pct)} %` : "";
    const de = montos ? ` · ${celda(f.gastado, null, { formato: "redondo" })} de ${celda(f.limite_del_mes ?? f.limite, null, { formato: "redondo", marca: false })}` : "";
    return `<li data-limite="${esc(a.estado)}" data-categoria="${esc(a.categoria)}"><b>${esc(nombreDeCategoria(a.categoria))}</b> <span class="tipo">${glifo} ${esc(palabra)}</span>${pct}${de}</li>`;
  };
  const resto = avisos.length - AVISOS_VISIBLES;
  const cuerpo = avisos.length
    ? `<ul class="metas-tel">${avisos.slice(0, AVISOS_VISIBLES).map(linea).join("")}${resto > 0 ? `<li data-limite="mas">y ${esc(resto)} más</li>` : ""}</ul>`
    // Un límite puesto después del mes comparado todavía no juzga ese mes: «todas» son sólo las que regían.
    : juzgadas ? `<p class="apunte" data-limite="todas-dentro">${PALABRAS_DE_LIMITE.dentro.glifo} Todas ${juzgadas < conLimite.length ? `las que regían ${esc(ventanaDeMes(k.mes))}, ` : ""}dentro de su límite</p>`
      : `<p class="nota-g">? Ninguno de tus límites regía ${esc(ventanaDeMes(k.mes))}: todavía no hay con qué juzgarlos.</p>`;
  return panel("t-limites", titulo, sub, cuerpo, { h });
}

export { seccionEspera };

// ── las páginas ────────────────────────────────────────────────────────────────────────────

/**
 * Los bloques del tablero completo (la app local), de lo urgente a lo lejano: Hoy · Nivel de ajuste ·
 * Este mes · A futuro. La cabeza de la página (`cabezaDelTablero`) lleva sólo la ceja del mes: el
 * selector de nivel va tras Hoy (`bloqueNivel`), plegado en el teléfono, para que la primera pantalla
 * diga lo libre del día, el próximo pago y a lo sumo un aviso.
 * `hrefNivel(n)` arma los enlaces de nivel del camino, `fichaEn` es la ruta de la ficha a la que
 * lleva cada «Completar», `registroEn` la de «Tu registro» (a donde lleva el renglón de los pagos
 * sin fecha) y `enlaces` las rutas de los chips de alertas (la vista no sabe de rutas).
 */
export function seccionesDelTablero(t, { hrefNivel, montos = true, fichaEn = null, registroEn = null, enlaces = {}, vinculos = null, fijarEn = null, reemplazos = {}, antes = "" } = {}) {
  const m = montos ? t : proyectarSinMontos(t);
  // `reemplazos`: a section whose data has not arrived is replaced by the line that says what it waits for (the guided
  // start). It is a thunk table so a replaced section is never composed; `antes` is the panel drawn above them.
  const bloques = {
    hoy: () => bloque("hoy", "Hoy", "disponible, próximos pagos y alertas",
      par(seccionHoy(m, notasDelTablero(), { vinculos, overview: true }), seccionProximos(m, notasDelTablero(), { fichaEn, registroEn, vinculos })) + seccionEspera(m, { enlaces }) + seccionHermanos(m, notasDelTablero())),
    nivel: () => bloqueNivel(m, hrefNivel, fijarEn),
    mes: () => bloquePlegable("mes", "Este mes", "ingresos y gastos, presupuesto por categoría y ritmo de gasto",
      par(seccionIngresoGasto(m, { montos, vinculos }), seccionPresupuesto(m, { montos, vinculos })) + seccionMes(m, { montos, ancho: 960, alto: 220 })),
    futuro: () => bloquePlegable("futuro", "A futuro", "deudas, estrategia y proyección de liquidación",
      par(seccionDeuda(m, { montos, vinculos }), seccionCamino(m, hrefNivel, { montos, vinculos })) + seccionMetas(m, { montos, fichaEn, vinculos })),
  };
  const lista = Object.entries(bloques).map(([id, componer]) => reemplazos[id] ?? componer());
  return antes ? [antes, ...lista] : lista;
}

/**
 * La CABEZA del tablero de la app: la ceja del mes y su ventana sobre el título. El selector de nivel
 * ya no va en la cabeza (recibo 0449: en el teléfono se comía la primera pantalla): baja a su
 * propio bloque, tras «Hoy» (`bloqueNivel`). La dibuja la cabeza del kit (`pagina({ ceja })`).
 */
export function cabezaDelTablero(t) {
  return { ceja: cejaDelTablero(t) };
}

/**
 * El selector de nivel, DEBAJO de lo de hoy: mirar otro nivel cambia las cifras de todo el tablero,
 * pero no es lo primero que se necesita. Plegado en el teléfono (el resumen dice qué nivel se mira).
 */
function bloqueNivel(t, hrefNivel, fijarEn) {
  const n = t.nivel;
  return `<details class="franja plegable-bloque bloque-nivel" data-bloque="nivel">`
    + `<summary class="bloque-cab"><h2 id="b-nivel">Nivel de ajuste</h2><span>mirando: ${esc(n.elegido)}</span></summary>${selectorDeNivel(t, hrefNivel, { fijarEn })}</details>`;
}

/** El tablero COMPLETO envuelto en su contenedor (sus tokens de color viven en `.tablero`). */
export function tableroCompleto(t, opciones = {}) {
  return `<div class="tablero">${seccionesDelTablero(t, opciones).join("\n")}</div>`;
}

/**
 * La versión COMPACTA del teléfono (`Telefono.dc.html`): la tarjeta de hoy, los próximos días, el
 * gasto libre del mes, los avisos de tus límites (FC-Entry 058), las alertas en chips y, al final,
 * una línea por meta activa (D2 = a), al nivel que se mira. Desde el PR 6 (D2, recibo 0362) la ceja «Tablero · nivel …» ya no va acá: la
 * puerta ABRE en esta página y la cabeza es la del diseño —ceja del mes, título y el SELECTOR de
 * nivel (`paginaTableroTelefono`, `pagos-app.mjs`)—, así que la línea repetía al selector. Sin
 * `montos` no recibe ni un `centavos`.
 */
export function tableroCompacto(t, { montos = false } = {}) {
  const m = montos ? t : proyectarSinMontos(t);
  return `<div class="tablero compacto" id="tablero" data-tablero="compacto">`
    + `${seccionHoy(m, notasDelTablero(), { derivacion: false, plegable: false })}${seccionProximos(m, notasDelTablero(), { h: 2, plegable: false })}${seccionMes(m, { montos, h: 2 })}${seccionLimitesCompacta(m, { montos, h: 2 })}${seccionEspera(m, { compacto: true, h: 2 })}${seccionHermanos(m, notasDelTablero(), { h: 2 })}`
    + `${seccionMetasCompacta(m, { montos, h: 2 })}</div>`;
}
