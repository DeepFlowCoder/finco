// cobertura-declarada — el DENOMINADOR, dicho en voz alta y en la misma página que el número.
//
// POR QUÉ EXISTE. `lib/cobertura.mjs` ya sabe cuántos estados de cuenta están cargados y
// cuántos faltan. Ese mapa lo miran `cargar` y `checklist` — los dos comandos que uno corre
// cuando YA sospecha que le falta algo. Las páginas que afirman cosas sobre el dinero (el
// tablero, la calculadora del préstamo) NO lo miraban: rendían sus cifras sin decir sobre
// cuántos documentos hablaban. En el camino `--db` del tablero la línea de documentos ni
// siquiera se dibujaba, porque el constructor omite esa clave a propósito (ver la nota de
// `tablero-modelo.mjs`): un panel que calla su cobertura se lee como cobertura total.
//
// Un número sin su denominador es una afirmación incompleta, y una afirmación incompleta con
// buena tipografía es peor que una fea: la fea hace desconfiar. Este módulo existe para que
// ninguna de las páginas pueda hablar del dinero sin decir, arriba y sin buscarlo, sobre
// cuánto está hablando.
//
// PURO. Ni `fs` ni `ledger`. Recibe el mapa que devuelve `mapaDeCobertura` (o su AUSENCIA) y
// devuelve (a) una declaración estructurada y (b) el HTML de la tira que las tres páginas
// pegan. Una sola tira, un solo CSS: dos copias se separan y la que se queda atrás es la que
// un día dice un número viejo. Mismo motivo por el que `lib/pagina-local.mjs` es una sola.
//
// FAIL-CLOSED, y es la regla entera: sin mapa NO devuelve cadena vacía — devuelve la
// declaración de ceguera. El silencio es exactamente el defecto que este módulo cierra.
//
// PRIVACIDAD: acá adentro no entra ni una cifra de dinero. La unidad es la misma que la de
// `cobertura.mjs` — (cuenta, periodo, semáforo): carpeta, mes y estado. Nada más.

import { pctCobertura } from "./cobertura.mjs";
import { mesLargo } from "./fecha-palabras.mjs";

/** Niveles, del peor al mejor. `ciego` y `vacia` NO son lo mismo: uno es no haber podido
 *  mirar, el otro es haber mirado y no encontrar nada. Confundirlos es el error de siempre. */
export const NIVELES = ["ciego", "vacia", "parcial", "completa"];

/** La ruta de "me falta algo" → "ya lo cargué". Es el atajo del capitán, no la invocación
 *  larga: su terminal mide ~56 columnas y `ops/cargar.sh` existe justo por eso. 17 columnas. */
export const COMANDO_CARGAR = "sh ops/cargar.sh";

/** El vocabulario de símbolos es el MISMO del checklist (✓ ⚠ ?). Un segundo alfabeto para
 *  decir lo mismo obliga a aprender dos, y el `?` ya significa "no pude mirar / no hay dato"
 *  en toda la salida de este repo. El glifo va DENTRO de la celda a propósito: el color solo
 *  no sobrevive a una captura en gris, a un daltonismo ni a un teléfono al sol. */
export const SIMBOLO_ESTADO = { cargado: "✓", "en-disco": "⚠", falta: "?" };

export const GLOSA_ESTADO = {
  cargado: "cargado a tus movimientos",
  "en-disco": "en tu disco, todavía sin cargar",
  // La frase larga es deliberada y es el punto 2 del encargo: un mes sin documento NO es un
  // mes de cero movimientos, y hasta hoy los dos se dibujaban igual (o no se dibujaban).
  falta: "no hay documento: falta el dato, no es un cero",
};

const entero = (v) => Number.isInteger(v) && v >= 0;
const CLAVES_TOTAL = ["cargados", "enDisco", "faltan", "exigibles"];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * El porcentaje ENTERO que se muestra, o `null` sin denominador. Nunca dice 100 sobre algo
 * incompleto: `99.4` redondeado a la baja es 99, y ese 1 es el mes que no está. Redondear hacia
 * arriba acá es exactamente la clase de mentira tranquilizadora que la tira existe para no contar.
 */
export function pctEntero(decl) {
  if (!decl || decl.pct == null) return null;
  if (decl.nivel === "completa") return 100;
  return Math.min(99, Math.floor(decl.pct));
}

/** El porcentaje COMO TEXTO: el de `pctEntero`, o «—» cuando no hay denominador. */
export function pctTexto(decl) {
  const pct = pctEntero(decl);
  return pct == null ? "—" : `${pct}%`;
}

