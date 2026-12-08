// resolver-cuenta — de qué CUENTA es un estado, cuando la carpeta no alcanza.
//
// EL BUG QUE CIERRA: `data/estados_cuenta/_cuentas/santander` guarda DOS cuentas de
// débito distintas (7 estados cada una, ene–jul). La unidad de cobertura es
// (cuenta, periodo) con cuenta ≡ CARPETA (`cobertura.mjs:13`), así que las dos colapsan:
// `cargar --estado` reporta 7 documentos donde hay 14. Y peor que el porcentaje: cuando
// entre el primero de un mes, ese (carpeta, periodo) se pone ✓ y TAPA al otro. Verde
// sobre evidencia parcial.
//
// LA ASIMETRÍA MEDIDA: `PATRONES_ARCHIVO` (clasificar-estado.mjs) YA distingue las dos
// —son dos regex separadas— pero la ruta de archivado devolvía `join("_cuentas", emisor)`
// y TIRABA el discriminador, mientras que para una tarjeta devolvía `join(emisor, tarjeta)`
// y lo CONSERVABA. Las tarjetas conservaban su identidad en la ruta; las cuentas la perdían.
// El discriminador nunca faltó: se descartaba.
//
// ⚠ ESO YA SE CURÓ, en `rutaDeArchivo` (clasificar-estado.mjs): las cuentas se archivan en
// `_cuentas/<emisor>/<cuenta>` y la carpeta discrimina sola. Esta función NO sobra por eso
// —sigue siendo la única derivación de identidad, y sigue cubriendo las carpetas que aún no
// se separaron— pero ahora tiene que reconocer la carpeta YA discriminada y NO volver a
// pegarle el mismo segmento: `_cuentas/santander/captacion/captacion` sería una tercera
// cuenta inventada por concatenación.
//
// POR QUÉ ACÁ Y NO ADENTRO DE cargar.mjs: ésta es la ÚNICA derivación de identidad de
// cuenta del sistema. D6 la va a consumir para REGISTRAR esa identidad en la base. Si
// `cargar.mjs` derivara con un regex propio, D6 llegaría con una segunda regla y volvería
// el bug del `=== "amex"` —que apareció TRES veces (ingesta, regresion, re-veredicto)—
// esta vez sobre la identidad de la caja del hogar. Una función, dos consumidores, cero
// copias. El guard de `resolver-cuenta.test.mjs` lo vuelve ejecutable.
//
// ⚠ DERIVA, NO DECLARA. El discriminador que devuelve sale del VOCABULARIO DEL DOCUMENTO
// (`captacion`, `cuenta-corriente`), NO de las etiquetas del dueño ("Super Cuenta
// Universitaria", "Cuenta Free"): ésas son declaraciones suyas y las registra la capa de
// lo declarado. Orden firmado: derivar → verificar → registrar → etiquetar. Hornear acá la
// etiqueta humana sería etiquetar antes de registrar, y ataría una derivación a un nombre
// que el dueño puede cambiar mañana.
//
// FAIL-CLOSED: si el nombre no discrimina, o discrimina a DOS cuentas, NO se inventa una
// subcuenta: se devuelve la carpeta tal cual, exactamente el comportamiento de hoy. La
// cobertura sólo se des-fusiona donde hay evidencia. Adivinar acá mete un estado en la
// cuenta equivocada, en silencio, y contamina la aserción de saldo aguas abajo.
//
// PURA: no toca disco ni base. Entran strings, salen strings. Se testea con fixtures
// sintéticas, sin un solo PDF real.
//
// LEAK-SAFE: entra un nombre de archivo, sale una ETIQUETA DE CUENTA. El nombre nunca
// sale — mismo contrato que `cobertura.mjs`, que declara que ahí adentro "no entra ni un
// nombre de archivo completo ni una cifra".

import { PATRONES_ARCHIVO } from "./clasificar-estado.mjs";

/** Etiqueta de la carpeta raíz, igual que la que usaba `cargar.mjs` antes de esta función. */
export const SIN_CARPETA = "(raíz)";

/**
 * Los patrones que discriminan CUENTAS dentro de una misma carpeta.
 *
 * Sale de `PATRONES_ARCHIVO`, no de una copia: el vocabulario del banco vive en UN solo
 * lugar. Si mañana Santander agrega una tercera cuenta de débito, se agrega ahí y esta
 * función la hereda sin tocarse.
 */
export function discriminadoresDeCuenta() {
  return PATRONES_ARCHIVO.filter((p) => p.tipo === "cuenta" && p.cuenta);
}

/**
 * ¿De qué cuenta es este documento?
 *
 * @param {{carpeta?:string, archivo?:string}} p
 *   `carpeta`  ruta relativa bajo `data/estados_cuenta` (`amex`, `_cuentas/santander`)
 *   `archivo`  basename del PDF (metadato, nunca su contenido)
 * @returns {{cuenta:string, via:string, discriminador:(string|null)}}
 *   `cuenta`        la etiqueta de cuenta para la unidad de cobertura
 *   `via`           `discriminado` | `ya-en-su-carpeta` | `sin-discriminador` |
 *                   `ambiguo` | `contradiccion` | `sin-archivo`
 *   `discriminador` la etiqueta derivada del documento, o null si no hubo
 */
export function resolverCuenta({ carpeta, archivo } = {}) {
  const base = String(carpeta ?? "").trim() || SIN_CARPETA;
  const nombre = String(archivo ?? "");

  if (!nombre) return { cuenta: base, via: "sin-archivo", discriminador: null };

  const etiquetas = [
    ...new Set(discriminadoresDeCuenta().filter((p) => p.re.test(nombre)).map((p) => p.cuenta)),
  ].sort();

  // Ninguno matcheó: es una tarjeta, o una cuenta cuyo emisor todavía no tiene
  // discriminador declarado. La carpeta sigue siendo la respuesta correcta.
  if (etiquetas.length === 0) return { cuenta: base, via: "sin-discriminador", discriminador: null };

  // Dos matchearon: el nombre no decide. FAIL-CLOSED — un estado archivado en la cuenta
  // equivocada envenena su aserción de saldo, y el error es silencioso.
  if (etiquetas.length > 1) return { cuenta: base, via: "ambiguo", discriminador: null };

  // La carpeta YA discrimina (`_cuentas/santander/captacion`). Dos casos, y no dan lo mismo.
  const ultimo = base.split(/[\\/]+/).filter(Boolean).pop();
  const conocidos = new Set(discriminadoresDeCuenta().map((p) => p.cuenta));
  if (conocidos.has(ultimo)) {
    // (a) coinciden ⇒ la carpeta ES la respuesta. Concatenar daría `…/captacion/captacion`,
    // una tercera cuenta que no existe, y partiría en dos la cobertura de la misma cuenta.
    if (ultimo === etiquetas[0]) return { cuenta: base, via: "ya-en-su-carpeta", discriminador: etiquetas[0] };
    // (b) se CONTRADICEN: el documento está archivado en la carpeta de la otra cuenta. Es un
    // archivo mal puesto a mano, y elegir uno de los dos lados es exactamente el fallo
    // silencioso que este módulo existe para no cometer. FAIL-CLOSED: la carpeta —que es
    // dónde el archivo está de verdad— y el hecho NOMBRADO en `via`.
    return { cuenta: base, via: "contradiccion", discriminador: null };
  }

  return { cuenta: `${base}/${etiquetas[0]}`, via: "discriminado", discriminador: etiquetas[0] };
}
