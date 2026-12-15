// grupos-residuo — la SESIÓN DE GRUPOS (P2 de la categorización): lo que falta, agrupado por la
// cabeza de su descriptor, ordenado por DINERO, para que el capitán decida de a un GRUPO y no de a
// una fila.
//
// POR QUÉ EXISTE. Tras la v4 (recibo 0236) y la vivienda por total mensual (0237), lo que queda sin
// categoría son comercios de las tarjetas y transferencias de las cuentas. El sistema NO puede
// nombrar su categoría solo — medido en el diagnóstico de categorización: inferirla por vecindad
// acierta 39% por filas —, pero sí puede juntar lo que es la misma cosa y preguntar UNA vez. Cada
// respuesta se guarda como una REGLA LOCAL ACOTADA (`categorizacion-local.mjs`, el archivo
// gitignored de D2): texto + lado + las carpetas donde vive el grupo, y el importe cuando el grupo
// es un importe.
//
// QUÉ ES UN GRUPO, y las tres decisiones que no son obvias:
//
// 1. LA CABEZA ES LA PRIMERA PALABRA QUE NOMBRA ALGO. Se descarta el formato del banco
//    (`descriptor.mjs`: SPEI y sus variantes OCR, `hora`, `pago`, el `de <mes>` de amex…), el ruido
//    legal (`proponer.mjs`), lo que lleva dígitos y lo de menos de cuatro letras (`MIN_CABEZA`). Con UNA palabra se
//    agrupa mejor que con dos (diagnóstico §4.4: 13 grupos cubren la mitad del dinero contra 28);
//    cuando dos cosas comparten su primera palabra, el capitán PARTE el grupo y la clave crece una
//    palabra. En una transferencia que imprime `transferencia a <beneficiario>`, la cabeza se busca
//    DESPUÉS de esa frase: lo de antes es formato.
// 2. SIN CABEZA, EL GRUPO ES EL IMPORTE. Una transferencia que no imprime beneficiario (la mayoría:
//    `spei hora hh:mm:ss`) no se puede agrupar por texto. Si el MISMO importe se repite en la misma
//    cuenta, es un pago recurrente y se ofrece como grupo: la regla lleva ese importe exacto (la forma
//    de la regla de mantenimiento de 0236). Un importe que sale UNA vez no es un grupo: es una fila,
//    y una fila se decide con un override por `linea_hash`, no con una regla («override ≠ regla»).
// 2b. SIN CABEZA PERO CON DESTINATARIO, EL GRUPO ES EL DESTINATARIO (recibo 0328). Cuando el estado
//    imprime a quién fue una transferencia de salida (`transferencia_detalle`, recibo 0327) y ni su
//    terminación ni su concepto la categorizaron, el BENEFICIARIO agrupa: todo lo que le mandaste a la
//    misma persona es un grupo, aunque sea una sola fila (el nombre es lo que te deja decidir). El
//    nombre NO está en la descripción, así que el grupo no se vuelve una regla de texto: se contesta
//    marcando sus filas (un override por fila, `acciones/grupos`), y sólo en la PANTALLA — el nombre
//    jamás sale a la terminal. D5 del capitán: un destinatario no se categoriza solo.
// 3. NUNCA SE PRESELECCIONA UNA CATEGORÍA. El menú son las categorías de la taxonomía que admiten el
//    lado del grupo; el sistema no sugiere ninguna.
//
// LA SIMULACIÓN, ANTES DE GUARDAR. `vistaPrevia` dice qué capturaría el texto de la regla (cuántas
// filas del grupo, cuántas de otros grupos, y a qué categoría le QUITARÍA filas que hoy ya tienen
// una — las reglas locales ganan a la taxonomía). Con la categoría elegida, quien llama recompone el
// ledger entero (la MISMA composición que escribe `categorizar`) y `efectoDeRegla` mide la
// diferencia de verdad: cuánto sube la cobertura y qué roba.
//
// PURO. LEAK-SAFE en lo que DEVUELVE para la medición (`medirPrimeros`: conteos y porcentajes); las
// claves y descripciones de los grupos son para la terminal del capitán y nada más.

