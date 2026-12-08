// cobertura — la TERCERA cobertura: cuántos de mis estados de cuenta están CARGADOS.
//
// Las otras dos (por conteo y por dinero, en reconciliar) miden qué fracción de los
// movimientos que YA entraron reconoce la taxonomía. Ninguna de las dos sabe nada de los
// movimientos que nunca entraron, así que las dos pueden marcar 85.7% con UN documento
// cargado de 44 — y eso fue exactamente lo que pasó. Una cobertura que no cuenta el
// denominador de afuera no es una cobertura: es un porcentaje sobre lo que sobrevivió.
//
// PURO: no toca disco ni base. El CLI (cargar.mjs) junta los insumos y llama acá. Se
// testea con fixtures sintéticas, sin un solo PDF real.
//
// PRIVACIDAD: acá adentro no entra ni un nombre de archivo completo ni una cifra. La
// unidad es (cuenta, periodo, estado) — carpeta, mes y semáforo. Es todo lo que hace
// falta para contestar "¿nos falta cargar alguno?" y nada más.

import { proximoDiaDelMes, diasEntre } from "./tarjetas.mjs";

/** Estados posibles de un (cuenta, periodo). El orden es el de gravedad. */
export const ESTADOS = ["cargado", "en-disco", "falta"];

const MESES_ES = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06",
  julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10",
  noviembre: "11", diciembre: "12",
};

/**
 * Periodo desde el NOMBRE del archivo (metadato, nunca contenido), en orden de confianza.
 *
 * NO reusa `custodia.detectPeriodo` tal cual, y la razón importa: esa función la usa la
 * INGESTA, y su fallback `YYYYMM` acepta seis dígitos seguidos — que en los nombres de
 * Santander es el folio del documento, no una fecha. Un folio que empiece con algo como
 * 2026 + un mes válido se leería como periodo y entraría al ledger con el mes de otro.
 * Cambiar `detectPeriodo` para arreglar esto movería, de paso y en silencio, el contrato
 * de la ingesta. Así que acá se ordena distinto y se deja aquella intacta:
 *
 *   1. `YYYY-MM` explícito       — inequívoco (así nombra Amex: 2026-07-15.pdf)
 *   2. `<mes en español><año>`   — así nombra Santander (…-julio2026-######.pdf)
 *   3. `YYYYMM` pegado           — último, porque es el que puede confundirse con un folio
 *
 * Devuelve null si no hay señal. No se fabrica un mes que no está.
 */
export function periodoDesdeNombre(nombre) {
  const s = String(nombre || "");
  const a = /(?<!\d)(\d{4})-(0[1-9]|1[0-2])(?!\d)/.exec(s);
  if (a) return `${a[1]}-${a[2]}`;
  const meses = Object.keys(MESES_ES).join("|");
  const b = new RegExp(`(${meses})[\\s._-]*(\\d{4})(?!\\d)`, "i").exec(s);
  if (b) return `${b[2]}-${MESES_ES[b[1].toLowerCase()]}`;
  const c = /(?<!\d)(\d{4})(0[1-9]|1[0-2])(?!\d)/.exec(s);
  if (c) return `${c[1]}-${c[2]}`;
  return null;
}

