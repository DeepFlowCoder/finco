// app-local/pantallas/marco — el MARCO común de las pantallas de la app local. Vista PURA.
//
// THE VIEW DOES NOT JUDGE (SPEC-app-local§5, the rule of `SPEC-tablero§14-D`): it imports page
// code, the contract and pure wording such as `nombres-del-hogar.mjs` (how an id is SAID) and
// `pesos.mjs` (how an amount is written). Never `categorizacion-*`, `verificacion`, `ledger` or
// `node:fs` (a syntax test asserts it per module). It takes an `estado` already validated and
// returns HTML; what is not in the state is neither drawn nor invented.
//
// SIN JAVASCRIPT y SIN NADA DE AFUERA (D6, `pagina-local`): ni `<script>`, ni `<link>`, ni `src=`,
// ni `url(`, ni `://`. DOS EXCEPCIONES, nombradas y únicas: el `<img src="/recorte?…">` de P2 (D4,
// SPEC-app-local§6.5, `pantallas/corregir.mjs`) y el `<script src="/gasto.js" defer>` de «Tu gasto»
// (D-GASTO 2026-11-11, `pantallas/gasto.mjs` + `app-local/gasto-cliente.mjs`; ambos servidos por este
// mismo origen). Elegir es un `<button>` de un `<form>`, plegar es un `<details>`. La única
// hoja es la de `pagina-local` más lo de este modo, que va en el MISMO `<style>`.
//
// LOS MONTOS SE DIBUJAN (D2): la pantalla de la app es la del capitán —la frontera de `/dev/tty`—
// y reconocer una transferencia por su importe y su hora es la razón de ser de estas colas. La
// cookie de sesión (el portero) es lo que hace que sólo esa pantalla los reciba.

import { esc, envolver, REFERENTE_DE_PORTERO, CSS_GRAFICAS, CSS_TABLERO, CSS_KIT, cabezaDePagina, tabs, declararTokens, pesosRedondos } from "../../pagina-local.mjs";
import { RUTAS, glifoDeHueco } from "../contrato.mjs";
import { compararVersiones } from "../../version.mjs";
import { MARCA_DE_MONTOS } from "../montos-ocultos.mjs";
import { ETIQUETAS_DE_APP, QUE_ES_EL_HOGAR } from "../../identidad-instalable.mjs";
import { nombreDeCategoria, nombreDeFiltro, nombreDeOrigen, idDeOrigen, fechaCorta } from "../../nombres-del-hogar.mjs";
import { fechaLarga } from "../../fecha-palabras.mjs";
import { pesos } from "../../pesos.mjs";
import { normalizarEtiqueta } from "../../identidad-entidad.mjs";
import { icon as iconoDelCfo, ICON_CSS } from "./cfo-mark.mjs";

/** La palabra que acompaña a cada glifo: el nombre de la clase es de la máquina y no llega a la pantalla. */
const ROTULO_DE_GLIFO = Object.freeze({ "⚠": "Falta tu sí", "✗": "No se pudo", "↻": "Cambió mientras mirabas", "·": "No hace falta nada" });

/** Glifo y palabra de una clase de hueco, para su renglón. */
export function rotuloDeHueco(clase) {
  const g = glifoDeHueco(clase);
  return `${g} ${ROTULO_DE_GLIFO[g]}`;
}

// Para lo que sólo admite texto (un `<option>`): el MISMO nombre, del mismo módulo.
export { nombreDeCategoria };
// El peso redondo es de `pagina-local` (lo usa también el tablero); acá se reexporta para las
// pantallas que ya lo importan de este marco.
export { pesosRedondos };
// The same for the exact amount, from the one money formatter (`pesos.mjs`).
export { pesos };

