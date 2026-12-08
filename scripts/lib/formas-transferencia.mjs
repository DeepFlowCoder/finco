// formas-transferencia — el CENSO de las transferencias que la taxonomía no sabe nombrar, sólo con
// conteos (PR-1 del informe `finanzas-transferencias-lado-contradicho`, §6.1; recibo 0326).
//
// POR QUÉ EXISTE. `probar` dice «N movimiento(s) POR DECLARAR» con el motivo
// `lado-contradicho:ingreso.transferencia`: cargos que sólo casa una regla del lado que ENTRA
// (`spei`, `abono`, `deposito`). Ese número es sólo una parte de la población: la misma
// transferencia de salida con el `SPEI` mal leído por el OCR (`SPEl`, `SPE|`…) cae «sin regla», y la
// que dice `pago transf` sin `spei` también. Antes de decidir nada (D1…D5 del informe) hay que MEDIR
// qué forma tienen, qué señales traen y qué camino que ya existe las absorbe (`grupos`, `sueltas`).
// El capitán lo corre sobre su ledger y la salida se le puede pasar al agente: por eso no lleva
// una sola descripción ni un solo importe.
//
// LAS TRES SUBPOBLACIONES, reportadas APARTE (lado `cargo`; con `abono`, el espejo):
//   (i)   `reclamadas` — cargo: por declarar por `ingreso.transferencia` (el MISMO conteo de
//         `probar`); abono: lo que la TAXONOMÍA puso en `ingreso.transferencia`.
//   (ii)  `gemelas` — sin categoría y sin motivo, pero con el SPEI normalizado (`normalizarSpei`)
//         caerían en (i). Son las gemelas OCR.
//   (iii) `sinSpei` — sin categoría, sin motivo, y su forma dice `transf`/`transferencia`.
// Lo por declarar por OTRA categoría se cuenta en una línea (`porDeclararOtras`) y nada más.
//
// LA FORMA (`mascaraDeForma`): cada palabra del VOCABULARIO CERRADO (`VOCABULARIO_DE_FORMATO` de
// `descriptor.mjs` + `DETALLE_SPEI`) queda igual; lo que lleva dígitos es `#`; toda otra palabra es
// `·`; las corridas iguales se colapsan. FAIL-CLOSED: una máscara se EMITE sólo si cada token es del
// vocabulario, `#` o `·` (`mascaraEsSegura`); si no, se cuenta como `negadas` y no sale.
//
// PURO: sin fs, sin ledger, sin red. Los importes, las terminaciones y los textos se COMPARAN
// adentro; lo que sale son conteos, máscaras, ids de categoría, tokens de la taxonomía (trackeada),
// carpetas (la clave del ledger) y meses `AAAA-MM`.

import { normalizarDescripcion } from "./proponer.mjs";
import { normalizarSpei, VOCABULARIO_DE_FORMATO, MARCADORES_DE_BENEFICIARIO } from "./descriptor.mjs";
import { palabrasSignificativas, agruparResiduo } from "./grupos-residuo.mjs";
import { categorizar } from "./categorizar.mjs";
import { emparejarTraspasos } from "./emparejar.mjs";
import { colaDeDigitos, terminacionesCasan } from "./terminaciones.mjs";

/** La categoría que reclama las transferencias (la del informe). */
export const CATEGORIA_TRANSFERENCIA = "ingreso.transferencia";

/**
 * Palabras del DETALLE de un SPEI que un banco imprime alrededor del movimiento. Lista CERRADA y
 * genérica (no nombra a nadie): se suman al vocabulario de formato sólo para dibujar la máscara.
 */
export const DETALLE_SPEI = Object.freeze(new Set(["enviado", "envio", "recibido", "banco", "cliente", "rastreo", "ref", "concepto", "a", "de", "al"]));

/** Una máscara con n = 1 no se muestra sola: se pliega aquí. */
export const OTRAS = "otras";

const NUMERO = "#";
const OTRA = "·";

const esDelVocabulario = (w) => VOCABULARIO_DE_FORMATO.has(w) || DETALLE_SPEI.has(w);

/**
 * La FORMA de una descripción: vocabulario cerrado tal cual, `#` por lo que lleva dígitos, `·` por
 * toda otra palabra, corridas colapsadas. Sobre el texto de agrupar (SPEI normalizado, sin el
 * prefijo de fecha de amex), en minúsculas y sin puntuación. Vacía ⇒ "".
 */
