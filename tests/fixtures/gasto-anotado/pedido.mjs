// Todo inventado. Sobre el hogar de `saldo-hoy/sembrar.mjs`: «Beta sint» no tiene corte ni export,
// así que una compra del mes en curso cuenta en el seguimiento provisional.
export const pedidoSinteticoGasto = (extra = {}) => ({ medio: 'tarjeta|Beta sint', fecha: '2026-10-04', importe: '320.00',
  moneda: 'MXN', concepto: 'Librería sintética', categoria: '', sustituye: '', ...extra });
