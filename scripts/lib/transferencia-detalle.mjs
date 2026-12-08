// transferencia-detalle — A DÓNDE fue una transferencia de SALIDA y DE QUIÉN vino una ENTRADA,
// leído de los renglones que el estado de `santander-débito` imprime DEBAJO del movimiento. PURO.
// (recibo 0327; PR-4 del informe del lado contradicho; D4 = (a) del capitán, 2026-10-09. La ENTRADA,
// recibo 0332: opción (a) del capitán, 2026-10-14 — el remitente se guarda como hoy se guarda el
// beneficiario.)
//
// POR QUÉ EXISTE. El texto del movimiento dice POR DÓNDE salió el dinero (`PAGO TRANSFERENCIA SPEI
// HORA …`), no A DÓNDE; y de una entrada dice QUE llegó (`ABONO TRANSFERENCIA SPEI …`), no DE QUIÉN.
// El banco imprime el destino (o el remitente) en renglones sin fecha ni importe que la ingesta
// tiraba; el sondeo (recibo 0325) lo midió sobre los estados del capitán: de 29 salidas, 26 con
// renglones debajo, 12 con el destino completo y 22 con concepto. Esto los LEE, a una tabla aparte
// (`transferencia_detalle`, migración 0043; la columna `lado`, 0044). No cambia ninguna categoría:
// eso es el PR-5 (y para la entrada, el 0332).
//
// LA COLA ES LA DEL SONDEO. Qué renglones son «los de debajo» de un movimiento lo decide
// `movimientosConCola` (`sondeo-transferencias.mjs`) — una definición, la que se midió. Acá sólo se
// decide qué DICE cada renglón.
//
// EL BLOQUE SE LEE DE ARRIBA ABAJO Y TERMINA EN EL PRIMER RENGLÓN QUE NO ES DETALLE. La cola de la
// última fila de una página puede traer el pie de PÁGINA pegado (el sondeo lo cuenta aparte, `hasta
// el fin de la página`), y un pie puede imprimir «CUENTA <número>»: leído, ataría la cuenta del
// propio estado como destino. Un renglón que no se reconoce cierra el bloque; lo que viene después no
// se lee. De cada clase gana el PRIMER renglón.
//
// MINIMIZACIÓN, DECIDIDA POR EL CAPITÁN Y HECHA ACÁ (y repetida en los CHECK de la tabla):
//   · la cuenta destino sale SÓLO como su terminación de 4 dígitos; el número entero no sale de
//     `renglonDeDetalle`;
//   · el RFC, el IVA, la referencia y la clave de rastreo se RECONOCEN (para que no cierren el
//     bloque) y se TIRAN; del rastreo queda sólo que existió (`con_rastreo`);
//   · el beneficiario no lleva dígitos (la marca «(1)» del aviso tampoco); el concepto no lleva un
//     token con 4 o más dígitos (una cuenta, un teléfono, un RFC tecleado por quien envió);
//   · el beneficiario es un nombre de persona o empresa: vive sólo en el libro local. Nada de este
//     módulo lo imprime; los CLI cuentan.

import { movimientosConCola, tieneFormaDeTransferencia, PERFIL_SONDEABLE } from "./sondeo-transferencias.mjs";

/** El único perfil cuyo detalle se lee: el que el sondeo midió (columna RETIRO = la salida, §A2). */
export const PERFIL_CON_DETALLE = PERFIL_SONDEABLE;

/** Motivos cerrados de un estado cuyo detalle no se pudo leer. */
export const MOTIVOS_DETALLE = Object.freeze({
  PERFIL_FUERA_DE_ALCANCE: "perfil-fuera-de-alcance",
  SIN_COLUMNAS: "encabezado-de-columnas-ausente",
});

/** Los campos de un detalle, en el orden de la tabla. */
export const CAMPOS_DE_DETALLE = Object.freeze(["banco", "terminacion", "beneficiario", "concepto", "con_rastreo"]);

const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const clave = (t) => sinAcentos(t).replace(/[^a-z0-9]/g, "");
const digitos = (t) => (String(t).match(/\d/g) || []).join("");

/** Un token con la puntuación de los bordes quitada (`(PRUEBA,` → `PRUEBA`). "" si no queda nada. */
const limpio = (t) => String(t).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Las palabras de un NOMBRE (banco, beneficiario): sin dígitos y sin la marca `(1)` del aviso. */
function nombre(tokens) {
  const out = [];
  for (const t of tokens) {
    if (/^\(.{0,3}\)$/.test(t)) continue; // la marca del aviso, «(1)» y sus lecturas OCR «(l)»
    const w = limpio(t);
    if (w === "" || /\d/.test(w)) continue;
    out.push(w);
  }
  return out.length ? out.join(" ") : null;
}

/** Las palabras del CONCEPTO: sin un token con 4 o más dígitos (puede ser una cuenta o un RFC). */
function concepto(tokens) {
  const out = [];
  for (const t of tokens) {
    const w = limpio(t);
    if (w === "" || digitos(w).length >= 4) continue;
    out.push(w);
  }
  return out.length ? out.join(" ") : null;
}

