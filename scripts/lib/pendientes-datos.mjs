// I1: un pendiente deriva trabajo, nunca otro saldo, resolución o veredicto.
// Sin I/O; los jueces existentes conservan sus reglas. NULL = fuente desconocida.
import { createHash } from "node:crypto";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { indexar, resumenDeTodo } from "./verificacion.mjs";
import { documentosSinLeer, vencimientosDeDocumentos } from "./documentos.mjs";

export const FUENTES_DE_PENDIENTES = Object.freeze(["registro", "verificacion", "cobertura", "documentos"]);
export const CLASES_DE_PENDIENTE = Object.freeze(["dato", "titular", "vinculo", "estado", "documento"]);
export const NOMBRES_DE_PENDIENTE = Object.freeze({ dato: "Datos por completar o confirmar", titular: "Titular por asignar",
  vinculo: "Vínculo con sus estados", estado: "Estados por incorporar o descargar", documento: "Documentos por revisar" });
const ENTIDADES = ["tarjeta", "prestamo", "cuenta"];
/** El objeto de «falta tu ingreso» (P8): todavía no existe, así que su etiqueta es un nombre fijo. */
export const INGRESO_DEL_HOGAR = Object.freeze({ entidad: "ingreso", etiqueta: "ingreso del hogar" });
const objetoDe = (entidad, etiqueta) => ({ entidad, etiqueta: normalizarEtiqueta(etiqueta) });
const igual = (a, b) => a.entidad === b.entidad && a.etiqueta === b.etiqueta;

export function claveDePendiente(causa, objeto, alcance) {
  return "p-" + createHash("sha256").update(JSON.stringify([causa, objeto.entidad, normalizarEtiqueta(objeto.etiqueta), alcance])).digest("hex");
}

/** Titular financiero declarado; nunca autor de captura, login ni primer participante. */
export function titularDeDato(fila, participantes = []) {
  if (fila?.titular === "mancomunada") return { estado: "compartida", persona: null };
  const p = fila?.titular != null ? participantes.find((p) => p.nombre === fila.titular)
    : participantes.find((p) => p.id === fila?.participante_id);
  return p ? { estado: "persona", persona: p.nombre } : { estado: "por-asignar", persona: null };
}

