// Part of `contrato.mjs`: the state of the statements page and of «Bandeja y carga».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { erroresDeHuecos, errorDeToken, erroresDeSimulacion, esConteo, RE_MES } from "./contrato-comun.mjs";

/**
 * P4: las dos vías del plan de carga (`VIAS` de `plan-de-carga.mjs`, `VIAS_DE_CARGA` de
 * `acciones/cargar.mjs`; un test las cruza). Desde el recibo 0429 la pantalla no ofrece elegir la
 * resolución del OCR: va la del perfil, como en «Tus estados de cuenta». Y los vocabularios de sus
 * renglones: los cuatro estados (`ESTADOS_DE_FILA` de `filas-de-carga.mjs`), de dónde sale un «no se
 * pudo» y la verificación de lo que entró (`VERIFICACIONES_DE_INGESTA` de `acuse-ingesta.mjs`); un
 * test los cruza.
 */
export const VIAS_DE_CARGA_APP = Object.freeze(["pegar", "ocr"]);
export const ESTADOS_DE_FILA_APP = Object.freeze(["cargando", "no-se-pudo", "listo", "cargado"]);
export const ORIGENES_DE_NO_SE_PUDO_APP = Object.freeze(["plan", "carga"]);
export const VERIFICACIONES_APP = Object.freeze(["explicable", "sin-verificar", "cuadra"]);

const RE_KEBAB = /^[a-z0-9][a-z0-9-]*$/;
const esTexto = (x) => typeof x === "string" && x.length > 0;

/** Un documento del plan de carga, como lo muestra la pantalla (sin su ruta). */
function errorDeDocumento(d, donde, via = null) {
  if (!d || typeof d !== "object") return `${donde}:no-objeto`;
  for (const k of ["alias", "institucion", "perfil", "archivo"]) if (!esTexto(d[k])) return `${donde}:sin-${k}`;
  if (!RE_MES.test(d.periodo ?? "")) return `${donde}:sin-periodo`;
  if (!VIAS_DE_CARGA_APP.includes(d.via) || (via && d.via !== via)) return `${donde}:via-${d.via}`;
  return null;
}

/**
 * I4 «Tus estados de cuenta»: los MISMOS vocabularios de `recepcion-pdf.mjs` (`MOTIVOS_DE_RECEPCION`,
 * `ESTADOS_DE_LOTE`; un test los cruza: acá se repiten porque este módulo no importa nada) y los
 * resultados de `acciones/estados.mjs`.
 */
export const MOTIVOS_DE_RECEPCION_APP = Object.freeze([
  "demasiados-archivos", "archivo-vacio", "archivo-muy-grande", "no-es-pdf",
  "repetido-en-el-lote", "ya-en-la-bandeja", "ya-en-tu-archivo", "sin-espacio", "espacio-sin-medir", "no-se-copio",
]);
export const ESTADOS_DE_LOTE_APP = Object.freeze(["se-intentara", "requiere-ocr", "mes-ocupado", "mes-repetido", "sin-mes", "otra-cuenta", "sin-cuenta", "en-su-carpeta", "ya-no-esta"]);
export const RESULTADOS_DE_ESTADOS = Object.freeze(["entro", "no-entro", "requiere-ocr", "detenido"]);
const RE_LOTE = /^[0-9a-f]{64}(,[0-9a-f]{64})*$/;

/** 0421: el primer estado a traer es un mes, la fecha de su corte (o de su cota), si es exacta y el siguiente; nada más. */
export const esPrimerEstado = (p) => p != null && RE_MES.test(p.periodo ?? "") && RE_MES.test(p.siguiente ?? "")
  && /^\d{4}-\d{2}-\d{2}$/.test(p.corte ?? "") && typeof p.exacto === "boolean";

