// destino-transferencia — A DÓNDE fue una transferencia de SALIDA decide su categoría (PR-5 del informe
// del lado contradicho, recibo 0328). Capa 3 de la categorización (ESTRUCTURA), junto al PAR y la
// LIGADURA de `emparejar.mjs`.
//
// El texto de una transferencia de salida dice POR DÓNDE salió el dinero (`PAGO TRANSFERENCIA SPEI
// HORA …`), no A DÓNDE fue; por eso queda POR DECLARAR (recibo 0236). El estado SÍ imprime el destino
// debajo del movimiento, y la ingesta ya lo guarda aparte (`transferencia_detalle`, recibo 0327):
// banco, TERMINACIÓN de 4 dígitos, beneficiario y concepto. Con eso, y SÓLO con eso:
//
//   1. LA TERMINACIÓN es de una TARJETA tuya (la imprime uno de tus estados, `terminacion_de_estado`,
//      en una carpeta de convención `deuda`) ⇒ `mecanica.pago-deuda`.
//   2. LA TERMINACIÓN es de una CUENTA tuya que DECLARASTE (`cuentas_propias` de
//      `data/categorizacion-local.json`; D3 del capitán: una cuenta tuya fuera del ledger es traspaso
//      si el dinero vuelve o se ahorra) ⇒ `mecanica.traspaso-propio`.
//   3. EL BENEFICIARIO es un participante del hogar ⇒ `mecanica.traspaso-propio` (recibo 0329; D3: el
//      dinero vuelve o se ahorra). El nombre sale de lo DECLARADO (`nombres_propios` del archivo local)
//      o de la ETIQUETA del participante cuando ya es un nombre completo (dos palabras o más). Se casa
//      por el MISMO conjunto de palabras (sin acentos, sin caja, sin puntuación, en cualquier orden: los
//      bancos imprimen los apellidos primero); un nombre que comparte dos palabras o más sin ser el
//      mismo es PARECIDO, no se adivina (sigue como tercero) y se cuenta. Una terminación que decidió
//      (1 o 2) gana; una AMBIGUA no deja que el nombre decida.
//   4. Si no, EL CONCEPTO (lo que tecleaste al mandar) se lee con la TAXONOMÍA, del lado cargo.
//   5. Si no, nada: un BENEFICIARIO que no es tarjeta ni cuenta tuya NO se categoriza solo (D5); sigue
//      por declarar y la sesión de grupos lo agrupa por destinatario para que decidas (D1).
//
// LAS DOS PIERNAS. Un pago a tu tarjeta o un traspaso a tu cuenta del ledger es UN hecho con dos
// filas: la salida y la entrada en la carpeta destino. Si la salida tiene PAR (mismo importe al
// centavo, ≤ 5 días, unicidad mutua: `emparejarTraspasos`, sobre el universo entero) y la entrada cae
// en la carpeta del destino, la entrada va a la MISMA categoría. Por NOMBRE no hay carpeta conocida: la
// entrada se mueve si cae en una cuenta de convención `activo` (una cuenta tuya del ledger; una tarjeta
// no lo es). Se mueve sólo lo que nadie reclamó o
// lo que la TAXONOMÍA puso en `ingreso.transferencia` (§3.2 del informe: si no, el traspaso queda con
// una pierna mecánica y la otra ingreso, y el ingreso se infla). Una cuenta declarada SIN carpeta
// está fuera del ledger: no tiene otra pierna que mover.
//
// LAS ENTRADAS (ampliación del capitán, 2026-10-09; el REMITENTE leído, 0332 del 2026-10-14). El
// dinero que REGRESA de una cuenta tuya fuera del ledger (la de rendimiento donde guardaste la
// liquidación) trae tu nombre — en la DESCRIPCIÓN o en la COLA que el estado imprime debajo de la
// entrada (`RECIBIDO DE …` · `DEL CLIENTE …`, guardada en `transferencia_detalle` con `lado` =
// `entrada` desde el recibo 0332). Sin esto la misma liquidación se cuenta dos veces como
// ingreso. Un abono que nadie reclamó o que la TAXONOMÍA llamó `ingreso.transferencia` (tu nómina, un
// reembolso, un rendimiento NO: ya tienen nombre) y cuya descripción lleva un nombre del hogar ENTERO y
// SEGUIDO (en cualquier orden) — o cuyo REMITENTE en el detalle ES un nombre del hogar (el MISMO
// conjunto de palabras, como el beneficiario de una salida) — ⇒ `mecanica.traspaso-propio`, regla
// `remitente:nombre-propio`. Lo parcial
// sigue siendo ingreso y se cuenta. Y UN GUARD: si en una carpeta TODAS las entradas por transferencia
// (al menos `MIN_ENTRADAS_PARA_DISCRIMINAR`) llevan tu nombre, ese banco imprime al BENEFICIARIO, no a
// quien manda: el nombre no distingue nada ahí y no decide (se cuenta).
//
// LO QUE ESTO NO HACE: sólo llena huecos. Una fila que ya tiene categoría (taxonomía, regla local,
// vivienda mensual, override) no se toca; tampoco una entrada que el capitán categorizó. Una
// terminación que casa con una tarjeta Y con una cuenta declarada es AMBIGUA y no decide nada.
//
// UNA TERMINACIÓN LEÍDA POR OCR VALE. El recibo 0327 dejó a este consumidor decidir cuánto le cree:
// un dígito mal leído sólo puede (a) no casar con nada — la fila sigue por declarar, el error es
// ruidoso y seguro —, o (b) caer EXACTO sobre una de las pocas terminaciones tuyas, que exige que el
// OCR fabrique justo esos cuatro dígitos. Negarla dejaría sin efecto a las cuentas cuyos estados son
// todos de imagen. Se CUENTA aparte (`porLectura`) para que se vea cuánto descansa en OCR.
//
// PURO. LEAK-SAFE en su SALIDA: ids, categorías, la regla (`destino:tarjeta`, `destino:cuenta-propia`,
// `destino:nombre-propio`, `concepto:<token de la taxonomía>`) y conteos. La terminación, el
// beneficiario, el concepto y tu nombre se COMPARAN adentro y jamás salen.

