// revision-documento — la ESPERA DURABLE de una lectura que no cuadra (I3, recibo 0389).
//
// Implements: SPEC-onboarding§dato-documento-usuario (Espera y resultados del intento) ·
// SPEC-app-local§corregir-espera.
//
// POR QUÉ EXISTE. «Corregir un mes» llevaba el conjunto de correcciones —importes, fechas y
// descripciones impresas— en un campo oculto de cada formulario: viajaba entero en cada POST, se
// perdía al cerrar la pestaña y dos pestañas se pisaban sin saberlo. Acá vive UNA revisión por
// documento (su sha), tipada y con vocabulario cerrado, que la pantalla retoma.
//
// LA REVISIÓN ESTÁ ATADA A SU LECTURA: sha del documento, firma de la lectura del perfil
// (`firmaDeLectura`) y base (producción/refuerzo). Las `ref` de sus correcciones sólo nombran
// renglones de ESA lectura: si cambia cualquiera de las tres, la revisión NO se aplica (se dice y
// se conserva hasta descartarla). La huella del libro de la última prueba sólo avisa: el conjunto
// se vuelve a probar y ninguna confirmación vieja vale (el token nunca se guarda).
//
// DOS PESTAÑAS: cada revisión lleva `rev`; toda escritura dice qué `rev` vio y, si otra pestaña
// escribió en medio, se NIEGA (`revision-cambio`) sin tocar nada.
//
// PURO: sin disco ni reloj (la hora la pasa quien llama). El armado impuro vive en
// `revision-documento-disco.mjs`.

import { MODOS_DE_FALLO, CAMPOS_ASERCION } from "./correccion-manual.mjs";

export const VERSION_REVISIONES = 1;
/** `en-revision`: hay un borrador vivo. `pausada`: se dejó en espera a propósito. Ninguna escribe el libro. */
export const ESTADOS_DE_REVISION = Object.freeze(["en-revision", "pausada"]);
/** Qué dijo la última prueba del conjunto (jamás un veredicto propio: es el del juez de la ingesta). */
export const INTENTOS_DE_REVISION = Object.freeze(["sin-probar", "no-cierra", "cierra", "rechazo-al-escribir"]);
/** Qué ató la revisión y ya no es igual: cualquiera de las tres la deja sin aplicar. */
export const CAMBIOS_DE_LECTURA = Object.freeze(["documento", "lectura", "base"]);
export const BASES_DE_REVISION = Object.freeze(["produccion", "refuerzo"]);

const RE_SHA = /^[0-9a-f]{64}$/;
const RE_FIRMA = /^[0-9a-f]{16}$/;
const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_REF = /^p\d+:\d+$/;
const RE_ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/;
const RE_QUIEN = /^[a-z][a-z0-9-]{0,39}:[a-z][a-z0-9-]{0,39}$/;
// Emisor y carpeta son nombres del árbol de estados (pueden llevar mayúsculas o acentos): texto
// acotado, sin controles, sin `..` ni segmentos vacíos. Nunca se usan para armar una ruta.
const nombreSeguro = (x, segmentos) => typeof x === "string" && x.length >= 1 && x.length <= 128
  && !/[\u0000-\u001f\u007f\\]/.test(x) && x.split("/").length <= segmentos
  && x.split("/").every((p) => p !== "" && p !== "." && p !== "..");
const TOPE_TEXTO = 200;
export const TOPE_CORRECCIONES = 200;

/** Los campos de cada causa: los MISMOS que arma `correccionDeFormulario` (acciones/corregir). */
const CAMPOS_DE_CAUSA = Object.freeze({
  "fila-ausente": ["fecha", "descripcion", "importe", "direccion"],
  "importe-mal-leido": ["ref", "importe"],
  "fecha-mal-leida": ["ref", "fecha"],
  "direccion-mal-leida": ["ref"],
  "sin-asercion": ["campo", "valor"],
});

const esTexto = (x) => typeof x === "string" && x.length <= TOPE_TEXTO;

/** Una corrección tiene EXACTAMENTE los campos de su causa, todos texto acotado; la ref, de forma `pN:M`. */
export function errorDeCorreccion(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return "correccion-no-objeto";
  if (!MODOS_DE_FALLO.has(c.modo)) return "correccion-causa-desconocida";
  const campos = CAMPOS_DE_CAUSA[c.modo];
  if (Object.keys(c).sort().join(",") !== ["modo", ...campos].sort().join(",")) return "correccion-campos-de-otra-causa";
  if (!campos.every((k) => esTexto(c[k]))) return "correccion-campo-no-texto";
  if (campos.includes("ref") && !RE_REF.test(c.ref)) return "correccion-ref-invalida";
  if (c.modo === "sin-asercion" && !CAMPOS_ASERCION.has(c.campo)) return "correccion-componente-desconocido";
  return null;
}

