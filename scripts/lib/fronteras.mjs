// fronteras — las capas de scripts/ y las reglas de a quién puede importar cada módulo.
// Puro: recibe rutas y textos, no toca disco. Lo ejecuta `fronteras.test.mjs` sobre `git ls-files`.
//
// LAS CAPAS salen de SPEC-app-local§2 y se leen de arriba hacia abajo; un import sólo baja:
//   entrada  (scripts/*.mjs)                                   los comandos
//   pantalla (lib/app-local/**, hogar-receptor, hogar-pantalla, rutas-hogar, receptor-app-local)   la app y --hogar
//   acciones (lib/acciones/**)                                  {ver, simular, aplicar}
//   dominio  (lib/*.mjs, lib/asesor/**, lib/ingesta-pdf/**, lib/ledger/**, lib/pdf-estado/**, acciones/json-privado)  jueces puros y su disco
// `acciones/json-privado.mjs` es dominio: es «la ÚNICA escritura de los archivos del capitán» y
// lo usan módulos de dominio; los tres módulos de --hogar son pantalla porque sirven la app al
// teléfono e importan su despacho por diseño.
// `receptor-app-local.mjs` is the receiver's transport for `--app`: it hands each request to the app's dispatch.
//
// LAS REGLAS (cada violación nombra archivo, línea y regla):
//   R1 sin ciclos.
//   R2 un import sólo baja de capa (o queda en la suya), y un comando nunca importa a otro. Los que
//      hoy suben están en SUBEN, que sólo se achica: una entrada que ya no existe es rojo.
//   R3 producción no importa *.test.mjs, tests/ ni prototipos/.
//   R4 sólo `node:` y rutas relativas que existen en lo rastreado (cero paquetes npm).
//   R5 un import dinámico no literal en producción falla cerrado, salvo ARNES_EXENTO.
//   R6 toda carpeta bajo scripts/lib está en el mapa, y todo módulo de producción tiene capa.
//   R7 en CARPETA_BANCOS un banco no importa a otro banco; la lista de bancos sale del import de
//      `perfiles.mjs` (el registro PERFILES), no se teclea.
import { posix } from "node:path";
import { ARNES_EXENTO } from "./onboarding-privacy.mjs";

/** De arriba hacia abajo: un import va a una capa de igual o mayor índice. */
export const CAPAS = ["entrada", "pantalla", "acciones", "dominio"];

/** Carpetas de scripts/lib con su capa. Una carpeta nueva es R6 hasta que alguien la nombra aquí. */
export const CARPETAS = {
  "scripts/lib/app-local/": "pantalla",
  "scripts/lib/acciones/": "acciones",
  "scripts/lib/asesor/": "dominio",
  "scripts/lib/ingesta-pdf/": "dominio",
  "scripts/lib/ledger/": "dominio",
  "scripts/lib/pdf-estado/": "dominio",
};
/** La carpeta de bancos (R7): cada banco es un archivo `<banco>.mjs` o `<banco>-*.mjs`. */
export const CARPETA_BANCOS = "scripts/lib/pdf-estado/";
const PERFILES_BANCOS = `${CARPETA_BANCOS}perfiles.mjs`;
const SUELTOS_DE_PANTALLA = new Set([
  "scripts/lib/hogar-receptor.mjs", "scripts/lib/hogar-pantalla.mjs", "scripts/lib/rutas-hogar.mjs",
  "scripts/lib/receptor-app-local.mjs",
]);
const SUELTOS_DE_DOMINIO_EN_ACCIONES = new Set(["scripts/lib/acciones/json-privado.mjs"]);

/**
 * Los imports que hoy suben de capa, congelados con su motivo. Sólo se achica: arreglar uno es
 * mover código (otro encargo) y quitar su línea aquí; una entrada que ya no existe es rojo.
 */
