// @ts-check
// confinamiento — el LIBRO se abre dentro del árbol que corre el código, o no se abre.
//
// POR QUÉ EXISTE (hallazgo 2 de la auditoría de privacidad, 2026-09-19, ALTO/MEDIDO).
// Un trabajador de la flota corre en una copia desechable que NO tiene `data/` ni
// `config/`, y cuyo git apunta al clon de la flota. Ese aislamiento es real. Pero el
// trabajador corre como el MISMO usuario del sistema que el capitán, así que alcanza
// el clon real por RUTA ABSOLUTA. Medido dos veces (auditoría y recibo 0157): el libro
// real abre en sólo-lectura, 25 tablas, 1874 filas — y las herramientas del propio
// repo lo hacen solas, con una bandera:
//
//     node scripts/compromisos.mjs --db /…/Projects/finanzas-control/data/…/ledger.sqlite
//
// rinde importes REALES a stdout. Un trabajador ES un modelo de lenguaje de terceros:
// en cuanto esos importes salen por su pantalla, están en su contexto, que es el
// "prompt a terceros" que el README prohíbe. Hasta hoy la única frontera era de
// CONDUCTA (el texto del encargo). Esto la vuelve una propiedad del código.
//
// QUÉ CIERRA Y QUÉ NO — declarado, no insinuado.
//   CIERRA el ACCIDENTE: el trabajador que "para depurar" apunta una herramienta del
//   repo al libro real. Ése es el modelo de amenaza que la auditoría nombró.
//   NO CIERRA al malicioso: `node -e 'new DatabaseSync(<ruta>)'` no pasa por acá, y
//   ninguna guarda escrita en este repo puede verlo. Ver §5 del recibo 0157.
//
// POR QUÉ LA RAÍZ SALE DE `import.meta.url` Y NO DE UNA BANDERA NI DE `process.cwd()`.
// La raíz es DÓNDE VIVE EL CÓDIGO QUE ESTÁ CORRIENDO, un hecho que el proceso no elige.
// Una bandera la elige quien invoca — o sea, el accidente se auto-autoriza. `cwd` la
// elige un `cd`. Con `import.meta.url` la asimetría es ESTRUCTURAL y no hay que
// declarar nada: el árbol del capitán contiene su `data/`, así que el capitán pasa; el
// árbol del trabajador no lo contiene, así que lo único que podría abrir está fuera.
//
// POR QUÉ NO HAY VARIABLE "ESTA CORRIDA ES DE UN TRABAJADOR".
// Sería fail-OPEN: un despacho que olvide ponerla deja la corrida sin guarda, y
// entonces la barrera vuelve a depender de que alguien se acuerde — que es exactamente
// la conducta que esto viene a reemplazar. Una marca que puede faltar es una guarda que
// puede faltar. Acá no hay nada que declarar: se mide dónde está el fichero.
//
// POR QUÉ NO HAY ESCAPE.
// Toda escotilla es lo primero que teclea quien acaba de ser rechazado. Si el capitán
// necesita leer un libro que está fuera de su árbol (un respaldo restaurado en
// `/Volumes`), lo COPIA adentro: un `cp`, y aterriza bajo su `data/` gitignored, que es
// donde pertenece. Por eso el mensaje de rechazo tampoco nombra ninguna salida.