// Lo propio del modo. El Mac manda el ancho: hasta 1100 px y DOS columnas desde 900 px (la pregunta
// a la izquierda, la simulación a la derecha); por debajo, una. Las tablas anchas scrollean DENTRO
// de su contenedor (`.tabla`), nunca el `body`, y `.grid>*{min-width:0}` es el desborde que el
// prototipo midió y arregló. Por debajo de 900 px la SIMULACIÓN va primero (`.con-sim>.derecha`):
// tocar una categoría recarga la página arriba, y el efecto no puede quedar debajo de 25 botones.
//
// The app and dashboard use one palette. Alias the standalone form's variables here rather
// than importing the app theme into the standalone pages that share that form.
export const CSS_APP_LOCAL = `
${declararTokens(":root", { familias: true, extra: "--papel:var(--t-bg);--caja:var(--t-sup);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--acento:var(--t-acento);--alarma:var(--t-mal)" })}
body{font-family:var(--t-cuerpo);font-size:var(--t-md);font-variant-numeric:tabular-nums;line-height:1.5}
.pap-aviso{padding:12px 16px;border:1px solid var(--t-ojo);border-radius:10px;background:var(--t-bg)}
small,.ob,.bloque h3,.pie{font-size:var(--t-xs)}
.intro,.ayuda,.recuerdo ul,.rtit{font-size:var(--t-sm)}
.nota,.preg{font-size:var(--t-md)}
input[type=text],input[type=number],input[type=date],input[type=month],select{min-height:var(--ctl);padding:var(--sp-2) var(--sp-3);border-color:var(--t-linea-fuerte);border-radius:var(--r-2)}
input[type=date],input[type=month],input[type=number],input[inputmode=decimal],input[inputmode=numeric],time{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
main{max-width:1100px}
h1{font-family:var(--t-display);font-size:1.625rem;font-weight:600;line-height:1.15;letter-spacing:-.01em;margin:2px 0 var(--sp-1);text-wrap:balance}
h2,h3{font-family:var(--t-display);font-size:var(--t-lg);font-weight:600;text-wrap:balance}
main>h2{font-size:var(--t-lg);line-height:1.3;margin:var(--sp-5) 0 var(--sp-3)}
.sub{font-size:var(--t-sm)}
code{font-family:var(--t-mono);font-size:var(--t-xs);overflow-wrap:anywhere}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
button{font-family:var(--t-cuerpo);font-size:var(--t-sm);min-height:var(--ctl);min-width:var(--ctl);padding:var(--sp-2) var(--sp-4);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);background:var(--caja);color:var(--tinta)}
button:hover{border-color:var(--acento)}
button.otra{background:var(--caja);color:var(--tinta);border:1px solid var(--t-linea-fuerte)}
/* The approved top bar bleeds through the page padding. Its active destination keeps the
   tinted pill; only the secondary view selectors use underlined tabs. */
/* ZONAS SEGURAS (app en pantalla completa): la barra respeta la muesca de arriba y los bordes de
   lado; el body toma el mismo relleno para que la barra siga sangrando hasta el borde. Sin zona
   segura env() vale 0 y todo mide lo de siempre. */
body{padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right))}
.cabeza{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:var(--sp-1);min-height:calc(56px + env(safe-area-inset-top));margin:-16px calc(-1*max(16px,env(safe-area-inset-right))) 16px calc(-1*max(16px,env(safe-area-inset-left)));padding:env(safe-area-inset-top) max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));background:var(--caja);border-bottom:1px solid var(--linea)}
/* How tall the sticky bar stands, for whatever must stop below it (the row a link opens, such as /pagos#…). CSS cannot
   read an element's height, so this adds up the bar's own sizes: one row is its 56 px minimum; with the identity row
   (.cara) the bar wraps into the first row (--ctl), its gap (--sp-1), the identity row (--ctl) and two 1 px borders.
   The sum holds because the identity row never wraps (see .cara below) and, in the Mac window up to 760 px, a grid keeps
   the first row from wrapping too. The Mac window adds a line for the sections from 761 to 1000 px and one for its update
   control at 480 px and below, and sums again in those media queries, further down. */
:root{--alto-cabeza:calc(56px + env(safe-area-inset-top))}
:root:has(.cabeza .cara){--alto-cabeza:calc(2*var(--ctl) + var(--sp-1) + 2px + env(safe-area-inset-top))}
.cabeza .marca{min-width:var(--ctl);font-family:var(--t-display);font-weight:700;font-size:var(--t-md);margin-right:var(--sp-4);color:var(--tinta);text-decoration:none;display:inline-flex;align-items:center;min-height:var(--ctl);white-space:nowrap}
.cabeza nav{display:flex;gap:var(--sp-1);flex:1;min-width:0}
/* The household's name is an item of its own beside «finco», so the window's grids at 760 px and below give it a column
   of its own. Without the name (the phone, a bare dispatch) nothing is there for the layout. The name gives way first
   («…»), never below a 44 px target, and a long one never pushes the destinations over the controls. */
.cabeza:has(.hogar-cabeza) .marca{margin-right:var(--sp-1)}
.cabeza a.hogar-cabeza{display:inline-block;flex:0 10 auto;margin-right:var(--sp-4);min-width:var(--ctl);min-height:var(--ctl);line-height:var(--ctl);padding:0 var(--sp-2);border-radius:var(--r-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--t-xs);font-weight:600;color:var(--suave);text-decoration:none}
.cabeza a.hogar-cabeza:hover{background:var(--papel);color:var(--tinta)}
/* With the name and the sections in the row, the sections, the version and its button keep their width and the name alone
   is cut short. Below 1440 px the sections drop their icons and the version its date, as every window's bar does from
   1150 px down, so a 1280 or 1200 px window shows the name whole. At 760 px and below the sections are gone and the
   version and the button give way as they do without the name. */
@media (min-width:761px){.cabeza:has(.hogar-cabeza) nav{flex:1 0 auto}.cabeza:has(.hogar-cabeza)>a.version,.cabeza:has(.hogar-cabeza)>a.actualizar{flex-shrink:0}}
@media (max-width:1439px){.cabeza:has(.hogar-cabeza) .v-mas,.cabeza:has(.hogar-cabeza) a.destino svg{display:none}.cabeza a.hogar-cabeza{margin-right:var(--sp-2)}}
/* In the window the name counts 44 px in a wrapping row's line breaks, as the version and the control do (zero basis,
   below), so a long name never breaks the bar's first line; it takes its whole width once they have theirs. */
html[data-ventana] .cabeza>a.hogar-cabeza{flex:1 1 0;max-width:max-content}
html[data-ventana] .cabeza:has(>a.hogar-cabeza)>a.version,html[data-ventana] .cabeza:has(>a.hogar-cabeza)>a.actualizar{flex-grow:1000}
.cabeza a.destino{display:inline-flex;align-items:center;gap:var(--sp-2);min-height:var(--ctl);padding:0 var(--sp-3);border-radius:var(--r-2);text-decoration:none;color:var(--suave);font-weight:600;font-size:var(--t-sm);white-space:nowrap}
.cabeza a.destino svg{width:17px;height:17px;flex:none}
.cabeza a.destino:hover{background:var(--papel);color:var(--tinta)}
.cabeza a.destino[aria-current="page"]{color:var(--t-acento-texto);background:var(--t-acento-suave)}
.cabeza form{margin:0 0 0 auto}
.cabeza button{width:auto;min-height:var(--ctl);padding:0 var(--sp-3);margin:0;font-size:var(--t-xs);font-weight:600;border:0;border-radius:var(--r-2);background:none;color:var(--suave);white-space:nowrap}
.cabeza button:hover{background:var(--papel);color:var(--tinta)}
/* «Ocultar montos» and «apagar la app» share one box, so the bar keeps the four items its grids below count. Without the
   control (a phone, a window with no place to keep the mode) the box draws nothing and «apagar la app» stands as before.
   The box never narrows below its two buttons: a flex row or a grid column that squeezes it draws «apagar la app» over
   what stands to its left. */
.cabeza .cabeza-fin{display:contents}
.cabeza .cabeza-fin:has(>form.montos){display:flex;flex-shrink:0;align-items:center;margin-left:auto}
.cabeza .cabeza-fin:has(>form.montos) form{margin:0}
/* The window's bar has room for the eye and not for its words: beside four destinations, the version and «Buscar versión
   nueva» it keeps 58 px at 761 px in Helvetica's widths, and the words take about 110 more (measured from 320 to 1300 px).
   The words stay the button's name for a screen reader, and its tooltip says what pressing it does. */
.cabeza form.montos button{display:inline-flex;align-items:center;justify-content:center;min-width:var(--ctl);padding:0 var(--sp-2)}
.cabeza form.montos svg{width:17px;height:17px;flex:none}
.cabeza form.montos button>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.cabeza form.montos button[data-oculto]{color:var(--t-acento-texto);background:var(--t-acento-suave)}
/* Where the row still runs short (the wide fallback font of a system without Helvetica Neue), the version and «Buscar
   versión nueva» give way («…»), never below a control's 44 px, and the destinations keep their width: a navigation that
   shrinks draws its destinations over «apagar la app». The window holds to this with or without «Ocultar montos». The
   zero basis also keeps the two out of a wrapping row's line breaks: the line counts them at 44 px, so the window's
   wrapping bar from 761 to 1000 px (below) never breaks its first row. */
.cabeza:has(form.montos) nav,html[data-ventana] .cabeza nav{flex:none}
.cabeza:has(form.montos)>a.version,.cabeza:has(form.montos)>a.actualizar,html[data-ventana] .cabeza>a.version,html[data-ventana] .cabeza>a.actualizar{flex:1 1 0;max-width:max-content;min-width:var(--ctl)}
@media (max-width:1000px){.cabeza a.destino{padding:0 var(--sp-2);font-size:var(--t-xs)}.cabeza .marca{margin-right:var(--sp-2)}}
@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}.cabeza a.destino,.cabeza button,.a-tarjetas{transition:background .18s ease,color .18s ease}}${ICON_CSS}
.colas a,.caja>h2>a:only-child,main>p>a:only-child,a.k-action{display:inline-flex;align-items:center;min-height:var(--ctl)}
a.k-action{max-width:100%}
/* V4: the installed version, in the bar, in soft ink (as the destinations not in use). Its date shows from 1150 px;
   narrower the number stays, and the date is read in «Novedades». From 761 to 949 px a browser's bar hides the chip,
   since the sections no longer fit beside it (receipt 0395); the Mac window keeps it there, with the sections on a line
   of their own (below). On the phone it comes back, with 44 px between the brand and the version: a ⊘ drops its word
   and a long number is cut short (…). */
.cabeza a.version{display:inline-flex;align-items:center;min-height:var(--ctl);min-width:var(--ctl);font-size:var(--t-xs);padding:0 var(--sp-2);color:var(--suave);font-weight:600;text-decoration:none;white-space:nowrap}
.cabeza a.version>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.cabeza a.version:hover{color:var(--tinta)}
/* El control de actualizar: 24 px visibles (fondo verde suave, texto de 13 px, flecha de 14 px) y un blanco de 44 px de alto
   con un ::after transparente, para que el relleno no crezca. El alto cede al texto ampliado (min-height, rem). */
.cabeza a.actualizar{position:relative;display:none;min-width:0;align-items:center;gap:6px;min-height:24px;margin:0 var(--sp-2);padding:0 var(--sp-2);border-radius:var(--r-2);font-size:max(13px,.8125rem);font-weight:600;line-height:1.2;white-space:nowrap;text-decoration:none;color:var(--t-acento-texto);background:var(--t-acento-suave)}
/* Sólo la ventana de la Mac atiende los enlaces de la ventana: ella marca sus páginas con data-ventana (script de usuario de WKWebView); en un navegador o en el teléfono el enlace estaría muerto. */
html[data-ventana] .cabeza a.actualizar{display:inline-flex}
.cabeza a.actualizar::after{content:"";position:absolute;inset:-10px -4px}
.cabeza a.actualizar.buscar{color:var(--suave);background:none}
.cabeza a.actualizar.buscar:hover{color:var(--tinta);background:var(--papel)}
.cabeza a.actualizar svg{flex:none}
.cabeza a.actualizar span{overflow:hidden;text-overflow:ellipsis}
@media (max-width:1149px){.cabeza .v-mas{display:none}}
@media (max-width:1000px){.cabeza a.version{padding:0 var(--sp-1)}}
@media (min-width:761px) and (max-width:949px){.cabeza a.version{display:none}}
@media (max-width:760px){.cabeza .v-ancho{display:none}}
/* The window's row holds «finco», the version, the update control, five sections, «Ocultar montos» and «apagar la app».
   In Helvetica's widths (measured with Arial's metrics, which match them) it takes about 1200 px with the sections'
   icons and the version's date, 1070 px without the date, 950 px without the icons as well; the wide fallback font
   takes about 11% more. So below 1150 px the icons go (the names stay), and from 761 to 1000 px the sections take a
   line of their own under the rest, where all five fit whole down to 761 px even in the fallback font, and the version
   comes back beside «finco» (hidden there in a browser's bar). The bar then stands two lines of 44 px and --alto-cabeza
   adds them up; the first line never breaks, since the version and the control count 44 px each in its line breaks (see
   above). A bar with no sections (a shared book's) keeps one row. */
@media (min-width:761px) and (max-width:1149px){html[data-ventana] .cabeza a.destino svg{display:none}}
@media (min-width:761px) and (max-width:1000px){
html[data-ventana] .cabeza:has(a.destino){flex-wrap:wrap;row-gap:0;padding-bottom:var(--sp-1)}
html[data-ventana] .cabeza nav:has(a.destino){order:4;flex-basis:100%}
html[data-ventana] .cabeza a.destino{padding:0 var(--sp-3);font-size:var(--t-sm)}
html[data-ventana] .cabeza a.version{display:inline-flex}
:root[data-ventana]:has(.cabeza a.destino){--alto-cabeza:calc(2*var(--ctl) + var(--sp-1) + 1px + env(safe-area-inset-top))}
:root[data-ventana]:has(.cabeza a.destino):has(.cabeza .cara){--alto-cabeza:calc(3*var(--ctl) + var(--sp-1) + 2px + env(safe-area-inset-top))}
}
/* From 480 px down the first row takes two lines of 44 px: «finco», the version and «apagar la app» on the first, the
   control alone on the second. A grid places them, not a wrapping row: a wrapping row breaks where the words' widths say
   (one, two or three lines, 24 or 44 px tall), and --alto-cabeza can only add up heights it knows. When the first line
   runs short the version gives way («…»), as on the phone. The control's left edge lines up with «finco». */
@media (max-width:480px){
html[data-ventana] .cabeza{flex-wrap:wrap;row-gap:0;padding-bottom:var(--sp-1)}
html[data-ventana] .cabeza:has(>a.actualizar){display:grid;grid-template-columns:auto minmax(var(--ctl),max-content) minmax(0,1fr) auto;grid-auto-rows:minmax(var(--ctl),auto)}
html[data-ventana] .cabeza>a.actualizar{grid-row:2;grid-column:1/-1;justify-self:start;max-width:100%;margin-left:0}
/* With the household's name, the first line has no room for the version as well: in the wide fallback font «apagar la
   app» ran 17 px past a 320 px window. So the first line holds «finco», the name and the bar's end, and the version joins
   its control on the second, in the same two lines. Here a wrapping row keeps its breaks: a box of the full width
   (::after) breaks the line, and whatever may give way counts 44 px in the line (zero basis). The name and the control
   take the room first, up to their whole width; the version gives way («…»). */
html[data-ventana] .cabeza:has(>a.actualizar):has(>a.hogar-cabeza){display:flex}
html[data-ventana] .cabeza:has(>a.actualizar):has(>a.hogar-cabeza)::after{content:"";order:2;flex-basis:100%}
html[data-ventana] .cabeza:has(>a.actualizar)>a.hogar-cabeza{flex:1000 1 0;max-width:max-content}
html[data-ventana] .cabeza:has(>a.hogar-cabeza)>a.version{order:3;flex:1 1 0;max-width:max-content}
html[data-ventana] .cabeza:has(>a.hogar-cabeza)>a.actualizar{order:3;flex:1000 1 0;max-width:max-content;min-width:var(--ctl);margin-left:var(--sp-2)}
html[data-ventana] .cabeza .cara{grid-column:1/-1}
:root[data-ventana]:has(.cabeza>a.actualizar){--alto-cabeza:calc(2*var(--ctl) + var(--sp-1) + 1px + env(safe-area-inset-top))}
:root[data-ventana]:has(.cabeza>a.actualizar):has(.cabeza .cara){--alto-cabeza:calc(3*var(--ctl) + var(--sp-1) + 2px + env(safe-area-inset-top))}
}
/* From 481 to 760 px the identity row makes the bar a wrapping row, where a long version such as «⊘ editado sin versión»
   beside the control and «apagar la app» would break the first row onto a line --alto-cabeza does not count (up to about
   520 px in Helvetica's widths, 575 px in the wide fallback font). A grid keeps the first row on one line: the version
   and the control give way («…»), as does the household's name, none below a control's 44 px. Above 760 px the first
   row fits: up to 1000 px the sections leave it for a line of their own (above). */
@media (min-width:481px) and (max-width:760px){
html[data-ventana] .cabeza:has(>a.actualizar):has(.cara){display:grid;grid-template-columns:auto repeat(2,minmax(var(--ctl),max-content)) minmax(0,1fr) auto;grid-auto-rows:minmax(var(--ctl),auto)}
html[data-ventana] .cabeza:has(>a.actualizar):has(.cara):has(>a.hogar-cabeza){grid-template-columns:auto repeat(3,minmax(var(--ctl),max-content)) minmax(0,1fr) auto}
html[data-ventana] .cabeza .cara{grid-column:1/-1}
}
/* THE HOUSEHOLD'S FACE (P3, SPEC-app-local§hogar H13): «Estás como: <nombre> · Novedades · Salir». Only the --hogar
   mode puts it in (hogar-pantalla.mjs), and --app after «¿Quién eres?» («· Cambiar», receipt 0396). It takes its OWN
   row of the bar, right-aligned: beside the five destinations it did not fit at 1100 px without overlapping (measured
   with five, before FIC-48). The row never wraps, so «Salir» never drops alone to another line and the bar keeps the height --alto-cabeza adds up:
   when the room runs out the name gives way, first to a second line inside the 44 px row (two lines of 13 px text
   stand 39 px), then to «…». On the phone the dots go and the gaps narrow, so «Estás como: Pareja sintética ·
   Novedades · Salir» fits one line at 390 px even in the wide fallback font (DejaVu Sans) a system without Helvetica
   Neue draws. */
.cabeza:has(.cara){flex-wrap:wrap}
.cabeza .cara{order:5;flex-basis:100%;display:flex;align-items:center;justify-content:flex-end;gap:0 var(--sp-2);min-width:0;font-size:var(--t-xs);color:var(--suave);border-top:1px solid var(--linea)}
.cabeza .cara>span:first-child{min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.cabeza .cara b{color:var(--tinta);font-weight:600;overflow-wrap:anywhere}
.cabeza .cara a{flex:none;display:inline-flex;align-items:center;min-height:var(--ctl);padding:0 var(--sp-1);font-weight:600}
.cabeza .cara form{flex:none;margin:0}
.cara-aviso{border-left:3px solid var(--acento);padding:var(--sp-2) var(--sp-4);background:var(--caja);border-radius:0 var(--r-2) var(--r-2) 0;font-size:var(--t-sm);margin:0 0 var(--sp-4)}
@media (max-width:760px){
.cabeza a.destino{display:none}
.cabeza .cara>span[aria-hidden]{display:none}
.cabeza .cara button{padding:0 var(--sp-2)}
main{padding-bottom:calc(var(--sp-5) + env(safe-area-inset-bottom))}
}
/* The way back to the phone's only door: a 44 px target above the page header, in accent text. */
.a-tarjetas{display:inline-flex;align-items:center;min-height:var(--ctl);font-weight:600;font-size:var(--t-sm);color:var(--t-acento-texto);text-decoration:none}
.grid{display:grid;grid-template-columns:1fr;gap:var(--sp-5)}
@media (min-width:900px){.grid{grid-template-columns:3fr 2fr}}
.grid>*{min-width:0}
@media (max-width:899px){.grid.con-sim>.derecha{order:-1}}
.caja{border:1px solid var(--linea);border-radius:var(--r-3);background:var(--caja);box-shadow:none;padding:var(--sp-5);margin:0 0 var(--sp-5);min-width:0;overflow-wrap:anywhere}
.caja h2{font-size:var(--t-lg);line-height:1.3;margin:0 0 var(--sp-2)}
.meta{color:var(--suave);font-size:var(--t-xs);margin:0 0 var(--sp-3)}
.tabla{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 0 var(--sp-3)}
.tabla table{width:100%;border-collapse:collapse;font-size:var(--t-sm)}
.tabla td,.tabla th{padding:var(--sp-2);border-top:1px solid var(--linea);vertical-align:top;text-align:left}
.tabla th{color:var(--suave);font-weight:600;font-size:var(--t-xs);text-transform:uppercase;letter-spacing:.08em;border-top:0;white-space:nowrap}
td.num,.tabla td.num,.tabla th.num{text-align:right;white-space:nowrap}
td.num,.conteo{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.origen{display:inline-block;font-size:var(--t-xs);font-weight:600;border:1px solid var(--linea);border-radius:var(--r-1);padding:0 var(--sp-2);color:var(--suave);white-space:nowrap}
.menu{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:var(--sp-2);margin:var(--sp-2) 0 var(--sp-3)}
.menu button,.botones button{width:auto;min-height:var(--ctl);margin:0;padding:var(--sp-3) var(--sp-4);font-size:var(--t-sm);text-align:left}
.menu button{background:var(--papel);color:var(--tinta);border:1px solid var(--t-linea-fuerte);font-weight:500}
.menu button.sugerida{border-color:var(--acento);box-shadow:inset 0 0 0 1px var(--acento);font-weight:700}
.menu button small{color:var(--suave);font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;margin-right:var(--sp-2)}
.meta.sugerida{border-left:3px solid var(--acento);padding:var(--sp-2) var(--sp-3);background:var(--papel);border-radius:0 var(--r-2) var(--r-2) 0}
.botones{display:flex;flex-wrap:wrap;gap:var(--sp-2);margin:var(--sp-3) 0 var(--sp-1)}
.botones button.otra{margin:0}
.sim{border-left:3px solid var(--acento);padding:var(--sp-3) var(--sp-4);background:var(--papel);border-radius:0 var(--r-2) var(--r-2) 0;font-size:var(--t-md);margin:0 0 var(--sp-3)}
.marca-hueco{border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-4);margin:var(--sp-3) 0;font-size:var(--t-sm);line-height:1.45;overflow-wrap:anywhere}
.marca-hueco .clase{color:var(--t-ojo-texto);font-weight:600;white-space:nowrap}
.acuse{border:1px solid var(--t-bien);background:var(--caja);padding:var(--sp-3) var(--sp-4);border-radius:var(--r-2);margin:0 0 var(--sp-4)}
.acuse.acuse-ojo{border-color:var(--t-ojo);background:var(--t-bg)}
.acuse .acuse-titulo{font-weight:700;color:var(--t-ojo-texto);margin:0 0 var(--sp-2)}
.acuse .acuse-fila{margin:0 0 var(--sp-2);overflow-wrap:anywhere}
.acuse .acuse-fila:last-child{margin-bottom:0}
.acuse .acuse-archivo{font-size:var(--t-xs);color:var(--suave)}
.acuse .botones{margin:var(--sp-2) 0 0}
.movs{list-style:none;margin:0;padding:0}
.mov{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:2px var(--sp-3);align-items:start;padding:var(--sp-3) 0;border-top:1px solid var(--linea)}
.mov:first-child{border-top:0}
.m-cuando{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-xs);color:var(--suave);display:flex;flex-direction:column;padding-top:2px;line-height:1.35}
.m-hora .sin{font-weight:400;font-family:var(--t-cuerpo);font-style:italic}
.m-desc{min-width:0}
.m-texto{display:block;font-weight:600;font-size:var(--t-sm);overflow-wrap:anywhere;line-height:1.35}
.m-glosa{display:block;font-size:var(--t-xs);color:var(--suave);margin-top:2px}
.m-monto{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-sm);text-align:right;white-space:nowrap}
.m-resp{display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-1) var(--sp-4);margin-top:var(--sp-2)}
.m-campo{display:flex;flex-direction:column;gap:var(--sp-1);width:100%;max-width:28em;font-size:var(--t-xs);font-weight:600}
.m-campo.en-linea{flex-direction:row;align-items:center;gap:var(--sp-2);width:auto;flex:1 1 240px;white-space:nowrap}
.m-resp select{width:100%;min-width:0;min-height:var(--ctl);padding:var(--sp-2) var(--sp-3);border-radius:var(--r-2);background:var(--caja)}
.m-resp .marcar{min-height:var(--ctl);white-space:normal}
@media (max-width:520px){.mov{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"cuando monto" "desc desc"}.m-cuando{grid-area:cuando;flex-direction:row;gap:var(--sp-3)}.m-monto{grid-area:monto}.m-desc{grid-area:desc}}
.colas{list-style:none;margin:0;padding:0}
.colas li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:var(--sp-1) var(--sp-2);padding:var(--sp-2) 0;border-top:1px solid var(--linea)}
.colas li:first-child{border-top:0}
.colas a{font-weight:600}
select{min-width:12em}
input:not([type]){width:100%;font-size:1rem;font-family:inherit;color:inherit;padding:var(--sp-3);min-height:var(--ctl);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);background:var(--papel)}
.vacio{font-style:normal;color:var(--suave);font-size:var(--t-sm);border:1px dashed var(--linea);border-radius:var(--r-2);padding:var(--sp-4);margin:0 0 var(--sp-4)}
.ventana{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:var(--sp-2)}
.marcar{display:flex;align-items:center;gap:var(--sp-2);white-space:nowrap;min-height:var(--ctl)}
.marcar input{width:22px;height:22px}
fieldset.carpetas{border:1px solid var(--linea);border-radius:var(--r-2);padding:var(--sp-3);margin:var(--sp-3) 0;min-width:0}
fieldset.carpetas legend{font-size:var(--t-xs);color:var(--suave);padding:0 var(--sp-1)}
.marcar .meta{margin:0}
textarea{width:100%;font-size:1rem;font-family:var(--t-mono);color:inherit;padding:var(--sp-3);min-height:96px;border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);background:var(--papel)}
.errores{list-style:none;margin:var(--sp-2) 0;padding:0;font-size:var(--t-sm)}
.errores li{padding:var(--sp-1) 0}
.campos{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:var(--sp-2) var(--sp-3)}
.campos label{display:flex;flex-direction:column;gap:var(--sp-1);font-size:var(--t-xs);color:var(--suave)}
${CSS_GRAFICAS}
${CSS_TABLERO}
${CSS_KIT}
/* When a successful preview adds a commit action, keep the preview available but secondary.
   A rejected or empty preview adds no such button. */
main:not(:has(.is-filled)) button.k-boton.is-preview,
.is-filled>form>button:not(.reg-enlace){background:var(--t-acento);border-color:var(--t-acento);color:var(--t-sobre-acento)}
/* En la app el tablero no es una caja dentro de la página: sus franjas se alinean con la cabeza del
   kit (recibo 0357). La puerta del teléfono no carga esta hoja y conserva su caja. */
main>.tablero{padding:0;border-radius:0}
`.trim();

