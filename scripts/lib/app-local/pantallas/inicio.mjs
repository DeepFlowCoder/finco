// app-local/pantallas/inicio — the guided start: ONE panel, «Tu tablero se arma con tres cosas», for a household
// that has not brought in its first data. PURE view, no JavaScript, nothing is calculated here.
//
// It states the three things the board is built from (income · accounts, cards and loans · the first statement),
// how many are done, and which missing step comes next. The sections of the
// board that need a missing step are not drawn empty: each is ONE short dashed line that says which step makes it
// appear. That line is the declared gap (AGENTS.md, coverage rule): the page draws no figure, so it never draws a
// $0, an empty chart axis or a progress bar that is not a count of finished steps.
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";

const TOTAL_DE_PASOS = 3;

/** The three steps, in the order they are done. `hecho` is read from the facts by `estadoDelInicio`. */
const PASOS = Object.freeze([
  { n: 1, clave: "ingreso", titulo: "Tu ingreso", porque: "Con él salen «A deudas al mes» y «Libre de deudas».",
    boton: "Agregar ingreso", href: `${RUTAS.registroIngreso}?desde=inicio` },
  { n: 2, clave: "cosas", titulo: "Tus cuentas, tarjetas y préstamos", porque: "Lo que vence y cuánto debes.",
    boton: "Agregar una cuenta", alta: "cuenta", otras: [["tarjeta", "una tarjeta"], ["prestamo", "un préstamo"]] },
  { n: 3, clave: "estado", titulo: "Tu primer estado de cuenta", porque: "El PDF de tu banco. finco lo cuadra contra los totales que imprime el banco.",
    boton: "Cargar un estado", href: RUTAS.estados, guarda: RUTAS.estadosRecibirGuardar },
]);

/**
 * The board's sections, in page order, and the ONE step each one waits for. A section appears as soon as its step
 * is done; its content still declares its own gaps as today. «Hoy» waits for the accounts because its next payments
 * and alerts come from them; «Nivel de ajuste» for the income that the plan splits.
 */
const BLOQUES_DEL_TABLERO = Object.freeze([
  { id: "hoy", nombre: "Hoy", que: "lo libre del día y los próximos pagos", paso: 2 },
  { id: "nivel", nombre: "Nivel de ajuste", que: "cuánto ajustar para pagar deudas", paso: 1 },
  { id: "mes", nombre: "Este mes", que: "ingreso contra gasto y presupuesto por categoría", paso: 3 },
  { id: "futuro", nombre: "A futuro", que: "deuda por cuenta y camino a libre de deudas", paso: 2 },
]);

/**
 * @param {{ingresos:number, cosas:number, movimientos:number}} hechos  counts read from the ledger
 * @returns {{pasos:{n:number, hecho:boolean}[], hechos:number, siguiente:number|null, completo:boolean}}
 */
export function estadoDelInicio({ ingresos = 0, cosas = 0, movimientos = 0 } = {}) {
  const hecho = [ingresos > 0, cosas > 0, movimientos > 0];
  const pasos = hecho.map((h, i) => ({ n: i + 1, hecho: h }));
  const n = hecho.filter(Boolean).length;
  const falta = pasos.find((p) => !p.hecho);
  return { pasos, hechos: n, siguiente: falta ? falta.n : null, completo: n === TOTAL_DE_PASOS };
}

/** The dashed line that stands for a section whose step is missing. */
function huecoDeBloque(b) {
  const paso = PASOS[b.paso - 1];
  return `<section class="ini-hueco" data-bloque-pendiente="${esc(b.id)}" data-paso="${b.paso}"><b>${esc(b.nombre)}</b> <span>${esc(b.que)}: aparece con el paso ${b.paso}, ${esc(paso.titulo.toLowerCase())}</span></section>`;
}

/** Section id → the line standing in for it, for the sections whose step is not done. Empty when nothing is missing. */
export function huecosDelTablero(estado) {
  const hecho = (n) => estado.pasos[n - 1].hecho;
  return Object.fromEntries(BLOQUES_DEL_TABLERO.filter((b) => !hecho(b.paso)).map((b) => [b.id, huecoDeBloque(b)]));
}

const alta = (entidad, texto, clase) => `<form method="post" action="${esc(RUTAS.registroFicha)}"><input type="hidden" name="entidad" value="${esc(entidad)}"><input type="hidden" name="modo" value="alta"><button class="${clase}" type="submit">${esc(texto)}</button></form>`;
const boton = (p, lleno) => (p.alta
  ? alta(p.alta, p.boton, `k-boton${lleno ? " is-filled" : ""}`)
  : `<a class="k-boton${lleno ? " is-filled" : ""}" href="${esc(p.href)}"${p.guarda ? ` data-guarda="${esc(p.guarda)}"` : ""}>${esc(p.boton)}</a>`);
const otras = (p) => (p.otras ? `<div class="ini-otras">o agrega ${p.otras.map(([e, t]) => alta(e, t, "ini-enlace")).join(" o ")}</div>` : "");

function paso(p, estado, primary) {
  const hecho = estado.pasos[p.n - 1].hecho;
  const siguiente = estado.siguiente === p.n;
  const otro = p.n === 1 ? ` · <a class="ini-enlace" href="${esc(p.href)}">Agregar otro ingreso</a>` : "";
  const pie = hecho ? `<p class="ini-listo">✓ Listo${otro}</p>` : `<div>${boton(p, siguiente && primary)}</div>${otras(p)}`;
  return `<li class="ini-paso" data-paso="${p.n}" data-estado="${hecho ? "hecho" : siguiente ? "siguiente" : "luego"}"><span class="ini-n">Paso ${p.n} de ${TOTAL_DE_PASOS}</span><h3>${esc(p.titulo)}</h3><p>${esc(p.porque)}</p>${pie}</li>`;
}

