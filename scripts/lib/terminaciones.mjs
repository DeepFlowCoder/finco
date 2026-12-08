// terminaciones — qué TARJETA es cada cuenta del export de actividad, derivado de lo que el sistema
// YA tiene (pedido del capitán 2026-10-07: «que el sistema lea esos datos y tome la decisión»).
//
// PURO: texto y filas entran, terminaciones y ataduras salen. Sin fs, sin ledger, sin red.
//
// DOS FUENTES, en este orden de preferencia:
//   1. LO QUE IMPRIMEN LOS ESTADOS de cada carpeta: la terminación de su tarjeta titular y la de
//      cada adicional que factura a ese estado (`terminacionesDeTexto`, guardadas en el libro por la
//      ingesta y por el relleno, migración 0036).
//   2. EL HISTORIAL del propio export contra los movimientos ya ingeridos: las mismas operaciones
//      (fecha + |importe|, con UNICIDAD en los dos lados — la lección Q3 de §B6) aparecen en el estado
//      de la carpeta correcta.
// Una cuenta que casa con DOS carpetas, con ninguna, o a la que las dos fuentes atan a carpetas
// distintas NO se adivina: queda SIN ATAR y quien llama niega la carga entera.
//
// LEAK-SAFE POR CONSTRUCCIÓN: las terminaciones y los valores de cuenta se COMPARAN adentro; lo que
// sale hacia una superficie son carpetas, roles y conteos (`resumenDeAtaduras`).

import { identidadesAmex, normalizar } from "./clasificar-estado.mjs";

/** Una terminación es la cola de dígitos de la tarjeta: 4 o 5 (American Express usa 5). */
export const MIN_DIGITOS_TERMINACION = 4;
export const MAX_DIGITOS_TERMINACION = 5;

/**
 * Coincidencias únicas mínimas para atar una cuenta por HISTORIAL. Con UNA sola, una compra del
 * mismo día y el mismo importe en otra tarjeta basta para atarla mal; con dos la coincidencia
 * casual exige dos repeticiones exactas. La dirección del error no es simétrica: subirlo sólo niega
 * más cargas (ruidoso), bajarlo ata más por casualidad (silencioso).
 */
export const MIN_COINCIDENCIAS_HISTORIAL = 2;

// Patrones CERRADOS de una tarjeta impresa. El de la titular es el MEDIDO (`identidadesAmex`, el que
// `ordenar-estados` ya usa para separar las dos Amex: 15 de 15). Los de las ADICIONALES no se han
// medido contra un estado real: su censo es `sh ops/actividad.sh rellenar` (dry-run, sólo conteos).
// Si no muerden, la fuente 2 (historial) sigue atando; nunca se inventa una terminación.
//   · un número con la forma 4-6-5 de American Express, con o sin máscara (`X`, `*`, `•`);
//   · `terminación 12345` / `termina en 12345` dicho de una tarjeta.
const RE_NUMERO_AMEX = /(?<![\dx*•-])([\dx*•]{4}-[\dx*•]{6}-[\dx*•]{1,5})(?![\dx*•-])/g;
const RE_TERMINACION = /tarjeta[^\n.]{0,60}?(?:terminacion(?:\s+en)?|termina\s+en)\s*:?\s*(\d{4,5})(?!\d)/g;

/** La cola de dígitos de un texto, recortada a una terminación (o null si no alcanza). */
export function colaDeDigitos(valor) {
  const m = /(\d+)\D*$/.exec(String(valor ?? ""));
  if (!m || m[1].length < MIN_DIGITOS_TERMINACION) return null;
  return m[1].slice(-MAX_DIGITOS_TERMINACION);
}

/**
 * La cola de dígitos de un valor de la columna `Cuenta` del export (`-12345`). Un valor sin al menos
 * cuatro dígitos al final no puede compararse contra ninguna tarjeta: null.
 */
export function digitosDeCuenta(valor) {
  const s = String(valor ?? "").trim();
  if (!/\d{4,}$/.test(s)) return null;
  return colaDeDigitos(s);
}

/**
 * ¿Son la misma tarjeta? Una es cola de la otra (un emisor puede imprimir 4 dígitos y exportar 5),
 * comparando al menos `MIN_DIGITOS_TERMINACION`.
 */
export function terminacionesCasan(a, b) {
  if (!a || !b) return false;
  const n = Math.min(a.length, b.length);
  if (n < MIN_DIGITOS_TERMINACION) return false;
  return a.slice(-n) === b.slice(-n);
}

/**
 * Las tarjetas que un estado imprime, como terminación + rol. La titular es la identidad que el
 * estado declara (una sola; si declara más de una, ninguna es «la» titular y todas valen como
 * adicionales). Toda otra tarjeta impresa es una adicional que factura a ese estado.
 * El número completo jamás sale de acá: sólo su cola.
 * @returns {Array<{terminacion:string, rol:"titular"|"adicional"}>}
 */
export function terminacionesDeTexto(texto) {
  const t = normalizar(texto);
  const identidades = identidadesAmex(texto);
  const titular = identidades.length === 1 ? colaDeDigitos(identidades[0]) : null;
  const vistas = new Map();
  if (titular) vistas.set(titular, "titular");
  const agregar = (cola) => {
    if (!cola || [...vistas.keys()].some((v) => terminacionesCasan(v, cola))) return;
    vistas.set(cola, "adicional");
  };
  for (const m of t.matchAll(RE_NUMERO_AMEX)) agregar(colaDeDigitos(m[1]));
  for (const m of t.matchAll(RE_TERMINACION)) agregar(colaDeDigitos(m[1]));
  return [...vistas].map(([terminacion, rol]) => ({ terminacion, rol }));
}

const clave = (fecha, centavos) => `${fecha}|${Math.abs(centavos)}`;