// The shared fields and simulation grid are scoped to categorisation so the form styles do not
// change the controls in the rest of the app.
export const CSS_CATEGORIZAR = `
.cat-hoja{display:flex;flex-direction:column;gap:var(--sp-5);margin:0 0 var(--sp-5);min-width:0}
.cat-hoja .grid{align-items:start}
.cat-col{display:flex;flex-direction:column;gap:var(--sp-5);min-width:0}
.cat-hoja .k-panel p,.cat-hoja .k-panel form,.cat-hoja .k-panel ul{margin:0}
.cat-hoja .k-panel .vacio,.cat-hoja .k-panel .marca-hueco,.cat-hoja .k-panel .sim,.cat-hoja .k-panel .meta,.cat-hoja .k-panel .botones{margin:0}
.cat-hoja .k-panel form{display:flex;flex-direction:column;gap:var(--sp-3)}
.cat-hoja .vacio{display:flex;flex-direction:column;gap:var(--sp-1)}
.cat-hoja .vacio b{color:var(--tinta);font-weight:600}
.cat-nota{font-size:var(--t-xs);color:var(--suave)}
.cat-nota a{font-weight:600}
.cat-hoja .botones{gap:var(--sp-2)}
.cat-hoja .botones button{min-height:var(--ctl);padding:var(--sp-2) var(--sp-4);font-size:var(--t-sm);font-weight:600;line-height:1.25}
.cat-hoja .botones button.otra{background:var(--caja);color:var(--tinta);border:1px solid var(--t-linea-fuerte)}
.cat-hoja input[type=text],.cat-hoja input[type=month],.cat-hoja input[type=number],.cat-hoja input:not([type]),.cat-hoja select,.cat-hoja textarea{min-height:var(--ctl);padding:var(--sp-2) var(--sp-3);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);background:var(--caja)}
.cat-hoja .campos label,.cat-hoja .ventana>label:not(.marcar){display:flex;flex-direction:column;gap:var(--sp-1);font-size:var(--t-xs);font-weight:600;color:var(--tinta)}
.cat-hoja details{border:0;border-top:1px solid var(--linea);border-radius:0;margin:0;background:transparent}
.cat-hoja details>summary{min-height:var(--ctl);display:flex;align-items:center;padding:0;font-size:var(--t-xs);font-weight:600;color:var(--acento);cursor:pointer}
.cat-hoja details[open]>summary{margin-bottom:var(--sp-2)}
.cat-hoja fieldset.carpetas{margin:0;border-radius:var(--r-2)}
.cat-hoja .colas li{min-height:var(--ctl)}
.cat-cambios{list-style:none;margin:0;padding:0}
.cat-cambios li{display:flex;justify-content:space-between;align-items:baseline;gap:var(--sp-1) var(--sp-3);flex-wrap:wrap;padding:var(--sp-2) 0;border-top:1px solid var(--linea);font-size:var(--t-sm)}
.cat-cambios li:first-child{border-top:0}
.cat-cambios b{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
@media (min-width:900px){.cat-hoja .fija{position:sticky;top:76px}}
`.trim();

