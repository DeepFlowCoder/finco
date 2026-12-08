// declaraciones — la palabra del capitán CON SU FECHA (SPEC-tablero§14-H, D2; migración 0031).
//
// PURO: ni `fs` ni `ledger`. Fija el vocabulario CERRADO de `clase` y la FORMA de cada una (la
// misma que el CHECK de la migración; un test los cruza), juzga una declaración antes de
// escribirla (`erroresDeDeclaracion`) y traduce las filas guardadas a los insumos que ya
// consumen `planDeCortes` y `construirModeloPagos` (`declaracionesVigentes`).
//
// POR QUÉ UNA SOLA TRADUCCIÓN: `calendario-pagos --cortes` y `pagos-disco` leen las MISMAS filas.
// Si cada uno decidiera por su cuenta qué declaración vale hoy, dos superficies dirían dos
// disponibles — exactamente lo que D2 existe para impedir.
//
// UNA DECLARACIÓN NO ES UNA MEDICIÓN: su fuente es SIEMPRE `declarado` y viaja dicha. «No lo
// declaro» es la AUSENCIA de la fila; un cero declarado es un hecho.

import { CADUCA_DIAS } from "./verificacion.mjs";
import { diasEntre } from "./tarjetas.mjs";
import { errorDeLimiteEnCategoria } from "./presupuesto-modelo.mjs";

/**
 * Las clases, y qué lleva cada una. Cerrado: una clase nueva es enmienda de D2 + migración.
 * `unidad` dice en qué COLUMNA viaja el valor: `centavos` (dinero) o `pct` (un porcentaje 0..100,
 * migración 0033). Un porcentaje no es un monto: si viajara en `centavos`, el primer lector que
 * sumara centavos sumaría un 60 como sesenta centavos.
 */
export const FORMA_DE_CLASE = Object.freeze({
  "disponible-mes": Object.freeze({ mes: true, sujeto: false, unidad: "centavos", glosa: "lo disponible PARA DEUDA en ese mes, ya descontados fijos y vida" }),
  "abono-extra-mes": Object.freeze({ mes: true, sujeto: false, unidad: "centavos", glosa: "el abono extra mensual a deuda, vigente desde ese mes" }),
  diferido: Object.freeze({ mes: false, sujeto: true, unidad: "centavos", glosa: "lo diferido a meses del saldo de esa tarjeta (lo que NO vence en este corte)" }),
  parcialidad: Object.freeze({ mes: false, sujeto: true, unidad: "centavos", glosa: "la parcialidad a meses que vence en el corte SIGUIENTE de esa tarjeta" }),
  // El MODO AHORRO (SPEC-tablero§14-I, migración 0033; D-A y D-D del capitán 2026-10-06).
  "nivel-de-ajuste": Object.freeze({ mes: true, sujeto: false, unidad: "pct", glosa: "el nivel de ajuste del gasto libre: qué % del gasto libre reciente se conserva (100 conservador · 60 moderado · 30 agresivo), vigente desde ese mes" }),
  "pct-mixto-necesario": Object.freeze({ mes: true, sujeto: false, unidad: "pct", glosa: "qué % de lo MIXTO cuenta como necesario (el resto es gasto libre), vigente desde ese mes" }),
  "pct-sincat-necesario": Object.freeze({ mes: true, sujeto: false, unidad: "pct", glosa: "qué % de lo SIN CATEGORÍA cuenta como necesario (el resto es gasto libre), vigente desde ese mes" }),
  // El LÍMITE por categoría (SPEC-tablero§4, migración 0053): el sujeto es una categoría de la
  // taxonomía (no una tarjeta, `sujetoEs`), y rige DESDE su mes.
  "limite-categoria": Object.freeze({ mes: true, sujeto: true, sujetoEs: "categoria", unidad: "centavos", glosa: "el límite mensual de gasto de esa categoría, vigente desde ese mes; sin él rige la propuesta de finco" }),
});

