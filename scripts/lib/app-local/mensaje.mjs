// app-local/mensaje — what the message box under «Tus tarjetas» does with a line of text. PURE, no model.
//
// The box has four destinations and a closed rule for each: a line that starts with an amount is an expense (it goes to
// `/anotar/linea`); the name or a keyword of one function opens its page; «cómo»/«dónde» plus a function answers with that
// function's name and a button; a clear question is a question for the CFO; anything else is sent nowhere. The catalog is
// closed on purpose: a word outside it is never guessed at. Classifying never sends anything: a question leaves only on the
// separate button «Preguntar» of the notice card (`rutas/tarjetas.mjs`).
//
// `clasificarMensaje` and `describirDestino` are served to the browser as source text (`JS_TARJETAS_CLIENTE`), so the
// destination line the person reads while typing is the SAME judge the server runs on submit. That is why both close over
// nothing: every helper they use is declared inside them.
import { RUTAS } from "./contrato.mjs";

/**
 * The functions the box can open. `claves` are what a person types, already normalized (lowercase, no accents); the name is
 * matched too. `como` is the one sentence «cómo»/«dónde» is answered with. A function whose page is the Mac's alone is not here.
 */
const FUNCIONES = Object.freeze([
  { clave: "anotar", nombre: "Anota un gasto", ruta: RUTAS.anotar, claves: ["anota un gasto", "anotar", "anotar gasto", "anoto", "apuntar", "apunto"],
    como: "Escribes el gasto en la caja de abajo («230 tacos») o lo llenas completo en esa página." },
  { clave: "pagos", nombre: "Ya lo pagué", ruta: RUTAS.pagos, claves: ["ya lo pague", "pagos", "pago", "pagar", "pague"],
    como: "Eliges la tarjeta o el préstamo que pagaste y confirmas antes de guardar." },
  { clave: "gasto", nombre: "Tu gasto", ruta: RUTAS.gasto, claves: ["tu gasto", "gasto", "gastos", "en que gaste"],
    como: "Ves en qué se va tu dinero por categoría y mes." },
  { clave: "plan", nombre: "Plan", ruta: RUTAS.presupuesto, claves: ["plan", "presupuesto", "limites", "topes"],
    como: "Ves tu plan del mes y el límite de cada categoría." },
  { clave: "estados", nombre: "Tus estados de cuenta", ruta: RUTAS.estados, claves: ["tus estados de cuenta", "estados de cuenta", "estado de cuenta", "estados", "estado", "bandeja", "pdf"],
    como: "Mandas el PDF con el clip de la caja o con el botón «Subir el PDF» de una tarjeta; llega a la bandeja de tu Mac." },
  { clave: "registro", nombre: "Tu registro", ruta: RUTAS.registro, claves: ["tu registro", "registro", "cuentas", "mis cuentas"],
    como: "Ves tus cuentas, tarjetas y préstamos, y lo que falta confirmar de cada una." },
  { clave: "semana", nombre: "Tu semana", ruta: RUTAS.semana, claves: ["tu semana", "semana", "resumen semanal"],
    como: "Ves lo que pide atención esta semana." },
  { clave: "tablero", nombre: "Tablero del hogar", ruta: RUTAS.tablero, claves: ["tablero del hogar", "tablero", "panorama", "cuanto puedo gastar"],
    como: "Ves cuánto puedes gastar hoy y qué viene en los próximos días." },
]);

/** The catalog as the page hands it to the script: names and keywords, no routes. */
export const FUNCIONES_PARA_EL_NAVEGADOR = Object.freeze(FUNCIONES.map(({ clave, nombre, claves }) => ({ clave, nombre, claves })));

/**
 * What the text is. `funciones` is `[{clave, nombre, claves}]`. Returns `{tipo}` with `clave` for a function or a guide.
 * Order matters: an amount first (so «2 pagos» is an expense), then «cómo/dónde» + function, then a bare function, then a
 * question, else nothing.
 */
