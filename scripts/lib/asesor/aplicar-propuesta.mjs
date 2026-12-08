// APLICAR una propuesta de la entrevista (`SPEC-finanzas§asesor-A8.6`): una por una, en la terminal
// del capitán, por la puerta de siempre. Los pasos y su ORDEN son la cláusula; los efectos (la
// pantalla, las preguntas, si la deuda existe, correr la puerta) llegan INYECTADOS, así que el orden
// se prueba sin terminal y la CLI (`scripts/asesor.mjs aplicar`) sólo los cablea.
//
//   0. la propuesta tiene que estar INTACTA (huella con la clave) y PENDIENTE (no caducada);
//   1+2. se muestra ENTERA en `/dev/tty`, o se NIEGA (`sin-terminal`, exit 3): no hay fallback;
//   ·  una respuesta que espera su extensión (E9) se niega acá: `sin-puerta`;
//   ·  una deuda que ya no está en el modelo no se crea por la puerta de atrás: `entidad-inexistente`;
//   3. cada cifra `por-stdin` se pide AHORA, en la terminal; vacía ⇒ nada se escribe;
//   4. «¿aplicar? (s/N)»: sólo `s` sigue; Enter vacío y fin de la entrada son NO;
//   5-6. corre la puerta; con exit 0 queda `aplicada`, con otro exit sigue `pendiente` y anota el
//   intento. «No tenemos» no corre puerta: con la `s` queda `aplicada`.
//
// NO EXISTE «aplicar todas» (§asesor-A8.6): esta función recibe UNA propuesta, y la CLI acepta UN id.

import { conEstado, estadoEfectivo, invocacionDePuerta, lineasDePropuesta, propuestaIntacta, validarPropuesta } from "./propuestas.mjs";

/** El arreglo de cada negativa de `aplicar`/`descartar` (la terminal la imprime; sin valores). */
export const GLOSA_DE_APLICAR = Object.freeze({
  "propuesta-inexistente": "no hay una propuesta con ese id: sh ops/asesor.sh propuestas las lista.",
  "propuesta-ilegible": "el archivo de la propuesta no se pudo leer.",
  "propuesta-invalida": "el archivo de la propuesta no tiene la forma de una propuesta: no se aplica.",
  "propuesta-alterada": "la propuesta fue editada a mano (su huella no coincide): no se aplica. Descártala y vuelve a contestar.",
  "sin-clave": "no hay clave del asesor: sin ella no se puede comprobar ninguna propuesta.",
  "propuesta-no-pendiente": "esa propuesta ya fue aplicada o descartada.",
  "propuesta-caducada": "la propuesta tiene más de 7 días: ya no es la palabra de hoy. Vuelve a contestar la pregunta.",
  "sin-terminal": "aplicar muestra la propuesta en tu terminal (/dev/tty) y sin terminal se niega.",
  "sin-puerta": "esta respuesta espera una extensión del modelo que todavía no existe: queda pendiente, guardada, hasta que exista su puerta.",
  "entidad-inexistente": "esa deuda ya no está en el modelo (se quitó o cambió de nombre): no se crea otra por acá. Descarta la propuesta.",
  "cifra-vacia": "no tecleaste la cifra: nada se escribió.",
  "no-confirmada": "no contestaste «s»: nada se escribió.",
  "puerta-fallo": "la puerta rechazó la escritura (ver su mensaje arriba): la propuesta sigue pendiente.",
});

/**
 * @param {object} o
 * @param {object} o.propuesta
 * @param {string} o.clave            la de la bitácora
 * @param {Date}   o.ahora
 * @param {string} o.en               marca de tiempo local (`marcaDeTiempo(ahora)`)
 * @param {string} o.hoy              AAAA-MM-DD local
 * @param {string} o.db, o.store     los destinos de la puerta
 * @param {(texto:string)=>{ok:boolean}} o.mostrar        la PANTALLA (`escribirEnPantalla`)
 * @param {(texto:string)=>Promise<string|null>} o.preguntar  una línea de stdin; null = fin
 * @param {(entidad:string, etiqueta:string)=>boolean} o.existeEntidad  ¿la deuda sigue viva?
 * @param {(inv:{argv:string[], stdin:string|null})=>number} o.correrPuerta  el exit de la puerta
 * @returns {Promise<{ok:boolean, motivo?:string, exit:number, nueva?:object, corrio:boolean}>}
 */
export async function aplicarPropuesta(o) {
  const { propuesta: p, clave, ahora, en, hoy, db, store, mostrar, preguntar, existeEntidad, correrPuerta } = o;
  const no = (motivo, exit = 1, extra = {}) => ({ ok: false, motivo, exit, corrio: false, ...extra });
  if (validarPropuesta(p)) return no("propuesta-invalida");
  if (!propuestaIntacta(p, clave)) return no("propuesta-alterada");
  const estado = estadoEfectivo(p, ahora);
  if (estado === "caducada") return no("propuesta-caducada");
  if (estado !== "pendiente") return no("propuesta-no-pendiente");

  if (!mostrar(lineasDePropuesta(p, { hoy, db, store }).join("\n")).ok) return no("sin-terminal", 3);
  if (p.accion.tipo === "extension") return no("sin-puerta");
  if (p.huella_identidad && ["tarjeta", "prestamo"].includes(p.entidad) && !existeEntidad(p.entidad, p.etiqueta)) {
    return no("entidad-inexistente");
  }

  const cifras = {};
  for (const campo of Object.keys(p.cifras)) {
    const v = await preguntar(`¿cuánto es «${campo}»? (en pesos; Enter vacío = no aplicar)`);
    if (v == null || String(v).trim() === "") return no("cifra-vacia");
    cifras[campo] = String(v).trim();
  }
  const s = await preguntar("¿aplicar? (s/N)");
  if (String(s ?? "").trim().toLowerCase() !== "s") return no("no-confirmada");

  const inv = invocacionDePuerta(p, { cifras, hoy, db, store });
  if (inv.tipo !== "puerta") return no("sin-puerta");
  const exit = correrPuerta({ argv: inv.argv, stdin: inv.stdin });
  if (exit === 0) return { ok: true, exit: 0, corrio: true, nueva: conEstado(p, "aplicada", { en, clave }) };
  return { ok: false, motivo: "puerta-fallo", exit: exit || 1, corrio: true, nueva: conEstado(p, "pendiente", { en, clave, intento: { exit: exit || 1 } }) };
}

/** Descartar: no escribe el ledger; sólo cambia el estado de una pendiente (o caducada). */
export function descartarPropuesta({ propuesta: p, clave, ahora, en }) {
  if (validarPropuesta(p)) return { ok: false, motivo: "propuesta-invalida" };
  if (!propuestaIntacta(p, clave)) return { ok: false, motivo: "propuesta-alterada" };
  const estado = estadoEfectivo(p, ahora);
  if (estado !== "pendiente" && estado !== "caducada") return { ok: false, motivo: "propuesta-no-pendiente" };
  return { ok: true, nueva: conEstado(p, "descartada", { en, clave }) };
}
