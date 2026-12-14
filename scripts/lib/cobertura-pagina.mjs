// cobertura-pagina — el mapa de cobertura que el capitán ya tiene en su terminal, como una
// página que se lee desde el teléfono. PURO.
//
// QUÉ PIDIÓ, textual: «me gustaria ver un tablero separado por tarjeta que meses estan
// cubiertos y cuales faltan». Eso ya existe: `node scripts/cargar.mjs --estado` lo imprime
// —una fila por cuenta, una marca por mes— y `lib/cobertura.mjs` lo arma. Lo que faltaba no
// era el mapa: era la SUPERFICIE. Acá no nace un segundo mapa; nace la otra forma de mirar
// el mismo.
//
// POR QUÉ NO ES UN SEGUNDO MODELO. Todo lo que esta página dibuja entra por parámetro, ya
// derivado por las funciones que ya existían:
//   · la cobertura por cuenta y mes  ← `declararCobertura` (que a su vez recibe `mapaDeCobertura`)
//   · el símbolo y la glosa de cada estado ← `SIMBOLO_ESTADO`/`GLOSA_ESTADO` de esa misma lib
//   · qué hacer con cada hueco       ← `planDeCarga` (sus comandos, no unos nuevos)
// Acá adentro no se calcula ni un conteo propio: se AGRUPA y se dibuja. Un porcentaje
// derivado de este lado sería el segundo número del mismo hecho, y el que se quede atrás es
// el que un día dice algo distinto que la terminal.
//
// LAS TRES COSAS QUE LA PÁGINA TIENE QUE DEJAR OBVIAS, en este orden:
//   1. por cuenta, qué meses están adentro y cuáles no;
//   2. que «no bajado» y «en disco sin cargar» son DOS cosas — uno es un viaje al portal del
//      banco y el otro una ingesta, y hoy la mayoría de los segundos está parada por OCR;
//   3. qué tendría que hacer con cada hueco, en SUS palabras (las líneas pegables de siempre).
// Nada más. Una página que intenta ser el tablero entero falla en lo único que le pidieron.
//
// CIEGO NO ES VERDE, y acá tiene una forma concreta y medible: sin ledger, `insumosDeCobertura`
// devuelve cero shas ingeridos y TODO cae a «en-disco» — o sea una página impecable afirmando
// que no cargaste nada. Por eso `ledgerLeido: false` NO rinde el porcentaje y lo DICE arriba,
// en vez de dibujar un 0% tranquilizador de leer y falso.
//
// EL FILL RATE VA DEBAJO DE CADA LÍNEA QUE CARGA UN MES, Y COMO MEDICIÓN (recibo 0224). Entra
// ya leído del caché (`mediciones`, un mapa por cuenta y mes que arma `cargar.mjs`) y se dibuja
// con la MISMA redacción que la terminal (`lineasDeMedicion`). La glosa `GLOSA_FILL` va en una
// banda arriba: un porcentaje sin la frase que dice que no es un veredicto se lee como uno.
//
// PRIVACIDAD (manda sobre todo lo demás): la unidad es (cuenta, mes, semáforo) más las líneas
// pegables — carpeta, mes, estado y comando. Ni un monto, ni un número de cuenta, ni una fila
// de un documento, ni un nombre de archivo. Es exactamente lo que ya sale por la terminal.
//
// SIN UNA SOLA REFERENCIA EXTERNA Y SIN `<script>`. Lo primero es la garantía de siempre
// (nada de `://`, `src=`, `url(`, `<link`): una tipografía remota delataría la visita. Lo
// segundo es una decisión de ESTA página y no una regla heredada: el único JavaScript que
// tendría sentido acá es un botón de copiar, y copiar en el teléfono deja el comando en el
// portapapeles del teléfono, no en la terminal del Mac donde se va a pegar. Cero bytes de JS
// a cambio de cero utilidad perdida.

import { plural } from "./pagina-local.mjs";
import { SIMBOLO_ESTADO, GLOSA_ESTADO, COMANDO_CARGAR, pctTexto } from "./cobertura-declarada.mjs";
import { senalamientoPorPerfil } from "./plan-de-carga.mjs";
import { GLOSA_FILL, COMANDO_MEDIR, claveDeMes, lineasDeMedicion } from "./fill-rate.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Los doce meses, en orden de CALENDARIO. La rejilla los alinea por columna para que un mes
 *  que falta en todas las cuentas se vea como una columna vacía y no haya que buscarlo. */