/**
 * The panel. `donde` is «tablero» or «registro»; `ventana` is true on the Mac window, the only place that serves
 * `finco-ventana:` links; `enUso` is true when the ledger already has rows but no account, card or loan.
 */
export function panelDeInicio(estado, { donde, ventana = false, enUso = false, primary = true } = {}) {
  const lede = donde === "registro"
    ? `${enUso ? "Aún no tienes cuentas, tarjetas ni préstamos" : "Tu registro está vacío"}: aquí empieza todo. Sin dato no es cero: cada parte del tablero aparece cuando llega lo que necesita.`
    : "Todavía no hay cifras que mostrar. Sin dato no es cero: cada parte aparece cuando llega lo que necesita.";
  const barra = `<div class="ini-fila"><span class="ini-prog">${estado.hechos} de ${TOTAL_DE_PASOS}</span><div class="ini-barra" role="img" aria-label="${estado.hechos} de ${TOTAL_DE_PASOS} pasos">${estado.pasos.map((p) => `<i${p.hecho ? ' class="hecho"' : ""}></i>`).join("")}</div><span class="ini-mac">Lo que escribas se guarda sólo en esta Mac</span></div>`;
  const trae = ventana ? `<p class="ini-trae">¿Ya usabas finco en otra carpeta o en otra Mac? <a class="k-action" href="finco-ventana:importar">Trae tus datos</a></p>` : "";
  return `<section class="ini" id="inicio" data-inicio="${esc(donde)}" aria-labelledby="ini-t"><h2 id="ini-t">Tu tablero se arma con tres cosas</h2><p class="ini-lede">${esc(lede)}</p>${barra}`
    + `<ol class="ini-pasos">${PASOS.map((p) => paso(p, estado, primary)).join("")}</ol>${trae}</section>`;
}

export const CSS_INICIO = `.ini{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-4) var(--sp-5);margin:0 0 var(--sp-5);display:grid;gap:var(--sp-2)}
.ini h2{font-size:var(--t-xl);margin:0}.ini p{margin:0}.ini-lede,.ini-prog,.ini-trae{color:var(--t-suave);font-size:var(--t-sm)}
.tablero .ini{margin-bottom:calc(var(--sp-3) - var(--sp-6))}.ini,.ini-paso,.ini-hueco{min-width:0}.ini-fila{display:flex;align-items:center;gap:var(--sp-3)}.ini-fila .ini-prog{font-weight:600;color:var(--t-tinta);white-space:nowrap}.ini-barra{flex:1;display:grid;grid-template-columns:repeat(3,1fr);gap:var(--sp-1)}.ini-barra i{height:6px;border-radius:3px;background:var(--t-pista)}.ini-barra i.hecho{background:var(--t-acento)}
.ini-pasos{list-style:none;margin:var(--sp-2) 0 0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--sp-3)}
.ini-paso{border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-3) var(--sp-4);display:grid;gap:var(--sp-1);align-content:start;background:var(--t-sup)}
.ini-paso[data-estado=hecho]{background:var(--t-hundido)}.ini-paso h3{margin:0;font-size:var(--t-lg)}.ini-paso p{color:var(--t-suave);font-size:var(--t-sm)}
.ini-n{font-size:var(--t-xs);color:var(--t-suave);font-weight:600;letter-spacing:.08em;text-transform:uppercase}.ini-paso .ini-listo{color:var(--t-bien-texto);font-weight:600}
.ini-otras{display:flex;flex-wrap:wrap;align-items:center;column-gap:var(--sp-1);color:var(--t-suave);font-size:var(--t-sm)}.ini-otras form{display:inline-flex}.ini button.k-boton{font:600 var(--t-sm)/1.25 var(--t-cuerpo);padding:var(--sp-2) var(--sp-4)}.ini .ini-enlace{font:400 var(--t-sm)/1.25 var(--t-cuerpo);width:auto;min-width:0;min-height:var(--ctl);margin:0;padding:0 var(--sp-1);border:0;background:none;font:inherit;color:var(--t-acento-texto);text-decoration:underline;cursor:pointer}
.ini-mac{color:var(--t-suave);font-size:var(--t-sm);white-space:nowrap}
.ini-trae{display:none}html[data-ventana] .ini-trae,.registro .ini-trae{display:block}
.ini-hueco:last-child{margin-bottom:0}.ini-hueco{margin:0 0 calc(var(--sp-1) - var(--sp-6));border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-3);font-size:var(--t-sm);color:var(--t-suave)}
.ini-hueco b{color:var(--t-tinta);margin-right:var(--sp-1)}
@media(max-width:760px){.ini-fila{flex-wrap:wrap}.ini-barra{flex:1 1 8rem}.ini-mac{white-space:normal;flex-basis:100%}.ini{padding:var(--sp-4)}.tablero .ini{margin-bottom:calc(var(--sp-3) - var(--sp-5))}.ini-pasos{grid-template-columns:minmax(0,1fr);gap:var(--sp-2)}.ini-hueco{margin-bottom:calc(var(--sp-1) - var(--sp-5))}.ini-paso{padding:var(--sp-3)}}`;
