// Part of `contrato.mjs`: the state of «Corregir un mes» and of the reviews that wait on it.
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { erroresDeHuecos, errorDeToken } from "./contrato-comun.mjs";

/** P2: los vocabularios cerrados del juez manual (`correccion-manual.mjs`). */
export const CAUSAS_DE_CORRECCION_APP = Object.freeze(["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"]);
export const COMPONENTES_DE_ASERCION_APP = Object.freeze(["cargos", "pagos", "saldo_anterior", "saldo_cierre", "saldo_a_meses"]);
export const BASES_DE_LECTURA_APP = Object.freeze(["produccion", "refuerzo"]);
/** I3: los vocabularios cerrados de la revisión en espera (`revision-documento.mjs`; un test los cruza). */
export const ESTADOS_DE_REVISION_APP = Object.freeze(["en-revision", "pausada"]);
export const INTENTOS_DE_REVISION_APP = Object.freeze(["sin-probar", "no-cierra", "cierra", "rechazo-al-escribir"]);
export const CAMBIOS_DE_LECTURA_APP = Object.freeze(["documento", "lectura", "base"]);
const esEnteroNoNeg = (x) => Number.isSafeInteger(x) && x >= 0;

/**
 * I3: lo que la pantalla puede decir de una revisión en espera. Sólo identidad, estado y CONTEOS:
 * los valores tecleados contra el papel viven en `correcciones` (de una revisión vigente) y en
 * ningún otro lado del estado.
 */
function erroresDeEsperas(estado) {
  const e = [];
  const r = estado.revision;
  if (r != null) {
    if (!Number.isSafeInteger(r.rev) || r.rev < 1) e.push("corregir.revision:rev");
    if (!ESTADOS_DE_REVISION_APP.includes(r.estado)) e.push("corregir.revision:estado");
    if (!INTENTOS_DE_REVISION_APP.includes(r.intento)) e.push("corregir.revision:intento");
    if (typeof r.vigente !== "boolean" || typeof r.libro_cambio !== "boolean") e.push("corregir.revision:vigencia");
    if (!Array.isArray(r.cambios) || !r.cambios.every((c) => CAMBIOS_DE_LECTURA_APP.includes(c)) || (r.vigente === (r.cambios?.length > 0))) e.push("corregir.revision:cambios");
    if (!BASES_DE_LECTURA_APP.includes(r.base)) e.push("corregir.revision:base");
    if (!Array.isArray(r.causas) || !r.causas.every((c) => CAUSAS_DE_CORRECCION_APP.includes(c))) e.push("corregir.revision:causas");
    if (r.vigente === true && Array.isArray(estado.correcciones) && Array.isArray(r.causas) && r.causas.length !== estado.correcciones.length) e.push("corregir.revision:correcciones-de-otra-revision");
    if (r.vigente === false && Array.isArray(estado.correcciones) && estado.correcciones.length) e.push("corregir.revision:aplica-una-revision-caducada");
  }
  if (!Array.isArray(estado.otras ?? [])) e.push("corregir:otras-no-lista");
  else (estado.otras ?? []).forEach((o, i) => {
    if (!/^[0-9a-f]{64}$/.test(o?.sha ?? "") || !Number.isSafeInteger(o?.rev) || o.rev < 1 || !esEnteroNoNeg(o?.n_correcciones) || !BASES_DE_LECTURA_APP.includes(o?.base)) e.push(`corregir:otra#${i}:sin-forma`);
  });
  if (estado.esperas != null) {
    if (!Array.isArray(estado.esperas)) e.push("corregir:esperas-no-lista");
    else estado.esperas.forEach((x, i) => {
      if (!/^[0-9a-f]{64}$/.test(x?.sha ?? "") || typeof x?.institucion !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(x?.periodo ?? "")
        || typeof x?.carpeta !== "string" || !BASES_DE_LECTURA_APP.includes(x?.base)) e.push(`corregir:espera#${i}:sin-identidad`);
      if (!ESTADOS_DE_REVISION_APP.includes(x?.estado) || !INTENTOS_DE_REVISION_APP.includes(x?.intento)) e.push(`corregir:espera#${i}:estado`);
      if (!esEnteroNoNeg(x?.n_correcciones) || !Number.isSafeInteger(x?.rev) || x.rev < 1) e.push(`corregir:espera#${i}:conteos`);
      const extra = Object.keys(x ?? {}).filter((k) => !["sha", "institucion", "periodo", "carpeta", "base", "estado", "intento", "n_correcciones", "rev", "actualizada_en", "actualizada_por"].includes(k));
      if (extra.length) e.push(`corregir:espera#${i}:campos-de-mas`);
    });
  }
  return e;
}

