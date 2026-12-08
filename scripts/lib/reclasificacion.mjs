// reclasificacion — los OVERRIDES manuales: "esta transacción es despensa, no compras".
//
// LA DISTINCIÓN QUE SOSTIENE TODO: **override ≠ regla.**
//   override = un hecho sobre UNA transacción.
//   regla    = una generalización sobre todas las que digan X.
// Convertir lo primero en lo segundo automáticamente es cómo estos sistemas empiezan a
// clasificar mal en silencio: tres correcciones puntuales se vuelven una regla que barre
// cien transacciones que nadie miró. Acá se guarda el hecho. La generalización la
// PROPONE `proponer-reglas` y la acepta el titular.
//
// LA CLAVE ES `linea_hash`, NO EL `id`. El id es un autoincrement: si re-ingerís un
// estado, las transacciones se borran y se vuelven a insertar con ids nuevos, y todas
// tus correcciones apuntarían a filas que ya no existen. El hash sobrevive porque se
// calcula del contenido. Esto no es hipotético: hoy mismo se retiró un estado y se
// reinsertaron 467 filas.
//
// PURO: no toca disco ni base. El CLI lee y escribe el JSON.

import { NOTAS_DE_SUGERENCIA } from "./memoria-categoria.mjs";

export const VERSION = 1;

export function storeVacio() {
  return { version: VERSION, overrides: [] };
}

export function normalizarStore(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.overrides)) return storeVacio();
  return { version: raw.version ?? VERSION, overrides: raw.overrides };
}

/** Índice `linea_hash → override`. El último gana si hubiera duplicados. */
export function indexar(store) {
  const m = new Map();
  for (const o of normalizarStore(store).overrides) {
    if (o && typeof o.linea_hash === "string" && o.linea_hash) m.set(o.linea_hash, o);
  }
  return m;
}

/** Categorías válidas de una taxonomía, incluida la de fallback. */
export function categoriasValidas(tax) {
  const s = new Set((tax?.categorias || []).map((c) => c.id));
  if (tax?.sin_categoria) s.add(tax.sin_categoria);
  return s;
}

export function validarOverride(o, tax) {
  const errores = [];
  if (!o || typeof o.linea_hash !== "string" || !/^[0-9a-f]{16,}$/i.test(o.linea_hash)) errores.push("linea-hash-invalido");
  if (!o || typeof o.categoria !== "string" || !o.categoria) errores.push("categoria-vacia");
  else if (!categoriasValidas(tax).has(o.categoria)) errores.push("categoria-inexistente");
  if (o?.fecha != null && !/^\d{4}-\d{2}-\d{2}$/.test(o.fecha)) errores.push("fecha-invalida");
  if (o?.nota != null && !NOTAS_DE_SUGERENCIA.includes(o.nota)) errores.push("nota-invalida");
  return { ok: errores.length === 0, errores };
}

/** Upsert por `linea_hash`. Devuelve un store NUEVO (no muta el que recibe). */
export function ponerOverride(store, override) {
  const s = normalizarStore(store);
  const resto = s.overrides.filter((o) => o.linea_hash !== override.linea_hash);
  return { ...s, overrides: [...resto, override] };
}

export function quitarOverride(store, lineaHash) {
  const s = normalizarStore(store);
  return { ...s, overrides: s.overrides.filter((o) => o.linea_hash !== lineaHash) };
}

/**
 * Aplica los overrides sobre lo que dijo la taxonomía. El override GANA.
 *
 * @param {Array<{id:number, linea_hash:string}>} filas
 * @param {Map<number, {categoria:string, meta?:any, regla?:string}>} base  lo que dijo la taxonomía
 * @param {object} store
 * @param {object} tax
 * @returns {{porId:Map, aplicados:number, invalidos:Array, noEncontrados:Array}}
 *
 * `invalidos` = overrides que apuntan a una categoría que ya NO existe en la taxonomía.
 * NO se ignoran ni caen a `sin-categoria`: se devuelven para que el CLI se plante. Un
 * override que se evapora en silencio porque alguien renombró una categoría es una
 * corrección perdida que nadie va a notar hasta que el tablero mienta.
 *
 * `noEncontrados` = overrides cuyo `linea_hash` no está en el ledger. Son normales
 * (transacciones de un estado retirado) y NO son un error: se informan y se conservan,
 * porque si ese estado vuelve, la corrección vuelve con él.
 */