export const MESES = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];

/** La ruta de "no está bajado" → "está en su carpeta". Las dos líneas que ya existen, en el
 *  orden en que se corren. Ninguna es nueva: son las de `ops/`, medidas contra el ancho de su
 *  terminal como todas las demás. */
export const COMANDO_ORDENAR = "sh ops/ordenar.sh";

/** Qué clase de trabajo pide cada hueco. Un "no se puede" único haría que se confundan, que
 *  es justo lo que el plan de carga ya evita del lado de la terminal. */
// La redacción es la MISMA que la del plan en la terminal («N documento(s) se pueden ingerir
// HOY»): la página no reescribe el vocabulario del capitán, lo muestra en otra superficie.
export const TRABAJOS = {
  cargar: "documento(s) se pueden ingerir HOY, pegando su línea",
  ocr: "documento(s) de IMAGEN: entran sólo por OCR; puedes pedirlos uno por uno o con `ocr todo`",
  senalar: "documento(s) esperan que se SEÑALE el perfil de su banco (un perfil, no un documento)",
  desempatar: "mes(es) con más de un archivo sin cargar: la herramienta NO elige cuál",
  otro: "documento(s) parados por otra cosa, y el motivo va con su nombre",
  bajar: "mes(es) sin documento: hay que bajarlos del portal del banco",
};

/**
 * Las filas de una cuenta, repartidas en AÑOS de doce casillas.
 *
 * Los meses fuera del rango exigible de esa cuenta salen con `estado: null` — que NO es un
 * cuarto estado: es "acá no se le exige nada" (la cuenta no había abierto, o el mes todavía
 * no cerró). Pintarlos como hueco inventaría una deuda documental que nadie tiene; omitir la
 * casilla desalinearía la columna del mes, que es lo único que hace comparable una cuenta con
 * la de abajo.
 *
 * @param {Array<{periodo:string, estado:string}>} filas  las de `declararCobertura`
 * @returns {Array<{anio:string, celdas:Array<{mes:string, periodo:string, estado:string|null}>}>}
 */
export function aniosDeCuenta(filas = []) {
  const porAnio = new Map();
  for (const f of filas) {
    const [anio, mes] = String(f.periodo || "").split("-");
    if (!anio || !MESES.includes(mes)) continue;
    if (!porAnio.has(anio)) porAnio.set(anio, new Map());
    porAnio.get(anio).set(mes, f.estado);
  }
  return [...porAnio.keys()].sort().map((anio) => ({
    anio,
    celdas: MESES.map((mes) => ({
      mes,
      periodo: `${anio}-${mes}`,
      estado: porAnio.get(anio).has(mes) ? porAnio.get(anio).get(mes) : null,
    })),
  }));
}

/**
 * El plan de carga, repartido POR CUENTA. No decide nada y no escribe ni un comando nuevo:
 * parte las listas que `planDeCarga` ya armó usando el campo `cuenta` que cada ítem trae —el
 * mismo que `mapaDeCobertura` usa como identidad de cobertura, así que las dos mitades de la
 * página hablan de la misma cuenta y no de dos parecidas.
 *
 * Las líneas de SEÑALAR salen de `senalamientoPorPerfil` corrida sobre los detenidos DE ESA
 * CUENTA. Es la misma función que arma la lista global, no una copia: si un día el
 * señalamiento cambia de forma, cambia en los dos lados a la vez. Lo único que cambia es el
 * subconjunto, y por eso `desbloquea` cuenta lo de esa cuenta (que es lo que se está mirando).
 *
 * @param {ReturnType<import("./plan-de-carga.mjs").planDeCarga>} plan
 * @returns {Map<string, {ingeribles:Array, porOcr:Array, senalar:Array, duplicados:Array, otros:Array}>}
 */