/** Un porcentaje, o «—» si no se pudo medir (null), jamás un cero inventado. */
export function pct(x) {
  return typeof x === "number" && Number.isFinite(x) ? `${x.toFixed(1)}%` : "—";
}

/** La carpeta corta de una institución (el último segmento), como la imprime la terminal. */
export function carpeta(inst) {
  return String(inst ?? "").split("/").filter(Boolean).at(-1) ?? "";
}

/**
 * Una categoría como la lee una persona («Cuidado personal»), con su id en `title=`: el nombre se
 * lee y el id se busca. El nombre sale de `nombres-del-hogar` (recibo 0306), jamás de esta vista.
 */
export function categoria(id) {
  return `<span title="${esc(id ?? "")}">${esc(nombreDeCategoria(id))}</span>`;
}

/** Un filtro de cola (`sin-categoria,gasto.*`) en palabras, con el filtro crudo en `title=`. */
export function filtro(objetivo) {
  return `<span title="${esc(objetivo ?? "")}">${esc(nombreDeFiltro(objetivo))}</span>`;
}

/** Lo que una regla le quitaría a otras categorías: «Suscripciones (1) · Compras (2)». */
export function quitadas(robadas) {
  return robadas.map((r) => `${categoria(r.categoria)} (${r.n})`).join(" · ");
}