export function erroresDeEstados(estado) {
  const e = [];
  if (estado.cuenta != null) {
    const c = estado.cuenta;
    if (!/^[0-9a-f]{64}$/.test(c.clave ?? "") || !esTexto(c.etiqueta) || !esTexto(c.de)
      || !Array.isArray(c.meses) || c.meses.some((m) => !RE_MES.test(m.periodo ?? "") || !esTexto(m.nombre) || (m.en_disco != null && typeof m.en_disco !== "boolean"))
      || typeof c.sin_mes !== "boolean") e.push("estados:cuenta-invalida");
    else if (c.primero != null && (!c.sin_mes || !esPrimerEstado(c.primero))) e.push("estados:primero-invalido");
    // P4 (recibo 0425): los datos del corte que el lector no leyó, sólo sin meses pendientes; el último mes cargado o nada.
    else if (c.corte_sin_leer != null && (!Array.isArray(c.corte_sin_leer) || c.corte_sin_leer.some((x) => !["saldo", "pago_minimo"].includes(x))
      || (c.corte_sin_leer.length && (c.meses.length || c.sin_mes)) || (c.ultimo != null && !RE_MES.test(c.ultimo)))) e.push("estados:corte-sin-leer-invalido");
  }
  if (estado.remoto != null && typeof estado.remoto !== "boolean") e.push("estados:remoto-invalido");
  if (!["mac", "capitan", "pareja"].includes(estado.puerta)) e.push("estados:puerta-invalida"); // quién mira decide los bloques (FIC-99)
  if (estado.bandeja != null) e.push(...erroresDeBandeja(estado.bandeja), ...erroresDeHuecos(estado.bandeja.huecos ?? [], "bandeja"));
  const l = estado.limites;
  if (!l || !esConteo(l.archivos) || !esConteo(l.mb_por_archivo) || !esConteo(l.mb_lote)) e.push("estados:sin-limites");
  if (estado.en_bandeja_otros != null && !esConteo(estado.en_bandeja_otros)) e.push("estados:otros");
  const r = estado.recepcion;
  if (r != null) {
    if (!Array.isArray(r)) e.push("estados.recepcion:no-lista");
    else r.forEach((x, i) => {
      if (!esTexto(x?.nombre) || typeof x.ok !== "boolean") e.push(`estados.recepcion#${i}:forma`);
      else if (x.ok && !esTexto(x.guardado_como)) e.push(`estados.recepcion#${i}:sin-nombre`);
      else if (!x.ok && (!MOTIVOS_DE_RECEPCION_APP.includes(x.motivo) || typeof x.glosa !== "string" || x.glosa.length < 8)) e.push(`estados.recepcion#${i}:motivo`);
    });
  }
  const lt = estado.lote;
  if (lt != null) {
    if (!RE_LOTE.test(lt.lote ?? "")) e.push("estados.lote:sin-lote");
    if (lt.token != null) { const x = errorDeToken(lt.token, "estados.lote"); if (x) e.push(x); }
    if (!Array.isArray(lt.docs) || !lt.docs.length) e.push("estados.lote:sin-docs");
    else lt.docs.forEach((d, i) => {
      if (!ESTADOS_DE_LOTE_APP.includes(d?.estado)) e.push(`estados.lote.doc#${i}:estado`);
      else if (d.periodo != null && !RE_MES.test(d.periodo)) e.push(`estados.lote.doc#${i}:periodo`);
      else if (["se-intentara", "requiere-ocr", "mes-ocupado", "mes-repetido"].includes(d.estado) && (!esTexto(d.destino) || !esTexto(d.nombre))) e.push(`estados.lote.doc#${i}:sin-destino`);
    });
  }
  const rs = estado.resultados;
  if (rs != null) {
    if (!Array.isArray(rs)) e.push("estados.resultados:no-lista");
    else rs.forEach((x, i) => {
      if (!RESULTADOS_DE_ESTADOS.includes(x?.estado) || !esTexto(x.archivo)) e.push(`estados.resultado#${i}:forma`);
      else if (x.estado === "entro" && ((x.filas_nuevas != null && !esConteo(x.filas_nuevas)) || (x.verificacion != null && !VERIFICACIONES_APP.includes(x.verificacion)))) e.push(`estados.resultado#${i}:resultado`);
      else if (["no-entro", "detenido"].includes(x.estado) && !RE_KEBAB.test(x.motivo ?? "")) e.push(`estados.resultado#${i}:sin-motivo`);
      else if (["entro", "no-entro", "requiere-ocr"].includes(x.estado) && (!esTexto(x.alias) || !RE_MES.test(x.periodo ?? ""))) e.push(`estados.resultado#${i}:sin-alias`);
    });
  }
  e.push(...erroresDeSimulacion(estado.ocr, "estados.ocr"));
  if (estado.ocr?.ok && (!esTexto(estado.ocr.alias) || !RE_MES.test(estado.ocr.periodo ?? ""))) e.push("estados.ocr:sin-documento");
  return e;
}