/** `YYYY-MM` → el mes siguiente. */
export function mesSiguiente(p) {
  const [a, m] = p.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

/** Secuencia inclusiva de meses `YYYY-MM`. Devuelve [] si el rango está al revés. */
export function mesesEntre(desde, hasta) {
  if (!desde || !hasta || desde > hasta) return [];
  const out = [];
  let p = desde;
  // Cota dura: un rango de más de 50 años es un dato corrupto, no un caso de uso.
  for (let i = 0; i < 600 && p <= hasta; i++) { out.push(p); p = mesSiguiente(p); }
  return out;
}

/**
 * El mes anterior al de hoy: el mes calendario CERRADO.
 *
 * Ya NO decide ninguna exigencia (recibo 0233): una cuenta sin corte ligado exige hasta el
 * CIERRE de su mes + el margen de publicación (`ultimoMesExigible` sin corte), que es la cota
 * honesta — el calendario a secas pedía el estado la mañana siguiente a su corte más tardío
 * posible, que es justo la mañana en que todavía no existe. Queda como medida del calendario.
 */
export function ultimoMesCerrado(hoyISO) {
  const [a, m] = hoyISO.slice(0, 7).split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** `YYYY-MM` → el mes anterior. */
function mesAnterior(p) {
  const [a, m] = p.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// EL MARGEN DE PUBLICACIÓN — decisión del capitán, 2026-10-04 (recibo 0223): 2 días.
// Un estado no existe la mañana de su corte: el banco tarda «un día o dos en publicar el PDF»
// (lo que ya decía `lib/descargas.mjs` y el recibo 0141). Es OTRO número que `GRACIA_DIAS` (7):
// la gracia mide cuándo un estado publicado y sin bajar pasa a VENCIDO (incluye que el capitán
// baja en tandas); el margen mide cuándo el estado EMPIEZA a existir y por eso a exigirse. Con
// los dos separados, un mes recorre tres estados honestos: no publicado (fuera del mapa) →
// publicado y sin bajar (`falta`) → vencido (la vista de descargas).
// ─────────────────────────────────────────────────────────────────────────────
export const MARGEN_PUBLICACION_DIAS = 2;

// ─────────────────────────────────────────────────────────────────────────────
// LA CONVENCIÓN DE ETIQUETA (recibo 0233). Un estado se nombra por un mes, y ese mes NO es
// siempre el de su corte. MEDIDO en el ledger del capitán, sólo fechas: los estados de `bbva`
// etiquetados `P` llevan movimientos del día 2 de `P` al día 1 de `P+1` (9 de 9) — la etiqueta
// nombra el mes CUBIERTO y el corte cae el día 1 del mes SIGUIENTE —, mientras `hsbc`, `amex`,
// las tarjetas `santander` y las cuentas de débito cortan DENTRO de su mes. Suponer siempre lo
// segundo adelantaba un mes la exigencia de `bbva`: el 2026-10-05 pedía 2026-10 (que corta el
// 1 de noviembre) y llamaba VENCIDO a 2026-09 (que cortó el 1 de octubre).
//
// `desfase` es ese hecho: 0 = el estado de `P` corta en `P`; 1 = corta en `P+1`. No se declara:
// se MIDE en los estados que la cuenta ya tiene en el ledger (`desfaseDeEtiqueta`). Sin medición
// vale 0, la convención que el repo ya usaba (`ingesta-pdf --corte`, `estaVencido`).
// ─────────────────────────────────────────────────────────────────────────────
export const DESFASES = Object.freeze([0, 1]);

// Cuántos estados tienen que mostrar su corte en el mes siguiente para creerlo. UNO es una
// anécdota (una fecha mal leída al final de un estado lo pone en el mes siguiente); dos que
// coinciden, sin ninguno en contra, son la forma de la cuenta. Es un CONTEO, no una coordenada.
export const MIN_ESTADOS_DESFASE = 2;

const esCorteValido = (c) => Number.isInteger(c) && c >= 1 && c <= 31;
const margenDe = (m) => (Number.isInteger(m) && m >= 0 ? m : MARGEN_PUBLICACION_DIAS);
const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** `YYYY-MM-DD` + n días (UTC, sin reloj). */
function sumarDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * La fecha en que CORTA el estado del periodo `P` de una cuenta. Es la ÚNICA definición del repo:
 * la exigencia de la cobertura (`ultimoMesExigible`) y lo VENCIDO de la vista de descargas
 * (`estaVencido`) la leen de acá, así que las dos no pueden discrepar sobre el mismo mes.
 *
 * Con corte: el día `corte` del mes `P + desfase` (un 31 en un mes de 30 cae al último día real,
 * por `proximoDiaDelMes`, la misma definición de «cuándo cae ese día» del calendario de pagos).
 * Sin corte: el ÚLTIMO día de ese mes, y `exacta: false` lo DICE — no es el corte, es una COTA:
 * el estado de una cuenta que corta dentro del mes que la nombra no puede cortar después de que
 * ese mes termine. No se adivina un día.
 *
 * @param {string} periodo  `YYYY-MM`, la etiqueta del estado.
 * @param {{corte?:number|null, desfase?:0|1}} [regla]
 * @returns {{fecha:string, exacta:boolean}|null}  null si `periodo` no es un mes.
 */
export function corteDelPeriodo(periodo, { corte = null, desfase = 0 } = {}) {
  if (!RE_PERIODO.test(String(periodo || ""))) return null;
  const mes = desfase === 1 ? mesSiguiente(periodo) : periodo;
  if (esCorteValido(corte)) return { fecha: proximoDiaDelMes(corte, `${mes}-01`), exacta: true };
  return { fecha: proximoDiaDelMes(31, `${mes}-01`), exacta: false };
}

/**
 * Desde qué día se le exige a una cuenta el estado de `P`: su corte (o su cota) + el margen de
 * publicación. Antes de esa fecha el estado NO entra al denominador: «aún no publicado».
 *
 * @returns {{fecha:string, corte:string, exacta:boolean}|null}
 */
export function exigibleDesde(periodo, { corte = null, desfase = 0 } = {}, margenDias = MARGEN_PUBLICACION_DIAS) {
  const c = corteDelPeriodo(periodo, { corte, desfase });
  if (!c) return null;
  return { fecha: sumarDias(c.fecha, margenDe(margenDias)), corte: c.fecha, exacta: c.exacta };
}

/**
 * La convención de etiqueta de UNA cuenta, MEDIDA en sus estados ya ingeridos.
 *
 * Con corte, cada estado vota por el desfase cuyo corte cae MÁS CERCA de su último movimiento:
 * el corte cierra el periodo, así que el último movimiento queda a días del corte verdadero y a
 * un mes del otro candidato. Por eso aguanta un corte declarado con uno o dos días de error (una
 * cuenta declarada el 10 cuyos estados terminan el 11 sigue votando 0), y un empate vota 0.
 * Sin corte no hay una fecha a la cual estar cerca —sólo la COTA—, así que vota 1 únicamente el
 * hecho cierto: su último movimiento cayó DESPUÉS de que su mes cerrara.
 *
 * Desfase 1 SÓLO si al menos `MIN_ESTADOS_DESFASE` estados lo votan y NINGUNO vota 0. La
 * dirección del error no es simétrica: creer 1 de más corre la exigencia un mes hacia adelante
 * y ESCONDE un estado que se debe; creer 0 de más lo pide antes de tiempo, y eso se VE. Ante la
 * duda, lo que se ve.
 *
 * PURO y leak-safe: entra UNA fecha por estado (metadato: ni importe ni descripción) y salen el
 * desfase y sus conteos — ninguna fecha cruza a la salida.
 *
 * @param {object} p
 * @param {Array<{periodo:string, ultima:string|null}>} [p.ventanas]  un renglón por estado de
 *        ESTA cuenta: su etiqueta y la fecha de su último movimiento.
 * @param {number|null} [p.corte]  día de corte, o null (entonces se compara contra la cota).
 * @returns {{desfase:0|1, medidos:number, votos:[number, number], fuente:"ledger"|"supuesto"}}
 */
export function desfaseDeEtiqueta({ ventanas = [], corte = null } = {}) {
  const votos = [0, 0];
  for (const v of ventanas || []) {
    if (!RE_PERIODO.test(String(v?.periodo || "")) || !RE_DIA.test(String(v?.ultima || ""))) continue;
    let voto;
    if (esCorteValido(corte)) {
      const [d0, d1] = DESFASES.map((k) => Math.abs(diasEntre(corteDelPeriodo(v.periodo, { corte, desfase: k }).fecha, v.ultima)));
      voto = d1 < d0 ? 1 : 0;
    } else {
      voto = v.ultima > corteDelPeriodo(v.periodo).fecha ? 1 : 0;
    }
    votos[voto] += 1;
  }
  const medidos = votos[0] + votos[1];
  const desfase = votos[1] >= MIN_ESTADOS_DESFASE && votos[0] === 0 ? 1 : 0;
  return { desfase, medidos, votos, fuente: medidos ? "ledger" : "supuesto" };
}

/**
 * La regla de exigencia de UNA cuenta: su día de corte (el join `cortesPorInstitucion`, por la
 * carpeta) y su desfase de etiqueta (medido en sus estados del ledger, por la MISMA carpeta).
 * Es lo que leen la cobertura y la vista de descargas: UNA regla, un solo dueño.
 *
 * Un corte ambiguo (dos tarjetas de la misma carpeta que no dicen lo mismo) o ausente queda en
 * null: la cuenta exige por la cota del cierre de mes, y lo dice.
 *
 * @param {object} p
 * @param {string} p.cuenta
 * @param {Map<string, {corte:number|null, ambiguo?:boolean}>} [p.cortes]
 * @param {Array<{institucion:string, periodo:string, ultima:string|null}>} [p.ventanas]
 * @returns {{corte:number|null, desfase:0|1, medidos:number, votos:[number, number], fuente:string}}
 */
export function reglaDeCuenta({ cuenta, cortes = new Map(), ventanas = [] } = {}) {
  const ci = cortes?.get?.(cuenta);
  const corte = ci && !ci.ambiguo && esCorteValido(ci.corte) ? ci.corte : null;
  const propias = (ventanas || []).filter((v) => v?.institucion === cuenta);
  const conv = desfaseDeEtiqueta({ ventanas: propias, corte });
  return { corte, desfase: conv.desfase, medidos: conv.medidos, votos: conv.votos, fuente: conv.fuente };
}

/**
 * El último mes exigible de UNA cuenta: el mayor `P` con `exigibleDesde(P) ≤ hoy`, o sea
 * `corte(P) + margen ≤ hoy`, donde `corte(P)` sale de `corteDelPeriodo` con el desfase de etiqueta
 * de la cuenta.
 *
 * SIN TOPE EN EL MES CALENDARIO, y es la decisión (opción A del capitán, recibo 0223): si el corte
 * del mes en curso más el margen ya pasó, el estado EXISTE y se exige aunque eso SUBA la
 * exigencia frente al calendario. Un tope sólo podría esconder un documento que el banco ya emitió.
 *
 * Sin corte conocido (null, fuera de 1-31) manda la COTA —el cierre del mes, más el margen— y
 * `via` lo DICE: `calendario` no es `corte`, y quien imprime el mapa tiene que poder
 * distinguirlos. No se adivina un día (recibo 0233: antes se exigía el mes calendario cerrado a
 * secas, o sea la mañana siguiente al corte más tardío posible, sin margen).
 *
 * @param {object} p
 * @param {string} p.hoy  `YYYY-MM-DD`.
 * @param {number|null} [p.corte]  día de corte (1-31) o null.
 * @param {0|1} [p.desfase]  convención de etiqueta (`desfaseDeEtiqueta`); default 0.
 * @param {number} [p.margenDias]  default `MARGEN_PUBLICACION_DIAS`.
 * @returns {{hasta:string, via:"corte"|"calendario", corte:number|null, desfase:0|1}}
 */
export function ultimoMesExigible({ hoy, corte = null, desfase = 0, margenDias = MARGEN_PUBLICACION_DIAS } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ""))) throw new Error("ultimoMesExigible: hoy debe ser YYYY-MM-DD");
  const c = esCorteValido(corte) ? corte : null;
  const k = desfase === 1 ? 1 : 0;
  const via = c != null ? "corte" : "calendario";
  // Se baja mes a mes desde el mes en curso hasta el primero cuyo corte + margen ya pasó. Con un
  // margen de días se baja a lo sumo tres meses; la cota evita un bucle con un margen absurdo.
  let p = hoy.slice(0, 7);
  for (let i = 0; i < 600; i++) {
    if (exigibleDesde(p, { corte: c, desfase: k }, margenDias).fecha <= hoy) return { hasta: p, via, corte: c, desfase: k };
    p = mesAnterior(p);
  }
  return { hasta: ultimoMesCerrado(hoy), via: "calendario", corte: null, desfase: k };
}