export const SUBEN = [
  { origen: "scripts/lib/cfo-disco.mjs", destino: "scripts/lib/acciones/cargar.mjs", motivo: "el CFO de reglas lanza la ingesta con los mismos argumentos que la app" },
  { origen: "scripts/lib/cfo-disco.mjs", destino: "scripts/lib/acciones/propuestas.mjs", motivo: "lee las propuestas con el acto de la app" },
  { origen: "scripts/lib/cfo-disco.mjs", destino: "scripts/lib/acciones/reglas.mjs", motivo: "ve y quita reglas con el acto de la app" },
  { origen: "scripts/lib/cfo-disco.mjs", destino: "scripts/lib/app-local/insumos.mjs", motivo: "lee los insumos que arma la app" },
  { origen: "scripts/lib/pendientes-datos-disco.mjs", destino: "scripts/lib/acciones/comun.mjs", motivo: "arma insumos y lee el ledger con el helper común de acciones" },
  { origen: "scripts/lib/presupuesto-disco.mjs", destino: "scripts/lib/acciones/comun.mjs", motivo: "arma insumos y lee el ledger con el helper común de acciones" },
  { origen: "scripts/lib/asuntos-cfo.mjs", destino: "scripts/lib/app-local/contrato.mjs", motivo: "usa el contrato de rutas de la app" },
  { origen: "scripts/lib/identidad-instalable.mjs", destino: "scripts/lib/app-local/contrato-aparatos.mjs", motivo: "nombra las rutas de «Aparatos» (RUTAS_APARATOS)" },
  { origen: "scripts/lib/acciones/aparatos.mjs", destino: "scripts/lib/app-local/contrato-aparatos.mjs", motivo: "nombra las rutas de «Aparatos» (RUTAS_APARATOS) y arma el QR con la entrada que lee la app de iPhone (IPHONE_APP)" },
  { origen: "scripts/lib/acciones/atajo-gasto.mjs", destino: "scripts/lib/app-local/contrato-aparatos.mjs", motivo: "nombra las rutas de «Aparatos» (RUTAS_APARATOS)" },
  { origen: "scripts/lib/personas-hogar.mjs", destino: "scripts/lib/rutas-hogar.mjs", motivo: "clasifica rutas con la tabla de --hogar" },
];

/** Producción = lo rastreado bajo scripts/ que es JS de módulo y no es prueba. */
export function esProduccion(ruta) {
  return ruta.startsWith("scripts/") && /\.mjs$/.test(ruta) && !/\.test\.mjs$/.test(ruta);
}

/** La capa de una ruta de producción, o null si ninguna regla del mapa la nombra. */
export function capaDe(ruta) {
  if (!esProduccion(ruta)) return null;
  if (!ruta.startsWith("scripts/lib/")) return ruta.includes("/", "scripts/".length) ? null : "entrada";
  if (SUELTOS_DE_DOMINIO_EN_ACCIONES.has(ruta)) return "dominio";
  for (const [carpeta, capa] of Object.entries(CARPETAS)) if (ruta.startsWith(carpeta)) return capa;
  if (ruta.includes("/", "scripts/lib/".length)) return null;
  return SUELTOS_DE_PANTALLA.has(ruta) ? "pantalla" : "dominio";
}

// ── El extractor ────────────────────────────────────────────────────────────────────────────────
// Un escáner de fichas, no una expresión regular: una regex ve `import "x"` dentro de un comentario,
// una cadena o una plantilla como si fuera real. Ignora comentarios y el TEXTO de las plantillas;
// el código de una `${…}` sí cuenta. Validado una vez contra vm.SourceTextModule (receipt 0480).

// Tras estas palabras un `/` abre una expresión regular; tras cualquier otra palabra, divide.
const ANTES_DE_REGEX = new Set(["return", "typeof", "case", "do", "else", "in", "of", "void", "delete", "throw", "new", "yield", "await", "instanceof"]);
const RE_PALABRA = /[\p{L}\p{N}_$]/u;

