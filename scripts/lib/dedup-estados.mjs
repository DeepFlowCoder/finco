// dedup-estados — dedup en CASCADA, nivel 2 (difuso). Lógica PURA (SPEC-F2§B2 + §B2-DESFASE).
//
// El nivel 1 (sha exacto del archivo tal cual fue depositado, con rechazo [estado-ya-ingerido]
// y UNIQUE de linea_hash) YA existe en el ledger y NO se toca. Este es el nivel 2, que caza lo
// que el hash exacto no ve: la re-descarga `2026-07-19 (2).pdf` — mismo mes, OTRO sha, mismas
// filas. El hash exacto la deja pasar; el traslape difuso la frena.
//
// ── §B2-DESFASE (enmienda 2026-09-19) — LA LLAVE SE DESFASABA EN DÍAS ────────────────────
// La llave era `(fecha exacta, monto)`, y eso la rompía: el export del banco fecha por
// OPERACIÓN y el estado imprime la fecha de APLICACIÓN, así que el MISMO movimiento viene
// fechado con días de diferencia cuando la operación cruza un cierre de día hábil. No es un
// dedazo — es que las dos fuentes usan bases de fecha distintas. MEDIDO sobre esta forma con
// la llave vieja: DOS filas corridas de 16 bastan para tirar el traslape a 14/16 = 0.875, o
// sea por DEBAJO del umbral ⇒ `variante-detectada` ⇒ el MISMO mes entra por segunda vez, con
// exit 0. Es el peor modo de fallo del sistema.
//
// EL CANJE, explícito (ensanchar sin estrechar convierte el problema en ruido — lección ya
// pagada DOS VECES, la Q3 de §B6: «un match por monto+fecha sin unicidad es ruido»):
//   ENSANCHA  la fecha: ±TOLERANCIA_DIAS_DUP días, y SÓLO la fecha.
//   ESTRECHA  (1) el MONTO tiene que ser idéntico al centavo — el ensanche es de UNA dimensión;
//             (2) el carril ensanchado exige UNICIDAD MUTUA: una fila casa de cerca sólo si
//                 tiene UNA contraparte y esa contraparte no la disputa ninguna otra fila. Todo
//                 lo demás es INDETERMINADO, jamás una contraparte plausible elegida en silencio;
//             (3) el traslape deja de ser un PUNTO y pasa a ser una BANDA [ratioMin, ratioMax],
//                 y una banda que CRUZA el umbral **rechaza** (`traslape-indeterminado`). Antes,
//                 todo lo que quedaba bajo el umbral procedía.
// Consecuencia por ÁLGEBRA (no por calibración): el carril exacto se conserva entero ⇒
// `ratioMin >= traslape_viejo` ⇒ **lo que la regla vieja frenaba, la nueva no lo suelta**, y el
// conjunto que puede entrar en silencio sólo ENCOGE. Un test lo afirma sobre casos generados.
//
// TRASLAPE EXACTO = |intersección MULTICONJUNTO de (fecha, monto_centavos)| / filas_del_NUEVO.
// Multiconjunto a propósito: dos cargos idénticos el mismo día cuentan como dos coincidencias,
// no una. Se divide por las filas del NUEVO: si el nuevo está enteramente contenido en algo ya
// ingerido, traslape = 1.0 aunque el viejo traiga filas de más.
//
// LEAK-SAFE: sólo cuenta filas y compara claves internas; nunca devuelve ni imprime (fecha,
// monto). El CLI reporta conteos y shas truncados — jamás un valor.

// Umbral de rechazo. Fail-closed y SIN override en F2: el caso legítimo de reemplazo se maneja
// por sha (borrar el duplicado en disco / re-ingerir), no aflojando este número.
export const UMBRAL_DUP = 0.9;

// Ventana de fecha del carril CERCANO, en días. NO es «cuánto puede diferir una fecha y seguir
// siendo el mismo movimiento»: es «hasta dónde se mira antes de dejar de considerar candidato».
// Sale del MECANISMO, no del tamaño de la muestra: el desfase medido es de 2 días (operación vs
// aplicación) y un cierre anterior a un fin de semana empuja la aplicación al lunes (3) o al
// martes si el lunes es feriado (4).
//
// LA DIRECCIÓN DEL ERROR NO ES SIMÉTRICA, y por eso el margen va hacia arriba: una ventana
// CORTA deja de ver la contraparte ⇒ baja `ratioMax` ⇒ empuja a `variante-detectada`, que
// PROCEDE — es el defecto original de vuelta. Una ventana LARGA sólo produce más candidatos ⇒
// más `indeterminado` ⇒ más rechazos ruidosos. Ensanchar NUNCA convierte un rechazo en un pase
// (`ratioMax` es monótono en la tolerancia), así que este número no se puede afinar hacia el
// agujero. Hay test.
export const TOLERANCIA_DIAS_DUP = 4;

// La llave EXACTA, en UN solo lugar: la arman el índice de las existentes y la consulta de
// las nuevas, y dos copias se separarían (la que se queda atrás deja de emparejar).
const claveExacta = (fecha, monto) => `${fecha}|${monto}`;