/**
 * El PRIMER estado que se le pide a una cuenta que todavía no tiene ninguno (recibo 0421): el más
 * reciente que su banco ya publicó, o sea su `ultimoMesExigible`. No es otra regla: es la MISMA con
 * la que la cobertura exigirá ese mes en cuanto exista la carpeta. Sin estados no hay convención de
 * etiqueta medida, así que el desfase es 0 (el supuesto de `desfaseDeEtiqueta` sin medición).
 *
 * `exacto` dice si el día salió del corte de la tarjeta; sin él, `corte` es la COTA del cierre del
 * mes y `siguiente` nombra el mes que pudo haber llegado ya (quien lo diga tiene que admitir la duda).
 *
 * @param {{hoy:string, corte?:number|null}} p
 * @returns {{periodo:string, corte:string, exacto:boolean, siguiente:string}}
 */
export function primerEstadoATraer({ hoy, corte = null } = {}) {
  const u = ultimoMesExigible({ hoy, corte });
  return { periodo: u.hasta, corte: corteDelPeriodo(u.hasta, { corte: u.corte }).fecha, exacto: u.via === "corte", siguiente: mesSiguiente(u.hasta) };
}

/**
 * @param {object} p
 * @param {Array<{cuenta:string, periodo:string|null, sha:string, legible:string}>} p.archivos
 *        `legible`: "texto" | "imagen" | "?" — forma del PDF, nunca su contenido.
 * @param {Set<string>} p.shasIngeridos  sha256 presentes en `estado_cuenta`.
 * @param {Array<{institucion:string, periodo:string}>} [p.ingeridosSinArchivo]
 *        Filas del ledger cuyo sha no corresponde a ningún archivo en disco (p. ej. un
 *        CSV importado alguna vez). NO son un error: son historia que ya no se puede
 *        re-verificar contra su fuente, y merecen decirse en voz alta.
 * @param {string} p.hasta  último mes exigible de RESPALDO: manda SÓLO sin `hoy` (compatibilidad),
 *        para todas las cuentas. Con `hoy`, cada cuenta exige por su propia regla.
 * @param {Map<string, {corte:number|null, ambiguo?:boolean}>} [p.cortes]  cuenta → día de corte,
 *        la salida de `cortesPorInstitucion` (`lib/descargas.mjs`). Ausente o vacío ⇒ toda cuenta
 *        exige por la cota del cierre de mes.
 * @param {Array<{institucion:string, periodo:string, ultima:string|null}>} [p.ventanas]  la
 *        fecha del último movimiento de cada estado ingerido (`ultimasFechasDeEstados`): con ellas
 *        se MIDE la convención de etiqueta de cada cuenta (`desfaseDeEtiqueta`). Ausentes ⇒ 0.
 * @param {string} [p.hoy]  `YYYY-MM-DD`; obligatorio para que la regla por cuenta cuente. Sin
 *        `hoy` no hay contra qué medirla y todas las cuentas caen a `hasta`.
 * @param {number} [p.margenDias]  margen de publicación (default `MARGEN_PUBLICACION_DIAS`).
 */
