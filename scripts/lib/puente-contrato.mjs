// The bridge between the administrator's own household and the shared book of their parents, two installations of finco
// on the same Mac (FC-Entry 152): its whole contract, read by both sides. Each side runs this file from its own copy of the
// code, so `VERSION_PUENTE` names any change to what is below, and a side that reads another version refuses instead of
// guessing. PURE.
//
// What crosses is closed here and nowhere else: the fields of each act's input and of each answer. A field more, a field
// less or a value of another kind is refused before anything is read or written.

export const VERSION_PUENTE = 1;
export const ACTOS_DEL_PUENTE = Object.freeze(["estado", "gasto", "pago"]);
/** What the shared book's door reads from its input, at most: a few closed fields. */
export const MAX_ENTRADA_BYTES = 4096;
/** What the own household reads back, at most (the people, the positions and every expense the bridge noted). */
export const MAX_RESPUESTA_BYTES = 1024 * 1024;
/** How long the own household waits before it stops the other installation's program. */
export const ESPERA_MS = 15_000;
/** The longest concept and category name the shared book's judge takes (libro-juez.mjs): longer is refused there. */
export const MAX_CONCEPTO = 120;
export const MAX_CATEGORIA = 60;

/** The input of each act. «pago» has two shapes: the payment a sibling noted, or «Ya me pagó» when none was. */
const ENTRADAS = Object.freeze({
  estado: [["version", "cuenta"]],
  gasto: [["version", "cuenta", "envio", "fecha", "concepto", "centavos", "categoria", "reparto"]],
  pago: [["version", "cuenta", "envio", "pago_id"], ["version", "cuenta", "envio", "de_id", "centavos", "fecha"]],
});

const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const conLlaves = (o, llaves) => esObjeto(o) && Object.keys(o).length === llaves.length && llaves.every((k) => Object.hasOwn(o, k));
const entero = (v, min = 1) => Number.isSafeInteger(v) && v >= min;
const texto = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ENVIO = /^[0-9a-f]{32}$/;
/** A refusal names a code, never a message: a message could carry a path or a name. */
const MOTIVO = /^[a-z][a-z0-9-]{0,47}$/;

/**
 * Why an act's input is refused before anything is read, or null when its fields are the closed ones of that act. The values
 * themselves (dates, amounts, the split) are the judge's (libro-juez.mjs): this only says which fields may arrive.
 * @param {string} acto @param {unknown} entrada @returns {string|null}
 */
export function entradaInvalida(acto, entrada) {
  if (!Object.hasOwn(ENTRADAS, acto)) return "acto-desconocido";
  if (!ENTRADAS[acto].some((llaves) => conLlaves(entrada, llaves))) return "campos-invalidos";
  if (entrada.version !== VERSION_PUENTE) return "version-distinta";
  if (!texto(entrada.cuenta, 254)) return "campos-invalidos";
  return null;
}

const persona = (p) => conLlaves(p, ["id", "nombre"]) && entero(p.id) && texto(p.nombre, 80);
const posicion = (p) => conLlaves(p, ["persona", "centavos"]) && entero(p.persona) && Number.isSafeInteger(p.centavos);
const envio = (x) => conLlaves(x, ["envio", "acto", "id"]) && ENVIO.test(x.envio) && ["gasto", "pago"].includes(x.acto) && entero(x.id);
const gasto = (g) => conLlaves(g, ["id", "estado", "centavos", "parte"]) && entero(g.id) && ["anotado", "en-duda", "retirado"].includes(g.estado)
  && entero(g.centavos) && entero(g.parte, 0) && g.parte <= g.centavos;
const pagoAbierto = (p) => conLlaves(p, ["id", "de", "centavos", "fecha"]) && entero(p.id) && entero(p.de) && entero(p.centavos) && typeof p.fecha === "string" && FECHA.test(p.fecha);
const lista = (v, cada) => Array.isArray(v) && v.every(cada);

const RESPUESTAS = Object.freeze({
  estado: (r) => conLlaves(r, ["ok", "version", "libro", "yo", "personas", "posiciones", "envios", "gastos", "pagos"]) && /^[0-9a-f]{32}$/.test(r.libro) && entero(r.yo)
    && lista(r.personas, persona) && lista(r.posiciones, posicion) && lista(r.envios, envio) && lista(r.gastos, gasto) && lista(r.pagos, pagoAbierto)
    // A position or an open payment names one of the people sent back; nobody else.
    && r.posiciones.every((p) => r.personas.some((x) => x.id === p.persona)) && r.pagos.every((p) => r.personas.some((x) => x.id === p.de)),
  gasto: (r) => conLlaves(r, ["ok", "version", "id", "parte"]) && entero(r.id) && entero(r.parte, 0),
  pago: (r) => conLlaves(r, ["ok", "version", "id"]) && entero(r.id),
});