/** Objetos activos: el lector entrega sólo filas vigentes; retiradas no crean exigencias. */
export function componerPendientesDatos({ porEntidad = null, participantes = null, verificaciones = null,
  cobertura = null, documentos = null, datos = null, requeridos = [], hoy } = {}) {
  const fuentes = { registro: porEntidad !== null && participantes !== null, verificacion: porEntidad !== null && verificaciones !== null,
    cobertura: cobertura !== null, documentos: documentos !== null && verificaciones !== null };
  const objetos = Object.entries(porEntidad ?? {}).flatMap(([entidad, filas]) => filas.map((fila) => ({
    objeto: objetoDe(entidad, fila.etiqueta), fila, titular: titularDeDato(fila, participantes ?? []),
  })));
  const vistos = new Map();
  const anotar = (clase, causa, objeto, alcance, motivo, documental = false) => {
    const clave = claveDePendiente(causa, objeto, alcance);
    const sujeto = objetos.find((o) => igual(o.objeto, objeto));
    const titular = sujeto?.titular ?? { estado: "por-asignar", persona: null };
    if (!vistos.has(clave)) vistos.set(clave, { clave, clase, causa, objeto, alcance, motivo, titular,
      // La capacidad de actuar no asigna la tarea ni convierte al titular en responsable.
      responsable: null, puede_actuar: documental ? "solo-capitan" : "escritura" });
  };
  const verificacion = fuentes.verificacion ? resumenDeTodo(porEntidad, indexar(verificaciones), hoy) : null;
  for (const p of verificacion?.faltantes ?? []) anotar("dato", "dato-por-confirmar", objetoDe(p.entidad, p.etiqueta), p.campo, p.motivo);
  // Requerimientos no verificables del plan se unen por el MISMO hecho/campo.
  for (const p of requeridos) anotar("dato", "dato-por-confirmar", objetoDe(p.entidad, p.etiqueta), p.campo, p.motivo);
  if (fuentes.registro) for (const o of objetos.filter((o) => ENTIDADES.includes(o.objeto.entidad))) {
    if (o.titular.estado === "por-asignar") anotar("titular", "titular-no-declarado", o.objeto, "titular", "por-asignar");
    const inst = o.fila.institucion;
    const ambiguo = inst && objetos.filter((x) => x.fila.institucion === inst).length > 1;
    if (!inst || ambiguo) anotar("vinculo", "vinculo-documental", o.objeto, "institucion", ambiguo ? "vinculo-ambiguo" : "sin-vinculo");
    // Una cuenta del registro sin ningún estado entra al mapa (D3, recibo 0426) sólo para el
    // denominador: aquí sigue siendo la MISMA «nunca documentada», con su clave de siempre (0421).
    else if (cobertura && !cobertura.cuentas.some((c) => c.cuenta === inst && !c.sin_estados)
      && !(cobertura.ingeridosSinArchivo ?? []).some((d) => d.institucion === inst)
      && !(documentos ?? []).some((d) => igual(objetoDe(d.sujeto_entidad, d.sujeto_etiqueta), o.objeto))) {
      anotar("estado", "estado-no-utilizable", o.objeto, "historia", "nunca-documentada", true);
    }
    if (o.objeto.entidad === "prestamo" && o.fila.dia_pago == null) anotar("dato", "dato-por-confirmar", o.objeto, "dia_pago", "campo-vacio");
  }
  // P8 (recibo 0426): un pendiente por objeto que FALTA, no por uno que existe. Sin ningún ingreso el
  // plan no sabe cuánto sobra para deuda; sólo se afirma si el lector ENTREGÓ la tabla vacía (sin la
  // clave no se leyó, y no leer no es «no hay»). Clave fija: el objeto es el ingreso del hogar.
  if (fuentes.registro && Array.isArray(porEntidad.ingreso) && porEntidad.ingreso.length === 0) {
    anotar("dato", "objeto-faltante", INGRESO_DEL_HOGAR, "existencia", "sin-ingreso", true);
  }
  for (const c of cobertura?.cuentas ?? []) {
    const sujetos = objetos.filter((o) => o.fila.institucion === c.cuenta);
    // Un vínculo ambiguo no elige cuenta ni duplica el mismo documento por titular.
    const objeto = sujetos.length === 1 ? sujetos[0].objeto : objetoDe("documental", c.cuenta);
    // Una carpeta de una entidad retirada no vuelve a exigir trabajo; una sin estados ya se anotó arriba.
    if (c.retirada || c.sin_estados) continue;
    if (!sujetos.length) anotar("vinculo", "vinculo-documental", objeto, "institucion", "sin-cuenta");
    // «Al día» cuenta el ÚLTIMO estado de cada cuenta (el capitán, 2026-12-03, FIC-17): los anteriores
    // son opcionales y los ofrece la tira de seis meses, no la lista de lo que falta.
    for (const f of c.filas.slice(-1)) if (f.estado !== "cargado") anotar("estado", "estado-no-utilizable", objeto, f.periodo,
      f.estado === "falta" ? "falta-descargar" : f.legible === "imagen" ? "requiere-ocr" : f.legible === "?" ? "lectura-desconocida" : "por-incorporar", true);
  }
  // I5 (recibo 0400): un dato entre dos fuentes. Una DIFERENCIA pide elegir (C05/C08); una
  // solicitud abierta espera un documento, y leerlo es de la Mac (H8). Sólo de cosas activas.
  for (const d of datos?.alcances ?? []) {
    const objeto = objetoDe(d.entidad, d.clave);
    if (!objetos.some((o) => igual(o.objeto, objeto))) continue;
    if (d.estado === "diferencia") anotar("dato", "diferencia-de-fuentes", objeto, d.campo, "documento-discrepa");
    if (d.solicitud) anotar("documento", "esperando-documento", objeto, d.campo, "solicitud-abierta", true);
  }
  // I7: la observación de portal sin alcance comparable espera SU misma pregunta de actualidad.
  for (const d of datos?.compras ?? []) {
    const objeto = objetoDe(d.entidad, d.clave);
    if (d.entidad === 'documental' || objetos.some((o) => igual(o.objeto, objeto)))
      anotar('dato', 'compra-por-confirmar', objeto, d.ref, 'coincidencia-por-revisar');
  }
  for (const d of datos?.saldos ?? []) {
    const objeto = objetoDe(d.entidad, d.clave);
    if (objetos.some((o) => igual(o.objeto, objeto))) anotar('dato', 'saldo-hoy-en-espera', objeto, d.fecha, 'saldo-sin-alcance');
  }
  if (fuentes.documentos) {
    for (const d of documentosSinLeer(documentos, verificaciones, datos?.evidencias ?? [])) anotar("documento", "documento-sin-leer",
      objetoDe(d.sujeto_entidad, d.sujeto_etiqueta), String(d.id), "sin-leer", true);
    for (const d of vencimientosDeDocumentos(documentos, hoy)) if (["vencido", "sin-vigencia"].includes(d.estado)) {
      anotar("documento", "vigencia-documental", objetoDe(d.entidad, d.etiqueta), "vigencia", d.estado, true);
    }
  }
  const lista = [...vistos.values()].sort((a, b) => a.clave.localeCompare(b.clave));
  const desconocidas = FUENTES_DE_PENDIENTES.filter((f) => !fuentes[f]);
  const nObjetos = Object.values(porEntidad ?? {}).reduce((n, filas) => n + filas.length, 0);
  const observado = nObjetos + (cobertura?.cuentas.length ?? 0) + (documentos?.length ?? 0);
  return { lista, fuentes, desconocidas, n: desconocidas.length ? null : lista.length,
    estado: desconocidas.length ? "desconocido" : !observado ? "sin-datos" : lista.length ? "pendiente" : "sin-pendientes-observados",
    por_clase: Object.fromEntries(CLASES_DE_PENDIENTE.map((c) => [c, lista.filter((p) => p.clase === c).length])),
    campos: verificacion ? { total: verificacion.total, verificados: verificacion.verificados, por_motivo: verificacion.por_motivo } : null };
}

