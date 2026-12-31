// Acts the CFO prepares for the person to save («Preparó tu CFO»). PURE: no disk, no ledger, no MCP.
//
// The mould is `propuestas.mjs`: the transmitter writes a SEALED draft only after its envelope passed the gate, and nothing here
// writes the ledger. The difference is the content. A proposal never holds a figure; a prepared act is exactly what the person
// dictated (an amount, a date, a category), so it stays in a private local file and NEVER travels back in an envelope: the
// envelope of `preparar-acto` carries the act's name, the draft's id and the validation, nothing else.
//
// The list of acts is CLOSED and each one is saved by the person's own tap through the act's simulate-then-apply route; a draft
// of the first and the third keeps waiting until that route saves its act (`esElMismoActo`), so leaving the simulation loses nothing:
//   pago-hecho        → `/pagos/simular` → `/pagos/guardar`   (a payment the person says they ALREADY made, on a date)
//   gasto-dictado     → `/anotar/linea`                        (a dictated expense, the line the person would type)
//   tope-de-categoria → `/presupuesto/limites/simular` → `…/guardar` (a category's monthly spending cap)
// It never pays, moves money, deletes or corrects an amount: `NUNCA_DEL_CFO` (cfo-actos.mjs) is untouched and a test crosses it.

import { createHmac } from "node:crypto";
import { hasSensitive } from "../finance-recognizers.mjs";
import { TIPOS_POR_ENTIDAD } from "../pago-hecho.mjs";
import { parseAmountToCentavos } from "../ingesta.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";

export const ACTOS_PREPARABLES = Object.freeze(["pago-hecho", "gasto-dictado", "tope-de-categoria"]);
/** What the envelope tells the model to do next: a vocabulary word, not text. */
export const APLICA_CON_PREPARADO = "tarjeta-preparo-tu-cfo";
const ESTADOS_DE_PREPARADO = Object.freeze(["pendiente", "abierto", "descartado", "caducado"]);
/** A draft is a dictation of today: after two days it is not the person's word any more. */
const CADUCA_HORAS_PREPARADO = 48;
const VERSION_PREPARADO = 1;
/** `q-<AAAA-MM-DD>-<nnnn>`: the day it was minted and the day's sequence. */
export const RE_PREPARADO = /^q-\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-\d{4}$/;
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const RE_GENERICA = /^(?:tarjeta [A-Z]+|préstamo [1-9]\d*)$/;
const RE_SELLO = /^hmac-sha256:[0-9a-f]{64}$/;
const RE_CATEGORIA_DE_GASTO = /^gasto\.[a-z0-9-]+$/;
const DIAS_MAX_ATRAS = 62;
const MAX_LINEA = 120;
const MAX_PESOS = 10_000_000;

const GLOSA_DE_PREPARADO = Object.freeze({
  "acto-fuera-de-la-lista": "ese acto no está en la lista cerrada del CFO: pago hecho, gasto dictado o tope de categoría.",
  "sujeto-no-generico": "la deuda va por su seudónimo («tarjeta A», «préstamo 1»), jamás por su nombre.",
  "deuda-desconocida": "el seudónimo no corresponde a ninguna tarjeta ni préstamo del modelo de hoy.",
  "tipo-no-aplica": "ese tipo de pago no es de esa deuda.",
  "fecha-invalida": "una fecha es AAAA-MM-DD.",
  "fecha-futura": "un pago hecho no puede tener fecha después de hoy.",
  "fecha-antigua": "un pago hecho se prepara sólo si es de los últimos dos meses.",
  "monto-requerido": "un pago «otro» y un tope llevan su monto en pesos.",
  "monto-invalido": "el monto es un número en pesos mayor que cero, con a lo más dos decimales.",
  "linea-invalida": "un gasto dictado empieza con su monto y cabe en una línea corta.",
  "linea-con-datos": "la línea parece traer un dato sensible que finco reconoce: no se prepara.",
  "categoria-desconocida": "el tope es de una categoría de gasto de tu taxonomía.",
});
export const ERRORES_DE_PREPARADO = Object.freeze(new Set(Object.keys(GLOSA_DE_PREPARADO)));

