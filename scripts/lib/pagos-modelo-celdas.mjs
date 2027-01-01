// @ts-check
// pagos-modelo-celdas — the reasons a cell of the payments model can carry, the glossary that words
// them, and the shapes of a cell, written once. Pure. `pagos-modelo.mjs` re-exports the names its
// callers import from it.

import { MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_DE_UNION, MOTIVOS_SIN_FECHA } from "./cortes-de-pago.mjs";
import { GLOSA_DE_CONTADOR } from "./huecos-estado.mjs";
import { MOTIVOS_TRES_NUMEROS } from "./tres-numeros.mjs";
import { celda } from "./pagos-contrato.mjs";
import { MOTIVOS_DE_AHORRO } from "./plan-ahorro.mjs";
import { MOTIVOS_DE_PAGO_HECHO } from "./pago-hecho.mjs";

/**
 * Los motivos que NACEN acá (los demás vienen con su glosa de su módulo dueño). Vocabulario CERRADO:
 * una celda con un motivo que no esté en `GLOSARIO` sale sin glosa y `validarModeloPagos` la rechaza
 * — así un motivo nuevo no puede colarse mudo.
 */
export const MOTIVOS_DE_PAGOS = {
  "asercion-caducada": "el último estado de cuenta de esta tarjeta es más viejo que un ciclo: el número es de entonces, no de hoy",
  "compuerta-cerrada": "los campos de esta tarjeta no están verificados: su monto no se rinde fuera de su ficha",
  "sin-movimientos-del-periodo": "no hay movimientos ingeridos del estado de ese periodo: no se puede decir cuánto costó",
  "cargo-mixto-fuera-de-la-suma": "hay cargos que mezclan interés e IVA sin poder separarlos: quedan FUERA de la suma (es un piso)",
  "cascada-con-hueco-arriba": "un monto de arriba en la cascada no tiene número: desde ahí no se puede decir cuánto queda",
  "abono-no-declarado": "nadie declaró el abono mensual extra: sin ese supuesto no hay línea de tiempo",
  "sin-entidad": "aún no hay registro de reembolsos por cobrar: lo que tus movimientos categorizan como reembolso es lo que YA entró, no lo que falta",
  "sin-periodo-anterior": "no hay un periodo anterior medido con el que comparar",
  "sin-tasa": "la tarjeta no tiene tasa declarada: no se estima el interés",
  "saldo-sin-numero-en-el-modelo": "el modelo no tiene un número para este campo",
  "deuda-sin-saldo": "una deuda no tiene saldo numérico: un plan que no la mira no la salda",
  "sin-deuda": "no hay deuda viva que simular",
  "excepcion-ambigua": "más de una deuda marcada como prioritaria: no se elige un orden",
  "no-se-salda-en-el-horizonte": "con ese abono la deuda no termina dentro del horizonte simulado",
  "saldo-invalido": "el saldo del préstamo no es un número positivo",
  "plazo-invalido": "el plazo del préstamo no es un número de meses",
  "gasto-fijo-sin-dia": "tu registro no guarda día de pago para un gasto fijo",
  // SPEC-finanzas§documentos-6 (PR 5, migración 0042): la mensualidad del CONTRATO de un préstamo.
  "sin-mensualidad-de-contrato": "el modelo no guarda la mensualidad del contrato: no hay cruce que decir (complétala en Tu registro)",
  // D-G (a) de §documentos: el deducible del GMM, piso del previo del colchón.
  "sin-gmm": "no hay un seguro de gastos médicos mayores contratado en el modelo: el colchón sigue la regla de siempre",
  // FC-Entry 153: the bridge to the parents' shared book.
  "puente-sin-leer": "no se pudo leer el hogar de tus padres: lo que tus hermanos te deben no se sabe ahora (no es un cero)",
  "familiar-por-pagar": "lo que le debes en el libro de tus padres: no tiene fecha y no entra al veredicto",
  "gmm-sin-deducible": "el seguro de gastos médicos mayores no tiene deducible en el modelo: el colchón sigue la regla de siempre (complétalo en la Mac, al final de Tu registro, en «Para quien mantiene la app»)",
};

const GLOSARIO = {
  ...MOTIVOS_DE_CUPO, ...MOTIVOS_SIN_FECHA, ...MOTIVOS_DE_MONTO, ...MOTIVOS_DE_UNION,
  ...MOTIVOS_TRES_NUMEROS, ...GLOSA_DE_CONTADOR, ...MOTIVOS_DE_PAGOS, ...MOTIVOS_DE_AHORRO,
  ...MOTIVOS_DE_PAGO_HECHO,
};
/** La glosa de un motivo de celda, o `null` (y entonces el validador rechaza la celda). */
export function glosaDeMotivo(motivo) {
  return motivo == null ? null : GLOSARIO[motivo] ?? null;
}

// ── Las formas de una Celda, escritas UNA vez ───────────────────────────────────────────────
export const conGlosa = (o) => celda({ ...o, glosa: glosaDeMotivo(o.motivo) });
export const sinDato = (motivo, extra = {}) => conGlosa({ ...extra, centavos: null, estado: "sin-dato", motivo });
export const medido = (centavos, extra = {}) => conGlosa({ fuente: "estado-de-cuenta", ...extra, centavos, estado: "medido" });
export const declarado = (centavos, extra = {}) => conGlosa({ fuente: "declarado", ...extra, centavos, estado: "declarado" });
export const derivado = (centavos, supuesto, extra = {}) => conGlosa({ fuente: "modelo", ...extra, centavos, estado: "derivado", supuesto });

/**
 * LO CALCULADO POR EL PLAN, cuando el capitán no declaró (SPEC-finanzas§calendario-pagos, ENMIENDA
 * 2026-10-07). El supuesto NOMBRA el nivel y de dónde salió: «por lo calculado» no es «declarado».
 */
export function supuestoCalculado(cap) {
  const nivel = `nivel ${cap.nombre} (${cap.pct} %${cap.fuente === "declarado" ? "" : ", por defecto"})`;
  return `calculado por el plan al ${nivel}, sin una cifra tuya: ingreso de tu registro − necesario − mensualidades de préstamos − gasto libre conservado − apartados; lo mismo cada mes (promedio de los meses completos). Si declaras cuánto tienes para deudas, tu cifra gana`;
}