import { realpathSync, lstatSync } from "node:fs";
import { dirname, basename, join, sep, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

/** Vocabulario CERRADO de negativas. Un motivo nuevo se agrega acá o no existe. */
export const MOTIVOS = Object.freeze({
  FUERA: "libro-fuera-del-arbol",
  SIN_ANCESTRO: "ruta-sin-ancestro-medible",
  ENLACE_ROTO: "enlace-roto",
});

export const GLOSAS = Object.freeze({
  [MOTIVOS.FUERA]: "el libro no está bajo el árbol que corre este código",
  [MOTIVOS.SIN_ANCESTRO]: "no se pudo resolver ni un ancestro de la ruta",
  [MOTIVOS.ENLACE_ROTO]: "la ruta es un enlace que no apunta a nada",
});

/**
 * PURA. ¿`ruta` cae DENTRO de `raiz`?
 *
 * La frontera es de SEGMENTO, jamás un prefijo de texto. Con `startsWith` a secas,
 * `/x/finanzas-control-2/data/…` cae "dentro" de `/x/finanzas-control` — o sea que el
 * clon de al lado del capitán pasaría la guarda. Es el defecto clásico de esta función
 * y el primer sabotaje del falsador.
 */
export function dentroDeRaiz(ruta, raiz) {
  if (typeof ruta !== "string" || typeof raiz !== "string") return false;
  if (!ruta || !raiz) return false;
  if (ruta === raiz) return true;
  return ruta.startsWith(raiz.endsWith(sep) ? raiz : raiz + sep);
}

/** PURA. La primera raíz que contiene la ruta, o `null`. */
export function raizQueContiene(ruta, raices) {
  if (!Array.isArray(raices)) return null;
  for (const r of raices) if (dentroDeRaiz(ruta, r)) return r;
  return null;
}

/** PURA. El texto del rechazo. Nombra la frontera; NO nombra ninguna salida. */
export function mensajeDeRechazo(pedida, permiso, quien = "este comando") {
  const l = [
    `${quien}: RECHAZADO — [${permiso.motivo}] ${GLOSAS[permiso.motivo] ?? ""}`.trimEnd(),
    `  pedida:   ${pedida}`,
  ];
  if (permiso.resuelta && permiso.resuelta !== pedida) l.push(`  resuelve: ${permiso.resuelta}`);
  for (const r of permiso.raices ?? []) l.push(`  árbol:    ${r}`);
  l.push("  El libro de otra copia del repo no se abre desde ésta. Si el dato que");
  l.push("  buscas es real, no es de este proceso; si es de prueba, va bajo este árbol.");
  return l.join("\n");
}

// ── La mitad IMPURA: resolver la ruta antes de juzgarla ───────────────────────

const AQUI = fileURLToPath(import.meta.url);           // <árbol>/scripts/lib/confinamiento.mjs

/** El árbol donde vive ESTE fichero. Se resuelve una vez, al cargar el módulo. */
export const RAIZ_DEL_ARBOL = (() => {
  const crudo = dirname(dirname(dirname(AQUI)));
  try { return realpathSync(crudo); } catch { return crudo; }
})();

/**
 * Las raíces por las que un libro puede pasar.
 *
 * El temporal del sistema está adentro A PROPÓSITO: las 21 herramientas de
 * `tests/herramientas/` corren sobre bases de descarte en `mktemp -d`, y sin él la
 * suite entera se cae. Es un HUECO declarado (un trabajador podría copiar el libro a
 * `/tmp` y leerlo desde ahí) — pero eso ya no es un accidente, son dos actos.
 *
 * UNDER THE TEST RUNNER (`NODE_TEST_CONTEXT`, which the runner passes to its children) the tree
 * is NOT a root: only the system temp folder is. A test that forgets to isolate cannot open a
 * ledger under the tree's `data/`; it is refused with `fuera-del-arbol` and goes red instead of
 * touching the data of whoever runs the suite. `entorno` is a function parameter ONLY so both
 * branches can be tested; no flag or variable loosens it.
 */
export function raicesPermitidas(entorno = process.env) {
  const raices = entorno.NODE_TEST_CONTEXT ? [] : [RAIZ_DEL_ARBOL];
  for (const t of entorno.NODE_TEST_CONTEXT ? [tmpdir()] : [tmpdir(), "/tmp"]) {
    try {
      const real = realpathSync(t);
      if (!raices.includes(real)) raices.push(real);
    } catch { /* sin temporal: una raíz menos, nunca una de más */ }
  }
  return raices;
}

/**
 * El primer ancestro que EXISTE, resuelto, con los segmentos que aún no existen
 * pegados de vuelta.
 *
 * Hace falta porque un `--db` legítimo puede apuntar a un fichero que todavía no se
 * creó, dentro de directorios que todavía no se crearon (`falsar-cargar.sh` arma
 * `$TMP/data/base_datos/ledger.sqlite` de cero). Un directorio que aún no existe no es
 * una ceguera: quien manda es el ancestro REAL, y resolverlo cierra de paso la variante
 * "el directorio del medio es un enlace" del hallazgo 3 de la auditoría.
 */
export function realpathDelAncestro(abs) {
  const pendientes = [];
  let cur = abs;
  for (;;) {
    try { return join(realpathSync(cur), ...pendientes); } catch { /* subir */ }
    const padre = dirname(cur);
    if (padre === cur) return null;                    // se acabó el camino sin nada real
    pendientes.unshift(basename(cur));
    cur = padre;
  }
}

/**
 * La ruta que hay que JUZGAR: absoluta y con los enlaces resueltos.
 *
 * La HOJA se sigue si es un enlace. Es la lección ya pagada del hallazgo 3: allá
 * `git check-ignore` juzgaba el NOMBRE del enlace y `writeFileSync` seguía el enlace al
 * destino, o sea que la guarda y la operación miraban ficheros distintos. Acá sería
 * idéntico: un enlace bajo `/tmp` apuntando al libro del capitán pasaría la guarda y
 * `DatabaseSync` abriría el libro del capitán.
 */
export function resolverParaJuicio(ruta) {
  const abs = resolve(ruta);
  let esEnlace = false;
  try { esEnlace = lstatSync(abs).isSymbolicLink(); } catch { /* no existe: normal */ }
  if (esEnlace) {
    try { return { ok: true, resuelta: realpathSync(abs) }; }
    catch { return { ok: false, motivo: MOTIVOS.ENLACE_ROTO }; }
  }
  const resuelta = realpathDelAncestro(abs);
  if (!resuelta) return { ok: false, motivo: MOTIVOS.SIN_ANCESTRO };
  return { ok: true, resuelta };
}

/**
 * ¿Se puede abrir este libro desde este árbol?
 *
 * `raices` es INYECTABLE SÓLO PARA EL TEST (mismo recurso que `abrir` en
 * `pantalla.mjs`): es un parámetro de función, NO una bandera de CLI ni una variable de
 * entorno. Un test de sintaxis fija que `ledger.mjs` lo llama con un solo argumento.
 */
export function permisoDeLibro(ruta, opts = {}) {
  if (ruta === ":memory:") return { ok: true, motivo: null, via: "memoria" };
  const raices = opts.raices ?? raicesPermitidas();
  const r = resolverParaJuicio(ruta);
  if (!r.ok) return { ok: false, motivo: r.motivo, resuelta: null, raices };
  const raiz = raizQueContiene(r.resuelta, raices);
  if (!raiz) return { ok: false, motivo: MOTIVOS.FUERA, resuelta: r.resuelta, raices };
  return { ok: true, motivo: null, resuelta: r.resuelta, raiz };
}

/** Compone las dos mitades: juzga y, si niega, TIRA. Fail-closed por construcción. */
export function exigirLibroDelArbol(ruta, quien = "este comando") {
  const permiso = permisoDeLibro(ruta);
  if (permiso.ok) return permiso;
  const e = /** @type {Error & { code?: string | null }} */ (new Error(mensajeDeRechazo(ruta, permiso, quien)));
  e.code = permiso.motivo;
  throw e;
}
