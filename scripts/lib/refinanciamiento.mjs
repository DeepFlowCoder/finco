// refinanciamiento — dar de alta una deuda NUEVA que liquida otras (recibo 0402;
// SPEC-onboarding§refinanciamiento, SPEC-finanzas§pago-hecho-6).
//
// NO ES UN MOTOR NUEVO: es la composición de dos puertas que ya existen, sobre el MISMO modelo de
// observación y resolución de I5/I6.
//   · EL PRÉSTAMO NUEVO es un alta de la ficha (`registro.simular`, `set-prestamo`): cada dato es tu
//     respuesta (`declarado`) —o, si lo tecleas del contrato, el contrato con su fecha— y su estado de
//     cuenta lo confirma después por la puerta de siempre (`set-prestamo --fuente estado-de-cuenta
//     --fecha`, `documentos leer`). Nada de acá lo certifica.
//   · CADA TARJETA LIQUIDADA es una marca de «ya lo pagué» con `traspaso_de` = el préstamo (migración
//     0051): baja su deuda y su corte, NO sale de lo disponible (no es gasto ni salió de la caja) y el
//     estado de cuenta de la tarjeta la confirma con la regla de casado de siempre; la REGLA DE LA RESTA
//     impide contarla dos veces cuando ese estado ya la trae. La deuda no desaparece: se muda al
//     préstamo, que el modelo ya cuenta.
//
// Acá viven sólo las reglas PROPIAS del acto: cuánto se liquidó de cada tarjeta contra el monto del
// préstamo (jamás más), qué marcas lo dicen, cómo se agrupan para mirarlas y el antes/después que la
// pantalla enseña. PURO: sin `fs`, sin libro, sin reloj (`hoy` entra).
//
// LEAK-SAFE: devuelve centavos para la pantalla del capitán; lo que una CLI o un recibo dice son
// etiquetas, conteos y categorías.

import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";
import { deudaPorCuentaTrasPagos } from "./tablero-hogar-modelo.mjs";

const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const mismo = (a, b) => normalizarEtiqueta(a) === normalizarEtiqueta(b);

/** Las negativas propias del acto, con su glosa en «tú». Las del alta del préstamo son las de la ficha. */
export const GLOSAS_DE_REFINANCIAMIENTO = Object.freeze({
  "sin-tarjetas": "elige al menos una tarjeta que el préstamo liquidó",
  "tarjeta-desconocida": "esa tarjeta no está viva en tu registro",
  "tarjeta-repetida": "cada tarjeta va una sola vez: suma lo que el préstamo le pagó",
  "monto-de-tarjeta-invalido": "lo que el préstamo le pagó a cada tarjeta va en pesos y mayor que cero",
  "liquidado-excede-prestamo": "lo que pagaste a las tarjetas suma más que el préstamo: ese dinero no salió de él",
  "monto-del-prestamo-requerido": "falta cuánto te prestaron: sin eso no se sabe de dónde salió lo que pagaste",
  "fecha-del-traspaso-requerida": "falta el día en que el préstamo pagó las tarjetas",
  "fecha-del-traspaso-invalida": "el día del traspaso va como AAAA-MM-DD",
  "fecha-del-traspaso-futura": "un traspaso es un hecho: no se registra con fecha posterior a hoy",
  "mensualidad-pide-contrato": "la mensualidad se toma del contrato: pon la fecha del contrato o déjala vacía (el plan la calcula)",
  "acreedor-requerido": "falta quién te prestó (la carpeta donde llegarán sus estados de cuenta)",
  "dia-de-pago-requerido": "falta el día del mes en que pagas el préstamo: sin él no entra a tu calendario",
  "prestamo-no-esta": "ese préstamo ya no está vivo en tu registro",
  "nada-que-deshacer": "ese préstamo no liquidó ninguna tarjeta que siga marcada",
  "refinanciamiento-incompleto": "el préstamo quedó dado de alta pero no todas las tarjetas se marcaron: deshazlo y vuelve a registrarlo",
});