export function mascaraDeForma(descripcion) {
  const tokens = normalizarDescripcion(descripcion).split(" ").filter(Boolean)
    .map((w) => (/\p{N}/u.test(w) ? NUMERO : esDelVocabulario(w) ? w : OTRA));
  const out = [];
  for (const t of tokens) if (!((t === NUMERO || t === OTRA) && out.at(-1) === t)) out.push(t);
  return out.join(" ");
}

/** ¿Cada token de la máscara es del vocabulario cerrado, `#` o `·`? Sólo entonces sale. */
export function mascaraEsSegura(mascara) {
  const tokens = String(mascara ?? "").split(" ");
  return tokens.length > 0 && tokens.every((t) => t === NUMERO || t === OTRA || esDelVocabulario(t));
}

const RE_BENEFICIARIO = MARCADORES_DE_BENEFICIARIO.map((m) => new RegExp(`(?:^| )${m.trim()} \\S`));

/**
 * Las SEÑALES de una fila, como booleanos. `terminaciones` = las terminaciones de tarjeta que el
 * libro conoce (strings): se comparan adentro y jamás salen.
 */
export function senalesDeFila(descripcion, { terminaciones = [] } = {}) {
  const crudo = normalizarSpei(String(descripcion ?? "")).toLowerCase();
  const norm = normalizarDescripcion(descripcion);
  const palabras = norm.split(" ");
  // La hora `hh:mm:ss` son corridas de dos dígitos: nunca llega a «número de 4+».
  const numeros = crudo.match(/\d+/g) ?? [];
  const largos = numeros.filter((n) => n.length >= 4);
  return {
    beneficiario: RE_BENEFICIARIO.some((re) => re.test(norm)),
    horaOCodi: palabras.includes("hora") || palabras.includes("codi"),
    numero4: largos.length > 0,
    terminaTuya: largos.some((n) => terminaciones.some((t) => terminacionesCasan(colaDeDigitos(n), String(t)))),
    numero10: numeros.some((n) => n.length >= 10),
    nombra: palabrasSignificativas(descripcion).length > 0,
  };
}

export const SENALES = Object.freeze(["beneficiario", "horaOCodi", "numero4", "terminaTuya", "numero10", "nombra"]);

/**
 * El TOKEN de la taxonomía con que `ingreso.transferencia` reclama el texto (`spei`, `abono`,
 * `deposito`…), recalculado del lado que entra. Si la reclama otra cosa, `otra`.
 */
export function tokenQueReclama(descripcion, tax) {
  const r = categorizar(descripcion, tax, { lado: "abono" });
  const cat = (tax?.categorias || []).find((c) => c.id === CATEGORIA_TRANSFERENCIA);
  return r.categoria === CATEGORIA_TRANSFERENCIA && (cat?.reglas || []).includes(r.regla) ? r.regla : "otra";
}

const sumar = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const ordenado = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
const porClave = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => a[0].localeCompare(b[0])));

/**
 * El CENSO. Sólo conteos.
 * @param texto        [{id, descripcion, lado, institucion}]  (`leerTransacciones`)
 * @param movimientos  [{id, fecha, institucion, monto_centavos}] (`leerMovimientosParaEstructura`)
 * @param asignaciones las de `categorizarLedger` (LA composición, la misma de `probar`)
 * @param convenciones Map institución → convención
 * @param terminaciones [string] las terminaciones de tarjeta del libro
 * @param lado         "cargo" | "abono"
 */