/**
 * Traduce el mapa de `mapaDeCobertura` (o su ausencia) a una DECLARACIÓN.
 *
 * @param {object} p
 * @param {ReturnType<import("./cobertura.mjs").mapaDeCobertura>|null} [p.cobertura]
 * @param {string|null} [p.hasta]  lo que exige una cuenta SIN corte ligado (el cierre de mes + el
 *        margen). Las que lo tienen exigen hasta su corte + el margen de publicación.
 * @param {boolean} [p.legibilidadMedida]  si el llamador corrió `pdftotext` sobre cada PDF.
 *        En `false` el conteo de ilegibles NO se rinde: sería un cero que significa "no medí".
 */
export function declararCobertura({ cobertura = null, hasta = null, legibilidadMedida = false } = {}) {
  const base = { conocida: false, nivel: "ciego", motivo: null, hasta, comando: COMANDO_CARGAR };

  if (!cobertura || !cobertura.total) {
    return {
      ...base,
      motivo: "sin-mapa",
      frase: "No puedo decir sobre cuántos documentos hablo: no pude leer el mapa de cobertura. Nada de lo que sigue dice cuántos documentos faltan.",
      cuentas: [], nCuentas: 0, pct: null,
      cargados: null, enDisco: null, faltan: null, exigibles: null,
      huerfanos: 0, sinPeriodo: 0, ilegibles: null, meses: null,
    };
  }
  const t = cobertura.total;
  for (const k of CLAVES_TOTAL) {
    if (!entero(t[k])) {
      return {
        ...base,
        motivo: "forma-inesperada",
        frase: `No puedo decir sobre cuántos documentos hablo: el mapa de cobertura llegó con forma inesperada (${k}).`,
        cuentas: [], nCuentas: 0, pct: null,
        cargados: null, enDisco: null, faltan: null, exigibles: null,
        huerfanos: 0, sinPeriodo: 0, ilegibles: null, meses: null,
      };
    }
  }

  const cuentas = (Array.isArray(cobertura.cuentas) ? cobertura.cuentas : []).map((c) => ({
    cuenta: c.cuenta,
    // D3 (recibo 0426): una cuenta del registro sin ningún estado; entra con su primer mes exigible.
    sin_estados: c.sin_estados === true,
    etiquetas: Array.isArray(c.etiquetas) ? [...c.etiquetas] : [],
    desde: c.desde ?? null,
    hasta: c.hasta ?? null,
    // De dónde sale la exigencia de esta cuenta (`lib/cobertura.mjs`, `ultimoMesExigible`):
    // `corte` (su día de corte + el margen de publicación) o `calendario` (sin corte ligado: la
    // cota del cierre de mes + el margen). `desfase` 1 = su etiqueta nombra el mes cubierto y el
    // corte cae el mes siguiente; `siguiente` = el mes que todavía no se exige y desde cuándo.
    exigibleHasta: c.exigibleHasta ?? c.hasta ?? null,
    via: c.via ?? "calendario",
    corte: c.corte ?? null,
    desfase: c.desfase === 1 ? 1 : 0,
    siguiente: c.siguiente ?? null,
    cargados: c.cargados ?? 0,
    enDisco: c.enDisco ?? 0,
    faltan: c.faltan ?? 0,
    exigibles: (c.cargados ?? 0) + (c.enDisco ?? 0) + (c.faltan ?? 0),
    filas: Array.isArray(c.filas) ? c.filas.map((f) => ({ periodo: f.periodo, estado: f.estado })) : [],
  }));

  // Los meses del CONJUNTO son la UNIÓN, no la suma: dos cuentas con los mismos 12 meses
  // cubren 12 meses de calendario, no 24. Sumar acá inflaría el alcance de la página.
  const universo = new Set();
  for (const c of cuentas) for (const f of c.filas) universo.add(f.periodo);
  const ordenados = [...universo].sort();
  const meses = ordenados.length
    ? { desde: ordenados[0], hasta: ordenados[ordenados.length - 1], n: ordenados.length }
    : null;

  const huerfanos = Array.isArray(cobertura.ingeridosSinArchivo) ? cobertura.ingeridosSinArchivo.length : 0;
  const sinPeriodo = Array.isArray(cobertura.sinPeriodo) ? cobertura.sinPeriodo.length : 0;
  const pct = pctCobertura(t);

  const nivel = t.exigibles === 0 ? "vacia" : t.cargados === t.exigibles ? "completa" : "parcial";
  const decl = {
    conocida: true,
    nivel,
    motivo: t.exigibles === 0 ? "sin-documentos" : null,
    hasta,
    margenDias: Number.isInteger(cobertura.margenDias) ? cobertura.margenDias : null,
    comando: COMANDO_CARGAR,
    cargados: t.cargados, enDisco: t.enDisco, faltan: t.faltan, exigibles: t.exigibles,
    // El cero de `ilegibles` sin medición NO se rinde: sería "no medí" disfrazado de "ninguno".
    ilegibles: legibilidadMedida && entero(t.ilegibles) ? t.ilegibles : null,
    pct,
    cuentas, nCuentas: cuentas.length, nSinEstados: cuentas.filter((c) => c.sin_estados).length,
    huerfanos, sinPeriodo,
    meses,
  };
  decl.frase = fraseDeCobertura(decl);
  return decl;
}

