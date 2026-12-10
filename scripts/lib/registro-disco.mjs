// registro-disco — el armado IMPURO del registro de recibos, UNA sola vez.
//
// `registro-recibos.mjs` es PURO y juzga. Acá vive lo que toca el disco y el grafo de git, y
// vive una sola vez porque lo usan TRES consumidores (`recibo.mjs`, `self-audit.mjs` y la
// suite): dos copias del mismo armado se separan, y la que se queda atrás es la que un día
// audita un árbol que ya no es el que se acuña. Mismo reparto que `cobertura.mjs` ↔
// `cobertura-disco.mjs`.
//
// LA MITAD QUE MIRA LAS RAMAS HERMANAS. `siguienteNumero` derivaba del árbol LOCAL, que no
// sabe nada de las otras entregas vivas: dos ramas salidas del mismo `main` derivaban
// inevitablemente el MISMO número (medido cuatro veces el 2026-09-19). `numerosDeRefsHermanas`
// le agrega los números ya reclamados por las ramas que este repo YA conoce — las que tiene
// fetcheadas. No es una fuente nueva de verdad: son los MISMOS marcadores, leídos en otra ref.
//
// NO HAY RED ACÁ, Y ES DELIBERADO. Se leen refs que ya están en el repo (`for-each-ref`,
// `cat-file`, `ls-tree`); no se hace `fetch` ni se habla con ninguna forja. Traerse `gh/main`
// sigue siendo un acto del capitán. Eso mantiene intacto el guard de superficie de red
// (`onboarding-privacy.mjs`: un solo archivo de `scripts/` puede importar un módulo de red) y
// deja a `recibo nuevo` corriendo sin conexión.
//
// SI GIT NO SE PUEDE CONSULTAR, SE DICE — no se calla. Un árbol de prueba fuera del repo, un
// git ausente o un `for-each-ref` que falla devuelven `consultado:false` con su motivo, y el
// CLI lo IMPRIME. Ciego no es verde: sin refs el número vuelve a salir sólo del árbol local,
// que es exactamente el comportamiento que produjo el defecto, y quien acuña tiene que saberlo.
//
// LEAK-SAFE: de acá sólo salen nombres de archivo de recibo, números de secuencia y conteos.

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { DIR_MARCADORES, NOMBRE_INICIO, RE_MARCADOR, entradasDelRegistroViejo, parseInicio } from "./registro-recibos.mjs";

/** Lee `receipts/registro/` tal cual está. Un fichero ilegible entra con contenido vacío. */
export function leerMarcadores(receiptsDir) {
  const dir = join(receiptsDir, DIR_MARCADORES);
  if (!existsSync(dir)) return { hayDirectorio: false, marcadores: [], inicio: null };
  const marcadores = [];
  let inicio = null;
  for (const nombre of readdirSync(dir).sort()) {
    const ruta = join(dir, nombre);
    let contenido = "";
    try {
      if (statSync(ruta).isDirectory()) continue;
      contenido = readFileSync(ruta, "utf8");
    } catch {
      contenido = "";
    }
    // Un INICIO válido es la partida de una copia, no un recibo; uno ilegible queda entre los
    // marcadores para que la auditoría lo nombre como malformado.
    if (nombre === NOMBRE_INICIO && parseInicio(contenido) !== null) inicio = parseInicio(contenido);
    else marcadores.push({ nombre, contenido });
  }
  return { hayDirectorio: true, marcadores, inicio };
}

/**
 * Todo lo que `auditarRegistro` necesita, leído del disco de una sola vez.
 * `registroViejo` es `null` cuando `receipts/REGISTRO.md` no está (no es una rotura: es prosa).
 */
export function insumosDeAuditoria(receiptsDir) {
  const { hayDirectorio, marcadores, inicio } = leerMarcadores(receiptsDir);
  const registroPath = join(receiptsDir, "REGISTRO.md");
  return {
    hayDirectorio,
    marcadores,
    inicio,
    archivos: existsSync(receiptsDir) ? readdirSync(receiptsDir) : [],
    registroViejo: existsSync(registroPath) ? readFileSync(registroPath, "utf8") : null,
  };
}

/** Los números que el árbol de trabajo ya tiene reclamados. */
export function numerosLocales(marcadores) {
  return marcadores.filter((m) => RE_MARCADOR.test(m.nombre)).map((m) => Number(m.nombre));
}

function git(cwd, args, entrada) {
  return execFileSync("git", args, {
    cwd,
    input: entrada,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "ignore"],
    maxBuffer: 32 * 1024 * 1024,
  });
}