/** El índice de la primera clave de `claves` entre los primeros `hasta` tokens, o -1. */
function indiceDeClave(ks, claves, hasta) {
  for (let i = 0; i < Math.min(ks.length, hasta); i++) if (claves.includes(ks[i])) return i;
  return -1;
}

/**
 * Qué es UN renglón de la cola: `{tipo, valor}` o null si no es un renglón de detalle. Los tipos son
 * cerrados: `banco` · `cuenta` (valor = la TERMINACIÓN, o null con menos de 4 dígitos) ·
 * `beneficiario` · `concepto` · `rastreo` · `aviso` · `referencia` (los tres últimos, sin valor).
 * Las formas salen del sondeo (recibo 0325), sin un valor: «enviado a ·», «· cuenta #»,
 * «al cliente · de · #», «# dato no verificado por esta institucion», «clave de rastreo #»,
 * «ref #», «rfc # iva # ref #», «concepto · #». De la ENTRADA (0332): «recibido de ·» es el banco
 * de quien manda; «de la cuenta #» y «del cliente ·» caen en los índices de siempre.
 */
export function renglonDeDetalle(tokens) {
  const toks = tokens.filter((t) => clave(t) !== "");
  const ks = toks.map(clave);
  if (!ks.length) return null;
  // El orden es la decisión: el concepto lo teclea quien envía y puede decir «transferencia a …» o
  // «cuenta …»; si abre el renglón, es concepto.
  if (indiceDeClave(ks, ["concepto"], 1) === 0) return { tipo: "concepto", valor: concepto(toks.slice(1)) };
  const env = indiceDeClave(ks, ["enviado", "envio"], 2);
  if (env >= 0 && ks[env + 1] === "a") return { tipo: "banco", valor: nombre(toks.slice(env + 2)) };
  // La ENTRADA: «RECIBIDO DE <banco>» es el banco de QUIEN MANDA (recibo 0332).
  const rec = indiceDeClave(ks, ["recibido"], 2);
  if (rec >= 0 && ks[rec + 1] === "de") return { tipo: "banco", valor: nombre(toks.slice(rec + 2)) };
  const cta = indiceDeClave(ks, ["cuenta", "clabe"], 3);
  // Un renglón de cuenta trae un NÚMERO tras el rótulo («ESTADO DE CUENTA» a secas no es uno).
  if (cta >= 0 && digitos(toks[cta + 1] ?? "")) {
    // Los dígitos de los tokens CONSECUTIVOS que siguen al rótulo (una CLABE que el OCR partió en
    // dos sigue siendo una); el primero sin dígitos corta. Sale la terminación y nada más.
    let ds = "";
    for (const t of toks.slice(cta + 1)) {
      const d = digitos(t);
      if (!d) break;
      ds += d;
    }
    return { tipo: "cuenta", valor: ds.length >= 4 ? ds.slice(-4) : null };
  }
  const cli = indiceDeClave(ks, ["cliente", "beneficiario"], 3);
  if (cli >= 0) {
    // El aviso puede venir en el mismo renglón: el nombre termina donde empieza «DATO NO …».
    let resto = toks.slice(cli + 1);
    const corte = resto.findIndex((t, i) => clave(t) === "dato" && clave(resto[i + 1] ?? "") === "no");
    if (corte >= 0) resto = resto.slice(0, corte);
    return { tipo: "beneficiario", valor: nombre(resto) };
  }
  if (ks.includes("rastreo")) return { tipo: "rastreo", valor: null };
  if (ks.includes("verificado") && ks.includes("institucion")) return { tipo: "aviso", valor: null };
  if (indiceDeClave(ks, ["ref", "referencia", "rfc", "iva"], 2) >= 0) return { tipo: "referencia", valor: null };
  return null;
}

/**
 * El detalle de UNA cola: `{banco, terminacion, beneficiario, concepto, con_rastreo}` o null si no
 * trae ningún dato (el rastreo solo no es un dato: no dice a dónde fue el dinero).
 * @param {string[][]} cola  los renglones de debajo del movimiento, como tokens
 */
export function detalleDeCola(cola) {
  const d = { banco: null, terminacion: null, beneficiario: null, concepto: null, con_rastreo: 0 };
  const visto = new Set();
  for (const tokens of cola) {
    const r = renglonDeDetalle(tokens);
    if (r === null) break; // el bloque terminó: lo de después (un pie de página) no se lee
    if (r.tipo === "rastreo") { d.con_rastreo = 1; continue; }
    if (visto.has(r.tipo)) continue;
    visto.add(r.tipo);
    if (r.tipo === "banco") d.banco = r.valor;
    else if (r.tipo === "cuenta") d.terminacion = r.valor;
    else if (r.tipo === "beneficiario") d.beneficiario = r.valor;
    else if (r.tipo === "concepto") d.concepto = r.valor;
  }
  return d.banco || d.terminacion || d.beneficiario || d.concepto ? d : null;
}

