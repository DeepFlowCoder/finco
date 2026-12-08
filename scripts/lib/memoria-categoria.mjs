// memoria-categoria — la MEMORIA de lo que el capitán ya confirmó (D1 del informe de
// clasificador local, 2026-10-06).
//
// POR QUÉ EXISTE. El diagnóstico midió que un clasificador LOCAL no sirve para nombrar comercios
// NUEVOS (22–45%, y la confianza no separa), pero sí para PRESELECCIONAR lo que el capitán ya
// confirmó alguna vez: una memoria kNN de SÓLO TEXTO (similitud ≥ 0.75, vecinos unánimes, lado
// admitido) acierta 99.6–99.9% y se abstiene sola ante lo nuevo. Esta lib es esa memoria: una
// sugerencia con su evidencia, jamás una escritura al ledger — auto-aplicar una predicción no
// está permitido (D2); lo automático sigue siendo una regla que el capitán aprueba (salvo el acto
// del CFO con cinco confirmaciones sin corregir, FC-Entry 064, que usa esta misma memoria como juez).
//
// SÓLO TEXTO, y está MEDIDO por qué. Con importe/institución/lado como rasgos, el kNN encuentra
// vecinos «muy parecidos» entre transferencias de débito SIN texto (se parecen sólo por cuenta e
// importe) y opina con 65% de precisión; de sólo texto, 84.9%. Además meten montos en el
// razonamiento de la sugerencia. Por eso los rasgos son palabras + n-gramas de caracteres, nada
// más. El LADO no es un rasgo: es un guard duro (`ladoAdmite`), como en `categorizar`.
//
// NADA SE PERSISTE. El modelo se recalcula en cada uso desde la composición (`acciones/comun.
// componer`, filtrando origen taxonomia/local/manual): es estado derivado que envejece y cuesta
// < 0.1 s. Quien lo arma entrega filas YA etiquetadas `{id, descripcion, categoria, lado, origen,
// fecha}`; esta lib no abre disco ni base.
//
// LEAK-SAFE hacia afuera: devuelve ids de categoría, similitud, conteos e ids de evidencia.
// Nunca un monto, una descripción ni un nombre de contraparte.
//
// PURO. Reusa `textoParaAgrupar`/`normalizarDescripcion`/`esPalabraDeFormato` (descriptor,
// proponer) y `ladoAdmite` (categorizar); no los reimplementa.

import { esPalabraDeFormato } from "./descriptor.mjs";
import { normalizarDescripcion, RUIDO_ESTRUCTURAL } from "./proponer.mjs";
import { ladoAdmite } from "./categorizar.mjs";

/** El umbral de la memoria: ≥ esto se sugiere. Medido en el diagnóstico (99.6–99.9% desde 0.75). */
export const UMBRAL_DEFAULT = 0.75;
/** Peso de los n-gramas de caracteres frente a las palabras (Apéndice del informe). */
export const PESO_NGRAMA = 0.35;
/** Una palabra de menos letras no nombra nada: es una sigla o un resto (mismo piso que proponer). */
export const MIN_PALABRA = 3;
/** Umbral de CALIBRACIÓN para la tabla de bandas: deja ver qué pasaría por debajo del default. */
export const UMBRAL_CALIBRACION = 0.50;

// La NOTA de aceptación que una regla o una corrección registra cuando el capitán elige la categoría
// SUGERIDA por la memoria (`sugerida-aceptada`) o elige OTRA (`sugerida-cambiada`). Vocabulario
// CERRADO: sirve para contar la tasa de aceptación real de una sugerencia sin mirar un valor.
export const NOTA_ACEPTADA = "sugerida-aceptada";
export const NOTA_CAMBIADA = "sugerida-cambiada";
export const NOTAS_DE_SUGERENCIA = Object.freeze([NOTA_ACEPTADA, NOTA_CAMBIADA]);

/**
 * La nota de aceptación de una sugerencia: `sugerida-aceptada` si la categoría elegida ES la
 * sugerida, `sugerida-cambiada` si hay sugerencia y se eligió OTRA, y `null` si no hubo sugerencia.
 * Acepta tanto la salida de `sugerir`/`sugerirGrupo` (`{ok:true, categoria, …}`) como la sugerencia
 * ya acotada de una tarjeta o una fila (`{categoria, …}`). PURO y sin un solo valor de fila.
 */
