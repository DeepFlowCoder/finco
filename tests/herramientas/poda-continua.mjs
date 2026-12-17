// poda-continua — exportaciones sin importador de producción y definiciones locales de `pesos`.
// Puro: recibe `{ruta, texto}` y devuelve hallazgos; no toca disco. Lo ejecuta
// `scripts/lib/poda-continua.test.mjs` sobre `git ls-files`.
// Vive en tests/ porque sus propias exportaciones sólo las usan las pruebas: si estuviera en
// scripts/ la regla la refutaría a sí misma.

import { importsDe } from "../../scripts/lib/fronteras.mjs";

/** Producción = lo rastreado bajo scripts/ que es módulo JS y no es prueba (como en fronteras.mjs). */
function esProduccion(ruta) {
  return ruta.startsWith("scripts/") && /\.mjs$/.test(ruta) && !/\.test\.mjs$/.test(ruta);
}

const RE_ID = /[A-Za-z_$][\w$]*/;
const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\$]/g, "\\$&");

/** Los nombres que un módulo exporta por nombre (`export const x`, `export { a as b }`). */
function exportacionesDe(texto) {
  const nombres = new Set();
  for (const m of texto.matchAll(/\bexport\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) nombres.add(m[1]);
  for (const m of texto.matchAll(/\bexport\s*\{([^}]*)\}(?!\s*from)/g)) {
    for (const p of m[1].split(",")) {
      const nombre = p.trim().split(/\s+as\s+/).pop();
      if (nombre && RE_ID.test(nombre) && nombre !== "default") nombres.add(nombre);
    }
  }
  return [...nombres];
}

/**
 * What a module consumes from another, by the name it imports. `"*"` means "everything" (an
 * `export * from`, a dynamic import with a literal path, or a namespace passed whole): there the judge
 * cannot see what is used, so it counts every export of the target as used (the safe side: it never
 * suggests deleting something that may be used).
 * Dynamic imports come from the token scanner in fronteras.mjs, not from a regex over the raw text:
 * an `import("./x.mjs")` in a JSDoc type, another comment, a string or a template's text is not code,
 * and counting it would hide every unused export of that module.
 */
function consumosDe(texto, rutaOrigen, resolver) {
  const consumos = [];
  const agregar = (especificador, nombres) => {
    const destino = resolver(rutaOrigen, especificador);
    if (destino) consumos.push({ destino, nombres });
  };
  for (const m of texto.matchAll(/\bimport\s+([^'"`;]*?)\s+from\s+["']([^"']+)["']/g)) {
    const clausula = m[1].trim();
    const nombres = new Set();
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clausula);
    const llaves = /\{([^}]*)\}/.exec(clausula);
    const defecto = clausula.replace(/\{[^}]*\}/, "").replace(/\*\s+as\s+[\w$]+/, "").replace(/,/g, "").trim();
    if (defecto) nombres.add("default");
    if (llaves) for (const p of llaves[1].split(",")) { const n = p.trim().split(/\s+as\s+/)[0]; if (n) nombres.add(n); }
    if (ns) {
      const sinMiembro = new RegExp(`\\b${escaparRe(ns[1])}\\b(?!\\s*\\.)`).test(texto.replace(m[0], ""));
      if (sinMiembro) nombres.add("*");
      for (const q of texto.matchAll(new RegExp(`\\b${escaparRe(ns[1])}\\.([A-Za-z_$][\\w$]*)`, "g"))) nombres.add(q[1]);
    }
    agregar(m[2], nombres);
  }
  for (const m of texto.matchAll(/\bexport\s*(\*|\{([^}]*)\})\s*from\s*["']([^"']+)["']/g)) {
    if (m[1] === "*") { agregar(m[3], new Set(["*"])); continue; }
    agregar(m[3], new Set(m[2].split(",").map((p) => p.trim().split(/\s+as\s+/)[0]).filter(Boolean)));
  }
  for (const i of importsDe(texto)) if (i.dinamico && i.especificador) agregar(i.especificador, new Set(["*"]));
  return consumos;
}

/**
 * Las exportaciones de producción que ningún módulo de producción consume por nombre.
 * @returns {{archivo: string, nombre: string, uso: "solo-pruebas"|"ninguno"}[]}
 */
export function exportacionesSinImportador(archivos, resolver) {
  const exportadas = archivos.filter((a) => esProduccion(a.ruta))
    .map((a) => ({ archivo: a.ruta, nombres: exportacionesDe(a.texto) }));
  const consumidosPorProduccion = new Map();
  const consumidosPorPruebas = new Map();
  for (const a of archivos) {
    const tabla = esProduccion(a.ruta) ? consumidosPorProduccion : consumidosPorPruebas;
    for (const { destino, nombres } of consumosDe(a.texto, a.ruta, resolver)) {
      if (!tabla.has(destino)) tabla.set(destino, new Set());
      for (const n of nombres) tabla.get(destino).add(n);
    }
  }
  const hallazgos = [];
  for (const { archivo, nombres } of exportadas) {
    const prod = consumidosPorProduccion.get(archivo) ?? new Set();
    const pruebas = consumidosPorPruebas.get(archivo) ?? new Set();
    for (const nombre of nombres) {
      if (prod.has(nombre) || prod.has("*")) continue;
      hallazgos.push({ archivo, nombre, uso: pruebas.has(nombre) || pruebas.has("*") ? "solo-pruebas" : "ninguno" });
    }
  }
  return hallazgos;
}

/**
 * Las definiciones locales de `pesos` en producción: `const pesos =`, `let pesos =`, `function pesos(`.
 * Un `pesos` que sólo es parámetro o propiedad no cuenta.
 * @returns {{archivo: string, linea: number}[]}
 */
export function definicionesDePesos(archivos) {
  const salida = [];
  for (const a of archivos) {
    if (!esProduccion(a.ruta)) continue;
    const lineas = a.texto.split("\n");
    lineas.forEach((linea, i) => {
      if (/\b(?:const|let|var|function)\s+pesos\b/.test(linea)) salida.push({ archivo: a.ruta, linea: i + 1 });
    });
  }
  return salida;
}
