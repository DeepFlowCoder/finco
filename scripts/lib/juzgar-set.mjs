// juzgar-set — el JUICIO de un `set-*` antes de escribir (Altas PR 1, recibo 0310).
//
// Los guards de `setEntidad` (`scripts/onboarding-mantenimiento.mjs`) viven acá, PUROS: sin `fs`,
// sin ledger, sin `process`. La CLI lee del libro lo que el juicio necesita (`ENTIDADES_CON_LIBRO`)
// y se lo pasa; el futuro acto `registro` (PR 2) llama a la MISMA función, así lo que la terminal
// niega la pantalla también lo niega. Ninguna regla cambió al mudarse: mismo orden, mismas
// categorías. El rechazo NO se imprime acá: se devuelve con su FORMA (`simple` · `con-arreglo` ·
// `saldo-negativo`) para que la CLI lo diga con el mismo texto de siempre.
//
// Y la puerta de los IMPORTES: un alta entera de tarjeta, préstamo o cuenta lleva varios montos, y
// ninguno viaja por argv. Con UNO marcado `-` el STDIN es el valor tal cual (lo de siempre); con
// VARIOS, un renglón `bandera=valor` por cada uno. «$» y comas se aceptan (`normalizarImporte`).
//
// LEAK-SAFE: todo rechazo es una CATEGORÍA; jamás el valor.

import { validarSlotFill, filaResultante, montoACentavos } from "./onboarding-mantenimiento.mjs";
import { CAMPOS_GASTO_FIJO, validarGastoFijo } from "./gasto-fijo.mjs";
import { CAMPOS_SEGURO, validarSeguro } from "./seguros.mjs";
import { erroresDeCat, catResultante } from "./cat.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION, campoDeBandera, validarIngreso, validarPrestacion } from "./perfil-laboral.mjs";
import { FUENTES } from "./verificacion.mjs";

/**
 * Las banderas de IMPORTE que cada alta acepta por STDIN (valor `-`), en un solo acto. `set-seguro`
 * NO está: sigue con su regla de un monto por acto (`BANDERAS_MONTO_SEGURO` en la CLI).
 */
export const IMPORTES_POR_STDIN = Object.freeze({
  "set-tarjeta": Object.freeze(["saldo", "limite", "pago-minimo"]),
  "set-prestamo": Object.freeze(["monto", "pago-mensual"]),
  "set-cuenta": Object.freeze(["saldo"]),
  "set-gasto-fijo": Object.freeze(["monto"]),
});

/**
 * Las banderas que cada alta entera escribe (NOMBRES DE BANDERA, como llegan en `a`; el campo sale
 * de `campoDeBandera`). Una sola lista para la CLI y el acto: si una aceptara un campo que la otra
 * no, la pantalla y la terminal guardarían cosas distintas.
 */
export const BANDERAS_DE_SET = Object.freeze({
  tarjeta: Object.freeze(["saldo", "limite", "tasa", "corte", "pago", "msi", "titular", "institucion", "cat", "cat-supuesto", "pago-minimo"]),
  prestamo: Object.freeze(["monto", "plazo", "tasa", "titular", "institucion", "prioritaria", "dia-pago", "pago-mensual"]),
  cuenta: Object.freeze(["saldo", "institucion", "titular", "de-gasto"]),
  gasto_fijo: Object.freeze(Object.values(CAMPOS_GASTO_FIJO).map((d) => d.bandera)),
});

/** Los `set-*` que contestan con `--json` (un acuse por stdout, sin cifras). */
export const SET_CON_JSON = new Set(Object.keys(IMPORTES_POR_STDIN));

/**
 * Un rechazo por forma que la ENTIDAD sí puede explicar, renombrado a su categoría explicable.
 * `validarSlotFill` juzga el campo y no sabe de qué entidad es, así que su categoría genérica
 * no puede listar el vocabulario bueno — y quien copie la invocación de `set-prestacion` a un
 * gasto fijo (`--clase-flujo entrada-real`) va a caer justo ahí.
 */
export const CATEGORIA_EXPLICABLE = Object.freeze({
  "gasto_fijo:valor-invalido-para-clase_flujo": "clase-gasto-invalida",
  // `seguro` comparte nombres de campo con `prestacion` (`tipo`) e `ingreso` (`periodicidad_pago`)
  // pero NO sus vocabularios: sin esta traducción el arreglo listaría las palabras de otra entidad.
  "seguro:valor-invalido-para-tipo": "tipo-seguro-invalido",
  "seguro:tipo-requerido": "tipo-seguro-requerido",
  "seguro:tipo-invalido": "tipo-seguro-invalido",
  "seguro:valor-invalido-para-estado": "estado-seguro-invalido",
  "seguro:estado-requerido": "estado-seguro-requerido",
  "seguro:estado-invalido": "estado-seguro-invalido",
  "seguro:valor-invalido-para-periodicidad_pago": "periodicidad-seguro-invalida",
  "seguro:periodicidad-invalida": "periodicidad-seguro-invalida",
});