function centavosDe(pesos) {
  if (typeof pesos !== "number" || !Number.isFinite(pesos)) return null;
  if (pesos <= 0 || pesos > MAX_PESOS || Math.round(pesos * 100) / 100 !== pesos) return null;
  return parseAmountToCentavos(pesos.toFixed(2));
}

/**
 * Judges ONE act the model asked for, against the model of today. `etiquetaDe(seudonimo)` is `{entidad, etiqueta}` or null:
 * the real label is read here, in the transmitter's process, and stays in the local file; it never goes back in an envelope.
 * @returns {{borrador:null|{acto:string, campos:object}, errores:string[]}}
 */
export function juzgarPreparado(modelo, args, { hoy = modelo.hoy, etiquetaDe } = {}) {
  const acto = args?.acto;
  if (!ACTOS_PREPARABLES.includes(acto)) return { borrador: null, errores: ["acto-fuera-de-la-lista"] };
  const errores = [];
  if (acto === "pago-hecho") {
    const dicho = String(args.deuda ?? "");
    if (!RE_GENERICA.test(dicho)) return { borrador: null, errores: ["sujeto-no-generico"] };
    const deuda = etiquetaDe(dicho);
    if (!deuda) return { borrador: null, errores: ["deuda-desconocida"] };
    if (!TIPOS_POR_ENTIDAD[deuda.entidad]?.includes(args.tipo)) errores.push("tipo-no-aplica");
    const fecha = String(args.fecha ?? "");
    if (!RE_FECHA.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) errores.push("fecha-invalida");
    else if (fecha > hoy) errores.push("fecha-futura");
    else if ((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${fecha}T00:00:00Z`)) / 86_400_000 > DIAS_MAX_ATRAS) errores.push("fecha-antigua");
    let monto = null;
    if (args.tipo === "otro") {
      const c = args.monto_pesos === undefined ? null : centavosDe(args.monto_pesos);
      if (args.monto_pesos === undefined) errores.push("monto-requerido");
      else if (c === null) errores.push("monto-invalido");
      else monto = args.monto_pesos.toFixed(2);
    }
    return errores.length ? { borrador: null, errores } : { borrador: { acto, campos: { entidad: deuda.entidad, etiqueta: deuda.etiqueta, tipo: args.tipo, fecha, monto } }, errores };
  }
  if (acto === "gasto-dictado") {
    const linea = String(args.linea ?? "").replace(/\s+/g, " ").trim();
    if (!linea || linea.length > MAX_LINEA || !/^\$?\s*\d/.test(linea)) return { borrador: null, errores: ["linea-invalida"] };
    if (hasSensitive(linea)) return { borrador: null, errores: ["linea-con-datos"] };
    return { borrador: { acto, campos: { texto: linea } }, errores };
  }
  const categoria = String(args.categoria ?? "");
  if (!RE_CATEGORIA_DE_GASTO.test(categoria) || !modelo.tax?.categorias?.some((c) => c.id === categoria)) errores.push("categoria-desconocida");
  if (args.monto_pesos === undefined) errores.push("monto-requerido");
  else if (centavosDe(args.monto_pesos) === null) errores.push("monto-invalido");
  return errores.length ? { borrador: null, errores }
    : { borrador: { acto, campos: { op: "poner", categoria, monto: args.monto_pesos.toFixed(2) } }, errores };
}

const canonico = (v) => (Array.isArray(v) ? `[${v.map(canonico).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}` : JSON.stringify(v));
const sello = (cuerpo, clave) => `hmac-sha256:${createHmac("sha256", clave).update(canonico(cuerpo), "utf8").digest("hex")}`;

/** The draft as it is written: a file somebody edits by hand no longer verifies (`preparadoIntacto`). */
export function sellarPreparado(borrador, { id, creado_en, clave }) {
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-ausente");
  const cuerpo = { version: VERSION_PREPARADO, id, creado_en, estado: "pendiente", acto: borrador.acto, campos: borrador.campos };
  return { ...cuerpo, sello: sello(cuerpo, clave) };
}

/** Changes only the state of a sealed draft and seals it again. */
export const conEstadoPreparado = (p, estado, clave) => {
  const { sello: _s, ...cuerpo } = p;
  const nuevo = { ...cuerpo, estado };
  return { ...nuevo, sello: sello(nuevo, clave) };
};

export const preparadoIntacto = (p, clave) => {
  if (!p || typeof p.sello !== "string" || !RE_SELLO.test(p.sello)) return false;
  const { sello: s, ...cuerpo } = p;
  return s === sello(cuerpo, clave);
};

const CLAVES_POR_ACTO = Object.freeze({
  "pago-hecho": ["entidad", "etiqueta", "tipo", "fecha", "monto"],
  "gasto-dictado": ["texto"],
  "tope-de-categoria": ["op", "categoria", "monto"],
});

/** The form of a file: `null` if valid. Disk and phone both judge it before using it. */
export function validarPreparado(p) {
  if (!p || typeof p !== "object") return "no-es-objeto";
  if (p.version !== VERSION_PREPARADO) return "version-desconocida";
  if (!RE_PREPARADO.test(String(p.id))) return "id-invalido";
  if (!ACTOS_PREPARABLES.includes(p.acto)) return "acto-fuera-de-la-lista";
  if (!ESTADOS_DE_PREPARADO.slice(0, 3).includes(p.estado)) return "estado-invalido";
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(String(p.creado_en))) return "fecha-invalida";
  if (!p.campos || typeof p.campos !== "object") return "campos-invalidos";
  const claves = CLAVES_POR_ACTO[p.acto];
  if (Object.keys(p.campos).length !== claves.length || !claves.every((k) => Object.hasOwn(p.campos, k))) return "campos-invalidos";
  if (!RE_SELLO.test(String(p.sello))) return "sello-invalido";
  return null;
}

/** `caducado` is derived on reading, like a proposal's `caducada`. */
export function estadoDePreparado(p, ahora = new Date()) {
  if (p.estado !== "pendiente") return p.estado;
  return ahora.getTime() - Date.parse(p.creado_en) > CADUCA_HORAS_PREPARADO * 3_600_000 ? "caducado" : "pendiente";
}

/**
 * Whether a draft prepares the act that was just saved, so saving it settles the draft. `hecho` is what the act's own route saved:
 * for `pago-hecho` the payment mark (`{entidad, etiqueta, tipo, fecha, centavos}`; the amount counts only for «otro», the other
 * kinds take theirs from the model), for `tope-de-categoria` the cap's request (`{op, categoria, monto}`). A dictated expense is
 * settled by its own tap and never here.
 */
export function esElMismoActo(p, acto, hecho) {
  const c = p?.campos;
  if (!c || p.acto !== acto || !hecho) return false;
  if (acto === "pago-hecho") {
    return c.entidad === hecho.entidad && normalizarEtiqueta(c.etiqueta) === normalizarEtiqueta(String(hecho.etiqueta ?? "")) && c.tipo === hecho.tipo
      && c.fecha === hecho.fecha && (c.tipo !== "otro" || parseAmountToCentavos(c.monto) === hecho.centavos);
  }
  if (acto === "tope-de-categoria") {
    const monto = parseAmountToCentavos(c.monto);
    return c.op === hecho.op && c.categoria === hecho.categoria && monto !== null && monto === parseAmountToCentavos(hecho.monto);
  }
  return false;
}

/** The count that goes in an envelope: drafts waiting for the person, nothing else about them. */
export const pendientesDe = (preparados, ahora = new Date()) => preparados.filter((p) => estadoDePreparado(p, ahora) === "pendiente").length;