export function accionesPorCuenta(plan) {
  const out = new Map();
  const de = (cuenta) => {
    if (!out.has(cuenta)) out.set(cuenta, { ingeribles: [], porOcr: [], senalar: [], duplicados: [], otros: [] });
    return out.get(cuenta);
  };
  if (!plan) return out;

  for (const i of plan.ingeribles || []) de(i.cuenta).ingeribles.push({ cuenta: i.cuenta, periodo: i.periodo, comando: i.comando });
  for (const i of plan.porOcr || []) de(i.cuenta).porOcr.push({ cuenta: i.cuenta, periodo: i.periodo, comando: i.comando });

  const ofrecido = new Set();
  for (const i of [...(plan.ingeribles || []), ...(plan.porOcr || [])]) ofrecido.add(`${i.cuenta} ${i.periodo}`);

  const detenidosPorCuenta = new Map();
  for (const d of plan.detenidos || []) {
    // Un detenido que YA tiene puerta abierta (su línea de siempre o la de OCR) no se vuelve a
    // listar como bloqueo: seguiría contado en `detenidos` con su motivo intacto —así es como
    // el plan de la terminal lo cuenta— pero acá abajo leerlo dos veces haría pensar que hay
    // dos trabajos donde hay uno.
    if (ofrecido.has(`${d.cuenta} ${d.periodo}`)) continue;
    detenidosPorCuenta.set(d.cuenta, [...(detenidosPorCuenta.get(d.cuenta) || []), d]);
  }

  for (const [cuenta, detenidos] of detenidosPorCuenta) {
    const acc = de(cuenta);
    acc.senalar = senalamientoPorPerfil(detenidos);
    const vistos = new Set();
    for (const d of detenidos) {
      const motivo = d.motivoTrasElOcr || d.motivo;
      if (motivo === "dos-archivos-mismo-mes") {
        if (vistos.has(d.periodo)) continue;
        vistos.add(d.periodo);
        acc.duplicados.push({ periodo: d.periodo });
      } else if (motivo !== "perfil-sin-asercion") {
        acc.otros.push({ periodo: d.periodo, motivo });
      }
    }
    const porMes = (a, b) => String(a.periodo).localeCompare(String(b.periodo));
    acc.duplicados.sort(porMes);
    acc.otros.sort(porMes);
  }

  for (const acc of out.values()) {
    const porMes = (a, b) => String(a.periodo).localeCompare(String(b.periodo));
    acc.ingeribles.sort(porMes);
    acc.porOcr.sort(porMes);
  }
  return out;
}

