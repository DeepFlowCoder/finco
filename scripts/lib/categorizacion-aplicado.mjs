import { rutaHogar } from "./hogar-unidad.mjs";
// categorizacion-aplicado — LO PENDIENTE DE APLICAR (SPEC-app-local§0 D9, PR 3; recibo 0335). PURO.
//
// Una regla guardada no surte efecto hasta que `categorizar` vuelve a escribir la capa
// `categorizacion` del libro. Hasta hoy eso sólo se sabía corriendo `probar`. D9 (opción
// recomendada, 2026-10-06): se REGISTRA la huella de los JSON aplicados, y quien quiera saber si hay
// algo por aplicar compara esa huella con la de los archivos de ahora.
//
// QUIÉN ESCRIBE EL REGISTRO: `scripts/categorizar.mjs --aplicado <ruta>`, y sólo tras escribir la
// capa (jamás con `--dry-run`). Es la ÚNICA autoridad sobre esos bytes del libro, así que el registro
// nace en el mismo acto, con la huella de los bytes que ESA corrida leyó (no los de un instante
// después). Lo pasan `sh ops/categorias.sh aplicar` y el acto `acciones/aplicar.mjs` de la app; sin
// la bandera no se registra nada y lo pendiente se dice «sin registro», jamás «al día».
//
// QUÉ ARCHIVOS: los tres JSON que deciden la capa —las reglas del capitán (`local`), sus correcciones a
// mano (`store`) y la taxonomía (`taxonomia`)—. Un archivo ausente tiene huella `null` («no existe»
// también se compara). El ledger NO entra: una ingesta nueva también deja la capa vieja, pero eso es
// otra pregunta (la cobertura de la ingesta) y D9 no la contesta.
//
// LEAK-SAFE: huellas sha256 y una marca de tiempo UTC. Ni una regla, ni un importe.

export const VERSION_APLICADO = 1;

/** Dónde vive el registro del capitán (gitignored, 0600, como los otros JSON suyos). */
export const RUTA_APLICADO = rutaHogar("data/categorizacion-aplicado.json");

/** Los archivos cuya huella se registra, en este orden. */
export const ARCHIVOS_APLICADOS = Object.freeze(["local", "store", "taxonomia"]);

/**
 * Lo que se puede decir de lo pendiente, cerrado:
 *   · `al-dia`            — los tres archivos son los que se aplicaron.
 *   · `pendiente`         — alguno cambió desde la última aplicación (`cambiaron` los nombra).
 *   · `sin-registro`      — nunca se registró una aplicación (o la app no sabe dónde está el registro).
 *   · `registro-invalido` — hay un archivo de registro y no se entiende: no se afirma nada.
 */
export const ESTADOS_DE_APLICADO = Object.freeze(["al-dia", "pendiente", "sin-registro", "registro-invalido"]);

const esSha = (x) => x === null || (typeof x === "string" && /^[0-9a-f]{64}$/.test(x));

/**
 * El registro que se escribe: la huella de cada archivo y CUÁNDO (marca de tiempo UTC con su `Z`,
 * como toda marca interna; no es un día del calendario del capitán).
 */
export function registroDeAplicado(shas, aplicadoEn) {
  return {
    version: VERSION_APLICADO,
    aplicado_en: aplicadoEn,
    shas: Object.fromEntries(ARCHIVOS_APLICADOS.map((k) => [k, shas?.[k] ?? null])),
  };
}

/** Los errores de forma de un registro leído (vacío = válido). No arregla nada. */
export function erroresDeRegistro(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return ["registro-no-objeto"];
  const e = [];
  if (r.version !== VERSION_APLICADO) e.push("version-desconocida");
  if (typeof r.aplicado_en !== "string" || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(r.aplicado_en)) e.push("aplicado-en-sin-forma");
  if (!r.shas || typeof r.shas !== "object") return [...e, "sin-shas"];
  for (const k of ARCHIVOS_APLICADOS) {
    if (!Object.hasOwn(r.shas, k) || !esSha(r.shas[k])) e.push(`sha-sin-forma:${k}`);
  }
  return e;
}

/**
 * ¿Hay algo por aplicar? `lectura` es lo que dejó `leerJsonPrivado` sobre el registro
 * (`{existe, ok, valor}`), o `null` si no se sabe dónde está; `shas` son las huellas de AHORA.
 * @returns {{estado:string, cambiaron:string[], aplicado_en:string|null}}
 */
export function pendienteDeAplicar(lectura, shas) {
  if (!lectura || !lectura.existe) return { estado: "sin-registro", cambiaron: [], aplicado_en: null };
  if (!lectura.ok || erroresDeRegistro(lectura.valor).length) return { estado: "registro-invalido", cambiaron: [], aplicado_en: null };
  const r = lectura.valor;
  const cambiaron = ARCHIVOS_APLICADOS.filter((k) => (shas?.[k] ?? null) !== r.shas[k]);
  return { estado: cambiaron.length ? "pendiente" : "al-dia", cambiaron, aplicado_en: r.aplicado_en };
}
