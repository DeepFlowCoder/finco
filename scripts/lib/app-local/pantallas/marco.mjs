// app-local/pantallas/marco — el MARCO común de las pantallas de la app local. Vista PURA.
//
// LA VISTA NO JUZGA (SPEC-app-local§5, la regla de `SPEC-tablero§14-D`): importa SÓLO
// `pagina-local.mjs`, el contrato y `nombres-del-hogar.mjs` (puro: cómo se DICE un id). Ni
// `categorizacion-*`, ni `verificacion`, ni `ledger`, ni `node:fs` (un test de sintaxis lo afirma
// por módulo). Recibe un `estado` ya validado y devuelve HTML; si algo no está en el estado, no se
// dibuja ni se inventa.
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

import { esc, envolver, REFERENTE_DE_PORTERO, CSS_GRAFICAS, CSS_TABLERO, CSS_KIT, cabezaDePagina, declararTokens, pesosRedondos } from "../../pagina-local.mjs";
import { RUTAS, glifoDeHueco } from "../contrato.mjs";
import { ETIQUETAS_DE_APP } from "../../identidad-instalable.mjs";
import { nombreDeCategoria, nombreDeFiltro, nombreDeOrigen, idDeOrigen, fechaCorta } from "../../nombres-del-hogar.mjs";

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

