// deudas-saldadas — el avance de la deuda contado en cuentas saldadas y en lo pagado de la siguiente.
//
// NO ORDENA NI DECIDE POLÍTICA: el orden de pago es `ordenPayoff` (avalancha) y llega ya hecho; este
// módulo sólo CUENTA sobre él. Una deuda cuenta como SALDADA cuando hoy no debe nada (`sin-saldo`,
// jamás `saldo-a-favor`: «te deben» es otro hecho) Y alguna foto guardada de la deuda (la única
// historia por cuenta que tiene el libro, y la única que cubre los préstamos) la mostró con saldo.
// Una tarjeta que nunca se usó no tiene esa foto: no es avance y no se cuenta.
// LO PAGADO de la siguiente es contra el saldo MÁS ALTO visto en esas fotos (o el de hoy, si es
// mayor); sin foto con saldo no hay porcentaje y se dice, jamás 0 %.
//
// Función pura, sin I/O. LEAK-SAFE hacia afuera: el porcentaje es el único número derivado de montos.

import { normalizarEtiqueta } from "./identidad-entidad.mjs";

export const MOTIVOS_DE_AVANCE = Object.freeze({
  "sin-historial": "todavía no hay una foto guardada de esta deuda con saldo, así que no hay contra qué medir lo pagado",
  "sin-saldo": "el saldo de esta deuda no se conoce",
});

const clave = (tipo, etiqueta) => `${tipo}|${normalizarEtiqueta(etiqueta)}`;

/**
 * @param {object} p
 * @param {{etiqueta:string, tipo:string, motivo:string}[]} p.excluidas  las deudas fuera del orden (`ordenPayoff`)
 * @param {{entidad:string, etiqueta:string, saldo:{centavos:number|null}}[]} p.filas  el orden de pago, la primera es la siguiente
 * @param {{tipo:string, etiqueta:string, saldo_centavos:number|null}[]} p.historial  los renglones de `snapshot_deuda_hito`
 */
export function progresoDeDeudas({ excluidas = [], filas = [], historial = [] } = {}) {
  const mayor = new Map();
  for (const h of historial) {
    if (!Number.isInteger(h?.saldo_centavos) || h.saldo_centavos <= 0) continue;
    const k = clave(h.tipo, h.etiqueta);
    mayor.set(k, Math.max(mayor.get(k) ?? 0, h.saldo_centavos));
  }
  const saldadas = excluidas
    .filter((x) => x.motivo === "sin-saldo" && mayor.has(clave(x.tipo, x.etiqueta)))
    .map((x) => ({ etiqueta: x.etiqueta, tipo: x.tipo }));

  const f = filas[0] ?? null;
  let siguiente = null;
  if (f) {
    const hoy = f.saldo?.centavos;
    const visto = mayor.get(clave(f.entidad, f.etiqueta));
    if (!Number.isInteger(hoy)) siguiente = { etiqueta: f.etiqueta, tipo: f.entidad, pagado_pct: null, motivo: "sin-saldo" };
    else if (visto === undefined) siguiente = { etiqueta: f.etiqueta, tipo: f.entidad, pagado_pct: null, motivo: "sin-historial" };
    else {
      const techo = Math.max(visto, hoy);
      siguiente = { etiqueta: f.etiqueta, tipo: f.entidad, pagado_pct: Math.round(((techo - hoy) / techo) * 100), motivo: null };
    }
  }
  return { n_saldadas: saldadas.length, saldadas, n_quedan: filas.length, siguiente };
}
