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
import { binarioPermitido } from "./binarios-permitidos.mjs";

/** La cuenta que publica y el correo noreply de GitHub con que firma: el único autor permitido. */
export const IDENTIDAD_PUBLICA = {
  nombre: "DeepFlowCoder",
  correo: "199417395+DeepFlowCoder@users.noreply.github.com",
};

/**
 * GitHub signs as committer the squash and merge commits it makes and the «Update branch» button
 * (`web-flow`); the server accepts it, the local pre-push does not (no push of yours carries it).
 */
const COMMITTER_DE_GITHUB = { nombre: "GitHub", correo: "noreply@github.com" };

const RE_REPO_FINCO = /[:/]([^/:]+)\/finco(?:\.git)?\/?$/;

/**
 * Where does the push go? `null` when neither the destination nor the clone's `origin` is a `finco`
 * repository (the private repository and any other stay outside the hook). `origin` counts too
 * because this project pushes through a local gate whose path is a hash: a finco clone is judged by
 * its origin, not by the gate's path. `url` is the finco repository the push is judged against,
 * the one its public root is read from. `propio` is the publishing account's public repository:
 * there the identity rule holds and the marker list is mandatory; in someone else's fork only the
 * recognizer runs.
 * @param {string} url  the push destination.
 * @param {string} [urlOrigen]  the clone's `origin` URL, if any.
 */
export function destinoDelEmpuje(url, urlOrigen) {
  const candidato = [url, urlOrigen].map((u) => String(u ?? "")).find((u) => RE_REPO_FINCO.test(u));
  if (!candidato) return null;
  const dueno = RE_REPO_FINCO.exec(candidato)[1];
  return { dueno, propio: dueno.toLowerCase() === IDENTIDAD_PUBLICA.nombre.toLowerCase(), url: candidato };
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
 * The ADDED lines of a patch, with their line number in the new file. Inside a hunk every line but a
 * removed one (`-`) and git's `\ No newline at end of file` note is a line of the new file, added (`+`)
 * or unchanged context, so the number steps over both; a blank context line is a lone space, or an empty
 * line under git's `diff.suppressBlankEmpty`. The `---`/`+++` headers only count BEFORE each file's first
 * `@@`: after it, an added line that starts with `++ ` is content, not a new file. The name of a file with
 * no lines (binary) does not come from here but from `--name-only`.
 * @param {string} parche  output of `git diff-tree -p`, at any context.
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
        // Git ends the header with a TAB when the path holds a space, so the name stays unambiguous.
        const ruta = l.slice(4).replace(/\t$/, "");
        actual = ruta === "/dev/null" ? null : { ruta: sinEntrecomillar(ruta).replace(/^b\//, ""), lineas: [] };
        if (actual) archivos.push(actual);
      } else if (l.startsWith("@@")) enCabecera = false;
      else continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) { n = Number(h[1]); continue; }
    if (!actual || enCabecera) continue;
    if (l.startsWith("+")) { actual.lineas.push({ n, texto: l.slice(1) }); n += 1; }
    else if (!l.startsWith("-") && !l.startsWith("\\")) n += 1;
  }
  return archivos;
}

/**
 * @param {{
 *   commits: {sha: string, mensaje: string, autor: {nombre: string, correo: string},
 *             committer: {nombre: string, correo: string}, archivos: {ruta: string, binario?: boolean, lineas: {n: number, texto: string}[]}[]}[],
 *   marcadores: {regex: RegExp}[]|null,   `null` = no hay lista: se dice, no se calla.
 *   propio: boolean,
 *   identidad?: "completa"|"committer"|null,  who must be the publishing account: `propio` pushes judge both
 *     locally; the server asks for it explicitly (`completa`: author and committer; `committer`: only the
 *     committer, for `main`, where a squashed outside contribution keeps its author) and also accepts GitHub's committer.
 * }} entrada
 * @returns {{acusaciones: string[], avisos: string[]}}  vacío de acusaciones ⇒ puede salir.
 */
export function juzgarSalida({ commits, marcadores, propio, identidad = propio ? "completa" : null }) {
  const acusaciones = [];
  const avisos = [];
  if (!marcadores) {
    if (propio) acusaciones.push("sin lista de marcadores: no se puede juzgar un empuje al repo público sin ella (ciego no es verde)");
    else avisos.push("sin lista de marcadores: sólo corrió el reconocedor del gate de privacidad");
  }
  for (const c of commits) {
    const corto = c.sha.slice(0, 7);
    if (identidad) {
      const roles = identidad === "committer" ? [["committer", c.committer]] : [["autor", c.autor], ["committer", c.committer]];
      for (const [rol, p] of roles) {
        const deGitHub = !propio && rol === "committer" && p.nombre === COMMITTER_DE_GITHUB.nombre && p.correo === COMMITTER_DE_GITHUB.correo;
        if (!deGitHub && (p.nombre !== IDENTIDAD_PUBLICA.nombre || p.correo !== IDENTIDAD_PUBLICA.correo)) {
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
      // A binary file has no added lines, so the recognizer cannot read it: unread is not clean.
      if (a.binario && !binarioPermitido(a.ruta)) acusaciones.push(`${corto} ${a.ruta} (binary file outside the closed list, unread)`);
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
