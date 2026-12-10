// pre-push — el juicio de lo que SALE de la Mac hacia el repo público de finco. Puro: recibe los
// commits que salen (mensaje, autor, committer y líneas añadidas por archivo) y devuelve las
// acusaciones; lo que toca git vive en `scripts/pre-push.mjs`.
//
// POR QUÉ EN EL EMPUJE. Publicar no se deshace: un commit con un dato o un nombre privado queda
// en la historia pública aunque se borre la rama. El exportador juzga la versión que arma; esto
// juzga lo que se escribe a mano después de que el trabajo diario vive en el repo público: el
// reconocedor del gate de privacidad y la lista privada de marcadores, sobre los archivos (su
// nombre y sus líneas añadidas) Y los mensajes de commit, más la identidad con que se firmó.
//
// LEAK-SAFE: sólo salen commit corto, ruta, línea y categoría; nunca un marcador ni el texto de
// una línea.

import { scanLine } from "./finance-recognizers.mjs";
import { lineasConMarcador, rutaConMarcador } from "./marcadores.mjs";

/** La cuenta que publica y el correo noreply de GitHub con que firma: el único autor permitido. */
export const IDENTIDAD_PUBLICA = {
  nombre: "DeepFlowCoder",
  correo: "199417395+DeepFlowCoder@users.noreply.github.com",
};

const RE_REPO_FINCO = /[:/]([^/:]+)\/finco(?:\.git)?\/?$/;

/**
 * ¿A dónde empuja? `null` si ni el destino ni el `origin` del clon son un repo `finco` (el repo
 * privado y cualquier otro quedan fuera del hook). Se mira también el `origin` porque este proyecto
 * empuja por una compuerta local cuya ruta es un hash: un clon de finco se juzga por su origen, no
 * por la ruta de la compuerta. `propio` es el repo público de la cuenta que publica: ahí rige la
 * identidad y la lista de marcadores es obligatoria; en el fork de otra persona sólo corre el
 * reconocedor.
 * @param {string} url  el destino del empuje.
 * @param {string} [urlOrigen]  la URL de `origin` del clon, si la hay.
 */
export function destinoDelEmpuje(url, urlOrigen) {
  const m = RE_REPO_FINCO.exec(String(url ?? "")) ?? RE_REPO_FINCO.exec(String(urlOrigen ?? ""));
  if (!m) return null;
  return { dueno: m[1], propio: m[1].toLowerCase() === IDENTIDAD_PUBLICA.nombre.toLowerCase() };
}

/**
 * Git entrecomilla (estilo C) en los encabezados un nombre con comillas, barra invertida, control o no
 * ASCII (octal); el nombre que sale de `-z` viene crudo. Se deshace el entrecomillado para
 * poder casar ambos.
 * @param {string} ruta
 */
