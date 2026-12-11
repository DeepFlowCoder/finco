// licencias-paquete — qué texto de licencia y qué dirección de código fuente acompañan a cada programa de
// terceros que lleva finco.app. Puro: recibe rutas, listados y lo que Homebrew dice de sus fórmulas; no
// toca disco. Lo usa `ops/dev/empaquetar-licencias.mjs` al armar el dmg.
//
// POR QUÉ DETIENE EL PAQUETE: poppler es GPL, varias bibliotecas son LGPL o MPL, y casi todas las
// permisivas piden que su aviso viaje con el binario. Un componente sin texto de licencia o sin la
// dirección de su fuente sale en `faltas`, y el empaquetado se niega: un dmg así no se puede publicar.
//
// DE DÓNDE SALE CADA DATO: la fórmula y la versión, de la ruta real en el Cellar (lo que de verdad se
// copió, no lo que Homebrew instalaría hoy); la dirección del fuente, del `sbom.spdx.json` de ese keg, o de
// la receta si es de esa misma versión (las botellas viejas de Intel no traen SBOM); la licencia (SPDX), la
// web y la receta, de `brew info --json=v2`.

// Homebrew copia al keg los archivos de la raíz del fuente que se llaman así (`Metafiles::LICENSES`, que
// corta en `.` o `-`), y una fórmula puede instalar otros: poppler deja también COPYING3 (su GPL-3). Por eso
// cuenta todo nombre que EMPIEZA así. Un fuente que sigue REUSE nombra el texto por su identificador SPDX
// (glib deja LGPL-2.1-or-later.txt): ése cuenta si el identificador está en la licencia de la fórmula.
const RE_LICENCIA = /^(copying|copyright|license|licence)/i;
const OPERADORES_SPDX = new Set(["AND", "OR", "WITH"]);

/**
 * Textos que el keg no trae en su raíz y que la licencia del binario pide. `keg` es una ruta dentro del
 * keg; `repo`, un archivo de `instalador/licencias/` copiado del fuente de esa versión.
 */
export const LICENCIAS_EXTRA = {
  // LICENSE.md remite a README.ijg para la licencia IJG de libjpeg.
  "jpeg-turbo": { keg: ["share/doc/libjpeg-turbo/README.ijg"] },
  "tesseract-lang": { keg: ["share/tessdata/LICENSE"] },
  // LICENSE.TXT sólo remite a docs/FTL.TXT, que el keg no instala.
  freetype: { repo: ["instalador/licencias/freetype/FTL.TXT"] },
  // El keg trae COPYING (GPL-3, de las herramientas); libintl, lo único que va en el paquete, es LGPL-2.1.
  gettext: { repo: ["instalador/licencias/gettext/libintl-LGPL-2.1.txt"] },
  leptonica: { repo: ["instalador/licencias/leptonica/leptonica-license.txt"] },
  // LICENSE de la raíz sólo dice que lib/ es BSD-2 y remite a lib/LICENSE.
  lz4: { repo: ["instalador/licencias/lz4/lib-LICENSE"] },
  nspr: { repo: ["instalador/licencias/nspr/LICENSE"] },
  nss: { repo: ["instalador/licencias/nss/COPYING"] },
};

/** Lo que la licencia pide que diga la documentación de quien distribuye el binario. */
export const RECONOCIMIENTOS = {
  FTL: "This software is based in part on the work of the FreeType Team (https://freetype.org).",
  IJG: "This software is based in part on the work of the Independent JPEG Group.",
};

const RECETAS = "https://github.com/Homebrew/homebrew-core";

/** ¿Este archivo de la raíz del keg es un texto de licencia? `licencia` es la expresión SPDX de la fórmula. */
export function esArchivoDeLicencia(nombre, licencia = "") {
  if (RE_LICENCIA.test(nombre)) return true;
  const ids = String(licencia).match(/[A-Za-z0-9.+-]+/g) ?? [];
  return ids.some((id) => !OPERADORES_SPDX.has(id) && (nombre === id || nombre === `${id}.txt`));
}

/** `<origen>/Cellar/<fórmula>/<versión>/…` → {formula, version}; cualquier otra ruta → null. */
export function kegDe(ruta, origen) {
  const prefijo = `${origen.replace(/\/+$/, "")}/Cellar/`;
  if (!ruta.startsWith(prefijo)) return null;
  const [formula, version, ...resto] = ruta.slice(prefijo.length).split("/");
  return formula && version && resto.length ? { formula, version } : null;
}

/** La dirección del fuente de la fórmula misma en el SBOM de su keg, o null. */
export function fuenteDelSbom(sbom, formula) {
  const p = (sbom?.packages ?? []).find((x) => x.SPDXID === `SPDXRef-Archive-${formula}-src`);
  const url = p?.downloadLocation;
  return typeof url === "string" && /^https?:\/\//.test(url) ? url : null;
}

