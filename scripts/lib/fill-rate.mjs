// fill-rate — el FILL RATE por lado como INSTRUMENTO de lectura. PURO.
//
// QUÉ CONTESTA. Para un mes que está en disco y todavía no se carga: ¿qué tan cerca está? Por
// cada LADO (cargos y abonos), qué porcentaje del total que el propio estado DECLARA explica la
// suma de las filas que el lector sacó del detalle. Se mide con la lectura de producción del
// perfil y, si el perfil la declara, con la de refuerzo. Sirve para decidir en qué mes conviene
// gastar la hora de revisión contra el papel: un 97% con una fila en disputa antes que un 80%
// con veinte.
//
// QUÉ NO ES, y es la mitad del módulo (decisión del capitán 2026-10-04, «vamos con tu reco»):
// NO es una verificación, NO es un estado del ledger y NO cambia ningún veredicto. La compuerta
// sigue siendo el cuadre EXACTO de `ingesta-pdf` (y los dos lados en una cuenta); §B10 no se
// tocó; ningún residuo se asienta. Los informes `finanzas-fill-rate-refutar` §5–§6 lo midieron:
//   · un 100% por lado puede convivir con filas mal leídas — un importe de más y otro de menos
//     en el MISMO lado se compensan, y un abono leído como cargo deja los dos lados cerca;
//   · más de 100% no es «de más»: es un importe INFLADO o una tabla ajena que entró a la suma;
//   · un mes de una fila sale 100% y no dice nada de cómo se lee el emisor.
// Por eso toda superficie que muestre estos números imprime `GLOSA_FILL` al lado, y por eso acá
// no hay ni una función que diga «entra», «verificado» o «cargable».
//
// EL PORCENTAJE NO REDONDEA HACIA LA MENTIRA TRANQUILIZADORA (la regla de
// `cobertura-declarada.mjs`, aplicada a un cociente que puede pasar de 100): `100%` sólo cuando
// el lado cierra AL CENTAVO; por debajo se trunca (99.6% dice 99%) y por encima se redondea
// hacia arriba (100.4% dice 101%). Un `100%` que en realidad es 99.7% sería el verde falso.
//
// NO SE CALCULA NADA NUEVO: la extracción, los totales y la dirección por lado salen de
// `estadoDeLectura` (`reforzar-lectura.mjs`, las MISMAS funciones de la ingesta) y la suma por
// lado de `sumasPorLado` (`movimientos-composicion.mjs`, la que usa el sub-chequeo). Lo único
// propio de acá es dividir y redactar.
//
// LEAK-SAFE POR CONSTRUCCIÓN: la salida son porcentajes enteros, conteos de filas, motivos en
// kebab y la configuración de la lectura (motor, dpi). Ni un importe, ni un saldo, ni una
// descripción, ni una fecha de movimiento sale de este módulo — los centavos entran y no salen.

import { sumasPorLado } from "./movimientos-composicion.mjs";

/** Sube cuando cambia QUÉ se mide o cómo se guarda: invalida el caché entero (va en la firma). */
export const VERSION_MEDICION = 1;

/** La glosa que viaja con todo número de este módulo, en la terminal y en la página. */
export const GLOSA_FILL =
  "fill por lado = qué parte del total que el estado DECLARA explica lo que se leyó de su detalle. " +
  "Es una MEDICIÓN de la lectura, no una verificación: un 100% puede esconder filas mal leídas que " +
  "se compensan (un abono leído como cargo deja los dos lados cerca) y más de 100% es un importe " +
  "inflado, no «de más». Nada de esto carga un mes ni cambia un veredicto: quien decide sigue siendo el " +
  "cuadre exacto de la ingesta.";

/** La línea que mide los pendientes (19 col). La única puerta que escribe el caché. */
export const COMANDO_MEDIR = "sh ops/cargar.sh medir";

/** Los ESTADOS de un lado. Cerrado: lo que no esté acá no se dibuja como un número. */
export const ESTADOS_DE_LADO = ["medido", "cero-declarado", "sin-total"];

