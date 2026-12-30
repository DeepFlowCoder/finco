// recepcion-pdf — I4 «Elegir PDF en la Mac»: el JUEZ PURO de lo que llega por el selector nativo
// (SPEC-app-local§elegir-pdf, recibo 0392). Sin `fs`, sin red, sin reloj.
//
// DOS PIEZAS, ninguna escribe:
//   · `partesDeMultipart(cuerpo, tipo)` — lee el `multipart/form-data` del formulario ACOTADO: sólo
//     el campo `pdf`, una frontera válida, cabeceras de parte cortas y un tope de partes. Lo que no
//     tiene esa forma se niega nombrado; un archivo de más no se lee: se cuenta.
//   · `juzgarLote({archivos, existentes, libres})` — el veredicto POR ARCHIVO, en el orden en que
//     llegaron: cantidad, vacío, tamaño, que SEA un PDF (cabecera `%PDF-` y `%%EOF` al final; el
//     nombre no decide), repetido en el lote, ya en la bandeja, ya en tu archivo (por sha, jamás por
//     nombre) y espacio libre. Uno que falla no frena a los otros y nada se fuerza.
//
// EL NOMBRE NO ES UNA RUTA (`nombreSeguro`): se toma el último segmento, sin controles, sin lo que
// no sea letra/dígito/espacio/`._()-`, sin punto ni guion al principio (ni oculto ni bandera) y
// siempre `.pdf`. El mes que traiga el nombre se conserva: es lo que el plan lee (`periodoDesdeNombre`).
//
// LEAK-SAFE: devuelve nombres saneados, tamaños, huellas y motivos; ni un byte del documento.

import { createHash } from "node:crypto";

const MIB = 1024 * 1024;

/** Los topes de un lote. Viven acá UNA vez: la pantalla los dice y el receptor corta con ellos. */
export const LIMITES_DE_RECEPCION = Object.freeze({
  archivos: 24,
  bytesPorArchivo: 25 * MIB,
  bytesLote: 100 * MIB,
  // Lo que debe quedar libre en el disco DESPUÉS de copiar el lote.
  margenLibre: 256 * MIB,
  // Largo máximo del nombre, en caracteres, sin la extensión.
  nombre: 120,
});

/** El único campo de archivo que se admite. */
export const CAMPO_PDF = "pdf";

/** El único campo de texto que se lee: lo que la persona escribió junto al PDF. Se guarda con él; no va a ningún modelo. */
const CAMPO_NOTA = "nota";
const LARGO_DE_NOTA = 500;

/** La nota como se guarda: sin controles, sin espacios de más, a lo más `LARGO_DE_NOTA` caracteres; vacía es `null`. */
const notaSaneada = (crudo) => {
  const t = String(crudo ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LARGO_DE_NOTA);
  return t || null;
};

/** El techo del cuerpo HTTP de la recepción: el lote más las cabeceras de cada parte. */
export const TOPE_DEL_CUERPO = LIMITES_DE_RECEPCION.bytesLote + 64 * 1024;

const MAX_CABECERA_DE_PARTE = 8 * 1024;
// Más partes que esto no es un formulario de esta pantalla.
const MAX_PARTES = LIMITES_DE_RECEPCION.archivos * 2 + 8;

/** Por qué no se copió un archivo (vocabulario CERRADO; la glosa sale de `GLOSAS_DE_RECEPCION`). */
export const MOTIVOS_DE_RECEPCION = Object.freeze([
  "demasiados-archivos", "archivo-vacio", "archivo-muy-grande", "no-es-pdf",
  "repetido-en-el-lote", "ya-en-la-bandeja", "ya-en-tu-archivo", "sin-espacio", "espacio-sin-medir", "no-se-copio",
]);