import { categorizar } from "./categorizar.mjs";
import { terminacionesCasan } from "./terminaciones.mjs";

/** Qué categoría da cada clase de destino. Si la taxonomía no la tiene, esa clase no decide nada. */
export const CATEGORIA_DE_DESTINO = Object.freeze({
  tarjeta: "mecanica.pago-deuda",
  "cuenta-propia": "mecanica.traspaso-propio",
  "nombre-propio": "mecanica.traspaso-propio",
});
/** Cuántas palabras hacen un nombre COMPLETO (nombre + apellido): una sola coincide sólo en parte. */
export const MIN_PALABRAS_NOMBRE = 2;
/** Con tantas entradas por transferencia en una carpeta, TODAS con tu nombre, el nombre es el del beneficiario. */
export const MIN_ENTRADAS_PARA_DISCRIMINAR = 3;
/** La única categoría de la TAXONOMÍA que la otra pierna puede perder (§3.2 del informe). */
export const ENTRADA_QUE_SE_MUEVE = "ingreso.transferencia";
export const ORIGEN_DESTINO = "destino";

/** La identidad de un beneficiario para agrupar: NFC, minúsculas, espacios colapsados. */
export function normalizarBeneficiario(nombre) {
  if (typeof nombre !== "string") return null;
  const n = nombre.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  return n || null;
}

/** Las palabras de un nombre: sin acentos, sin caja, sin puntuación ni dígitos. `[]` si no es texto. */
export function palabrasDeNombre(nombre) {
  if (typeof nombre !== "string") return [];
  return nombre.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
}

/**
 * Los nombres del hogar contra los que se casa un beneficiario: los DECLARADOS (`nombres_propios`) y las
 * ETIQUETAS de los participantes que ya son un nombre completo. Cada uno como sus palabras ORDENADAS
 * (el orden de un banco no es el de otro). Repetidos se cuentan una vez.
 * @param declarados [{participante, nombre}] · @param participantes [etiqueta]
 * @returns {string[][]}
 */
export function nombresDelHogar({ declarados = [], participantes = [] } = {}) {
  const vistos = new Map();
  for (const n of [...declarados.map((d) => d?.nombre), ...participantes]) {
    const p = palabrasDeNombre(n).sort();
    if (p.length >= MIN_PALABRAS_NOMBRE) vistos.set(p.join(" "), p);
  }
  return [...vistos.values()];
}

/**
 * ¿El beneficiario es uno de los nombres del hogar? `"propio"` si tiene EXACTAMENTE las mismas palabras
 * (en cualquier orden) que uno; `"parecido"` si comparte dos o más con alguno sin ser el mismo (un
 * pariente, un nombre a medias, una palabra de más: no se adivina); si no, `null`.
 */
