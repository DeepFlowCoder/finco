// presupuesto-disco — la CÁSCARA IMPURA del presupuesto (plan de salida de deudas, PR-1/PR-2): lee
// los TRES archivos que deciden la categorización VIVA (la taxonomía, las reglas locales del capitán
// y sus overrides) y compone el ledger con ellos. LEE; NO JUZGA.
//
// POR QUÉ EXISTE. El armado estaba escrito en `scripts/presupuesto.mjs` (PR-1) y el PR-2 lo necesita
// también en `pagos-disco` (el modo ahorro entra al `ModeloPagos`). Dos copias de «qué archivos
// componen la categorización» se separan, y la que se queda atrás le dice al plan un gasto distinto
// del que imprime el presupuesto (la lección de `cobertura-disco`: el armado impuro vive UNA vez).
//
// Las rutas por default son las de `categorizar` (`RUTA_LOCAL`, `data/reclasificaciones.json`),
// resueltas contra `raiz` cuando se pasa — así una prueba apunta a un árbol de descarte y jamás lee
// `data/`. La taxonomía es CÓDIGO (vive en la raíz del repo, no en `data/`).
//
// FAIL-CLOSED Y NOMBRADO: un archivo ilegible o inválido devuelve `{ok:false, motivo, ruta}` — jamás
// una composición «con lo que haya», que categorizaría con otra taxonomía en silencio. La AUSENCIA
// de las reglas locales o de los overrides NO es un error (es «no hay»), igual que en `categorizar`.
//
// PRIVACIDAD: las filas compuestas llevan descripciones y montos REALES. `gastoPorMesDelLedger`
// devuelve sólo el AGREGADO por mes y cubeta (`composicionPorMes`): ni una descripción sale de acá.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { armarInsumos, leerLedger, componer } from "./acciones/comun.mjs";
import { leerActividadProvisional } from "./ledger.mjs";
import { combinarLedgerConActividad } from "./actividad-provisional.mjs";
import { movimientosDeAnotaciones } from "./gasto-anotado.mjs";
import { contextoDeAnotaciones } from "./gasto-anotado-disco.mjs";
import { casadoDisponible, leerCasado, actividadDelCasado } from "./casado-gastos-disco.mjs";
import { validarTaxonomia } from "./categorizar.mjs";
import { validarLocal, localVacio, RUTA_LOCAL } from "./categorizacion-local.mjs";
import { normalizarStore, ponerOverride } from "./reclasificacion.mjs";
import { composicionPorMes } from "./presupuesto-modelo.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";
import { leerPuente } from "./puente-disco.mjs";
import { conParteDelPuente, storeConPagosDelPuente } from "./puente-modelo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
/** La taxonomía es CÓDIGO: la del árbol que corre, nunca la de `data/`. */
export const RUTA_TAXONOMIA = join(HERE, "..", "..", "taxonomy.json");
export const RUTA_RECLASIFICACIONES = "data/reclasificaciones.json";

const enRaiz = (ruta, raiz) => (raiz && !isAbsolute(ruta) ? join(raiz, ruta) : ruta);

/**
 * Sólo la TAXONOMÍA, leída y validada: lo que necesita quien juzga contra ella sin componer el
 * gasto (no toca las reglas locales ni las reclasificaciones).
 * @returns {{ok:true, tax} | {ok:false, motivo:string, ruta:string, errores?:string[]}}
 */
export function leerTaxonomia({ taxonomyPath = RUTA_TAXONOMIA } = {}) {
  let tax;
  try { tax = JSON.parse(readFileSync(taxonomyPath, "utf8")); } catch { return { ok: false, motivo: "taxonomia-ilegible", ruta: taxonomyPath }; }
  const vt = validarTaxonomia(tax);
  if (!vt.ok) return { ok: false, motivo: "taxonomia-invalida", ruta: taxonomyPath, errores: vt.errores };
  return { ok: true, tax };
}

/**
 * Los tres archivos de la categorización, leídos y validados.
 * @returns {{ok:true, tax, local, store} | {ok:false, motivo:string, ruta:string, errores?:string[]}}
 */
export function leerCategorizacion({ raiz = null, taxonomyPath = RUTA_TAXONOMIA, localPath = null, storePath = null } = {}) {
  // A default is resolved once, against the installation being read: a household in another generation is not the process's.
  const raizAbs = raiz ? resolve(raiz) : undefined;
  localPath = localPath ? enRaiz(localPath, raiz) : rutaHogar(RUTA_LOCAL, raizAbs);
  storePath = storePath ? enRaiz(storePath, raiz) : rutaHogar(RUTA_RECLASIFICACIONES, raizAbs);
  const t = leerTaxonomia({ taxonomyPath });
  if (!t.ok) return t;
  const { tax } = t;

  const rutaLocal = localPath;
  let local = localVacio();
  if (existsSync(rutaLocal)) {
    let raw;
    try { raw = JSON.parse(readFileSync(rutaLocal, "utf8")); } catch { return { ok: false, motivo: "local-ilegible", ruta: rutaLocal }; }
    const vl = validarLocal(raw, tax);
    if (!vl.ok) return { ok: false, motivo: "local-invalido", ruta: rutaLocal, errores: vl.errores };
    local = raw; // Keep every validated declaration, including owned accounts and names.
  }

  const rutaStore = storePath;
  let store = null;
  if (existsSync(rutaStore)) {
    try { store = normalizarStore(JSON.parse(readFileSync(rutaStore, "utf8"))); } catch { return { ok: false, motivo: "store-corrupto", ruta: rutaStore }; }
  }
  return { ok: true, tax, local, store };
}

