// acciones/cargar — meter al ledger los estados que ya están en disco, como acto de clase B
// (SPEC-app-local§2-§4, PR 6; la pantalla clara del recibo 0429). Es `sh ops/cargar.sh` con pantalla.
//
// DOS AUTORIDADES, ninguna de este lado:
//   · QUÉ se puede cargar lo dice el PLAN (`cargar.mjs plan --json`): las MISMAS listas que la
//     terminal, de la misma lectura del árbol y del ledger, en UNA corrida. El plan PREDICE, no decide.
//   · SI un estado entra lo decide `ingesta-pdf` sobre los bytes (perfil, aserción, CUADRE, dedup,
//     congelado). Un documento por proceso, con su propia transacción y su propio rechazo.
// Esta acción arma las líneas, corre los hijos por `correr` (techo y `SIGKILL`) y lee el acuse de cada
// ingesta con LA función que lo lee (`acuseDeIngesta`, la misma de la tanda de `ops/cargar.sh`).
//
// LA VÍA SIGUE SIENDO PARTE DE LA IDENTIDAD (las dos listas del plan son DISJUNTAS) y la palabra `ocr`
// sigue viajando al hijo sólo para lo que el plan juzgó resoluble por OCR: jamás un respaldo silencioso
// por OCR cuando la capa de texto falla. Lo que cambió (enmienda del capitán 2026-12-02, recibo 0429):
// «Cargar todo» en la app es la lista de capa de texto Y DESPUÉS la de OCR, de a UNO, nunca en
// paralelo (la Mac se quedó sin memoria con OCR en paralelo). La terminal (`sh ops/cargar.sh todo`)
// no cambia: allá el OCR se sigue pidiendo con su palabra.
//
//   · `ver(entrada)`            — los renglones de la pantalla (`filasDeCarga`: uno por cuenta y mes,
//     con UN estado), las dos listas del plan y, si hay algo que cargar y nada en curso, el plan de
//     «cargar todo» con su TOKEN (así el botón es UNO y sigue atado a lo visto).
//   · `simular(entrada, pedido)`— lo que se va a INTENTAR: cada documento resuelto por el plan, con la
//     huella de sus bytes y la del libro. El TOKEN firma eso.
//   · `aplicar(plan, {token})`  — compara el token, vuelve a medir cada documento y el libro (si algo
//     cambió desde que se vio ⇒ `simulacion-caducada`) y corre las ingestas de a UNA, esperándolas.
//   · `lanzar(plan, {token})`   — lo mismo, pero la carga sigue SOLA en segundo plano: devuelve en el
//     acto y `corridaActual()` dice en qué va (el de ahora, los que esperan su turno, y el acuse de
//     cada uno al terminar). Es el único estado en RAM de esta acción, de «los hijos en vuelo» (§1):
//     muere con el proceso, y se ata a la raíz y al libro que se cargan.
//
// LEAK-SAFE: el acuse son alias, meses, carpetas, conteos y kebabs. Nada de esto se imprime.