/** Las entidades cuyo juicio necesita lo que el libro YA tiene (la fila previa, sus referencias). */
export const ENTIDADES_CON_LIBRO = new Set(["gasto_fijo", "seguro", "tarjeta", "prestamo", "cuenta", "ingreso", "prestacion"]);

/**
 * «$12,500.00» → «12,500.00». Quita SÓLO el signo de pesos (tras el menos, si lo hay) y los
 * espacios de alrededor; las comas las sigue juzgando `parseAmountToCentavos` (miles bien
 * agrupados). Un valor sin «$» sale idéntico: así el camino de siempre no cambia un byte.
 */
export function normalizarImporte(v) {
  if (v == null || v === true) return v;
  const s = String(v);
  const m = /^\s*(-?)\s*\$\s*(.*?)\s*$/.exec(s);
  return m ? `${m[1]}${m[2]}` : s;
}

/** Normaliza las banderas de importe presentes de un `set-*` con alta entera. Devuelve otro objeto. */
export function normalizarImportesDeSet(cmd, a) {
  const out = { ...a };
  for (const b of IMPORTES_POR_STDIN[cmd] ?? []) if (out[b] != null) out[b] = normalizarImporte(out[b]);
  return out;
}

/**
 * Los importes que llegan por STDIN para las banderas `pedidas` (las que traen `-`).
 * UNA pedida: el STDIN entero, recortado, ES el valor (idéntico al camino de siempre).
 * VARIAS: un renglón `bandera=valor` por cada una; ni falta, ni sobra, ni se repite ninguna.
 * @returns {{ok:true, valores:Object<string,string>} | {ok:false, errores:string[]}}
 */
export function importesDeStdin(pedidas, texto) {
  const crudo = String(texto ?? "");
  if (pedidas.length === 1) {
    const v = crudo.trim();
    return v === "" ? { ok: false, errores: ["monto-stdin-ausente"] } : { ok: true, valores: { [pedidas[0]]: v } };
  }
  const errores = new Set();
  const valores = {};
  for (const linea of crudo.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([a-z][a-z-]*)\s*=\s*(.*)$/.exec(linea);
    if (!m) { errores.add("monto-stdin-sin-nombre"); continue; }
    const [, bandera, valor] = m;
    if (!pedidas.includes(bandera)) { errores.add("monto-stdin-no-pedido"); continue; }
    if (bandera in valores) { errores.add("monto-stdin-repetido"); continue; }
    valores[bandera] = valor.trim();
  }
  if (pedidas.some((b) => valores[b] == null || valores[b] === "")) errores.add("monto-stdin-ausente");
  return errores.size ? { ok: false, errores: [...errores] } : { ok: true, valores };
}

const rechazo = (errores, forma = "simple", extra = {}) => ({ ok: false, errores, forma, ...extra });

/**
 * La FORMA de un `set-*`, sin libro: etiqueta, que traiga algún campo, y cada campo con su forma.
 * Es la primera mitad de `juzgarSet`; la CLI la corre ANTES de abrir el libro, así un rechazo de
 * forma no toca el disco (como siempre).
 */
export function formaDeSet(entidad, banderas, a) {
  const etiqueta = a.etiqueta;
  if (!etiqueta || String(etiqueta).trim() === "") return rechazo(["etiqueta-requerida"]);
  const respuestas = {};
  for (const b of banderas) if (a[b] != null) respuestas[`${entidad}[${etiqueta}].${campoDeBandera(b)}`] = a[b];
  if (Object.keys(respuestas).length === 0) return rechazo(["sin-campos"]);
  for (const [slot, valor] of Object.entries(respuestas)) {
    const v = validarSlotFill(slot, valor);
    if (!v.ok) return rechazo(v.errores.map((c) => CATEGORIA_EXPLICABLE[`${entidad}:${c}`] ?? c));
  }
  return { ok: true, respuestas };
}