export function censoDeFormas({ texto, movimientos, asignaciones, tax, convenciones = new Map(), terminaciones = [], lado = "cargo" }) {
  if (lado !== "cargo" && lado !== "abono") throw new Error(`lado inválido: ${lado}`);
  const sin = tax.sin_categoria;
  const asig = new Map(asignaciones.map((a) => [a.id, a]));
  const mov = new Map(movimientos.map((m) => [m.id, m]));
  const filas = texto.map((t) => ({ ...mov.get(t.id), ...t, categoria: asig.get(t.id)?.categoria ?? sin }));

  // El camino que YA existe: la sesión de grupos sobre el residuo entero (la misma agrupación).
  const ag = agruparResiduo({ filas, tax });
  const camino = new Map();
  for (const g of ag.grupos) for (const id of g.filas) camino.set(id, g.via === "cabeza" ? "nombre" : "importe");

  // El par 1:1 sobre el universo ENTERO (restringirlo fabricaría unicidad).
  const par = emparejarTraspasos(movimientos, convenciones);
  const parDe = new Map();
  for (const p of par.pares) {
    const destino = convenciones.get(mov.get(p.entrada)?.institucion);
    parDe.set(p.salida, destino === "deuda" ? "deuda" : destino === "activo" ? "cuenta" : "otra");
    parDe.set(p.entrada, "cuenta");
  }
  for (const id of [...par.salidasAmbiguas, ...par.entradasAmbiguas]) if (!parDe.has(id)) parDe.set(id, "ambiguo");

  const reclamada = (f, a) => (lado === "cargo"
    ? a.ladoContradicho === CATEGORIA_TRANSFERENCIA
    : a.origen === "taxonomia" && a.categoria === CATEGORIA_TRANSFERENCIA);
  const sinMotivo = (a) => a.categoria === sin && a.origen == null && !a.ladoContradicho && !a.ambiguo;
  const gemela = (f) => {
    const n = normalizarSpei(f.descripcion);
    if (n === String(f.descripcion ?? "")) return false;
    const r = categorizar(n, tax, { lado });
    return lado === "cargo" ? r.ladoContradicho === CATEGORIA_TRANSFERENCIA : r.categoria === CATEGORIA_TRANSFERENCIA;
  };
  const conTransf = (m) => m.split(" ").some((t) => t === "transf" || t === "transferencia");

  const subpob = { reclamadas: [], gemelas: [], sinSpei: [] };
  let porDeclararOtras = 0;
  for (const f of filas) {
    if (f.lado !== lado) continue;
    const a = asig.get(f.id);
    if (!a) continue;
    if (reclamada(f, a)) subpob.reclamadas.push(f);
    else if (a.ladoContradicho) porDeclararOtras += 1;
    else if (sinMotivo(a) && gemela(f)) subpob.gemelas.push(f);
    else if (sinMotivo(a) && conTransf(mascaraDeForma(f.descripcion))) subpob.sinSpei.push(f);
  }

  const resumir = (lista, { reclamo }) => {
    const formas = {};
    let negadas = 0;
    const senales = Object.fromEntries(SENALES.map((s) => [s, 0]));
    const reclamo_ = {};
    const carpetas = {};
    const meses = {};
    const pares = { deuda: 0, cuenta: 0, otra: 0, ambiguo: 0, ninguno: 0 };
    const caminos = { nombre: 0, importe: 0, suelta: 0, categorizada: 0 };
    const importes = new Map();
    for (const f of lista) {
      const m = mascaraDeForma(f.descripcion);
      if (mascaraEsSegura(m)) sumar(formas, m); else negadas += 1;
      const s = senalesDeFila(f.descripcion, { terminaciones });
      for (const k of SENALES) if (s[k]) senales[k] += 1;
      if (reclamo) sumar(reclamo_, tokenQueReclama(reclamo === "normalizado" ? normalizarSpei(f.descripcion) : f.descripcion, tax));
      sumar(carpetas, f.institucion ?? "(sin carpeta)");
      sumar(meses, String(f.fecha ?? "").slice(0, 7) || "(sin fecha)");
      pares[parDe.get(f.id) ?? "ninguno"] += 1;
      caminos[f.categoria !== sin ? "categorizada" : camino.get(f.id) ?? "suelta"] += 1;
      const k = `${f.institucion ?? ""}|${Math.abs(f.monto_centavos ?? 0)}`;
      importes.set(k, (importes.get(k) || 0) + 1);
    }
    const plegadas = {};
    for (const [m, n] of Object.entries(formas)) sumar(plegadas, n === 1 ? OTRAS : m, n);
    const repetidos = [...importes.values()].filter((n) => n >= 2);
    return {
      n: lista.length,
      ...(reclamo ? { reclamo: ordenado(reclamo_) } : {}),
      formas: ordenado(plegadas),
      negadas,
      senales,
      importeRepetido: { filas: repetidos.reduce((a, b) => a + b, 0), importes: repetidos.length },
      par: pares,
      carpetas: ordenado(carpetas),
      meses: porClave(meses),
      caminos,
    };
  };

  const todas = [...subpob.reclamadas, ...subpob.gemelas, ...subpob.sinSpei];
  return {
    lado,
    reclamadas: resumir(subpob.reclamadas, { reclamo: "crudo" }),
    gemelas: resumir(subpob.gemelas, { reclamo: "normalizado" }),
    sinSpei: resumir(subpob.sinSpei, {}),
    todas: resumir(todas, {}),
    porDeclararOtras,
  };
}