/** "YYYY-MM-DD" → epoch UTC, o null. Rechaza fechas que no existen (`2026-06-31`). */
function isoAUTC(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ""));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) return null;
  return t;
}

/** Distancia en días entre dos fechas ISO; null si alguna no se puede leer. */
function diasEntre(a, b) {
  const pa = isoAUTC(a), pb = isoAUTC(b);
  if (pa === null || pb === null) return null;
  return Math.abs(Math.round((pa - pb) / 86400000));
}

/**
 * Traslape de dos lecturas del mismo mes, en DOS CARRILES y como BANDA.
 *
 * Carril 1 — EXACTO `(fecha, monto)`, multiconjunto. Corre PRIMERO y CONSUME: una contraparte
 * tomada por el exacto no queda libre para el cercano (el exacto GANA, y el cercano sólo ocupa
 * el hueco que deja vacío — el mismo orden que §B11-EST le da a la redacción del banco).
 *
 * Carril 2 — CERCANO, sobre los sobrantes: mismo monto AL CENTAVO y fecha dentro de ±tolDias,
 * con UNICIDAD MUTUA. Una fila nueva casa de cerca sólo si tiene exactamente una contraparte
 * libre y ninguna otra fila nueva la disputa. Cualquier otra forma ⇒ INDETERMINADO.
 *
 * CIEGO no es VERDE: si hay una contraparte libre del mismo monto y alguna de las dos fechas no
 * se puede leer, la fila queda INDETERMINADA — no poder comparar no es poder descartar.
 *
 * @returns {{exactos:number, casi:number, indeterminados:number, m:number, ratioMin:number, ratioMax:number}}
 *   ratioMin = el traslape si NINGÚN indeterminado fuera duplicado (la lectura más favorable a
 *   dejar entrar). ratioMax = el traslape si TODOS lo fueran. Cuando no hay indeterminados los
 *   dos coinciden y la banda es un punto. LEAK-SAFE: sólo conteos.
 */
export function traslapeDifuso(filasNuevas, filasExistentes, tolDias = TOLERANCIA_DIAS_DUP) {
  const m = (filasNuevas || []).length;
  if (m === 0) return { exactos: 0, casi: 0, indeterminados: 0, m: 0, ratioMin: 0, ratioMax: 0 };

  const exist = (filasExistentes || []).map((f) => ({ fecha: f.fecha, monto: f.monto_centavos, usada: false }));
  const nuevas = filasNuevas.map((f) => ({ fecha: f.fecha, monto: f.monto_centavos, casada: false }));

  // ── Carril 1: EXACTO, multiconjunto. Tal cual estaba; se conserva entero (de ahí el canje).
  const bolsa = new Map();
  exist.forEach((e, i) => {
    const k = claveExacta(e.fecha, e.monto);
    if (!bolsa.has(k)) bolsa.set(k, []);
    bolsa.get(k).push(i);
  });
  let exactos = 0;
  for (const n of nuevas) {
    const pila = bolsa.get(claveExacta(n.fecha, n.monto));
    if (pila && pila.length) { exist[pila.pop()].usada = true; n.casada = true; exactos += 1; }
  }

  // ── Carril 2: CERCANO sobre los sobrantes. El MONTO indexa: no se afloja nunca.
  const porMonto = new Map();
  exist.forEach((e, i) => {
    if (e.usada) return;
    if (!porMonto.has(e.monto)) porMonto.set(e.monto, []);
    porMonto.get(e.monto).push(i);
  });

  const candidatos = new Map(); // índice de fila nueva → [índices de contrapartes libres]
  let ciegas = 0;               // hay contraparte del mismo monto y la fecha no se puede comparar
  nuevas.forEach((n, j) => {
    if (n.casada) return;
    const pool = porMonto.get(n.monto);
    if (!pool || pool.length === 0) return; // ni monto igual: no hay nada que decidir
    const cs = [];
    let ciega = false;
    for (const i of pool) {
      const d = diasEntre(n.fecha, exist[i].fecha);
      if (d === null) { ciega = true; break; }
      if (d <= tolDias) cs.push(i);
    }
    if (ciega) { ciegas += 1; return; }
    if (cs.length > 0) candidatos.set(j, cs);
  });

  // UNICIDAD MUTUA — la mitad que PAGA el ensanche. Una contraparte disputada por más de una
  // fila nueva no casa con ninguna: elegir entre dos plausibles es exactamente lo que la
  // lección Q3 prohíbe («un candidato con >1 contraparte es colisión, jamás match»).
  const pretendientes = new Map();
  for (const cs of candidatos.values()) for (const i of cs) pretendientes.set(i, (pretendientes.get(i) || 0) + 1);

  let casi = 0, indeterminados = ciegas;
  for (const cs of candidatos.values()) {
    if (cs.length === 1 && pretendientes.get(cs[0]) === 1) casi += 1;
    else indeterminados += 1;
  }

  return {
    exactos, casi, indeterminados, m,
    ratioMin: (exactos + casi) / m,
    ratioMax: (exactos + casi + indeterminados) / m,
  };
}