export function notaDeAceptacion(sugerencia, categoria) {
  if (!sugerencia || typeof sugerencia.categoria !== "string" || !sugerencia.categoria) return null;
  return sugerencia.categoria === categoria ? NOTA_ACEPTADA : NOTA_CAMBIADA;
}

// El origen de una etiqueta que vale como confirmación del capitán o de su taxonomía. El par de
// traspasos, la ligadura MSI y la vivienda por total mensual los decide la ESTRUCTURA, no el
// texto, y entrenarlas sería ruido (§1 del informe).
export const ORIGENES_DE_ETIQUETA = new Set(["taxonomia", "local", "manual"]);
// «del capitán» = una corrección por fila (`manual`) o una regla local suya (`local`). La
// taxonomía es la regla genérica trackeada.
export const ORIGENES_DEL_CAPITAN = new Set(["local", "manual"]);

// Las bandas de §3.4 del diagnóstico, para la tabla de cobertura por similitud.
export const BANDAS_DE_SIMILITUD = Object.freeze([
  { etiqueta: "[0.50, 0.60)", desde: 0.50, hasta: 0.60 },
  { etiqueta: "[0.60, 0.75)", desde: 0.60, hasta: 0.75 },
  { etiqueta: "[0.75, 0.85)", desde: 0.75, hasta: 0.85 },
  { etiqueta: "[0.85, 0.95)", desde: 0.85, hasta: 0.95 },
  { etiqueta: "[0.95, 1.00]", desde: 0.95, hasta: 1.001 },
]);

/** Redondeo a 4 decimales: dos textos idénticos rinden `1`, no `0.9999999999`. */
function redondear(x) {
  return Math.round(x * 10000) / 10000;
}

/**
 * Las palabras que NOMBRAN algo: ≥ `MIN_PALABRA` letras, sin dígitos, fuera del formato del banco
 * (`esPalabraDeFormato`) y del ruido estructural (`RUIDO_ESTRUCTURAL`). Es la definición de token
 * del Apéndice del informe, reusando las listas del repo en vez de una copia.
 */
export function palabrasDeTexto(descripcion) {
  return normalizarDescripcion(descripcion).split(" ").filter((w) =>
    w.length >= MIN_PALABRA && /^\p{L}+$/u.test(w) && !esPalabraDeFormato(w) && !RUIDO_ESTRUCTURAL.has(w));
}

/**
 * N-gramas de 3 y 4 caracteres CON marcas de borde (`^…$`): capturan la forma de la palabra
 * (prefijos, sufijos) para que una variante de escritura del MISMO comercio se parezca a su
 * confirmación anterior sin abrir un mapa letra→dígito. Peso 0.35 frente a la palabra entera.
 */
export function ngramasDePalabra(palabra) {
  const w = `^${palabra}$`;
  const out = [];
  for (const n of [3, 4]) {
    for (let i = 0; i + n <= w.length; i++) out.push(w.slice(i, i + n));
  }
  return out;
}

/** Los rasgos de un texto: `w:<palabra>` con peso 1 y `n:<ngrama>` con peso 0.35. SÓLO texto. */
function rasgosDeTexto(descripcion) {
  const rasgos = new Map();
  const sumar = (f, peso) => rasgos.set(f, (rasgos.get(f) ?? 0) + peso);
  for (const p of palabrasDeTexto(descripcion)) {
    sumar(`w:${p}`, 1);
    for (const ng of ngramasDePalabra(p)) sumar(`n:${ng}`, PESO_NGRAMA);
  }
  return rasgos;
}

/** idf suavizado: `log((N+1)/(df+1)) + 1`, sobre el corpus de entrenamiento. */
function construirIdf(docs) {
  const df = new Map();
  for (const d of docs) for (const f of d.rasgos.keys()) df.set(f, (df.get(f) ?? 0) + 1);
  const N = docs.length;
  return (feat) => Math.log((N + 1) / ((df.get(feat) ?? 0) + 1)) + 1;
}

/** Vector TF-IDF normalizado (L2), para el coseno. */
function vectorizar(rasgos, idf) {
  let norma = 0;
  const bruto = new Map();
  for (const [f, peso] of rasgos) {
    const v = peso * idf(f);
    bruto.set(f, v);
    norma += v * v;
  }
  norma = Math.sqrt(norma);
  const vec = new Map();
  if (norma > 0) for (const [f, v] of bruto) vec.set(f, v / norma);
  return vec;
}