/** Los oids DISTINTOS a los que resuelve `<ref>:<ruta>` en todas las refs, de un solo `cat-file`. */
function oidsDistintos(raiz, refs, ruta, tipo) {
  const salida = git(raiz, ["cat-file", "--batch-check"], refs.map((r) => `${r}:${ruta}\n`).join(""));
  return [
    ...new Set(
      salida
        .split("\n")
        .map((l) => l.split(" "))
        // `<oid> <tipo> <size>`; una ref sin esa ruta sale `<input> missing` y se cae sola.
        .filter((p) => p.length === 3 && p[1] === tipo)
        .map((p) => p[0]),
    ),
  ];
}

/**
 * Los números reclamados por las ramas hermanas que este repo ya conoce.
 *
 * SÓLO LAS REFS NO FUSIONADAS EN `HEAD` (`--no-merged`): una rama ya fusionada no puede
 * reclamar un número que el árbol de trabajo no vea, así que consultarla sería trabajo puro.
 *
 * No es un bucle de N `ls-tree` porque este clon tiene 190 refs: un `cat-file --batch-check`
 * resuelve TODAS las refs a la vez y después sólo se abren los objetos DISTINTOS (muchas ramas
 * comparten el mismo `receipts/registro/`).
 *
 * SE MIRAN LAS DOS FORMAS DEL REGISTRO, Y NO ES NOSTALGIA. Una rama abierta antes de que esto
 * aterrizara acuña con el CLI viejo, o sea anexa una línea a `receipts/REGISTRO.md` y no
 * escribe marcador: mirando sólo los marcadores, la prevención sería CIEGA justo contra las
 * ramas que hoy están vivas. Pasó de verdad mientras se escribía esto — `gh/main` aterrizó un
 * 0159 en formato viejo y este árbol iba a acuñar el mismo. Cuando ya no queden ramas del CLI
 * viejo, esa mitad devuelve cero y no cuesta nada: degrada a no-op sola.
 *
 * @returns {{consultado:boolean, motivo:string|null, refs:number, numeros:number[]}}
 */
export function numerosDeRefsHermanas(receiptsDir) {
  const fuera = (motivo) => ({ consultado: false, motivo, refs: 0, numeros: [] });

  let raiz;
  try {
    raiz = git(receiptsDir, ["rev-parse", "--show-toplevel"]).trim();
  } catch {
    return fuera("no-es-un-arbol-de-git");
  }
  if (!raiz) return fuera("no-es-un-arbol-de-git");

  // Las rutas que se consultan en cada ref son las del directorio REAL que se está acuñando,
  // relativas a la raíz del repo — no constantes: así un árbol de prueba dentro del repo
  // consulta su propia ruta y nunca los marcadores de `receipts/`.
  const rel = relative(resolve(raiz), resolve(receiptsDir));
  if (rel.startsWith("..") || rel.startsWith(sep)) return fuera("el-directorio-esta-fuera-del-repo");
  const base = rel.split(sep).join("/");
  const rutaMarcadores = base ? `${base}/${DIR_MARCADORES}` : DIR_MARCADORES;
  const rutaRegistroViejo = base ? `${base}/REGISTRO.md` : "REGISTRO.md";

  let refs;
  try {
    refs = git(raiz, ["for-each-ref", "--no-merged", "HEAD", "--format=%(refname)", "refs/heads", "refs/remotes"])
      .split("\n")
      .filter(Boolean);
  } catch {
    return fuera("no-se-pudieron-listar-las-refs");
  }
  if (refs.length === 0) return { consultado: true, motivo: null, refs: 0, numeros: [] };

  const numeros = new Set();
  try {
    for (const oid of oidsDistintos(raiz, refs, rutaMarcadores, "tree")) {
      for (const nombre of git(raiz, ["ls-tree", "--name-only", oid]).split("\n")) {
        if (RE_MARCADOR.test(nombre)) numeros.add(Number(nombre));
      }
    }
  } catch {
    return fuera("no-se-pudieron-leer-los-marcadores-de-las-refs");
  }
  try {
    for (const oid of oidsDistintos(raiz, refs, rutaRegistroViejo, "blob")) {
      for (const linea of entradasDelRegistroViejo(git(raiz, ["cat-file", "blob", oid]))) {
        const n = Number(linea.slice(0, 4));
        if (Number.isInteger(n) && n > 0) numeros.add(n);
      }
    }
  } catch {
    return fuera("no-se-pudo-leer-el-registro-viejo-de-las-refs");
  }
  return { consultado: true, motivo: null, refs: refs.length, numeros: [...numeros].sort((a, b) => a - b) };
}
