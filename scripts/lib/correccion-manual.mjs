// correccion-manual — el carril manual de ingesta: el capitán declara correcciones contra el
// papel y el conjunto pasa por el MISMO juez de siempre. PURO: sin disco, sin base, sin CLI.
//
// ─── POR QUÉ EXISTE, Y QUÉ LEVANTA ───────────────────────────────────────────────────────────
// El carril de corrección de una fila (`correccion-fila.mjs`) exige que la CADENA DE SALDO CORRIDO
// acuse al renglón, y una tarjeta de crédito NO tiene cadena que la acuse: su límite está
// declarado en el propio repo (AGENTS.md). El resultado medido es que un descuadre de CARGO en
// una tarjeta no tenía quién lo corrigiera. Este carril cambia la evidencia de ENTRADA —la
// revisión explícita del capitán contra el papel— y NO toca el juez de SALIDA: el cuadre exacto
// contra los totales que el propio estado imprime, con los DOS lados de la composición cerrando.
//
// ─── LOS CINCO MODOS CERRADOS ─────────────────────────────────────────────────────────────────
// `fila-ausente`      la fila no está: el capitán da fecha, descripción, importe y dirección.
// `importe-mal-leido` la fila está y su importe miente: se corrige el token, la dirección se
//                     HEREDA de la fila (jamás se deduce de la descripción).
// `fecha-mal-leida`   la fila está y su fecha miente: se corrige la fecha, que debe ser válida
//                     y compatible con el periodo. El cuadre valida el IMPORTE de la fila; no se
//                     presenta como prueba de la fecha.
// `sin-asercion`      el documento imprimió un componente de la aserción que el OCR no leyó: el
//                     capitán lo transcribe. NO reutiliza ni abre la bandera histórica
//                     `--sin-asercion`, y NO inventa una aserción: si el componente no está en el
//                     documento, el resultado no cuadra y el flujo se niega.
// `direccion-mal-leida` la fila está, su importe y su fecha son correctos, y su DIRECCIÓN miente:
//                     un abono impreso con `-` en su celda de signo que el lector tomó por cargo
//                     (o al revés). Se INVIERTE la dirección de UNA fila existente y nada más: no
//                     se pide importe ni fecha, porque no hay ninguno que corregir. Es la quinta
//                     causa (SPEC-F2§MANUAL, decisión del capitán 2026-10-04): ningún motor lee el
//                     `-` de esa celda, y sin esta causa el carril no podía curarlo —
//                     `importe-mal-leido` HEREDA la dirección y `fila-ausente` deja el cargo falso.
//
// No hay motivo libre: el conjunto es CERRADO. Si ninguna causa aplica, el CLI termina en
// `modo-no-soportado` sin escribir nada. Una causa nueva es una enmienda de SPEC-F2§MANUAL con su
// migración, no una opción del menú.
//
// ─── PRIVACIDAD — EL DELTA DE GLIFOS ──────────────────────────────────────────────────────────
// Para los DOS modos de lectura errónea (`importe-mal-leido`, `fecha-mal-leida`) se guarda SÓLO
// el delta de glifos entre lectura y corrección: cada cambio unitario lleva UN glifo por lado o
// la marca de ausencia. Jamás el token completo ni su contexto. Un delta mínimo ES esa propiedad:
// omite por construcción los glifos que NO cambiaron y su posición, así que el token completo no
// se puede reconstruir (probado en el test). La lectura se NORMALIZA a su forma canónica
// (`formatoMagnitud`) para comparar como-con-como y no ensuciar el delta con separadores.

import { parseImporteACentavos, verificarContraTotales } from "./pdf-estado.mjs";
import { asercionSeriaPosible, mesAnterior } from "./aserciones.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";

/** Las CINCO causas cerradas del aprendizaje (SPEC-F2§MANUAL). No hay motivo libre. */
export const MODOS_DE_FALLO = new Set(["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"]);

/** Causa → mutación aplicada. `fila-ausente` AGREGA un renglón; las demás SUSTITUYEN. */
export const OPERACION_DE_MODO = {
  "fila-ausente": "agregar",
  "importe-mal-leido": "sustituir",
  "fecha-mal-leida": "sustituir",
  "sin-asercion": "sustituir",
  "direccion-mal-leida": "sustituir",
};