/** Las clases cuyo valor es un PORCENTAJE (columna `pct`), y la clave con la que salen de `declaracionesVigentes`. */
export const CLASES_PCT = Object.freeze({
  "nivel-de-ajuste": "nivel_de_ajuste",
  "pct-mixto-necesario": "pct_mixto_necesario",
  "pct-sincat-necesario": "pct_sincat_necesario",
});
export const CLASES_DE_DECLARACION = Object.freeze(Object.keys(FORMA_DE_CLASE));

/**
 * El diferido y la parcialidad describen el SALDO de la tarjeta, y el saldo caduca a un ciclo:
 * una declaración de hace dos estados de cuenta ya no es la de este corte. Se reusa la MISMA
 * caducidad del saldo (`CADUCA_DIAS["tarjeta.saldo"]`), no un número nuevo. Lo disponible y el
 * abono se fechan por su MES, no caducan por días.
 */
export const CADUCA_DIAS_DECLARACION_DE_SALDO = CADUCA_DIAS["tarjeta.saldo"];

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** El arreglo CONCRETO de cada rechazo (leak-safe: nombres de bandera, jamás un monto). */
export const GLOSA_DE_ERROR = Object.freeze({
  "clase-requerida": `--clase acepta: ${CLASES_DE_DECLARACION.join(" | ")}.`,
  "clase-invalida": `--clase acepta: ${CLASES_DE_DECLARACION.join(" | ")}.`,
  "mes-requerido": "esta clase se fecha por MES: agrega --mes AAAA-MM.",
  "mes-invalido": "--mes es AAAA-MM (ej. 2026-11).",
  "mes-no-aplica": "esta clase es de una TARJETA, no de un mes: quita --mes y usa --sujeto <etiqueta>.",
  "sujeto-requerido": "esta clase es de una tarjeta: agrega --sujeto <etiqueta-de-tarjeta>.",
  "categoria-requerida": "esta clase es de una CATEGORÍA: agrega --sujeto <id-de-categoría> (ej. gasto.restaurantes).",
  "sujeto-no-aplica": "esta clase es del mes, no de una tarjeta: quita --sujeto.",
  "monto-invalido": "el monto llega por STDIN, en pesos, 0 o más (ej. 1234.50). Vacío = no se declara nada.",
  "pct-invalido": "esta clase es un PORCENTAJE: llega por STDIN como un entero de 0 a 100 (ej. 60). Vacío = no se declara nada.",
  "fecha-requerida": "una declaración sin fecha no se puede envejecer: agrega --fecha AAAA-MM-DD (el día en que lo declaras).",
  "fecha-invalida": "--fecha es AAAA-MM-DD.",
  "fecha-futura": "--fecha no puede ser posterior a hoy: una declaración se fecha el día en que se hace.",
  "categoria-desconocida": "--sujeto es el id de una categoría de la taxonomía (ej. gasto.restaurantes).",
  "limite-en-deuda": "una categoría de deuda no lleva límite: lo que se paga de deuda lo decide el plan, no un tope de gasto.",
  "limite-en-mecanica": "una categoría mecánica (traspasos, pagos de tarjeta) mueve dinero de bolsillo: no es gasto y no lleva límite.",
  "limite-en-ingreso": "una categoría de ingreso no lleva límite: el límite acota gasto.",
  "limite-en-unico": "un gasto único (boda, un pico con fecha) no es renta mensual: no lleva límite.",
  "limite-en-sin-categoria": "lo sin categoría nunca lleva límite: primero se categoriza, y entonces lleva el de su categoría.",
});

/**
 * Juzga una declaración ANTES de escribirla. Devuelve la lista de errores (kebab) — vacía ⇒ ok.
 * @param {{clase?:string, sujeto?:string|null, mes?:string|null, centavos?:number, pct?:number, declarado_en?:string}} d
 * @param {{hoy?:string, tax?:object}} [opts]  con `hoy`, una fecha posterior se rechaza; con `tax`, un
 *        límite sobre una categoría que no lo admite se rechaza con su motivo
 */