/**
 * La procedencia de una celda: su categoría de hoy y POR QUÉ quedó ahí, en palabras («regla
 * general» · «tu regla #n» · «a mano»). Un origen nulo se DICE: «sin regla».
 */
export function procedencia(f) {
  const id = idDeOrigen(f);
  return `${categoria(f.categoria)} <span class="origen"${id ? ` title="${esc(id)}"` : ""}>${esc(nombreDeOrigen(f))}</span>`;
}

const letraDeAncla = (c) => (/^[a-z0-9]$/.test(c) ? c : c === " " ? "-" : `_${c.codePointAt(0).toString(16)}_`);

/**
 * The page fragment of a debt on «Ya lo pagué»: the board's row links to it, so both sides build it here.
 * It spells the debt's identity (`normalizarEtiqueta`), so «Río» and «Rio», or «Oro+» and «Oro», get two fragments
 * while «Alfa» and «ALFA» share one. Letters a–z and digits stay, a space becomes «-» and any other character its
 * code point in hex between «_»: plain ASCII, one-to-one with the identity. No entity name holds a «-».
 */
export const anclaDePago = (entidad, etiqueta) => `pago-${entidad}-${[...normalizarEtiqueta(etiqueta)].map(letraDeAncla).join("")}`;

/** The short date («14 may»), with the full date in words in `title=` («14 de mayo de 2026»). */
export function fecha(f) {
  return `<span title="${esc(fechaLarga(f))}">${esc(fechaCorta(f))}</span>`;
}