// ── el CSS ───────────────────────────────────────────────────────────────────────────────
// 360 px DE PRIMERA CLASE, y no es una consideración estética: la página se lee desde el
// teléfono. Las doce casillas de un año tienen que caber en el ancho útil de esa pantalla
// (~300 px descontando márgenes), así que la casilla es fluida (`1fr`) con un piso, y el
// GLIFO va dentro — el color solo no sobrevive al gris, al daltonismo ni al sol.
// Sin `url(`, sin `://`, sin `@import`: la promesa se audita sobre esta hoja entera.
export const CSS_PAGINA = `
:root{--tinta:#1a1a1a;--papel:#fdfdfb;--suave:#5c5c5c;--linea:#ddd9d0;--caja:#fff;--ok:#1a7a2e;--aviso:#8a6d00;--alarma:#9b1c1c;--codigo:#eef0f6}
@media (prefers-color-scheme:dark){:root{--tinta:#ececec;--papel:#141414;--suave:#a6a6a6;--linea:#3a3a3a;--caja:#1d1d1d;--ok:#5fd39b;--aviso:#d8b23a;--alarma:#ff9b8a;--codigo:#23262e}}
*{box-sizing:border-box}
body{margin:0;padding:14px;background:var(--papel);color:var(--tinta);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:760px;margin:0 auto}
h1{font-size:1.3rem;line-height:1.25;margin:0 0 .2em}
h2{font-size:.82rem;letter-spacing:.06em;text-transform:uppercase;color:var(--suave);margin:1.6rem 0 .6rem}
p{margin:0 0 .7em}
.sub{color:var(--suave);font-size:.9rem;margin:0 0 1.1em}
.banda{border:1px solid var(--linea);border-left-width:4px;border-radius:8px;padding:.6rem .8rem;margin:0 0 1rem;font-size:.86rem;background:var(--caja)}
.banda b{font-variant-numeric:tabular-nums}
.banda.ciega{border-left-color:var(--alarma)}
.banda.foto{border-left-color:var(--ok)}
.leyenda{list-style:none;margin:0 0 1.2rem;padding:0;font-size:.85rem;color:var(--suave)}
.leyenda li{display:flex;gap:.5rem;align-items:baseline;margin:0 0 .25rem}
.g{display:inline-flex;align-items:center;justify-content:center;width:22px;min-width:22px;height:22px;border:1px solid var(--linea);border-radius:4px;font:700 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.g.e-cargado{background:var(--ok);border-color:var(--ok);color:var(--papel)}
.g.e-en-disco{color:var(--aviso);border-color:var(--aviso)}
.g.e-falta{color:var(--suave);border-style:dashed}
.g.e-nada{border-color:transparent;color:transparent}
.cuenta{border:1px solid var(--linea);border-radius:10px;background:var(--caja);padding:12px;margin:0 0 14px}
.cuenta h3{font-size:1rem;margin:0 0 .15em;overflow-wrap:anywhere}
.conteo{font-size:.8rem;color:var(--suave);margin:0 0 .6em}
.conteo .n{font-variant-numeric:tabular-nums;font-weight:700;color:var(--tinta)}
.exige{font-size:.75rem;color:var(--suave);margin:0 0 .6em}
.anio{display:grid;grid-template-columns:2.6em repeat(12,1fr);gap:3px;align-items:center;margin:0 0 4px}
.anio .et{font:600 .72rem/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--suave);font-variant-numeric:tabular-nums}
.anio .m{font:.62rem/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--suave);text-align:center}
.anio .c{display:flex;align-items:center;justify-content:center;aspect-ratio:1;min-height:20px;border:1px solid var(--linea);border-radius:3px;font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.anio .c.e-cargado{background:var(--ok);border-color:var(--ok);color:var(--papel)}
.anio .c.e-en-disco{color:var(--aviso);border-color:var(--aviso);border-width:2px}
.anio .c.e-falta{color:var(--suave);border-style:dashed}
.anio .c.e-nada{border-color:transparent}
.sigue{margin:.8em 0 0;border-top:1px dashed var(--linea);padding-top:.6em}
.sigue .tit{font-size:.78rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--suave);margin:0 0 .35em}
.paso{margin:0 0 .7em}
.paso .que{font-size:.85rem;margin:0 0 .3em}
.paso .que .n{font-variant-numeric:tabular-nums;font-weight:700}
code{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.8rem;background:var(--codigo);border-radius:5px;padding:.35rem .5rem;margin:0 0 3px;overflow-wrap:anywhere}
.nolinea{font-size:.82rem;color:var(--suave);margin:0 0 .3em}
.nada{color:var(--suave);font-style:italic;font-size:.85rem;margin:.5em 0 0}
.medida{font-size:.78rem;color:var(--suave);margin:-1px 0 6px .5rem;font-variant-numeric:tabular-nums}
.medida .rot{font-weight:700}
.banda.medicion{border-left-color:var(--aviso)}
.pie{font-size:.8rem;color:var(--suave);border-top:1px solid var(--linea);margin-top:1.6rem;padding-top:.7rem}
@media (max-width:400px){.anio{grid-template-columns:2.3em repeat(12,1fr);gap:2px}.anio .c{min-height:18px;font-size:10px}body{padding:10px}}
`.trim();

// ── el render ────────────────────────────────────────────────────────────────────────────

function celda(c) {
  if (c.estado == null) {
    return `<span class="c e-nada" aria-hidden="true"></span>`;
  }
  const estado = SIMBOLO_ESTADO[c.estado] ? c.estado : "falta";
  const rotulo = `${c.periodo} · ${GLOSA_ESTADO[estado]}`;
  return `<span class="c e-${esc(estado)}" title="${esc(rotulo)}" aria-label="${esc(rotulo)}">${SIMBOLO_ESTADO[estado]}</span>`;
}

function rejilla(filas) {
  const anios = aniosDeCuenta(filas);
  if (!anios.length) return "";
  const cabecera = `<div class="anio"><span class="et"></span>${MESES.map((m) => `<span class="m">${esc(String(Number(m)))}</span>`).join("")}</div>`;
  const cuerpo = anios.map((a) => `<div class="anio"><span class="et">${esc(a.anio)}</span>${a.celdas.map(celda).join("")}</div>`).join("");
  return cabecera + cuerpo;
}

// La medición de un mes, debajo de su línea. `mediciones == null` ⇒ quien llamó no la pidió y no
// se dibuja nada; un mes ausente del mapa no es medible (no se inventa un «sin medir»).
function medida(i, mediciones) {
  if (!mediciones || !mediciones.has(claveDeMes(i.cuenta, i.periodo))) return "";
  const med = mediciones.get(claveDeMes(i.cuenta, i.periodo));
  const filas = lineasDeMedicion(med).map((l) => `<span class="rot">${esc(l.rotulo)}</span> ${esc(l.texto)}`);
  if (med) filas.push(`medido el ${esc(med.medido_en)}`);
  return `<p class="medida">${filas.join("<br>")}</p>`;
}

