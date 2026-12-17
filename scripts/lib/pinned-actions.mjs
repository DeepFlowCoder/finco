// Judges every `uses:` line of a GitHub workflow: pinned to a full commit SHA, with the version in a comment.
// Pure: the caller reads the files; this module only reads text.
//
// Why a SHA: a tag such as `@v7` can be moved to other code after review, a commit SHA cannot.
// Why the comment: a bare SHA hides which release it is, so a reviewer and the next update cannot tell
// what changed. The comment is the version the SHA was taken from.

const LINEA_USES = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/;
const SHA_COMPLETO = /^[0-9a-f]{40}$/;
const VERSION_EN_COMENTARIO = /#\s*v\d+\.\d+\.\d+\s*$/;

/**
 * @param {string} texto  the text of one workflow file.
 * @returns {{linea:number, uses:string, motivo:string}[]}  the lines that are not pinned, in order.
 */
export function findUnpinnedUses(texto) {
  const hallazgos = [];
  texto.split("\n").forEach((linea, indice) => {
    const coincidencia = LINEA_USES.exec(linea);
    if (!coincidencia) return;
    const [, destino, resto] = coincidencia;
    // Local actions live in this repository and have no release to pin.
    if (destino.startsWith("./")) return;
    const arroba = destino.lastIndexOf("@");
    const referencia = arroba === -1 ? "" : destino.slice(arroba + 1);
    if (!SHA_COMPLETO.test(referencia)) {
      hallazgos.push({ linea: indice + 1, uses: destino, motivo: "not pinned to a full commit SHA" });
    } else if (!VERSION_EN_COMENTARIO.test(resto)) {
      hallazgos.push({ linea: indice + 1, uses: destino, motivo: "pinned to a SHA without its version in a comment" });
    }
  });
  return hallazgos;
}
