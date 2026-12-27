// Part of `contrato.mjs`: the state of the housing rule, the local rules and applying them to the ledger.
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { erroresDeSimulacion, esConteo } from "./contrato-comun.mjs";

/**
 * LO PENDIENTE DE APLICAR (D9): los estados y los archivos de `lib/categorizacion-aplicado.mjs`
 * (`ESTADOS_DE_APLICADO`, `ARCHIVOS_APLICADOS`; un test los cruza: acá se repiten porque este módulo
 * no importa nada). Los LADOS de una regla local son los de `categorizacion-local.mjs`.
 */
export const ESTADOS_DE_APLICADO_APP = Object.freeze(["al-dia", "pendiente", "sin-registro", "registro-invalido"]);
export const ARCHIVOS_APLICADOS_APP = Object.freeze(["local", "store", "taxonomia"]);
export const LADOS_DE_REGLA = Object.freeze(["cargo", "abono", "ambos"]);

/** Lo pendiente de aplicar (D9): un estado del vocabulario y los archivos que cambiaron. */
export function errorDeAplicado(a, donde) {
  if (!a || typeof a !== "object") return `${donde}:aplicado-sin-forma`;
  if (!ESTADOS_DE_APLICADO_APP.includes(a.estado)) return `${donde}:aplicado-estado-desconocido:${a.estado}`;
  if (!Array.isArray(a.cambiaron) || a.cambiaron.some((k) => !ARCHIVOS_APLICADOS_APP.includes(k))) return `${donde}:aplicado-cambiaron-sin-forma`;
  if (a.estado === "pendiente" && !a.cambiaron.length) return `${donde}:pendiente-sin-que-cambio`;
  return null;
}

/** Las carpetas que se ofrecen para una regla o la vivienda: su id y si es una cuenta de débito. */
function errorDeCarpetas(cs, donde) {
  if (!Array.isArray(cs) || cs.some((c) => typeof c?.institucion !== "string" || !c.institucion || typeof c.debito !== "boolean")) return `${donde}:carpetas-sin-forma`;
  return null;
}

/**
 * VIVIENDA, la regla del total mensual (PR 3). FAIL-CLOSED: la regla declarada (o `null`), las
 * carpetas que se ofrecen, la simulación de declararla (con su token, sus meses y su sensibilidad) y
 * la de quitarla.
 */
export function erroresDeDeclararVivienda(estado) {
  const e = [];
  const r = estado.regla;
  if (r !== null && r !== undefined) {
    if (!Number.isInteger(r.total_centavos) || !Number.isInteger(r.tolerancia_centavos) || !Array.isArray(r.instituciones)) e.push("vivienda:regla-sin-forma");
  }
  const x = errorDeCarpetas(estado.carpetas, "vivienda");
  if (x) e.push(x);
  const s = estado.declarar;
  e.push(...erroresDeSimulacion(s, "vivienda.declarar"));
  if (s?.ok) {
    if (!s.entrada || typeof s.entrada !== "object") e.push("vivienda.declarar:sin-entrada");
    if (s.medida) {
      const m = s.medida;
      if (!Array.isArray(m.meses) || !Array.isArray(m.lineas) || !Array.isArray(m.sensibilidad) || !Array.isArray(m.cambios)) e.push("vivienda.declarar:medida-sin-forma");
      for (const k of ["resueltos", "ambiguos", "sinCombinacion", "aVivienda", "aEfectivo"]) if (!esConteo(m[k])) e.push(`vivienda.declarar:sin-${k}`);
    }
  }
  e.push(...erroresDeSimulacion(estado.quitar, "vivienda.quitar"));
  return e;
}

/**
 * P5 · LAS REGLAS LOCALES (PR 3). FAIL-CLOSED: cada regla con su número, su texto, su categoría, su
 * lado y lo que captura HOY (o `null`: sin ledger no se midió, jamás un cero); el menú de categorías y
 * las carpetas; y las simulaciones de crear y de quitar, cada una con su token.
 */
export function erroresDeReglas(estado) {
  const e = [];
  if (!Array.isArray(estado.reglas)) return ["reglas:no-lista"];
  estado.reglas.forEach((r, i) => {
    if (r?.n !== i + 1) e.push(`reglas#${i}:numero`);
    if (typeof r?.texto !== "string" || typeof r?.categoria !== "string" || !LADOS_DE_REGLA.includes(r?.lado)) e.push(`reglas#${i}:forma`);
    if (!Array.isArray(r?.instituciones) || !esConteo(r?.importes)) e.push(`reglas#${i}:carpetas-o-importes`);
    if (r?.capturas !== null && !esConteo(r?.capturas)) e.push(`reglas#${i}:capturas`);
  });
  if (!Array.isArray(estado.categorias) || estado.categorias.some((c) => typeof c !== "string")) e.push("reglas:categorias-sin-forma");
  const x = errorDeCarpetas(estado.carpetas, "reglas");
  if (x) e.push(x);
  const s = estado.simulacion;
  e.push(...erroresDeSimulacion(s, "reglas.simulacion"));
  if (s?.ok) {
    if (!s.entrada || typeof s.entrada !== "object") e.push("reglas.simulacion:sin-entrada");
    if (!Number.isInteger(s.numero)) e.push("reglas.simulacion:sin-numero");
    const m = s.medida;
    if (m != null && (!esConteo(m.capturadas) || !Array.isArray(m.roba) || !Array.isArray(m.por_mes))) e.push("reglas.simulacion:medida-sin-forma");
  }
  const q = estado.quitar;
  e.push(...erroresDeSimulacion(q, "reglas.quitar"));
  if (q?.ok && !Number.isInteger(q.n)) e.push("reglas.quitar:sin-numero");
  return e;
}

/**
 * APLICAR AL LIBRO (PR 3). FAIL-CLOSED: lo pendiente (D9) y, si se probó, el acuse del hijo en su
 * forma (conteos y porcentajes, ni un monto) con el token de lo que se vio.
 */
export function erroresDeAplicar(estado) {
  const e = [];
  const x = errorDeAplicado(estado.aplicado, "aplicar");
  if (x) e.push(x);
  const s = estado.simulacion;
  e.push(...erroresDeSimulacion(s, "aplicar.simulacion"));
  if (s?.ok) {
    const a = s.acuse;
    if (!a || !esConteo(a.total) || !esConteo(a.categorizadas) || !esConteo(a.sin_categoria) || !esConteo(a.pendientes) || !esConteo(a.por_declarar)) e.push("aplicar.simulacion:acuse-sin-forma");
  }
  return e;
}