/** Coseno entre dos vectores ya normalizados (su producto punto). */
function coseno(a, b) {
  const [menor, mayor] = a.size <= b.size ? [a, b] : [b, a];
  let s = 0;
  for (const [f, v] of menor) {
    const w = mayor.get(f);
    if (w !== undefined) s += v * w;
  }
  return s;
}

/**
 * Entrena la memoria con las filas YA etiquetadas y devuelve `sugerir` y `sugerirGrupo`.
 *
 * @param filasEtiquetadas  [{id, descripcion, categoria, lado, origen, fecha?, ...}] — las filas
 *   de `acciones/comun.componer`, ya con su categoría y su `origen`. Se conservan SÓLO las de
 *   origen taxonomia/local/manual con una categoría real (no `sin_categoria`).
 * @param tax               la taxonomía (ya validada), para `sin_categoria` y el lado de cada id.
 * @param {{umbral?:number}} [opciones]  umbral de similitud (default `UMBRAL_DEFAULT` = 0.75).
 * @returns {{sugerir:(fila)=>Sugerencia|Abstencion, sugerirGrupo:(filas)=>Sugerencia|Abstencion}}
 */
export function entrenarMemoria(filasEtiquetadas, tax, { umbral = UMBRAL_DEFAULT } = {}) {
  if (!Number.isFinite(umbral) || umbral < 0 || umbral > 1) {
    throw new Error(`memoria-categoria: umbral-invalido (${umbral})`);
  }
  const sin = tax?.sin_categoria ?? "sin-categoria";
  const docs = [];
  for (const f of filasEtiquetadas ?? []) {
    if (!f || typeof f.descripcion !== "string") continue;
    if (!ORIGENES_DE_ETIQUETA.has(f.origen)) continue;
    if (f.categoria == null || f.categoria === sin) continue;
    docs.push({ id: f.id, categoria: f.categoria, lado: f.lado ?? null, origen: f.origen, rasgos: rasgosDeTexto(f.descripcion) });
  }
  const idf = construirIdf(docs);
  const vecinos = docs.map((d) => ({ ...d, vec: vectorizar(d.rasgos, idf) }));

  // La mitad interna, con los vecinos ENTEROS (origen incluido) para que `sugerirGrupo` pueda
  // agregar «cuántos son del capitán» sin contar dos veces al mismo vecino.
  const detallado = (fila, excluir = null) => {
    const rasgos = rasgosDeTexto(fila?.descripcion ?? "");
    if (rasgos.size === 0) return { ok: false, motivo: "sin-texto" };
    const qvec = vectorizar(rasgos, idf);
    const cercanos = [];
    for (const v of vecinos) {
      if (excluir?.has(v.id)) continue;
      const s = coseno(qvec, v.vec);
      if (s >= umbral) cercanos.push({ id: v.id, origen: v.origen, categoria: v.categoria, similitud: s });
    }
    if (cercanos.length === 0) return { ok: false, motivo: "nuevo" };
    const categorias = new Set(cercanos.map((c) => c.categoria));
    if (categorias.size > 1) return { ok: false, motivo: "desacuerdo" };
    const categoria = cercanos[0].categoria;
    const cat = (tax?.categorias ?? []).find((c) => c.id === categoria);
    if (!ladoAdmite(cat?.lado ?? "ambos", fila?.lado ?? null)) return { ok: false, motivo: "lado" };
    const mejor = cercanos.reduce((a, b) => (b.similitud > a.similitud ? b : a));
    return { ok: true, categoria, similitud: redondear(mejor.similitud), vecinos: cercanos };
  };

  const sugerir = (fila, { excluir = null } = {}) => {
    const r = detallado(fila, excluir);
    if (!r.ok) return r;
    const { vecinos: cercanos, ...resto } = r;
    return {
      ...resto,
      vecinos: cercanos.length,
      delCapitan: cercanos.filter((v) => ORIGENES_DEL_CAPITAN.has(v.origen)).length,
      evidencia: cercanos.map((v) => v.id),
    };
  };

  // Un grupo se sugiere sólo si las filas QUE SUGIEREN coinciden en la categoría (§4.2). La
  // evidencia es la UNIÓN de los vecinos (por id), para no contar dos veces al mismo movimiento.
  // `excluir` deja fuera vecinos por id (p. ej. la fila que se está revisando, para que no sea su
  // propia evidencia).
  const sugerirGrupo = (filas, { excluir = null } = {}) => {
    const res = (filas ?? []).map((f) => detallado(f, excluir));
    const ok = res.filter((r) => r.ok);
    if (ok.length > 0) {
      const categorias = new Set(ok.map((r) => r.categoria));
      if (categorias.size > 1) return { ok: false, motivo: "desacuerdo" };
      const porId = new Map();
      let mejor = ok[0];
      for (const r of ok) {
        if (r.similitud > mejor.similitud) mejor = r;
        for (const v of r.vecinos) {
          const prev = porId.get(v.id);
          if (!prev || v.similitud > prev.similitud) porId.set(v.id, v);
        }
      }
      const unidos = [...porId.values()];
      return {
        ok: true,
        categoria: mejor.categoria,
        similitud: mejor.similitud,
        vecinos: unidos.length,
        delCapitan: unidos.filter((v) => ORIGENES_DEL_CAPITAN.has(v.origen)).length,
        evidencia: unidos.map((v) => v.id),
      };
    }
    const motivos = new Set(res.map((r) => r.motivo));
    return { ok: false, motivo: motivos.size === 1 ? [...motivos][0] : "nuevo" };
  };

  return { sugerir, sugerirGrupo };
}

