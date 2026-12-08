// etiquetas — las ETIQUETAS MANUALES por transacción: beneficiario (p. ej. «padres») y
// atribución (quién hizo la compra: «propia» · «hermano»), ORTOGONALES a la categoría.
//
// POR QUÉ UN ARCHIVO APARTE DE `reclasificacion.mjs`: la categoría es QUÉ es un gasto; el
// beneficiario es PARA QUIÉN; la atribución es QUIÉN LO HIZO. Tres hechos distintos sobre la
// MISMA fila, y el store de overrides tiene consumidores que cuentan y juzgan por `categoria`
// (`resumenAprendizaje`, `aplicarOverrides`): meterles registros sin categoría les cambiaría el
// contrato. Acá vive un store HERMANO (`data/etiquetas.json`), con la MISMA forma de acto
// (simular → token → aplicar) y la MISMA escritura privada; la categorización no lo lee y él no
// toca la categorización: una etiqueta NUNCA cambia una `linea_hash` ni una fila del ledger.
//
// DOS DIMENSIONES INDEPENDIENTES, una por campo: marcar la atribución de una fila NO le quita
// su beneficiario ni al revés (`ponerMarca` FUSIONA por `linea_hash`). La ausencia de los dos
// es «sin asignar» — un estado visible, jamás inventado: `unirEtiquetas` devuelve `null` y la
// terminal lo DICE. Un rol de tarjeta adicional NO es una declaración de quién es el titular:
// por eso las atribuciones son un catálogo CERRADO y manual, sin inferencia automática.
//
// PURO: no toca disco ni base. El CLI y el acto leen y escriben el JSON.
//
// LEAK-SAFE: el store guarda hashes y palabras de un catálogo cerrado — ni descripciones ni montos.

export const VERSION = 1;

/** El catálogo CERRADO de beneficiarios manuales. Un valor nuevo entra ACÁ, nunca tecleado libre. */
export const BENEFICIARIOS = Object.freeze(["padres"]);

/** El catálogo CERRADO de atribuciones. «Sin asignar» es la AUSENCIA del campo, no un valor. */
export const ATRIBUCIONES = Object.freeze(["propia", "hermano"]);

// La forma CERRADA de un registro: un campo desconocido se RECHAZA (un typo silencioso en un
// nombre de campo sería una etiqueta que nadie lee).
const CAMPOS = new Set(["linea_hash", "beneficiario", "atribucion", "fecha"]);
const RE_HASH = /^[0-9a-f]{16,}$/i;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

export function storeVacio() {
  return { version: VERSION, marcas: [] };
}

/**
 * Normaliza lo leído del disco sin JUZGAR las marcas (eso es de `validarMarca`): tolera el
 * JSON viejo o ajeno y conserva los campos tal cual (la fusión depende de ellos). Un archivo que
//  no tiene forma de store devuelve el vacío — «no hay nada» no es un error.
 */
export function normalizarStore(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.marcas)) return storeVacio();
  return { version: raw.version ?? VERSION, marcas: raw.marcas.filter((m) => m && typeof m === "object") };
}

/** Índice `linea_hash → marca`. El último gana si hubiera duplicados. */
export function indexar(store) {
  const m = new Map();
  for (const marca of normalizarStore(store).marcas) {
    if (typeof marca.linea_hash === "string" && marca.linea_hash) m.set(marca.linea_hash, marca);
  }
  return m;
}

/**
 * El juez de UNA marca. EstRICTO con lo opcional: un valor fuera del catálogo o un campo
 * desconocido se rechazan con motivo, jamás se guardan «de todas formas».
 * @returns {{ok:true} | {ok:false, errores:string[]}}
 */
export function validarMarca(marca) {
  const base = validarValores(marca, { exigirEtiqueta: true });
  return base;
}

/**
 * El juez de una OPERACIÓN sobre una marca (lo que la pantalla y la terminal mandan): igual de
 * estricto con los VALORES, pero admite la operación «quitar» — una marca cuyos campos nombrados
 * son todos `null` LIMPIA esas dimensiones y su resultado puede ser la fila SIN ASIGNAR (el
 * registro se elimina: la ausencia no se guarda como valor). Una operación que no nombra ninguna
 * dimensión no es nada (`sin-cambio`).
 */
export function validarOperacion(marca) {
  return validarValores(marca, { exigirEtiqueta: false });
}