export function mapaDeCobertura({
  archivos = [], shasIngeridos = new Set(), ingeridosSinArchivo = [], hasta,
  cortes = new Map(), ventanas = [], hoy = null, margenDias = MARGEN_PUBLICACION_DIAS, registradas = [],
}) {
  const porCuenta = new Map();
  const sinPeriodo = [];

  for (const f of archivos) {
    if (!f.periodo) { sinPeriodo.push({ cuenta: f.cuenta, legible: f.legible }); continue; }
    if (!porCuenta.has(f.cuenta)) porCuenta.set(f.cuenta, new Map());
    const m = porCuenta.get(f.cuenta);
    // Dos archivos para el mismo mes: gana el que esté cargado. Un duplicado en disco no
    // es un hueco, y marcarlo como "en-disco" cuando ya se ingirió el otro haría que el
    // mapa pida trabajo que ya está hecho.
    const estado = shasIngeridos.has(f.sha) ? "cargado" : "en-disco";
    const prev = m.get(f.periodo);
    if (!prev || (prev.estado !== "cargado" && estado === "cargado")) {
      m.set(f.periodo, { estado, legible: f.legible });
    }
  }

  const cuentas = [];
  for (const [cuenta, meses] of [...porCuenta.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const observados = [...meses.keys()].sort();
    const desde = observados[0];
    const ultimoObservado = observados[observados.length - 1];
    // EL EXIGIBLE ES DE CADA CUENTA: su corte (o la cota del cierre de mes, si no lo tiene) en el
    // mes que dice su convención de etiqueta, + el margen de publicación. La regla es UNA
    // (`reglaDeCuenta`) y la vista de descargas lee la misma, que viaja en la cuenta.
    const regla = reglaDeCuenta({ cuenta, cortes, ventanas });
    const exig = hoy
      ? ultimoMesExigible({ hoy, corte: regla.corte, desfase: regla.desfase, margenDias })
      : { hasta, via: "calendario", corte: null, desfase: 0 };
    // El rango arranca en el primer mes que SÍ tenemos: no sabemos cuándo se abrió la cuenta, y
    // suponerlo fabricaría faltantes que no existen. Termina en el último exigible de ESTA
    // cuenta: lo que va del primero al último observado son huecos reales, y lo que va del
    // último observado al exigible es lo que falta bajar. Si hay en disco un estado POSTERIOR al
    // exigible (bajado el mismo día que el banco lo publicó, o de una cuenta sin corte ligado
    // que corta antes de su cota), el rango llega hasta él: un documento que existe no se tira
    // del mapa en silencio. Desde el recibo 0233 vale también sin corte ligado — la cota es una
    // COTA, y un estado en disco es la prueba de que esa cuenta cortó antes.
    const fin = hoy
      ? [exig.hasta, desde, ultimoObservado].sort().pop()
      : (exig.hasta > desde ? exig.hasta : desde);
    const rango = mesesEntre(desde, fin);
    const filas = rango.map((p) => {
      const e = meses.get(p);
      return { periodo: p, estado: e ? e.estado : "falta", legible: e ? e.legible : null };
    });
    // LO QUE AÚN NO SE EXIGE, dicho: el mes siguiente al último de la fila y desde cuándo se le
    // va a exigir. Siempre cae después de hoy (la fila ya llega al último exigible), así que
    // NO entra al denominador — y la salida lo nombra en vez de callarlo.
    const proximoMes = hoy ? mesSiguiente(rango[rango.length - 1]) : null;
    const prox = proximoMes ? exigibleDesde(proximoMes, { corte: exig.corte, desfase: exig.desfase }, margenDias) : null;
    cuentas.push({
      cuenta,
      sin_estados: false,
      desde,
      hasta: rango[rango.length - 1],
      // `exigibleHasta` es la EXIGENCIA (de dónde sale: `via`); `hasta` es dónde termina la fila,
      // que puede ir más lejos si ya hay un estado en disco posterior.
      exigibleHasta: exig.hasta,
      via: exig.via,
      corte: exig.corte,
      // La convención de etiqueta, y cuántos estados del ledger la midieron (0 ⇒ supuesta).
      desfase: exig.desfase,
      desfaseMedidoEn: regla.medidos,
      // La regla de la cuenta tal cual, para que la vista de descargas lea ESTA y no otra.
      regla: { corte: regla.corte, desfase: regla.desfase },
      // `exacta: false` ⇒ sin corte ligado, `desde` sale de la COTA del cierre de mes.
      siguiente: prox ? { periodo: proximoMes, desde: prox.fecha, corte: prox.corte, exacta: prox.exacta } : null,
      filas,
      cargados: filas.filter((f) => f.estado === "cargado").length,
      enDisco: filas.filter((f) => f.estado === "en-disco").length,
      faltan: filas.filter((f) => f.estado === "falta").length,
      ilegibles: filas.filter((f) => f.legible === "imagen").length,
    });
  }

  // D3 = b (recibo 0426): una cuenta del REGISTRO que no tiene NINGÚN estado ni historia sin archivo
  // también se exige —su último mes exigible, el primero que se le pide (`primerEstadoATraer` es la
  // MISMA regla)—. Sin ella el mapa no la conocía y la cobertura decía 100 % con cuentas vacías. Una
  // carpeta compartida por varias cosas es UNA cuenta. Sólo con `hoy`: sin él no hay exigible propio.
  const conHistoria = new Set([...porCuenta.keys(), ...ingeridosSinArchivo.map((r) => r.institucion)]);
  const vacias = new Map();
  for (const r of hoy ? registradas : []) {
    if (!r?.cuenta || conHistoria.has(r.cuenta)) continue;
    if (!vacias.has(r.cuenta)) vacias.set(r.cuenta, new Set());
    for (const e of r.etiquetas ?? []) vacias.get(r.cuenta).add(e);
  }
  for (const [cuenta, etiquetas] of vacias) {
    const regla = reglaDeCuenta({ cuenta, cortes, ventanas: [] });
    const exig = ultimoMesExigible({ hoy, corte: regla.corte, desfase: 0, margenDias });
    const proximoMes = mesSiguiente(exig.hasta);
    const prox = exigibleDesde(proximoMes, { corte: exig.corte, desfase: 0 }, margenDias);
    cuentas.push({
      cuenta, sin_estados: true, etiquetas: [...etiquetas].sort(),
      desde: exig.hasta, hasta: exig.hasta, exigibleHasta: exig.hasta, via: exig.via, corte: exig.corte,
      desfase: 0, desfaseMedidoEn: 0, regla: { corte: regla.corte, desfase: 0 },
      siguiente: { periodo: proximoMes, desde: prox.fecha, corte: prox.corte, exacta: prox.exacta },
      filas: [{ periodo: exig.hasta, estado: "falta", legible: null }],
      cargados: 0, enDisco: 0, faltan: 1, ilegibles: 0,
    });
  }
  cuentas.sort((a, b) => a.cuenta.localeCompare(b.cuenta));

  const tot = (k) => cuentas.reduce((s, c) => s + c[k], 0);
  return {
    cuentas,
    sinPeriodo,
    ingeridosSinArchivo,
    hasta,
    margenDias,
    total: {
      cargados: tot("cargados"),
      enDisco: tot("enDisco"),
      faltan: tot("faltan"),
      // Los ilegibles se cuentan TAMBIÉN entre los que no entraron al mapa por no tener
      // periodo. Si no, un archivo de imagen sin mes en el nombre desaparecería de los
      // dos avisos a la vez: no está en el mapa y tampoco en el conteo de OCR pendiente.
      ilegibles: tot("ilegibles") + sinPeriodo.filter((f) => f.legible === "imagen").length,
      exigibles: tot("cargados") + tot("enDisco") + tot("faltan"),
      // Cuántas cuentas no tienen corte ligado y exigen por la cota del cierre de mes: es un
      // CONTEO que se imprime, no una nota al pie que se pierde.
      cuentasPorCalendario: cuentas.filter((c) => c.via === "calendario").length,
      cuentasPorCorte: cuentas.filter((c) => c.via === "corte").length,
    },
  };
}

/**
 * LA HISTORIA de una cuenta (D3 = b del capitán, recibo 0426): de los últimos `meses` meses que
 * terminan en el último de su fila, cuántos están cargados y cuáles no. Es OPCIONAL: no entra al
 * exigible ni al «al día» —primero se pide el último estado; la historia es lo que el presupuesto
 * promedia—. `faltan` son los meses sin cargar (en disco o no); `en_disco`, los que ya están en la Mac.
 *
 * @param {object|null} c  una cuenta de `mapaDeCobertura`.
 * @param {{meses:number}} p  la ventana; quien llama la toma del presupuesto (una sola fuente).
 */
export function historiaDeCuenta(c, { meses } = {}) {
  if (!Number.isInteger(meses) || meses < 1) throw new Error("historiaDeCuenta: meses debe ser un entero positivo");
  if (!c?.filas?.length) return null;
  const hasta = c.filas[c.filas.length - 1].periodo;
  let desde = hasta;
  for (let i = 1; i < meses; i++) desde = mesAnterior(desde);
  const estado = new Map(c.filas.map((f) => [f.periodo, f.estado]));
  const ventana = mesesEntre(desde, hasta);
  const faltan = ventana.filter((p) => estado.get(p) !== "cargado");
  return { de: meses, desde, hasta, cargados: meses - faltan.length, faltan, en_disco: faltan.filter((p) => estado.get(p) === "en-disco") };
}

/**
 * LA TIRA de una cuenta: los últimos `meses` meses que terminan en el último de su fila, cada uno con
 * su estado en el mapa (`cargado`, `en-disco`, `falta`). Un mes anterior al primero que hay en la fila
 * va en blanco (`null`): no se sabe que la cuenta existiera, y suponerlo fabricaría faltantes. Sólo el
 * último mes es obligatorio («al día» cuenta el último estado); los demás son la historia opcional.
 * Lee el mismo mapa que `historiaDeCuenta`: no recalcula qué se exige.
 *
 * @param {object|null} c  una cuenta de `mapaDeCobertura`.
 * @param {{meses:number}} p
 */
export function tiraDeCuenta(c, { meses } = {}) {
  if (!Number.isInteger(meses) || meses < 1) throw new Error("tiraDeCuenta: meses debe ser un entero positivo");
  if (!c?.filas?.length) return null;
  const hasta = c.filas[c.filas.length - 1].periodo;
  let desde = hasta;
  for (let i = 1; i < meses; i++) desde = mesAnterior(desde);
  const estado = new Map(c.filas.map((f) => [f.periodo, f.estado]));
  return { desde, hasta, meses: mesesEntre(desde, hasta).map((periodo) => ({ periodo, estado: estado.get(periodo) ?? null, obligatorio: periodo === hasta })) };
}

/**
 * La frase de lo que AÚN NO se exige (`cuenta.siguiente` de `mapaDeCobertura`), UNA redacción para
 * la terminal de `cargar` y la de `descargas`. Con corte ligado el estado «aún no se publica»: se
 * espera para su corte + el margen. Sin corte ligado no se afirma que no exista —la fecha sale de
 * una COTA y la cuenta pudo cortar antes—: se dice desde cuándo se va a EXIGIR.
 *
 * @param {{periodo:string, desde:string, corte:string, exacta:boolean}|null} s
 * @returns {string}  "" si no hay nada que decir.
 */
export function textoDeSiguiente(s) {
  if (!s || !s.periodo || !s.desde) return "";
  return s.exacta
    ? `aún no publicado: ${s.periodo} — corta el ${s.corte}, se espera ~${s.desde}`
    : `aún no exigible: ${s.periodo} — se exige desde ${s.desde}`;
}

/**
 * El porcentaje. Se calcula sobre EXIGIBLES (cargados + en disco + faltantes), no sobre
 * los archivos que hay: si el denominador fueran los archivos en disco, bajar menos
 * estados subiría la cobertura. Un número que mejora cuando trabajás menos está roto.
 */
export function pctCobertura(total) {
  if (!total.exigibles) return null;
  return (total.cargados / total.exigibles) * 100;
}