// Lo propio del modo. El Mac manda el ancho: hasta 1100 px y DOS columnas desde 900 px (la pregunta
// a la izquierda, la simulación a la derecha); por debajo, una. Las tablas anchas scrollean DENTRO
// de su contenedor (`.tabla`), nunca el `body`, y `.grid>*{min-width:0}` es el desborde que el
// prototipo midió y arregló. Por debajo de 900 px la SIMULACIÓN va primero (`.con-sim>.derecha`):
// tocar una categoría recarga la página arriba, y el efecto no puede quedar debajo de 25 botones.
//
// UNA SOLA IDENTIDAD (recibo 0305): la app viste la del tablero que el capitán aprobó. Los tokens se
// declaran en `:root` desde la MISMA tabla que el tablero (`declararTokens`, `pagina-local.mjs`) y
// los nombres viejos de la hoja base (`--papel`, `--tinta`, `--acento`, `--alarma`…) pasan a ser
// ALIAS de ellos: así cada regla de la hoja base cambia de cara sin copiarse. El cambio vive SÓLO
// acá: el formulario, «Los Huecos», cobertura, descargas y la puerta del teléfono no importan este
// bloque y siguen con la hoja base tal cual. Paneles de 14 px sin sombra; primario `acento`,
// secundario con borde; un hueco en borde punteado `ojo`; un acuse con borde `bien`; un estado vacío
// en borde punteado `linea`. Todo lo tocable que no va dentro de una frase mide ≥ 44 px.
export const CSS_APP_LOCAL = `
${declararTokens(":root", { familias: true, extra: "--papel:var(--t-bg);--caja:var(--t-sup);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--acento:var(--t-acento);--alarma:var(--t-mal)" })}
body{font-family:var(--t-cuerpo);font-size:15px;line-height:1.5}
main{max-width:1100px}
h1{font-family:var(--t-display);font-size:clamp(26px,7.5vw,34px);font-weight:700;line-height:1.15;letter-spacing:-.01em;margin:.1em 0 .3em;text-wrap:balance}
h2,h3{font-family:var(--t-display);font-weight:700;text-wrap:balance}
main>h2{font-size:18px;line-height:1.3;margin:24px 0 10px}
.sub{font-size:14px}
code{font-family:var(--t-mono);font-size:12px;overflow-wrap:anywhere}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
button{font-family:var(--t-cuerpo);font-size:15px;border:1px solid var(--acento);border-radius:10px;background:var(--acento);color:var(--papel)}
button.otra{background:var(--caja);color:var(--tinta);border:1px solid var(--linea)}
/* LA BARRA DE ARRIBA viste el mock aprobado (2026-11-15, prototipos/gasto-v2/mock.html): pegajosa,
   a todo lo ancho (va en el body ANTES del main y sangra su relleno de 16 px hasta el borde de la
   ventana, con el mismo relleno de 16 px del mock), fondo de superficie y filete abajo. La MARCA «finco» abre la fila (es el enlace a
   la portada: la ruta se conserva y lo que el enlace decía va en su title). Cada destino es una
   PÍLDORA con icono (17 px); el en curso se pinta acento sobre acento-suave —el par del sistema, el
   de la etiqueta «calculado»— y el hover tiñe con el fondo. La píldora mide 44 px de alto (el mock
   dice 38: acá manda el piso de 44 px de todo lo tocable). A la derecha va «apagar la app», en la
   ranura donde el mock tiene su botón de tema (la app no lo tiene: cambiar de tema pediría
   JavaScript, D6), vestido como ese botón: sin borde, tinta suave, el hover tiñe con el fondo. */
/* ZONAS SEGURAS (app en pantalla completa): la barra respeta la muesca de arriba y los bordes de
   lado; el body toma el mismo relleno para que la barra siga sangrando hasta el borde. Sin zona
   segura env() vale 0 y todo mide lo de siempre. */
body{padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right))}
.cabeza{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:4px;min-height:calc(56px + env(safe-area-inset-top));margin:-16px calc(-1*max(16px,env(safe-area-inset-right))) 16px calc(-1*max(16px,env(safe-area-inset-left)));padding:env(safe-area-inset-top) max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));background:var(--caja);border-bottom:1px solid var(--linea)}
.cabeza .marca{font-family:var(--t-display);font-weight:700;font-size:15px;margin-right:16px;color:var(--tinta);text-decoration:none;display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}
.cabeza nav{display:flex;gap:2px;flex:1;min-width:0}
.cabeza a.destino{display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 13px;border-radius:9px;text-decoration:none;color:var(--suave);font-weight:600;font-size:14px;white-space:nowrap}
.cabeza a.destino svg{width:17px;height:17px;flex:none}
.cabeza a.destino:hover{background:var(--papel);color:var(--tinta)}
.cabeza a.destino[aria-current="page"]{color:var(--acento);background:var(--t-acento-suave)}
.cabeza form{margin:0 0 0 auto}
.cabeza button{width:auto;min-height:44px;padding:0 12px;margin:0;font-size:13px;font-weight:600;border:0;border-radius:9px;background:none;color:var(--suave);white-space:nowrap}
.cabeza button:hover{background:var(--papel);color:var(--tinta)}
@media (max-width:1000px){.cabeza a.destino{padding:0 9px;font-size:13px}.cabeza .marca{margin-right:8px}}
@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}.cabeza a.destino,.cabeza button,.tabbar a{transition:background .18s ease,color .18s ease}}
.colas a,.caja>h2>a:only-child,main>p>a:only-child{display:inline-flex;align-items:center;min-height:44px}
/* LA TAB BAR del patrón de teléfono (mock aprobado 2026-11-15): a lo ancho la navegación de cuatro
   destinos baja de la cabecera a una barra fija abajo (icono + etiqueta corta, tocable ≥ 44 px).
   CSS puro: la misma marca aria-current servida señala el destino en curso, y el main gana aire
   abajo para que la barra jamás tape el contenido. */
.tabbar{display:none}
/* V4: la versión instalada, en la cabeza, en tinta suave (como los destinos que no están en curso).
   La fecha sólo cabe junto a los cinco destinos (medido con cinco, antes de FIC-48; sin volver a medir con cuatro) desde 1150 px (medido: debajo se encima con «Tu registro»);
   más angosto queda el número, y la fecha se lee en «Novedades». De 761 a 949 px los cinco destinos ya no
   caben ni sin el chip (recibo 0395): ahí se oculta para no empeorar la barra. En el teléfono vuelve, con
   44 px de aire entre la marca y la versión: un ⊘ suelta su palabra y un número largo se corta (…). */
.cabeza a.version{display:inline-flex;align-items:center;min-height:44px;min-width:0;font-size:13px;padding:0 8px;color:var(--suave);font-weight:600;text-decoration:none;white-space:nowrap}
.cabeza a.version>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.cabeza a.version:hover{color:var(--tinta)}
@media (max-width:1149px){.cabeza .v-mas{display:none}}
@media (max-width:1000px){.cabeza a.version{padding:0 4px}}
@media (min-width:761px) and (max-width:949px){.cabeza a.version{display:none}}
@media (max-width:760px){.cabeza .v-ancho{display:none}}
/* LA CARA DEL HOGAR (P3, SPEC-app-local§hogar H13): «Estás como: <nombre> · Novedades · Salir». Sólo la
   pone el modo --hogar (hogar-pantalla.mjs), y --app con «¿Quién eres?» («· Cambiar», recibo 0396). Va en su PROPIO renglón de la barra,
   alineada a la derecha: junto a los cinco destinos no cabe a 1100 px sin encimarse (medido con cinco, antes de FIC-48). En el
   teléfono suelta los puntos para que «Salir» no quede solo en otro renglón. */
.cabeza:has(.cara){flex-wrap:wrap}
.cabeza .cara{order:5;flex-basis:100%;display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:0 6px;min-width:0;font-size:13px;color:var(--suave);border-top:1px solid var(--linea)}
.cabeza .cara b{color:var(--tinta);font-weight:600;overflow-wrap:anywhere}
.cabeza .cara a{display:inline-flex;align-items:center;min-height:44px;padding:0 4px;font-weight:600}
.cabeza .cara form{margin:0}
.cara-aviso{border-left:3px solid var(--acento);padding:.6em .9em;background:var(--caja);border-radius:0 10px 10px 0;font-size:14px;margin:0 0 16px}
@media (max-width:760px){
.cabeza a.destino{display:none}
.cabeza .cara{gap:0 10px}
.cabeza .cara>span[aria-hidden]{display:none}
main{padding-bottom:calc(92px + env(safe-area-inset-bottom))}
.tabbar{position:fixed;left:0;right:0;bottom:0;z-index:10;display:flex;background:var(--caja);border-top:1px solid var(--linea);padding:6px max(4px,env(safe-area-inset-right)) calc(6px + env(safe-area-inset-bottom)) max(4px,env(safe-area-inset-left))}
.tabbar a{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:7px 0 5px;text-decoration:none;color:var(--suave);font-size:11px;font-weight:600;border-radius:9px;min-height:44px}
.tabbar a svg{width:21px;height:21px;flex:none}
.tabbar a[aria-current="page"]{color:var(--acento)}
}
.grid{display:grid;grid-template-columns:1fr;gap:20px}
@media (min-width:900px){.grid{grid-template-columns:3fr 2fr}}
.grid>*{min-width:0}
@media (max-width:899px){.grid.con-sim>.derecha{order:-1}}
.caja{border:1px solid var(--linea);border-radius:14px;background:var(--caja);box-shadow:none;padding:20px;margin:0 0 20px;min-width:0;overflow-wrap:anywhere}
.caja h2{font-size:18px;line-height:1.3;margin:0 0 8px}
.meta{color:var(--suave);font-size:13px;margin:0 0 10px}
.tabla{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 0 10px}
.tabla table{width:100%;border-collapse:collapse;font-size:14px}
.tabla td,.tabla th{padding:8px 6px;border-top:1px solid var(--linea);vertical-align:top;text-align:left}
.tabla th{color:var(--suave);font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;border-top:0;white-space:nowrap}
td.num{text-align:right;white-space:nowrap}
td.num,.conteo{font-family:var(--t-mono);font-variant-numeric:tabular-nums}
.origen{display:inline-block;font-size:11px;font-weight:600;border:1px solid var(--linea);border-radius:5px;padding:0 6px;color:var(--suave);white-space:nowrap}
.menu{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin:8px 0 12px}
.menu button,.botones button{width:auto;min-height:48px;margin:0;padding:10px 14px;font-size:14px;text-align:left}
.menu button{background:var(--papel);color:var(--tinta);border:1px solid var(--linea);font-weight:500}
.menu button.sugerida{border-color:var(--acento);box-shadow:inset 0 0 0 1px var(--acento);font-weight:700}
.menu button small{color:var(--suave);font-family:var(--t-mono);font-variant-numeric:tabular-nums;margin-right:6px}
.meta.sugerida{border-left:3px solid var(--acento);padding:.4em .7em;background:var(--papel);border-radius:0 10px 10px 0}
.botones{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}
.botones button.otra{margin:0}
.sim{border-left:3px solid var(--acento);padding:.7em .9em;background:var(--papel);border-radius:0 10px 10px 0;font-size:15px;margin:0 0 10px}
.marca-hueco{border:1px dashed var(--t-ojo);border-radius:10px;padding:10px 12px;margin:10px 0;font-size:14px;background:var(--caja)}
.marca-hueco .clase{color:var(--t-ojo);font-weight:700;white-space:nowrap}
.acuse{border:1px solid var(--t-bien);background:var(--caja);padding:12px 14px;border-radius:10px;margin:0 0 16px}
.movs{list-style:none;margin:0;padding:0}
.mov{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:2px 12px;align-items:start;padding:10px 0;border-top:1px solid var(--linea)}
.mov:first-child{border-top:0}
.m-cuando{font-family:var(--t-mono);font-variant-numeric:tabular-nums;font-size:12px;color:var(--suave);display:flex;flex-direction:column;padding-top:2px;line-height:1.35}
.m-hora .sin{font-family:var(--t-cuerpo);font-style:italic}
.m-desc{min-width:0}
.m-texto{display:block;font-weight:600;font-size:14px;overflow-wrap:anywhere;line-height:1.35}
.m-glosa{display:block;font-size:12px;color:var(--suave);margin-top:2px}
.m-monto{font-family:var(--t-mono);font-variant-numeric:tabular-nums;font-size:14px;text-align:right;white-space:nowrap}
.m-resp{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin-top:8px}
.m-campo{display:flex;flex-direction:column;gap:4px;width:100%;max-width:28em;font-size:13px;font-weight:600}
.m-campo.en-linea{flex-direction:row;align-items:center;gap:8px;width:auto;flex:1 1 240px;white-space:nowrap}
.m-resp select{width:100%;min-width:0;min-height:44px;padding:8px 12px;border-radius:10px;background:var(--caja)}
.m-resp .marcar{min-height:44px;white-space:normal}
@media (max-width:520px){.mov{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"cuando monto" "desc desc"}.m-cuando{grid-area:cuando;flex-direction:row;gap:10px}.m-monto{grid-area:monto}.m-desc{grid-area:desc}}
.colas{list-style:none;margin:0;padding:0}
.colas li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;padding:6px 0;border-top:1px solid var(--linea)}
.colas li:first-child{border-top:0}
.colas a{font-weight:600}
.conteo{font-weight:700}
select{min-width:12em}
input:not([type]){width:100%;font-size:16px;font-family:inherit;color:inherit;padding:12px;min-height:48px;border:1px solid var(--linea);border-radius:8px;background:var(--papel)}
.vacio{font-style:normal;color:var(--suave);font-size:14px;border:1px dashed var(--linea);border-radius:10px;padding:14px 16px;margin:0 0 16px}
.ventana{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}
.marcar{display:flex;align-items:center;gap:8px;white-space:nowrap;min-height:44px}
.marcar input{width:22px;height:22px}
fieldset.carpetas{border:1px solid var(--linea);border-radius:10px;padding:10px 12px;margin:10px 0;min-width:0}
fieldset.carpetas legend{font-size:13px;color:var(--suave);padding:0 4px}
.marcar .meta{margin:0}
textarea{width:100%;font-size:16px;font-family:var(--t-mono);color:inherit;padding:12px;min-height:96px;border:1px solid var(--linea);border-radius:8px;background:var(--papel)}
.errores{list-style:none;margin:8px 0;padding:0;font-size:14px}
.errores li{padding:4px 0}
.campos{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px 12px}
.campos label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--suave)}
${CSS_GRAFICAS}
${CSS_TABLERO}
${CSS_KIT}
/* En la app el tablero no es una caja dentro de la página: sus franjas se alinean con la cabeza del
   kit (recibo 0357). La puerta del teléfono no carga esta hoja y conserva su caja. */
main>.tablero{padding:0;border-radius:0}
`.trim();