function lineas(items, mediciones = null) {
  return items.map((i) => `<code>${esc(i.comando)}</code>${medida(i, mediciones)}`).join("");
}

function queSigue(acc, faltan, mediciones) {
  const bloques = [];
  if (acc.ingeribles.length) {
    bloques.push(`<div class="paso"><p class="que"><span class="n">${acc.ingeribles.length}</span> ${esc(TRABAJOS.cargar)}:</p>${lineas(acc.ingeribles, mediciones)}</div>`);
  }
  if (acc.porOcr.length) {
    bloques.push(`<div class="paso"><p class="que"><span class="n">${acc.porOcr.length}</span> ${esc(TRABAJOS.ocr)}:</p>${lineas(acc.porOcr, mediciones)}</div>`);
  }
  if (acc.senalar.length) {
    const cuantos = acc.senalar.reduce((a, s) => a + s.desbloquea, 0);
    bloques.push(`<div class="paso"><p class="que"><span class="n">${cuantos}</span> ${esc(TRABAJOS.senalar)}:</p>${lineas(acc.senalar)}</div>`);
  }
  if (acc.duplicados.length) {
    // SIN LÍNEA, y no es un olvido: elegir cuál de dos archivos entra exige MIRAR DENTRO, y una
    // heurística de "el más nuevo" ingiere el documento equivocado en silencio. La página
    // entrega visibilidad —qué meses— y la elección se queda donde estaba.
    const meses = acc.duplicados.map((d) => d.periodo).join(" · ");
    bloques.push(`<div class="paso"><p class="que"><span class="n">${acc.duplicados.length}</span> ${esc(TRABAJOS.desempatar)}:</p>` +
      `<p class="nolinea">${esc(meses)} — no hay línea que elija, y no la va a haber: mira esa carpeta y deja un archivo.</p></div>`);
  }
  if (acc.otros.length) {
    const porMotivo = new Map();
    for (const o of acc.otros) porMotivo.set(o.motivo, [...(porMotivo.get(o.motivo) || []), o.periodo]);
    const detalle = [...porMotivo.entries()]
      .map(([m, meses]) => `<p class="nolinea">[${esc(m)}] ${esc(meses.filter(Boolean).join(" · ") || "sin mes en el nombre")}</p>`).join("");
    bloques.push(`<div class="paso"><p class="que"><span class="n">${acc.otros.length}</span> ${esc(TRABAJOS.otro)}:</p>${detalle}</div>`);
  }
  if (faltan > 0) {
    bloques.push(`<div class="paso"><p class="que"><span class="n">${faltan}</span> ${esc(TRABAJOS.bajar)}. Una vez bajados, se archivan y se cargan:</p>` +
      `<code>${esc(COMANDO_ORDENAR)}</code><code>${esc(COMANDO_CARGAR)}</code></div>`);
  }
  if (!bloques.length) return `<p class="nada">Nada pendiente en esta cuenta.</p>`;
  return `<div class="sigue"><p class="tit">qué sigue acá</p>${bloques.join("")}</div>`;
}

function tarjetaDeCuenta(c, acc, mediciones) {
  const a = acc || { ingeribles: [], porOcr: [], senalar: [], duplicados: [], otros: [] };
  // El conteo se IMPRIME entero (cargados · en disco · sin bajar) aunque alguno sea cero: un
  // renglón que esconde sus ceros obliga a restar de cabeza para saber si falta algo.
  const conteo = `<span class="n">${c.cargados}</span> cargado(s) · <span class="n">${c.enDisco}</span> en disco sin cargar · ` +
    `<span class="n">${c.faltan}</span> sin bajar — de <span class="n">${c.exigibles}</span> mes(es) exigibles`;
  // De dónde sale la exigencia, en la tarjeta de la cuenta: una exigencia por la cota del cierre
  // de mes llega tarde si la cuenta corta antes, y eso no se lee igual que una por corte.
  const exige = c.via === "corte"
    ? `se exige hasta <b>${esc(c.exigibleHasta)}</b> — corte el día <b>${esc(c.corte)}</b>` +
      `${c.desfase === 1 ? " <b>del mes siguiente</b> a la etiqueta (su etiqueta nombra el mes cubierto)" : ""} + el margen de publicación`
    : `se exige hasta <b>${esc(c.exigibleHasta ?? c.hasta ?? "—")}</b> — <b>sin día de corte ligado</b>: el cierre de mes + el margen de publicación, una cota que llega tarde si la cuenta corta antes`;
  // Lo que AÚN NO se exige, dicho en la tarjeta: no entra al denominador y no es «sin bajar».
  const sig = c.siguiente && c.siguiente.periodo
    ? (c.siguiente.exacta
      ? `<p class="exige">aún no publicado: <b>${esc(c.siguiente.periodo)}</b> — corta el ${esc(c.siguiente.corte)}, se espera ~<b>${esc(c.siguiente.desde)}</b></p>`
      : `<p class="exige">aún no exigible: <b>${esc(c.siguiente.periodo)}</b> — se exige desde <b>${esc(c.siguiente.desde)}</b></p>`)
    : "";
  return `<section class="cuenta">
  <h3>${esc(c.cuenta)}</h3>
  <p class="conteo">${conteo}</p>
  <p class="exige">${exige}</p>${sig}
  ${rejilla(c.filas)}
  ${queSigue(a, c.faltan, mediciones)}
</section>`;
}