export function erroresDeDeclaracion(d = {}, { hoy = null, tax = null } = {}) {
  const e = [];
  const forma = FORMA_DE_CLASE[d.clase];
  if (d.clase == null || d.clase === "") e.push("clase-requerida");
  else if (!forma) e.push("clase-invalida");
  const hayMes = d.mes != null && d.mes !== "";
  const haySujeto = d.sujeto != null && String(d.sujeto).trim() !== "";
  if (forma?.mes) {
    if (!hayMes) e.push("mes-requerido");
    else if (!RE_MES.test(String(d.mes))) e.push("mes-invalido");
  } else if (forma && hayMes) e.push("mes-no-aplica");
  if (forma?.sujeto) { if (!haySujeto) e.push(forma.sujetoEs === "categoria" ? "categoria-requerida" : "sujeto-requerido"); }
  else if (forma && haySujeto) e.push("sujeto-no-aplica");
  // El id se juzga TAL CUAL se guardaría: uno con espacios alrededor no es el de la taxonomía.
  if (forma?.sujetoEs === "categoria" && haySujeto && tax) {
    const m = errorDeLimiteEnCategoria(tax, String(d.sujeto));
    if (m) e.push(m);
  }
  // La unidad de la clase decide qué se exige: dinero en `centavos`, porcentaje en `pct`. Con una
  // clase desconocida se juzga el monto (la forma de siempre): el error de clase ya se dijo.
  if (forma?.unidad === "pct") {
    if (!Number.isInteger(d.pct) || d.pct < 0 || d.pct > 100) e.push("pct-invalido");
  } else if (!Number.isInteger(d.centavos) || d.centavos < 0) e.push("monto-invalido");
  if (d.declarado_en == null || d.declarado_en === "") e.push("fecha-requerida");
  else if (!RE_FECHA.test(String(d.declarado_en))) e.push("fecha-invalida");
  else if (hoy && String(d.declarado_en) > hoy) e.push("fecha-futura");
  return e;
}

/**
 * Las filas guardadas → los insumos que ya consumen `planDeCortes` / `construirModeloPagos`.
 * UNA definición de «qué declaración vale hoy»:
 *   · `disponible-mes`: la de cada mes, tal cual (el mes ES su fecha).
 *   · `abono-extra-mes`: la de MAYOR mes que no sea posterior al mes de `hoy` (vigente DESDE).
 *   · `diferido` / `parcialidad`: la de cada tarjeta, si su `declarado_en` no pasó la caducidad
 *     del saldo; una caducada NO se aplica y se DEVUELVE en `caducadas` para que se diga.
 *   · las tres de PORCENTAJE (`nivel-de-ajuste`, `pct-mixto-necesario`, `pct-sincat-necesario`):
 *     la de MAYOR mes que no sea posterior al mes de `hoy` (vigente DESDE, como el abono), y sale
 *     `{pct, desde, declarado_en}` o `null` — `null` es «no se declaró», jamás el default: quien
 *     consume decide el default y lo DICE.
 * Una declaración con fecha POSTERIOR a `hoy` no se aplica (y va en `futuras`): no se le da
 * vigencia a algo que todavía no se dijo.
 *
 * @param {Array<{clase,sujeto,mes,centavos,declarado_en}>} filas
 * @param {{hoy:string}} opts
 */