/** Dirección contable de una fila. `cargo` = sale (monto negativo), `abono` = entra. */
export const DIRECCIONES = new Set(["cargo", "abono"]);

/**
 * Los componentes de la ASERCIÓN que el capitán puede transcribir en `sin-asercion`. Son los
 * campos CANÓNICOS del bloque de totales (`totales`), los mismos que leen `verificarContraTotales`
 * y `persistirAsercionDeIngesta`. `saldo_a_meses` es el componente no-revolvente (BBVA), opcional.
 */
export const CAMPOS_ASERCION = new Set(["cargos", "pagos", "saldo_anterior", "saldo_cierre", "saldo_a_meses"]);

/** Forma canónica de una magnitud en centavos: `230800` → `"2308.00"`. Sin separador de miles. */
export function formatoMagnitud(centavos) {
  return (Math.abs(centavos) / 100).toFixed(2);
}

/**
 * Diferencia de glifos entre dos tokens, como lista de cambios UNITARIOS.
 *
 * Es un script de edición mínimo (distancia de edición, retroceso) a nivel de GLIFO: cada cambio
 * lleva UN glifo por lado o la marca de ausencia (`null`). Un token idéntico da CERO cambios. La
 * lista omite por construcción los glifos que no cambiaron y su posición: es IMPOSIBLE reconstruir
 * el token completo desde ella.
 *
 * @returns {{n_cambios:number, cambios:Array<{tipo:"sustitucion"|"insercion"|"supresion", de:string|null, a:string|null}>}}
 */
export function deltaDeGlifos(lectura, correccion) {
  const a = Array.from(String(lectura ?? ""));
  const b = Array.from(String(correccion ?? ""));
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  const cambios = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) { i--; j--; continue; }
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      cambios.push({ tipo: "sustitucion", de: a[i - 1], a: b[j - 1] });
      i--; j--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      cambios.push({ tipo: "insercion", de: null, a: b[j - 1] });
      j--;
    } else {
      cambios.push({ tipo: "supresion", de: a[i - 1], a: null });
      i--;
    }
  }
  cambios.reverse();
  return { n_cambios: cambios.length, cambios };
}