/** La hora, o «sin hora» (dicho, nunca un blanco). */
export function hora(h) {
  return h ? esc(h) : `<span class="sin">sin hora</span>`;
}

/** Un hueco: glifo y PALABRA dentro de su bloque, y la glosa que puso quien armó el estado. */
export function bloqueHueco(h) {
  return `<div class="marca-hueco" data-hueco="${esc(h.clase)}"><span class="clase">${rotuloDeHueco(h.clase)}</span>: ${esc(h.glosa)}${h.detalle ? ` <span class="meta">(${esc(h.detalle)})</span>` : ""}</div>`;
}

/**
 * Las filas como LISTA (la de «Próximos 7 días» del tablero), no como tabla: a 360 px no se recorre
 * de lado. Cada fila: fecha y hora (o «sin hora», dicho) · descripción completa · carpeta y su
 * procedencia · importe con centavos (identificar un movimiento por su importe es la razón de ser).
 * Con `extra`, la RESPUESTA de la fila (el selector de una cola, la casilla de la boda, la candidata
 * de la vivienda) va DEBAJO de su descripción, como el mockup de las colas (recibo 0369): el control
 * queda junto a lo que contesta y nada se recorre de lado.
 */
export function listaDeFilas(filas, { extra = null } = {}) {
  const fila = (f) => `<li class="mov"><span class="m-cuando"><span class="m-fecha">${fecha(f.fecha)}</span><span class="m-hora">${hora(f.hora)}</span></span>` +
    `<span class="m-desc"><span class="m-texto">${esc(f.descripcion)}</span><span class="m-glosa"><span title="${esc(f.institucion ?? "")}">${esc(carpeta(f.institucion))}</span> · ${procedencia(f)}</span>${extra ? `<span class="m-resp">${extra(f)}</span>` : ""}</span>` +
    `<span class="m-monto">${pesos(f.monto_centavos)}</span></li>`;
  return `<ul class="movs">
${filas.map(fila).join("\n")}
</ul>`;
}

/** Un campo oculto. */
export function oculto(nombre, valor) {
  return `<input type="hidden" name="${esc(nombre)}" value="${esc(valor)}">`;
}

/**
 * LAS CARPETAS de una regla o de la vivienda: tus cuentas de débito (lo de `--debito`, el default de
 * la terminal) o las que elijas, marcadas una por una. `t` es lo tecleado (`{carpetas, elegidas}`), o
 * nada: entonces van las de débito.
 */
export function selectorDeCarpetas(carpetas, t = null) {
  const elegir = t?.carpetas === "elegir";
  const elegidas = new Set(t?.elegidas ?? []);
  const debito = carpetas.filter((c) => c.debito).length;
  const casillas = carpetas.map((c) => `<label class="marcar"><input type="checkbox" name="i.${esc(c.institucion)}" value="1"${elegir && elegidas.has(c.institucion) ? " checked" : ""}> <span title="${esc(c.institucion)}">${esc(carpeta(c.institucion))}</span> <span class="meta">${c.debito ? "débito" : "tarjeta o préstamo"}</span></label>`).join("\n");
  return `<fieldset class="carpetas"><legend>¿en qué carpetas?</legend>
<label class="marcar"><input type="radio" name="carpetas" value="debito"${elegir ? "" : " checked"}> tus cuentas de débito (${debito})</label>
<label class="marcar"><input type="radio" name="carpetas" value="elegir"${elegir ? " checked" : ""}> sólo las que marques:</label>
<div class="ventana">${casillas}</div>
</fieldset>`;
}

/** Las carpetas tecleadas, como viajan ocultas en el formulario de guardar. */
export function carpetasOcultas(t) {
  return [oculto("carpetas", t.carpetas), ...(t.carpetas === "elegir" ? t.elegidas.map((i) => oculto(`i.${i}`, "1")) : [])].join("");
}

/** Los errores del juez de una simulación negada: la glosa se lee y el motivo va en `title=`. */
export function erroresDelJuez(errores) {
  if (!errores?.length) return "";
  return `<ul class="errores">${errores.map((x) => `<li title="${esc(x.cat)}">✗ ${esc(x.glosa)}</li>`).join("")}</ul>`;
}

/** The refusal page's way back, to the «portada» (`paginaRechazo`); a shared book's leads to its cards. */
export const VOLVER_A_LA_PORTADA = `<a href="${RUTAS.portada}">volver a la portada</a>`;

/** «finco» at the start of the bar: it leads to the «portada», or to the cards of a household that has only its cards. */
const marcaDeCabeza = (soloTarjetas, aPortada = "a la portada") => `<a class="marca" href="${soloTarjetas ? RUTAS.tarjetas : RUTAS.portada}" title="${esc(soloTarjetas ? "a tus tarjetas" : aPortada)}">finco</a>`;
const seccionesDeCabeza = (nav, sinDestino) => `<nav aria-label="Secciones"${sinDestino ? " data-sin-destino" : ""}>\n${nav}\n</nav>`;

/**
 * La página entera: la barra de navegación (la marca «finco», que es el enlace a la portada · los
 * destinos persistentes como píldoras con icono, con la sección en curso marcada · apagar), el
 * acuse del último acto, los huecos de la página y el cuerpo. El botón de apagar es un `<form>`
 * POST, como todo lo que cambia algo. `aPortada` es lo que el enlace de la marca DICE de a dónde va
 * (va en su `title`): el tablero, que es donde la app abre, lo dice en palabras de persona (recibo
 * 0303). `cabecera` y `css` son de la pantalla que viste su propia cabecera (la de grupos, recibo
 * 0307): su hoja va DESPUÉS de la de la app, nunca en su lugar. `actual` es el id de la página en
 * curso (`estado.pagina`): marca su destino con `aria-current`, servido, sin JavaScript. `volver`
 * (`{href, texto}`) es la pantalla MADRE que la barra no tiene (una cola vuelve a sus grupos): va
 * arriba de la ceja, en acento. `sinDestino` is for the pages that belong to none of the destinations: a refusal, the
 * «Los montos están ocultos» notice, and «Tus tarjetas» with «Tus hogares», which every other page leads back to.
 */
