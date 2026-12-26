// What a commit adds, read the same way by the push guard and by the server job: its message, who
// signed it, and per file the added lines (the file is flagged `binario` when git has no lines to
// show for it). The judgment lives in `pre-push.mjs`; this module only asks git, and a git failure
// is thrown with the commit and the step, never swallowed: a guard that could not read a commit
// has not judged it.
import { lineasAnadidas } from "./pre-push.mjs";
import { binarioPermitido, pareceTexto } from "./binarios-permitidos.mjs";

/**
 * @param {(args: string[]) => string} git  runs git and returns stdout; throws on a non-zero exit.
 * @param {string} sha
 */
export function leerCommit(git, sha) {
  const corto = sha.slice(0, 7);
  const paso = (que, args) => {
    try { return git(args); } catch (e) { throw new Error(`git failed reading ${que} of ${corto}: ${String(e?.message ?? e).split("\n")[0]}`, { cause: e }); }
  };
  const [anombre, acorreo, cnombre, ccorreo] = paso("the signers", ["show", "-s", "--format=%an%n%ae%n%cn%n%ce", sha]).split("\n");
  // The patch keeps git's default context, the one `--numstat` below counts with, so both read the same
  // diff. At zero context (`-U0`) git first drops the files' shared tail in 1024-byte blocks
  // (`trim_common_tail` in its xdiff-interface.c); with fewer lines left, xdiff can pair a repeated line,
  // such as a blank or a brace, another way, the two counts disagree and a clean commit is refused.
  const parche = lineasAnadidas(paso("the patch", ["diff-tree", "-m", "--first-parent", "-p", "-r", "--root", "--no-commit-id", "--no-ext-diff", "--no-renames", sha]));
  const porRuta = new Map(parche.map((a) => [a.ruta, a.lineas]));
  // Names come from `--name-only`, not from the patch: a binary file has no `+++` header.
  const nombres = paso("the file names", ["diff-tree", "-m", "--first-parent", "-r", "-z", "--name-only", "--diff-filter=ACMRT", "--root", "--no-commit-id", "--no-renames", sha]).split("\0").filter(Boolean);
  // `--numstat` prints `-\t-` for a file git treats as binary (a NUL byte, or a `-diff` attribute), and the
  // number of added lines of any other: the lines read from the patch must add up to it, or the file was not read.
  const binarios = new Set();
  const anadidas = new Map();
  for (const r of paso("the file kinds", ["diff-tree", "-m", "--first-parent", "-r", "-z", "--numstat", "--diff-filter=ACMRT", "--root", "--no-commit-id", "--no-renames", sha]).split("\0").filter(Boolean)) {
    const [mas, , ...resto] = r.split("\t");
    const ruta = resto.join("\t");
    if (mas === "-") binarios.add(ruta); else anadidas.set(ruta, Number(mas));
  }
  return {
    sha,
    mensaje: paso("the message", ["show", "-s", "--format=%B", sha]),
    autor: { nombre: anombre, correo: acorreo },
    committer: { nombre: cnombre, correo: ccorreo },
    archivos: nombres.map((ruta) => {
      const leidas = porRuta.get(ruta)?.length ?? 0;
      if (anadidas.has(ruta) && anadidas.get(ruta) !== leidas) {
        throw new Error(`git failed reading ${ruta} of ${corto}: ${leidas} added lines read of ${anadidas.get(ruta)}`);
      }
      if (!binarios.has(ruta) || binarioPermitido(ruta)) return { ruta, lineas: porRuta.get(ruta) ?? [], binario: binarios.has(ruta) };
      // `numstat` calls a file binary when EITHER side is: a text file that replaces a binary one has
      // no lines in the patch, so its new content is read whole and every line counts as added.
      const nuevo = paso(`the content of ${ruta}`, ["show", `${sha}:${ruta}`]);
      if (!pareceTexto(nuevo)) return { ruta, lineas: [], binario: true };
      return { ruta, lineas: nuevo.split("\n").map((texto, i) => ({ n: i + 1, texto })), binario: false };
    }),
  };
}
