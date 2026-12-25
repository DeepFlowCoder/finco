// poda-continua — production exports no production module imports, and local definitions of `pesos`.
// Pure: it takes `{ruta, texto}` and returns findings; it touches no disk. `scripts/lib/poda-continua.test.mjs`
// runs it over `git ls-files`.
// It lives in tests/ because only tests use its own exports: under scripts/ the rule would refute itself.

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
 * What a module consumes from another, by the name it imports. `"*"` means "everything" (a dynamic
 * import with a literal path, or a namespace passed whole): there the judge cannot see what is used, so
 * it counts every export of the target as used (the safe side: it never suggests deleting something
 * that may be used). A re-export is not consumption: `reexportacionesDe` reads it.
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
  for (const i of importsDe(texto)) if (i.dinamico && i.especificador) agregar(i.especificador, new Set(["*"]));
  return consumos;
}

/**
 * A module's re-exports, `export { a as b } from "./x.mjs"` and `export * from "./x.mjs"`. They pass a
 * name on without using it, so they are not consumption: whoever imports the name from the re-exporter
 * consumes it in the module that defines it. Counting the re-export itself as a use would hide every
 * name a facade such as ledger.mjs passes on, even one only tests import.
 * @returns {{destino: string, nombres: Map<string, string>|null}[]} public name → name in the target; null for `export *`
 */
function reexportacionesDe(texto, rutaOrigen, resolver) {
  const salida = [];
  for (const m of texto.matchAll(/\bexport\s*(\*|\{([^}]*)\})\s*from\s*["']([^"']+)["']/g)) {
    const destino = resolver(rutaOrigen, m[3]);
    if (!destino) continue;
    if (m[1] === "*") { salida.push({ destino, nombres: null }); continue; }
    const nombres = new Map();
    for (const p of m[2].split(",")) {
      const [enDestino, publico = enDestino] = p.trim().split(/\s+as\s+/);
      if (enDestino) nombres.set(publico, enDestino);
    }
    salida.push({ destino, nombres });
  }
  return salida;
}

/**
 * Production exports no production module consumes by name, following re-exports to the module that
 * defines each name. A finding names that module, where the code to keep or delete lives.
 * @returns {{archivo: string, nombre: string, uso: "solo-pruebas"|"ninguno"}[]}
 */
export function exportacionesSinImportador(archivos, resolver) {
  const propias = new Map(archivos.map((a) => [a.ruta, exportacionesDe(a.texto)]));
  const reexportaciones = new Map(archivos.map((a) => [a.ruta, reexportacionesDe(a.texto, a.ruta, resolver)]));
  // ES semantics: `export *` passes on every name but `default`, and a name the module exports itself or
  // re-exports by name shadows the one a star would pass on.
  const pasaPorEstrella = (archivo, nombre) => nombre !== "default" && !propias.get(archivo)?.includes(nombre)
    && !(reexportaciones.get(archivo) ?? []).some((r) => r.nombres?.has(nombre));
  // The table doubles as the visited set, so a cycle of re-exports ends.
  const consumir = (tabla, destino, nombre) => {
    if (!tabla.has(destino)) tabla.set(destino, new Set());
    if (tabla.get(destino).has(nombre)) return;
    tabla.get(destino).add(nombre);
    for (const { destino: siguiente, nombres } of reexportaciones.get(destino) ?? []) {
      if (nombres === null) {
        if (nombre === "*" || pasaPorEstrella(destino, nombre)) consumir(tabla, siguiente, nombre);
      } else if (nombre === "*") {
        for (const enDestino of nombres.values()) consumir(tabla, siguiente, enDestino);
      } else if (nombres.has(nombre)) {
        consumir(tabla, siguiente, nombres.get(nombre));
      }
    }
  };
  const consumidosPorProduccion = new Map();
  const consumidosPorPruebas = new Map();
  for (const a of archivos) {
    const tabla = esProduccion(a.ruta) ? consumidosPorProduccion : consumidosPorPruebas;
    for (const { destino, nombres } of consumosDe(a.texto, a.ruta, resolver)) {
      for (const n of nombres) consumir(tabla, destino, n);
    }
  }
  const hallazgos = [];
  for (const archivo of archivos.map((a) => a.ruta).filter(esProduccion)) {
    const nombres = propias.get(archivo);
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
