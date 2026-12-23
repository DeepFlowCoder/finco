// app-local/pantallas/gasto — «Tu gasto», rediseñada para IDENTIFICAR HÁBITOS (pedido del capitán
// 2026-11-11, D-GASTO: «quiero ver gráficas de gasto que reflejen categorías y permita ver por mes,
// por semana, por banco, etc.»). Vista PURA.
//
// Period tabs and GET filters share a toolbar. Coverage precedes both top-level panels:
// spending in the selected period, then spending by category. The matrix and transactions follow.
// Keep the original section links so saved fragments and heading navigation still work.
// Later bands cover trends, habits, bank costs and unrecognized charges. D1 uses rounded pesos.
//
// LA VISTA NO JUZGA: cada número, palabra de dirección y hábito llega de `gasto-modelo`
// (`explorarGasto`). Un hueco se dibuja como hueco (celda vacía punteada, serie quebrada), jamás un
// cero inventado. Un bloque que no se pudo armar dice «todavía no» con su porqué.
//
// LA EXCEPCIÓN DE JAVASCRIPT (D-GASTO 2026-11-11): esta pantalla es la ÚNICA de la app con un
// `<script>`, servido por este mismo origen (`/gasto.js`, `script-src 'self'`; el archivo es
// `app-local/gasto-cliente.mjs`). Lo ÚNICO que hace es aislar una serie de la tendencia al tocar su
// chip «Ver sólo:»; todo lo demás son enlaces GET y formularios. D6 sigue en las demás pantallas.
//
// LOS NOMBRES DE COMERCIO SÓLO VIVEN AQUÍ, en la Mac (recibo 0328, D-R6 intacto): el teléfono
// recibe la versión agregada sin comercios (`gasto-telefono-pantalla.mjs`).

import { esc, franja, panel, tabs, ruler } from "../../pagina-local.mjs";
import { COLOR_DE_CUBETA, svgBarrasApiladas } from "../../graficas.mjs";
import { RUTAS, LISTA_DE_LA_BANDEJA } from "../contrato.mjs";
import { pagina, oculto, pesosRedondos, carpeta, categoria, fecha, hora, procedencia } from "./marco.mjs";
import { mesCorto, fechaCorta, nombreDeCategoria } from "../../nombres-del-hogar.mjs";
import { coberturaDeCalor, periodoDeGasto } from "../../gasto-presentacion.mjs";
import { JS_GASTO_CLIENTE } from "../gasto-cliente.mjs";
import { CSS_SALUD, bloqueSinCategoria, enHoja } from "./salud-bloques.mjs";

const CSS = `
.gas-aun{border:1px dashed var(--linea);border-radius:8px;padding:12px;font-size:var(--t-md)}
.gas-pal{display:block;font-family:var(--t-cuerpo);font-size:13px;color:var(--suave)}
.gas-ctl{border:1px solid var(--linea);border-radius:14px;background:var(--caja);padding:14px 16px;margin:0 0 20px}
.gas-ctl select{font:inherit;font-size:15px;min-height:44px;padding:8px 10px;border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--papel);color:var(--tinta);width:auto;min-width:0;max-width:100%}
.gas-ctl button[type=submit]{min-height:44px;padding:8px 18px;border-radius:10px;font-size:15px}
.gas-mat th{font-weight:600;text-align:left;white-space:nowrap}
.gas-mat th a,.gas-mat td a{display:inline-flex;align-items:center;min-height:44px}
.gas-mat td.hueco{color:var(--suave);border:1px dashed var(--linea)}
.gas-conf{border:1px dashed var(--t-ojo);border-radius:10px;padding:11px 14px;margin:0 0 20px;font-size:15px;background:var(--caja)}
.gas-conf b{color:var(--t-ojo-texto)}
.gas-conf svg{width:18px;height:18px;color:var(--t-ojo-texto);vertical-align:-3px;margin-right:6px}
.gas-vdprop{display:flex;height:10px;border-radius:5px;overflow:hidden;margin:2px 0 10px;background:var(--t-bg)}
.gas-vdprop i{display:block;height:100%}
.gas-vdprop .vida{background:var(--acento)}
.gas-vdprop .deuda{background:var(--t-deu)}
`;