/**
 * Ata cada cuenta del export a su carpeta con las dos fuentes. No consulta el mapa manual ni
 * `--institucion`: eso lo decide quien llama, con el mapa por encima de lo derivado.
 *
 * @param {object} opts
 * @param {string[]} opts.cuentas  valores distintos de la columna Cuenta (opacos).
 * @param {Array<{institucion:string, terminacion:string, rol:string}>} opts.terminaciones  del libro.
 * @param {Array<{cuenta:string, fecha:string, monto_centavos:number}>} opts.historialCsv  filas del export.
 * @param {Array<{institucion:string, fecha:string, monto_centavos:number}>} opts.movimientos  del libro.
 * @returns {Map<string, {carpeta:string|null, via?:string, rol?:string|null, motivo?:string}>}
 */
export function atarCuentas({
  cuentas = [], terminaciones = [], historialCsv = [], movimientos = [],
  minCoincidencias = MIN_COINCIDENCIAS_HISTORIAL,
} = {}) {
  // Historial: una llave cuenta sólo si es ÚNICA en el export y cae en UNA sola fila del libro.
  const enCsv = new Map();
  for (const f of historialCsv) enCsv.set(clave(f.fecha, f.monto_centavos), (enCsv.get(clave(f.fecha, f.monto_centavos)) ?? 0) + 1);
  const enLibro = new Map(); // llave → [institucion…]
  for (const m of movimientos) {
    const k = clave(m.fecha, m.monto_centavos);
    if (!enCsv.has(k)) continue;
    if (!enLibro.has(k)) enLibro.set(k, []);
    enLibro.get(k).push(m.institucion);
  }
  const porHistorial = new Map(); // cuenta → Map(institucion → coincidencias)
  for (const f of historialCsv) {
    const k = clave(f.fecha, f.monto_centavos);
    const donde = enLibro.get(k);
    if (enCsv.get(k) !== 1 || !donde || donde.length !== 1) continue;
    if (!porHistorial.has(f.cuenta)) porHistorial.set(f.cuenta, new Map());
    const c = porHistorial.get(f.cuenta);
    c.set(donde[0], (c.get(donde[0]) ?? 0) + 1);
  }

  const out = new Map();
  for (const cuenta of cuentas) {
    const cola = digitosDeCuenta(cuenta);
    // Fuente 1: los estados.
    const porEstado = new Map(); // carpeta → rol (titular gana si aparece de las dos formas)
    if (cola) {
      for (const t of terminaciones) {
        if (!terminacionesCasan(cola, t.terminacion)) continue;
        if (porEstado.get(t.institucion) !== "titular") porEstado.set(t.institucion, t.rol);
      }
    }
    // Fuente 2: el historial.
    const h = porHistorial.get(cuenta) ?? new Map();
    const conCoincidencias = [...h.keys()];
    const historial = conCoincidencias.length === 1 && h.get(conCoincidencias[0]) >= minCoincidencias
      ? conCoincidencias[0] : null;

    if (porEstado.size > 1) { out.set(cuenta, { carpeta: null, motivo: "ambigua" }); continue; }
    if (porEstado.size === 1) {
      const [carpeta, rol] = [...porEstado][0];
      // Si el historial ATA a OTRA carpeta (con las coincidencias que bastarían para atar), las dos
      // fuentes se contradicen: no se elige. Una coincidencia suelta en otra carpeta no basta para
      // atar por historial, y tampoco basta para desmentir lo que el estado imprime.
      if (conCoincidencias.some((i) => i !== carpeta && h.get(i) >= minCoincidencias)) { out.set(cuenta, { carpeta: null, motivo: "fuentes-en-conflicto" }); continue; }
      out.set(cuenta, { carpeta, via: "estado", rol });
      continue;
    }
    if (conCoincidencias.length > 1) { out.set(cuenta, { carpeta: null, motivo: "ambigua" }); continue; }
    if (historial) { out.set(cuenta, { carpeta: historial, via: "historial", rol: null }); continue; }
    out.set(cuenta, { carpeta: null, motivo: "sin-evidencia" });
  }
  return out;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * La línea para el capitán: carpetas y conteos, jamás una cuenta ni una terminación.
 *   «3 cuentas atadas: 2 a amex (titular + 1 adicional), 1 a amex/Amex2 (titular)»
 * @param {Array<{carpeta:string, via:string, rol?:string|null}>} ataduras
 */
export function resumenDeAtaduras(ataduras) {
  const porCarpeta = new Map();
  for (const a of ataduras) {
    if (!porCarpeta.has(a.carpeta)) porCarpeta.set(a.carpeta, []);
    porCarpeta.get(a.carpeta).push(a);
  }
  const partes = [...porCarpeta].sort(([a], [b]) => a.localeCompare(b)).map(([carpeta, xs]) => {
    const n = (pred) => xs.filter(pred).length;
    const titulares = n((a) => a.via === "estado" && a.rol === "titular");
    const detalle = [
      titulares === 1 ? "titular" : titulares > 1 ? `${titulares} titulares` : null,
      n((a) => a.via === "estado" && a.rol === "adicional") ? plural(n((a) => a.via === "estado" && a.rol === "adicional"), "adicional", "adicionales") : null,
      n((a) => a.via === "historial") ? `${n((a) => a.via === "historial")} por historial` : null,
      n((a) => a.via === "mapa") ? `${n((a) => a.via === "mapa")} por el mapa` : null,
      n((a) => a.via === "institucion") ? `${n((a) => a.via === "institucion")} por --institucion` : null,
    ].filter(Boolean);
    return `${xs.length} a ${carpeta} (${detalle.join(" + ")})`;
  });
  return `${plural(ataduras.length, "cuenta atada", "cuentas atadas")}: ${partes.join(", ")}`;
}