/** P2 «Corregir un mes»: el detalle sensible ya viene juzgado por `ingesta-pdf --detalle-json`. */
export function erroresDeCorregir(estado) {
  const e = [];
  if (!Array.isArray(estado.correcciones)) e.push("corregir:correcciones-no-lista");
  else estado.correcciones.forEach((c, i) => {
    if (!CAUSAS_DE_CORRECCION_APP.includes(c?.modo)) e.push(`corregir:correccion#${i}:causa-desconocida`);
  });
  if (!Array.isArray(estado.causas) || estado.causas.join("|") !== CAUSAS_DE_CORRECCION_APP.join("|")) e.push("corregir:causas-no-cerradas");
  if (!Array.isArray(estado.componentes) || estado.componentes.join("|") !== COMPONENTES_DE_ASERCION_APP.join("|")) e.push("corregir:componentes-no-cerrados");
  if (estado.ref != null && typeof estado.ref !== "string") e.push("corregir:ref-no-texto");
  if (estado.modo != null && !CAUSAS_DE_CORRECCION_APP.includes(estado.modo)) e.push("corregir:modo-desconocido");
  e.push(...erroresDeEsperas(estado));
  const d = estado.documento;
  if (d == null) {
    if (!estado.filtros || typeof estado.filtros !== "object") e.push("corregir:sin-filtros");
    if (estado.revision != null) e.push("corregir:revision-sin-documento");
    return e;
  }
  if (typeof d.lectura !== "string" || !/^[0-9a-f]{16}$/.test(d.lectura)) e.push("corregir:documento-sin-lectura");
  if (typeof d.institucion !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.periodo ?? "")) e.push("corregir:documento-sin-identidad");
  if (typeof d.carpeta !== "string" || typeof d.perfil !== "string" || typeof d.ocr !== "boolean") e.push("corregir:documento-sin-origen");
  if (typeof d.sha !== "string" || !/^[0-9a-f]{64}$/.test(d.sha)) e.push("corregir:documento-sin-sha");
  if (!BASES_DE_LECTURA_APP.includes(d.base)) e.push("corregir:base-desconocida");
  if (!Array.isArray(d.sin_paso) || !d.sin_paso.every((r) => typeof r === "string")) e.push("corregir:sin-paso-no-lista");
  const det = d.detalle;
  if (!det || typeof det !== "object") e.push("corregir:sin-detalle");
  else {
    for (const k of ["filas", "perdidas", "omitidas", "acusadas", "implicaciones"]) if (!Array.isArray(det[k])) e.push(`corregir:detalle-${k}-no-lista`);
    for (const [k, lista] of [["fila", det.filas], ["perdida", det.perdidas]]) if (Array.isArray(lista)) lista.forEach((f, i) => {
      if (typeof f?.ref !== "string" || !Number.isInteger(f?.pagina) || !Number.isFinite(f?.y0)) e.push(`corregir:${k}#${i}:sin-geometria`);
      if (f?.fecha !== null && typeof f?.fecha !== "string") e.push(`corregir:${k}#${i}:fecha-invalida`);
      if (typeof f?.descripcion !== "string") e.push(`corregir:${k}#${i}:descripcion-invalida`);
      if (f?.monto_centavos !== null && !Number.isInteger(f?.monto_centavos)) e.push(`corregir:${k}#${i}:monto-invalido`);
    });
  }
  const refs = new Set([...(det?.filas ?? []), ...(det?.perdidas ?? [])].map((f) => f.ref));
  if (estado.ref != null && !refs.has(estado.ref)) e.push("corregir:ref-fuera-del-detalle");
  for (const [nombre, s] of [["simulacion", estado.simulacion], ["auto", estado.auto]]) {
    if (s == null) continue;
    if (typeof s.ok !== "boolean") { e.push(`corregir:${nombre}-sin-ok`); continue; }
    if (s.ok) {
      const x = errorDeToken(s.token, `corregir.${nombre}`); if (x) e.push(x);
      if (nombre === "simulacion" && (!s.acuse || typeof s.acuse.asercion_posible !== "boolean" || typeof s.acuse.cuadre_exacto !== "boolean" || typeof s.acuse.composicion_cierra !== "boolean")) e.push("corregir:simulacion-sin-acuse");
    } else {
      e.push(...erroresDeHuecos(s.huecos ?? [], `corregir.${nombre}`));
      const g = s.diagnostico;
      if (g != null && (typeof g.asercion_posible !== "boolean" || typeof g.cuadre_exacto !== "boolean" || typeof g.composicion_cierra !== "boolean")) e.push(`corregir:${nombre}-diagnostico-invalido`);
    }
  }
  return e;
}