import { createHash } from "node:crypto";
import { normalizarDescripcion, RUIDO_ESTRUCTURAL } from "./proponer.mjs";
import { textoParaAgrupar, esPalabraDeFormato, MARCADORES_DE_BENEFICIARIO } from "./descriptor.mjs";
import { ladoAdmite } from "./categorizar.mjs";
import { reglaCasa } from "./categorizacion-local.mjs";
import { normalizarBeneficiario } from "./destino-transferencia.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

export const VERSION_SESION = 1;
export const RUTA_SESION = rutaHogar("data/categorizacion-grupos.json");
export const NOTA_DE_REGLA = "sesion de grupos";
// Cuántos ejemplos de un grupo se muestran: suficientes para reconocerlo, pocos para leerlos.
export const EJEMPLOS = 4;

const RE_MARCADORES = MARCADORES_DE_BENEFICIARIO.map((m) => new RegExp(`(?:^| )${m.trim()}(?= )`, "g"));

/** Lo que se lee para buscar la cabeza: texto normalizado y, si hay beneficiario, lo que le sigue. */
export function regionDeClave(descripcion) {
  const t = normalizarDescripcion(textoParaAgrupar(descripcion));
  let corte = -1;
  for (const re of RE_MARCADORES) for (const m of t.matchAll(re)) corte = Math.max(corte, m.index + m[0].length);
  return corte >= 0 ? t.slice(corte).trim() : t;
}

// Una cabeza de TRES letras no nombra un comercio: es una sigla de lugar o de país, y como la regla
// casa por SUBCADENA se mete dentro de otras palabras. Medido sobre la copia: de los 20 grupos que
// más pesan, los cinco con cabeza de tres letras NUNCA encabezaban su descriptor y sus reglas le
// quitaban movimientos a hasta ocho categorías (`proponer` usa el mismo piso, `minLen` 4).
export const MIN_CABEZA = 4;

/** Las palabras que NOMBRAN algo, en orden. */
export function palabrasSignificativas(descripcion) {
  return regionDeClave(descripcion).split(" ").filter((w) =>
    w.length >= MIN_CABEZA && /^\p{L}+$/u.test(w) && !RUIDO_ESTRUCTURAL.has(w) && !esPalabraDeFormato(w));
}

/** La huella de un grupo en el archivo de la sesión: un hash, no la clave (puede ser un nombre). */
export function huella(id) {
  return createHash("sha256").update(String(id)).digest("hex").slice(0, 16);
}

const idCabeza = (lado, clave) => `t|${lado}|${clave}`;
const idDestinatario = (lado, clave) => `d|${lado}|${clave}`;
const idImporte = (lado, institucion, importe) => `i|${lado}|${institucion}|${importe}`;
const mesDe = (f) => String(f.fecha ?? "").slice(0, 7);

/**
 * Agrupa el residuo. `filas` = TODAS las filas del ledger `{id, descripcion, lado, institucion,
 * monto_centavos, fecha, categoria, beneficiario?}` (las categorizadas sólo cuentan para los totales
 * por lado). `partidos` = huellas de los grupos que el capitán partió (su clave crece una palabra).
 *
 * @returns {{grupos:Array, sueltas:{n:number, peso:number, porLado:Object}, totales:Object}}
 *   cada grupo: {id, via:"cabeza"|"destinatario"|"importe", lado, clave|null, importe|null,
 *   institucion|null, filas:number[], peso, meses, instituciones:string[], partible:boolean}
 */