// LAS PANTALLAS DE CATEGORIZAR que no son los grupos (las colas, propuestas, vivienda, etiquetas y
// reglas; recibo 0369) visten la MISMA hoja: paneles del kit en una pila con 20 px de aire, «la mesa»
// (`.grid.con-sim`: la pregunta | «Antes de guardar») y campos sobre la superficie, borde `linea`,
// radio 10 y 44 px, como los de Plan y la ficha. Todo cuelga de `.cat-hoja`: la hoja base trae
// campos con relleno gris y botones a todo lo ancho que el resto de la app sigue usando.
export const CSS_CATEGORIZAR = `
.cat-hoja{display:flex;flex-direction:column;gap:20px;margin:0 0 20px;min-width:0}
.cat-hoja .grid{align-items:start}
.cat-col{display:flex;flex-direction:column;gap:20px;min-width:0}
.cat-hoja .k-panel p,.cat-hoja .k-panel form,.cat-hoja .k-panel ul{margin:0}
.cat-hoja .k-panel .vacio,.cat-hoja .k-panel .marca-hueco,.cat-hoja .k-panel .sim,.cat-hoja .k-panel .meta,.cat-hoja .k-panel .botones{margin:0}
.cat-hoja .k-panel form{display:flex;flex-direction:column;gap:12px}
.cat-hoja .vacio{display:flex;flex-direction:column;gap:4px}
.cat-hoja .vacio b{color:var(--tinta);font-weight:600}
.cat-nota{font-size:13px;color:var(--suave)}
.cat-nota a{font-weight:600}
.cat-hoja .botones{gap:8px}
.cat-hoja .botones button{min-height:44px;padding:8px 18px;font-size:14px;font-weight:600;line-height:1.25}
.cat-hoja .botones button.otra{background:var(--caja);color:var(--tinta);border:1px solid var(--linea)}
.cat-hoja input[type=text],.cat-hoja input[type=month],.cat-hoja input[type=number],.cat-hoja input:not([type]),.cat-hoja select,.cat-hoja textarea{min-height:44px;padding:8px 12px;border:1px solid var(--linea);border-radius:10px;background:var(--caja)}
.cat-hoja .campos label,.cat-hoja .ventana>label:not(.marcar){display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--tinta)}
.cat-hoja details{border:0;border-top:1px solid var(--linea);border-radius:0;margin:0;background:transparent}
.cat-hoja details>summary{min-height:44px;display:flex;align-items:center;padding:0;font-size:13px;font-weight:600;color:var(--acento);cursor:pointer}
.cat-hoja details[open]>summary{margin-bottom:8px}
.cat-hoja fieldset.carpetas{margin:0;border-radius:10px}
.cat-hoja .colas li{min-height:44px}
.cat-cambios{list-style:none;margin:0;padding:0}
.cat-cambios li{display:flex;justify-content:space-between;align-items:baseline;gap:4px 12px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--linea);font-size:14px}
.cat-cambios li:first-child{border-top:0}
.cat-cambios b{font-family:var(--t-mono);font-variant-numeric:tabular-nums}
@media (min-width:900px){.cat-hoja .fija{position:sticky;top:76px}}
`.trim();

