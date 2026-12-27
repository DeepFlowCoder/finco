// correccion-fila — el carril por el que el CAPITÁN corrige UNA fila del detalle, para lo que
// la doble lectura no resolvió.
//
// CUÁNDO SE USA. Cuando los dos lectores COINCIDEN en una fila que la cadena de saldo acusa
// —o sea, se equivocan igual— la máquina ya no tiene nada más que ofrecer. Ahí, y sólo ahí, la
// palabra del capitán es la evidencia que falta: él tiene el papel delante.
//
// ─── LO QUE ESTE CARRIL NO HACE, Y ES LA PARTE QUE MÁS IMPORTA ──────────────────────────────
// No afloja `perfil.tolerancia_centavos` (no la lee siquiera). No ensancha lo que pasa el
// cuadre. No abre `descuadre-explicable` a esta clase de residuo — la doctrina de §B10 está
// escrita en `veredicto-explicable.mjs` y dice que ese mecanismo es para un residuo
// DIAGNOSTICADO y acotado, no para "no leímos bien unas filas del detalle", que es exactamente
// lo que esto es. Cualquiera de esas tres cosas convertiría un defecto localizado en un permiso
// general, y ese es el fallo contra el que este repo está construido.
//
// Lo que hace es lo contrario: pide MÁS evidencia, no menos. Una corrección tiene que pasar
// CUATRO puertas, y la última es la del propio documento.
//
//   1. JUSTIFICACIÓN — `--motivo "…"` no vacío. Sin motivo no hay corrección: el motivo es lo
//      único que hace auditable un número que alguien cambió a mano. Mismo tono que el gate de
//      `--sin-asercion --motivo` y el de `--descongelar --motivo`.
//   2. PROCEDENCIA — `--fuente`, vocabulario CERRADO. El único documento que puede confirmar el
//      importe de un movimiento es EL ESTADO DE CUENTA. `declarado` se RECHAZA por su nombre:
//      "lo que yo digo que es" sobre el monto de una fila del detalle es exactamente la mentira
//      plausible que este trabajo existe para impedir, y encima con una marca de confianza
//      encima. `declarado` registra y no verifica (FUENTES_QUE_VERIFICAN, `verificacion.mjs`);
//      acá ni siquiera registra.
//   3. EVIDENCIA DE QUE ESTÁ ROTA — la fila tiene que estar ACUSADA por la cadena de saldo
//      corrido. Corregir una fila que nadie acusó es editar un dato del que no hay ninguna
//      señal de que esté mal.
//   4. EL CUADRE — la comprobación la hace `arbitrarPorElCuadre` (`doble-lectura.mjs`), la
//      MISMA puerta que usa la máquina: aplicadas TODAS las correcciones, el mes tiene que
//      cuadrar EXACTO contra los totales que el propio estado imprime. Si no cuadra, no se
//      aplica NINGUNA. Un carril de corrección cuyo resultado no cuadra es un carril para
//      inventar números.
//
// ─── EL IMPORTE SE TECLEA COMO ESTÁ IMPRESO: SIN SIGNO ──────────────────────────────────────
// Una cuenta de captación imprime todos sus importes en POSITIVO; lo que dice si el dinero
// entra o sale es la COLUMNA (`columnasSantanderDebito`), y eso ya lo resolvió el lector. Así
// que la corrección lleva la MAGNITUD y HEREDA el signo de la fila. Un valor con signo se
// RECHAZA nombrado: aceptarlo dejaría cambiar un retiro por un depósito tecleando un `-`, que
// es mover un movimiento de columna sin que nadie lo mire. Si lo que estaba mal era la columna,
// el cuadre no va a cerrar y el rechazo lo dirá — que es el desenlace correcto.
//
// ─── QUÉ NO CUBRE, DECLARADO ────────────────────────────────────────────────────────────────
// Una fila PERDIDA entera (`importe-no-parseable`, la fila no está) NO se reinstala por acá:
// eso no es corregir un número, es agregar un movimiento que el extractor no capturó, con su
// fecha y su descripción. Se rechaza por su nombre (`fila-perdida-fuera-de-alcance`) en vez de
// dejarlo pasar como si fuera lo mismo. Es la clase VISIBLE de defecto —se ve como un hueco—
// y por eso no es la urgente.
//
// PURO: sin disco, sin base, sin CLI. LEAK-SAFE hacia afuera: los mensajes llevan referencias
// de fila y motivos; el importe corregido viaja en la estructura que va al ledger y no aparece
// en ninguna línea que este módulo emita.

import { parseImporteACentavos } from "./pdf-estado.mjs";
import { POR_CSV } from "./csv-de-referencia.mjs";

/**
 * De dónde puede salir el importe correcto de una fila del detalle. CERRADO.
 *
 * Es el mismo criterio que `FUENTES_POR_CAMPO` (`plan-verificacion.mjs`) aplica al resto del
 * modelo: qué documento puede confirmar QUÉ. Para el monto de un movimiento hay exactamente
 * uno, y es el estado de cuenta. Sugerir cualquier otro sería lavado de procedencia hecho por
 * la propia herramienta.
 */