export function agruparResiduo({ filas, tax, partidos = new Set() }) {
  const totales = { cargo: { total: 0, residuo: 0 }, abono: { total: 0, residuo: 0 } };
  const porId = new Map();
  const sueltas = { n: 0, peso: 0, porLado: { cargo: 0, abono: 0 } };
  const nuevo = (id, extra) => ({ id, filas: [], peso: 0, mesesSet: new Set(), inst: new Set(), masLargas: 0, ...extra });
  for (const f of filas) {
    if (f.lado !== "cargo" && f.lado !== "abono") continue;
    const peso = Math.abs(f.monto_centavos ?? 0);
    totales[f.lado].total += peso;
    if (f.categoria !== tax.sin_categoria) continue;
    totales[f.lado].residuo += peso;
    const palabras = palabrasSignificativas(f.descripcion);
    let g;
    if (palabras.length) {
      let n = 1;
      while (n < palabras.length && partidos.has(huella(idCabeza(f.lado, palabras.slice(0, n).join(" "))))) n += 1;
      const clave = palabras.slice(0, n).join(" ");
      const id = idCabeza(f.lado, clave);
      g = porId.get(id) ?? nuevo(id, { via: "cabeza", lado: f.lado, clave, importe: null, institucion: null });
      if (palabras.length > n) g.masLargas += 1;
    } else if (normalizarBeneficiario(f.beneficiario)) {
      const clave = normalizarBeneficiario(f.beneficiario);
      const id = idDestinatario(f.lado, clave);
      g = porId.get(id) ?? nuevo(id, { via: "destinatario", lado: f.lado, clave, importe: null, institucion: null });
    } else {
      const id = idImporte(f.lado, f.institucion, peso);
      g = porId.get(id) ?? nuevo(id, { via: "importe", lado: f.lado, clave: null, importe: peso, institucion: f.institucion ?? null });
    }
    porId.set(g.id, g);
    g.filas.push(f.id); g.peso += peso; g.inst.add(f.institucion ?? "");
    if (mesDe(f)) g.mesesSet.add(mesDe(f));
  }
  const grupos = [];
  for (const g of porId.values()) {
    // Un importe que sale UNA vez no es un grupo: es una fila (se decide con un override).
    if (g.via === "importe" && g.filas.length < 2) {
      sueltas.n += 1; sueltas.peso += g.peso; sueltas.porLado[g.lado] += g.peso;
      continue;
    }
    const { mesesSet, inst, masLargas, ...resto } = g;
    grupos.push({ ...resto, meses: mesesSet.size, instituciones: [...inst].sort(), partible: masLargas > 0 });
  }
  grupos.sort((a, b) => b.peso - a.peso || b.filas.length - a.filas.length || a.id.localeCompare(b.id));
  return { grupos, sueltas, totales };
}

/**
 * La frecuencia de cada categoría por lado, contada sobre la COMPOSICIÓN ACTUAL (la de
 * `categorizar`): sólo lo que es ETIQUETA —`taxonomia` · `local` · `manual`—, jamás lo estructural
 * (`par` · `ligadura` · vivienda mensual), que lo decide el documento y no una preferencia del
 * capitán. Devuelve `{cargo: Map, abono: Map}` de `categoria → n de filas`.
 */
export function frecuenciaDeCategorias(filas) {
  const por = { cargo: new Map(), abono: new Map() };
  for (const f of filas ?? []) {
    if (f?.origen !== "taxonomia" && f?.origen !== "local" && f?.origen !== "manual") continue;
    if (f?.lado !== "cargo" && f?.lado !== "abono") continue;
    if (typeof f?.categoria !== "string" || !f.categoria) continue;
    const m = por[f.lado];
    m.set(f.categoria, (m.get(f.categoria) || 0) + 1);
  }
  return por;
}

/**
 * Las categorías que el capitán puede elegir para un grupo de este lado, numeradas desde 1.
 * Con `filas` (la composición actual), el ORDEN es por uso —la frecuencia de cada categoría en ese
 * lado— y el empate se resuelve por el orden de la taxonomía (estable y determinista). Sin `filas`,
 * el orden es el de la taxonomía.
 */