function validarValores(marca, { exigirEtiqueta }) {
  const errores = [];
  if (!marca || typeof marca !== "object") return { ok: false, errores: ["marca-vacia"] };
  if (typeof marca.linea_hash !== "string" || !RE_HASH.test(marca.linea_hash)) errores.push("linea-hash-invalido");
  for (const k of Object.keys(marca)) {
    if (!CAMPOS.has(k)) errores.push(`campo-desconocido:${k}`);
  }
  const sinValor = (v) => v === undefined || v === null;
  if (exigirEtiqueta && sinValor(marca.beneficiario) && sinValor(marca.atribucion)) errores.push("sin-etiqueta");
  if (!exigirEtiqueta && !("beneficiario" in marca) && !("atribucion" in marca)) errores.push("sin-cambio");
  if (!sinValor(marca.beneficiario) && !BENEFICIARIOS.includes(marca.beneficiario)) {
    errores.push(`beneficiario-invalido:${marca.beneficiario}`);
  }
  if (!sinValor(marca.atribucion) && !ATRIBUCIONES.includes(marca.atribucion)) {
    errores.push(`atribucion-invalida:${marca.atribucion}`);
  }
  if (marca.fecha != null && !RE_DIA.test(marca.fecha)) errores.push("fecha-invalida");
  return { ok: errores.length === 0, errores };
}

/**
 * Pone (FUSIONA) una marca por `linea_hash`. La independencia de las dimensiones vive acá:
 * los campos presentes en `marca` pisan los del registro previo y los ausentes lo conservan;
 * un campo en `null` lo QUITA. Si al fusionar no queda ni beneficiario ni atribución, el
 * registro se ELIMINA («sin asignar» no se guarda como valor). Devuelve un store NUEVO.
 */
export function ponerMarca(store, marca) {
  const s = normalizarStore(store);
  const previo = indexar(s).get(marca.linea_hash) ?? { linea_hash: marca.linea_hash };
  const fusion = { ...previo };
  for (const campo of ["beneficiario", "atribucion", "fecha"]) {
    if (campo in marca) fusion[campo] = marca[campo] ?? null;
  }
  const resto = s.marcas.filter((m) => m.linea_hash !== marca.linea_hash);
  const quedaAlgo = fusion.beneficiario != null || fusion.atribucion != null;
  return { ...s, marcas: quedaAlgo ? [...resto, fusion] : resto };
}

/** Quita TODAS las etiquetas de una fila (no mira el ledger: el store se escribe aunque no hubiera nada). */
export function quitarMarca(store, lineaHash) {
  const s = normalizarStore(store);
  return { ...s, marcas: s.marcas.filter((m) => m.linea_hash !== lineaHash) };
}

/**
 * Une las etiquetas a las filas (composición, no juicio): cada fila gana `etiqueta`, que es
 * `{beneficiario, atribucion}` o `null` cuando la fila no tiene ninguna. `null` se DICE: quien
 * filtra por «sin asignar» se queda con estas filas, y una fila jamás nace atribuida por default.
 */
export function unirEtiquetas(filas, store) {
  const idx = indexar(store);
  return filas.map((f) => {
    const m = idx.get(f.linea_hash) ?? null;
    const etiqueta = m && (m.beneficiario != null || m.atribucion != null)
      ? { beneficiario: m.beneficiario ?? null, atribucion: m.atribucion ?? null }
      : null;
    return { ...f, etiqueta };
  });
}

/** Qué filas tienen al menos una etiqueta (para el «con etiqueta / sin asignar» de las vistas). */
export const conEtiqueta = (f) => f.etiqueta != null;

/** Conteos por valor de cada dimensión: lo que el `--estado` de la terminal imprime. */
export function resumenDeEtiquetas(store) {
  const contar = (campo) => {
    const por = new Map();
    for (const m of normalizarStore(store).marcas) {
      const v = m[campo];
      if (v == null) continue;
      por.set(v, (por.get(v) ?? 0) + 1);
    }
    return [...por.entries()].map(([valor, n]) => ({ valor, n })).sort((a, b) => b.n - a.n || a.valor.localeCompare(b.valor));
  };
  return { beneficiarios: contar("beneficiario"), atribuciones: contar("atribucion"), marcas: normalizarStore(store).marcas.length };
}