/** La línea que se lee sin buscarla. Una sola oración; los detalles van en la rejilla. */
export function fraseDeCobertura(decl) {
  if (!decl || !decl.conocida) return "No puedo decir sobre cuántos documentos hablo.";
  if (decl.nivel === "vacia") {
    return "Cero estados de cuenta cargados: todo lo que sigue sale de lo que tecleaste, no de tus documentos.";
  }
  const cuentas = `${decl.nCuentas} cuenta${decl.nCuentas === 1 ? "" : "s"}`;
  const rango = decl.meses ? `, ${mesLargo(decl.meses.desde)} a ${mesLargo(decl.meses.hasta)}` : "";
  if (decl.nivel === "completa") {
    return `Esta página habla de los ${decl.exigibles} estados exigibles, todos cargados — ${cuentas}${rango}.`;
  }
  return `Esta página habla de ${decl.cargados} de ${decl.exigibles} estados de cuenta (${pctTexto(decl)}) — ` +
    `${cuentas}${rango}. Los otros ${decl.exigibles - decl.cargados} meses NO están adentro de estos números.`;
}

/**
 * «Tu semana» says its coverage on one line. With no statement loaded the whole sentence collapses to the short one
 * (the long one stays for every other view, which keeps declaring it); any other level keeps `frase` and adds the
 * provisional-activity caveat. A blind reading keeps its own sentence: the caveat never replaces what could not be read.
 */
export function fraseSemanalDeCobertura(cob) {
  if (cob?.nivel === "vacia") return "Sin estados cargados: estas cifras salen de lo que tecleaste; la actividad es provisional.";
  return `${cob?.frase ?? ""} La actividad es provisional y no cubre el efectivo ni los movimientos que faltan.`;
}

// ── la tira ──────────────────────────────────────────────────────────────────────────
// Es UNA pieza para las tres páginas. Estilo propio y prefijado (`cob-`) para que no choque
// con el CSS de cada una: la tira se pega en hojas distintas y no puede depender de ninguna.
export const CSS_COBERTURA = `
.cob{border:1px solid var(--cob-line,#c9ac57);background:var(--cob-bg,#fffaf0);border-radius:8px;padding:.6rem .8rem;margin:.9rem 0;font-size:.85rem;line-height:1.5;color:var(--cob-fg,#3a3320)}
.cob.cob-ciego{border-style:dashed}
.cob .cob-t{display:block;font-weight:700;font-size:.72rem;letter-spacing:.07em;text-transform:uppercase;margin-bottom:.25rem}
.cob .cob-frase{margin:0}
.cob .cob-frase b{font-variant-numeric:tabular-nums}
.cob .cob-mas{margin:.35rem 0 0;color:var(--cob-dim,#6b6047)}
.cob .cob-cmd{margin:.45rem 0 0}
.cob code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.85em;font-variant-ligatures:none;background:var(--cob-code,#f0e6cf);border-radius:4px;padding:.1rem .35rem}
.cob details{margin:.5rem 0 0}
.cob summary{cursor:pointer;font-size:.8rem}
.cob .cob-leyenda{margin:.45rem 0 .2rem;font-size:.78rem;color:var(--cob-dim,#6b6047)}
.cob .cob-cta{margin:.5rem 0 .1rem;font-weight:700}
.cob .cob-cuenta{margin:.5rem 0 0}
.cob .cob-nombre{font-size:.78rem;font-weight:700;word-break:break-word}
.cob .cob-conteo{font-size:.72rem;font-weight:400;color:var(--cob-dim,#6b6047)}
.cob .cob-meses{display:flex;flex-wrap:wrap;gap:3px;margin-top:3px}
.cob .cob-mes{width:19px;height:19px;border-radius:3px;display:inline-flex;align-items:center;justify-content:center;font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;border:1px solid var(--cob-line,#c9ac57)}
.cob .cob-mes.e-cargado{background:var(--cob-ok,#1a7a2e);border-color:var(--cob-ok,#1a7a2e);color:#fff}
.cob .cob-mes.e-en-disco{background:transparent;border-style:solid;color:var(--cob-warn,#8a6d00)}
.cob .cob-mes.e-falta{background:repeating-linear-gradient(45deg,transparent,transparent 3px,var(--cob-hatch,rgba(0,0,0,.10)) 3px,var(--cob-hatch,rgba(0,0,0,.10)) 6px);border-style:dashed;color:var(--cob-dim,#6b6047)}
@media (max-width:420px){.cob .cob-mes{width:17px;height:17px;font-size:10px}}
`;