export function menuDeCategorias(tax, lado, filas) {
  const admisibles = (tax?.categorias || [])
    .filter((c) => ladoAdmite(c.lado ?? "ambos", lado) && c.solo_override !== true && c.por_ligadura == null)
    .map((c) => ({ id: c.id }));
  if (filas) {
    const frec = frecuenciaDeCategorias(filas)[lado] ?? new Map();
    const ordenDeTaxonomia = new Map((tax?.categorias || []).map((c, i) => [c.id, i]));
    admisibles.sort((a, b) => (frec.get(b.id) ?? 0) - (frec.get(a.id) ?? 0) || (ordenDeTaxonomia.get(a.id) ?? 0) - (ordenDeTaxonomia.get(b.id) ?? 0));
  }
  return admisibles.map((c, i) => ({ n: i + 1, id: c.id }));
}

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** El texto de la regla de un grupo POR CABEZA: la clave tal como aparece en el texto crudo. */
function textoDeCabeza(grupo, descripciones) {
  const palabras = grupo.clave.split(" ");
  if (palabras.length === 1) return grupo.clave;
  // Varias palabras: el TRAMO crudo desde la primera hasta la última, el más frecuente del grupo.
  const borde = "(?<![\\p{L}\\p{N}])";
  const fin = "(?![\\p{L}\\p{N}])";
  const re = new RegExp(palabras.map((w) => `${borde}${escaparRe(w)}${fin}`).join("[\\s\\S]*?"), "u");
  const conteo = new Map();
  for (const d of descripciones) {
    const m = re.exec(String(d ?? "").toLowerCase());
    if (m) conteo.set(m[0], (conteo.get(m[0]) || 0) + 1);
  }
  const [mejor] = [...conteo.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
  return mejor ? mejor[0] : null;
}

/** El texto de la regla de un grupo POR IMPORTE: la palabra más larga que comparten TODAS sus filas. */
function textoDeImporte(descripciones) {
  const crudas = descripciones.map((d) => String(d ?? "").toLowerCase());
  const candidatas = [...new Set(normalizarDescripcion(crudas[0] ?? "").split(" "))].filter((w) => w.length >= 3 && /^\p{L}+$/u.test(w));
  const comunes = candidatas.filter((w) => crudas.every((c) => c.includes(w)));
  comunes.sort((a, b) => b.length - a.length);
  return comunes[0] ?? null;
}

/**
 * La regla local ACOTADA que propone un grupo. Fail-closed: sin texto común no hay regla.
 * @param filasPorId Map id → fila (con `descripcion`)
 * @returns {{ok:true, regla:Object} | {ok:false, motivo:string}}
 */
export function reglaDeGrupo(grupo, filasPorId, { categoria, hoy } = {}) {
  // El destinatario no está en el texto: no hay regla de texto que lo nombre (se marcan sus filas).
  if (grupo.via === "destinatario") return { ok: false, motivo: "por-destinatario" };
  const descripciones = grupo.filas.map((id) => filasPorId.get(id)?.descripcion);
  const texto = grupo.via === "cabeza" ? textoDeCabeza(grupo, descripciones) : textoDeImporte(descripciones);
  if (!texto || texto.trim().length < 3) return { ok: false, motivo: "sin-texto-comun" };
  const regla = {
    texto,
    categoria,
    lado: grupo.lado,
    instituciones: grupo.instituciones,
    ...(grupo.via === "importe" ? { importes_centavos: [grupo.importe] } : {}),
    nota: `${NOTA_DE_REGLA} (${grupo.via})`,
    ...(hoy ? { declarada_en: hoy } : {}),
  };
  return { ok: true, regla };
}

/**
 * Lo que capturaría el texto de la regla HOY, sin categoría todavía. Se simula DETRÁS de las reglas
 * que ya existen (una regla nueva va al final del archivo) y sin las filas que el capitán corrigió a
 * mano (un override gana a toda regla).
 * @param actuales Map id → {categoria, origen}
 * @returns {{capturadas, delGrupo, deOtrosGrupos, roba:Object<string,number>, porMes:Object}}
 */
export function vistaPrevia(regla, { grupo, filas, reglasExistentes = [], actuales, tax, ejemplos = 2 }) {
  const enGrupo = new Set(grupo.filas);
  const r = { capturadas: 0, delGrupo: 0, deOtrosGrupos: 0, roba: {}, porMes: {}, ejemplosOtros: [], ejemplosRobo: [] };
  const otros = [];
  const robo = [];
  for (const f of filas) {
    if (!reglaCasa(regla, f)) continue;
    if (reglasExistentes.some((x) => reglaCasa(x, f))) continue;
    const a = actuales.get(f.id);
    if (a?.origen === "manual") continue;
    r.capturadas += 1;
    if (enGrupo.has(f.id)) r.delGrupo += 1;
    else if (!a || a.categoria === tax.sin_categoria) { r.deOtrosGrupos += 1; otros.push(f); }
    else { r.roba[a.categoria] = (r.roba[a.categoria] || 0) + 1; robo.push({ f, categoria: a.categoria }); }
    if (mesDe(f)) r.porMes[mesDe(f)] = (r.porMes[mesDe(f)] || 0) + 1;
  }
  // Lo que la regla se llevaría FUERA del grupo, por ids (los que más pesan): quien muestra la
  // tarjeta los dibuja para que el capitán vea qué más barre, no sólo cuántos.
  const peso = (f) => Math.abs(f.monto_centavos ?? 0);
  r.ejemplosOtros = otros.sort((a, b) => peso(b) - peso(a)).slice(0, ejemplos).map((f) => f.id);
  r.ejemplosRobo = robo.sort((a, b) => peso(b.f) - peso(a.f)).slice(0, ejemplos).map((x) => ({ id: x.f.id, categoria: x.categoria }));
  return r;
}

/** Cobertura por DINERO de un lado (% del dinero de ese lado con categoría), o null sin dinero. */
export function coberturaDeLado(filas, tax, lado) {
  let tot = 0, cat = 0;
  for (const f of filas) {
    if (f.lado !== lado) continue;
    const p = Math.abs(f.monto_centavos ?? 0);
    tot += p;
    if (f.categoria !== tax.sin_categoria) cat += p;
  }
  return tot ? (cat / tot) * 100 : null;
}

/**
 * La diferencia MEDIDA entre dos composiciones del ledger (antes y después de una regla).
 * @param antes, despues  [{id, lado, monto_centavos, categoria}] en el mismo orden de ids
 * @returns {{ganadas:number, perdidas:number, robadas:Object<string,number>, cargos:{antes,despues}, abonos:{antes,despues}}}
 */
export function efectoDeRegla(antes, despues, tax) {
  const previo = new Map(antes.map((f) => [f.id, f.categoria]));
  const r = { ganadas: 0, perdidas: 0, robadas: {} };
  for (const f of despues) {
    const a = previo.get(f.id);
    if (a === f.categoria) continue;
    if (a === tax.sin_categoria) r.ganadas += 1;
    else if (f.categoria === tax.sin_categoria) r.perdidas += 1;
    else r.robadas[a] = (r.robadas[a] || 0) + 1;
  }
  r.cargos = { antes: coberturaDeLado(antes, tax, "cargo"), despues: coberturaDeLado(despues, tax, "cargo") };
  r.abonos = { antes: coberturaDeLado(antes, tax, "abono"), despues: coberturaDeLado(despues, tax, "abono") };
  return r;
}

// --- El archivo de la sesión: qué se saltó y qué se partió, para poder parar y retomar ------------

export function sesionVacia() {
  return { version: VERSION_SESION, saltados: [], partidos: [] };
}

/** Valida el archivo de la sesión. Fail-closed: uno ilegible no se adivina, se rechaza nombrado. */
export function validarSesion(raw) {
  const errores = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errores: ["sesion-no-objeto"] };
  if (raw.version !== VERSION_SESION) errores.push("version-desconocida");
  for (const k of ["saltados", "partidos"]) {
    if (!Array.isArray(raw[k]) || !raw[k].every((h) => typeof h === "string" && /^[0-9a-f]{16}$/.test(h))) errores.push(`${k}-invalidos`);
  }
  for (const k of Object.keys(raw)) if (!["version", "saltados", "partidos"].includes(k)) errores.push(`clave-desconocida:${k}`);
  return { ok: errores.length === 0, errores };
}

