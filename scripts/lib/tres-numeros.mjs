// tres-numeros — LOS TRES NÚMEROS de una tarjeta, definidos UNA vez
// (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-06, D9 · SPEC-tablero§14-F).
//
// EL HALLAZGO QUE ESTO CIERRA: `tarjeta.saldo` significaba dos cosas según quién lo leyera.
// `pagoDelCorte` (cortes-de-pago.mjs) lo trata como la DEUDA TOTAL y le resta el diferido;
// `marcaDeSaldoDesdeEstado` lo certificaba contra el `saldo_cierre` CRUDO del estado, y ese
// cierre NO significa lo mismo en todos los perfiles:
//
//   · `"pngi"`  — el estado cierra en «pago para no generar intereses»: lo REVOLVENTE, sin el
//                 diferido a meses (amex, hsbc).
//   · `"total"` — el estado cierra en el «saldo deudor total»: la DEUDA ENTERA (bbva,
//                 santander-crédito). El propio documento imprime la identidad
//                 «saldo deudor total = pago para no generar intereses + saldo a meses».
//
// Qué significa el cierre lo DECLARA el perfil (`cierreEs` en `PERFILES`, lista cerrada) y se
// consulta por `cierreEsDeArtefacto`. Acá sólo vive la aritmética, y vive UNA vez: la usa la
// marca automática de la ingesta (contra la deuda total) y la ficha de «Pagos y deuda» (los
// tres números). Dos copias de esta resta se separan, y la que se queda atrás le suma el
// diferido dos veces a una tarjeta — o ninguna.
//
// LA REGLA 2 MANDA SOBRE TODO: un `saldo_a_meses` NULL **no es cero** (el perfil no lo leyó, o el
// mes no lo imprimió). El número que lo necesita —la deuda total en un perfil `"pngi"`, «para no
// generar intereses» en uno `"total"`— sale `null` con motivo `diferido-no-medido`, jamás `± 0`.
//
// EL MÍNIMO NO SE DERIVA de los otros dos: es su propio campo verificable (`tarjeta.pago_minimo`,
// D3, migración 0032). Si la tarjeta no lo tiene, entra ausente y sale `minimo-no-declarado`.
//
// PURO y LEAK-SAFE en su forma: devuelve números y categorías; quien imprime decide.

import { COMPLETALO } from "./nombres-del-hogar.mjs";

/** Lo que un perfil puede declarar que significa su cierre. CERRADO. */
export const CIERRES = ["pngi", "total"];

/** Por qué uno de los números no se pudo decir. Vocabulario CERRADO, con glosa. */
export const MOTIVOS_TRES_NUMEROS = {
  "perfil-sin-cierre-declarado": "el perfil no declara qué significa su cierre (deuda total o lo revolvente): no se adivina",
  "sin-saldo-cierre": "la aserción no trae un saldo de cierre numérico",
  "diferido-no-medido": "no se midió el saldo diferido a meses: sin él este número no existe (un NULL no es cero)",
  "diferido-invalido": "el saldo a meses no es un número de centavos válido",
  "diferido-excede-saldo": "el diferido es mayor que la deuda total: la aserción se contradice",
  "minimo-no-declarado": `el modelo no tiene el pago mínimo de esta tarjeta (lo imprime su estado de cuenta): ${COMPLETALO}`,
};

const sin = (motivo) => ({ centavos: null, motivo });
const con = (centavos) => ({ centavos, motivo: null });

/**
 * Los tres números (y el diferido) a partir de lo que el estado declaró.
 *
 * @param {object} p
 * @param {number|null} p.saldo_cierre   el cierre que el perfil lee (centavos)
 * @param {number|null} p.saldo_a_meses  el diferido a meses medido, o NULL
 * @param {"pngi"|"total"|null} p.cierreEs  lo que el perfil declara que es su cierre
 * @param {number|null} [p.minimo_centavos]  el pago mínimo, cuando el modelo lo tenga (D3)
 * @returns {{total, pngi, diferido, minimo}} cada uno `{centavos:number|null, motivo:string|null}`
 */
export function tresNumeros({ saldo_cierre, saldo_a_meses, cierreEs, minimo_centavos = null } = {}) {
  const minimo = Number.isInteger(minimo_centavos) && minimo_centavos >= 0 ? con(minimo_centavos) : sin("minimo-no-declarado");
  if (!CIERRES.includes(cierreEs)) {
    const m = sin("perfil-sin-cierre-declarado");
    return { total: m, pngi: m, diferido: m, minimo };
  }
  if (!Number.isInteger(saldo_cierre)) {
    const m = sin("sin-saldo-cierre");
    return { total: m, pngi: m, diferido: m, minimo };
  }
  const diferido = saldo_a_meses == null
    ? sin("diferido-no-medido")
    : Number.isInteger(saldo_a_meses) && saldo_a_meses >= 0 ? con(saldo_a_meses) : sin("diferido-invalido");
  const hayDiferido = diferido.centavos != null;

  if (cierreEs === "pngi") {
    // El cierre ES «para no generar intereses»; la deuda total le suma el diferido medido.
    return {
      pngi: con(saldo_cierre),
      total: hayDiferido ? con(saldo_cierre + diferido.centavos) : sin(diferido.motivo),
      diferido,
      minimo,
    };
  }
  // cierreEs === "total": el cierre ES la deuda; «para no generar intereses» le resta el diferido.
  // Un diferido mayor que la deuda se NIEGA en vez de acotar en cero (misma decisión que
  // `pagoDelCorte`): acotar diría que el corte sale gratis. Con la deuda en cero o a favor, un
  // diferido positivo también se contradice; uno en cero deja el saldo (a favor) tal cual.
  let pngi;
  if (!hayDiferido) pngi = sin(diferido.motivo);
  else if (diferido.centavos > Math.max(saldo_cierre, 0)) pngi = sin("diferido-excede-saldo");
  else pngi = con(saldo_cierre - diferido.centavos);
  return { total: con(saldo_cierre), pngi, diferido, minimo };
}