/** La versión del keg que instalaría la receta de hoy: `1.5.7_1` lleva la revisión. */
function versionDeReceta(info) {
  const v = info.versions?.stable;
  return info.revision ? `${v}_${info.revision}` : v;
}

/** La dirección del fuente según la receta de hoy, sólo si es la que compiló este keg; si no, null. */
export function fuenteDeReceta(info, version) {
  const url = info.urls?.stable?.url;
  return versionDeReceta(info) === version && typeof url === "string" && /^https?:\/\//.test(url) ? url : null;
}

/**
 * La receta que compiló este keg. Si la de hoy es de otra versión, el historial: ahí está la suya.
 * @returns {{url:string, exacta:boolean}|null}
 */
export function recetaDe(info, version) {
  if (!info.ruby_source_path) return null;
  if (info.tap_git_head && versionDeReceta(info) === version) {
    return { url: `${RECETAS}/blob/${info.tap_git_head}/${info.ruby_source_path}`, exacta: true };
  }
  return { url: `${RECETAS}/commits/main/${info.ruby_source_path}`, exacta: false };
}

/**
 * Agrupa por keg lo que el paquete copió de Homebrew y decide qué acompaña a cada uno.
 *
 * @param {{
 *   origen: string,
 *   copias: {enPaquete:string, real:string}[],
 *   formulas: Map<string, object>,
 *   kegs: Map<string, {archivos:string[], sbom:object|null}>,
 *   extras?: typeof LICENCIAS_EXTRA,
 * }} p  `formulas` por nombre, de `brew info --json=v2`; `kegs` por `fórmula/versión`: los archivos de la
 *       raíz del keg y su SBOM.
 * @returns {{componentes: object[], faltas: string[]}}  `componentes` ordenados por fórmula; cada licencia
 *       dice de dónde se copia (`keg` o `repo`), la ruta allí y su nombre en `licencias/<fórmula>/`.
 */
export function armarComponentes({ origen, copias, formulas, kegs, extras = LICENCIAS_EXTRA }) {
  const faltas = [];
  const porKeg = new Map();
  for (const { enPaquete, real } of copias) {
    const k = kegDe(real, origen);
    if (!k) { faltas.push(`${enPaquete}: viene de ${real}, fuera del Cellar de ${origen}; no sé de qué fórmula es`); continue; }
    const clave = `${k.formula}/${k.version}`;
    if (!porKeg.has(clave)) porKeg.set(clave, { ...k, archivos: [] });
    porKeg.get(clave).archivos.push(enPaquete);
  }

  const componentes = [];
  const vistas = new Map();
  for (const [clave, { formula, version, archivos }] of [...porKeg].sort(([, a], [, b]) => a.formula.localeCompare(b.formula) || a.version.localeCompare(b.version))) {
    if (vistas.has(formula)) { faltas.push(`${formula}: el paquete mezcla las versiones ${vistas.get(formula)} y ${version}`); continue; }
    vistas.set(formula, version);
    const info = formulas.get(formula);
    const keg = kegs.get(clave);
    if (!info) { faltas.push(`${formula} ${version}: Homebrew no dice su licencia (brew info)`); continue; }
    if (!info.license) faltas.push(`${formula} ${version}: la fórmula no declara licencia`);
    const fuente = fuenteDelSbom(keg?.sbom, formula) ?? fuenteDeReceta(info, version);
    if (!fuente) faltas.push(`${formula} ${version}: su keg no dice de dónde salió el fuente (sbom.spdx.json) y la receta de hoy es de la versión ${versionDeReceta(info)}`);

    const licencias = (keg?.archivos ?? []).filter((n) => esArchivoDeLicencia(n, info.license)).sort()
      .map((nombre) => ({ desde: "keg", ruta: nombre, nombre }));
    const extra = extras[formula] ?? {};
    for (const ruta of extra.keg ?? []) licencias.push({ desde: "keg", ruta, nombre: ruta.split("/").pop() });
    for (const ruta of extra.repo ?? []) licencias.push({ desde: "repo", ruta, nombre: ruta.split("/").pop() });
    if (!licencias.length) faltas.push(`${formula} ${version}: su keg no trae texto de licencia; cópialo del fuente a instalador/licencias/${formula}/ y nómbralo en LICENCIAS_EXTRA`);
    const repetidos = licencias.map((l) => l.nombre).filter((n, i, ns) => ns.indexOf(n) !== i);
    if (repetidos.length) faltas.push(`${formula} ${version}: dos textos de licencia se llaman ${repetidos.join(", ")}`);

    componentes.push({
      formula, version, licencia: info.license ?? null, web: info.homepage ?? null, fuente,
      receta: recetaDe(info, version), archivos: archivos.sort(), licencias,
    });
  }
  return { componentes, faltas };
}

const RE_COPYLEFT_DE_BIBLIOTECA = /\b(LGPL|MPL)-/;