export const FUENTES_DE_CORRECCION = new Set(["estado-de-cuenta"]);

/** Fuentes que existen en el repo pero que acá se rechazan CON SU NOMBRE, no en silencio. */
export const FUENTES_RECHAZADAS = {
  declarado: "fuente-que-no-verifica",
  "recibo-nomina": "fuente-ajena-al-movimiento",
  "carta-oferta": "fuente-ajena-al-movimiento",
  contrato: "fuente-ajena-al-movimiento",
};

/**
 * `p2:3=2300.00` → `{ok:true, ref:"p2:3", magnitud:230000}`.
 *
 * El separador es `=` y no `:` a propósito: la referencia de fila YA lleva `:` (`p2:3`), y un
 * separador que aparece dentro del token que separa es una trampa esperando a que alguien
 * escriba una ruta con dos puntos.
 */
export function parseCorreccion(txt) {
  const s = String(txt ?? "");
  const i = s.indexOf("=");
  if (i < 0) return { ok: false, motivo: "correccion-mal-formada" };
  const ref = s.slice(0, i).trim();
  const val = s.slice(i + 1).trim();
  if (!/^p\d+:\d+$/.test(ref)) return { ok: false, motivo: "referencia-mal-formada" };
  if (/^[-+]/.test(val)) return { ok: false, motivo: "importe-con-signo" };
  const c = parseImporteACentavos(val);
  if (c === null || !Number.isFinite(c)) return { ok: false, motivo: "importe-no-parseable" };
  if (c <= 0) return { ok: false, motivo: "importe-no-positivo" };
  return { ok: true, ref, magnitud: c };
}

/**
 * Traduce lo que el capitán tecleó en PROPUESTAS para el árbitro, o niega con motivo.
 *
 * NO decide si el mes entra: eso lo decide `arbitrarPorElCuadre`, que es la misma puerta que
 * usa la doble lectura. Acá viven las tres primeras puertas (justificación, procedencia,
 * evidencia); la cuarta —el cuadre— es de todos.
 *
 * @param {object} o
 * @param {string[]} o.correcciones   crudas, tal como llegaron del CLI (`p2:3=2300.00`)
 * @param {string}   o.motivo
 * @param {string}   o.fuente
 * @param {Array<{ref:string, monto_centavos:number}>} o.filas   las del primer lector
 * @param {Array<{ref:string, motivo:string}>} o.acusadas        las que la cadena acusó
 * @param {Array<{fila:string, motivo:string}>} [o.omitidas]     para poder negar con el motivo justo
 * @returns {{ok:true, propuestas:Array<{ref, centavos, por}>} | {ok:false, motivo:string, ref?:string, fuente?:string}}
 */
export function planDeCorreccion({ correcciones = [], motivo, fuente, filas = [], acusadas = [], omitidas = [] } = {}) {
  if (!correcciones.length) return { ok: false, motivo: "sin-correcciones" };
  if (motivo == null || String(motivo).trim() === "") return { ok: false, motivo: "motivo-obligatorio" };
  if (fuente == null || String(fuente).trim() === "") return { ok: false, motivo: "fuente-obligatoria" };
  const f = String(fuente).trim();
  if (FUENTES_RECHAZADAS[f]) return { ok: false, motivo: FUENTES_RECHAZADAS[f], fuente: f };
  if (!FUENTES_DE_CORRECCION.has(f)) return { ok: false, motivo: "fuente-desconocida", fuente: f };

  const porRef = new Map(filas.map((x) => [x.ref, x]));
  const acusadasSet = new Set(acusadas.map((a) => a.ref));
  const perdidas = new Set(omitidas.filter((o) => o.motivo === "importe-no-parseable").map((o) => o.fila));
  const vistas = new Set();
  const propuestas = [];
  for (const cruda of correcciones) {
    const p = parseCorreccion(cruda);
    if (!p.ok) return { ok: false, motivo: p.motivo, ref: String(cruda) };
    if (vistas.has(p.ref)) return { ok: false, motivo: "fila-repetida", ref: p.ref };
    vistas.add(p.ref);
    const fila = porRef.get(p.ref);
    if (!fila) {
      // Negar con el motivo JUSTO: "esa fila se perdió entera" y "esa fila no existe" mandan a
      // hacer cosas distintas, y confundirlas manda a buscar un renglón que sí está impreso.
      return { ok: false, motivo: perdidas.has(p.ref) ? "fila-perdida-fuera-de-alcance" : "fila-inexistente", ref: p.ref };
    }
    if (!acusadasSet.has(p.ref)) return { ok: false, motivo: "fila-no-acusada", ref: p.ref };
    if (fila.monto_centavos === 0) return { ok: false, motivo: "sin-signo-que-conservar", ref: p.ref };
    const signo = fila.monto_centavos < 0 ? -1 : 1;
    propuestas.push({ ref: p.ref, centavos: signo * p.magnitud, por: "capitan" });
  }
  return { ok: true, propuestas };
}