const mb = (b) => `${Math.round(b / MIB)} MB`;
export const GLOSAS_DE_RECEPCION = Object.freeze({
  "demasiados-archivos": `pasa de ${LIMITES_DE_RECEPCION.archivos} archivos por lote: elígelo en otra vuelta`,
  "archivo-vacio": "el archivo llegó vacío",
  "archivo-muy-grande": `pasa de ${mb(LIMITES_DE_RECEPCION.bytesPorArchivo)}: un estado de cuenta no pesa tanto`,
  "no-es-pdf": "no es un PDF por dentro (el nombre no basta): no se copió",
  "repetido-en-el-lote": "es el mismo archivo que otro de este lote: se copió una sola vez",
  "ya-en-la-bandeja": "ese mismo archivo ya está en la bandeja: no se copia dos veces",
  "ya-en-tu-archivo": "ese mismo archivo ya está en la carpeta de su banco: no se vuelve a cargar",
  "sin-espacio": "no queda espacio suficiente en el disco para copiarlo con margen",
  "espacio-sin-medir": "no se pudo medir el espacio libre del disco: no se copió nada a ciegas",
  "no-se-copio": "no se pudo copiar a la bandeja; tu original sigue donde estaba",
});

/** Por qué no se pudo leer el formulario entero. */
export const GLOSAS_DE_FORMULARIO = Object.freeze({
  "no-es-multipart": "la recepción sólo admite el formulario de archivos de esta pantalla",
  "multipart-ilegible": "el formulario de archivos llegó incompleto o con una forma que no es la de esta pantalla",
  "lote-muy-grande": `el lote pasa de ${mb(LIMITES_DE_RECEPCION.bytesLote)}: elige menos archivos por vuelta`,
  "sin-archivos": "no elegiste ningún PDF",
});

const RE_FRONTERA = /^[0-9A-Za-z'()+_,\-./:=? ]{1,70}$/;

/** La frontera del `content-type`, o `null` si no es un multipart con frontera válida. */
export function fronteraDe(tipo) {
  const t = String(tipo ?? "");
  if (!/^multipart\/form-data\s*;/i.test(t)) return null;
  const m = /;\s*boundary=(?:"([^"]*)"|([^;\s]*))/i.exec(t);
  const b = m ? (m[1] ?? m[2]) : null;
  return b && RE_FRONTERA.test(b) && !/ $/.test(b) ? b : null;
}

/** El valor de un parámetro de `Content-Disposition` (`name`, `filename`), entre comillas o suelto. */
function parametro(disposicion, nombre) {
  const m = new RegExp(`;\\s*${nombre}="([^"]*)"|;\\s*${nombre}=([^;\\s"]*)`, "i").exec(disposicion);
  return m ? (m[1] ?? m[2]) : null;
}

/**
 * Lee el formulario. `cuerpo` es el Buffer tal cual llegó; `tipo`, su `content-type`.
 * @returns {{ok:true, nota:string|null, archivos:[{nombre:string, bytes:Buffer|null, excedente:boolean}]} | {ok:false, motivo:string}}
 *   `excedente`: llegó después del archivo número `archivos`; no se guardan sus bytes.
 */
export function partesDeMultipart(cuerpo, tipo) {
  const frontera = fronteraDe(tipo);
  if (!frontera) return { ok: false, motivo: "no-es-multipart" };
  if (!Buffer.isBuffer(cuerpo)) return { ok: false, motivo: "multipart-ilegible" };
  if (cuerpo.length > TOPE_DEL_CUERPO) return { ok: false, motivo: "lote-muy-grande" };
  const delim = Buffer.from(`--${frontera}`, "latin1");
  const siguiente = Buffer.from(`\r\n--${frontera}`, "latin1");
  // El primer delimitador abre el cuerpo (un preámbulo antes de él se ignora, como manda el formato).
  let i = cuerpo.indexOf(delim);
  if (i < 0) return { ok: false, motivo: "multipart-ilegible" };
  i += delim.length;
  const archivos = [];
  let nota = null;
  let partes = 0;
  for (;;) {
    const cola = cuerpo.subarray(i, i + 2).toString("latin1");
    if (cola === "--") break; // el delimitador de cierre
    if (cola !== "\r\n") return { ok: false, motivo: "multipart-ilegible" };
    i += 2;
    if (++partes > MAX_PARTES) return { ok: false, motivo: "multipart-ilegible" };
    const finCabeza = cuerpo.indexOf("\r\n\r\n", i, "latin1");
    if (finCabeza < 0 || finCabeza - i > MAX_CABECERA_DE_PARTE) return { ok: false, motivo: "multipart-ilegible" };
    const cabeza = cuerpo.subarray(i, finCabeza).toString("utf8");
    const finParte = cuerpo.indexOf(siguiente, finCabeza + 4);
    if (finParte < 0) return { ok: false, motivo: "multipart-ilegible" };
    const datos = cuerpo.subarray(finCabeza + 4, finParte);
    i = finParte + siguiente.length;
    const disposicion = cabeza.split("\r\n").find((l) => /^content-disposition\s*:/i.test(l));
    if (!disposicion || !/:\s*form-data\s*(;|$)/i.test(disposicion)) return { ok: false, motivo: "multipart-ilegible" };
    if (parametro(disposicion, "name") === CAMPO_NOTA && parametro(disposicion, "filename") === null) { nota = notaSaneada(datos.subarray(0, LARGO_DE_NOTA * 4).toString("utf8")); continue; }
    // Fuera del archivo y su nota, cualquier otro campo se ignora (no lleva nada que esta pantalla use).
    if (parametro(disposicion, "name") !== CAMPO_PDF) continue;
    const crudo = parametro(disposicion, "filename");
    if (crudo === null) continue;
    // El selector sin elegir manda una parte con nombre vacío y cero bytes: no es un archivo.
    if (crudo === "" && datos.length === 0) continue;
    const excedente = archivos.length >= LIMITES_DE_RECEPCION.archivos;
    archivos.push({ nombre: nombreSeguro(crudo), bytes: excedente ? null : Buffer.from(datos), excedente });
  }
  if (!archivos.length) return { ok: false, motivo: "sin-archivos" };
  return { ok: true, archivos, nota };
}