/**
 * La MEDICIÓN prequential de la memoria (leak-safe): el capitán arranca de cero y, mes a mes, se
 * sugiere cada fila con todo lo confirmado ANTES de ese mes, y después se confirma. Devuelve la
 * precisión de lo sugerido y la cobertura por banda de similitud (§3.4). No devuelve un solo valor
 * de una fila: conteos, porcentajes e ids de categoría.
 *
 * @param filasEtiquetadas  las filas de la composición (misma entrada que `entrenarMemoria`).
 * @param tax
 * @param {{umbral?:number}} [opciones]
 * @returns {{total:number, sinMes:number, sugerencias:number, correctas:number,
 *   precision:number|null, cobertura:number|null, porMotivo:Object, porBanda:Array}}
 */
export function medirMemoriaPrequential(filasEtiquetadas, tax, { umbral = UMBRAL_DEFAULT } = {}) {
  const sin = tax?.sin_categoria ?? "sin-categoria";
  const filas = (filasEtiquetadas ?? []).filter((f) =>
    f && ORIGENES_DE_ETIQUETA.has(f.origen) && f.categoria != null && f.categoria !== sin);
  const orden = [...filas].sort((a, b) =>
    String(a.fecha ?? "").localeCompare(String(b.fecha ?? "")) || (Number(a.id ?? 0) - Number(b.id ?? 0)));
  const porMes = new Map();
  let sinMes = 0;
  for (const f of orden) {
    const mes = String(f.fecha ?? "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mes)) {
      const lista = porMes.get(mes) ?? [];
      lista.push(f);
      porMes.set(mes, lista);
    } else sinMes += 1;
  }
  const porBanda = BANDAS_DE_SIMILITUD.map((b) => ({ ...b, n: 0, correctas: 0 }));
  const porMotivo = {};
  let entrenadas = [];
  let sugerencias = 0;
  let correctas = 0;
  for (const mes of [...porMes.keys()].sort()) {
    const mem = entrenarMemoria(entrenadas, tax, { umbral });
    for (const f of porMes.get(mes)) {
      const s = mem.sugerir(f);
      if (s.ok) {
        sugerencias += 1;
        if (s.categoria === f.categoria) correctas += 1;
        const banda = porBanda.find((b) => s.similitud >= b.desde && s.similitud < b.hasta);
        if (banda) { banda.n += 1; if (s.categoria === f.categoria) banda.correctas += 1; }
      } else {
        porMotivo[s.motivo] = (porMotivo[s.motivo] ?? 0) + 1;
      }
    }
    entrenadas = entrenadas.concat(porMes.get(mes));
  }
  return {
    total: filas.length,
    sinMes,
    sugerencias,
    correctas,
    precision: sugerencias ? redondear(correctas / sugerencias) : null,
    cobertura: filas.length ? redondear(sugerencias / filas.length) : null,
    porMotivo,
    porBanda: porBanda.map(({ etiqueta, n, correctas }) => ({
      banda: etiqueta, n, precision: n ? redondear(correctas / n) : null,
    })),
  };
}