export function sinEntrecomillar(ruta) {
  if (!(ruta.length >= 2 && ruta.startsWith('"') && ruta.endsWith('"'))) return ruta;
  const escapes = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '"': 34, "\\": 92 };
  const bytes = [];
  const cuerpo = ruta.slice(1, -1);
  for (let i = 0; i < cuerpo.length; i++) {
    const c = cuerpo[i];
    if (c !== "\\") { bytes.push(...Buffer.from(c)); continue; }
    const sig = cuerpo[++i];
    const octal = /^[0-7]{3}/.exec(cuerpo.slice(i, i + 3));
    if (octal) { bytes.push(parseInt(octal[0], 8)); i += 2; } else bytes.push(escapes[sig] ?? sig.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}

/**
 * Las líneas AÑADIDAS de un parche `-U0`, con su número de línea en el archivo nuevo. Los
 * encabezados `---`/`+++` sólo valen ANTES del primer `@@` de cada archivo: después, una línea
 * añadida que empieza con `++ ` es contenido, no un archivo nuevo. El nombre de un archivo sin
 * líneas (binario) no sale de aquí sino de `--name-only`.
 * @param {string} parche  salida de `git diff-tree -p -U0`.
 * @returns {{ruta: string, lineas: {n: number, texto: string}[]}[]}
 */
export function lineasAnadidas(parche) {
  const archivos = [];
  let actual = null;
  let enCabecera = false;
  let n = 0;
  for (const l of String(parche).split("\n")) {
    if (l.startsWith("diff --git ")) { actual = null; enCabecera = true; continue; }
    if (enCabecera) {
      if (l.startsWith("+++ ")) {
        const ruta = l.slice(4);
        actual = ruta === "/dev/null" ? null : { ruta: sinEntrecomillar(ruta).replace(/^b\//, ""), lineas: [] };
        if (actual) archivos.push(actual);
      } else if (l.startsWith("@@")) enCabecera = false;
      else continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) { n = Number(h[1]); continue; }
    if (actual && !enCabecera && l.startsWith("+")) { actual.lineas.push({ n, texto: l.slice(1) }); n += 1; }
  }
  return archivos;
}

/**
 * @param {{
 *   commits: {sha: string, mensaje: string, autor: {nombre: string, correo: string},
 *             committer: {nombre: string, correo: string}, archivos: {ruta: string, lineas: {n: number, texto: string}[]}[]}[],
 *   marcadores: {regex: RegExp}[]|null,   `null` = no hay lista: se dice, no se calla.
 *   propio: boolean,
 * }} entrada
 * @returns {{acusaciones: string[], avisos: string[]}}  vacío de acusaciones ⇒ puede salir.
 */
export function juzgarSalida({ commits, marcadores, propio }) {
  const acusaciones = [];
  const avisos = [];
  if (!marcadores) {
    if (propio) acusaciones.push("sin lista de marcadores: no se puede juzgar un empuje al repo público sin ella (ciego no es verde)");
    else avisos.push("sin lista de marcadores: sólo corrió el reconocedor del gate de privacidad");
  }
  for (const c of commits) {
    const corto = c.sha.slice(0, 7);
    if (propio) {
      for (const [rol, p] of [["autor", c.autor], ["committer", c.committer]]) {
        if (p.nombre !== IDENTIDAD_PUBLICA.nombre || p.correo !== IDENTIDAD_PUBLICA.correo) {
          acusaciones.push(`${corto} ${rol}: la identidad no es la de la cuenta que publica con su correo noreply`);
        }
      }
    }
    String(c.mensaje).split("\n").forEach((l, i) => {
      const cats = scanLine(l);
      if (cats.length) acusaciones.push(`${corto} mensaje:${i + 1} [${[...new Set(cats)].join(",")}]`);
    });
    if (marcadores) {
      for (const n of lineasConMarcador(c.mensaje, marcadores)) acusaciones.push(`${corto} mensaje:${n} (lista privada)`);
      for (const [rol, p] of [["autor", c.autor], ["committer", c.committer]]) {
        if (lineasConMarcador(`${p.nombre}\n${p.correo}`, marcadores).length && !(propio && p.nombre === IDENTIDAD_PUBLICA.nombre && p.correo === IDENTIDAD_PUBLICA.correo)) {
          acusaciones.push(`${corto} ${rol} (lista privada)`);
        }
      }
    }
    for (const a of c.archivos) {
      if (marcadores && rutaConMarcador(a.ruta, marcadores)) acusaciones.push(`${corto} ${a.ruta} (el nombre, lista privada)`);
      for (const { n, texto } of a.lineas) {
        const cats = scanLine(texto);
        if (cats.length) acusaciones.push(`${corto} ${a.ruta}:${n} [${[...new Set(cats)].join(",")}]`);
      }
      if (marcadores) {
        const texto = a.lineas.map((l) => l.texto).join("\n");
        for (const k of lineasConMarcador(texto, marcadores)) acusaciones.push(`${corto} ${a.ruta}:${a.lineas[k - 1].n} (lista privada)`);
      }
    }
  }
  return { acusaciones, avisos };
}