/** Anota un grupo en `saltados` o `partidos` (sin repetir). Devuelve una sesión NUEVA. */
export function anotar(sesion, lista, id) {
  const base = sesion && Array.isArray(sesion.saltados) ? sesion : sesionVacia();
  const h = huella(id);
  if (base[lista].includes(h)) return base;
  return { ...base, [lista]: [...base[lista], h] };
}

// --- La medición: cuánto subiría la cobertura con los primeros K grupos -------------------------

/** La categoría con que se MIDE (no la elige nadie): la primera de gasto/ingreso fuera de la ligadura MSI. */
export function categoriaDeMedicion(tax, lado) {
  const ligadas = new Set();
  for (const c of tax?.categorias || []) if (c.por_ligadura) { ligadas.add(c.por_ligadura.parcialidad); ligadas.add(c.por_ligadura.diferimiento); }
  const tipo = lado === "cargo" ? "gasto" : "ingreso";
  const ok = new Set(menuDeCategorias(tax, lado).map((m) => m.id));
  return (tax?.categorias || []).find((c) => ok.has(c.id) && c.tipo === tipo && !ligadas.has(c.id))?.id ?? null;
}

/**
 * Simula la sesión contestando TODOS los grupos, en el orden en que la sesión los presentaría (se
 * reagrupa tras cada regla, como la sesión real), y mide la cobertura por dinero tras los primeros
 * K. La categoría da igual para la cobertura (sólo importa que deja de faltar) y se usa
 * `categoriaDeMedicion`. Con `aceptarRobo:false` se mide el otro extremo: el capitán rechaza toda
 * regla que le quitaría un movimiento a otra categoría. LEAK-SAFE: devuelve conteos y porcentajes.
 *
 * @param filas0   la composición de hoy: [{id, descripcion, lado, institucion, monto_centavos, fecha, categoria}]
 * @param componer (reglasNuevas) → filas con la categoría recompuesta (la MISMA composición de `categorizar`)
 */