/**
 * LA composición viva del ledger (la MISMA de `categorizar` y de la app local) con los archivos ya
 * leídos. Devuelve el resultado de `categorizarLedger` y las filas enteras (EN MEMORIA: llevan
 * descripciones reales).
 * With the bridge to the parents' shared book (FC-Entry 153) a linked row counts the administrator's share and a confirmed
 * sibling payment is not income; `conPuente: false` keeps the bank's amounts (the accountant's package).
 */
export function componerLedger(db, { tax, local, store, hoy, anotaciones = null, conPuente = true }) {
  // Toda la foto provisional: lo posterior al último corte de cada tarjeta, sin importar el mes.
  const casado = casadoDisponible(db) ? leerCasado(db, { registro: anotaciones ?? undefined, hoy }) : null;
  const actividad = casado ? actividadDelCasado(casado) : leerActividadProvisional(db);
  const ledger = combinarLedgerConActividad(leerLedger(db), actividad);
  // I8: lo anotado que cuenta entra UNA vez, con SU categoría declarada (sin reglas sobre tu texto)
  // y después de la composición bancaria: no cambia una sola asignación del libro ni del export.
  const anotadas = anotaciones ? movimientosDeAnotaciones(anotaciones, contextoDeAnotaciones(db, { actividad, hoy, registro: anotaciones, casado }), { sinCategoria: tax.sin_categoria }) : [];
  // La anotación conserva autor, concepto y categoría junto a la fila que cuenta. Una categoría
  // elegida en la fila bancaria sigue ganando; una categoría declarada gana al clasificador.
  const porFila = new Map();
  let storeCompuesto = store;
  if (casado) for (const o of casado.observaciones.filter((o) => o.fuente === 'anotacion')) {
    const e = casado.estados.get(o.id);
    if (e.estado !== 'confirmada') continue;
    const principal = casado.observaciones.find((x) => x.id === e.principal);
    porFila.set(principal.fuente === 'estado' ? principal.fila.id : `p:${principal.id}`, o.anotacion);
    // Reutiliza la capa de clasificación declarada; no introduce otro sumador ni cobertura.
    if (o.anotacion.categoria && !normalizarStore(storeCompuesto).overrides.some((x) => x.linea_hash === principal.fila.linea_hash))
      storeCompuesto = ponerOverride(storeCompuesto, { linea_hash: principal.fila.linea_hash, categoria: o.anotacion.categoria, fecha: o.anotacion.fecha });
  }
  const puente = conPuente ? leerPuente(db) : null;
  if (puente) storeCompuesto = storeConPagosDelPuente(storeCompuesto, puente);
  const { comp, filas } = componer(armarInsumos({ tax, local, store: storeCompuesto, ledger, hoy }));
  const bancarias = filas.map((f) => {
    const a = porFila.get(f.id);
    return a ? { ...f, anotacion_confirmada: a } : f;
  });
  return { comp, filas: [...(puente ? conParteDelPuente(bancarias, puente) : bancarias), ...anotadas], casado };
}

/**
 * LA COMPOSICIÓN ENTERA con su agregado: lo mismo que `gastoPorMesDelLedger` MÁS las filas y la
 * taxonomía con que se compuso. Existe para el armado del plan (`pagos-disco`), que necesita las
 * filas para derivar las bajas confirmadas (D3 = b, PR 8 de §suscripciones) en la MISMA lectura.
 * Quien sólo necesita el agregado usa `gastoPorMesDelLedger`, que no deja salir descripciones.
 * @returns {{ok:true, porMes:object, filas:object[], tax:object, cobertura:{pct:number, sin_categoria:number}} | {ok:false, motivo, ruta}}
 */
export function composicionDelLedger(db, { raiz = null, hoy, anotaciones = null, conPuente = true, ...rutas } = {}) {
  const cat = leerCategorizacion({ raiz, ...rutas });
  if (!cat.ok) return cat;
  const { comp, filas } = componerLedger(db, { ...cat, hoy, anotaciones, conPuente });
  const { porMes } = composicionPorMes({ filas, tax: cat.tax });
  return { ok: true, porMes, filas, tax: cat.tax, cobertura: { pct: comp.cobertura, sin_categoria: comp.sinCategoria } };
}

/**
 * El AGREGADO por mes y cubeta del gasto — lo único de la composición que cruza a un modelo. Sin
 * una descripción: `composicionPorMes` suma centavos por cubeta y cuenta filas.
 * @returns {{ok:true, porMes:object, cobertura:{pct:number, sin_categoria:number}} | {ok:false, motivo, ruta}}
 */
export function gastoPorMesDelLedger(db, { raiz = null, hoy, ...rutas } = {}) {
  const g = composicionDelLedger(db, { raiz, hoy, ...rutas });
  if (!g.ok) return g;
  return { ok: true, porMes: g.porMes, cobertura: g.cobertura };
}
