// boda-carga — del CSV de la boda (PROVEEDOR O SERVICIO, RESTANTE, OBSERVACIONES)
// a filas cargables en `boda_pago`.
//
// OBSERVACIONES trae CUÁNDO se paga, en plazos relativos al día del evento:
// "1 semana antes", "3 días antes", "el día del evento". `plazoAFecha` los convierte
// a fecha ISO. Lo que no parsea NO se descarta ni se inventa: cae al DÍA DEL EVENTO
// (default conservador — el error caro es creer que hay más mes del que hay) y queda
// marcado `sin-parsear` para que el default no se disfrace de dato (POBLADO ≠ REAL).
//
// Funciones puras, sin I/O. Fixtures de test SINTÉTICAS. Los resúmenes que produce
// son leak-safe (conteos y reglas); los centavos sólo viajan al caller, que decide
// si los muestra (`--montos`).

import { parseAmountToCentavos } from "./ingesta.mjs";
import { encabezadoEsSeguro } from "./boda-inspeccion.mjs";

const NUM_PALABRA = new Map(Object.entries({
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15,
}));

function normalizar(s) {
  // U+0300–U+036F = diacríticos combinantes (escapado: nada de chars invisibles en un regex)
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function restarDias(isoFecha, dias) {
  const d = new Date(`${isoFecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Convierte un plazo relativo en texto a fecha ISO, anclado a la fecha del evento.
 * @returns {{fecha:string, regla:string}} regla='sin-parsear' ⇒ fecha = día del evento (default declarado)
 */
export function plazoAFecha(observacion, fechaEvento) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fechaEvento ?? ""))) {
    throw new Error(`plazoAFecha: fechaEvento inválida: ${fechaEvento}`);
  }
  const obs = normalizar(observacion);

  // "el dia", "mismo dia", "dia del evento", "dia de la boda", "ese dia"
  if (/(^|\b)(el|mismo|ese)\s+dia\b/.test(obs) || /\bdia (del evento|de la boda)\b/.test(obs)) {
    return { fecha: fechaEvento, regla: "dia-evento" };
  }

  // "N dias/semanas/meses antes" — N en cifra o en palabra
  const m = /(\d+|[a-z]+)\s+(dia|dias|semana|semanas|mes|meses)\s+antes\b/.exec(obs);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUM_PALABRA.get(m[1]);
    if (Number.isInteger(n) && n > 0 && n <= 365) {
      const unidad = m[2];
      if (unidad.startsWith("dia")) return { fecha: restarDias(fechaEvento, n), regla: "dias-antes" };
      if (unidad.startsWith("semana")) return { fecha: restarDias(fechaEvento, n * 7), regla: "semanas-antes" };
      return { fecha: restarDias(fechaEvento, n * 30), regla: "meses-antes" };
    }
  }

  return { fecha: fechaEvento, regla: "sin-parsear" };
}

/** Busca el índice de columna cuyo encabezado CONTIENE la palabra clave (sin acentos, sin caso). */
function buscarColumna(cabecera, clave) {
  const k = normalizar(clave);
  for (let i = 0; i < cabecera.length; i++) if (normalizar(cabecera[i]).includes(k)) return i;
  return -1;
}

/** Monto del Sheet → centavos. Tolera "$" y espacios; delega el resto a parseAmountToCentavos. */
export function restanteACentavos(raw) {
  return parseAmountToCentavos(String(raw ?? "").replace(/[$\s]/g, ""));
}

/**
 * Implements: SPEC-ux-arreglos§B1 — pistas DERIVABLES cuando los encabezados no aparecen.
 * El error `encabezados-no-encontrados` era correcto pero MUDO: El titular tardó 3 intentos en
 * descubrir que había exportado la PESTAÑA equivocada del Sheet (Google exporta la ACTIVA).
 *
 * Produce, en este orden y solo cuando aplican, pistas LEAK-SAFE (números de fila, conteos
 * de columna, y etiquetas que pasan encabezadoEsSeguro — jamás el contenido de una celda):
 *   (a) pestaña equivocada: la fila 1 vacía o solo comas.
 *   (b) conteo de columnas de la fila 1.
 *   (c) títulos fuera de la fila 1: alguna fila 2–10 con AMBAS claves (solo el número).
 *   (d) qué sí se vio en la fila 1: etiquetas seguras tal cual; el resto «enmascarado».
 *   (e) el paso profundo: --inspeccionar (las pistas no lo reemplazan, lo enlazan).
 *
 * @param {string[][]} registros
 * @returns {string[]}
 */
export function diagnosticarEncabezados(registros) {
  const pistas = [];
  if (!Array.isArray(registros) || registros.length === 0) return pistas;
  const fila1 = registros[0] || [];

  // (a) pestaña equivocada — la fila real de los 3 intentos
  const fila1Vacia = fila1.length === 0 || fila1.every((c) => String(c ?? "").trim() === "");
  if (fila1Vacia) {
    pistas.push("la fila 1 viene vacía — ¿exportaste la pestaña correcta? Google exporta la pestaña ACTIVA, no la primera");
  }

  // (b) conteo de columnas (leak-safe: es un número)
  pistas.push(`la fila 1 tiene ${fila1.length} columna(s); se esperaban encabezados que contengan PROVEEDOR y RESTANTE (por nombre, no por posición)`);

  // (c) títulos fuera de la fila 1: escanear filas 2–10; AMBAS claves en la MISMA fila
  // (una coincidencia a medias —solo una clave— es una pista falsa: se exige el par).
  const fin = Math.min(registros.length, 10);
  for (let k = 1; k < fin; k++) {
    const fila = registros[k] || [];
    if (buscarColumna(fila, "proveedor") >= 0 && buscarColumna(fila, "restante") >= 0) {
      pistas.push(`PROVEEDOR y RESTANTE aparecen en la fila ${k + 1} — los títulos deben estar en la FILA 1 (¿hay filas de adorno antes de la tabla?)`);
      break;
    }
  }

  // (d) qué sí se vio en la fila 1 — SOLO por encabezadoEsSeguro; lo demás «enmascarado»
  const vistos = fila1.map((c) => (encabezadoEsSeguro(c) ? String(c).trim() : "«enmascarado»"));
  pistas.push(`en la fila 1 se vio: ${vistos.join(", ")}`);

  // (e) el paso profundo (siempre): las pistas enlazan a --inspeccionar, no lo reemplazan
  pistas.push("para ver formas y conteos: node scripts/boda.mjs --inspeccionar --file <ruta>");

  return pistas;
}

/**
 * Prepara la carga completa desde registros parseados (parseCsv), header incluido.
 *
 * GUARD DE ENCABEZADOS: si no encuentra las columnas PROVEEDOR y RESTANTE por nombre,
 * RECHAZA (`ok:false`). Adivinar por posición cargaría cualquier CSV que pase cerca —
 * fail-closed, como el resto de las ingestas.
 *
 * @param {string[][]} registros
 * @param {{fechaEvento:string, hoy:string}} opts
 * @returns {{ok:false, error:string, pistas?:string[]} | {ok:true, filas:Array, resumen:Object}}
 */
export function prepararCarga(registros, { fechaEvento, hoy }) {
  if (!Array.isArray(registros) || registros.length < 2) {
    return { ok: false, error: "csv-vacio: se esperaba encabezado + al menos 1 fila" };
  }
  const [cab, ...datos] = registros;
  const iProv = buscarColumna(cab, "proveedor");
  const iRest = buscarColumna(cab, "restante");
  const iObs = buscarColumna(cab, "observacion");
  if (iProv < 0 || iRest < 0) {
    // El string `error` queda EXACTAMENTE igual (contrato con boda.mjs y el fail-closed de
    // ops/actualizar-boda.sh). Las pistas se AGREGAN; el exit code no cambia.
    return { ok: false, error: "encabezados-no-encontrados: se esperaba PROVEEDOR… y RESTANTE (por nombre, no por posición)", pistas: diagnosticarEncabezados(registros) };
  }

  const filas = [];
  const rechazadas = [];
  const filasTotal = []; // filas de TOTAL del Sheet: se EXCLUYEN de la carga y se usan de cuadre
  const porRegla = {};
  let vencidas = 0;
  let totalCentavos = 0;

  for (let f = 0; f < datos.length; f++) {
    const r = datos[f];
    const proveedor = String(r[iProv] ?? "").trim();
    const esVacia = r.every((c) => String(c ?? "").trim() === "");
    if (esVacia) continue; // separadores del Sheet: se saltan, no se cuentan
    const centavos = restanteACentavos(r[iRest]);
    // GUARD FILA-TOTAL: una fila de suma del Sheet cargada como proveedor cuenta la boda
    // DOBLE — pasó de verdad el 2026-08-10 (la fila era el 50% exacto de la suma y el
    // monto sugerido del préstamo salió inflado ~2×). Se excluye SIEMPRE y se usa como
    // CUADRE: suma de filas vs total declarado, y si difieren, se dice.
    if (/\b(sub)?total(es)?\b|\bsuma\b/i.test(proveedor)) {
      filasTotal.push({ fila: f + 2, centavos });
      continue;
    }
    if (proveedor === "" || centavos === null) {
      rechazadas.push({ fila: f + 2, motivo: proveedor === "" ? "sin-proveedor" : "restante-no-numerico" });
      continue;
    }
    const obs = iObs >= 0 ? String(r[iObs] ?? "").trim() : "";
    const { fecha, regla } = plazoAFecha(obs, fechaEvento);
    porRegla[regla] = (porRegla[regla] || 0) + 1;
    if (fecha < hoy) vencidas++;
    totalCentavos += centavos;
    filas.push({ proveedor, restante_centavos: centavos, observacion: obs || null, fecha_estimada: fecha, regla_fecha: regla });
  }

  // CUADRE contra la fila TOTAL del Sheet (si existe): la suma de TODAS las filas
  // cargables —incluidas las de restante 0, que suman 0— debe igualar el total declarado.
  // La diferencia se reporta en % (leak-safe); los centavos van para el caller.
  let cuadre = null;
  if (filasTotal.length === 1 && Number.isInteger(filasTotal[0].centavos)) {
    const declarado = filasTotal[0].centavos;
    const diferencia = declarado - totalCentavos;
    cuadre = {
      fila: filasTotal[0].fila,
      cuadra: diferencia === 0,
      diferenciaPct: declarado > 0 ? Math.round(Math.abs(diferencia) / declarado * 1000) / 10 : null,
      declaradoCentavos: declarado,
    };
  }

  return {
    ok: true,
    filas,
    resumen: {
      total: filas.length,
      rechazadas, // números de fila y motivo — sin valores
      filasTotalExcluidas: filasTotal.length,
      cuadre,
      porRegla,
      sinParsear: porRegla["sin-parsear"] || 0,
      vencidas, // fecha estimada ya pasada: atrasado, o pagado y el Sheet no se actualizó
      totalCentavos, // sólo lo muestra el caller con --montos
    },
  };
}