function leyenda() {
  const filas = Object.keys(SIMBOLO_ESTADO).map((e) =>
    `<li><span class="g e-${esc(e)}" aria-hidden="true">${SIMBOLO_ESTADO[e]}</span><span>${esc(GLOSA_ESTADO[e])}</span></li>`).join("");
  return `<ul class="leyenda">${filas}<li><span class="g e-nada" aria-hidden="true">·</span>` +
    `<span>casilla en blanco: a ese mes no se le exige documento (la cuenta todavía no tenía, o su estado todavía no se publica).</span></li></ul>`;
}

/**
 * La página. PURA: entra un modelo ya derivado, sale HTML.
 *
 * @param {object} p
 * @param {object} p.decl  salida de `declararCobertura` (que ya trae cuentas, filas y conteos).
 * @param {object|null} [p.plan]  salida de `planDeCarga`. Ausente ⇒ la página dibuja el mapa y
 *        declara que no pudo armar el plan: un mapa sin acciones sigue contestando la pregunta
 *        principal, y fingir que no hay nada que hacer sería lo único inaceptable.
 * @param {string} p.hoy  `YYYY-MM-DD`.
 * @param {boolean} [p.ledgerLeido]  ¿se pudo leer el ledger? En `false` NINGÚN mes puede
 *        figurar como cargado, así que el porcentaje se CALLA y la página lo dice. Sin este
 *        parámetro la superficie más tranquilizadora (0% de todo) sería también la más falsa.
 * @param {number|null} [p.enBandeja]  archivos sin clasificar (fuera del mapa, contados aparte).
 * @param {Map<string, object|null>|null} [p.mediciones]  el fill rate cacheado de cada mes que el
 *        plan ofrece, por `claveDeMes(cuenta, periodo)` (`null` = medible y sin medir). Ausente ⇒
 *        la página no dibuja mediciones. Es una MEDICIÓN: no cambia ni un estado de la rejilla.
 */