/**
 * El porcentaje entero de `leido` sobre `declarado`, sin redondear hacia el verde.
 * `null` si no hay un total positivo contra el cual dividir (eso es otro estado del lado, no 0%).
 */
export function pctHonesto(leido, declarado) {
  if (!Number.isFinite(leido) || !Number.isFinite(declarado) || declarado <= 0) return null;
  if (leido === declarado) return 100;
  const r = (leido * 100) / declarado;
  if (r < 100) return Math.min(99, Math.floor(r));
  return Math.max(101, Math.ceil(r));
}

/**
 * Un lado medido. `declarado` es el total del estado para ese lado (centavos, o null si no lo
 * formó); `leido` y `filas`, lo que el detalle aporta a ese lado.
 * @returns {{estado:string, pct:number|null, filas:number, direccion:string|null}}
 */
export function ladoDeFill(leido, declarado, filas) {
  if (declarado == null || !Number.isFinite(declarado)) return { estado: "sin-total", pct: null, filas, direccion: null };
  const direccion = leido === declarado ? "cuadra" : leido > declarado ? "sobra" : "falta";
  // Un total declarado en CERO no admite un cociente: se dice si el detalle también dio cero.
  if (declarado <= 0) return { estado: "cero-declarado", pct: null, filas, direccion };
  return { estado: "medido", pct: pctHonesto(leido, declarado), filas, direccion };
}

const motivoDeExtraccion = (ex) =>
  ex?.ok ? null : (ex?.errores || []).map((e) => e.motivo).filter(Boolean)[0] || "extraccion-inconsistente";

/**
 * La medición leak-safe de UNA lectura, a partir de la salida de `estadoDeLectura`.
 * @param {object} estado  `{extraccion, totales, ...}` de `estadoDeLectura`.
 * @param {{lectura:string, motor:string, dpi:number|null|undefined}} cfg
 */
export function medicionDeLectura(estado, { lectura, motor, dpi } = {}) {
  const ex = estado?.extraccion;
  const out = {
    lectura,
    motor: motor ?? null,
    dpi: Number.isFinite(dpi) ? dpi : null,
    extraccion: motivoDeExtraccion(ex) || "ok",
    filas: (ex?.filas || []).length,
    totales: null,
    cargos: null,
    abonos: null,
  };
  if (!ex?.ok) return out;
  const t = estado.totales;
  if (!t?.verificable) {
    out.totales = { legibles: false, motivo: t?.motivo || "totales-no-verificables" };
    return out;
  }
  out.totales = { legibles: true, motivo: null };
  const s = sumasPorLado(ex.filas || []);
  out.cargos = ladoDeFill(s.cargos, t.cargos ?? null, s.nCargos);
  out.abonos = ladoDeFill(s.pagos, t.pagos ?? null, s.nPagos);
  return out;
}

/**
 * La medición de un MES: la lectura de producción y, si corrió, la de refuerzo. `refuerzo` lleva
 * además qué haría la compuerta del refuerzo (`adoptaria`/`motivo`) — dicho como lo que ES, la
 * respuesta de `reforzarLecturaPorCuadre`, no como una promesa de que el mes entra. `columna` es
 * el tercer intento (§B11-COLUMNA) y `franja` el cuarto (§B11-FRANJA), con la misma forma; cada
 * clave sólo aparece cuando corrió, así que las mediciones de los perfiles que no las declaran no
 * cambian ni un byte.
 */
export function medicionDelMes({ sha, firma, perfil, ocr, medidoEn, produccion, refuerzo = null, sinRefuerzo = null, columna = null, franja = null }) {
  return {
    version: VERSION_MEDICION,
    sha, firma, perfil, ocr: !!ocr,
    medido_en: medidoEn,
    produccion,
    refuerzo,
    sin_refuerzo: refuerzo ? null : sinRefuerzo,
    ...(columna ? { columna } : {}),
    ...(franja ? { franja } : {}),
  };
}