/** P4 «Bandeja y carga» (lista de `estados`, recibo 0429), FAIL-CLOSED: qué haría el viaje, un renglón por estado, «cargar todo» con token, progreso y las dos simulaciones. */
function erroresDeFila(f, donde) {
  if (!f || typeof f !== "object") return [`${donde}:no-objeto`];
  const e = [];
  if (!ESTADOS_DE_FILA_APP.includes(f.estado)) return [`${donde}:estado`];
  if (!esTexto(f.clave) || !esTexto(f.cuenta)) e.push(`${donde}:sin-cuenta`);
  if (f.periodo != null && !RE_MES.test(f.periodo)) e.push(`${donde}:periodo`);
  if (!Array.isArray(f.archivos) || !f.archivos.every(esTexto)) e.push(`${donde}:archivos`);
  if (f.via != null && !VIAS_DE_CARGA_APP.includes(f.via)) e.push(`${donde}:via`);
  // Lo que se puede volver a pedir lleva su identidad del plan: alias, mes y vía.
  const pedible = f.estado === "listo" || f.estado === "cargando" || (f.estado === "no-se-pudo" && f.origen === "carga");
  if (pedible && (!esTexto(f.alias) || !RE_MES.test(f.periodo ?? "") || !VIAS_DE_CARGA_APP.includes(f.via))) e.push(`${donde}:sin-pedido`);
  if (f.estado === "cargando" && (!f.turno || !esConteo(f.turno.n) || !esConteo(f.turno.de) || f.turno.n < 1 || f.turno.n > f.turno.de || typeof f.turno.ahora !== "boolean")) e.push(`${donde}:turno`);
  if (f.estado === "no-se-pudo" && (!ORIGENES_DE_NO_SE_PUDO_APP.includes(f.origen) || !RE_KEBAB.test(f.motivo ?? ""))) e.push(`${donde}:sin-motivo`);
  if (f.estado === "cargado" && f.resultado != null) {
    const r = f.resultado;
    if ((r.filas_nuevas != null && !esConteo(r.filas_nuevas)) || (r.verificacion != null && !VERIFICACIONES_APP.includes(r.verificacion))) e.push(`${donde}:resultado`);
  }
  if (typeof f.otro_cargado !== "boolean") e.push(`${donde}:otro-cargado`);
  return e;
}

function erroresDeBandeja(estado) {
  const e = [];
  const o = estado.ordenar;
  if (o != null) {
    if (!Array.isArray(o.clasificados) || !Array.isArray(o.pendientes)) e.push("bandeja.ordenar:sin-listas");
    else {
      o.clasificados.forEach((c, i) => {
        if (!["archivo", "destino", "nombre", "perfil", "via"].every((k) => esTexto(c?.[k])) || (c.periodo != null && !RE_MES.test(c.periodo))) e.push(`bandeja.ordenar.clasificado#${i}:forma`);
      });
      o.pendientes.forEach((p, i) => {
        if (!esTexto(p?.archivo) || !RE_KEBAB.test(p?.motivo ?? "") || typeof p?.glosa !== "string" || p.glosa.length < 8) e.push(`bandeja.ordenar.pendiente#${i}:forma`);
      });
    }
    if (o.pdftotext != null && typeof o.pdftotext !== "boolean") e.push("bandeja.ordenar:pdftotext");
  }
  if (estado.filas != null) {
    if (!Array.isArray(estado.filas)) e.push("bandeja.filas:no-lista");
    else {
      estado.filas.forEach((f, i) => e.push(...erroresDeFila(f, `bandeja.fila#${i}`)));
      const claves = estado.filas.map((f) => f?.clave);
      if (new Set(claves).size !== claves.length) e.push("bandeja.filas:clave-repetida");
    }
  }
  const t = estado.todo;
  if (t != null) {
    const x = errorDeToken(t.token, "bandeja.todo");
    if (x) e.push(x);
    if (!Array.isArray(t.items) || !t.items.length) e.push("bandeja.todo:sin-items");
    else t.items.forEach((d, i) => { const y = errorDeDocumento(d, `bandeja.todo.item#${i}`); if (y) e.push(y); });
    if (estado.progreso?.estado === "en-curso") e.push("bandeja.todo:con-carga-en-curso");
  }
  const pr = estado.progreso;
  if (pr != null && (!["en-curso", "terminada"].includes(pr.estado) || !esConteo(pr.hechos) || !esConteo(pr.de) || pr.de < 1 || pr.hechos > pr.de
    || !esConteo(pr.entraron) || !esConteo(pr.no_entraron) || pr.entraron + pr.no_entraron !== pr.hechos)) e.push("bandeja.progreso:forma");
  e.push(...erroresDeSimulacion(estado.mover, "bandeja.mover"));
  if (estado.mover?.ok && (!Array.isArray(estado.mover.clasificados) || !estado.mover.clasificados.length)) e.push("bandeja.mover:sin-clasificados");
  e.push(...erroresDeSimulacion(estado.carga, "bandeja.carga"));
  if (estado.carga?.ok) {
    const c = estado.carga;
    if (!c.pedido || typeof c.pedido !== "object") e.push("bandeja.carga:sin-pedido");
    if (!Array.isArray(c.items) || !c.items.length) e.push("bandeja.carga:sin-items");
    else c.items.forEach((d, i) => { const x = errorDeDocumento(d, `bandeja.carga.item#${i}`); if (x) e.push(x); });
  }
  return e;
}