/**
 * La banda contra el umbral. Es donde vive «ante la duda, NEGARSE»: cuando la banda CRUZA el
 * umbral, el traslape no se puede afirmar ni negar, y en dinero un falso positivo silencioso es
 * peor que un no-sé ruidoso — así que se rechaza DICIÉNDOLO, con su propio motivo.
 *   ratioMin ≥ umbral  ⇒ duplicado-difuso      (aun en la lectura más favorable, es duplicado)
 *   ratioMax ≥ umbral  ⇒ traslape-indeterminado (la banda cruza: no se decide) — RECHAZA
 *   si no               ⇒ variante-detectada     (ni en la peor lectura llega: procede)
 */
export function decidirTraslape(t, umbral = UMBRAL_DUP) {
  if (t.ratioMin >= umbral) return "duplicado-difuso";
  if (t.ratioMax >= umbral) return "traslape-indeterminado";
  return "variante-detectada";
}

// Severidad, para quedarse con el PEOR de varios estados del mismo periodo. Ordena por decisión
// primero y por la banda después: dos estados que rechazan por motivos distintos no se comparan
// por un solo número.
const RANGO = { "variante-detectada": 0, "traslape-indeterminado": 1, "duplicado-difuso": 2 };

/**
 * Evalúa el nivel 2 contra TODOS los estados del mismo (institucion, periodo) y sha distinto.
 * Se queda con el PEOR. Sin estados a comparar ⇒ sin-comparacion (el guard NO frena la carga
 * normal de meses nuevos).
 *
 * @param filasNuevas filas del extract fresco (fecha, monto_centavos)
 * @param estadosExistentes [{origen_sha256, filas:[{fecha,monto_centavos}]}]
 * @returns {{decision:'sin-comparacion'|'duplicado-difuso'|'traslape-indeterminado'|'variante-detectada',
 *            peor:{sha,exactos,casi,indeterminados,m,ratioMin,ratioMax}|null}}
 */
export function evaluarDedupDifuso(filasNuevas, estadosExistentes, umbral = UMBRAL_DUP, tolDias = TOLERANCIA_DIAS_DUP) {
  if (!estadosExistentes || estadosExistentes.length === 0) return { decision: "sin-comparacion", peor: null };
  let peor = null, decision = null;
  for (const e of estadosExistentes) {
    const t = traslapeDifuso(filasNuevas, e.filas || [], tolDias);
    const d = decidirTraslape(t, umbral);
    const gana = peor === null
      || RANGO[d] > RANGO[decision]
      || (RANGO[d] === RANGO[decision] && (t.ratioMax > peor.ratioMax || (t.ratioMax === peor.ratioMax && t.ratioMin > peor.ratioMin)));
    if (gana) { peor = { sha: e.origen_sha256, ...t }; decision = d; }
  }
  return { decision, peor };
}

/**
 * Reporte de los DOS rechazos del nivel 2, como líneas LEAK-SAFE: instituciones, periodos,
 * conteos, shas truncados. JAMÁS una fecha ni un monto — de ahí que sea función y no un template
 * suelto en el CLI (leak-safety por construcción, no por disciplina; §B1.5 lo prueba).
 *
 * UNA sola puerta para los dos motivos: dos redacciones del mismo rechazo se separan, y la que
 * se queda atrás es la que un día imprime un valor.
 */
export function reporteRechazoDedup({ institucion, periodo, decision, peor, shaNuevo, umbral = UMBRAL_DUP, tolDias = TOLERANCIA_DIAS_DUP }) {
  const shas = `(sha nuevo=${String(shaNuevo).slice(0, 8)}… vs previo=${String(peor.sha).slice(0, 8)}…)`;
  const cuenta = `exactas=${peor.exactos} cercanas=${peor.casi} indeterminadas=${peor.indeterminados} de ${peor.m}`;
  if (decision === "duplicado-difuso") {
    return [
      `ingesta-pdf: RECHAZADO — [duplicado-difuso] institucion=${institucion} periodo=${periodo} ${cuenta} (traslape ≥${umbral}) contra un estado ya ingerido ${shas}`,
      `  mismo mes, otro archivo, mismas filas = re-descarga. Las CERCANAS son el mismo movimiento fechado hasta ${tolDias} días distinto (operación vs aplicación), con monto idéntico y contraparte única.`,
      "  Fail-closed, sin --force: si es un reemplazo legítimo, borra el duplicado en disco (el puente no borra) y re-corre. Cero escrituras.",
    ];
  }
  return [
    `ingesta-pdf: RECHAZADO — [traslape-indeterminado] institucion=${institucion} periodo=${periodo} ${cuenta} contra un estado ya ingerido ${shas}`,
    `  el traslape queda en una BANDA que CRUZA el umbral (${umbral}): con las indeterminadas fuera no llega, con ellas dentro lo pasa. NO se elige una contraparte plausible — cada indeterminada tiene varias, o ninguna comparable.`,
    "  No se afirma que sea duplicado ni que no lo sea: no se puede decidir, y en dinero eso se dice en voz alta. Cero escrituras.",
  ];
}
