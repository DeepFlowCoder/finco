// acuse-ingesta — LA lectura del acuse de una ingesta (SPEC-app-local§2, PR 6). PURO, sin imports.
//
// `ingesta-pdf` dice cómo le fue en su texto de siempre: `filas_nuevas=N` cuando entra y
// `RECHAZADO — [motivo]` o `ABORTA — [motivo]` cuando no. Hasta el PR 6 esto lo leía un `sed` dentro
// de `ops/cargar.sh` (la tanda `todo`), y la app local habría sido el segundo lector del MISMO texto:
// dos parsers del mismo texto se separan, y el que se queda atrás dice «entró» de lo que no entró.
// Ahora hay UNO: éste. La terminal lo usa por `node scripts/cargar.mjs acuse` y la app por
// `acciones/cargar.mjs`.
//
// LA SEMÁNTICA ES LA DEL `sed` QUE REEMPLAZA, renglón por renglón:
//   · con código 0, el primer renglón con `filas_nuevas=` da el número (el `.*` codicioso del `sed`
//     toma la ÚLTIMA aparición dentro de ese renglón); sin número, `null` (la terminal dice «?»);
//   · con otro código, el primer renglón con `RECHAZADO — [x]` o, si no, `ABORTA — [x]` da el motivo
//     (sólo `[a-z0-9-]`, como la clase del `sed`); sin motivo, `null` (la terminal dice «rechazado»).
//
// Y LA VERIFICACIÓN (recibo 0429): con código 0, el renglón «verificación contra totales» dice si los
// movimientos CUADRAN con los totales del propio estado, si entraron con un descuadre EXPLICABLE
// (§B10, tipificado) o si el perfil no permite verificarlo. La pantalla de carga lo dice en palabras;
// sin ese renglón (el carril manual), `null`: no se afirma nada que la ingesta no dijo.
//
// LEAK-SAFE por construcción: devuelve un conteo y dos kebabs, jamás el texto.

const RE_FILAS = /^.*filas_nuevas=([0-9]*)/;
const RE_RECHAZADO = /^.*RECHAZADO — \[([a-z0-9-]*)\]/;
const RE_ABORTA = /^.*ABORTA — \[([a-z0-9-]*)\]/;
// El orden importa: «DESCUADRE-EXPLICABLE» y «NO-VERIFICABLE» se prueban antes que «CUADRA».
const VERIFICACIONES = [
  [/verificación contra totales[^:]*: DESCUADRE-EXPLICABLE/, "explicable"],
  [/verificación contra totales[^:]*: NO-VERIFICABLE/, "sin-verificar"],
  [/verificación contra totales[^:]*: CUADRA\b/, "cuadra"],
];
/** Las tres respuestas de la verificación de una ingesta que entró (vocabulario CERRADO). */
export const VERIFICACIONES_DE_INGESTA = Object.freeze(VERIFICACIONES.map(([, v]) => v));

const verificacionDe = (renglones) => {
  for (const r of renglones) for (const [re, v] of VERIFICACIONES) if (re.test(r)) return v;
  return null;
};

/**
 * La verificación que dice un DRY-RUN (`--dry-run` imprime otro renglón que la ingesta real): el CFO la
 * lee para decidir si carga sin preguntar. Vocabulario propio y cerrado: `cuadra`, `descuadre` (el
 * detalle no suma lo que el pie declara) o `sin-verificar`; sin renglón, `null`.
 */
export function verificacionDeSimulacion(texto) {
  const r = String(texto ?? "");
  if (/verificarContraTotales: OK — CUADRA\b/.test(r)) return "cuadra";
  if (/verificarContraTotales: DESCUADRE\b/.test(r)) return "descuadre";
  if (/verificarContraTotales: NO-VERIFICABLE\b/.test(r)) return "sin-verificar";
  return null;
}

/**
 * @param {string} texto   lo que la ingesta dijo (stdout y stderr)
 * @param {number|null} codigo  su código de salida
 * @returns {{ok:boolean, filas_nuevas:number|null, motivo:string|null, verificacion:string|null}}
 */
export function acuseDeIngesta(texto, codigo) {
  const renglones = String(texto ?? "").split("\n");
  if (codigo === 0) {
    const verificacion = verificacionDe(renglones);
    for (const r of renglones) {
      const m = r.match(RE_FILAS);
      if (m) return { ok: true, filas_nuevas: m[1] === "" ? null : Number(m[1]), motivo: null, verificacion };
    }
    return { ok: true, filas_nuevas: null, motivo: null, verificacion };
  }
  for (const r of renglones) {
    const m = r.match(RE_RECHAZADO) ?? r.match(RE_ABORTA);
    if (m) return { ok: false, filas_nuevas: null, motivo: m[1] === "" ? null : m[1], verificacion: null };
  }
  return { ok: false, filas_nuevas: null, motivo: null, verificacion: null };
}