/**
 * EL JUICIO entero de un `set-*`, en el orden de siempre. PURO: lo que el libro ya tiene llega en
 * `libro` (sólo para `ENTIDADES_CON_LIBRO`):
 *   · `previa`     la fila vigente con esa identidad (o `{}`; tarjeta: `{}` si la tabla no existe)
 *   · `cuentas`    etiquetas de cuenta (gasto_fijo, prestacion)
 *   · `ingresos`   etiquetas de ingreso (ingreso, prestacion)
 *   · `titulares`  nombres de participante (seguro, sólo si se tecleó `--titular`)
 * @returns {{ok:true, respuestas:Object} |
 *           {ok:false, errores:string[], forma:'simple'|'con-arreglo'|'saldo-negativo', referencias?:Object, campo?:string}}
 */
export function juzgarSet(entidad, banderas, a, libro = {}) {
  const forma = formaDeSet(entidad, banderas, a);
  if (!forma.ok) return forma;
  const previa = libro.previa ?? {};


  // GUARD DE COHERENCIA del perfil laboral (SPEC-PL§E1/§E2) y del gasto fijo (SPEC-FINANZAS§2),
  // sobre la fila RESULTANTE y ANTES de escribir una sola línea; las referencias (`titular`,
  // `cuenta_destino`) son FAIL-CLOSED contra lo que el modelo YA tiene.
  if (entidad === "gasto_fijo") {
    const cuentas = libro.cuentas ?? [];
    const v = validarGastoFijo(filaResultante(CAMPOS_GASTO_FIJO, a, previa), { cuentas });
    if (!v.ok) return rechazo(v.errores, "con-arreglo", { referencias: { ingresos: [], cuentas } });
  }

  if (entidad === "seguro") {
    const porCampo = filaResultante(CAMPOS_SEGURO, a, previa);
    const resultante = Object.fromEntries(Object.entries(CAMPOS_SEGURO).map(([campo, def]) => [def.columna, porCampo[campo]]));
    const v = validarSeguro(resultante);
    if (!v.ok) return rechazo(v.errores.map((c) => CATEGORIA_EXPLICABLE[`seguro:${c}`] ?? c));
    // Sólo el titular TECLEADO se coteja: el de la fila previa ya es un `participante_id`.
    if (a.titular != null && !(libro.titulares ?? []).includes(String(a.titular).trim())) return rechazo(["titular-seguro-inexistente"]);
  }

  // GUARD DE COHERENCIA de la TARJETA (SPEC-finanzas§CAT): una tarjeta NUEVA dice su carpeta, y el
  // par CAT+supuesto se juzga sobre la fila RESULTANTE.
  if (entidad === "tarjeta") {
    if (!previa.etiqueta && (a.institucion == null || String(a.institucion).trim() === "")) {
      return rechazo(["institucion-requerida-para-alta"], "con-arreglo", { referencias: {} });
    }
    const errores = erroresDeCat(catResultante(a, previa));
    if (errores.length) return rechazo(errores);
  }

  if (entidad === "ingreso") {
    const ingresos = libro.ingresos ?? [];
    const v = validarIngreso(filaResultante(CAMPOS_INGRESO, a, previa));
    if (!v.ok) return rechazo(v.errores, "con-arreglo", { referencias: { ingresos, cuentas: [] } });
  } else if (entidad === "prestacion") {
    const ingresos = libro.ingresos ?? [];
    const cuentas = libro.cuentas ?? [];
    const v = validarPrestacion(filaResultante(CAMPOS_PRESTACION, a, previa), { ingresos, cuentas });
    if (!v.ok) return rechazo(v.errores, "con-arreglo", { referencias: { ingresos, cuentas } });
  }

  // GUARD DE SIGNO (SPEC-finanzas§signo-del-saldo). Positivo = debés; negativo = te deben. Un saldo
  // a favor es legítimo pero tiene que ser INTENCIONAL (`--saldo-a-favor`).
  const campo = entidad === "tarjeta" ? "saldo" : "monto";
  if (a[campo] != null) {
    const c = montoACentavos(a[campo]);
    if (Number.isInteger(c) && c < 0 && a["saldo-a-favor"] !== true) return rechazo(["saldo-negativo-sin-marca"], "saldo-negativo", { campo });
  }
  // La FUENTE, si viene, tiene que ser una de las conocidas — no un texto libre.
  if (a.fuente != null && !FUENTES.has(a.fuente)) return rechazo(["fuente-invalida"]);

  if (["tarjeta", "prestamo", "cuenta"].includes(entidad) && a.titular != null
    && a.titular !== "mancomunada" && !(libro.titulares ?? []).includes(a.titular)) {
    return rechazo(["titular-no-es-participante"], "simple", { campo: "titular" });
  }

  return { ok: true, respuestas: forma.respuestas };
}