export function compararNombre(beneficiario, nombres = []) {
  const b = palabrasDeNombre(beneficiario).sort();
  if (!b.length || !nombres.length) return null;
  const clave = b.join(" ");
  if (nombres.some((n) => n.join(" ") === clave)) return "propio";
  const comunes = (n) => { const resto = [...b]; let k = 0; for (const w of n) { const i = resto.indexOf(w); if (i >= 0) { resto.splice(i, 1); k += 1; } } return k; };
  return nombres.some((n) => comunes(n) >= MIN_PALABRAS_NOMBRE) ? "parecido" : null;
}

/**
 * ¿La DESCRIPCIÓN de una entrada lleva un nombre del hogar? `"propio"` si lleva TODAS las palabras de uno,
 * SEGUIDAS (en cualquier orden); `"parecido"` si lleva dos o más de alguno sin eso; si no, `null`.
 */
export function nombreEnTexto(texto, nombres = []) {
  const t = palabrasDeNombre(texto);
  if (!t.length || !nombres.length) return null;
  for (const n of nombres) {
    const clave = n.join(" ");
    for (let i = 0; i + n.length <= t.length; i++) if (t.slice(i, i + n.length).sort().join(" ") === clave) return "propio";
  }
  return nombres.some((n) => n.filter((w) => t.includes(w)).length >= MIN_PALABRAS_NOMBRE) ? "parecido" : null;
}

/**
 * La clase del destino de una terminación.
 * @param tarjetas [{institucion, terminacion}] lo que imprimen tus estados (`leerTerminaciones`)
 * @param cuentasPropias [{terminacion, institucion?}] lo que declaraste
 * @returns {{clase:"tarjeta"|"cuenta-propia"|"ambiguo"|null, instituciones:string[]}}
 */
export function claseDeDestino(terminacion, { tarjetas = [], cuentasPropias = [], convenciones = new Map() } = {}) {
  if (!terminacion) return { clase: null, instituciones: [] };
  const deTarjeta = [...new Set(tarjetas
    .filter((t) => convenciones.get(t.institucion) === "deuda" && terminacionesCasan(terminacion, t.terminacion))
    .map((t) => t.institucion))].sort();
  const cuentas = cuentasPropias.filter((c) => terminacionesCasan(terminacion, c.terminacion));
  if (deTarjeta.length && cuentas.length) return { clase: "ambiguo", instituciones: [] };
  if (deTarjeta.length) return { clase: "tarjeta", instituciones: deTarjeta };
  if (cuentas.length) return { clase: "cuenta-propia", instituciones: [...new Set(cuentas.map((c) => c.institucion).filter(Boolean))].sort() };
  return { clase: null, instituciones: [] };
}

export function resumenVacio() {
  return { conDetalle: 0, yaConCategoria: 0, aTarjeta: 0, aCuentaPropia: 0, aTiMismo: 0, porConcepto: 0, piernas: 0, ambiguos: 0, aTercero: 0, parecidos: 0, sinDestino: 0, nombresConocidos: 0, entradasPropias: 0, entradasParecidas: 0, entradasSinDiscriminar: 0, porLectura: { texto: 0, ocr: 0 } };
}

/** Los orígenes que RECLAMAN una fila por estructura (otra capa ya la hizo pierna de un hecho). */
export const ORIGENES_QUE_RECLAMAN = Object.freeze(["par", ORIGEN_DESTINO]);

/**
 * POR QUÉ una entrada con tu nombre NO se movió (recibo 0330, diagnóstico; no decide nada). Sólo existe
 * con un nombre del hogar: sin él el resumen es el de siempre, byte a byte.
 *  · `conTuNombre`: los abonos del libro cuya DESCRIPCIÓN lleva tu nombre (`propio`) o se le parece.
 *  · `conCategoria[origen][categoria]`: los que se SALTARON por tener ya categoría. El origen es
 *    `taxonomia`, `local:<n>` (tu regla #n), `manual` (tu corrección: corre DESPUÉS y manda) o la capa
 *    que la puso; la categoría es un id de la taxonomía.
 *  · `reclamadas[origen][categoria]`: los que otra capa ya hizo pierna de un hecho (el PAR de traspaso,
 *    o la otra pierna de una salida que este mismo destino decidió).
 *  · `conDetalle` / `nombreSoloEnDetalle`: abonos con detalle de transferencia en el libro, y de ésos los
 *    que llevan tu nombre en el beneficiario o el concepto y NO en la descripción. Desde el recibo 0332
 *    la ingesta guarda el detalle de las DOS puntas, y un abono con tu nombre sólo ahí, que nadie
 *    reclamó, SE MUEVE (lo cuenta `entradasPropias`): estos conteos describen el campo, no un «por qué no».
 * Lo que cae en la lista de siempre (movible, sin reclamar) ya lo cuentan `entradasPropias`,
 * `entradasParecidas` y `entradasSinDiscriminar`: aquí no se repite.
 */