export function aplicarOverrides(filas, base, store, tax) {
  const idx = indexar(store);
  const validas = categoriasValidas(tax);
  const porId = new Map(base);
  const invalidos = [];
  const vistos = new Set();
  let aplicados = 0;

  for (const f of filas) {
    const o = idx.get(f.linea_hash);
    if (!o) continue;
    vistos.add(f.linea_hash);
    if (!validas.has(o.categoria)) { invalidos.push(o); continue; }
    porId.set(f.id, { categoria: o.categoria, meta: o.meta ?? null, regla: "manual" });
    aplicados += 1;
  }

  const noEncontrados = [...idx.values()].filter((o) => !vistos.has(o.linea_hash));
  return { porId, aplicados, invalidos, noEncontrados };
}

/**
 * Qué aprendió el sistema de cómo lo corregís: cuántos overrides por categoría.
 * Es la entrada del paso de generalización — cuando una categoría junta varios
 * overrides, vale la pena preguntarse qué regla los cubriría a todos.
 */
export function resumenAprendizaje(store) {
  const por = new Map();
  for (const o of normalizarStore(store).overrides) {
    por.set(o.categoria, (por.get(o.categoria) || 0) + 1);
  }
  return [...por.entries()].map(([categoria, n]) => ({ categoria, n })).sort((a, b) => b.n - a.n);
}

/**
 * Expande la lista de `--categoria`: un id tal cual, o un PREFIJO terminado en `.*` (`gasto.*` =
 * todas las de gasto). Una entrada que no nombra ninguna categoría se devuelve en `desconocidas`
 * — un filtro mal tecleado no puede vaciar la lista en silencio y leerse como «no hay nada».
 * @returns {{objetivos:Set<string>, desconocidas:string[]}}
 */
export function expandirObjetivos(lista, tax) {
  const validas = [...categoriasValidas(tax)];
  const objetivos = new Set();
  const desconocidas = [];
  for (const crudo of lista) {
    const e = String(crudo).trim();
    if (!e) continue;
    const casan = e.endsWith(".*") ? validas.filter((c) => c.startsWith(e.slice(0, -1))) : validas.filter((c) => c === e);
    if (!casan.length) desconocidas.push(e);
    for (const c of casan) objetivos.add(c);
  }
  return { objetivos, desconocidas };
}

/**
 * La COLA de `reclasificar --marcar <destino>`: las filas que el capitán va a contestar con sí/no
 * («¿esto fue de la boda?»). Existe para las categorías que se alcanzan SÓLO por override
 * (`solo_override`): ahí no hay regla que generalizar, y elegir el número de la categoría fila por
 * fila es la forma de equivocarse de número a la décima.
 *
 * El CONTRATO DE LADO vale también acá: una fila cuyo signo no admite la categoría destino NO
 * entra a la cola (un abono jamás se marca como gasto). `aplicarOverrides` no mira el lado, así
 * que este filtro es el que impide escribir el override contradicho.
 *
 * @param filas  [{id, fecha, descripcion, monto_centavos, linea_hash, actual}]
 * @param opts   {destino, tax, objetivos:Set, desde?:'AAAA-MM', hasta?:'AAAA-MM', texto?:string}
 * @returns {{ok:boolean, motivo:(string|null), cola:Array}}  ordenada por peso en dinero.
 */
export function colaDeMarcado(filas, { destino, tax, objetivos, desde = null, hasta = null, texto = null }) {
  const cat = (tax?.categorias || []).find((c) => c.id === destino);
  if (!cat) return { ok: false, motivo: "destino-inexistente", cola: [] };
  if (!(objetivos instanceof Set) || objetivos.size === 0) return { ok: false, motivo: "sin-objetivos", cola: [] };
  const aguja = texto == null ? null : String(texto).trim().toLowerCase();
  if (aguja === "") return { ok: false, motivo: "texto-vacio", cola: [] };
  const ladoCat = cat.lado ?? "ambos";
  const cola = filas
    .filter((f) => f.actual !== destino && objetivos.has(f.actual))
    .filter((f) => {
      const lado = f.monto_centavos < 0 ? "cargo" : f.monto_centavos > 0 ? "abono" : null;
      return lado != null && (ladoCat === "ambos" || ladoCat === lado);
    })
    .filter((f) => {
      const mes = String(f.fecha || "").slice(0, 7);
      return (desde == null || mes >= desde) && (hasta == null || mes <= hasta);
    })
    .filter((f) => aguja == null || String(f.descripcion || "").toLowerCase().includes(aguja))
    .sort((a, b) => Math.abs(b.monto_centavos) - Math.abs(a.monto_centavos));
  return { ok: true, motivo: null, cola };
}