/** La glosa de una categoría del acto (o la categoría misma si no es propia: la pone quien la recibe). */
export const glosaDeRefinanciamiento = (cat) => GLOSAS_DE_REFINANCIAMIENTO[cat] ?? null;

/**
 * LAS LIQUIDACIONES, juzgadas. `tarjetas` = [{etiqueta, monto: texto en pesos}] (lo tecleado);
 * `vivas` = las tarjetas activas del modelo; `prestamoCentavos` = el monto del préstamo ya convertido
 * (o null). Devuelve las liquidaciones con la etiqueta CANÓNICA y sus centavos, o los errores. La suma
 * NO puede pasar del préstamo; lo que sobra (comisiones, seguro o efectivo que te quedó) se dice como
 * `resto_centavos` y no se cuenta como ingreso ni como gasto.
 */
export function juzgarLiquidaciones({ tarjetas = [], vivas = [], prestamoCentavos = null, fecha = null, hoy } = {}) {
  const errores = [];
  const niega = (c) => { if (!errores.includes(c)) errores.push(c); };
  if (fecha == null || String(fecha).trim() === "") niega("fecha-del-traspaso-requerida");
  else if (!RE_FECHA.test(String(fecha))) niega("fecha-del-traspaso-invalida");
  else if (hoy && String(fecha) > hoy) niega("fecha-del-traspaso-futura");
  const elegidas = tarjetas.filter((t) => String(t?.etiqueta ?? "").trim() !== "");
  if (!elegidas.length) niega("sin-tarjetas");
  const liquidaciones = [];
  for (const t of elegidas) {
    const viva = vivas.find((v) => mismo(v.etiqueta, t.etiqueta));
    if (!viva) { niega("tarjeta-desconocida"); continue; }
    if (liquidaciones.some((l) => mismo(l.etiqueta, viva.etiqueta))) { niega("tarjeta-repetida"); continue; }
    const c = parseAmountToCentavos(String(t.monto ?? "").trim().replace(/^\$/, "").replace(/\s+/g, ""));
    if (!Number.isInteger(c) || c <= 0) { niega("monto-de-tarjeta-invalido"); continue; }
    liquidaciones.push({ etiqueta: viva.etiqueta, centavos: c });
  }
  if (!Number.isInteger(prestamoCentavos) || prestamoCentavos <= 0) niega("monto-del-prestamo-requerido");
  const liquidado = liquidaciones.reduce((a, l) => a + l.centavos, 0);
  if (Number.isInteger(prestamoCentavos) && liquidado > prestamoCentavos) niega("liquidado-excede-prestamo");
  if (errores.length) return { ok: false, errores };
  return { ok: true, liquidaciones, liquidado_centavos: liquidado, resto_centavos: prestamoCentavos - liquidado };
}

/**
 * LAS MARCAS de un refinanciamiento, como las guardará `marcar-pago --traspaso-de` (para simular en
 * memoria). Ids negativos: no chocan con ninguna marca del libro.
 */
export function marcasDeTraspaso({ prestamo, fecha, liquidaciones = [], hoy }) {
  return liquidaciones.map((l, i) => ({
    id: -(i + 1), entidad: "tarjeta", etiqueta: l.etiqueta, fecha, centavos: l.centavos, tipo: "otro", fuente: "declarado",
    declarado_en: hoy, retirado_en: null, retiro_motivo: null, traspaso_de: prestamo,
  }));
}

/**
 * LOS REFINANCIAMIENTOS que el modelo ya tiene, agrupados por el préstamo que liquidó (las marcas VIVAS
 * con `traspaso_de`). Cada tarjeta dice su estado y su efecto con las palabras de «ya lo pagué»: lo que
 * la deriva es `pago-hecho.mjs`, acá sólo se agrupa. `vivo` dice si el préstamo sigue en el modelo.
 */
