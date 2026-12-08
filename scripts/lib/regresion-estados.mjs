// regresion-estados — lógica PURA del riel de regresión por archivo real (SPEC-F2§B1).
//
// EL RIEL: cada estado real, una vez que cuadra al ingerir, deja un EXTRACT CANÓNICO
// bendecido. En cada corrida se re-extrae del MISMO camino (extraerPaginas +
// extraerMovimientos + perfil) y se compara contra el bendecido. Un extract que cambia sin
// que nadie lo pida = ROJO: es la forma larvaria del "número falso que no se queja", cazada
// antes de que el dato malo entre al ledger.
//
// LEAK RULE (hierro): la comparación y sus reportes cargan ARCHIVO + CONTEOS + ORDINALES +
// NOMBRES DE CAMPO, jamás el valor. Los extracts bendecidos (que SÍ tienen cifras) viven
// exclusivamente en data/regresion/ (gitignored, local-only); ningún test de la suite los lee.
// Este módulo es función pura sobre objetos: no abre PDFs, no toca disco.

import { join } from "node:path";

// El orden canónico de las claves. JSON.stringify preserva el orden de inserción de claves
// string, así que construir en este orden + ordenar filas por ordinal = serialización estable.
const CAMPOS_FILA = ["ordinal", "fecha", "monto_centavos", "saldo_centavos", "descripcion"];
// Los campos de fila que la comparación mira. `monto_centavos` está acá a propósito: quitarlo
// es el sabotaje de §B1 (la comparación ignora el monto ⇒ una alteración de monto pasa).
const CAMPOS_COMPARADOS = ["fecha", "monto_centavos", "saldo_centavos", "descripcion"];
const CAMPOS_META = ["institucion", "periodo", "formato", "origen_sha256"];

/**
 * Filas de `extraerMovimientos` (fecha, descripcion, monto_centavos, saldo_centavos) → extract
 * canónico. El ordinal se asigna por POSICIÓN de extracción (1-based): es la identidad estable
 * de una fila entre corridas, lo que permite nombrar la divergente sin imprimir su contenido.
 */
export function construirExtracto({ institucion, periodo, formato, origen_sha256 }, filas) {
  const fs = filas.map((f, i) => ({
    ordinal: i + 1,
    fecha: f.fecha ?? null,
    monto_centavos: f.monto_centavos ?? null,
    saldo_centavos: f.saldo_centavos ?? null,
    descripcion: f.descripcion ?? null,
  }));
  return { institucion, periodo, formato, origen_sha256, filas: fs };
}

/** Extract canónico → JSON determinista (claves en orden fijo, filas por ordinal, \n final). */
export function serializar(extracto) {
  const filas = [...(extracto.filas || [])]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((f) => {
      const o = {};
      for (const k of CAMPOS_FILA) o[k] = f[k] ?? null;
      return o;
    });
  const orden = {};
  for (const k of CAMPOS_META) orden[k] = extracto[k] ?? null;
  orden.filas = filas;
  return `${JSON.stringify(orden, null, 2)}\n`;
}

/**
 * Compara el extract bendecido contra el fresco. LEAK-SAFE: devuelve conteos, metadatos
 * divergentes (por NOMBRE) y ordinales divergentes con los NOMBRES de campo que cambiaron.
 * Nunca un valor.
 * @returns {{ok, metaDiv:string[], divergencias:Array<{ordinal,campos:string[]}>, filasEsperadas, filasObtenidas}}
 */
export function comparar(esperado, obtenido) {
  const metaDiv = CAMPOS_META.filter((k) => String(esperado?.[k]) !== String(obtenido?.[k]));
  const porOrd = (fs) => new Map((fs || []).map((f) => [f.ordinal, f]));
  const E = porOrd(esperado?.filas);
  const O = porOrd(obtenido?.filas);
  const ordinales = [...new Set([...E.keys(), ...O.keys()])].sort((a, b) => a - b);
  const divergencias = [];
  for (const ord of ordinales) {
    const e = E.get(ord);
    const o = O.get(ord);
    if (!e) { divergencias.push({ ordinal: ord, campos: ["fila-sobrante"] }); continue; }
    if (!o) { divergencias.push({ ordinal: ord, campos: ["fila-faltante"] }); continue; }
    const campos = CAMPOS_COMPARADOS.filter((c) => JSON.stringify(e[c] ?? null) !== JSON.stringify(o[c] ?? null));
    if (campos.length) divergencias.push({ ordinal: ord, campos });
  }
  return {
    ok: metaDiv.length === 0 && divergencias.length === 0,
    metaDiv,
    divergencias,
    filasEsperadas: (esperado?.filas || []).length,
    filasObtenidas: (obtenido?.filas || []).length,
  };
}

/** Reporte de divergencia como líneas LEAK-SAFE (archivo, conteos, ordinales, nombres de campo). */
export function reporteDivergencia(cmp, { archivo, institucion, periodo }) {
  const L = [`regresion: DIVERGENCIA — ${institucion} ${periodo} (${archivo})`];
  L.push(`  filas esperadas=${cmp.filasEsperadas} obtenidas=${cmp.filasObtenidas}`);
  if (cmp.metaDiv.length) L.push(`  metadatos divergentes: ${cmp.metaDiv.join(", ")}`);
  if (cmp.divergencias.length) {
    const ords = cmp.divergencias.map((d) => `${d.ordinal}[${d.campos.join(",")}]`).join(" ");
    L.push(`  ordinales divergentes: ${ords}`);
  }
  L.push("  (leak-safe: archivo, conteos, ordinales y nombres de campo; JAMÁS el valor)");
  return L;
}

/** Ruta del extract bendecido: data/regresion/<institucion>/<periodo>.json (institucion puede anidar). */
export function rutaEsperado(baseRegresion, institucion, periodo) {
  return join(baseRegresion, institucion, `${periodo}.json`);
}

/**
 * Bendecir NO pisa lo bendecido: `--bendecir` escribe SOLO donde no hay esperado. Re-bendecir
 * exige `--rebendecir --file <ruta> --motivo "…"`. Un esperado que cambia sin motivo escrito es
 * el número falso larvario. @returns {{ok, motivo?}}
 */
export function validarBendicion({ existeEsperado, rebendecir, motivo, file }) {
  if (rebendecir) {
    if (!file) return { ok: false, motivo: "rebendecir-sin-file" };
    if (!motivo || String(motivo).trim() === "") return { ok: false, motivo: "rebendecir-sin-motivo" };
    return { ok: true };
  }
  if (existeEsperado) return { ok: false, motivo: "ya-bendecido" };
  return { ok: true };
}

/** Línea append-only para bendiciones.log: fecha, archivo, sha viejo → nuevo, motivo. Leak-safe. */
export function entradaBendicion({ fecha, archivo, shaViejo, shaNuevo, motivo }) {
  return `${JSON.stringify({ fecha, archivo, sha_viejo: shaViejo ?? null, sha_nuevo: shaNuevo, motivo })}\n`;
}

/**
 * Exit de una corrida. `sin-bendecir` NO es verde: ciego ≠ verde, no existe "pasa porque no
 * miré". Sacar 'sin-bendecir' de este set es el sabotaje de §B1 (que un archivo sin esperado
 * cuente como verde). @param resultados {Array<{estado:'verde'|'divergencia'|'sin-bendecir'|'extractor-ausente'}>}
 */
export function exitDeCorrida(resultados) {
  if (resultados.some((r) => r.estado === "extractor-ausente")) return 3;
  if (resultados.some((r) => r.estado === "divergencia" || r.estado === "sin-bendecir")) return 1;
  return 0;
}