/**
 * Lo contestado que sólo espera el papel que lo confirme (tu palabra vigente, o una solicitud de
 * documento abierta): sigue en la lista, pero no pide nada de ti hoy ni le quita el «al día» a su cuenta.
 */
export function esperaPapel(p) {
  return (p?.clase === "dato" && p.causa === "dato-por-confirmar" && p.motivo === "solo-declarado")
    || p?.causa === "esperando-documento";
}

/** Las DOS palabras de la puesta a punto, del MISMO juez (`esperaPapel`): por hacer y esperan papel. `null` sin lista leída. */
export function contarPuesta(p) {
  if (p.n === null) return { por_hacer: null, esperan_papel: null };
  const esperan_papel = p.lista.filter(esperaPapel).length;
  return { por_hacer: p.lista.length - esperan_papel, esperan_papel };
}

/** Los chips y el tablero reciben el mismo censo sin identidad bancaria, prosa, rutas ni cifras. */
export function resumenDePendientesDatos(p) {
  return { estado: p.estado, n: p.n, ...contarPuesta(p), por_clase: p.por_clase, desconocidas: p.desconocidas, claves: p.lista.map((x) => x.clave) };
}

export function datosDeFicha(pendientes, entidad, etiqueta) {
  const objeto = objetoDe(entidad, etiqueta);
  return pendientes.lista.filter((p) => igual(p.objeto, objeto));
}

export function validarResumenDePendientes(p) {
  return p != null && ["desconocido", "sin-datos", "pendiente", "sin-pendientes-observados"].includes(p.estado)
    && (p.n === null || Number.isSafeInteger(p.n) && p.n >= 0)
    && Array.isArray(p.desconocidas) && p.desconocidas.every((f) => FUENTES_DE_PENDIENTES.includes(f))
    && (p.desconocidas.length > 0) === (p.n === null)
    && CLASES_DE_PENDIENTE.every((c) => Number.isSafeInteger(p.por_clase?.[c]) && p.por_clase[c] >= 0)
    && Object.keys(p.por_clase).every((c) => CLASES_DE_PENDIENTE.includes(c))
    && (p.n === null || Object.values(p.por_clase).reduce((a, b) => a + b, 0) === p.n)
    && (p.n === null ? p.por_hacer === null && p.esperan_papel === null
      : Number.isSafeInteger(p.por_hacer) && Number.isSafeInteger(p.esperan_papel) && p.por_hacer >= 0 && p.esperan_papel >= 0 && p.por_hacer + p.esperan_papel === p.n)
    && Array.isArray(p.claves) && p.claves.every((k) => /^p-[a-f0-9]{64}$/.test(k))
    && new Set(p.claves).size === p.claves.length && (p.n === null || p.claves.length === p.n);
}