const SEPARAR_MILES = /\B(?=(\d{3})+(?!\d))/g;

/** Un importe en pesos, con signo y miles: `−$1,234.56`. Formato, no juicio. */
export function pesos(centavos) {
  const abs = Math.abs(centavos);
  const entero = String(Math.floor(abs / 100)).replace(SEPARAR_MILES, ",");
  return `${centavos < 0 ? "−" : ""}$${entero}.${String(abs % 100).padStart(2, "0")}`;
}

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

/** La fecha corta («14 may»), con la fecha entera en `title=`. */
export function fecha(f) {
  const entera = String(f ?? "").slice(0, 10);
  return `<span title="${esc(entera)}">${esc(fechaCorta(entera))}</span>`;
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

/**
 * La página entera: la barra de navegación (la marca «finco», que es el enlace a la portada · los
 * cuatro destinos persistentes como píldoras con icono, con la sección en curso marcada · apagar), el
 * acuse del último acto, los huecos de la página y el cuerpo. El botón de apagar es un `<form>`
 * POST, como todo lo que cambia algo. `aPortada` es lo que el enlace de la marca DICE de a dónde va
 * (va en su `title`): el tablero, que es donde la app abre, lo dice en palabras de persona (recibo
 * 0303). `cabecera` y `css` son de la pantalla que viste su propia cabecera (la de grupos, recibo
 * 0307): su hoja va DESPUÉS de la de la app, nunca en su lugar. `actual` es el id de la página en
 * curso (`estado.pagina`): marca su destino con `aria-current`, servido, sin JavaScript. `volver`
 * (`{href, texto}`) es la pantalla MADRE que la barra no tiene (una cola vuelve a sus grupos): va
 * arriba de la ceja, en acento.
 */
export function pagina({ titulo, encabezado, cuerpo, acuse = null, huecos = [], sinCabeza = false, aPortada = "a la portada", cabecera = null, css = "", actual = null, ceja = "Finanzas del hogar", lado = "", debajo = "", volver = null, refrescar = null }) {
  // «Tu registro» (recibo 0312) está a un enlace desde toda pantalla: es donde se completa lo que el
  // tablero pide y se da de alta lo que falta. LOS DESTINOS PERSISTENTES (mock aprobado por el
  // capitán 2026-11-15; cuatro desde FIC-48); la sección en curso se marca con `aria-current`. «Tu semana» y
  // «Cargar actividad» dejaron la barra: viven en la portada, a un enlace.
  const aqui = actual ? RUTA_DE_PAGINA[actual] : null;
  // Los cuatro destinos permanecen también en «Tu registro»: se marca, nunca se quita (0363).
  const destinos = DESTINOS_DE_NAV;
  // Cada destino de la barra de arriba es una PÍLDORA con su icono (el MISMO de la tab bar), como el
  // mock aprobado: icono de 17 px delante del nombre.
  const nav = destinos
    .map(([ruta, texto]) => `<a class="destino" href="${ruta}"${ruta === aqui ? ` aria-current="page"` : ""}>${ICONOS_DE_DESTINO[ruta]}<span>${esc(texto)}</span></a>`).join("\n");
  // LA TAB BAR (patrón de teléfono del mock aprobado 2026-11-15): a lo ancho (≤760 px) los cuatro
  // destinos bajan a una barra fija abajo, con icono y etiqueta corta; CSS puro (D6: sin JavaScript).
  // La sección en curso se marca servida, igual que arriba; el `main` gana aire abajo para que la
  // barra fija jamás tape el contenido.
  const tabbar = sinCabeza ? "" : `<nav class="tabbar" aria-label="Secciones">${destinos
    .map(([ruta, , corto]) => `<a href="${ruta}"${ruta === aqui ? ` aria-current="page"` : ""}>${ICONOS_DE_DESTINO[ruta]}<span>${esc(corto)}</span></a>`).join("")}</nav>`;
  const cabeza = sinCabeza ? "" : `<div class="cabeza">
<a class="marca" href="${RUTAS.portada}" title="${esc(aPortada)}">finco</a>
<nav aria-label="Secciones">
${nav}
</nav>
${MARCA_DE_VERSION}
${botonApagar()}
</div>`;
  const avisos = [
    acuse ? `<div class="acuse">${esc(acuse)}</div>` : "",
    ...huecos.map(bloqueHueco),
  ].filter(Boolean).join("\n");
  // Toda pantalla abre con la cabeza del kit (0357, 0363), sin subtítulo de sistema.
  const kit = cabecera ?? cabezaDePagina({ ceja, titulo: encabezado, lado, debajo, volver });
  return envolver({
    titulo, encabezado, css: css ? `${CSS_APP_LOCAL}\n${css}` : CSS_APP_LOCAL, referente: REFERENTE_DE_PORTERO, cabecera: kit, refrescar, etiquetasApp: ETIQUETAS_DE_APP,
    // La barra va ANTES del main: es el borde de arriba de la ventana, como en el mock.
    antes: cabeza,
    cuerpo: `${avisos}\n${cuerpo}\n${tabbar}`,
  });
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

/**
 * Lo que la barra dice de la versión instalada: «v1.0.2 · instalada el 20 nov», o POR QUÉ no se sabe
 * («⊘ versión sin registro», jamás una versión adivinada). Siempre lleva a «Novedades». `i` =
 * `{estado, version, desde}` de `acciones/novedades.mjs` (`instalada`). Tres capas, medidas en la barra:
 * el núcleo siempre; `.v-ancho` (la palabra de un ⊘) fuera del teléfono; `.v-mas` desde 1150 px.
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

/** Compone la página ya dibujada: la marca de la barra se vuelve el chip, o se quita con `instalada` nula. */
export function conVersionEnCabeza(html, instalada) {
  if (typeof html !== "string" || !html.includes(MARCA_DE_VERSION)) return html;
  return html.replace(`${MARCA_DE_VERSION}\n`, instalada ? `${versionDeCabeza(instalada)}\n` : "");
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
  return `<nav class="k-selector" aria-label="Vistas de Plan">${vistas
    .map(([id, ruta, texto]) => `<a href="${ruta}"${id === actual ? ' aria-current="page"' : ""}>${esc(texto)}</a>`).join("")}</nav>`;
}

/** El botón de apagar: un `<form>` POST, como todo lo que cambia algo. */
export function botonApagar(texto = "apagar la app") {
  return `<form method="post" action="${RUTAS.apagar}"><button class="otra" type="submit">${esc(texto)}</button></form>`;
}

// LOS DESTINOS PERSISTENTES DE LA BARRA: cuatro (mock del 2026-11-15 con cinco; FIC-48 pregunta 4 =
// juntar los junta). La sección en curso se marca con `aria-current` (servida; sin JavaScript).
// «Plan» abre en Presupuesto y su selector (`selectorDePlan`) cambia a «Armar escenario». «Tu semana» y «Cargar actividad» viven en la portada. El tercer elemento
// es la etiqueta CORTA del patrón de teléfono (la tab bar de abajo a ≤760 px, mock 2026-11-15): a
// 360 px «Tablero del hogar» no cabe cuatro veces; el nombre largo sigue en la barra de arriba.
const DESTINOS_DE_NAV = Object.freeze([
  [RUTAS.tablero, "Tablero del hogar", "Tablero"],
  [RUTAS.gasto, "Tu gasto", "Tu gasto"],
  [RUTAS.presupuesto, "Plan", "Plan"],
  [RUTAS.registro, "Tu registro", "Registro"],
]);

// LOS ICONOS DE LA TAB BAR (mock aprobado 2026-11-15): SVG INLINE con `stroke="currentColor"` — nada
// de afuera, la misma promesa de la página. Uno por destino, en el MISMO orden de `DESTINOS_DE_NAV`.
const TRAZO = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
const ICONOS_DE_DESTINO = Object.freeze({
  [RUTAS.tablero]: `<svg ${TRAZO}><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>`,
  [RUTAS.gasto]: `<svg ${TRAZO}><path d="M3 17l5.5-5.5 4 4L21 7"/><path d="M15 7h6v6"/></svg>`,
  [RUTAS.presupuesto]: `<svg ${TRAZO}><path d="M9 11l3 3 8.5-8.5"/><circle cx="12" cy="12" r="9"/></svg>`,
  [RUTAS.registro]: `<svg ${TRAZO}><path d="M6 3.5h9l3 3V20.5H6z"/><path d="M9 11h6M9 15h6"/></svg>`,
});

// LA PÁGINA → SU DESTINO en la barra: la ficha y la baja viven dentro de «Tu registro», las
// suscripciones dentro de «Tu gasto»; una página
// que no está acá (las colas, los grupos…) muestra la barra sin marca.
const RUTA_DE_PAGINA = Object.freeze({
  tablero: RUTAS.tablero,
  gasto: RUTAS.gasto,
  // «Suscripciones y comisiones» vive dentro de «Tu gasto» (D1 = a): la barra sigue con cuatro destinos.
  suscripciones: RUTAS.gasto,
  presupuesto: RUTAS.presupuesto,
  // «Plan» (FIC-48 pregunta 4 = juntar, recibo 0348 precisado): Presupuesto y Armar escenario son dos
  // vistas de UN destino; las dos URL siguen y las dos marcan «Plan».
  escenario: RUTAS.presupuesto,
  registro: RUTAS.registro,
  ficha: RUTAS.registro,
  baja: RUTAS.registro,
  refinanciar: RUTAS.registro,
});