/** El nombre que se escribe: un solo segmento, sin controles ni símbolos, sin punto inicial, `.pdf`. */
export function nombreSeguro(crudo) {
  let s = String(crudo ?? "");
  // Los navegadores escapan la comilla y los saltos con %22, %0D, %0A: se leen como lo que son.
  s = s.replace(/%(22|0D|0A)/gi, (m) => ({ "%22": '"', "%0D": "\r", "%0A": "\n" })[m.toUpperCase()]);
  s = s.normalize("NFC").split(/[\\/]/).pop();
  s = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  s = s.replace(/[^\p{L}\p{N} ._()-]/gu, "_");
  s = s.replace(/\s+/g, " ").trim();
  let tallo = s.replace(/\.pdf$/i, "");
  tallo = tallo.replace(/^[.\s_-]+/, "").replace(/[.\s]+$/, "");
  if (!tallo) tallo = "estado";
  tallo = [...tallo].slice(0, LIMITES_DE_RECEPCION.nombre).join("").replace(/[.\s]+$/, "");
  return `${tallo}.pdf`;
}

/** ¿Los bytes son un PDF? Cabecera `%PDF-` al principio y `%%EOF` en el último KiB. */
export function esPdf(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16) return false;
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return false;
  return bytes.subarray(Math.max(0, bytes.length - 1024)).includes("%%EOF", 0, "latin1");
}

export const shaDeBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * El veredicto del lote, archivo por archivo y en su orden.
 * @param {{archivos: Array, existentes: Map<string,"bandeja"|"archivo">, libres: number|null}} x
 *   `existentes`: sha → dónde está ya (la bandeja o la carpeta de un banco). `libres`: bytes libres
 *   del disco de los estados (`null` = no se pudo medir ⇒ no se copia nada).
 * @returns {{resultados: Array<{nombre, bytes:number, sha:string|null, ok:boolean, motivo:string|null}>, aceptados: number}}
 */
export function juzgarLote({ archivos = [], existentes = new Map(), libres = null } = {}) {
  const vistos = new Set();
  let ocupado = 0;
  const resultados = archivos.map((a) => {
    const largo = a.bytes ? a.bytes.length : 0;
    const no = (motivo, sha = null) => ({ nombre: a.nombre, bytes: largo, sha, ok: false, motivo });
    if (a.excedente) return no("demasiados-archivos");
    if (largo === 0) return no("archivo-vacio");
    if (largo > LIMITES_DE_RECEPCION.bytesPorArchivo) return no("archivo-muy-grande");
    if (!esPdf(a.bytes)) return no("no-es-pdf");
    const sha = shaDeBytes(a.bytes);
    if (vistos.has(sha)) return no("repetido-en-el-lote", sha);
    vistos.add(sha);
    const donde = existentes.get(sha);
    if (donde === "bandeja") return no("ya-en-la-bandeja", sha);
    if (donde) return no("ya-en-tu-archivo", sha);
    if (typeof libres !== "number" || !Number.isFinite(libres)) return no("espacio-sin-medir", sha);
    if (ocupado + largo + LIMITES_DE_RECEPCION.margenLibre > libres) return no("sin-espacio", sha);
    ocupado += largo;
    return { nombre: a.nombre, bytes: largo, sha, ok: true, motivo: null };
  });
  return { resultados, aceptados: resultados.filter((r) => r.ok).length };
}

