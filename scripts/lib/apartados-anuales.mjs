// D-R3: anual en gasto_fijo; no agrega recurrencia ni cambia el avance de las metas.
// Una meta efímera sólo traduce importe + próximo mes a la aportación del juez existente.
import { progresoDeHorizonte } from "./progreso-horizonte.mjs";
import { celda } from "./pagos-contrato.mjs";
import { diaDePago } from "./cortes-de-pago.mjs";
import { diasEnMes, proximoDiaDelMes } from "./tarjetas.mjs";

/** Fecha de ocurrencia, distinta de la reserva mensual. Sin día o mes, no inventa. */
export function fechaDeGastoFijo(g, hoy) {
  const d = diaDePago(g?.dia_pago);
  if (d == null) return null;
  if (g.periodicidad == null || g.periodicidad === "mensual") return proximoDiaDelMes(d, hoy);
  if (g.periodicidad !== "anual" || !Number.isInteger(g.mes_de_pago) || g.mes_de_pago < 1 || g.mes_de_pago > 12) return null;
  const mes = g.mes_de_pago;
  let anio = Number(hoy.slice(0, 4));
  const formar = () => `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, diasEnMes(anio, mes))).padStart(2, "0")}`;
  if (formar() < hoy) anio++;
  return formar();
}

/** Próximo mes anual, incluido éste. No interpreta si el pago ya se hizo. */
export function mesDeGastoAnual(g, hoy) {
  if (!Number.isInteger(g.mes_de_pago) || g.mes_de_pago < 1 || g.mes_de_pago > 12) return null;
  const m = g.mes_de_pago;
  const a = Number(hoy.slice(0, 4)) + (m < Number(hoy.slice(5, 7)) ? 1 : 0);
  return `${a}-${String(m).padStart(2, "0")}`;
}

export function apartadosAnuales({ gastosFijos = [], hoy }) {
  return gastosFijos.filter((g) => g.periodicidad === "anual").map((g) => {
    const plazo = mesDeGastoAnual(g, hoy);
    const x = progresoDeHorizonte({ hoy, metas: [{
      etiqueta: g.etiqueta, target_centavos: g.monto_centavos, deadline: plazo, estado: "activa",
    }] })[0];
    const aportacion = plazo ? x.aportacion : celda({ estado: "sin-dato", motivo: "gasto-anual-sin-mes",
      glosa: "El gasto anual no declara su mes de pago: no hay apartado mensual que calcular.", centavos: null });
    return { ...x, entidad: "gasto_fijo", aportacion, supuesto: "Reserva mensual del importe anual declarado, sin ahorro acumulado registrado: la misma brecha y redondeo que una meta. Cuenta el mes actual y el de pago." };
  });
}