/** `YYYY-MM-DD` válida en el calendario (mes y día reales), no sólo en la forma. */
export function fechaValida(fecha) {
  if (typeof fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split("-").map(Number);
  if (m < 1 || m > 12) return false;
  return d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * La fecha de una fila tiene que caer en el periodo del estado o en su mes inmediato anterior
 * (un corte a mitad de mes abarca dos meses). Es la MISMA regla que `resolverFechasPorCorte`:
 * la fila se fecha por su día, y el mes lo decide el corte, no una constante.
 *
 * @returns {{ok:boolean, motivo?:string}}
 */
export function fechaCompatibleConPeriodo(fecha, periodo) {
  if (!fechaValida(fecha)) return { ok: false, motivo: "fecha-invalida" };
  const p = /^(\d{4})-(\d{2})$/.exec(String(periodo || ""));
  if (!p) return { ok: false, motivo: "periodo-invalido" };
  const mes = fecha.slice(0, 7);
  if (mes === String(periodo) || mes === mesAnterior(String(periodo))) return { ok: true };
  return { ok: false, motivo: "fecha-fuera-del-periodo" };
}

const importeMagnitud = (txt, { admiteCero = false } = {}) => {
  if (txt == null || String(txt).trim() === "") return { ok: false, motivo: "importe-obligatorio" };
  if (/^[-+]/.test(String(txt).trim())) return { ok: false, motivo: "importe-con-signo" };
  const c = parseImporteACentavos(txt);
  if (c === null || !Number.isFinite(c)) return { ok: false, motivo: "importe-no-parseable" };
  if (c < 0 || (!admiteCero && c === 0)) return { ok: false, motivo: "importe-no-positivo" };
  return { ok: true, centavos: c };
};

/**
 * Una sola corrección `fila-ausente`: valida y construye el renglón nuevo + su hecho de
 * aprendizaje. La dirección se PIDE explícitamente; jamás se deduce de la descripción.
 */
function corregirFilaAusente(c, { periodo, asignarRef }) {
  const fc = fechaCompatibleConPeriodo(c.fecha, periodo);
  if (!fc.ok) return { ok: false, motivo: fc.motivo };
  if (typeof c.descripcion !== "string" || c.descripcion.trim() === "") return { ok: false, motivo: "descripcion-obligatoria" };
  if (!DIRECCIONES.has(c.direccion)) return { ok: false, motivo: c.direccion == null ? "direccion-ausente" : "direccion-desconocida", direccion: String(c.direccion) };
  const imp = importeMagnitud(c.importe);
  if (!imp.ok) return { ok: false, motivo: imp.motivo };
  const ref = asignarRef();
  const fila = {
    fecha: c.fecha,
    descripcion: c.descripcion.trim(),
    ref,
    pagina: null,
    y0: null,
    y1: null,
    monto_centavos: c.direccion === "abono" ? imp.centavos : -imp.centavos,
    moneda: "MXN",
    saldo_centavos: null,
    manual: true,
  };
  return {
    ok: true,
    fila,
    hecho: {
      modo_fallo: "fila-ausente", operacion: "agregar", direccion: c.direccion,
      fila_ref: ref, campo_asercion: null,
      delta_glifos: [], n_cambios_glifo: 0,
      campos_provistos: { fecha: true, descripcion: true, importe: true },
    },
  };
}

/**
 * Una sola corrección `importe-mal-leido`: sustituye el monto de una fila capturada o completa
 * una fila PERDIDA cuyo resto y dirección sí leyó el extractor.
 */
function corregirImporte(c, porRef, perdidasPorRef) {
  let fila = porRef.get(c.ref);
  const perdida = fila ? null : perdidasPorRef.get(c.ref);
  if (!fila && !perdida) return { ok: false, motivo: "fila-inexistente", ref: String(c.ref) };
  const imp = importeMagnitud(c.importe);
  if (!imp.ok) return { ok: false, motivo: imp.motivo, ref: fila?.ref ?? perdida.ref };

  let textoAnterior;
  let nueva = false;
  if (perdida) {
    if (!DIRECCIONES.has(perdida.direccion)) return { ok: false, motivo: "fila-perdida-sin-direccion", ref: perdida.ref };
    if (typeof perdida.fecha !== "string" || typeof perdida.descripcion !== "string" || perdida.descripcion.trim() === "") {
      return { ok: false, motivo: "fila-perdida-incompleta", ref: perdida.ref };
    }
    if (typeof perdida.importe_leido !== "string" || perdida.importe_leido.trim() === "") {
      return { ok: false, motivo: "fila-perdida-sin-token", ref: perdida.ref };
    }
    textoAnterior = perdida.importe_leido;
    fila = {
      ...perdida,
      descripcion: perdida.descripcion.trim(),
      monto_centavos: perdida.direccion === "abono" ? imp.centavos : -imp.centavos,
      moneda: "MXN",
      manual: true,
    };
    delete fila.direccion;
    delete fila.importe_leido;
    nueva = true;
  } else {
    if (fila.monto_centavos === 0) return { ok: false, motivo: "sin-signo-que-conservar", ref: fila.ref };
    textoAnterior = formatoMagnitud(fila.monto_centavos);
    const signo = fila.monto_centavos < 0 ? -1 : 1;
    fila.monto_centavos = signo * imp.centavos;
  }
  const d = deltaDeGlifos(textoAnterior, formatoMagnitud(imp.centavos));
  if (d.n_cambios === 0) return { ok: false, motivo: "sin-cambio", ref: fila.ref };
  return {
    ok: true,
    fila: nueva ? fila : null,
    hecho: {
      modo_fallo: "importe-mal-leido", operacion: "sustituir",
      direccion: fila.monto_centavos < 0 ? "cargo" : "abono",
      fila_ref: fila.ref, campo_asercion: null,
      delta_glifos: d.cambios, n_cambios_glifo: d.n_cambios, campos_provistos: null,
    },
  };
}

/** Una sola corrección `fecha-mal-leida`: sustituye la fecha de una fila que YA está. */
function corregirFecha(c, porRef, { periodo }) {
  const fila = porRef.get(c.ref);
  if (!fila) return { ok: false, motivo: "fila-inexistente", ref: String(c.ref) };
  const fc = fechaCompatibleConPeriodo(c.fecha, periodo);
  if (!fc.ok) return { ok: false, motivo: fc.motivo, ref: fila.ref };
  const d = deltaDeGlifos(fila.fecha, c.fecha);
  if (d.n_cambios === 0) return { ok: false, motivo: "sin-cambio", ref: fila.ref };
  fila.fecha = c.fecha;
  return {
    ok: true,
    hecho: {
      modo_fallo: "fecha-mal-leida", operacion: "sustituir",
      direccion: fila.monto_centavos < 0 ? "cargo" : "abono",
      fila_ref: fila.ref, campo_asercion: null,
      delta_glifos: d.cambios, n_cambios_glifo: d.n_cambios, campos_provistos: null,
    },
  };
}

/**
 * Una sola corrección `direccion-mal-leida`: INVIERTE la dirección de una fila que YA está.
 *
 * Conserva todo lo demás —importe, fecha, descripción, ref—: el único hecho que el capitán
 * declara es que el papel dice la dirección contraria. Por eso no hay delta de glifos (el signo
 * que se leyó mal nunca llegó a ser un glifo: ningún motor lee el `-` de esa celda).
 *
 * La FORMA que se aprende: de qué dirección a cuál (`direccion` es la corregida, la del papel, y
 * la de origen es su contraria por construcción) y si la fila traía ANCLA de clase en la tabla de
 * composición (`ancla_de_clase`: 1 = su clase salió de un ancla, 0 = del default de la tabla,
 * null = el perfil no clasifica por tabla — en débito la dirección es la COLUMNA). Ese bit dice si
 * el arreglo del lector es un ancla que falta o un ancla que se equivoca.
 */
function corregirDireccion(c, porRef, invertidas) {
  const fila = porRef.get(c.ref);
  if (!fila) return { ok: false, motivo: "fila-inexistente", ref: String(c.ref) };
  if (!Number.isFinite(fila.monto_centavos) || fila.monto_centavos === 0) return { ok: false, motivo: "sin-direccion-que-invertir", ref: fila.ref };
  // Dos inversiones de la MISMA fila se cancelan: declararlas es un error del conjunto, no una
  // corrección, y aprenderlas dos veces contaría un hecho que el papel no dice.
  if (invertidas.has(fila.ref)) return { ok: false, motivo: "direccion-ya-invertida", ref: fila.ref };
  invertidas.add(fila.ref);
  fila.monto_centavos = -fila.monto_centavos;
  const ancla = fila.ancla_de_clase === true ? 1 : fila.ancla_de_clase === false ? 0 : null;
  return {
    ok: true,
    hecho: {
      modo_fallo: "direccion-mal-leida", operacion: "sustituir",
      direccion: fila.monto_centavos < 0 ? "cargo" : "abono",
      fila_ref: fila.ref, campo_asercion: null,
      delta_glifos: [], n_cambios_glifo: 0, campos_provistos: null,
      ancla_de_clase: ancla,
    },
  };
}

/** Una sola corrección `sin-asercion`: transcribe un componente que el OCR no leyó. */
function corregirAsercion(c, totales) {
  if (!totales) return { ok: false, motivo: "sin-totales" };
  if (!CAMPOS_ASERCION.has(c.campo)) return { ok: false, motivo: "campo-de-asercion-desconocido", campo: String(c.campo) };
  const imp = importeMagnitud(c.valor, { admiteCero: true });
  if (!imp.ok) return { ok: false, motivo: imp.motivo };
  totales[c.campo] = imp.centavos;
  // El componente transcrito completa la lectura: la verificabilidad se RECOMPUTA con la MISMA
  // regla que juzga el cuadre (los cuatro operandos presentes). Un componente que el documento no
  // imprime no puede completarlos, y entonces el conjunto NO pasa `asercionSeriaPosible`/cuadre.
  totales.verificable = ["cargos", "pagos", "saldo_anterior", "saldo_cierre"]
    .every((k) => Number.isFinite(totales[k]));
  return {
    ok: true,
    hecho: {
      modo_fallo: "sin-asercion", operacion: "sustituir", direccion: null,
      fila_ref: null, campo_asercion: c.campo,
      delta_glifos: [], n_cambios_glifo: 0, campos_provistos: null,
    },
  };
}

/**
 * El plan del conjunto manual: valida cada corrección y la aplica en memoria. TODO O NADA sobre
 * la VALIDACIÓN (una corrección inválida niega el conjunto entero); el CUADRE se juzga después, en
 * `simularConjuntoManual`.
 *
 * @param {object} o
 * @param {Array<object>} o.correcciones  lo que el capitán declaró, en orden.
 * @param {Array<{ref,monto_centavos,fecha,descripcion}>} o.filas   lo que leyó el extractor.
 * @param {Array<{ref,fecha,descripcion,direccion,importe_leido}>} o.perdidas  filas cuyo único
 *        dato no parseable fue el importe; dirección y token salen de su columna impresa.
 * @param {object|null} o.totales  lo que produjo el extractor (o null si no hubo).
 * @param {string} o.periodo  `YYYY-MM`, para validar fechas.
 * @returns {{ok:true, filas:Array, totales:object|null, hechos:Array}
 *          | {ok:false, motivo:string, ref?:string, campo?:string, direccion?:string, modo?:string}}
 */
export function planDeCorreccionManual({ correcciones = [], filas = [], perdidas = [], totales = null, periodo = null } = {}) {
  if (!correcciones.length) return { ok: false, motivo: "sin-correcciones" };
  const filasSalida = (filas || []).map((f) => ({ ...f }));
  const porRef = new Map(filasSalida.map((f) => [f.ref, f]));
  const perdidasPorRef = new Map((perdidas || []).map((f) => [f.ref, f]));
  const totalesSalida = totales ? { ...totales } : null;
  const hechos = [];
  const invertidas = new Set();
  let manualIdx = 0;
  for (const c of correcciones) {
    const modo = c?.modo;
    if (!MODOS_DE_FALLO.has(modo)) return { ok: false, motivo: "modo-desconocido", modo: String(modo ?? "") };
    let r;
    if (modo === "fila-ausente") {
      r = corregirFilaAusente(c, { periodo, asignarRef: () => `m${++manualIdx}` });
      if (r.ok) filasSalida.push(r.fila);
    } else if (modo === "importe-mal-leido") {
      r = corregirImporte(c, porRef, perdidasPorRef);
      if (r.ok && r.fila) {
        filasSalida.push(r.fila);
        porRef.set(r.fila.ref, r.fila);
      }
    } else if (modo === "fecha-mal-leida") {
      r = corregirFecha(c, porRef, { periodo });
    } else if (modo === "direccion-mal-leida") {
      r = corregirDireccion(c, porRef, invertidas);
    } else {
      r = corregirAsercion(c, totalesSalida);
    }
    if (!r.ok) return { ok: false, motivo: r.motivo, ref: r.ref, campo: r.campo, direccion: r.direccion };
    hechos.push(r.hecho);
  }
  return { ok: true, filas: filasSalida, totales: totalesSalida, hechos };
}

/**
 * EL MISMO JUEZ, tres veces. Después de aplicar el conjunto manual, el resultado tiene que:
 *   1. producir aserción (`asercionSeriaPosible`, el predicado COMPARTIDO, jamás una copia);
 *   2. CUADRAR EXACTO contra los totales del propio documento (tolerancia CERO);
 *   3. cerrar los DOS lados de la composición (no sólo el neto — dos errores se cancelan).
 * Si cualquiera falla, no se escribe el ledger ni el aprendizaje.
 *
 * @returns {{ok:boolean, motivo:string|null, asercion:object, cuadre:object, composicion:object, lados:object}}
 */
export function simularConjuntoManual({ filas, totales }) {
  const asercion = asercionSeriaPosible(totales);
  if (!asercion.posible) {
    return { ok: false, motivo: `asercion-imposible:${asercion.motivo || "?"}`, asercion, cuadre: null, composicion: null, lados: null };
  }
  const cuadre = verificarContraTotales(filas, totales, 0);
  if (!cuadre.verificable || !cuadre.ok || cuadre.delta_centavos !== 0) {
    // DIAGNÓSTICO, no veredicto: con el neto fuera, igual se dice qué LADO quedó fuera. Es lo que
    // separa «falta un renglón» de «un renglón está en la columna equivocada» (una dirección mal
    // leída deja un lado `sobra` y el otro `falta`). El veredicto sigue siendo el rechazo.
    const composicion = cuadre.verificable ? subChequeoComposicion(filas, totales) : null;
    const lados = composicion ? ladosDelSubChequeo(composicion) : null;
    return { ok: false, motivo: cuadre.verificable ? "sigue-sin-cuadrar" : `cuadre-no-verificable:${cuadre.motivo || "?"}`, asercion, cuadre, composicion, lados };
  }
  const composicion = subChequeoComposicion(filas, totales);
  const lados = ladosDelSubChequeo(composicion);
  if (!lados.ok) {
    return { ok: false, motivo: lados.motivo, asercion, cuadre, composicion, lados };
  }
  return { ok: true, motivo: null, asercion, cuadre, composicion, lados };
}

/**
 * El acuse del conjunto manual. LEAK-SAFE: conteos, modos, direcciones y booleanos. Los montos
 * corregidos viven en el ledger; acá nunca salen.
 */
export function lineasDeAcuseManual({ hechos, simulacion }) {
  const out = ["  acuse del conjunto manual (leak-safe: conteos + modos + direcciones)"];
  out.push(`    correcciones: ${hechos.length}`);
  for (const h of hechos) {
    const detalle = h.modo_fallo === "sin-asercion"
      ? `${h.modo_fallo} → ${h.campo_asercion}`
      : h.modo_fallo === "direccion-mal-leida"
        ? `${h.modo_fallo} @ ${h.fila_ref} · ${h.direccion === "abono" ? "cargo→abono" : "abono→cargo"}`
        : `${h.modo_fallo}${h.fila_ref ? ` @ ${h.fila_ref}` : ""}${h.direccion ? ` · ${h.direccion}` : ""}`;
    out.push(`      ${detalle} (${h.operacion})`);
  }
  out.push(`    asercion_posible=${simulacion.asercion?.posible ? "sí" : "no"}`);
  out.push(`    cuadre_exacto=${simulacion.cuadre?.ok && simulacion.cuadre?.delta_centavos === 0 ? "sí" : "no"}`);
  out.push(`    composicion_cierra=${simulacion.lados?.ok ? "sí" : "no"}`);
  if (simulacion.lados && !simulacion.lados.ok) {
    out.push(`    lados: cargos=${simulacion.lados.cargos ?? "?"} · pagos=${simulacion.lados.pagos ?? "?"}`);
  }
  return out;
}

export const GLOSAS_DE_MANUAL = {
  "sin-correcciones": "no se declaró ninguna corrección",
  "modo-desconocido": `causas válidas: ${[...MODOS_DE_FALLO].join(", ")}`,
  "fecha-invalida": "la fecha no tiene forma YYYY-MM-DD o no es un día real del calendario",
  "periodo-invalido": "el periodo no tiene forma YYYY-MM",
  "fecha-fuera-del-periodo": "la fecha no cae en el periodo ni en su mes inmediato anterior",
  "descripcion-obligatoria": "una fila nueva sin descripción no se puede leer",
  "direccion-ausente": "una fila nueva exige su dirección: cargo o abono",
  "direccion-desconocida": "dirección inválida: cargo o abono",
  "importe-obligatorio": "falta el importe",
  "importe-con-signo": "el importe se teclea COMO ESTÁ IMPRESO, sin signo: la dirección ya lo decidió",
  "importe-no-parseable": "el importe tiene que tener dos decimales, por ejemplo 2300.00",
  "importe-no-positivo": "el importe tiene que ser mayor que cero",
  "fila-inexistente": "esa referencia no está entre las filas capturadas ni entre las PERDIDAS",
  "fila-perdida-sin-direccion": "la fila PERDIDA no conserva una columna de depósito/retiro inequívoca",
  "fila-perdida-incompleta": "la fila PERDIDA no conserva fecha y descripción suficientes para reinstalarla",
  "fila-perdida-sin-token": "la fila PERDIDA no conserva el token ilegible necesario para aprender la forma del error",
  "sin-signo-que-conservar": "esa fila entró en cero: no hay dirección que heredar",
  "sin-direccion-que-invertir": "esa fila entró en cero: no hay dirección que invertir",
  "direccion-ya-invertida": "esa fila ya se invirtió en este conjunto: dos inversiones se cancelan",
  "sin-cambio": "la corrección no cambia ningún glifo: no hay nada que corregir",
  "sin-totales": "este documento no produjo totales: no hay componente de aserción que transcribir",
  "campo-de-asercion-desconocido": `componentes de aserción válidos: ${[...CAMPOS_ASERCION].join(", ")}`,
  "asercion-imposible": "con esas correcciones el documento sigue sin producir una aserción de saldo",
  "sigue-sin-cuadrar": "con esas correcciones el mes TAMPOCO cuadra contra los totales del propio estado",
  "cuadre-no-verificable": "sin bloque de totales no hay contra qué cuadrar",
  "composicion-no-cuadra-por-lados": "el NETO cuadra exacto pero la COMPOSICIÓN no: los dos lados siguen fuera por la misma cantidad",
  "composicion-sin-total-por-lado": "el estado no da uno de los dos totales por separado, así que la composición no se puede juzgar",
};

export function glosaDeManual(motivo) {
  return GLOSAS_DE_MANUAL[motivo] || null;
}

/** Monto con signo y dos decimales, para la terminal del capitán. `-230000` → `"-$2300.00"`. */
export function formatoConSigno(centavos) {
  const n = Number(centavos);
  if (!Number.isFinite(n)) return "?";
  return n < 0 ? `-$${(Math.abs(n) / 100).toFixed(2)}` : `$${(n / 100).toFixed(2)}`;
}

/**
 * La VISTA INTERACTIVA del detalle. Puede contener datos REALES porque vive SÓLO en la terminal
 * del capitán: NO entra al reporte, ni a la huella, ni al acuse resumido. Sin `--manual`,
 * `ingesta-pdf` conserva su salida leak-safe actual (este módulo sólo se invoca desde ese modo).
 *
 * Muestra: cada fila capturada (ref + fecha + descripción + monto), las filas descartadas con su
 * motivo, las filas PERDIDAS (su importe no se leyó, lo demás sí), los componentes de la aserción
 * y cuáles faltan, y el estado del cuadre y de los dos lados de la composición.
 */
export function lineasDeDetalleManual({ filas = [], omitidas = [], perdidas = [], errores = [], totales = null, ver = null, sub = null }) {
  const out = ["detalle leído por el sistema (sólo tu terminal; NO va al reporte, a la huella ni al acuse)"];
  out.push(`  ${filas.length} fila(s) capturada(s):`);
  for (const f of filas) {
    out.push(`    ${f.ref}  ${f.fecha ?? "?"}  ${f.descripcion ?? ""}  ${formatoConSigno(f.monto_centavos)}`);
  }
  if (perdidas?.length) {
    out.push(`  ${perdidas.length} fila(s) PERDIDA(s) — su importe no se pudo leer (lo demás sí):`);
    for (const p of perdidas) out.push(`    ${p.ref}  ${p.fecha ?? "?"}  ${p.descripcion ?? ""}  (importe: no legible)`);
  }
  if (omitidas?.length) {
    out.push(`  ${omitidas.length} fila(s) omitida(s) con motivo:`);
    for (const o of omitidas) out.push(`    ${o.fila}  [${o.motivo}]`);
  }
  if (errores?.length) {
    out.push(`  errores de extracción: ${errores.map((e) => `${e.fila ?? "?"}:${e.motivo}`).join(", ")}`);
  }
  if (totales) {
    if (totales.verificable) {
      out.push("  totales del documento:");
      for (const k of ["cargos", "pagos", "saldo_anterior", "saldo_cierre", "saldo_a_meses"]) {
        if (totales[k] != null) out.push(`    ${k}: ${formatoConSigno(totales[k])}`);
      }
    } else {
      const extras = [
        totales.faltantes?.length ? `faltan: ${totales.faltantes.join(", ")}` : null,
        totales.ilegibles?.length ? `ilegibles: ${totales.ilegibles.join(", ")}` : null,
      ].filter(Boolean);
      out.push(`  totales del documento: NO verificables [${totales.motivo ?? "?"}]${extras.length ? ` · ${extras.join(" · ")}` : ""}`);
      for (const k of ["cargos", "pagos", "saldo_anterior", "saldo_cierre", "saldo_a_meses"]) {
        if (totales[k] != null) out.push(`    ${k}: ${formatoConSigno(totales[k])}`);
      }
    }
  } else {
    out.push("  totales del documento: ninguno");
  }
  if (ver) {
    if (!ver.verificable) out.push(`  cuadre: NO-VERIFICABLE [${ver.motivo ?? "?"}]`);
    else if (ver.ok) out.push(`  cuadre: OK (${ver.n} movimientos)`);
    else out.push(`  cuadre: DESCUADRE (dirección=${ver.direccion} · delta=${formatoConSigno(ver.delta_centavos)})`);
  }
  if (sub) {
    out.push(`  composición: Σcargos-detalle=${sub.cargosDetalle_vs_nuevosCargos} · Σpagos-detalle=${sub.pagosDetalle_vs_pagosResumen}`);
  }
  return out;
}