function celdaMes(f) {
  const estado = SIMBOLO_ESTADO[f.estado] ? f.estado : "falta";
  const rotulo = `${mesLargo(f.periodo)} · ${GLOSA_ESTADO[estado]}`;
  return `<span class="cob-mes e-${esc(estado)}" title="${esc(rotulo)}" aria-label="${esc(rotulo)}">${SIMBOLO_ESTADO[estado]}</span>`;
}

/** La rejilla por cuenta: una celda por mes exigible, con su glifo y su rótulo. Es donde el
 *  hueco se VE como hueco. Sin cuentas devuelve "" — la frase de arriba ya lo dijo todo. */
export function rejillaDeMeses(decl) {
  if (!decl || !decl.conocida || !decl.cuentas.length) return "";
  const filas = decl.cuentas.map((c) => `<div class="cob-cuenta">
      <div class="cob-nombre">${esc(c.cuenta)} <span class="cob-conteo">${c.cargados}/${c.exigibles} meses cargados</span></div>
      <div class="cob-meses">${c.filas.map(celdaMes).join("")}</div>
    </div>`).join("");
  const leyenda = Object.keys(SIMBOLO_ESTADO)
    .map((e) => `${SIMBOLO_ESTADO[e]} ${GLOSA_ESTADO[e]}`).join(" · ");
  return `<p class="cob-leyenda">${esc(leyenda)}</p>${filas}`;
}

/**
 * La tira completa, lista para pegar. `detalle: true` mete la rejilla dentro de un
 * `<details>` (cerrado): la frase se lee siempre, el mapa mes a mes se abre si se quiere.
 * Sin JavaScript — `<details>` es HTML, igual que en el formulario.
 *
 * @param {object} decl  salida de `declararCobertura`
 * @param {{titulo?:string, detalle?:boolean, comando?:string}} [opts]
 */
export function bannerCobertura(decl, { titulo = "Sobre cuánto habla esta página", detalle = true, comando = COMANDO_CARGAR } = {}) {
  const d = decl || declararCobertura({});
  const extra = [];
  if (d.conocida) {
    if (d.enDisco > 0) extra.push(`${d.enDisco} ya está${d.enDisco === 1 ? "" : "n"} en tu disco, sin cargar.`);
    if (d.faltan > 0) extra.push(`${d.faltan} mes(es) ni siquiera están bajados.`);
    if (d.ilegibles > 0) extra.push(`${d.ilegibles} son PDF de imagen (piden OCR).`);
    if (d.huerfanos > 0) extra.push(`${d.huerfanos} cargado(s) ya no tienen su archivo en disco.`);
    if (d.sinPeriodo > 0) extra.push(`${d.sinPeriodo} archivo(s) sin mes reconocible en el nombre.`);
  }
  const rej = detalle ? rejillaDeMeses(d) : "";
  // El comando va SIEMPRE, incluso con cobertura completa: es la ruta de "bajé uno nuevo" a
  // "ya lo cargué", y esconderla cuando todo está al día obliga a recordar que existe.
  const cta = d.nivel === "completa"
    ? `Cuando baje uno nuevo: <code>${esc(comando)}</code>`
    : `Para meter lo que falta: <code>${esc(comando)}</code>`;
  return `<div class="cob cob-${esc(d.nivel)}">
  <span class="cob-t">${esc(titulo)}</span>
  <p class="cob-frase">${esc(d.frase)}</p>
  ${extra.length ? `<p class="cob-mas">${esc(extra.join(" "))}</p>` : ""}
  <p class="cob-cta">${cta}</p>
  ${rej ? `<details><summary>ver mes a mes qué está cargado y qué es un hueco</summary>${rej}</details>` : ""}
</div>`;
}