// El kit compone la cabeza, las franjas y los paneles; los prefijos `gas-` y los contenedores
// `.gas-arriba` / `.gas-abajo` acotan filtros, respuesta, listas y matrices para que no cambien la barra.
const CSS_ARRIBA = `
details.gas-plegable{margin:0 0 var(--sp-4);border-top:1px solid var(--t-linea)}
.gas-plegable>summary{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--sp-1) var(--sp-3);min-height:44px;padding:var(--sp-2) var(--sp-4);cursor:pointer}
.gas-plegable>summary h2{margin:0;font-size:var(--t-lg);line-height:1.3}
.gas-plegable>summary::after{content:"+";margin-left:auto;font-size:var(--t-md);color:var(--t-suave)}
.gas-plegable[open]>summary::after{content:"−"}
.gas-plegable>:not(summary){margin-top:var(--sp-2)}
.gas-arriba{min-width:0}
:is(.gas-arriba,.gas-abajo) p{margin:0}
.gas-arriba .gas-ctl{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;background:var(--t-sup);padding:12px 16px;margin:0 0 20px}
.gas-arriba .gas-ctl label{display:flex;flex-direction:column;gap:4px;flex:1 1 140px;min-width:0;font-size:var(--t-xs);color:var(--t-suave)}
.gas-arriba .gas-ctl select{width:100%;background:var(--t-sup);color:var(--t-tinta);font:400 14px var(--t-cuerpo);min-height:44px;border-radius:10px;padding:8px 10px}
.gas-arriba .gas-ctl button{flex:0 0 auto;width:auto;margin:0;background:var(--t-sup);color:var(--t-tinta)}
.gas-filtros-tel{display:none}
.gas-arriba .gas-conf{margin:0 0 20px;font-size:13px;color:var(--t-suave);background:var(--t-sup)}
:is(.gas-arriba,.gas-abajo) .gas-apunte{font-size:13px;line-height:1.5;color:var(--t-suave)}
.gas-toolbar{display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:var(--sp-2) var(--sp-4);margin-bottom:var(--sp-4)}
.gas-toolbar>.gas-arriba{flex:1 1 454px;max-width:700px;min-width:0}
.gas-toolbar .gas-ctl{background:none;border:0;padding:0;margin:0;gap:var(--sp-2)}
.gas-toolbar .gas-ctl label{flex:1 1 90px}
.gas-arriba>.k-panel,.gas-arriba>.k-par{margin-bottom:var(--sp-4)}.gas-arriba>.k-par>:only-child{grid-column:1/-1}
.gas-respuesta-fila{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:var(--sp-5)}
.gas-principal{display:flex;flex-direction:column;gap:8px;flex:1 1 300px;min-width:0}
.gas-respuesta .gas-ceja{font:600 var(--t-xs) var(--t-cuerpo);letter-spacing:.08em;text-transform:uppercase;color:var(--t-suave);margin:0}
.gas-cifra{font:600 var(--t-2xl)/1.1 var(--t-display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.gas-lateral{display:grid;min-width:0;gap:var(--sp-2)}
.gas-pace{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:var(--sp-2);font-size:var(--t-sm)}
.gas-pace strong{font:600 var(--t-xl) var(--t-cifra);font-variant-numeric:tabular-nums}
#gas-categorias .gas-categoria{grid-template-columns:minmax(0,1.2fr) minmax(60px,3fr) minmax(7ch,.65fr) minmax(12ch,1.4fr);gap:var(--sp-4);border-top:1px solid var(--t-linea);padding:var(--sp-3) 0}
.gas-difference{font-size:var(--t-xs);color:var(--t-suave)}
#gas-categorias .gas-pista{height:10px;border-radius:var(--r-1);overflow:visible;background:var(--t-pista)}
#gas-categorias .gas-raya{top:-3px;bottom:-3px;transform:translateX(-1px)}
.gas-rot,.gas-glosa{font-size:var(--t-xs);color:var(--t-suave)}
.gas-dato{font:600 var(--t-lg) var(--t-cifra);font-variant-numeric:tabular-nums}
.gas-indicadores{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;border-top:1px solid var(--t-linea);padding-top:14px}
.gas-indicador{display:flex;flex-direction:column;gap:3px;min-width:0}
.gas-clave{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:var(--t-xs);color:var(--t-suave)}
.gas-clave>span{display:inline-flex;align-items:center;gap:5px}
.gas-clave i{display:inline-block;width:10px;height:10px;border-radius:2px}
.gas-clave i.gas-clave-raya{height:2px;background:var(--t-tinta)}
.gas-arriba .gas-vdprop{margin:0}
:is(.gas-arriba,.gas-abajo) details.gas-origen{border:0;border-top:1px solid var(--t-linea);border-radius:0;background:transparent;margin:0;overflow:visible}
.gas-origen summary{display:flex;align-items:center;justify-content:space-between;min-height:44px;padding:0;font-size:var(--t-xs);font-weight:600;color:var(--t-tinta)}
.gas-origen summary::after{content:"+";font-size:var(--t-md);color:var(--t-suave)}
.gas-origen[open] summary::after{content:"−"}
.gas-origen .gas-apunte{margin:0 0 8px}
.gas-categorias{list-style:none;padding:0;margin:0}
.gas-categoria{display:grid;grid-template-columns:minmax(0,1fr) minmax(40px,1fr) auto;gap:10px;align-items:center;padding:6px 0}
.gas-cat-nombre{font-size:14px;min-width:0}
.gas-cat-nombre a{display:inline-flex;align-items:center;min-height:44px;margin:-8px 0;color:var(--t-acento);font-weight:600;text-decoration:none}
.gas-cat-nombre a[aria-current]{text-decoration:underline;text-underline-offset:3px}
.gas-cat-nombre small,.gas-cat-valor small{display:block;font:400 var(--t-xs)/1.5 var(--t-cuerpo);color:var(--t-suave)}
.gas-cat-valor{font:600 var(--t-xs) var(--t-cifra);font-variant-numeric:tabular-nums;text-align:right}
.gas-pista{display:block;position:relative;height:14px;border-radius:3px;background:var(--t-linea);overflow:hidden;min-width:0}
.gas-pista i{display:block;height:100%;border-radius:2px;background:var(--t-acento)}
.gas-raya{position:absolute;top:0;bottom:0;width:2px;background:var(--t-tinta)}
:is(.gas-arriba,.gas-abajo) .tabla{margin:0}
:is(.gas-arriba,.gas-abajo) .gas-mat{border-collapse:separate;border-spacing:3px;font-size:var(--t-xs)}
:is(.gas-arriba,.gas-abajo) .gas-mat th,:is(.gas-arriba,.gas-abajo) .gas-mat td{padding:6px;border:0}
:is(.gas-arriba,.gas-abajo) .gas-mat th{font-size:var(--t-xs);color:var(--t-suave);text-transform:none;letter-spacing:0}
:is(.gas-arriba,.gas-abajo) .gas-mat thead th{vertical-align:middle}
:is(.gas-arriba,.gas-abajo) .gas-mat tbody th{font-size:13px;color:var(--t-tinta);text-align:left}
:is(.gas-arriba,.gas-abajo) .gas-mat td{font:600 var(--t-xs) var(--t-cifra);text-align:right;border-radius:5px;font-variant-numeric:tabular-nums}
:is(.gas-arriba,.gas-abajo) .gas-mat td.hueco{border:1px dashed var(--t-linea)}
.gas-arriba .gas-mat tfoot td,.gas-arriba .gas-mat tfoot th{border-top:1px solid var(--t-linea);font-weight:600}
:is(.gas-arriba,.gas-abajo) .gas-mat a{min-height:44px}
.gas-det-col{min-width:0}
.gas-det-col h4{margin:0 0 8px;font:700 14px var(--t-display)}
.gas-det-lista{list-style:none;margin:0;padding:0}
.gas-det-lista li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--t-linea);font-size:14px}
.gas-det-lista li:first-child{border-top:0}
.gas-det-lista b{font-weight:600}
.gas-det-lista small{display:block;font:400 var(--t-xs)/1.5 var(--t-cuerpo);color:var(--t-suave)}
.gas-det-lista .gas-det-monto{font:600 var(--t-sm) var(--t-cifra);font-variant-numeric:tabular-nums;white-space:nowrap}
.gas-det-lista.gas-det-movs li{grid-template-columns:48px minmax(0,1fr) auto}
.gas-det-fecha{font:600 var(--t-xs) var(--t-cifra);color:var(--t-suave);font-variant-numeric:tabular-nums}
.gas-quitar{display:inline-flex;align-items:center;min-height:44px;align-self:flex-start;font-size:13px}
.gas-abajo{min-width:0}
.gas-columna{display:flex;flex-direction:column;gap:20px;min-width:0}
.gas-grupo{display:flex;flex-direction:column;gap:14px;min-width:0}
.gas-clave i.gas-clave-guion{width:14px;height:0;border-radius:0;border-top:2px dashed var(--t-tinta)}
.gas-solo{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.gas-solo button.gas-chip{display:inline-flex;align-items:center;gap:6px;width:auto;min-height:44px;margin:0;padding:6px 14px;border:1px solid var(--t-linea-fuerte);border-radius:999px;background:var(--t-bg);color:var(--t-tinta);font:400 13px var(--t-cuerpo);cursor:pointer}
.gas-solo button.gas-chip i{display:inline-block;width:10px;height:10px;border-radius:2px}
.gas-solo button.gas-chip[aria-pressed="true"]{border-color:var(--t-acento);background:var(--t-acento-suave);font-weight:600}
.gas-abajo .grafica{margin:0;background:transparent;border:0;padding:0}
.gas-abajo .k-par,.gas-fugas{align-items:start}
.gas-ritmo td{min-width:52px;height:36px}
.gas-sub{margin:10px 0 4px;font:700 13px var(--t-display)}
.gas-frase{font-size:15px;line-height:1.5}
.gas-habito{gap:10px}
.gas-det-lista.gas-det-meses li{grid-template-columns:64px minmax(0,1fr) auto}
.gas-det-lista .gas-det-monto small{display:block;text-align:right;font:600 var(--t-xs) var(--t-cifra);color:var(--t-suave);font-variant-numeric:tabular-nums}
.gas-recortes li{grid-template-columns:minmax(0,1fr) auto}
.gas-recortes form{margin:0}
.gas-indicadores.gas-sin-filete{border-top:0;padding-top:0}
.gas-falta{font:600 var(--t-xs) var(--t-cuerpo);color:var(--t-ojo-texto);white-space:nowrap}
.gas-fugas{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px;min-width:0}
.gas-vacio{border:1px dashed var(--t-linea);border-radius:10px;padding:12px 16px}
.gas-vacio b{font-size:13px}
.gas-vacio p{font-size:13px;color:var(--t-suave);margin:4px 0 0}
.gas-botones{display:flex;flex-wrap:wrap;gap:8px}
.gas-botones a{display:inline-flex;align-items:center;min-height:44px;padding:8px 16px;border:1px solid var(--t-linea);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);font-size:14px;font-weight:600;text-decoration:none}
.gas-botones a:hover{border-color:var(--t-acento)}
.gas-entrada{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px 16px;min-height:44px;padding:16px 20px;border:1px solid var(--t-linea);border-radius:14px;background:var(--t-sup);color:var(--t-tinta);text-decoration:none}
.gas-entrada:hover{border-color:var(--t-acento)}
.gas-entrada>span:first-child{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 240px}
.gas-entrada b{font:600 var(--t-md) var(--t-display)}
.gas-entrada small{font-size:13px;color:var(--t-suave)}
.gas-entrada-ir{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:10px;background:var(--t-acento);color:var(--t-sobre-acento);font-weight:600;font-size:14px;white-space:nowrap}
@media(max-width:760px){
.gas-toolbar{display:grid;align-items:stretch}.gas-toolbar .gas-filtros-tel{margin-bottom:0}
.gas-respuesta-fila{grid-template-columns:minmax(0,1fr)}
#gas-categorias .gas-categoria{grid-template-columns:minmax(0,1fr) auto;gap:var(--sp-2)}
#gas-categorias .gas-difference{grid-column:1/-1}
.k-selector.gas-periodos{gap:0 var(--sp-4)}
.gas-filtros-mac{display:none}.gas-filtros-tel{display:block;margin:0 0 18px;background:var(--t-sup)}
.gas-filtros-tel summary{min-height:44px;padding:12px;font-size:13px}
.gas-arriba .gas-filtros-tel .gas-ctl{border:0;margin:0;padding:12px;gap:10px}
.gas-arriba .gas-ctl label{flex-basis:40%}.gas-arriba .gas-ctl button{flex-basis:100%}
.gas-indicadores{grid-template-columns:repeat(2,minmax(0,1fr))}.gas-indicador:last-child{grid-column:1/-1}
.gas-categoria{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;padding:10px 0}.gas-categoria .gas-pista{grid-column:1/-1;grid-row:2}
.gas-cat-valor{font-size:14px}
.gas-ritmo{width:100%}.gas-abajo .gas-ritmo :is(th,td){padding:4px 2px}.gas-ritmo td{min-width:44px;height:36px}
}
`;

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const monto = (c) => (Number.isInteger(c) ? esc(pesos(c)) : `<b>⊘ sin dato</b>`);
const aun = (b, glosas) => `<p class="marca-hueco"><b class="clase">⊘ Todavía no.</b> ${esc(glosas[b.motivo] ?? b.motivo)}</p>`;
const PALABRA = Object.freeze({ arriba: "arriba de tu promedio", abajo: "abajo de tu promedio", igual: "igual que tu promedio" });
// La cubeta del modelo se llama `discrecional`; el token de color, `recortable`. UN solo puente.
const colorDeCubeta = (c) => COLOR_DE_CUBETA[c === "discrecional" ? "recortable" : c] ?? COLOR_DE_CUBETA["sin-categoria"];
const NOMBRE_DE_CUBETA = Object.freeze({ necesario: "Necesario", discrecional: "Recortable", mixto: "Mixto", deuda: "Costo de deuda", "sin-categoria": nombreDeCategoria("sin-categoria") });
const DIAS_LUN = Object.freeze(["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]);
const DIAS_CORTOS = Object.freeze(["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]);

// ── El periodo y los filtros, como viajan en la URL ──────────────────────────────────────────

function consultaDe(x, sobre = {}) {
  const p = { p: x.periodo.tipo, mes: x.periodo.mes, sem: x.periodo.semana, de: x.periodo.desde, a: x.periodo.hasta, banco: x.filtros.institucion, cat: x.filtros.categoria, ...sobre };
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (typeof v === "string" && v) q.set(k, v);
  const s = q.toString();
  return `${RUTAS.gasto}${s ? `?${s}` : ""}`;
}

function textoDePeriodo(x) {
  const p = x.periodo;
  if (p.tipo === "semana") {
    const s = x.opciones.semanas.find((w) => w.id === p.semana);
    return s ? `la semana del ${fechaCorta(s.id)}` : "la semana";
  }
  if (p.tipo === "rango") return `de ${mesCorto(p.desde)} a ${mesCorto(p.hasta)}`;
  return mesCorto(p.mes);
}

// Both filter layouts submit the same GET fields so narrowing the window cannot change the period.
function controles(x) {
  const p = x.periodo;
  const tipos = [["mes", "Por mes"], ["semana", "Por semana"], ["rango", "Rango de meses"]];
  const selector = tabs("Tipo de periodo", tipos.map(([v, text]) => ({
    href: consultaDe(x, { p: v, mes: "", sem: "", de: "", a: "" }), text, current: p.tipo === v,
  })), { className: "gas-periodos" });
  const campo = (name, nombre, valor, opciones) => `<label>${esc(nombre)}<select name="${name}" aria-label="${esc(nombre)}">${opciones.map(([v, n]) => `<option value="${esc(v)}"${v === valor ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
  const meses = x.opciones.meses.map((m) => [m, mesCorto(m)]);
  const fechas = p.tipo === "mes" ? campo("mes", "Mes", p.mes, meses)
    : p.tipo === "semana" ? campo("sem", "Semana que empieza el", p.semana, x.opciones.semanas.map((s) => [s.id, fechaCorta(s.id)]))
      : campo("de", "Desde el mes", p.desde, meses) + campo("a", "Hasta el mes", p.hasta, meses);
  const form = `<form class="gas-ctl" method="get" action="${RUTAS.gasto}">${oculto("p", p.tipo)}${fechas}`
    + campo("banco", "Banco", x.filtros.institucion ?? "", [["", "Todos los bancos"], ...x.opciones.instituciones.filter(Boolean).map((i) => [i, carpeta(i)])])
    + campo("cat", "Categoría", x.filtros.categoria ?? "", [["", "Todas las categorías"], ...x.opciones.categorias.map((c) => [c, nombreDeCategoria(c)])])
    + `<button class="k-boton" type="submit">Ver</button></form>`;
  const filtros = [textoDePeriodo(x), x.filtros.institucion ? carpeta(x.filtros.institucion) : "todos los bancos", x.filtros.categoria ? nombreDeCategoria(x.filtros.categoria) : null].filter(Boolean).join(" · ");
  return { selector, filtros: `<div class="gas-arriba" data-bloque="controles"><div class="gas-filtros-mac">${form}</div><details class="gas-filtros-tel"><summary>Filtrar · ${esc(filtros)}</summary>${form}</details></div>` };
}

const apunte = (s) => `<p class="gas-apunte">${s}</p>`;
const deDonde = (s) => `<details class="gas-origen"><summary>De dónde sale cada cifra</summary>${s}</details>`;
const panelDe = (id, titulo, glosa, cuerpo, opts) => panel(titulo, glosa, cuerpo, opts).replace('<section class="k-panel">', `<section class="k-panel" id="gas-${id}" data-bloque="${id}">`);
const indicador = (titulo, cifra, glosa) => `<div class="gas-indicador"><span class="gas-rot">${esc(titulo)}</span><span class="gas-dato">${cifra}</span><span class="gas-glosa">${glosa}</span></div>`;
// Barras horizontales del diseño (nombre | pista de 14 px | valor) sobre la escala que da quien llama.
const barras = (filas) => `<ul class="gas-categorias">${filas.map((f) => `<li class="gas-categoria"><span class="gas-cat-nombre">${f.nombre}${f.sub ? `<small>${f.sub}</small>` : ""}</span><span class="gas-pista" aria-hidden="true"><i style="width:${Math.min(100, f.pct).toFixed(2)}%;background:${f.color}"></i></span><span class="gas-cat-valor">${f.valor}</span></li>`).join("")}</ul>`;
const lista = (filas, { conFecha = false, meses = false } = {}) => `<ul class="gas-det-lista${conFecha ? " gas-det-movs" : meses ? " gas-det-meses" : ""}">${filas.map((f) => `<li>${conFecha || meses ? `<span class="gas-det-fecha">${f.fecha}</span>` : ""}<span><b>${f.que}</b>${f.sub ? `<small>${f.sub}</small>` : ""}</span><span class="gas-det-monto">${f.monto ?? ""}</span></li>`).join("")}</ul>`;
// El ESTADO VACÍO del kit (borde punteado `linea`): lo que aún no hay y qué va a aparecer.
const vacio = (titulo, que) => `<div class="gas-vacio"><b>${esc(titulo)}</b><p>${esc(que)}</p></div>`;

// ── El resumen del periodo ────────────────────────────────────────────────────────────────────

function bloqueResumen(x, banco) {
  const r = x.resumen;
  const palabra = r.parcial ? "periodo parcial; comparación con periodos completos de referencia" : r.promedio_centavos == null ? "no hay promedio contra qué comparar (falta un mes completo cargado)" : PALABRA[r.direccion];
  const filtro = [x.filtros.institucion ? `sólo ${esc(carpeta(x.filtros.institucion))}` : null, x.filtros.categoria ? `sólo ${esc(nombreDeCategoria(x.filtros.categoria))}` : null].filter(Boolean).join(" · ");
  // LA PROYECCIÓN «A ESTE RITMO» (mock aprobado 2026-11-15): sólo el mes en curso a medias, con su
  // base de días delante, y declarada como lo que es — una proyección que repite el pasado, jamás
  // una predicción. Calla donde los datos no la sostienen (mes pasado, semana, rango, día 1–2).
  const proy = r.proyeccion;
  const escala = Math.max(1, r.total_centavos, r.promedio_centavos ?? 0, proy?.proyectado_centavos ?? 0);
  const avg = r.promedio_centavos;
  const observed = r.n > 0 || !r.parcial;
  const comparison = observed && (avg != null || proy) ? ruler({ value: 100 * r.total_centavos / escala,
    here: `llevas ${pesosRedondos(r.total_centavos)}`, marks: avg == null ? [] : [{ at: 100 * avg / escala, text: `tu promedio ${pesosRedondos(avg)}` }],
    label: `Llevas ${pesosRedondos(r.total_centavos)}${avg == null ? "; sin promedio" : `; tu promedio es ${pesosRedondos(avg)}`}` }) : "";
  const lateral = comparison ? `<div class="gas-lateral">${proy ? `<div class="gas-pace"><b>A este ritmo terminarías el mes en</b> <strong>${esc(pesosRedondos(proy.proyectado_centavos))}</strong></div>` : ""}${comparison}`
    + (proy ? `<p class="gas-glosa">Sólo repite lo que va (${proy.transcurridos} de ${proy.dias_mes} días).</p>` : "") + `</div>` : "";
  const costo = banco?.ok && banco.n_meses_medidos > 0
    ? indicador("Lo que le pagas al banco", esc(pesosRedondos(banco.promedio_centavos)), `al mes · intereses, IVA y comisiones (${esc(cuantos(banco.n_meses_medidos, "mes medido", "meses medidos"))})`)
    : indicador("Lo que le pagas al banco", "⊘ Sin dato", "Faltan estados de cuenta para medirlo");
  return `<section class="k-panel gas-respuesta" id="gas-resumen" data-bloque="resumen" aria-labelledby="gas-periodo"><div class="gas-respuesta-fila"><div class="gas-principal" id="gas-llevas"><h2 class="gas-ceja" id="gas-periodo">Llevas gastado en ${esc(textoDePeriodo(x))}</h2>`
    + `<div class="gas-cifra">${(r.n || !r.parcial) ? esc(pesosRedondos(r.total_centavos)) : "⊘ sin movimientos"}</div>`
    + apunte(r.n ? `${esc(cuantos(r.n, "movimiento", "movimientos"))} en ${esc(textoDePeriodo(x))}${filtro ? ` · ${filtro}` : ""}${r.promedio_centavos != null ? ` · tu promedio es <b>${esc(pesosRedondos(r.promedio_centavos))}</b> por el mismo periodo` : ""}.` : `Nada que contar en ${esc(textoDePeriodo(x))}${filtro ? ` con ${filtro}` : ""}: ${r.parcial ? "sin observación completa para afirmar un cero." : "Sin gastos en el periodo observado completo."}`)
    + `</div>${lateral}</div>${bloqueVidaDeuda(x, costo)}`
    + deDonde(apunte(esc(palabra)) + (proy ? apunte(`<b>proyección:</b> a este ritmo (llevas ${proy.transcurridos} de ${proy.dias_mes} días), terminarías el mes en <b>${esc(pesosRedondos(proy.proyectado_centavos))}</b>. Sólo repite lo que va: no prevé quincenas, gastos grandes ni lo que falte cargar.`) : "")
      + apunte(`Referencia con los mismos filtros: ${x.referencia.meses.map(mesCorto).map(esc).join(", ") || "sin meses anteriores"}.${x.referencia.parciales.length ? " La referencia también contiene periodos sin observación completa." : ""} ${r.parcial ? "Parcial: hay días futuros o sin observación; el total no equivale a un periodo completo." : "Periodo observado completo."}`)
      + apunte("Los traspasos entre tus cuentas no entran a vida ni a deuda. La parcialidad a meses es consumo; el diferimiento, no. El costo del banco usa su propia ventana de estados, sin los filtros del periodo; su desglose está abajo. Las cifras se muestran en pesos redondos.")) + `</section>`;
}

// ── Las barras por categoría (ordenadas, con la palabra; sin semáforo, D1 = a) ───────────────

function bloqueCategorias(x) {
  const max = Math.max(1, ...x.categorias.flatMap((c) => [c.total_centavos, c.promedio_centavos ?? 0]));
  const filas = x.categorias.map((c) => {
    const sc = c.cubeta === "sin-categoria";
    const delta = c.diferencia_centavos;
    const magnitude = Math.abs(delta) < 50 ? "menos de $1" : pesosRedondos(Math.abs(delta));
    const dif = delta == null ? "sin promedio" : c.direccion === "igual" ? PALABRA.igual : `${magnitude} ${PALABRA[c.direccion]}`;
    return `<li class="gas-categoria"><span class="gas-cat-nombre"><a href="${esc(consultaDe(x, { cat: c.categoria }))}#gas-detalle"${x.filtros.categoria === c.categoria ? ' aria-current="true"' : ""} title="ver sus comercios y movimientos">${esc(nombreDeCategoria(c.categoria))}</a><small>${esc(sc ? "no se sabe en qué se fue" : NOMBRE_DE_CUBETA[c.cubeta])}</small></span>
      <span class="gas-pista" aria-hidden="true"><i style="width:${((c.total_centavos / max) * 100).toFixed(2)}%;background:${colorDeCubeta(c.cubeta)}"></i>${c.promedio_centavos != null ? `<span class="gas-raya" style="left:${(c.promedio_centavos / max * 100).toFixed(2)}%"></span>` : ""}</span>
      <span class="gas-cat-valor">${esc(pesosRedondos(c.total_centavos))}</span><small class="gas-difference">${esc(dif)}</small></li>`;
  }).join("");
  const cubetas = [...new Set(x.categorias.map((c) => c.cubeta))];
  const leyenda = `<div class="gas-clave">${cubetas.map((c) => `<span><i style="background:${colorDeCubeta(c)}"></i>${esc(NOMBRE_DE_CUBETA[c])}</span>`).join("")}<span><i class="gas-clave-raya"></i>tu promedio</span></div>`;
  return panelDe("categorias", "En qué se fue", `Por categoría · ${textoDePeriodo(x)}`,
    filas ? `${leyenda}<ul class="gas-categorias">${filas}</ul>${apunte("Toca una para ver sus comercios y movimientos abajo.")}${deDonde(apunte("Ordenadas de mayor a menor; la palabra compara contra tu promedio del mismo periodo, sin semáforo. Todas las barras y las rayas de promedio usan una escala común. Sin promedio, no hay raya. Lo sin categoría cuenta como gasto y nunca se reparte."))}`
      : `<p class="gas-aun"><b>⊘ Sin gasto</b> con esos filtros.</p>`, { sectionHeading: "gas-enque" });
}

// ── La división del periodo: a tu vida vs al servicio de deuda (mock aprobado 2026-11-15) ─────

function bloqueVidaDeuda(x, costo) {
  const vd = x.vida_deuda;
  const total = vd.consumo_centavos + vd.deuda_centavos;
  if (!total) return `<div class="gas-indicadores">${costo}</div>`;
  const pVida = Math.round((vd.consumo_centavos / total) * 100);
  const cuantosDe = (n, que) => `${n} ${n === 1 ? que : `${que}s`}`;
  return `<div data-bloque="vida-deuda" class="gas-indicadores">${indicador("A tu vida", esc(pesosRedondos(vd.consumo_centavos)), `${pVida}% del periodo · ${esc(cuantosDe(vd.n_consumo, "movimiento"))} de consumo`)}${indicador("Al servicio de deuda", esc(pesosRedondos(vd.deuda_centavos)), `${100 - pVida}% · ${esc(cuantosDe(vd.n_deuda, "pago"))}`)}${costo}</div>`
    + `<div class="gas-vdprop" role="img" aria-label="vida ${pVida} por ciento, servicio de deuda ${100 - pVida} por ciento"><i class="vida" style="width:${pVida}%"></i><i class="deuda" style="width:${100 - pVida}%"></i></div>`
    + `<div class="gas-clave"><span><i style="background:var(--t-acento)"></i>A tu vida ${pVida}%</span><span><i style="background:var(--t-deu)"></i>A deuda ${100 - pVida}%</span></div>`;
}

// ── Las alertas de alza (la evidencia dicha en una lista; sin semáforo, D1 = a) ───────────────

function bloqueAlertas(x) {
  if (!x.alertas.length) return "";
  const filas = x.alertas.map((a) => ({
    que: esc(nombreDeCategoria(a.categoria)),
    sub: `de ${esc(pesosRedondos(a.desde_centavos))} a ${esc(pesosRedondos(a.ahora_centavos))} al mes · ${esc(cuantos(a.meses_alza, "mes", "meses"))} seguidos al alza`,
    monto: `↑ ${esc(cuantos(a.meses_alza, "mes", "meses"))}`,
  }));
  return panelDe("alertas", "Alertas de alza", "meses completos seguidos al alza", lista(filas)
    + apunte("Categorías de gasto que suben mes a mes en tus meses completos. Sin semáforo: se dice la evidencia; comisiones y sin categoría no se juzgan aquí."));
}

// ── La banda de confianza: un periodo a medias se DICE antes que cualquier cifra (v3) ─────────

function bandaConfianza(x) {
  if (!x.resumen.parcial) return "";
  // El icono de aviso es el del mock aprobado (inline, stroke=currentColor en `t-ojo`): la banda se
  // lee igual que el aviso «a medias» del mock, con su acción a la bandeja.
  return `<p class="gas-conf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg> <b>${esc(textoDePeriodo(x))} está a medias.</b> Hay días sin observación (futuros o sin su estado cargado): las cifras de este periodo pueden crecer, y la comparación contra tu promedio usa periodos completos de referencia. <a class="k-action" href="${LISTA_DE_LA_BANDEJA}">Ir a la bandeja →</a></p>`;
}

// ── La matriz: categoría × semana del mes (o × mes del rango) ─────────────────────────────────

/** El domingo (ISO) de la semana cuyo lunes es `lunesIso`. */
const domingoDe = (lunesIso) => {
  const d = new Date(`${lunesIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};

function bloqueMatriz(x) {
  const m = x.matriz;
  if (!m) return "";
  const etiquetaCol = (c) => (m.unidad === "semana" ? `${fechaCorta(c.id)}–${fechaCorta(domingoDe(c.id))}` : mesCorto(c.id));
  // El encabezado de cada semana ES un enlace: tocarla cambia el periodo a esa semana.
  const encabezado = m.columnas.map((c) => {
    const asterisco = c.parcial ? " *" : "";
    const titulo = `${etiquetaCol(c)}${c.parcial ? " (sin observación completa)" : ""}`;
    const contenido = `<th class="num" title="${esc(titulo)}">${m.unidad === "semana" && c.visto ? `<a href="${consultaDe(x, { p: "semana", sem: c.id, mes: "" })}">${esc(etiquetaCol(c))}${asterisco}</a>` : esc(etiquetaCol(c) + asterisco)}</th>`;
    return contenido;
  }).join("");
  const max = Math.max(1, ...m.filas.flatMap((f) => f.celdas.filter((v) => v != null)));
  const celda = (v) => (v == null ? `<td class="num hueco" title="sin observación: no se puede afirmar un cero">⊘</td>` : `<td class="num" style="background:color-mix(in srgb,var(--t-acento) ${(10 + Math.max(0, Math.min(1, v / max)) * 45).toFixed(1)}%,var(--t-sup))">${esc(pesosRedondos(v))}</td>`);
  const fila = (f) => {
    const nombre = f.categoria
      ? `<th><a href="${consultaDe(x, { cat: f.categoria })}#gas-detalle" title="ver sus comercios y movimientos">${esc(nombreDeCategoria(f.categoria))}</a></th>`
      : `<th>todo lo demás <span class="gas-pal">(${f.n} ${f.n === 1 ? "categoría" : "categorías"})</span></th>`;
    return `<tr>${nombre}${f.celdas.map(celda).join("")}<td class="num"><b>${esc(pesosRedondos(f.total_centavos))}</b></td></tr>`;
  };
  return panelDe("matriz", m.unidad === "semana" ? "Semana a semana" : "Mes a mes", `${textoDePeriodo(x)} · ⊘ sin observar`,
    `<div class="tabla"><table class="gas-mat">
<thead><tr><th></th>${encabezado}<th class="num">total</th></tr></thead>
<tbody>${m.filas.map(fila).join("\n")}</tbody>
<tfoot><tr><th>total</th>${m.totales.map(celda).join("")}<td class="num"><b>${esc(pesosRedondos(x.resumen.total_centavos))}</b></td></tr></tfoot>
</table></div>`
    + apunte(m.unidad === "semana" ? "Toca el rango de una semana para verla como periodo; toca una categoría para bajar a sus comercios y movimientos." : "Toca una categoría para bajar a sus comercios y movimientos.")
    + deDonde(apunte("* = sin observación completa; ⊘ = sin observación (no se puede afirmar un cero); $0 = observado sin gasto de esa categoría. Los importes se muestran en pesos redondos; los totales conservan el cálculo al centavo. Las demás categorías se agrupan en «todo lo demás».")));
}

// ── La tendencia: barras apiladas por categoría con el color de su cubeta (la excepción de JS) ─

// Cada categoría es un tramo de la barra; se apilan por cubeta para que el color se lea como el
// diseño (necesario, recortable, mixto, sin categoría) y cada tramo se puede aislar con su chip.
const ORDEN_DE_CUBETA = Object.freeze(["necesario", "discrecional", "mixto", "sin-categoria", "deuda"]);
const rangoDeCubeta = (c) => (ORDEN_DE_CUBETA.includes(c) ? ORDEN_DE_CUBETA.indexOf(c) : ORDEN_DE_CUBETA.length);

function bloqueTendencia(x) {
  const t = x.tendencia;
  const semana = t.unidad === "semana";
  const glosa = `${semana ? "semana a semana · últimas 12" : "mes a mes · últimos 12"} · * parcial`;
  if (!t.series.length) return panelDe("tendencia", "La tendencia", glosa, `<p class="gas-aun"><b>⊘ Sin series que dibujar</b> con esos filtros.</p>`);
  const nombreDe = (p) => (semana ? fechaCorta(p.id) : mesCorto(p.id).split(" ")[0]);
  const orden = [...t.series].sort((a, b) => rangoDeCubeta(a.cubeta) - rangoDeCubeta(b.cubeta) || nombreDeCategoria(a.categoria).localeCompare(nombreDeCategoria(b.categoria), "es"));
  const series = orden.map((s) => ({ nombre: nombreDeCategoria(s.categoria), color: colorDeCubeta(s.cubeta), datos: s.datos, atributo: `data-serie-tendencia="${esc(s.categoria)}"` }));
  // Un subperiodo donde NINGUNA serie tiene dato es un hueco (caja punteada), jamás una barra baja.
  const huecos = t.puntos.flatMap((p, i) => (t.series.every((s) => s.datos[i] == null) ? [{ indice: i, motivo: "sin observación: no se puede afirmar un cero" }] : []));
  const parciales = t.puntos.flatMap((p, i) => (p.parcial && !huecos.some((h) => h.indice === i) ? [i] : []));
  // LA LÍNEA «TU MEDIA»: el promedio mensual de la ventana de referencia (mismos filtros), SÓLO en la
  // unidad «mes»; guionada y con su rótulo directo. El JS no la aísla (no lleva atributo de serie).
  const conMedia = !semana && Number.isInteger(x.media_mensual_centavos) && x.media_mensual_centavos > 0;
  const linea = conMedia ? { nombre: "tu media", color: "var(--t-tinta)", punteada: true, datos: t.puntos.map(() => x.media_mensual_centavos), etiqueta: `tu media ${pesosRedondos(x.media_mensual_centavos)}` } : null;
  const figura = svgBarrasApiladas({ meses: t.puntos.map((p) => p.id), etiquetas: t.puntos.map(nombreDe), series, linea, huecos, actuales: parciales,
    titulo: semana ? "Semana a semana (últimas 12)" : "Mes a mes (últimos 12)", montos: true, sinTitulo: true, sinLeyenda: true });
  const cubetas = [...new Set(orden.map((s) => s.cubeta))];
  const clave = `<div class="gas-clave">${cubetas.map((c) => `<span><i style="background:${colorDeCubeta(c)}"></i>${esc(NOMBRE_DE_CUBETA[c] ?? NOMBRE_DE_CUBETA["sin-categoria"])}</span>`).join("")}${conMedia ? `<span><i class="gas-clave-guion"></i>tu media</span>` : ""}</div>`;
  const chips = `<div class="gas-solo" data-leyenda-tendencia><span class="gas-glosa">Ver sólo:</span>${orden.map((s) => `<button type="button" class="gas-chip" data-cat="${esc(s.categoria)}" aria-pressed="false"><i style="background:${colorDeCubeta(s.cubeta)}"></i>${esc(nombreDeCategoria(s.categoria))}</button>`).join("")}</div>`;
  const sinObservar = huecos.map((h) => nombreDe(t.puntos[h.indice]));
  return panelDe("tendencia", "La tendencia", glosa, figura + clave + chips
    + apunte(`Toca una categoría para ver sólo ella; tócala otra vez para volver.${sinObservar.length ? ` ${esc(sinObservar.join(", "))} no ${sinObservar.length === 1 ? "tiene" : "tienen"} observación: se dibuja hueco (⊘), nunca como un periodo barato.` : ""}`)
    + deDonde(apunte(`Cada categoría es un tramo de la barra, con el color de su cubeta. ⊘ (caja punteada) = sin observación, jamás un cero. * y la barra más clara = periodo parcial o sin observación completa.${conMedia ? " La línea guionada es tu media mensual de la referencia, con los mismos filtros." : ""} La tendencia cubre toda tu historia (hasta 12 ${semana ? "semanas" : "meses"}), no sólo el periodo elegido. Importes en pesos redondos.`)));
}

// ── Por banco: barras sobre UNA escala común (el color es el acento: un banco no es cubeta) ───

function bloqueBancos(x) {
  if (!x.bancos.length) return panelDe("bancos", "Por banco", textoDePeriodo(x), `<p class="gas-aun"><b>⊘ Sin gasto</b> con esos filtros.</p>`);
  const max = Math.max(1, ...x.bancos.map((b) => b.total_centavos));
  const nombre = (b) => esc(b.institucion ? carpeta(b.institucion) : "sin carpeta");
  const filas = x.bancos.map((b) => ({ nombre: nombre(b), sub: esc(b.principales.map((p) => nombreDeCategoria(p.categoria)).join(", ")), pct: (b.total_centavos / max) * 100, color: "var(--t-acento)", valor: esc(pesosRedondos(b.total_centavos)) }));
  const desglose = x.bancos.map((b) => `<h4 class="gas-sub">${nombre(b)}</h4>`
    + lista([...b.cuentas.map((c) => ({ que: `<span title="${esc(c.institucion ?? "")}">${esc(carpeta(c.institucion))}</span>`, sub: "carpeta", monto: esc(pesosRedondos(c.total_centavos)) })),
      ...b.principales.map((p) => ({ que: categoria(p.categoria), sub: "categoría", monto: esc(pesosRedondos(p.total_centavos)) }))])).join("");
  return panelDe("bancos", "Por banco", textoDePeriodo(x), barras(filas)
    + `<details class="gas-origen"><summary>Por carpeta y categoría</summary>${desglose}</details>`);
}

// ── El mapa de calor del ritmo ────────────────────────────────────────────────────────────────

function bloqueCalor(x) {
  const c = x.calor;
  const tope = Math.max(1, c.tope_centavos);
  const filas = DIAS_CORTOS.map((nom, d) => `<tr><th>${nom}</th>${c.celdas[d].map((v, s) => {
    const titulo = `${DIAS_LUN[d]} · semana ${s + 1}`;
    if (v == null) return `<td class="hueco" title="${esc(`${titulo}: ${c.estados[d][s]}`)}">${c.estados[d][s] === "futuro" ? "→" : "⊘"}</td>`;
    const fondo = v > 0 ? ` style="background:color-mix(in srgb,var(--t-acento) ${(10 + Math.min(1, v / tope) * 45).toFixed(1)}%,var(--t-sup))"` : "";
    return `<td${fondo} title="${esc(`${titulo}: ${pesosRedondos(v)} en promedio por día · ${coberturaDeCalor(c, d, s)}`)}">${esc(pesosRedondos(v))}${c.estados[d][s] === "parcial" ? "*" : ""}</td>`;
  }).join("")}</tr>`).join("");
  const base = c.base === "pago" ? `Te pagan el ${c.dias_de_pago.join(" y el ")}; el mapa agrupa los días 1–7, 8–14, 15–21, 22–28 y 29–31.` : "Tu registro no dice qué días te pagan.";
  return panelDe("ritmo", "El ritmo", "día de la semana × semana del mes · gasto libre",
    `<div class="tabla"><table class="gas-mat gas-ritmo"><thead><tr><th></th>${[1, 2, 3, 4, 5].map((s) => `<th>sem ${s}</th>`).join("")}</tr></thead><tbody>${filas}</tbody></table></div>`
    + apunte(`Más oscuro = más gasto libre por día. Si el gasto se dispara tras el pago se ve aquí. ${esc(base)}`)
    + deDonde(apunte(`Gasto libre (recortable, mixto y sin categoría), promedio por día, en ${esc(textoDePeriodo(x))}. ⊘ = sin observación o fuera del periodo; → = futuro; $0 = día observado sin gasto libre; * = celda con días sin observar (cuántos, al pasar el puntero). Importes en pesos redondos.`)));
}

// ── Los hábitos dichos en frases, cada uno con su evidencia a la vista ────────────────────────

const FRASE_DE_HABITO = Object.freeze({
  "dia-caro": (h) => `Los <b>${esc(enPlural(DIAS_LUN[h.dia_mas]))}</b> gastas <b>${(h.veces_x100 / 100).toFixed(1)}×</b> lo de un ${esc(DIAS_LUN[h.dia_menos])}, de gasto libre.`,
  "tendencia-tres-meses": (h) => `<b>${esc(nombreDeCategoria(h.categoria))}</b> sube <b>tres meses seguidos</b>: ${h.valores_centavos.map((v) => esc(pesosRedondos(v))).join(" → ")}.`,
  "disparo-tras-pago": (h) => `En los <b>tres días después del pago</b> gastas <b>${h.pct} % más por día</b> que en los días 4 a 12 de la quincena, de gasto libre.`,
  "concentracion-comercio": (h) => `En <b>${esc(nombreDeCategoria(h.categoria))}</b>, <b>${esc(h.comercio)}</b> se lleva el <b>${h.pct} %</b> (${esc(pesosRedondos(h.total_centavos))} en la ventana). Si recortas un solo lugar, es ese.`,
  "sin-categoria-alta": (h) => `El <b>${(h.pct_x10 / 10).toFixed(1)} %</b> de tu gasto (${esc(pesosRedondos(h.total_centavos))}) está <b>sin categoría</b>: no se sabe en qué se fue. Categorizarlo puede mover varias de estas cifras.`,
});
// «Los sábados», «los lunes»: el nombre del día en plural (los que ya acaban en «s» no cambian).
function enPlural(dia) { return dia.endsWith("s") ? dia : `${dia}s`; }
// Las comparaciones de RITMO (un día contra otro) van por día; las demás, en el total de su ventana.
const POR_DIA = Object.freeze(["dia-caro", "disparo-tras-pago"]);

function panelDeHabito(h) {
  const e = h.evidencia;
  const filas = e ? (e.comparacion ?? e.filas) : [];
  const max = Math.max(1, ...filas.map((f) => f.centavos));
  const nombre = (f) => (f.dia != null ? DIAS_LUN[f.dia] : f.mes ? mesCorto(f.mes) : f.categoria ? nombreDeCategoria(f.categoria) : f.comercio ?? f.nombre);
  const evidencia = barras(filas.map((f) => ({
    nombre: esc(nombre(f)), sub: f.dias != null ? esc(cuantos(f.dias, "día observado", "días observados")) : "", pct: (f.centavos / max) * 100,
    color: f.categoria === "sin-categoria" ? colorDeCubeta("sin-categoria") : "var(--t-acento)",
    valor: `${esc(pesosRedondos(f.centavos))}${POR_DIA.includes(h.clase) ? "/día" : ""}`,
  })));
  const ventana = e ? `${esc(periodoDeGasto(e.periodo))}${e.filtros.institucion ? ` · banco ${esc(carpeta(e.filtros.institucion))}` : ""}${e.filtros.categoria ? ` · ${esc(nombreDeCategoria(e.filtros.categoria))}` : ""}` : "";
  return `<section class="k-panel gas-habito" id="gas-evidencia-${h.clase}"><p class="gas-frase">${FRASE_DE_HABITO[h.clase](h)}</p>${evidencia}`
    + (e ? `<details class="gas-origen"><summary>Ver la evidencia</summary>${apunte(`${ventana}. Sólo días observados; ${POR_DIA.includes(h.clase) ? "importes promedio por día" : "importes en el total de la ventana"}, en pesos redondos.`)}</details>` : "")
    + `</section>`;
}

function bloqueHabitos(x) {
  const cuerpo = x.habitos.length
    ? `<div class="k-par">${x.habitos.map(panelDeHabito).join("")}</div>`
      + apunte("Frases de reglas simples sobre tus últimos doce meses (un día contra otro, tres meses seguidos, días desde tu pago). Sólo son patrones: tú decides qué es hábito.")
    : x.habitos_estado === "historia-insuficiente"
      ? `<p class="marca-hueco"><b>⊘ Todavía no hay patrones que decir.</b> Faltan tres meses de historia para buscar patrones.</p>`
      : `<p class="gas-aun"><b>⊘ Todavía no hay patrones que decir.</b> Hay historia, pero no se encontró un patrón con evidencia suficiente.</p>`;
  return `<div class="gas-grupo" id="gas-habitos" data-bloque="habitos">${cuerpo}</div>`;
}

// ── El detalle: categoría → comercio → movimientos (sólo la Mac, recibo 0328) ─────────────────

function bloqueDetalle(x) {
  if (!x.filtros.categoria) {
    return panelDe("detalle", "Comercios y movimientos", "sólo en esta pantalla de la Mac",
      apunte("Elige una categoría arriba (en las barras o en el filtro) para ver en qué comercios se fue y los movimientos."));
  }
  const d = x.detalle;
  if (!d) return panelDe("detalle", "Comercios y movimientos", textoDePeriodo(x), `<p class="gas-aun"><b>⊘ Sin movimientos</b> de ${esc(nombreDeCategoria(x.filtros.categoria))} en ${esc(textoDePeriodo(x))}.</p>`);
  const comercios = d.comercios.map((c) => `<li><span><b>${esc(c.comercio)}</b><small>${esc(cuantos(c.n, "movimiento", "movimientos"))}</small></span><span class="gas-det-monto">${esc(pesosRedondos(c.total_centavos))}</span></li>`).join("");
  const movimientos = d.movimientos.map((f) => `<li><span class="gas-det-fecha">${fecha(f.fecha)}<small>${hora(f.hora)}</small></span><span><b>${esc(f.descripcion)}</b><small><span title="${esc(f.institucion ?? "")}">${esc(carpeta(f.institucion))}</span> · ${procedencia(f)}</small></span><span class="gas-det-monto">${esc(pesosRedondos(f.monto_centavos))}</span></li>`).join("");
  return panelDe("detalle", `${nombreDeCategoria(d.categoria)}: comercios y movimientos`, `${textoDePeriodo(x)} · ${pesosRedondos(d.total_centavos)} · sólo en esta pantalla de la Mac`,
    `<a class="gas-quitar" href="${esc(consultaDe(x, { cat: "" }))}#gas-detalle">← quitar el filtro de categoría</a>`
    + `<div class="k-par"><div class="gas-det-col"><h4>Sus comercios principales</h4><ul class="gas-det-lista">${comercios}</ul></div>`
    + `<div class="gas-det-col"><h4>Movimientos${d.n_movimientos > d.movimientos.length ? ` (los ${d.movimientos.length} más recientes de ${d.n_movimientos})` : ""}</h4><ul class="gas-det-lista gas-det-movs">${movimientos}</ul></div></div>`
    + deDonde(apunte("Importes en pesos redondos. Se conservan las fechas, las horas, la descripción y el origen de cada movimiento; los totales se calculan al centavo.")));
}

// ── Lo que puedes mover: lo recortable y lo que le pagas al banco ─────────────────────────────

function fraseDeRecorte(f) {
  const fechaTxt = f.meses_direccion === "antes" ? `te deja libre ${cuantos(f.meses, "mes", "meses")} antes`
    : f.meses_direccion === "despues" ? `te deja libre ${cuantos(f.meses, "mes", "meses")} después`
      : f.meses_direccion === "igual" ? "no mueve tu fecha de libre de deudas" : "no se pudo comparar tu fecha";
  const interes = f.interes_direccion === "menos" ? ` y te ahorra ${esc(pesosRedondos(f.interes_centavos))} de interés`
    : f.interes_direccion === "mas" ? ` y pagas ${esc(pesosRedondos(f.interes_centavos))} más de interés` : "";
  return `${fechaTxt}${interes}`;
}

function bloqueRecortable(g, glosas) {
  const r = g.recortable;
  const titulo = "Lo recortable, por lo que te adelanta la fecha";
  if (!r.ok) return panelDe("recortable", titulo, "", aun(r, glosas));
  const fila = (f) => `<li><span><b>${categoria(f.categoria)}</b><small>a la mitad${Number.isInteger(f.libera_centavos) ? `: ${esc(pesosRedondos(f.libera_centavos))} menos al mes` : ""} → ${fraseDeRecorte(f)}${f.motivo ? ` · ${esc(glosas[f.motivo] ?? f.motivo)}` : ""}</small></span>`
    + (f.escenario ? `<form method="post" action="${RUTAS.escenario}">${Object.entries(f.escenario).map(([k, v]) => oculto(k, v)).join("")}<button class="k-boton" type="submit">Verlo en Plan →</button></form>` : "")
    + `</li>`;
  return panelDe("recortable", titulo, `a la mitad de lo que tu nivel le deja · hoy: libre en ${r.libre_en ? mesCorto(r.libre_en) : "⊘ sin fecha"}`,
    `<ul class="gas-det-lista gas-recortes">${r.filas.map(fila).join("")}</ul>`
    + apunte(`Cada renglón es la MISMA simulación de Plan, con esa categoría al ${r.pct} % en vez del ${r.nivel_pct} % de tu nivel. Mirar no guarda nada.`));
}

function bloqueBanco(g, glosas) {
  const b = g.banco;
  const titulo = "Lo que le pagas al banco";
  if (!b.ok) return panelDe("banco", titulo, "", aun(b, glosas));
  const indicadores = b.n_meses_medidos
    ? indicador("Al mes", esc(pesosRedondos(b.promedio_centavos)), `promedio de ${esc(cuantos(b.n_meses_medidos, "mes medido", "meses medidos"))}`)
      + indicador("En esos meses", esc(pesosRedondos(b.total_centavos)), "intereses, IVA y comisiones")
    : indicador("Al mes", "⊘ Sin dato", "ningún mes tiene estado de cuenta todavía");
  const meses = b.meses.map((m) => (m.estados
    ? { fecha: esc(mesCorto(m.mes)), que: `Intereses ${esc(pesosRedondos(m.intereses_centavos))} · IVA ${esc(pesosRedondos(m.iva_centavos))}`, sub: `Comisiones ${esc(pesosRedondos(m.comisiones_centavos))}`, monto: esc(pesosRedondos(m.total_centavos)) }
    : { fecha: esc(mesCorto(m.mes)), que: "sin estado de cuenta todavía", sub: "los intereses de este mes los dice el estado cuando llegue", monto: `<span class="gas-falta">⊘ falta dato</span>` }));
  const tarjetas = b.tarjetas.map((t) => ({ que: esc(t.tarjeta), sub: `intereses ${esc(pesosRedondos(t.intereses_centavos))} · IVA ${esc(pesosRedondos(t.iva_centavos))}`, monto: esc(pesosRedondos(t.total_centavos)) }));
  return panelDe("banco", titulo, "intereses e IVA de tus estados · comisiones aparte",
    `<div class="gas-indicadores gas-sin-filete">${indicadores}</div>`
    + lista(meses, { meses: true })
    + (b.n_mixtos ? apunte(`${esc(cuantos(b.n_mixtos, "cargo mezcla", "cargos mezclan"))} interés e IVA sin separarlos: quedan fuera de las sumas.`) : "")
    + (b.problemas ? apunte(`${esc(cuantos(b.problemas, "tarjeta no se pudo atar", "tarjetas no se pudieron atar"))} a su carpeta: sus intereses no están aquí.`) : "")
    + (tarjetas.length ? `<details class="gas-origen"><summary>Por tarjeta</summary>${lista(tarjetas)}</details>` : "")
    + deDonde(apunte(`Intereses e IVA como los imprime cada estado de cuenta; comisiones, lo demás de «${esc(nombreDeCategoria("gasto.comisiones"))}». Importes en pesos redondos; las sumas se hacen al centavo.`)));
}

// ── Fugas: la tarjeta a «Suscripciones y comisiones» y un panel por las fugas que quedan ──────
//
// UN SOLO JUEZ (D1 = a, `SPEC-app-local§suscripciones`): lo recurrente y los cambios de precio se
// mudaron a su pantalla, que los juzga con el detector que separa carpetas y lee la observación.
// Aquí quedan las fugas que no son de cada mes: posibles dobles, nuevos y compras nuevas a meses.

const RENGLON_DE_FUGA = Object.freeze({
  "posible-doble": (f) => ({ fecha: fecha(f.fecha), que: esc(f.comercio), sub: `cobró dos veces: el ${fecha(f.fecha)} y el ${fecha(f.fecha_2)}. Revisa si es un cobro doble.`, monto: esc(pesosRedondos(f.importe_centavos)) }),
  nuevo: (f) => ({ fecha: fecha(f.fecha), que: esc(f.comercio), sub: `es nuevo · ${esc(cuantos(f.n, "movimiento", "movimientos"))}`, monto: esc(pesosRedondos(f.total_centavos)) }),
  "msi-nueva": (f) => ({ fecha: esc(mesCorto(f.periodo).split(" ")[0]), que: `Compra nueva a meses en ${esc(f.tarjeta)}`, sub: `${esc(cuantos(f.plazo, "mes", "meses"))} · te compromete ${esc(cuantos(f.restantes, "mes más", "meses más"))}`, monto: f.mensualidad_centavos != null ? `${esc(pesosRedondos(f.mensualidad_centavos))}<small>al mes</small>` : `<span class="gas-falta">⊘ sin mensualidad</span>` }),
});
const TITULO_DE_FUGA = Object.freeze({ "posible-doble": "Posibles cobros dobles", nuevo: "Nuevos en los últimos 60 días", "msi-nueva": "Compras nuevas a meses" });

/** La tarjeta de entrada: lo que se cobra solo vive en su pantalla (sólo un enlace: aquí no se juzga). */
const ENTRADA_SUSCRIPCIONES = `<a class="gas-entrada" href="${RUTAS.suscripciones}" data-entrada="suscripciones"><span><b>Suscripciones y comisiones</b><small>Lo que se cobra solo cada mes, cuánto te cuesta al año y qué decides con cada cargo. Lo recurrente y los cambios de precio viven ahí.</small></span><span class="gas-entrada-ir">Revisarlos →</span></a>`;

function bloqueFugas(g, glosas) {
  const f = g.fugas;
  if (!f.ok) return `<div class="gas-grupo" id="gas-fugas" data-bloque="fugas">${ENTRADA_SUSCRIPCIONES}${aun(f, glosas)}</div>`;
  const glosa = { "posible-doble": `mismo comercio e importe a ${f.dias_doble} días o menos`, nuevo: "comercios que no habías pagado", "msi-nueva": "las que empezaron en la ventana" };
  const paneles = Object.keys(TITULO_DE_FUGA).map((clase) => {
    const l = f.lista.filter((x) => x.clase === clase);
    return panel(TITULO_DE_FUGA[clase], glosa[clase], l.length ? lista(l.map(RENGLON_DE_FUGA[clase]), { conFecha: true }) : vacio("Ninguno", "Cuando aparezca uno, aquí lo verás."));
  }).join("");
  const sinLector = f.msi_sin_lector.length
    ? apunte(`Las compras a meses de ${esc(f.msi_sin_lector.map((x) => x.tarjeta).join(", "))} no se leen todavía de su estado: si hubo una nueva, aquí no sale.`) : "";
  return `<div class="gas-grupo" id="gas-fugas" data-bloque="fugas">${ENTRADA_SUSCRIPCIONES}<div class="gas-fugas">${paneles}</div>${sinLector}`
    + apunte(`Doble: el mismo comercio e importe a ${f.dias_doble} días o menos. Sólo son patrones: tú decides qué es fuga. Importes en pesos redondos.`) + `</div>`;
}

// ── Lo que esta pantalla no ve ────────────────────────────────────────────────────────────────

function bloqueCiegos(g) {
  const c = g.ciegos;
  const s = c.sin_categoria;
  const pct = s?.proporcion?.ventana != null ? `${s.proporcion.ventana} % de tu gasto` : "";
  const sinCat = panel(nombreDeCategoria("sin-categoria"), pct, (s
    ? apunte(`<b>${esc(pesosRedondos(s.mes_centavos))}</b> este mes · ${esc(pesosRedondos(s.promedio_centavos))} de promedio. No se sabe en qué se fue: cuenta como gasto y puede ser de cualquier categoría.`)
    : `<p class="marca-hueco"><b>⊘ ${esc(nombreDeCategoria("sin-categoria"))}:</b> no se pudo medir.</p>`)
    + `<p class="gas-botones"><a href="${RUTAS.grupos}">Categorízalo en Grupos →</a> <a href="${RUTAS.cola}?c=pendientes">Los mayores primero →</a></p>`);
  const efectivo = panel("Efectivo retirado", "el retiro dice cuánto, no en qué", c.efectivo
    ? apunte(`<b>${esc(pesosRedondos(c.efectivo.mes_centavos))}</b> este mes · ${esc(pesosRedondos(c.efectivo.promedio_centavos))} de promedio.`)
    : apunte("Ninguno en tu ventana."));
  const carpetas = c.carpetas.map((x) => ({ que: `<span title="${esc(x.institucion ?? "")}">${esc(carpeta(x.institucion) || "sin carpeta")}</span>`, sub: x.provisional ? "estado de cuenta + lo provisional del export" : "estado de cuenta", monto: fecha(x.hasta) }));
  const hasta = panel("Hasta dónde llega cada carpeta", "lo posterior a su último estado no está", carpetas.length ? lista(carpetas) : `<p class="gas-aun"><b>⊘ Sin movimientos.</b></p>`);
  return `<div class="gas-grupo" id="gas-ciegos" data-bloque="ciegos"><div class="k-par"><div class="gas-columna">${sinCat}${efectivo}</div>${hasta}</div></div>`;
}

/**
 * Una franja PLEGADA: lo que no responde «¿en qué se fue mi dinero?» queda a un toque, no a cuatro pantallas de
 * desplazamiento (FINC-101: la pantalla medía ~5 000 px). El contenido sigue en el HTML; sólo nace cerrado.
 */
const franjaPlegada = (id, titulo, glosa, cuerpo) => `<details class="k-franja gas-plegable" data-franja="${esc(id)}">`
  + `<summary><h2 id="${esc(id)}">${esc(titulo)}</h2><span class="k-glosa">${esc(glosa)}</span></summary>${cuerpo}</details>`;

// ── La página ─────────────────────────────────────────────────────────────────────────────────

export function paginaGasto(e) {
  const g = e.gasto;
  const x = g.explorar;
  const ctl = x?.ok ? controles(x) : { selector: "", filtros: "" };
  const explorar = x?.ok
    ? `<div class="gas-arriba"><div class="gas-toolbar">${ctl.selector}${ctl.filtros}</div>${bandaConfianza(x)}${bloqueResumen(x, g.banco)}`
      + `${bloqueCategorias(x)}<div class="k-par">${bloqueMatriz(x)}${bloqueDetalle(x)}</div></div>`
      + `<div class="gas-abajo">${franja("gas-como", "Cómo vas", "mes a mes, por día y por banco", `<div class="k-par"><div class="gas-columna">${bloqueTendencia(x)}${bloqueAlertas(x)}</div><div class="gas-columna">${bloqueCalor(x)}${bloqueBancos(x)}</div></div>`)}`
      + `${franjaPlegada("gas-dicen", "Lo que tus datos dicen", "hábitos, con su evidencia", bloqueHabitos(x))}</div>`
    : `<p class="marca-hueco" data-bloque="explorar"><b class="clase">⊘ Todavía no.</b> ${esc(e.glosas[x?.motivo] ?? x?.motivo ?? "")}</p>`;
  return pagina({
    actual: "gasto",
    titulo: "finco · tu gasto",
    encabezado: "Tu gasto",
    ceja: `${x?.ok ? `${textoDePeriodo(x)} · ` : ""}sólo lectura`,
    lado: `<a class="k-volver" href="${RUTAS.ordenarCompras}">Ordenar compras →</a>`,
    cuerpo: explorar
      + `<div class="gas-abajo">${franjaPlegada("gas-mover", "Lo que puedes mover", "recortes y lo que le pagas al banco", `<div class="k-par">${bloqueRecortable(g, e.glosas)}${bloqueBanco(g, e.glosas)}</div>`)}`
      + franjaPlegada("gas-fuga", "Fugas", "lo que se cobra solo y lo que no reconoces", bloqueFugas(g, e.glosas))
      + franjaPlegada("gas-nove", "Lo que esta pantalla no ve", "sin categoría, efectivo y hasta dónde llega cada carpeta", bloqueCiegos(g)) + `</div>`
      + `<script src="${RUTAS.gastoJs}" defer></script>`,
    acuse: e.acuse ?? null,
    huecos: e.huecos ?? [],
    css: CSS + CSS_ARRIBA,
  });
}

/** El JavaScript ACOTADO de esta pantalla (ver la cabecera): el texto exacto que `/gasto.js` sirve. */
export { JS_GASTO_CLIENTE };

// PP2: la puerta compone el kit; los conteos y grupos llegan resueltos del acto.
export function paginaOrdenarCompras(e) {
  const c = e.compras, cobertura = c.cobertura;
  const enlaces = `<p class="gas-botones"><a class="k-volver" href="${RUTAS.grupos}">Sesión de grupos · todos los meses →</a> <a class="k-volver" href="${RUTAS.cola}?c=pendientes">Categorizar una por una →</a></p>`;
  const avance = cobertura
    ? `<p><strong>${Math.round(cobertura.pct)} % con categoría · ${cobertura.por_ordenar} por ordenar</strong></p><p>De ${cobertura.movimientos} movimientos observados en ${esc(mesCorto(c.mes))}. El porcentaje cuenta movimientos, no importes.</p>`
    : `<p class="marca-hueco">⊘ Sin datos para ${esc(mesCorto(c.mes))}. No se puede medir el avance.</p>`;
  const lista = c.grupos === null ? '' : c.grupos.length
    ? `<ul class="oc-lista">${c.grupos.map((g) => `<li><b>${esc(g.nombre)}</b><span>${g.n} movimientos</span></li>`).join('')}</ul>`
    : '<p>No hay grupos por comercio en este mes. Puedes revisar los movimientos uno por uno.</p>';
  return pagina({ actual: 'gasto', titulo: 'finco · ordenar compras', encabezado: 'Ordenar compras', ceja: 'Tu gasto',
    lado: `<form method="get" action="${RUTAS.ordenarCompras}"><label>Mes <input type="month" name="mes" value="${esc(c.mes)}" required></label><button type="submit">Ver mes</button></form>`,
    debajo: `<a class="k-volver" href="${RUTAS.gasto}">Ver tu gasto →</a>`,
    cuerpo: franja('oc-avance', mesCorto(c.mes), 'una actividad de cada semana', panel('Con categoría', '', avance))
      + franja('oc-grupos', 'Por comercio', 'los grupos más grandes primero', panel('Tus compras', '', lista + enlaces))
      + `<details><summary>Más opciones de Categorizar</summary><p>${[[RUTAS.reglas, 'Tus reglas'], [RUTAS.propuestas, 'Propuestas del sistema'], [RUTAS.aplicar, 'Aplicar al libro'], [RUTAS.vivienda, 'Vivienda'], [RUTAS.cola + '?c=sueltas', 'Transferencias sueltas'], [RUTAS.cola + '?c=liquidacion', 'Lo que entró a tus cuentas'], [RUTAS.cola + '?c=finiquito', 'Lo que entró a tus tarjetas'], [RUTAS.cola + '?c=boda', 'La boda']].map(([r, t]) => `<a class="k-volver" href="${esc(r)}">${esc(t)} →</a>`).join(' ')}</p></details>`
      + '<p>Lo que queda por ordenar sigue visible en Tu gasto como «sin categoría».</p>'
      + (e.salud ? enHoja(bloqueSinCategoria(e.salud)) : ''),
    css: `${CSS_SALUD}\n` + '.oc-lista{list-style:none;padding:0;margin:0}.oc-lista li{display:flex;flex-wrap:wrap;gap:8px 24px;justify-content:space-between;padding:16px 0;border-bottom:1px solid var(--t-linea);overflow-wrap:anywhere}.oc-lista b{min-width:0}.oc-lista span{color:var(--t-suave)}',
  });
}