export function pagina({ titulo, encabezado, cuerpo, acuse = null, huecos = [], sinCabeza = false, aPortada = "a la portada", cabecera = null, css = "", actual = null, ceja = "Finanzas del hogar", lado = "", debajo = "", volver = null, refrescar = null, sinDestino = false, aTarjetas = true, soloTarjetas = false }) {
  const aqui = actual ? RUTA_DE_PAGINA[actual] : null;
  // A household with no finance pages and no CFO (a shared book) gets no section bar, and the brand leads to its cards.
  const destinos = soloTarjetas ? [] : DESTINOS_DE_NAV;
  const nav = destinos
    .map(([ruta, texto]) => `<a class="destino" href="${ruta}"${ruta === aqui ? ` aria-current="page"` : ""}>${ICONOS_DE_DESTINO[ruta]}<span>${esc(texto)}</span></a>`).join("\n");
  // Household identity is composed into the shared wrapper. The no-destination marker belongs to its navigation.
  const cabeza = sinCabeza ? "" : `<div class="cabeza">
${marcaDeCabeza(soloTarjetas, aPortada)}${MARCA_DE_HOGAR}
${MARCA_DE_VERSION}
${seccionesDeCabeza(nav, sinDestino || soloTarjetas)}
<div class="cabeza-fin">${MARCA_DE_MONTOS}${botonApagar()}</div>
</div>`;
  const avisos = [
    // Un acuse es una frase (éxito) o `{ tono: "ojo", html }`: lo que no entró se dice en el tono de advertencia, con su salida.
    !acuse ? "" : typeof acuse === "string" ? `<div class="acuse" role="status">${esc(acuse)}</div>` : `<div class="acuse acuse-${esc(acuse.tono)}" role="status">${acuse.html}</div>`,
    ...huecos.map(bloqueHueco),
  ].filter(Boolean).join("\n");
  // Toda pantalla abre con la cabeza del kit (0357, 0363), sin subtítulo de sistema.
  const kit = (aTarjetas && !sinCabeza ? `<a class="a-tarjetas" href="${RUTAS.tarjetas}">← Tus tarjetas</a>\n` : "") + (cabecera ?? cabezaDePagina({ ceja, titulo: encabezado, lado, debajo, volver }));
  return envolver({
    titulo, encabezado, css: css ? `${CSS_APP_LOCAL}\n${css}` : CSS_APP_LOCAL, referente: REFERENTE_DE_PORTERO, cabecera: kit, refrescar, etiquetasApp: ETIQUETAS_DE_APP,
    // La barra va ANTES del main: es el borde de arriba de la ventana, como en el mock.
    antes: cabeza,
    cuerpo: `${avisos}\n${cuerpo}`,
  });
}

const CEJA_DE_FINANZAS = `<p class="k-ceja">${esc(QUE_ES_EL_HOGAR.finanzas)}</p>`;
const CEJA_DEL_LIBRO = `<p class="k-ceja">${esc(QUE_ES_EL_HOGAR.libro)}</p>`;

/**
 * Any page, drawn by whichever route, with the bar `pagina({ soloTarjetas: true })` draws: no sections, and «finco» leads to
 * the cards. A shared book's household wears it on every page, «Tus hogares» and «Aparatos» included (`rutas/libro.mjs`), and
 * the kicker that names a household of finances names the book instead, and a refusal leads back to the cards rather than
 * the «portada».
 */
export function conBarraDelLibro(html) {
  if (typeof html !== "string") return html;
  return html.replace(/<div class="cabeza">[\s\S]*?<div class="cabeza-fin">/, (barra) => barra
    .replace(/<a class="marca" href="[^"]*" title="[^"]*">finco<\/a>/, marcaDeCabeza(true))
    .replace(/<nav aria-label="Secciones"[^>]*>[\s\S]*?<\/nav>/, seccionesDeCabeza("", true)))
    .replace(CEJA_DE_FINANZAS, CEJA_DEL_LIBRO)
    .replace(VOLVER_A_LA_PORTADA, `<a href="${RUTAS.tarjetas}">volver a tus tarjetas</a>`);
}

/**
 * LA CARA DEL HOGAR (P3, H13): quién está mirando, sus novedades y salir. El nombre es el que el
 * capitán escribió en la lista de personas (jamás un login ni un id); salir es un `<form>` POST a la
 * excepción de sesión nombrada (`/salir`), que sólo revoca la sesión de este aparato.
 */
export function caraDeCabeza({ nombre }) {
  return `<div class="cara" data-cara><span>Estás como: <b>${esc(nombre)}</b></span><span aria-hidden="true">·</span><a href="${RUTAS.novedades}">Novedades</a><span aria-hidden="true">·</span><form method="post" action="/salir"><button class="otra" type="submit">Salir</button></form></div>`;
}

// «Elegir los PDF» es de quien puede recibirlos: con `data-guarda`, la cara del hogar quita el enlace a quien no (FIC-99).
export const GUARDA_RECIBIR = ` data-guarda="${RUTAS.estadosRecibirGuardar}"`;

// V4 · LA VERSIÓN EN LA CABEZA (SPEC-app-local§version-en-la-cabeza). La vista no lee disco: `pagina()`
// deja esta marca en la barra y el TRANSPORTE la compone con el registro de V3 (`conVersionEnCabeza`,
// desde `manejar`), como las demás marcas. Sin registro, la marca se quita sin rastro.
export const MARCA_DE_VERSION = "<!--fc-version-->";

// The household's name beside «finco», in the Mac's window only: the dispatch reads the Mac-level list and composes it
// (`conHogarEnCabeza`), so the view never reads the disk. The phone keeps «Tus hogares» on its cards' bar instead.
export const MARCA_DE_HOGAR = "<!--fc-hogar-->";

/** Puts the household's name where `pagina()` left its mark, as the way to «Tus hogares»; a null name takes the mark out. */
export function conHogarEnCabeza(html, nombre) {
  if (typeof html !== "string" || !html.includes(MARCA_DE_HOGAR)) return html;
  return html.replace(MARCA_DE_HOGAR, nombre ? `<a class="hogar-cabeza" href="${RUTAS.hogares}" title="Tus hogares">${esc(nombre)}</a>` : "");
}

/**
 * What the bar says of the installed version: «v1.0.2 · instalada el 20 nov», or WHY it is not known
 * («⊘ versión sin registro», never a guessed version). It always leads to «Novedades». `i` =
 * `{estado, version, desde}` from `acciones/novedades.mjs` (`instalada`). Three layers, measured in the bar:
 * the core always; `.v-ancho` (the word after a ⊘) off the phone; `.v-mas` from 1150 px, or from 1440 px when
 * the household's name stands in the bar.
 */