/** `tessdata/configs/alto` y sus 31 hermanos se leen como `tessdata/configs/ (32 archivos)`. */
function resumirArchivos(archivos) {
  const sueltos = [];
  const carpetas = new Map();
  for (const a of archivos) {
    const padre = a.slice(0, a.lastIndexOf("/"));
    if (padre.includes("/")) carpetas.set(padre, (carpetas.get(padre) ?? 0) + 1);
    else sueltos.push(a);
  }
  return [...sueltos, ...[...carpetas].map(([c, n]) => (n === 1 ? archivos.find((a) => a.startsWith(`${c}/`)) : `${c}/ (${n} archivos)`))].join(", ");
}

/** Parte en renglones de hasta `ancho` columnas, como los párrafos fijos de AVISOS.txt. */
function envolver(texto, ancho = 105) {
  const renglones = [];
  let actual = "";
  for (const palabra of texto.split(" ")) {
    if (actual && actual.length + 1 + palabra.length > ancho) { renglones.push(actual); actual = palabra; }
    else actual = actual ? `${actual} ${palabra}` : palabra;
  }
  return actual ? [...renglones, actual] : renglones;
}

/**
 * El texto de `licencias/AVISOS.txt`.
 * @param {{version:string, chip:string, repositorio:string, node:{version:string}, componentes:object[]}} p
 */
export function textoAvisos({ version, chip, repositorio, node, componentes }) {
  const poppler = componentes.find((c) => c.formula === "poppler");
  const bibliotecas = componentes.filter((c) => c.formula !== "poppler" && RE_COPYLEFT_DE_BIBLIOTECA.test(c.licencia ?? ""));
  const reconocimientos = Object.entries(RECONOCIMIENTOS)
    .filter(([id]) => componentes.some((c) => new RegExp(`\\b${id}\\b`).test(c.licencia ?? "")))
    .map(([, texto]) => texto);

  const l = [];
  l.push(`finco ${version} para ${chip}: licencias y código fuente de lo que lleva este paquete`, "");
  l.push(
    "finco es software libre bajo la licencia MIT (finco/LICENSE). finco.app también lleva programas de",
    "otros proyectos: Node.js, poppler, tesseract y las bibliotecas que cargan. Cada uno sigue bajo su propia",
    "licencia y finco no cambia su código: son programas aparte que finco ejecuta. Los de Homebrew van tal",
    "como Homebrew los compiló para este chip, con dos cambios en el binario: las rutas con que encuentran sus",
    "bibliotecas dentro del paquete (install_name_tool) y la firma (ad hoc).",
    "",
    "Abajo va cada componente con su versión exacta, los archivos del paquete que son suyos (en",
    "Contents/Resources), su licencia, la dirección de su código fuente y dónde está, en esta carpeta, el",
    "texto de su licencia.",
    "",
  );
  if (poppler) {
    l.push("CÓDIGO FUENTE DE POPPLER", "");
    l.push(`poppler ${poppler.version} se distribuye bajo ${poppler.licencia}. Su código fuente completo y`);
    l.push("correspondiente está en", `  ${poppler.fuente}`);
    if (poppler.receta) l.push(`y la receta con que Homebrew lo compiló, en${poppler.receta.exacta ? "" : " el historial de su fórmula"}`, `  ${poppler.receta.url}`);
    l.push("");
  }
  if (bibliotecas.length) {
    l.push(...envolver(`Las bibliotecas bajo LGPL o MPL (${bibliotecas.map((c) => c.formula).join(", ")}) van como archivos `
      + "aparte en Contents/Resources/lib, y se pueden cambiar por otra compilación. Su código fuente está en la "
      + "línea «Fuente» de cada una."), "");
  }
  if (reconocimientos.length) l.push("RECONOCIMIENTOS", "", ...reconocimientos.map((t) => `  ${t}`), "");

  l.push("COMPONENTES", "");
  l.push(`finco ${version}`, "  Licencia: MIT", `  Fuente: Contents/Resources/codigo y https://github.com/${repositorio}`, "  Texto: finco/LICENSE, finco/NOTICE", "");
  l.push(
    `Node.js ${node.version}`, "  Archivos: bin/node",
    "  Licencia: MIT; el mismo texto trae las licencias de lo que Node incluye (V8, OpenSSL, ICU, libuv y otras)",
    `  Fuente: https://nodejs.org/dist/v${node.version}/node-v${node.version}.tar.gz`, "  Texto: node/LICENSE", "",
  );
  for (const c of componentes) {
    l.push(`${c.formula} ${c.version}`, `  Archivos: ${resumirArchivos(c.archivos)}`, `  Licencia: ${c.licencia}`);
    if (c.web) l.push(`  Web: ${c.web}`);
    l.push(`  Fuente: ${c.fuente}`);
    if (c.receta) l.push(`  Receta de Homebrew${c.receta.exacta ? "" : " (historial; busca esta versión)"}: ${c.receta.url}`);
    l.push(`  Texto: ${c.licencias.map((x) => `${c.formula}/${x.nombre}`).join(", ")}`, "");
  }
  return l.join("\n");
}