export const GLOSAS_DE_CORRECCION = {
  "sin-correcciones": "no se pasó ninguna corrección",
  "motivo-obligatorio": "una corrección sin justificación no es auditable: --motivo \"…\" es obligatorio",
  "fuente-obligatoria": "--fuente es obligatoria y no tiene default: de dónde salió el número es parte del número",
  "fuente-que-no-verifica": "`declarado` registra pero NO verifica: sobre el monto de una fila del detalle es exactamente la mentira plausible que este carril existe para impedir",
  "fuente-ajena-al-movimiento": "ese documento no puede confirmar el importe de un movimiento bancario",
  "fuente-desconocida": `fuentes válidas: ${[...FUENTES_DE_CORRECCION].join(", ")}`,
  "correccion-mal-formada": "la forma es <ref>=<importe>, por ejemplo p2:3=2300.00",
  "referencia-mal-formada": "la referencia de fila es pPÁGINA:RENGLÓN, por ejemplo p2:3",
  "importe-con-signo": "el importe se teclea COMO ESTÁ IMPRESO, sin signo: la columna ya decidió si entra o sale",
  "importe-no-parseable": "el importe tiene que tener dos decimales, por ejemplo 2300.00",
  "importe-no-positivo": "el importe tiene que ser mayor que cero",
  "fila-repetida": "esa fila se corrige dos veces en el mismo comando",
  "fila-inexistente": "esa referencia de fila no está entre los movimientos extraídos",
  "fila-perdida-fuera-de-alcance": "esa fila se PERDIÓ entera (su importe no se pudo leer). Reinstalarla no es corregir un número: está fuera del alcance de este carril, y a propósito",
  "fila-no-acusada": "la cadena de saldo corrido NO acusa esa fila: no hay evidencia de que su monto esté mal, y este carril no edita datos sanos",
  "sin-signo-que-conservar": "esa fila entró en cero: no hay signo del que heredar la dirección",
};

export function glosaDeCorreccion(motivo) {
  return GLOSAS_DE_CORRECCION[motivo] || null;
}

/**
 * La HUELLA append-only de una fila corregida. MISMA FORMA que `entradaSinAsercion` (JSONL +
 * \n), el rail que el repo ya usa, sin tocar el esquema.
 *
 * LEAK-SAFE, y la decisión está pensada: la entrada dice QUÉ fila se corrigió, CONTRA QUÉ
 * (fuente), POR QUÉ (motivo), QUIÉN lo decidió y que el resultado CUADRÓ EXACTO. **El importe
 * NO va acá.** El monto corregido vive donde viven todos los montos —el ledger— y escribirlo
 * además en un log lo sacaría de ahí para dejarlo en un archivo de texto. La auditoría no lo
 * necesita: con la referencia de fila y el sha del archivo, el valor se lee del ledger.
 */
/**
 * La JUSTIFICACIÓN que queda en la huella cuando el número NO lo tecleó el capitán.
 *
 * Cada proponente tiene la suya y dice la verdad sobre QUÉ evidencia lo respaldó, porque es lo
 * único que hace auditable después un monto que nadie tecleó. Un texto compartido entre dos
 * proponentes distintos sería una firma falsa: la doble lectura se apoya en que DOS lectores
 * discreparon, y la cadena de saldo en que la aritmética del propio documento implica ese
 * importe. Dejar el campo en `null` se leería como "sin motivo", que tampoco es cierto.
 */
export const MOTIVO_DE_HUELLA = {
  "doble-lectura": "discrepancia entre dos lectores; el cuadre del propio estado corrobora al segundo",
  [POR_CSV]: "el CSV que el banco publica del mismo mes trae este importe en el único movimiento distinto de ese día; el cuadre exacto del propio estado lo confirma",
  "cadena-de-saldo": "el salto del saldo corrido del propio estado implica este importe, con los dos saldos del paso corroborados; el cuadre exacto lo confirma",
  // §DL-R — la reconstrucción de una fila PERDIDA. Su evidencia no es la de la cadena sola: son
  // DOS mitades de fuentes independientes, y decirlo es lo único que hace auditable después una
  // fila que nadie leyó entera. Firmarla con el texto de `cadena-de-saldo` ocultaría que la
  // fecha y la descripción vinieron de otro lado.
  "cadena-de-saldo+fila-descartada": "fila PERDIDA reinstalada: el importe lo implica el salto del saldo corrido (con los dos saldos del paso corroborados) y el resto de la fila —fecha y descripción— es lo que el extractor SÍ leyó antes de descartarla; el cuadre exacto lo confirma",
};

/** Un proponente sin motivo declarado se NOMBRA, no se calla: la huella no inventa una firma. */
export function motivoDeHuella(por) {
  return MOTIVO_DE_HUELLA[por] || `propuesto por '${por}' y confirmado por el cuadre exacto del propio estado`;
}

export function entradaDeCorreccion({ fecha, institucion, periodo, sha, perfil, ref, acusacion, motivo, fuente, por }) {
  return `${JSON.stringify({
    fecha, institucion, periodo, origen_sha256: sha ?? null, perfil,
    fila: ref, acusacion: acusacion ?? null, decidido_por: por, fuente: fuente ?? null,
    motivo: motivo ?? null, cuadre: "exacto",
  })}\n`;
}