/**
 * El detalle de cada transferencia de un estado, por la `ref` del movimiento (la misma de
 * `extraerMovimientos`). Una salida es la columna RETIRO y una entrada la columna DEPÓSITO (§A2),
 * con forma de transferencia (la definición del sondeo). Las DOS se leen (recibo 0332): la entrada
 * nombra a quien te pagó — el remitente se guarda en las mismas columnas que el beneficiario de una
 * salida, y `lado` dice de qué punta cayó, para que ninguna superficie confunda al que manda con el
 * que recibe.
 *
 * @returns {{ok:true, salidas:number, entradas:number, porRef: Map<string,{descripcion:string, centavos:number, detalle:object, lado:"salida"|"entrada"}>}
 *          | {ok:false, motivo:string}}
 */
export function detallesDelEstado(paginas, { perfil } = {}) {
  if (perfil?.id !== PERFIL_CON_DETALLE) return { ok: false, motivo: MOTIVOS_DETALLE.PERFIL_FUERA_DE_ALCANCE };
  const cols = perfil.calibrar(paginas);
  if (!cols?.ok) return { ok: false, motivo: cols?.motivo || MOTIVOS_DETALLE.SIN_COLUMNAS };
  const limite = perfil.limiteDeDetalle(paginas);
  const porRef = new Map();
  let salidas = 0;
  let entradas = 0;
  for (const m of movimientosConCola(paginas, { perfil, cols, limite }).movimientos) {
    const tokens = m.palabras.map((w) => w.texto);
    const pos = { pagina: m.pagina, fila: m.fila };
    const centavos = perfil.leerCentavos(tokens, m.palabras, cols, pos);
    const descripcion = perfil.leerDescripcion(tokens, m.palabras, cols, pos);
    if (!(centavos != null && centavos !== 0 && tieneFormaDeTransferencia(descripcion))) continue;
    const lado = centavos < 0 ? "salida" : "entrada";
    if (lado === "salida") salidas += 1; else entradas += 1;
    const detalle = detalleDeCola(m.cola);
    if (detalle) porRef.set(m.ref, { descripcion, centavos, detalle, lado });
  }
  return { ok: true, salidas, entradas, porRef };
}

/**
 * El detalle atado a las FILAS que se van a guardar (o que se releyeron). Se ata por la `ref` y SÓLO
 * si la fila es la misma que el detalle vio: misma descripción y mismo importe. Una fila que otra
 * lectura cambió (el árbitro de §DL, una reconstrucción) no recibe a ciegas el detalle de su ref.
 *
 * @returns {{ok:boolean, motivo?:string, salidas:number, entradas:number, pares:Array<{i:number, detalle:object, lado:string}>, sin_casar:number}}
 */
export function detallesParaFilas(paginas, filas, { perfil } = {}) {
  const d = detallesDelEstado(paginas, { perfil });
  if (!d.ok) return { ok: false, motivo: d.motivo, salidas: 0, entradas: 0, pares: [], sin_casar: 0 };
  const pares = [];
  let sinCasar = 0;
  filas.forEach((f, i) => {
    const x = f.ref != null ? d.porRef.get(f.ref) : null;
    if (!x) return;
    if (f.descripcion === x.descripcion && f.monto_centavos === x.centavos) pares.push({ i, detalle: x.detalle, lado: x.lado });
    else sinCasar += 1;
  });
  return { ok: true, salidas: d.salidas, entradas: d.entradas, pares, sin_casar: sinCasar };
}

const llave = (f) => `${f.fecha}|${f.descripcion}|${f.monto_centavos}`;

/**
 * El RELLENO de lo ya ingerido: cada par (fila releída, detalle) se casa con la fila del LIBRO por
 * (fecha, descripción, importe) — la llave de `linea_hash` sin el ordinal, para que una fila
 * reinstalada antes no corra a todas las demás. Única o nada: 0 ⇒ `sin_casar`, 2+ ⇒ `ambiguos`.
 *
 * @param {Array<{i:number, detalle:object, lado:string}>} pares   de `detallesParaFilas`
 * @param {Array} filas  las filas releídas (las que indexa `pares[].i`)
 * @param {Array<{fecha, descripcion, monto_centavos, linea_hash}>} libro  las del estado en el libro
 */
export function casarConElLibro(pares, filas, libro) {
  const porLlave = new Map();
  for (const l of libro) {
    const k = llave(l);
    porLlave.set(k, [...(porLlave.get(k) || []), l.linea_hash]);
  }
  const casados = [];
  let sinCasar = 0;
  let ambiguos = 0;
  for (const { i, detalle, lado } of pares) {
    const hs = porLlave.get(llave(filas[i])) || [];
    if (hs.length === 1) casados.push({ linea_hash: hs[0], detalle, lado });
    else if (hs.length === 0) sinCasar += 1;
    else ambiguos += 1;
  }
  return { casados, sin_casar: sinCasar, ambiguos };
}

/** Conteos por campo de una lista de detalles (para las CLI: sólo cuántos traen cada dato). */
export function conteoPorCampo(detalles) {
  const c = { banco: 0, terminacion: 0, beneficiario: 0, concepto: 0, con_rastreo: 0 };
  for (const d of detalles) for (const k of CAMPOS_DE_DETALLE) if (d[k]) c[k] += 1;
  return c;
}