export function diagnosticoVacio() {
  return { conTuNombre: { propio: 0, parecido: 0 }, conCategoria: {}, reclamadas: {}, conDetalle: 0, nombreSoloEnDetalle: 0 };
}

function contarEn(mapa, origen, categoria, como) {
  const porCat = (mapa[origen] ??= {});
  const n = (porCat[categoria] ??= { propio: 0, parecido: 0 });
  n[como] += 1;
}

/**
 * Aplica el destino sobre lo que ya dijeron las capas de arriba.
 *
 * @param filas [{id, monto_centavos, institucion}]
 * @param actual (id) → {categoria, origen} lo que la fila tiene AHORA (base + lo que la capa 3 ya puso)
 * @param editable (id) → boolean: ¿lo dijo la taxonomía o nadie? (lo del capitán no se toca)
 * @param detalles Map id → {terminacion, beneficiario, concepto, lectura, lado}
 * @param pares [{salida, entrada}] de `emparejarTraspasos` sobre el universo entero
 * @param nombresPropios [{participante, nombre}] lo que declaraste · @param participantes [etiqueta] del modelo
 * @param correccion (id) → la categoría de TU corrección de esa fila, o null (sólo para el diagnóstico:
 *   las correcciones corren después, en la capa 4)
 * @returns {{porId: Map, resumen: Object}}
 */
export function aplicarDestino({ filas, actual, editable, tax, convenciones = new Map(), detalles, tarjetas = [], cuentasPropias = [], nombresPropios = [], participantes = [], pares = [], correccion = () => null }) {
  const porId = new Map();
  const resumen = resumenVacio();
  const nombres = nombresDelHogar({ declarados: nombresPropios, participantes });
  resumen.nombresConocidos = nombres.length;
  const sin = tax?.sin_categoria;
  const catDe = (id) => (tax?.categorias || []).find((c) => c.id === id) || null;
  const porIdFila = new Map(filas.map((f) => [f.id, f]));
  const parDeSalida = new Map(pares.map((p) => [p.salida, p.entrada]));
  const poner = (id, c, regla) => porId.set(id, { categoria: c.id, meta: c.meta ?? null, regla, origen: ORIGEN_DESTINO });
  // La entrada del PAR de una salida decidida, si `cae` donde el destino dice. Se mueve sólo lo que
  // nadie reclamó o lo que la TAXONOMÍA puso en `ingreso.transferencia` (lo del capitán ya tiene
  // categoría y no viene de la taxonomía: nunca es «libre» ni se mueve).
  const otraPierna = (salida, c, regla, cae) => {
    const e = porIdFila.get(parDeSalida.get(salida));
    if (!e || !cae(e)) return;
    const aE = actual(e.id);
    const libre = !aE || aE.categoria === sin;
    const deTaxonomia = aE?.origen === "taxonomia" && aE.categoria === ENTRADA_QUE_SE_MUEVE;
    if (libre || deTaxonomia) { poner(e.id, c, regla); resumen.piernas += 1; }
  };

  for (const f of filas) {
    const d = detalles.get(f.id);
    if (!d || !(f.monto_centavos < 0)) continue;
    resumen.conDetalle += 1;
    const a = actual(f.id);
    if (!editable(f.id) || (a && a.categoria !== sin)) { resumen.yaConCategoria += 1; continue; }

    const destino = claseDeDestino(d.terminacion, { tarjetas, cuentasPropias, convenciones });
    if (destino.clase === "ambiguo") { resumen.ambiguos += 1; continue; }
    const c = destino.clase ? catDe(CATEGORIA_DE_DESTINO[destino.clase]) : null;
    if (c) {
      const regla = `destino:${destino.clase}`;
      poner(f.id, c, regla);
      resumen[destino.clase === "tarjeta" ? "aTarjeta" : "aCuentaPropia"] += 1;
      resumen.porLectura[d.lectura === "ocr" ? "ocr" : "texto"] += 1;
      // La otra pierna: la entrada del PAR, sólo si cae en la carpeta del destino.
      otraPierna(f.id, c, regla, (e) => destino.instituciones.includes(e.institucion));
      continue;
    }

    // El BENEFICIARIO es del hogar (recibo 0329). Su entrada, si está en el ledger, cae en una cuenta tuya.
    const comoNombre = compararNombre(d.beneficiario, nombres);
    const cn = comoNombre === "propio" ? catDe(CATEGORIA_DE_DESTINO["nombre-propio"]) : null;
    if (cn) {
      poner(f.id, cn, "destino:nombre-propio");
      resumen.aTiMismo += 1;
      otraPierna(f.id, cn, "destino:nombre-propio", (e) => convenciones.get(e.institucion) === "activo");
      continue;
    }

    // El concepto, leído por la taxonomía del lado que la fila es (un cargo).
    if (d.concepto) {
      const r = categorizar(d.concepto, tax, { lado: "cargo" });
      const cc = r.categoria !== sin ? catDe(r.categoria) : null;
      if (cc) { poner(f.id, cc, `concepto:${r.regla}`); resumen.porConcepto += 1; continue; }
    }
    if (normalizarBeneficiario(d.beneficiario)) {
      resumen.aTercero += 1;
      if (comoNombre === "parecido") resumen.parecidos += 1;
    }
    else resumen.sinDestino += 1;
  }

  // LAS ENTRADAS con tu nombre en la descripción o en el REMITENTE del detalle (0332), por carpeta
  // (el guard del beneficiario es por banco).
  // (Lo del capitán ya tiene categoría y no viene de la taxonomía: nunca es movible.)
  const movible = (a) => !a || a.categoria === sin || (a.origen === "taxonomia" && a.categoria === ENTRADA_QUE_SE_MUEVE);
  if (nombres.length) resumen.diagnosticoEntradas = diagnosticarEntradas({ filas, actual, movible, porId, detalles, nombres, correccion });
  const ce = nombres.length ? catDe(CATEGORIA_DE_DESTINO["nombre-propio"]) : null;
  const porCarpeta = new Map();
  for (const f of ce ? filas : []) {
    if (!(f.monto_centavos > 0) || porId.has(f.id) || !movible(actual(f.id))) continue;
    // Tu nombre puede estar en la DESCRIPCIÓN (entero y seguido) o sólo en el REMITENTE del detalle
    // (la cola `DEL CLIENTE …` de la entrada, `lado` = `entrada`; recibo 0332). La descripción gana.
    const d = detalles.get(f.id);
    const como = nombreEnTexto(f.descripcion, nombres)
      ?? (d?.lado === "entrada" ? compararNombre(d.beneficiario, nombres) : null);
    const lista = porCarpeta.get(f.institucion) ?? [];
    lista.push({ f, como });
    porCarpeta.set(f.institucion, lista);
  }
  for (const lista of porCarpeta.values()) {
    if (lista.length >= MIN_ENTRADAS_PARA_DISCRIMINAR && lista.every((x) => x.como === "propio")) { resumen.entradasSinDiscriminar += lista.length; continue; }
    for (const { f, como } of lista) {
      if (como === "propio") { poner(f.id, ce, "remitente:nombre-propio"); resumen.entradasPropias += 1; }
      else if (como === "parecido") resumen.entradasParecidas += 1;
    }
  }
  return { porId, resumen };
}

