// D-R2 enmienda D-F: calendario declarado, sin inferir días hábiles ni elegir un ingreso.
// PURO. La falta de un calendario único conserva la quincena anterior y se dice.
import { calendarioDePago } from "./perfil-laboral.mjs";
import { diasEnMes } from "./tarjetas.mjs";

export const MOTIVOS_DE_VENTANA = Object.freeze({
  "ingreso-sin-calendario": "No hay días de pago completos declarados: se conserva la quincena de calendario.",
  "ingresos-con-calendarios-distintos": "Los ingresos tienen calendarios distintos: falta elegir el calendario del gasto; se conserva la quincena de calendario.",
});

const dos = (n) => String(n).padStart(2, "0");
const fecha = (d) => `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
const anterior = (f) => fecha(new Date(Date.parse(`${f}T00:00:00Z`) - 86400000));

/** [último cobro, próximo cobro). No se traslada un día por sábado, domingo o feriado. */
export function ventanaDePagos({ ingresos = [], hoy }) {
  const mes = hoy.slice(0, 7);
  const dia = Number(hoy.slice(8, 10));
  const anio = Number(mes.slice(0, 4));
  const numeroMes = Number(mes.slice(5, 7));
  const calendarios = ingresos.map(calendarioDePago);
  const valido = (c) => c.ok && c.dias.every((d) => d >= 1 && d <= 31) && new Set(c.dias).size === c.dias.length;
  const claves = new Set(calendarios.filter(valido).map((c) => [...c.dias].sort((a, b) => a - b).join(",")));
  const motivo = !calendarios.length || !calendarios.every(valido) ? "ingreso-sin-calendario"
    : claves.size !== 1 ? "ingresos-con-calendarios-distintos" : null;
  if (motivo) {
    const desde = `${mes}-${dia <= 15 ? "01" : "16"}`;
    const hasta = `${mes}-${dos(dia <= 15 ? 15 : diasEnMes(anio, numeroMes))}`;
    return { origen: "calendario", motivo, desde, hasta, proximo_pago: null, pagos_por_mes: 2 };
  }
  const dias = calendarios[0].dias;
  const fechas = [];
  for (const k of [-1, 0, 1]) {
    const base = new Date(Date.UTC(anio, numeroMes - 1 + k, 1));
    const a = base.getUTCFullYear(), m = base.getUTCMonth() + 1;
    for (const d of dias) fechas.push(`${a}-${dos(m)}-${dos(Math.min(d, diasEnMes(a, m)))}`);
  }
  const ordenadas = [...new Set(fechas)].sort();
  const desde = ordenadas.findLast((f) => f <= hoy);
  const proximo = ordenadas.find((f) => f > hoy);
  return { origen: "pagos", motivo: null, desde, hasta: anterior(proximo), proximo_pago: proximo, pagos_por_mes: dias.length };
}