/** Texto de un lado: `96%`, `<1%`, `0 de 0`, `>0 sobre 0`, `sin total`. */
export function textoDeLado(l) {
  if (!l) return "—";
  if (l.estado === "sin-total") return "sin total";
  if (l.estado === "cero-declarado") return l.direccion === "cuadra" ? "0 de 0" : ">0 sobre 0";
  if (l.pct === 0 && l.filas > 0) return "<1%";
  return `${l.pct}%`;
}

/** Texto de UNA lectura, sin su rótulo: lo que se leyó o por qué no hay números. */
export function textoDeLectura(m) {
  if (!m) return "sin medir";
  if (m.extraccion !== "ok") return `sin filas [${m.extraccion}]`;
  if (!m.totales?.legibles) return `totales ilegibles [${m.totales?.motivo || "?"}] · ${m.filas} fila(s)`;
  return `cargos ${textoDeLado(m.cargos)} · abonos ${textoDeLado(m.abonos)}`;
}

/** Rótulo de la lectura, con su configuración (el refuerzo dice motor y dpi). */
export function rotuloDeLectura(m) {
  if (!m) return "";
  if (m.lectura === "refuerzo") return `refuerzo (${m.motor}${m.dpi ? ` ${m.dpi}` : ""})`;
  if (m.lectura === "columna") return `columna (${m.motor}${m.dpi ? ` ${m.dpi}` : ""})`;
  if (m.lectura === "franja") return `franja (${m.motor}${m.dpi ? ` ${m.dpi}` : ""})`;
  return "producción";
}

/**
 * Las líneas de un mes medido, para la terminal y la página (la MISMA redacción en las dos).
 * Cada línea es `{rotulo, texto}`; quien dibuja decide la sangría.
 */
export function lineasDeMedicion(med) {
  if (!med) return [{ rotulo: "sin medir", texto: COMANDO_MEDIR }];
  const out = [];
  if (med.produccion?.error) out.push({ rotulo: "producción", texto: `no se pudo leer [${med.produccion.error}]` });
  else out.push({ rotulo: rotuloDeLectura(med.produccion), texto: textoDeLectura(med.produccion) });
  if (med.refuerzo?.no_corrio) {
    out.push({ rotulo: "refuerzo", texto: `no corrió [${med.refuerzo.no_corrio}]` });
  } else if (med.refuerzo) {
    // `adoptaria` es la respuesta de la compuerta del refuerzo (cuadre exacto + dos lados) sobre
    // ESTA lectura. Se dice con sus palabras; si es sí, la ingesta todavía corre dedup, aserción
    // y congelado, así que no se escribe «entra».
    const extra = med.refuerzo.adoptaria ? " · la compuerta del refuerzo lo adoptaría" : "";
    out.push({ rotulo: rotuloDeLectura(med.refuerzo), texto: textoDeLectura(med.refuerzo) + extra });
  }
  // §B11-COLUMNA — el tercer intento, con la misma redacción que el refuerzo.
  if (med.columna?.no_corrio) {
    out.push({ rotulo: "columna", texto: `no corrió [${med.columna.no_corrio}]` });
  } else if (med.columna) {
    const extra = med.columna.adoptaria ? " · la compuerta del refuerzo lo adoptaría" : "";
    out.push({ rotulo: rotuloDeLectura(med.columna), texto: textoDeLectura(med.columna) + extra });
  }
  // §B11-FRANJA — el cuarto intento, con la misma redacción.
  if (med.franja?.no_corrio) {
    out.push({ rotulo: "franja", texto: `no corrió [${med.franja.no_corrio}]` });
  } else if (med.franja) {
    const extra = med.franja.adoptaria ? " · la compuerta del refuerzo lo adoptaría" : "";
    out.push({ rotulo: rotuloDeLectura(med.franja), texto: textoDeLectura(med.franja) + extra });
  }
  return out;
}

/** La clave con que la terminal, la página y el caché nombran un mes medido. */
export const claveDeMes = (cuenta, periodo) => `${cuenta} ${periodo}`;
