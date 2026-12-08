// fecha-local — el «hoy» del capitán es el de SU calendario, no el de Greenwich. PURA.
//
// POR QUÉ EXISTE (recibo 0309). `new Date().toISOString().slice(0, 10)` es el día en UTC: en la
// Ciudad de México (UTC−6) da MAÑANA desde las 18:00 hasta la medianoche. Con eso el tablero decía
// «hoy» al día siguiente, la agenda marcaba «hoy» un pago que vence mañana y la quincena cambiaba
// antes de tiempo. Había 44 sitios calculándolo por su cuenta; ahora hay UNO.
//
// LA REGLA. Toda FECHA DEL CALENDARIO del capitán («hoy», «este mes», el día de un acto que él
// fecha) sale de acá, en la hora LOCAL de la máquina (la Mac del capitán). Toda MARCA DE TIEMPO
// interna (un registro, una huella, un orden) sigue en UTC con su `Z`: ésa no se le lee al capitán
// como día, y cambiarla rompería el orden y la comparación entre archivos.
// `fecha-local.test.mjs` niega `new Date().toISOString().slice(0, 10|7)` fuera de este archivo.

const dos = (n) => String(n).padStart(2, "0");

/**
 * El día del calendario LOCAL de `ahora`, `YYYY-MM-DD`. AUTOCONTENIDA a propósito: la página del
 * checklist la incrusta tal cual en su `<script>` (`hoyLocal.toString()`), así que no puede mirar
 * nada de fuera de su cuerpo.
 */
export function hoyLocal(ahora = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`;
}

/** El mes del calendario LOCAL de `ahora`, `YYYY-MM`. */
export function mesLocal(ahora = new Date()) {
  return hoyLocal(ahora).slice(0, 7);
}

/**
 * Una marca de tiempo (ISO con huso, o `Date`) en la hora LOCAL, `YYYY-MM-DD HH:MM`, para
 * MOSTRÁRSELA al capitán. Lo ilegible es `?` (jamás una hora inventada).
 */
export function horaLocal(instante) {
  const d = instante instanceof Date ? instante : typeof instante === "string" ? new Date(instante) : null;
  if (d === null || Number.isNaN(d.valueOf())) return "?";
  return `${hoyLocal(d)} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