/** Fichas de un texto: {t:"w"|"s"|"p"|"tpl", v, l}. `stopEnLlave`: se detiene en la `}` que cierra una `${`. */
function escanear(texto, desde, linea, stopEnLlave) {
  const fichas = [];
  let i = desde;
  let l = linea;
  let prof = 0;
  const ultima = () => fichas[fichas.length - 1];
  while (i < texto.length) {
    const c = texto[i];
    if (c === "\n") { l++; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    if (c === "/" && texto[i + 1] === "/") { while (i < texto.length && texto[i] !== "\n") i++; continue; }
    if (c === "/" && texto[i + 1] === "*") {
      const fin = texto.indexOf("*/", i + 2);
      const hasta = fin < 0 ? texto.length : fin + 2;
      for (let k = i; k < hasta; k++) if (texto[k] === "\n") l++;
      i = hasta;
      continue;
    }
    if (c === '"' || c === "'") {
      const ini = i + 1;
      i++;
      while (i < texto.length && texto[i] !== c && texto[i] !== "\n") i += texto[i] === "\\" ? 2 : 1;
      fichas.push({ t: "s", v: texto.slice(ini, i), l });
      i++;
      continue;
    }
    if (c === "`") {
      fichas.push({ t: "tpl", v: "", l });
      i++;
      while (i < texto.length && texto[i] !== "`") {
        if (texto[i] === "\\") { i += 2; continue; }
        if (texto[i] === "\n") l++;
        if (texto[i] === "$" && texto[i + 1] === "{") {
          const dentro = escanear(texto, i + 2, l, true);
          fichas.push(...dentro.fichas);
          i = dentro.i;
          l = dentro.l;
          continue;
        }
        i++;
      }
      i++;
      continue;
    }
    if (c === "/") {
      const p = ultima();
      const divide = p && (p.t === "s" || p.t === "tpl" || (p.t === "w" && !ANTES_DE_REGEX.has(p.v)) || (p.t === "p" && ")]}".includes(p.v)));
      if (!divide) {
        let clase = false;
        i++;
        while (i < texto.length && texto[i] !== "\n" && (clase || texto[i] !== "/")) {
          if (texto[i] === "\\") i++;
          else if (texto[i] === "[") clase = true;
          else if (texto[i] === "]") clase = false;
          i++;
        }
        i++;
        while (i < texto.length && RE_PALABRA.test(texto[i])) i++;
        fichas.push({ t: "re", v: "", l });
        continue;
      }
    }
    if (RE_PALABRA.test(c)) {
      const ini = i;
      while (i < texto.length && RE_PALABRA.test(texto[i])) i++;
      fichas.push({ t: "w", v: texto.slice(ini, i), l });
      continue;
    }
    if (c === "{") prof++;
    if (c === "}") {
      if (stopEnLlave && prof === 0) return { fichas, i: i + 1, l };
      prof--;
    }
    fichas.push({ t: "p", v: c, l });
    i++;
  }
  return { fichas, i, l };
}

/**
 * What an import clause binds (the tokens between `import` and `from`): each name the target exports,
 * with the local name it takes here. A namespace (`* as ns`) binds `"*"`; a default import, `"default"`.
 */
function ligadurasDe(clausula) {
  const es = (n, t, v) => clausula[n] && clausula[n].t === t && (v === undefined || clausula[n].v === v);
  const ligaduras = [];
  for (let n = 0; n < clausula.length; n++) {
    if (es(n, "p", "*") && es(n + 1, "w", "as") && es(n + 2, "w")) {
      ligaduras.push({ importado: "*", local: clausula[n + 2].v });
      n += 2;
    } else if (es(n, "p", "{")) {
      for (n++; n < clausula.length && !es(n, "p", "}"); n++) {
        if (!es(n, "w") && !es(n, "s")) continue;
        const alias = es(n + 1, "w", "as") && es(n + 2, "w") ? clausula[n + 2].v : null;
        ligaduras.push({ importado: clausula[n].v, local: alias ?? clausula[n].v });
        if (alias) n += 2;
      }
    } else if (es(n, "w")) {
      ligaduras.push({ importado: "default", local: clausula[n].v });
    }
  }
  return ligaduras;
}

/**
 * A module's imports: `import … from "x"`, `import "x"`, `export … from "x"` and the dynamic import.
 * A dynamic import whose argument is not a single string literal comes out with `especificador: null`.
 * A static `import` also carries `leidos`: the names of the target this module's code reads through it.
 * A binding counts only where its local name appears as code outside the import statements, and not
 * as a property (`x.nombre`); a namespace reads the members its code names (`ns.a`), or `"*"` when it
 * is used whole. A name only a comment, a string or a JSDoc type mentions is not read.
 * @param {string} texto
 * @returns {{especificador: string|null, dinamico: boolean, linea: number, leidos?: string[]}[]}
 */
export function importsDe(texto) {
  const f = escanear(texto.startsWith("#!") ? "//" + texto : texto, 0, 1, false).fichas;
  const es = (k, t, v) => f[k] && f[k].t === t && (v === undefined || f[k].v === v);
  const salida = [];
  const estaticos = [];
  const declaracion = new Set();
  for (let k = 0; k < f.length; k++) {
    if (f[k].t !== "w" || (k > 0 && es(k - 1, "p", "."))) continue;
    if (f[k].v === "import") {
      if (es(k + 1, "p", "(")) {
        const literal = es(k + 2, "s") && (es(k + 3, "p", ")") || es(k + 3, "p", ","));
        salida.push({ especificador: literal ? f[k + 2].v : null, dinamico: true, linea: f[k].l });
      } else if (es(k + 1, "s")) {
        salida.push({ especificador: f[k + 1].v, dinamico: false, linea: f[k].l, leidos: [] });
      } else if (es(k + 1, "p", "{") || es(k + 1, "p", "*") || es(k + 1, "w")) {
        for (let j = k + 1; j < f.length && !es(j, "p", ";"); j++) {
          if (es(j, "s") && es(j - 1, "w", "from")) {
            const entrada = { especificador: f[j].v, dinamico: false, linea: f[k].l, leidos: [] };
            salida.push(entrada);
            estaticos.push({ entrada, ligaduras: ligadurasDe(f.slice(k + 1, j - 1)) });
            for (let n = k; n <= j; n++) declaracion.add(n);
            break;
          }
        }
      }
    } else if (f[k].v === "export" && (es(k + 1, "p", "*") || es(k + 1, "p", "{"))) {
      let j = k + 1;
      if (es(j, "p", "{")) while (j < f.length && !es(j, "p", "}")) j++;
      for (; j < f.length && !es(j, "p", ";") && !(f[j].t === "w" && ["export", "import", "const", "let", "function"].includes(f[j].v)); j++) {
        if (es(j, "s") && es(j - 1, "w", "from")) {
          salida.push({ especificador: f[j].v, dinamico: false, linea: f[k].l });
          for (let n = k; n <= j; n++) declaracion.add(n);
          break;
        }
      }
    }
  }
  if (estaticos.length === 0) return salida;
  // `...x` spreads the binding x, while `a.x` and `a?.x` name a property that only shares its name.
  const esPropiedad = (k) => es(k - 1, "p", ".") && !(es(k - 2, "p", ".") && es(k - 3, "p", "."));
  const enteros = new Set();
  const miembros = new Map();
  for (let k = 0; k < f.length; k++) {
    if (f[k].t !== "w" || declaracion.has(k) || esPropiedad(k)) continue;
    const punto = es(k + 1, "p", ".") ? k + 1 : es(k + 1, "p", "?") && es(k + 2, "p", ".") ? k + 2 : -1;
    if (punto > 0 && !es(punto + 1, "p", ".") && es(punto + 1, "w")) {
      if (!miembros.has(f[k].v)) miembros.set(f[k].v, new Set());
      miembros.get(f[k].v).add(f[punto + 1].v);
    } else {
      enteros.add(f[k].v);
    }
  }
  for (const { entrada, ligaduras } of estaticos) {
    const leidos = new Set();
    for (const { importado, local } of ligaduras) {
      if (importado !== "*") {
        if (enteros.has(local) || miembros.has(local)) leidos.add(importado);
        continue;
      }
      if (enteros.has(local)) leidos.add("*");
      for (const m of miembros.get(local) ?? []) leidos.add(m);
    }
    entrada.leidos = [...leidos];
  }
  return salida;
}

/** Los bancos que enciende un `perfiles.mjs`: un import relativo por banco, sin la ruta ni `.mjs`. */
export function bancosDe(textoPerfiles) {
  return importsDe(textoPerfiles)
    .map((i) => i.especificador)
    .filter((e) => e !== null && /^\.\/[^/]+\.mjs$/.test(e))
    .map((e) => e.slice(2, -".mjs".length));
}

/** El banco de un nombre de archivo: el nombre exacto o su prefijo más largo (`santander-credito-pie` es de `santander-credito`). */
function bancoDe(nombre, bancos) {
  return bancos.filter((b) => nombre === b || nombre.startsWith(`${b}-`)).sort((a, b) => b.length - a.length)[0];
}

// ── El grafo y el juicio ────────────────────────────────────────────────────────────────────────

/** La ruta del repo a la que apunta un especificador relativo de `origen`. */
export function resolver(origen, especificador) {
  return posix.normalize(posix.join(posix.dirname(origen), especificador));
}

/** Ciclos del grafo (componentes fuertemente conexos de más de un módulo, o con un import a sí mismo). */
function ciclos(aristas) {
  const vecinos = new Map();
  for (const { origen, destino } of aristas) {
    if (!vecinos.has(origen)) vecinos.set(origen, new Set());
    vecinos.get(origen).add(destino);
  }
  const indice = new Map();
  const bajo = new Map();
  const pila = [];
  const enPila = new Set();
  const salida = [];
  let n = 0;
  const visitar = (v) => {
    indice.set(v, n); bajo.set(v, n); n++;
    pila.push(v); enPila.add(v);
    for (const w of vecinos.get(v) ?? []) {
      if (!indice.has(w)) { visitar(w); bajo.set(v, Math.min(bajo.get(v), bajo.get(w))); }
      else if (enPila.has(w)) bajo.set(v, Math.min(bajo.get(v), indice.get(w)));
    }
    if (bajo.get(v) === indice.get(v)) {
      const comp = [];
      let w;
      do { w = pila.pop(); enPila.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || vecinos.get(v)?.has(v)) salida.push(comp.sort());
    }
  };
  for (const v of [...vecinos.keys()].sort()) if (!indice.has(v)) visitar(v);
  return salida;
}

/** R7: un banco de CARPETA_BANCOS no importa a otro banco. */
function bancos(archivos) {
  const enBancos = archivos.filter((a) => a.ruta.startsWith(CARPETA_BANCOS));
  if (enBancos.length === 0) return [];
  const perfiles = archivos.find((a) => a.ruta === PERFILES_BANCOS);
  if (!perfiles) return [`R7 ${CARPETA_BANCOS}: hay bancos y no está ${PERFILES_BANCOS} (de ahí sale la lista de bancos)`];
  const lista = bancosDe(perfiles.texto);
  const fallas = [];
  for (const { ruta, texto } of enBancos) {
    const propio = bancoDe(ruta.slice(CARPETA_BANCOS.length, -".mjs".length), lista);
    if (!propio) continue;
    for (const { especificador, linea } of importsDe(texto)) {
      if (especificador === null || !/^\.{1,2}\//.test(especificador)) continue;
      const destino = resolver(ruta, especificador);
      if (!destino.startsWith(CARPETA_BANCOS) || destino.slice(CARPETA_BANCOS.length).includes("/")) continue;
      const otro = bancoDe(destino.slice(CARPETA_BANCOS.length, -".mjs".length), lista);
      if (otro && otro !== propio) fallas.push(`R7 ${ruta}:${linea}: el banco ${propio} importa al banco ${otro} (${destino})`);
    }
  }
  return fallas;
}

/**
 * Juzga el árbol. Devuelve las violaciones, una por línea, cada una con regla y archivo.
 * @param {{ruta:string, texto:string}[]} archivos  los módulos de producción, con su texto
 * @param {string[]} rutas  todo lo rastreado (para R3, R4 y R6)
 * @param {{origen:string, destino:string, motivo:string}[]} [suben]
 * @param {string[]} [exentos]  módulos de R5 que pueden tener un import dinámico no literal
 */
export function juzgarFronteras(archivos, rutas, suben = SUBEN, exentos = ARNES_EXENTO) {
  const existe = new Set(rutas);
  const fallas = [];
  const aristas = [];
  const vistas = new Set();

  for (const r of rutas.filter((x) => esProduccion(x) && !x.startsWith("scripts/lib/"))) {
    if (capaDe(r) === null) fallas.push(`R6 ${r}: ninguna capa del mapa lo nombra (carpeta nueva bajo scripts/: agrégala a CARPETAS)`);
  }

  fallas.push(...bancos(archivos));

  for (const { ruta, texto } of archivos) {
    const capa = capaDe(ruta);
    for (const { especificador, dinamico, linea } of importsDe(texto)) {
      const donde = `${ruta}:${linea}`;
      if (especificador === null) {
        if (!exentos.includes(ruta)) fallas.push(`R5 ${donde}: import dinámico no literal en producción (no se puede juzgar a dónde va)`);
        continue;
      }
      if (especificador.startsWith("node:")) continue;
      if (!/^\.{1,2}\//.test(especificador)) { fallas.push(`R4 ${donde}: importa «${especificador}», que no es node: ni una ruta relativa`); continue; }
      const destino = resolver(ruta, especificador);
      if (!existe.has(destino)) { fallas.push(`R4 ${donde}: importa ${destino}, que no existe en lo rastreado`); continue; }
      if (/\.test\.mjs$/.test(destino) || destino.startsWith("tests/") || destino.startsWith("prototipos/")) {
        fallas.push(`R3 ${donde}: producción importa ${destino} (pruebas, tests/ y prototipos/ no entran a producción)`);
        continue;
      }
      if (!esProduccion(destino)) continue;
      aristas.push({ origen: ruta, destino });
      const capaDestino = capaDe(destino);
      if (capa === null || capaDestino === null) continue;
      if (capa === "entrada" && capaDestino === "entrada") {
        fallas.push(`R2 ${donde}: un comando importa a otro (${destino})`);
      } else if (CAPAS.indexOf(capaDestino) < CAPAS.indexOf(capa)) {
        const clave = `${ruta} → ${destino}`;
        if (suben.some((s) => s.origen === ruta && s.destino === destino)) vistas.add(clave);
        else fallas.push(`R2 ${donde}: ${capa} importa ${destino} (${capaDestino}) y sube de capa; no está en SUBEN`);
      }
    }
  }

  for (const s of suben) {
    if (!vistas.has(`${s.origen} → ${s.destino}`)) fallas.push(`R2 SUBEN «${s.origen} → ${s.destino}» ya no existe en el árbol: quítala de la lista`);
  }
  for (const comp of ciclos(aristas)) fallas.push(`R1 ciclo entre ${comp.join(", ")}`);

  const carpetas = new Set();
  for (const r of rutas) {
    if (!r.startsWith("scripts/lib/")) continue;
    const resto = r.slice("scripts/lib/".length);
    if (resto.includes("/")) carpetas.add(`scripts/lib/${resto.split("/")[0]}/`);
  }
  for (const c of [...carpetas].sort()) if (!(c in CARPETAS)) fallas.push(`R6 ${c}: la carpeta no está en el mapa de capas`);
  return fallas;
}