export function versionDeCabeza(i) {
  const [nucleo, ancho, mas] = i?.estado === "instalada" && i.version ? [esc(i.version), "", ` · instalada el ${esc(fechaCorta(i.desde))}`]
    : i?.estado === "adelantada" ? [i.cambios === null ? "⊘ código distinto" : i.cambios === 0 ? "⊘ editado sin versión" : `⊘ +${i.cambios} sin versión`, "", i.cambios === null ? " del registro" : ` · sobre ${esc(i.version ?? "un código sin etiqueta")}${i.sucio && i.cambios > 0 ? " · y editado" : ""}`]
    : i?.estado === "sin-comparar" ? ["⊘", " versión", " sin comparar"]
    : i?.estado === "instalada" ? ["⊘", " versión", " sin nombre"]
      : i?.estado === "a-medias" ? ["⊘", " versión", " a medias"]
        : i?.estado === "ilegible" ? ["⊘", " versión", " ilegible"]
          : ["⊘", " versión", " sin registro"];
  return `<a class="version" href="${RUTAS.novedades}" title="Novedades: qué versión tienes y qué trajo" data-version="${esc(i?.estado ?? "sin-registro")}"><span>${nucleo}${ancho ? `<span class="v-ancho">${ancho}</span>` : ""}<span class="v-mas">${mas}</span></span></a>`;
}

const ICONO_DESCARGA = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** The newest verified version on offer, or null when there is none to install. */
export function versionOfrecida(instalada, oferta) {
  const verificada = instalada?.estado === "instalada" && instalada.version;
  return verificada && oferta?.estado === "lista" && oferta.version && compararVersiones(oferta.version, instalada.version) > 0 ? oferta.version : null;
}

/**
 * El control de actualizar junto a la versión (FINC-28): «Actualizar a vX» sólo con una oferta que `leerOferta` ya
 * comparó con el registro (versión y commit) y que es MÁS NUEVA que la instalada y verificada; si no, la búsqueda
 * manual. Nunca dice «al día» ni ofrece sobre una versión sin verificar. Son enlaces `finco-ventana:`: sólo la
 * ventana de la Mac los atiende, y el destino viaja en el enlace para que la ventana rechace una oferta que cambió.
 */
export function controlDeActualizar(instalada, oferta) {
  const nueva = versionOfrecida(instalada, oferta);
  if (nueva) {
    const v = esc(nueva);
    return `<a class="actualizar" href="finco-ventana:instalar?v=${v}" title="Confirmar la instalación de ${v}">${ICONO_DESCARGA}<span>Actualizar a ${v}</span></a>`;
  }
  return `<a class="actualizar buscar" href="finco-ventana:buscar" title="Consultar GitHub y abrir Novedades"><span>Buscar versión nueva</span></a>`;
}

/** Compone la página ya dibujada: la marca de la barra se vuelve el chip y el control, o se quita con `instalada` nula. */
export function conVersionEnCabeza(html, instalada, oferta = null) {
  if (typeof html !== "string" || !html.includes(MARCA_DE_VERSION)) return html;
  return html.replace(`${MARCA_DE_VERSION}\n`, instalada ? `${versionDeCabeza(instalada)}\n${controlDeActualizar(instalada, oferta)}\n` : "");
}

/** La cara en la Mac (recibo 0396): sin salir ni novedades; «Cambiar» vuelve a «¿Quién eres?». */
export function caraDeLaMac({ nombre }) {
  return `<div class="cara" data-cara><span>Estás como: <b>${esc(nombre)}</b></span><span aria-hidden="true">·</span><a href="/quien">Cambiar</a></div>`;
}

/**
 * El selector de las dos vistas de «Plan» (FIC-48 pregunta 4 = juntar): enlaces servidos, sin
 * JavaScript, con la vista en curso marcada. El nivel NO se fija acá: se fija en el tablero (D-9).
 */
export function selectorDePlan(actual) {
  const vistas = [["presupuesto", RUTAS.presupuesto, "Presupuesto"], ["escenario", RUTAS.escenario, "Armar escenario"]];
  return tabs("Vistas de Plan", vistas.map(([id, href, text]) => ({ href, text, current: id === actual })));
}

/** El botón de apagar: un `<form>` POST, como todo lo que cambia algo. */
export function botonApagar(texto = "apagar la app") {
  return `<form method="post" action="${RUTAS.apagar}"><button class="otra" type="submit">${esc(texto)}</button></form>`;
}

// The server's role filter removes Mac-only destinations from both navigation bars.
const DESTINOS_DE_NAV = Object.freeze([
  [RUTAS.tablero, "Tablero del hogar", "Tablero"],
  [RUTAS.gasto, "Tu gasto", "Tu gasto"],
  [RUTAS.presupuesto, "Plan", "Plan"],
  [RUTAS.registro, "Tu registro", "Registro"],
  [RUTAS.cfo, "Tu CFO", "Tu CFO"],
]);

// The destination icons of both bars (mock approved 2026-11-15): inline SVG with `stroke="currentColor"`, nothing from
// outside, the page's own promise. One per destination, in the order of `DESTINOS_DE_NAV`. «Tu CFO» draws its mark's
// inner orbit and eyes, from the mark's own equations in `cfo-mark.mjs`.
const TRAZO = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
const ICONOS_DE_DESTINO = Object.freeze({
  [RUTAS.tablero]: `<svg ${TRAZO}><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>`,
  [RUTAS.gasto]: `<svg ${TRAZO}><path d="M3 17l5.5-5.5 4 4L21 7"/><path d="M15 7h6v6"/></svg>`,
  [RUTAS.presupuesto]: `<svg ${TRAZO}><path d="M9 11l3 3 8.5-8.5"/><circle cx="12" cy="12" r="9"/></svg>`,
  [RUTAS.cfo]: iconoDelCfo(TRAZO),
  [RUTAS.registro]: `<svg ${TRAZO}><path d="M6 3.5h9l3 3V20.5H6z"/><path d="M9 11h6M9 15h6"/></svg>`,
});

// LA PÁGINA → SU DESTINO en la barra: la ficha y la baja viven dentro de «Tu registro», las
// suscripciones dentro de «Tu gasto»; una página
// que no está acá (las colas, los grupos…) muestra la barra sin marca.
const RUTA_DE_PAGINA = Object.freeze({
  cfo: RUTAS.cfo,
  tablero: RUTAS.tablero,
  gasto: RUTAS.gasto,
  // «Suscripciones y comisiones» vive dentro de «Tu gasto» (D1 = a): no necesita otro destino.
  suscripciones: RUTAS.gasto,
  presupuesto: RUTAS.presupuesto,
  // «Plan» (FIC-48 pregunta 4 = juntar, recibo 0348 precisado): Presupuesto y Armar escenario son dos
  // vistas de UN destino; las dos URL siguen y las dos marcan «Plan».
  escenario: RUTAS.presupuesto,
  registro: RUTAS.registro,
  ficha: RUTAS.registro,
  baja: RUTAS.registro,
  refinanciar: RUTAS.registro,
  // Categorizar (grupos, colas, reglas, vivienda, etiquetas, propuestas, aplicar) es lo que se hace con «Tu gasto».
  categorizar: RUTAS.gasto,
});