export function renderPaginaCobertura({ decl, plan = null, hoy, ledgerLeido = true, enBandeja = null, mediciones = null } = {}) {
  if (!decl || typeof decl !== "object") throw new Error("renderPaginaCobertura: falta la declaración de cobertura");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy))) throw new Error("renderPaginaCobertura: hoy debe ser YYYY-MM-DD");

  const acciones = accionesPorCuenta(plan);
  const ciega = !decl.conocida || !ledgerLeido;

  const bandas = [];
  bandas.push(`<div class="banda foto">Foto tomada el <b>${esc(hoy)}</b>` +
    `${decl.hasta ? ` · se exige documento POR CUENTA: hasta su último corte + <b>${esc(decl.margenDias ?? "?")}</b> ${plural(decl.margenDias, "día", "días")} de publicación; ` +
      `sin día de corte ligado, hasta <b>${esc(decl.hasta)}</b> (el cierre de mes + el margen)` : ""}. ` +
    `Esta página no cambia nada: para que diga otra cosa hay que cargar un documento y volver a generarla.</div>`);

  if (!ledgerLeido) {
    // CIEGO ≠ VERDE, en su forma más peligrosa: sin ledger todo cae a «en disco» y la página
    // saldría impecable diciendo que no cargaste nada. Se dice antes que cualquier número.
    bandas.push(`<div class="banda ciega"><b>No pude leer el ledger.</b> Sin él ningún mes puede figurar como cargado, ` +
      `así que los ✓ de abajo no existen en esta foto — y eso NO significa que no hayas cargado nada. ` +
      `El porcentaje queda sin decir a propósito: un 0% acá sería tranquilizador de leer y falso.</div>`);
  } else if (!decl.conocida) {
    bandas.push(`<div class="banda ciega"><b>${esc(decl.frase)}</b></div>`);
  }

  if (!plan) {
    bandas.push(`<div class="banda ciega">No pude armar el plan de carga, así que abajo va el mapa <b>sin</b> las líneas ` +
      `para cerrarlo. Que no haya comandos acá no significa que no haya nada que hacer.</div>`);
  }

  if (mediciones && mediciones.size) {
    const sinMedir = [...mediciones.values()].filter((m) => !m).length;
    bandas.push(`<div class="banda medicion">Debajo de cada línea que carga un mes va su <b>fill rate</b> en dry-run. ${esc(GLOSA_FILL)}` +
      `${sinMedir ? ` <b>${sinMedir}</b> mes(es) sin medir todavía: <code>${esc(COMANDO_MEDIR)}</code>` : ""}</div>`);
  }

  const resumen = ciega ? "" : `<div class="banda"><b>${esc(decl.frase)}</b></div>`;

  const cuerpo = decl.conocida && decl.cuentas.length
    ? decl.cuentas.map((c) => tarjetaDeCuenta(c, acciones.get(c.cuenta), mediciones)).join("\n")
    : `<p class="nada">No hay ninguna cuenta con documentos cuyo mes se pueda leer del nombre del archivo.</p>`;

  const avisos = [];
  if (decl.conocida) {
    if (decl.ilegibles > 0) avisos.push(`${decl.ilegibles} de los archivos en disco son PDF de IMAGEN: entran sólo por OCR, y el OCR se pide a mano, de a uno.`);
    if (decl.ilegibles == null) avisos.push("No pude medir cuáles PDFs traen capa de texto (¿falta pdftotext?), así que no digo cuántos piden OCR: un cero ahí significaría «no medí».");
    if (decl.sinPeriodo > 0) avisos.push(`${decl.sinPeriodo} archivo(s) no dicen de qué mes son en su nombre y quedan FUERA de este mapa. No se les inventa un mes: se renombran con YYYY-MM adentro.`);
    if (decl.huerfanos > 0) avisos.push(`${decl.huerfanos} documento(s) cargado(s) ya no tienen su archivo en disco: no es un error, pero ya no se pueden re-verificar contra su fuente.`);
  }
  if (enBandeja > 0) avisos.push(`${enBandeja} archivo(s) esperan en _bandeja/ sin clasificar: no son cobertura de ninguna cuenta todavía. Se reparten con ${COMANDO_ORDENAR}.`);
  const bloqueAvisos = avisos.length
    ? `<h2>lo que queda fuera de la rejilla</h2>${avisos.map((a) => `<p class="nolinea">${esc(a)}</p>`).join("")}`
    : "";

  const total = decl.conocida && ledgerLeido
    ? `<p class="pie">TOTAL: <b>${esc(String(decl.cargados))}</b> de <b>${esc(String(decl.exigibles))}</b> meses cargados (${esc(pctTexto(decl))}) · ` +
      `${esc(String(decl.enDisco))} en disco sin cargar · ${esc(String(decl.faltan))} sin bajar.</p>`
    : `<p class="pie">TOTAL: sin decir. Ver la banda de arriba.</p>`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>cobertura por cuenta — qué meses están adentro y cuáles no</title>
<style>${CSS_PAGINA}</style>
</head>
<body>
<main>
<h1>Cobertura por cuenta</h1>
<p class="sub">Qué meses de cada tarjeta y cada cuenta están adentro de tus números, y cuáles no.</p>
${bandas.join("\n")}
${resumen}
${leyenda()}
${cuerpo}
${bloqueAvisos}
${total}
<p class="pie">Archivo local, sin red, sin JavaScript. Acá no hay ni un monto, ni un número de cuenta,
ni una línea de ningún documento: sólo cuenta, mes y semáforo (y, si se midió, el porcentaje de cada
lado que la lectura explica) — lo mismo que imprime la terminal.</p>
</main>
</body>
</html>
`;
}