import { join, dirname, resolve, relative, isAbsolute, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { correr } from "../verificar-receptor.mjs";
import { shaDeArchivo } from "./json-privado.mjs";
import { armarPlan, negativa } from "./comun.mjs";
import { acuseDeIngesta } from "../acuse-ingesta.mjs";
import { barrerTemporalesOcr } from "../ocr-temporal.mjs";
import { CLI_INGESTA, ESPERA_INGESTA_MS, ESPERA_VISION_MS } from "./corregir.mjs";
import { filasDeCarga } from "../filas-de-carga.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";

export { acuseDeIngesta };

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_CARGAR = join(RAIZ, "scripts", "cargar.mjs");
// El plan lee la capa de texto y la huella de cada PDF en disco: segundos, no minutos.
export const ESPERA_PLAN_MS = 120000;
/** Las dos vías del plan (`VIAS` de `plan-de-carga.mjs`; un test las cruza). */
export const VIAS_DE_CARGA = Object.freeze(["pegar", "ocr"]);

const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
// El alias es el token corto del plan (`acortarAlias`: minúsculas, sin espacios; puede llevar acentos).
// Jamás empieza con «-»: al hijo no le llega algo que pudiera leerse como una bandera.
const RE_ALIAS = /^[^\s\-][^\s]{0,39}$/u;

/** Las banderas de raíz y ledger, las de `mapa()` en `ops/cargar.sh`. */
const raizYDb = ({ raiz, db } = {}) => [...(raiz ? ["--raiz", String(raiz)] : []), ...(db ? ["--db", String(db)] : [])];

export const argumentosDePlanJson = (entrada = {}) => [CLI_CARGAR, "plan", "--json", ...raizYDb(entrada)];
/**
 * La línea de UNA ingesta: la de `cargar_uno`/`cargar_lote` de `ops/cargar.sh` (`--file`,
 * `--institucion`, `--periodo`, y `--corte`, `--dpi`, `--ocr` sólo si se pidieron), más el ledger.
 */
export function argumentosDeIngesta(item, { db = null } = {}) {
  return [
    CLI_INGESTA, "--file", item.ruta, "--institucion", item.institucion, "--periodo", item.periodo,
    ...(item.corte != null ? ["--corte", String(item.corte)] : []),
    ...(item.dpi != null ? ["--dpi", String(item.dpi)] : []),
    ...(item.via === "ocr" ? ["--ocr"] : []),
    ...(db ? ["--db", String(db)] : []),
  ];
}

/** ¿`ruta` vive DENTRO de `dir`? (sin `..`, sin salir por un absoluto). */
const dentroDe = (dir, ruta) => {
  const r = relative(dir, ruta);
  return r !== "" && !r.startsWith("..") && !isAbsolute(r);
};

/**
 * La ruta que imprime el plan es relativa al `cwd` del hijo (la raíz del repo, `correr`). Se resuelve
 * contra ella y se exige que caiga dentro de `<raiz>/data/estados_cuenta`, o no se carga (la forma de
 * `acciones/recorte.mjs`).
 */
function archivoDelPlan(entrada, ruta) {
  const estados = rutaHogar(join("data", "estados_cuenta"), resolve(entrada.raiz ?? RAIZ));
  const archivo = resolve(RAIZ, String(ruta ?? ""));
  return dentroDe(estados, archivo) ? archivo : null;
}

const itemValido = (i) => Boolean(i.alias && RE_PERIODO.test(i.periodo ?? "") && i.ruta && i.institucion && i.perfil && i.cuenta && VIAS_DE_CARGA.includes(i.via));
/** Lo que la pantalla muestra de un documento: sin la ruta (el nombre del archivo, sí). */
const publico = (i) => ({ alias: i.alias, periodo: i.periodo, institucion: i.institucion, perfil: i.perfil, via: i.via, archivo: basename(i.ruta), cuenta: i.cuenta });

/** El plan entero, de UNA corrida de `plan --json` (fail-closed: lo que no tiene su forma no se usa). */
async function leerPlan(entrada, ejecutar) {
  const r = await ejecutar(argumentosDePlanJson(entrada), { esperaMs: ESPERA_PLAN_MS });
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  if (r?.codigo !== 0) return negativa("plan-ilegible", { codigo: r?.codigo ?? null });
  const lineas = String(r.stdout ?? "").trim().split("\n").filter(Boolean);
  let plan = null;
  if (lineas.length === 1) { try { plan = JSON.parse(lineas[0]); } catch { plan = null; } }
  const listas = ["archivos", "listos", "detenidos", "cargados_sin_archivo"];
  if (!plan || plan.version !== 1 || plan.ok !== true || !listas.every((k) => Array.isArray(plan[k]))) return negativa("plan-ilegible");
  if (!plan.listos.every(itemValido)) return negativa("plan-ilegible");
  return { ok: true, plan };
}

/** La corrida, si es de ESTA raíz y ESTE libro (una de otro árbol no tiñe estos renglones). */
const corridaDe = (entrada) => (corrida && corrida.raiz === (entrada.raiz ?? null) && corrida.db === (entrada.db ?? null) ? corridaActual() : null);

/**
 * VER: los renglones de la pantalla, las dos listas del plan y el plan de «cargar todo». Con una carga
 * EN CURSO de este árbol no se relee el plan (cada lectura pasa todos los PDF por `pdftotext` y su
 * huella, con un OCR corriendo al lado): se usa el de la última lectura y la corrida dice lo demás.
 */
export async function ver(entrada = {}, ejecutar = correr) {
  const c = corridaDe(entrada);
  const enCache = c?.estado === "en-curso" && ultimoPlan && ultimoPlan.raiz === (entrada.raiz ?? null) && ultimoPlan.db === (entrada.db ?? null);
  const p = enCache ? { ok: true, plan: ultimoPlan.plan } : await leerPlan(entrada, ejecutar);
  if (!p.ok) return p;
  ultimoPlan = { raiz: entrada.raiz ?? null, db: entrada.db ?? null, plan: p.plan };
  const listos = p.plan.listos;
  const enCursoAca = c?.estado === "en-curso";
  // El botón de «cargar todo» lleva su token: sólo si hay qué cargar y nada se está cargando.
  const todo = listos.length && !enCursoAca ? simularDesde(entrada, { todo: true }, listos) : null;
  // `nada-que-cargar` (todo lo listo ya se intentó) no es un error de la página: sólo no hay botón.
  return {
    ok: true,
    ingeribles: listos.filter((i) => i.via === "pegar").map(publico),
    por_ocr: listos.filter((i) => i.via === "ocr").map(publico),
    filas: filasDeCarga(p.plan, c),
    corrida: c,
    ledger_leido: p.plan.ledger_leido === true,
    todo: todo?.ok ? { token: todo.token, items: todo.vista } : null,
  };
}

/**
 * EL PEDIDO, juzgado por su forma (lo que no es de esta forma no llega a ningún hijo):
 *   · `{todo:true}` — todo lo que el plan ofrece: primero lo de capa de texto, después lo de OCR, de a
 *     uno, sin opciones;
 *   · `{alias, periodo, via, corte?, dpi?}` — uno; `dpi` sólo por OCR (como `ocr … dpi N`).
 */
export function pedidoDeCarga(x = {}) {
  if (x.todo === true || x.todo === "1") return { ok: true, pedido: { todo: true } };
  const alias = String(x.alias ?? "").trim().toLowerCase();
  const periodo = String(x.periodo ?? "").trim();
  const via = String(x.via ?? "pegar");
  if (!RE_ALIAS.test(alias) || !RE_PERIODO.test(periodo) || !VIAS_DE_CARGA.includes(via)) return negativa("peticion-incompleta");
  const pedido = { alias, periodo, via };
  const corte = String(x.corte ?? "").trim();
  if (corte !== "") {
    if (!/^\d{1,2}$/.test(corte) || Number(corte) < 1 || Number(corte) > 31) return negativa("corte-invalido");
    pedido.corte = Number(corte);
  }
  const dpi = String(x.dpi ?? "").trim();
  if (dpi !== "") {
    if (via !== "ocr" || !/^\d+$/.test(dpi) || Number(dpi) <= 0) return negativa("peticion-incompleta");
    pedido.dpi = Number(dpi);
  }
  return { ok: true, pedido };
}

const claveDePedido = (i) => `${i.alias}|${i.periodo}|${i.via}`;

// Los estados (alias, mes y huella de sus bytes) cuya última lectura de texto dijo `texto-que-no-se-ve`. Sólo
// de ésos se ofrece leer por OCR un documento que el plan lista por texto: lo decide este proceso, jamás la
// petición. Vive en RAM, como la corrida: un reinicio vuelve a intentar por texto y lo vuelve a decir.
const conTextoQueNoSeVe = new Set();
const claveDeOcrOfrecido = (i) => `${i.alias}|${i.periodo}|${i.sha}`;

/**
 * Los documentos de un pedido, resueltos por el plan (jamás por una ruta de la petición). «Todo» deja
 * fuera lo que la última carga de este árbol YA intentó: lo que no entró volvería a fallar igual, y
 * reintentarlo es la opción de SU renglón. La simulación del POST ve la misma corrida que la página.
 */
function documentosDe(pedido, listos, intentados = new Set()) {
  if (pedido.todo) {
    const pendientes = listos.filter((i) => !intentados.has(claveDePedido(i)));
    // Lo de capa de texto primero (segundos) y lo de OCR después (minutos cada uno).
    const items = [...pendientes.filter((i) => i.via === "pegar"), ...pendientes.filter((i) => i.via === "ocr")];
    if (!items.length) return negativa("nada-que-cargar");
    return { ok: true, items };
  }
  // Lo que no está en ESA vía no se carga: ya se cargó, cambió debajo, o es de la otra.
  const i = listos.find((x) => x.alias === pedido.alias && x.periodo === pedido.periodo && x.via === pedido.via)
    ?? (pedido.via === "ocr" ? listos.find((x) => x.alias === pedido.alias && x.periodo === pedido.periodo && x.via === "pegar") : null);
  if (!i) return negativa("cargar-no-esta");
  if (i.via !== pedido.via) {
    // Un documento de texto que sólo se lee por OCR porque su texto trae lo que la página no muestra.
    return { ok: true, items: [{ ...i, via: "ocr", textoQueNoSeVe: true, ...(pedido.corte != null ? { corte: pedido.corte } : {}), ...(pedido.dpi != null ? { dpi: pedido.dpi } : {}) }] };
  }
  return { ok: true, items: [{ ...i, ...(pedido.corte != null ? { corte: pedido.corte } : {}), ...(pedido.dpi != null ? { dpi: pedido.dpi } : {}) }] };
}

/** El plan firmado de un pedido sobre una lectura ya hecha del plan (sin otra corrida). */
function simularDesde(entrada, pedido, listos) {
  const d = documentosDe(pedido, listos, new Set((corridaDe(entrada)?.items ?? []).map(claveDePedido)));
  if (!d.ok) return d;
  const items = [];
  for (const i of d.items) {
    const archivo = archivoDelPlan(entrada, i.ruta);
    const sha = archivo ? shaDeArchivo(archivo) : null;
    if (!archivo || !sha) return negativa("archivo-fuera-de-la-carpeta");
    if (i.textoQueNoSeVe && !conTextoQueNoSeVe.has(claveDeOcrOfrecido({ ...i, sha }))) return negativa("cargar-no-esta");
    items.push({ ...i, archivo, sha });
  }
  const ledger = entrada.db ? shaDeArchivo(entrada.db) : null;
  return armarPlan({
    accion: "cargar.ingerir",
    firma: { pedido, ledger, items: items.map(({ alias, periodo, institucion, perfil, via, corte, dpi, sha }) => ({ alias, periodo, institucion, perfil, via, corte: corte ?? null, dpi: dpi ?? null, sha })) },
    entrada, pedido, items, ledger, vista: items.map(publico),
  });
}

/** SIMULAR: lo que se va a intentar, documento por documento, con la huella de sus bytes. */
export async function simular(entrada = {}, pedido = {}, ejecutar = correr) {
  const p = await leerPlan(entrada, ejecutar);
  if (!p.ok) return p;
  return simularDesde(entrada, pedido, p.plan.listos);
}

// UN HIJO DE INGESTA A LA VEZ, de toda la app (SPEC-app-local§3: «un OCR a la vez»), y la corrida en
// segundo plano. Son el único estado en RAM de esta acción, de «los hijos en vuelo» (§1): mueren con
// el proceso.
let enCurso = false;
let corrida = null;
let ultimoPlan = null;

/** Lo que el plan, juzgado, dice de un acto que va a cargar (la misma compuerta para los dos modos). */
function compuerta(plan, token) {
  if (!plan || plan.ok !== true || plan.accion !== "cargar.ingerir" || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  for (const i of plan.items) if (shaDeArchivo(i.archivo) !== i.sha) return negativa("simulacion-caducada", { archivo: basename(i.archivo) });
  if (plan.entrada.db && shaDeArchivo(plan.entrada.db) !== plan.ledger) return negativa("simulacion-caducada");
  if (enCurso) return negativa("carga-en-curso");
  return null;
}

/** UNA ingesta, con su acuse. */
async function cargarUno(i, db, ejecutar) {
  // `entrada: ""` cierra el STDIN del hijo en el acto: el `</dev/null` de `ops/cargar.sh`.
  const r = await ejecutar(argumentosDeIngesta({ ...i, ruta: i.archivo }, { db }), {
    esperaMs: i.via === "ocr" ? ESPERA_VISION_MS : ESPERA_INGESTA_MS, entrada: "",
  });
  // A child that the deadline ended with SIGKILL ran no `finally`: its page images are removed from here.
  if (i.via === "ocr") barrerTemporalesOcr();
  const a = r?.motivo === "tiempo-agotado"
    ? { ok: false, filas_nuevas: null, motivo: "tiempo-agotado", verificacion: null }
    : acuseDeIngesta(r?.salida ?? `${r?.stdout ?? ""}${r?.stderr ?? ""}`, r?.codigo ?? null);
  // La clave es la del documento por TEXTO que se rechazó; lo que ya va por OCR no se anota.
  if (!a.ok && a.motivo === "texto-que-no-se-ve") conTextoQueNoSeVe.add(claveDeOcrOfrecido(i));
  return { ...publico(i), ok: a.ok, filas_nuevas: a.filas_nuevas, verificacion: a.ok ? a.verificacion : null, motivo: a.ok ? null : (a.motivo ?? "rechazado") };
}

/** Las ingestas del plan, de a UNA; `alAvanzar` se entera de cada paso. Un rechazo no corta a los demás. */
async function correrItems(plan, ejecutar, alAvanzar = () => {}) {
  enCurso = true;
  try {
    const resultados = [];
    for (const [n, i] of plan.items.entries()) {
      alAvanzar(n, null);
      const r = await cargarUno(i, plan.entrada.db, ejecutar);
      resultados.push(r);
      alAvanzar(n, r);
    }
    return {
      ok: true, resultados,
      ingeridos: resultados.filter((x) => x.ok).length, rechazados: resultados.filter((x) => !x.ok).length,
    };
  } finally {
    enCurso = false;
  }
}

/** APLICAR: con el token de lo simulado; cada documento por su propia ingesta, de a uno, esperándolos. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  const no = compuerta(plan, token);
  if (no) return no;
  return correrItems(plan, ejecutar);
}

/**
 * LANZAR: la MISMA compuerta y las MISMAS ingestas, pero sin esperarlas: la carga sigue en segundo
 * plano y `corridaActual()` dice en qué va. Devuelve `{ok, fin}`: `fin` se cumple con el acuse entero
 * (lo usan quien debe soltar el candado al terminar y las pruebas).
 */
export function lanzar(plan, { token } = {}, ejecutar = correr) {
  const no = compuerta(plan, token);
  if (no) return no;
  const items = plan.items.map((i) => ({ ...publico(i), fase: "espera" }));
  corrida = { raiz: plan.entrada.raiz ?? null, db: plan.entrada.db ?? null, estado: "en-curso", empezo: new Date().toISOString(), termino: null, items };
  const propia = corrida;
  const fin = correrItems(plan, ejecutar, (n, r) => {
    propia.items[n] = r ? { ...propia.items[n], ...r, fase: "hecho" } : { ...propia.items[n], fase: "cargando" };
  }).then((acuse) => {
    propia.estado = "terminada";
    propia.termino = new Date().toISOString();
    return acuse;
  }, (e) => {
    // Un hijo que revienta no deja la corrida «en curso» para siempre: lo que no se hizo se dice.
    propia.items = propia.items.map((x) => (x.fase === "hecho" ? x : { ...x, fase: "hecho", ok: false, filas_nuevas: null, verificacion: null, motivo: "carga-interrumpida" }));
    propia.estado = "terminada";
    propia.termino = new Date().toISOString();
    throw e;
  });
  return { ok: true, fin };
}

/** La carga en curso o la última, como copia (nadie de afuera la muta); `null` si no hubo ninguna. */
export function corridaActual() {
  if (!corrida) return null;
  const { raiz, db, ...resto } = corrida;
  return { ...resto, items: corrida.items.map((x) => ({ ...x })) };
}

export const cargar = Object.freeze({ ver, simular, aplicar, lanzar, corridaActual, pedidoDeCarga });