// ─── el LOTE ya recibido: qué se intentará con cada documento ──────────────────────────────────

/** Qué le pasará a un documento del lote al incorporar (vocabulario CERRADO). */
export const ESTADOS_DE_LOTE = Object.freeze([
  "se-intentara",      // capa de texto, con su carpeta y su mes: se lleva a su carpeta y se intenta cargar
  "requiere-ocr",      // PDF de imagen: se lleva a su carpeta; leerlo por OCR lo pides tú, aparte
  "mes-ocupado",       // su carpeta ya tiene un estado de ese mes: no se mueve (revisar reemplazo)
  "mes-repetido",      // otro documento del lote es del mismo mes y carpeta: ninguno de los dos se mueve
  "sin-mes",           // el nombre no dice el mes: no se mueve
  "otra-cuenta",       // la cuenta reconocida no es la del paso: permanece en la bandeja
  "sin-cuenta",        // no se reconoce a qué cuenta pertenece: se queda en la bandeja
  "en-su-carpeta",     // ya no está en la bandeja: ya se llevó a la carpeta de su banco
  "ya-no-esta",        // no está ni en la bandeja ni en tu archivo
]);

/** Los estados que se llevan a su carpeta al incorporar. */
export const ESTADOS_QUE_SE_MUEVEN = Object.freeze(["se-intentara", "requiere-ocr"]);

/**
 * El plan del lote, PURO. Compone lo que ya dijeron los jueces de siempre: `ordenar-estados` (a qué
 * carpeta, con qué nombre y mes, por qué vía clasificó o por qué se queda) y lo que ya hay en cada
 * carpeta destino (los meses de sus PDF). No decide si un estado CUADRA: eso lo dice la ingesta.
 * @param {{miembros:[{sha, archivo|null, en:"bandeja"|"archivo"|null}], clasificados:Array, pendientes:Array, mesesPorCarpeta:Object<string,string[]>}} x
 */
export function planDeLote({ miembros = [], clasificados = [], pendientes = [], mesesPorCarpeta = {}, cuenta = null } = {}) {
  const porArchivo = new Map(clasificados.map((c) => [c.archivo, c]));
  const pendiente = new Map(pendientes.map((p) => [p.archivo, p]));
  const clave = (c) => `${c.destino}\u0000${c.periodo}`;
  const cuantos = new Map();
  for (const m of miembros) {
    const c = m.en === "bandeja" ? porArchivo.get(m.archivo) : null;
    if (c?.periodo) cuantos.set(clave(c), (cuantos.get(clave(c)) ?? 0) + 1);
  }
  return miembros.map((m) => {
    const base = { sha: m.sha, archivo: m.archivo ?? null, destino: null, nombre: null, periodo: null, perfil: null };
    if (m.en === "archivo") return { ...base, estado: "en-su-carpeta" };
    if (m.en !== "bandeja") return { ...base, estado: "ya-no-esta" };
    const c = porArchivo.get(m.archivo);
    if (!c) {
      const p = pendiente.get(m.archivo);
      return { ...base, estado: p?.motivo === "cuenta-contradictoria" ? "otra-cuenta" : p?.motivo === "mes-contradictorio" ? "sin-mes" : "sin-cuenta", glosa: p?.glosa ?? null };
    }
    const d = { ...base, destino: c.destino, nombre: c.nombre, periodo: c.periodo ?? null, perfil: c.perfil };
    if (cuenta !== null && c.destino !== cuenta) return { ...d, estado: "otra-cuenta" };
    if (!c.periodo) return { ...d, estado: "sin-mes" };
    if ((mesesPorCarpeta[c.destino] ?? []).includes(c.periodo)) return { ...d, estado: "mes-ocupado" };
    if (cuantos.get(clave(c)) > 1) return { ...d, estado: "mes-repetido" };
    return { ...d, estado: c.requiere_ocr || c.via === "nombre" ? "requiere-ocr" : "se-intentara" };
  });
}
