// vaciamiento-modelo — ¿esta re-materialización dejaría VACÍO un valor que el modelo YA tiene?
//
// POR QUÉ EXISTE (recibo 0260). `persistirModelo` reconstruye el modelo entero desde la
// proyección del store (delete + re-insert). Si la proyección deja de producir un valor que el
// ledger tenía —porque un slot se RETIRÓ en el código, porque un titular dejó de resolver, porque
// alguien cambió el MAPEO— el valor se va con exit 0 y nada lo dice. Pasó el 2026-09-06: el
// commit que retiró los tres escalares del ingreso del hogar (`c2f15a0`, recibo 0102) dejó
// `perfil.ingreso_fijo/variable/variable_cadencia` en NULL en la primera re-proyección
// siguiente, que fue un `set-ingreso` de OTRA persona. Las guardas que existían cuentan FILAS
// (`totalEntidades`) y no miran `perfil`, así que una columna que se vacía no movía ningún número.
//
// QUÉ CONTESTA. Por cada fila que el ledger tiene Y que la proyección vuelve a producir (misma
// clave natural), cada columna con valor que la proyección dejaría vacía. Es la pregunta de
// columna, no la de fila: que una fila DESAPAREZCA entera es otra cosa (la cubren la guarda de
// conteo de `materializarConGuarda` y el plan de `quitar-tarjeta`, que la DECLARA), y está
// declarada como hueco en el recibo.
//
// PURA: recibe las filas ya leídas (`leerModeloMaterializado`, ledger.mjs) y la proyección.
// LEAK-SAFE: devuelve tabla, clave (etiqueta) y NOMBRE de columna. Jamás un valor.

import { normalizarEtiqueta } from "./identidad-entidad.mjs";

/** tabla del modelo → lista de la proyección que la llena (la misma correspondencia que `persistirModelo`). */
export const LISTA_DE_TABLA = {
  participante: "participantes", tarjeta: "tarjetas", prestamo: "prestamos", meta: "metas",
  cuenta: "cuentas", gasto_fijo: "gastosFijos", evento: "eventos", ingreso: "ingresos",
  prestacion: "prestaciones", seguro: "seguros",
};

// Columnas que NO son un dato declarado: identidad de fila (no estable) y procedencia de la
// re-proyección (cambia en cada una, a propósito). La clave natural se compara aparte.
const NO_SE_COMPARAN = new Set(["id", "sesion_id", "etiqueta", "nombre"]);

const vacio = (v) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

// `participante` se nombra por `nombre` en el ledger y por `etiqueta` en la proyección.
const claveDeFila = (tabla, fila) => (tabla === "participante" ? fila.nombre : fila.etiqueta);

/**
 * @param {Object<string, object[]>} actual  filas del ledger por tabla (`SELECT *`).
 * @param {object} proy  la salida de `proyectarEntidades`.
 * @returns {{tabla:string, clave:string, columna:string}[]}  lo que se vaciaría (vacío = nada).
 */
export function vaciamientosDelModelo(actual, proy) {
  const a = actual || {};
  const p = proy || {};
  const salida = [];

  // `participante_id` es una REFERENCIA: en el ledger es un id, en la proyección el nombre del
  // titular. Se compara por NOMBRE (los ids no son estables) — misma regla que `desfaseDelModelo`.
  const titularesProyectados = new Set((p.participantes || []).map((x) => x.etiqueta));

  for (const [tabla, lista] of Object.entries(LISTA_DE_TABLA)) {
    const proyectadas = p[lista] || [];
    const exactas = new Map(proyectadas.map((x) => [x.etiqueta, x]));
    const porNormal = new Map();
    for (const x of proyectadas) {
      const k = normalizarEtiqueta(x.etiqueta);
      porNormal.set(k, porNormal.has(k) ? null : x); // null = ambigua: no se adivina cuál
    }
    for (const fila of a[tabla] || []) {
      const clave = claveDeFila(tabla, fila);
      const nueva = exactas.get(clave) ?? porNormal.get(normalizarEtiqueta(clave)) ?? null;
      if (!nueva) continue; // la fila entera no vuelve: pregunta de FILA, no de columna (ver cabecera)
      for (const [columna, valor] of Object.entries(fila)) {
        if (NO_SE_COMPARAN.has(columna) || vacio(valor)) continue;
        if (columna === "participante_id") {
          const titular = nueva.titular ?? nueva.participante_id;
          if (!titularesProyectados.has(titular)) salida.push({ tabla, clave: String(clave), columna });
          continue;
        }
        if (vacio(nueva[columna])) salida.push({ tabla, clave: String(clave), columna });
      }
    }
  }

  // `perfil` es UNA fila por hogar, sin etiqueta: se compara contra `proy.perfil`.
  const pf = p.perfil || {};
  for (const fila of a.perfil || []) {
    for (const [columna, valor] of Object.entries(fila)) {
      if (NO_SE_COMPARAN.has(columna) || vacio(valor)) continue;
      if (vacio(pf[columna])) salida.push({ tabla: "perfil", clave: "perfil", columna });
    }
  }
  return salida;
}

/** `tabla/clave.columna`, la forma en que se nombra un vaciamiento en un mensaje. */
export const nombreDeVaciamiento = (v) => (v.tabla === "perfil" ? `perfil.${v.columna}` : `${v.tabla}/${v.clave}.${v.columna}`);

/** El motivo, UNA vez: lo usan el error de `persistirModelo`, la guarda y los CLI. */
export const MOTIVO_VACIAMIENTO = "vaciaria-valores-declarados";

/** Las líneas que explican el rechazo (leak-safe). El marco (quién rechaza, qué salida) es del llamador. */
export function lineasDeVaciamiento(vaciamientos) {
  return [
    `  esta re-proyección dejaría VACÍO(S) ${vaciamientos.length} valor(es) que el modelo YA tiene:`,
    `     ${vaciamientos.map(nombreDeVaciamiento).join(", ")}`,
    "  un dato declarado no desaparece en silencio: el store (append-only) lo sigue teniendo, y algo",
    "  —un slot retirado, un MAPEO cambiado, un titular que ya no resuelve— dejó de proyectarlo.",
    "  si el vaciado es INTENCIONAL: `node scripts/onboarding-modelo.mjs --force` (lo nombra y lo hace).",
  ];
}

/** El error que lanza `persistirModelo`: lleva la lista para que el llamador la imprima. */
export class ErrorDeVaciamiento extends Error {
  constructor(vaciamientos) {
    super(`[${MOTIVO_VACIAMIENTO}] ${vaciamientos.map(nombreDeVaciamiento).join(", ")}`);
    this.name = "ErrorDeVaciamiento";
    this.motivo = MOTIVO_VACIAMIENTO;
    this.vaciamientos = vaciamientos;
  }
}
