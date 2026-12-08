// cadena-saldo — ¿cuál de los dos importes de la fila es el SALDO CORRIDO? Lo dice la
// aritmética de la cadena, no la lectura de un monto.
//
// POR QUÉ EXISTE: una cuenta de DÉBITO imprime cada movimiento con dos importes: el importe
// del movimiento y el saldo tras aplicarlo. Cuál es cuál no se distingue por la FORMA
// (`IMPORTE|IMPORTE` es simétrico) y el agente NO PUEDE mirar el monto para decidirlo. Pero
// una columna de saldo corrido cumple, transición a transición, `|saldo[n] − saldo[n-1]| =
// importe[n]`; la otra columna no. Con ~24 transiciones la coincidencia espuria es CERO, así
// que basta CONTAR en cuántas transiciones se cumple cada hipótesis:
//
//   H_A: |imp1[n] − imp1[n-1]| == imp0[n]     (el 2º importe de la fila es el saldo corrido)
//   H_B: |imp0[n] − imp0[n-1]| == imp1[n]     (el 1º lo es)
//
// TRES DESENLACES, no dos:
//   · H_A domina  → el saldo es el 2º importe
//   · H_B domina  → el saldo es el 1º importe
//   · NINGUNA     → la fila probablemente es `retiro | depósito` SIN saldo corrido (formato
//                   estándar de cuenta de cheques). Es un resultado VÁLIDO Y ESPERADO, no un
//                   fallo a rodear: el consumidor PARA Y REPORTA, no fuerza una asignación.
//
// `abs()` sólo compara MAGNITUD (|Δ| contra el importe impreso); NUNCA fija el sentido de un
// movimiento — eso lo prohíbe la convención de signo y no es asunto de este módulo.
//
// FRONTERA: la entrada son centavos ya parseados; la salida son CONTEOS. Cero montos crudos,
// cero descripciones, cero fechas. PURO: sin disco, sin PDF, sin base.

/**
 * Cuenta en cuántas transiciones consecutivas se cumple cada hipótesis de columna-saldo.
 *
 * @param {Array<[number, number]>} filas  filas-movimiento EN ORDEN DE DOCUMENTO; cada una con
 *        sus dos importes en centavos `[imp0, imp1]` (izquierda→derecha, como aparecen).
 * @param {number} [tolerancia=0]  holgura de redondeo en centavos por transición.
 * @returns {{ n_transiciones:number, h_a:number, h_b:number, fallos_a:number[], fallos_b:number[] }}
 *   n_transiciones = filas.length − 1. h_a / h_b = transiciones donde se cumple cada hipótesis.
 *   fallos_a / fallos_b = índices (1-based) de las transiciones donde NO se cumple. Son ÍNDICES,
 *   no valores: leak-safe, y distinguen "22/24 con dos cortes de borde de página" (índices
 *   contiguos o de fin de página) de "11/24 desparramado" (índices dispersos) — que sin
 *   posiciones se verían iguales.
 */
export function contarCadena(filas, tolerancia = 0) {
  if (!Array.isArray(filas)) throw new TypeError("contarCadena: filas debe ser un arreglo");
  for (const f of filas) {
    if (!Array.isArray(f) || f.length !== 2 || !Number.isFinite(f[0]) || !Number.isFinite(f[1])) {
      throw new TypeError("contarCadena: cada fila debe ser un par de importes finitos en centavos");
    }
  }
  const tol = Number.isFinite(tolerancia) ? Math.abs(tolerancia) : 0;
  const n = Math.max(0, filas.length - 1);
  let h_a = 0;
  let h_b = 0;
  const fallos_a = [];
  const fallos_b = [];
  for (let i = 1; i < filas.length; i++) {
    const [a0, a1] = filas[i - 1];
    const [b0, b1] = filas[i];
    // H_A: el 2º importe (índice 1) es el saldo; el 1º (índice 0) de ESTA fila es el movimiento.
    if (Math.abs(Math.abs(b1 - a1) - Math.abs(b0)) <= tol) h_a += 1; else fallos_a.push(i);
    // H_B: el 1º importe (índice 0) es el saldo; el 2º (índice 1) de ESTA fila es el movimiento.
    if (Math.abs(Math.abs(b0 - a0) - Math.abs(b1)) <= tol) h_b += 1; else fallos_b.push(i);
  }
  return { n_transiciones: n, h_a, h_b, fallos_a, fallos_b };
}

/** Umbral por defecto: una hipótesis "domina" si se cumple en ≥80% de las transiciones. Alto a
 *  propósito — con la columna correcta se espera ~100% y con la incorrecta ~0%; el 80% sólo
 *  tolera algún glitch de OCR en una fila suelta, no una coincidencia parcial. */
export const UMBRAL_DOMINANCIA = 0.8;

// Piso de transiciones para arriesgar un veredicto. Con 1 transición no hay cómo separar una
// cadena real de una coincidencia (un solo dato satisface o no, sin señal estadística). Es el
// caso CUENTA CORRIENTE (1 y 0 transiciones): `insuficiente` NO es un fallo, es el resultado
// correcto. Cualquier piso en [2, 18] separa CORRIENTE de CAPTACION (24/18 transiciones); 2 es
// el mínimo fiel a "≥1 transición no basta" — SUBIRLO es tuyo si lo querés más estricto.
export const MIN_TRANSICIONES = 2;

/**
 * Interpreta los conteos en uno de los tres desenlaces. Regla explícita y conservadora: NO se
 * elige la columna "más alta" si ninguna domina — eso sería fabricar un saldo donde no lo hay.
 *
 * @param {{ n_transiciones:number, h_a:number, h_b:number }} conteos
 * @param {number} [umbral=UMBRAL_DOMINANCIA]
 * @param {number} [min=MIN_TRANSICIONES]
 * @returns {{ veredicto:string, ...conteos, frac_a:number|null, frac_b:number|null }}
 *   veredicto ∈ "insuficiente" | "saldo-segundo-importe" | "saldo-primer-importe" | "ninguna" | "ambigua"
 */
export function interpretar(conteos, umbral = UMBRAL_DOMINANCIA, min = MIN_TRANSICIONES) {
  const { n_transiciones: n, h_a, h_b } = conteos;
  if (!Number.isInteger(n) || n < Math.max(1, min)) {
    return { veredicto: "insuficiente", n_transiciones: n, h_a, h_b, frac_a: null, frac_b: null };
  }
  const frac_a = h_a / n;
  const frac_b = h_b / n;
  const domA = frac_a >= umbral;
  const domB = frac_b >= umbral;
  let veredicto;
  if (domA && domB) veredicto = "ambigua";            // simetría degenerada: no se decide al azar
  else if (domA) veredicto = "saldo-segundo-importe"; // H_A → el 2º importe es el saldo corrido
  else if (domB) veredicto = "saldo-primer-importe";  // H_B → el 1º lo es
  else veredicto = "ninguna";                          // ni una ni otra: probable retiro|depósito
  return { veredicto, n_transiciones: n, h_a, h_b, frac_a, frac_b };
}