export function refinanciamientosDelModelo(modelo) {
  const grupos = new Map();
  for (const p of modelo?.pagos_hechos ?? []) {
    if (p.traspaso_de == null || p.retirado_en != null) continue;
    const k = normalizarEtiqueta(p.traspaso_de);
    if (!grupos.has(k)) grupos.set(k, { prestamo: p.traspaso_de, fechas: [], tarjetas: [] });
    const g = grupos.get(k);
    if (!g.fechas.includes(p.fecha)) g.fechas.push(p.fecha);
    g.tarjetas.push({
      id: p.id, etiqueta: p.etiqueta, fecha: p.fecha, centavos: p.monto?.centavos ?? null,
      estado: p.estado, por: p.por ?? null, glosa: p.glosa, efecto: p.efecto, efecto_motivo: p.efecto_motivo ?? null,
    });
  }
  return [...grupos.values()].map((g) => {
    const pr = (modelo?.prestamos ?? []).find((x) => mismo(x.etiqueta, g.prestamo)) ?? null;
    return {
      ...g, fechas: g.fechas.sort(), vivo: pr != null,
      liquidado_centavos: g.tarjetas.reduce((a, t) => a + (t.centavos ?? 0), 0),
      prestamo_centavos: pr?.total?.centavos ?? null,
      mensualidad_centavos: pr?.mensualidad?.centavos ?? null,
      confirmadas: g.tarjetas.filter((t) => t.estado === "confirmado" && t.por === "estado-de-cuenta").length,
    };
  }).sort((a, b) => a.prestamo.localeCompare(b.prestamo));
}

/** Lo que el modelo dice de la deuda de una cuenta (tras los pagos marcados), o null. */
function deudaDe(tras, entidad, etiqueta) {
  return tras.cuentas.find((c) => c.entidad === entidad && mismo(c.etiqueta, etiqueta))?.saldo?.centavos ?? null;
}

/** La suma de las deudas de una clase, o null si a alguna le falta número (un hueco no es cero). */
function sumaDe(tras, entidad) {
  const cs = tras.cuentas.filter((c) => c.entidad === entidad);
  if (cs.some((c) => !Number.isInteger(c.saldo?.centavos))) return null;
  return cs.reduce((a, c) => a + c.saldo.centavos, 0);
}

/**
 * LA FOTO del cambio, leída de UN `ModeloPagos` (antes o después): la deuda de cada tarjeta liquidada,
 * la del préstamo y su mensualidad y su próximo vencimiento, las sumas por clase, lo exigido del mes y
 * lo que queda de lo disponible. COMPONE el modelo —`deudaPorCuentaTrasPagos`, el veredicto, los
 * cortes—, no recalcula nada: el plan y el tablero dicen lo mismo.
 */
export function fotoDelCambio(modelo, { prestamo, tarjetas = [] } = {}) {
  const tras = deudaPorCuentaTrasPagos(modelo);
  const tarjetasT = sumaDe(tras, "tarjeta");
  const prestamosT = sumaDe(tras, "prestamo");
  const pr = (modelo?.prestamos ?? []).find((x) => mismo(x.etiqueta, prestamo)) ?? null;
  const vencimiento = (modelo?.veredicto?.meses ?? []).flatMap((m) => m.cortes)
    .filter((c) => c.entidad === "prestamo" && mismo(c.etiqueta, prestamo))
    .map((c) => c.fecha).sort()[0] ?? null;
  const v = modelo?.veredicto ?? {};
  return {
    tarjetas: tarjetas.map((etq) => ({ etiqueta: etq, deuda_centavos: deudaDe(tras, "tarjeta", etq) })),
    prestamo: pr == null ? null : {
      etiqueta: pr.etiqueta, deuda_centavos: deudaDe(tras, "prestamo", pr.etiqueta),
      mensualidad_centavos: pr.mensualidad?.centavos ?? null, mensualidad_motivo: pr.mensualidad?.motivo ?? null,
      proximo_vencimiento: vencimiento, sin_fecha: pr.sin_fecha === true,
    },
    deuda_tarjetas_centavos: tarjetasT,
    deuda_prestamos_centavos: prestamosT,
    deuda_total_centavos: tarjetasT == null || prestamosT == null ? null : tarjetasT + prestamosT,
    exigido_mes_centavos: v.exigido?.centavos ?? null,
    queda_mes_centavos: v.queda?.centavos ?? null,
    pagado_mes_centavos: v.pagado?.centavos ?? null,
  };
}
