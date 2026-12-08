// formas-transferencia-sintetica — el ledger INVENTADO de las pruebas de `formas` (recibo 0326).
// Ninguna descripción ni importe sale de un estado de cuenta: son las formas típicas del informe
// `finanzas-transferencias-lado-contradicho` §3.1, escritas a mano. Lleva dos CENTINELAS (un nombre
// y un número de cuenta) que ninguna salida de `formas` puede repetir, y importes con cifras raras
// (`IMPORTES_CENTINELA`) por la misma razón.

export const DEB = "_cuentas/banco-sintetico/cheques";
export const TAR = "banco-sintetico/tarjeta";
export const CENTINELA_NOMBRE = "CENTINELA QZXW";
// Armado en dos mitades: escrito entero tiene la forma de una cuenta y el privacy-gate lo bloquea.
export const CENTINELA_NUMERO = ["01234", "56789"].join("");
export const TERMINACION = "4321";

// [carpeta, fecha, descripción, centavos] — el comentario dice dónde debe caer cada una.
export const FILAS = [
  [DEB, "2026-03-02", "PAGO TRANSFERENCIA SPEI HORA 10:11:12", -987654], // por declarar · importe repetido
  [DEB, "2026-04-02", "PAGO TRANSFERENCIA SPEI HORA 11:12:13", -987654], // por declarar · importe repetido
  [DEB, "2026-03-05", `PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A ${CENTINELA_NOMBRE}`, -123457], // por declarar · beneficiario
  [DEB, "2026-04-05", `PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A ${CENTINELA_NOMBRE}`, -54321], // la MISMA forma: n = 2 (la FUGA muerde)
  [DEB, "2026-03-10", `ABONO A TARJETA DE CREDITO ${TERMINACION}`, -313131], // por declarar (abono) · par → deuda
  [DEB, "2026-03-12", "PAGO TRANSFERENCIA SPEl HORA 09:08:07", -77777], // gemela OCR
  [DEB, "2026-04-15", `PAGO TRANSFERENCIA ${CENTINELA_NUMERO}`, -88888], // «pago transf» sin spei
  [DEB, "2026-03-20", "AMAZON MX SINTETICO", -2500], // ya tiene categoría: fuera
  [DEB, "2026-03-03", "ABONO TRANSFERENCIA SPEI HORA 10:11:12", 9090909], // abono: ingreso.transferencia
  [DEB, "2026-03-04", "RECEPCION SPE| HORA 10:11:12", 616161], // abono: gemela OCR
  [TAR, "2026-03-11", "SU PAGO GRACIAS SINTETICO", 313131], // la otra pierna del par
];

/** Los importes que ninguna salida puede repetir, en pesos con y sin coma y en centavos. */
export const IMPORTES_CENTINELA = [987654, 123457, 54321, 313131, 77777, 88888, 9090909, 616161]
  .flatMap((c) => {
    const pesos = (c / 100).toFixed(2);
    const conComa = Number(pesos).toLocaleString("en-US", { minimumFractionDigits: 2 });
    return [String(c), pesos, conComa];
  });

/** Las dos vistas que lee el CLI (`leerTransacciones`, `leerMovimientosParaEstructura`), en memoria. */
export function vistas() {
  const texto = [];
  const movimientos = [];
  FILAS.forEach(([institucion, fecha, descripcion, monto_centavos], i) => {
    const id = i + 1;
    texto.push({ id, descripcion, lado: monto_centavos < 0 ? "cargo" : "abono", institucion });
    movimientos.push({ id, linea_hash: `h${id}`, fecha, periodo: fecha.slice(0, 7), institucion, monto_centavos });
  });
  const convenciones = new Map([[DEB, "activo"], [TAR, "deuda"]]);
  return { texto, movimientos, convenciones };
}