/**
 * The answer of the other installation, as the own household reads it: the closed shape of that act, or a refusal with its
 * code. Anything else (another version, a field more, a cut-off line) is the refusal `respuesta-invalida`.
 * @param {string} acto @param {unknown} r
 * @returns {{ok:true, [k:string]: any} | {ok:false, motivo:string}}
 */
export function respuestaLeida(acto, r) {
  if (!esObjeto(r)) return { ok: false, motivo: "respuesta-invalida" };
  if (r.version !== VERSION_PUENTE) return { ok: false, motivo: "version-distinta" };
  if (r.ok === false) return conLlaves(r, ["ok", "version", "motivo"]) && MOTIVO.test(r.motivo) ? { ok: false, motivo: r.motivo } : { ok: false, motivo: "respuesta-invalida" };
  if (r.ok !== true || !Object.hasOwn(RESPUESTAS, acto) || !RESPUESTAS[acto](r)) return { ok: false, motivo: "respuesta-invalida" };
  return r;
}

/** A refusal code as it may leave the shared book's door: a code, or `error` for anything that is not one. */
export const motivoDeSalida = (m) => (typeof m === "string" && MOTIVO.test(m) ? m : "error");

/** What a card says for each refusal. Nothing was written on either side unless the sentence says so. */
const PALABRAS_DEL_PUENTE = Object.freeze({
  "hogar-cerrado": "El hogar de tus padres está cerrado. Ábrelo en tu Mac y vuelve a tocar.",
  "sin-otro-hogar": "Esta Mac no tiene el hogar de tus padres. El puente une dos hogares de la misma Mac.",
  "hogar-sin-libro": "El otro hogar de esta Mac no es un libro compartido.",
  "libro-sin-iniciar": "El libro de tus padres todavía no está iniciado.",
  "cuenta-ajena": "Tu cuenta no es la de quien administra el hogar de tus padres.",
  "sin-persona-en-el-libro": "Tu cuenta todavía no tiene persona en el libro de tus padres. Vincúlala en la Mac, en ese hogar.",
  "version-distinta": "Tus dos hogares tienen versiones distintas de finco. Actualiza los dos y vuelve a tocar.",
  "sin-respuesta": "El hogar de tus padres no contestó a tiempo. Vuelve a tocar: lo que ya llegó no se anota dos veces.",
  "simulacion-caducada": "El libro de tus padres cambió mientras mandabas, y no se anotó nada. Vuelve a tocar.",
  "escritura-en-curso": "Alguien está guardando en el libro de tus padres, y no se anotó nada. Vuelve a tocar en un momento.",
  "cambio-hecho-sin-registro": "Se anotó en el libro de tus padres, pero no se confirmó. Vuelve a tocar para terminar: no se anota dos veces.",
  "reparto-invalido": "Esa persona ya no está en el libro de tus padres, y no se anotó nada.",
  "pago-desconocido": "Ese pago ya no está en el libro de tus padres, y no se anotó nada.",
  "estado-no-permite": "Ese pago ya no espera tu confirmación, y no se anotó nada.",
  "personas-invalidas": "Esa persona no puede pagarte en el libro de tus padres, y no se anotó nada.",
  "monto-invalido": "El libro de tus padres no acepta ese monto, y no se anotó nada.",
  "campos-invalidos": "El libro de tus padres no aceptó esos datos, y no se anotó nada.",
  // Refusals of this household's own side, before anything is sent.
  "ya-no-espera": "Esa tarjeta ya no espera nada: alguien la resolvió antes. No se mandó nada.",
  "concepto-invalido": "Escribe qué fue, en una línea de hasta 120 letras. No se mandó nada.",
  "elige-hermano": "Elige a cuál de tus hermanos le toca. No se mandó nada.",
  "libro-distinto": "El libro de tus padres ya no es el mismo al que mandaste esta fila, y no se anotó nada.",
  "otro-monto": "Tu hermano anotó otro monto en el libro de tus padres: revísalo allá. No se confirmó nada.",
  "ya-enviado": "Tu «Sí» ya iba en camino: tócalo otra vez para terminarlo.",
  "solo-quien-administra": "El puente lo usa solo quien administra este hogar y está en el libro de tus padres. No se mandó nada.",
});
export const palabrasDelPuente = (motivo) => PALABRAS_DEL_PUENTE[motivo] ?? "El hogar de tus padres no lo aceptó, y no se anotó nada.";