/** Los errores de UNA revisión (lista vacía = válida). */
export function erroresDeRevision(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return ["revision-no-objeto"];
  const e = [];
  const claves = ["sha", "institucion", "periodo", "carpeta", "base", "lectura", "libro", "estado", "intento", "correcciones", "rev", "creada_en", "actualizada_en", "actualizada_por"];
  if (Object.keys(r).sort().join(",") !== [...claves].sort().join(",")) e.push("revision-claves");
  if (!RE_SHA.test(r.sha ?? "")) e.push("revision-sha");
  if (!nombreSeguro(r.institucion, 1)) e.push("revision-institucion");
  if (!RE_PERIODO.test(r.periodo ?? "")) e.push("revision-periodo");
  if (!nombreSeguro(r.carpeta, 3)) e.push("revision-carpeta");
  if (!BASES_DE_REVISION.includes(r.base)) e.push("revision-base");
  if (!RE_FIRMA.test(r.lectura ?? "")) e.push("revision-lectura");
  if (r.libro !== null && !RE_SHA.test(r.libro ?? "")) e.push("revision-libro");
  if (!ESTADOS_DE_REVISION.includes(r.estado)) e.push("revision-estado");
  if (!INTENTOS_DE_REVISION.includes(r.intento)) e.push("revision-intento");
  if (!Array.isArray(r.correcciones) || r.correcciones.length > TOPE_CORRECCIONES) e.push("revision-correcciones");
  else r.correcciones.forEach((c, i) => { const x = errorDeCorreccion(c); if (x) e.push(`revision-correccion#${i}:${x}`); });
  if (!Number.isSafeInteger(r.rev) || r.rev < 1) e.push("revision-rev");
  if (!RE_ISO.test(r.creada_en ?? "") || !RE_ISO.test(r.actualizada_en ?? "")) e.push("revision-fecha");
  if (!RE_QUIEN.test(r.actualizada_por ?? "")) e.push("revision-autor");
  return e;
}

export const registroVacio = () => ({ version: VERSION_REVISIONES, revisiones: [] });

/** El archivo entero: versión, revisiones válidas y UNA por documento. Fail-closed: un error lo niega todo. */
export function validarRegistro(valor) {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return { ok: false, errores: ["registro-no-objeto"] };
  if (valor.version !== VERSION_REVISIONES) return { ok: false, errores: ["registro-version"] };
  if (Object.keys(valor).sort().join(",") !== "revisiones,version" || !Array.isArray(valor.revisiones)) return { ok: false, errores: ["registro-claves"] };
  const errores = [];
  const vistos = new Set();
  valor.revisiones.forEach((r, i) => {
    for (const x of erroresDeRevision(r)) errores.push(`#${i}:${x}`);
    if (vistos.has(r?.sha)) errores.push(`#${i}:revision-duplicada`);
    vistos.add(r?.sha);
  });
  return errores.length ? { ok: false, errores } : { ok: true, registro: valor };
}

export const revisionDe = (registro, sha) => registro.revisiones.find((r) => r.sha === sha) ?? null;

/** Revisiones de OTRO archivo para el mismo emisor y mes: el PDF cambió debajo de ellas. */
export const revisionesDeOtroArchivo = (registro, { institucion, periodo, sha }) =>
  registro.revisiones.filter((r) => r.institucion === institucion && r.periodo === periodo && r.sha !== sha);

/**
 * ¿La revisión se puede aplicar a la lectura que hay HOY? Sólo si documento, firma de lectura y base
 * son los mismos. `libro_cambio` sólo dice que la última prueba fue sobre otro libro.
 */
export function vigenciaDeRevision(r, { sha, lectura, base, libro }) {
  const cambios = [];
  if (r.sha !== sha) cambios.push("documento");
  if (r.lectura !== lectura) cambios.push("lectura");
  if (r.base !== base) cambios.push("base");
  return { vigente: cambios.length === 0, cambios, libro_cambio: r.libro !== null && r.libro !== (libro ?? null) };
}

const negar = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });

/**
 * Pone (crea o reemplaza) la revisión de un documento. `revVista` es la `rev` que la pantalla
 * dibujó (0 = «no había ninguna»): distinta de la guardada ⇒ `revision-cambio`, nada cambia.
 */
export function ponerRevision(registro, { revVista, ahora, quien, ...datos }) {
  const previa = revisionDe(registro, datos.sha);
  if ((previa?.rev ?? 0) !== revVista) return negar("revision-cambio", { rev: previa?.rev ?? 0 });
  const nueva = {
    sha: datos.sha, institucion: datos.institucion, periodo: datos.periodo, carpeta: datos.carpeta,
    base: datos.base, lectura: datos.lectura, libro: datos.libro ?? null,
    estado: datos.estado ?? "en-revision", intento: datos.intento ?? "sin-probar",
    correcciones: datos.correcciones ?? [],
    rev: (previa?.rev ?? 0) + 1, creada_en: previa?.creada_en ?? ahora, actualizada_en: ahora, actualizada_por: quien,
  };
  const errores = erroresDeRevision(nueva);
  if (errores.length) return negar("revision-invalida", { errores });
  const revisiones = [...registro.revisiones.filter((r) => r.sha !== datos.sha), nueva]
    .sort((a, b) => a.creada_en.localeCompare(b.creada_en) || a.sha.localeCompare(b.sha));
  return { ok: true, registro: { version: VERSION_REVISIONES, revisiones }, revision: nueva };
}

/** Quita la revisión de un documento (descartarla, o cerrarla porque el documento ya entró). */
export function quitarRevision(registro, { sha, revVista }) {
  const previa = revisionDe(registro, sha);
  if (!previa) return negar("revision-documento-no-esta");
  if (revVista !== undefined && previa.rev !== revVista) return negar("revision-cambio", { rev: previa.rev });
  return { ok: true, registro: { version: VERSION_REVISIONES, revisiones: registro.revisiones.filter((r) => r.sha !== sha) }, revision: previa };
}

/** Lo que la lista «En espera» puede dibujar de cada revisión: identidad, estado y conteos, sin valores tecleados. */
export function resumenDeEsperas(registro) {
  return registro.revisiones.map((r) => ({
    sha: r.sha, institucion: r.institucion, periodo: r.periodo, carpeta: r.carpeta, base: r.base,
    estado: r.estado, intento: r.intento, n_correcciones: r.correcciones.length, rev: r.rev,
    actualizada_en: r.actualizada_en, actualizada_por: r.actualizada_por,
  }));
}