export function declaracionesVigentes(filas = [], { hoy } = {}) {
  if (!RE_FECHA.test(String(hoy || ""))) throw new Error("declaraciones: hoy debe ser YYYY-MM-DD");
  const mesHoy = hoy.slice(0, 7);
  const out = {
    disponible_por_mes: {},
    abono_extra_mensual: null,
    abono_extra_desde: null,
    diferido_por_etiqueta: {},
    parcialidad_por_etiqueta: {},
    // Cuándo se dijo cada cosa: la vista dice «declarado el …», nunca un monto huérfano de fecha.
    fechas: { disponible_por_mes: {}, abono_extra_mensual: null, diferido_por_etiqueta: {}, parcialidad_por_etiqueta: {} },
    // El MODO AHORRO (migración 0033): `{pct, desde, declarado_en}` o null (no declarado).
    nivel_de_ajuste: null,
    pct_mixto_necesario: null,
    pct_sincat_necesario: null,
    // El LÍMITE por categoría (migración 0053): id de taxonomía → `{centavos, desde, declarado_en,
    // anteriores}`, el de MAYOR mes que no sea posterior al mes de `hoy`; `centavos: null` es un
    // retiro (desde ese mes rige la propuesta, FC-Entry 057). `anteriores` (`{centavos, desde}` en
    // orden de mes) son los que regían antes, porque un mes pasado se juzga con el límite que regía
    // en él (`limiteEnMes`). Una categoría que nunca tuvo un límite no entra. Vacío = ninguno declarado.
    limite_por_categoria: {},
    caducadas: [],
    futuras: [],
  };
  let abono = null;
  const pctVigente = {};
  const limites = {};
  for (const f of filas) {
    const forma = FORMA_DE_CLASE[f?.clase];
    if (!forma) continue;
    const retiro = f.clase === "limite-categoria" && f.centavos === null;
    if (forma.unidad === "pct" ? !(Number.isInteger(f.pct) && f.pct >= 0 && f.pct <= 100) : !retiro && !(Number.isInteger(f.centavos) && f.centavos >= 0)) continue;
    if (String(f.declarado_en) > hoy) { out.futuras.push({ clase: f.clase, sujeto: f.sujeto ?? null, mes: f.mes ?? null, declarado_en: f.declarado_en }); continue; }
    if (forma.unidad === "pct") {
      const previa = pctVigente[f.clase];
      if (f.mes <= mesHoy && (previa == null || f.mes > previa.mes)) pctVigente[f.clase] = f;
      continue;
    }
    if (f.clase === "limite-categoria") {
      if (f.mes <= mesHoy) (limites[f.sujeto] ??= []).push(f);
    } else if (f.clase === "disponible-mes") {
      out.disponible_por_mes[f.mes] = f.centavos;
      out.fechas.disponible_por_mes[f.mes] = f.declarado_en;
    } else if (f.clase === "abono-extra-mes") {
      if (f.mes <= mesHoy && (abono == null || f.mes > abono.mes)) abono = f;
    } else {
      if (diasEntre(f.declarado_en, hoy) > CADUCA_DIAS_DECLARACION_DE_SALDO) {
        out.caducadas.push({ clase: f.clase, sujeto: f.sujeto, declarado_en: f.declarado_en });
        continue;
      }
      if (f.clase === "diferido") {
        out.diferido_por_etiqueta[f.sujeto] = { centavos: f.centavos, fuente: "declarado" };
        out.fechas.diferido_por_etiqueta[f.sujeto] = f.declarado_en;
      } else {
        out.parcialidad_por_etiqueta[f.sujeto] = f.centavos;
        out.fechas.parcialidad_por_etiqueta[f.sujeto] = f.declarado_en;
      }
    }
  }
  for (const [clase, clave] of Object.entries(CLASES_PCT)) {
    const f = pctVigente[clase];
    if (f) out[clave] = { pct: f.pct, desde: f.mes, declarado_en: f.declarado_en };
  }
  for (const [sujeto, fs] of Object.entries(limites)) {
    if (!fs.some((f) => f.centavos !== null)) continue;
    const orden = fs.sort((a, b) => (a.mes < b.mes ? -1 : 1));
    const f = orden.at(-1);
    out.limite_por_categoria[sujeto] = {
      centavos: f.centavos, desde: f.mes, declarado_en: f.declarado_en,
      anteriores: orden.slice(0, -1).map((a) => ({ centavos: a.centavos, desde: a.mes })),
    };
  }
  if (abono) {
    out.abono_extra_mensual = abono.centavos;
    out.abono_extra_desde = abono.mes;
    out.fechas.abono_extra_mensual = abono.declarado_en;
  }
  return out;
}