export function clasificarMensaje(texto, funciones) {
  const normal = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[¿?¡!.,;:«»"']/g, " ").replace(/\s+/g, " ").trim();
  const crudo = String(texto ?? "").trim();
  if (!crudo) return { tipo: "vacio" };
  if (/^\$?\s*\d/.test(crudo)) return { tipo: "gasto" };
  const t = normal(crudo);
  const claves = funciones.flatMap((f) => [...f.claves, normal(f.nombre)].map((k) => ({ k, clave: f.clave })));
  const esta = (k) => ` ${t} `.includes(` ${k} `);
  const hallada = claves.filter((x) => esta(x.k)).sort((a, b) => b.k.length - a.k.length)[0];
  if (hallada && /(^| )(como|donde)( |$)/.test(t)) return { tipo: "guia", clave: hallada.clave };
  const sinVerbo = t.replace(/^(abrir|abre|ir a|ve a|ver|mostrar|muestrame|llevame a|quiero ver|quiero abrir)\s+/, "");
  const sinArticulo = sinVerbo.replace(/^(el|la|los|las|mi|mis)\s+/, "");
  const exacta = claves.find((x) => x.k === sinVerbo || x.k === sinArticulo);
  if (exacta) return { tipo: "funcion", clave: exacta.clave };
  if (/[?¿]/.test(crudo) || /^(que|cuanto|cuanta|cuantos|cuantas|cuando|quien|cual|cuales|por que|como|donde|puedo|debo|conviene|me conviene)( |$)/.test(t)) return { tipo: "pregunta" };
  return { tipo: "nada" };
}

/**
 * The line under the box: where this text goes and in which household, BEFORE it is sent. `nombre` is the function's name
 * when there is one. Every sentence says whether anything leaves the phone: only an expense is written, and nothing here is
 * sent to a model. `cfo` is the phrase about the envelopes left, given only to whoever may ask the CFO from the phone.
 */
export function describirDestino(c, nombre, hogar, cfo) {
  const en = ` · ${hogar}`;
  if (c.tipo === "gasto") return `Se anota como gasto, provisional${en}`;
  if (c.tipo === "funcion") return `Abre «${nombre}» · no se envía nada${en}`;
  if (c.tipo === "guia") return `Te dice cómo usar «${nombre}» · no se envía nada${en}`;
  if (c.tipo === "pregunta" && cfo) return `Es una pregunta para tu CFO: sólo sale a Anthropic si pulsas «Preguntar» y gasta sobres (${cfo}) · «Enviar» no manda nada${en}`;
  if (c.tipo === "pregunta") return `Es una pregunta: se hace en «Tu CFO», en la Mac · no se envía nada${en}`;
  if (c.tipo === "nada") return `No sale de aquí: no es un gasto, una función ni una pregunta clara${en}`;
  return `Escribe un gasto («230 tacos»), una función («plan») o una pregunta${en}`;
}

export const funcionDe = (clave) => FUNCIONES.find((f) => f.clave === clave) ?? null;

const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The buttons an answer of the CFO earns: every name it puts between «» that IS a function of the closed catalog, once each, in
 * the order it says them. A name outside the catalog (including «Tu CFO») becomes nothing; the model never makes a route.
 */
export function botonesDeFunciones(texto) {
  const vistos = new Set();
  const botones = [];
  for (const [, dicho] of String(texto ?? "").matchAll(/«([^»]{1,60})»/g)) {
    const f = FUNCIONES.find((x) => sinAcentos(x.nombre) === sinAcentos(dicho));
    if (f && !vistos.has(f.clave)) { vistos.add(f.clave); botones.push({ nombre: f.nombre, ruta: f.ruta }); }
  }
  return botones;
}

const TARJETAS_DE_DESTINO = Object.freeze({ estado: "Estados de cuenta", clasificar: "Por clasificar", preparado: "Preparó tu CFO" });

/**
 * The «Ir a» buttons of the destinations the server already validated: a function of the catalog, one payment card by its real
 * label, or a kind of card. Anything else is dropped; the route is built here, never taken from the model.
 */
export function botonesDeDestinos(destinos) {
  const botones = [];
  for (const d of destinos ?? []) {
    if (d?.tipo === "funcion") { const f = funcionDe(d.clave); if (f) botones.push({ nombre: f.nombre, ruta: f.ruta, ir: true }); }
    else if (d?.tipo === "pago" && typeof d.etiqueta === "string") botones.push({ nombre: d.etiqueta, ruta: `${RUTAS.tarjetas}?ir=${encodeURIComponent(`pago:${d.etiqueta}`)}`, ir: true });
    else if (d?.tipo === "tarjeta" && TARJETAS_DE_DESTINO[d.clase]) botones.push({ nombre: TARJETAS_DE_DESTINO[d.clase], ruta: `${RUTAS.tarjetas}?ir=${d.clase}`, ir: true });
  }
  return botones.filter((b, i) => botones.findIndex((x) => x.ruta === b.ruta) === i);
}

/** Every function of the catalog as a button: what the box offers when the model did not answer. */
export const botonesDelCatalogo = () => FUNCIONES.map((f) => ({ nombre: f.nombre, ruta: f.ruta }));

/** The envelopes left, said before sending. `quedan` is null when the audit trail could not be read. */
export const fraseDeSobres = (quedan, tope) => (quedan === null ? "no se pudo leer cuántos sobres quedan" : `te quedan ${quedan} de ${tope} sobres este mes`);