/**
 * El diagnóstico de las entradas (ver `diagnosticoVacio`). Corre ANTES de que se muevan las entradas:
 * lo que hay en `porId` es sólo lo que decidieron las salidas (y sus otras piernas).
 */
function diagnosticarEntradas({ filas, actual, movible, porId, detalles, nombres, correccion }) {
  const dx = diagnosticoVacio();
  // Tu regla se nombra por su número (`local:<n>`, el de `ver`); el resto, por la capa.
  const origenDe = (a) => (a.origen === "local" && /^local:\d+$/.test(a.regla ?? "") ? a.regla : a.origen ?? "ninguna");
  for (const f of filas) {
    if (!(f.monto_centavos > 0)) continue;
    const como = nombreEnTexto(f.descripcion, nombres);
    const d = detalles?.get(f.id);
    if (d) {
      dx.conDetalle += 1;
      if (!como && (nombreEnTexto(d.beneficiario, nombres) || nombreEnTexto(d.concepto, nombres))) dx.nombreSoloEnDetalle += 1;
    }
    if (!como) continue;
    dx.conTuNombre[como] += 1;
    const a = actual(f.id);
    const mia = porId.get(f.id);
    if (!mia && movible(a)) continue; // la lista de siempre: ya la cuentan sus contadores
    const c = correccion(f.id);
    if (c) contarEn(dx.conCategoria, "manual", c, como);
    else if (mia) contarEn(dx.reclamadas, ORIGEN_DESTINO, mia.categoria, como);
    else if (ORIGENES_QUE_RECLAMAN.includes(a.origen)) contarEn(dx.reclamadas, a.origen, a.categoria, como);
    else contarEn(dx.conCategoria, origenDe(a), a.categoria, como);
  }
  return dx;
}