export function medirPrimeros({ filas0, componer, tax, ks, hoy = null, aceptarRobo = true }) {
  const objetivos = [...new Set(ks)].filter((k) => Number.isInteger(k) && k > 0).sort((a, b) => a - b);
  const max = objetivos.at(-1) ?? 0;
  const resultados = [];
  const reglas = [];
  const intentados = new Set();
  let filas = filas0;
  const acum = { cabeza: 0, importe: 0, sinTexto: 0, robadas: 0, declinados: 0 };
  let tomados = 0;
  while (tomados < max) {
    const { grupos } = agruparResiduo({ filas, tax });
    // Un grupo por DESTINATARIO no se contesta con una regla (se marcan sus filas, en la pantalla):
    // esta medición es la de las reglas, y lo salta.
    const g = grupos.find((x) => !intentados.has(x.id) && x.via !== "destinatario");
    if (!g) break;
    intentados.add(g.id);
    tomados += 1;
    const r = reglaDeGrupo(g, new Map(filas.map((f) => [f.id, f])), { categoria: categoriaDeMedicion(tax, g.lado), hoy });
    if (!r.ok) acum.sinTexto += 1;
    else {
      const despues = componer([...reglas, r.regla]);
      const e = efectoDeRegla(filas, despues, tax);
      const robadas = Object.values(e.robadas).reduce((s, n) => s + n, 0);
      // `aceptarRobo:false` = el capitán dice NO a toda regla que le quita algo a otra categoría.
      if (!aceptarRobo && (robadas || e.perdidas)) acum.declinados += 1;
      else {
        reglas.push(r.regla);
        acum[g.via] += 1;
        acum.robadas += robadas;
        filas = despues;
      }
    }
    if (objetivos.includes(tomados)) {
      resultados.push({ k: tomados, cargos: coberturaDeLado(filas, tax, "cargo"), abonos: coberturaDeLado(filas, tax, "abono"), ...acum });
    }
  }
  return { hoy: { cargos: coberturaDeLado(filas0, tax, "cargo"), abonos: coberturaDeLado(filas0, tax, "abono") }, resultados, agotados: tomados < max ? tomados : null };
}
