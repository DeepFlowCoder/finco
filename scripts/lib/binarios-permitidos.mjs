// The closed list of binary files the repository tracks. A binary file has no added lines for the
// privacy recognizer to read, so one outside this list is refused instead of passing unread; one
// inside it is a media or font asset of the public site, which carries no household data.
// Widening the list is a decision of its own: add the exact folder and extension, never a bare extension.

const RUTAS_BINARIAS_PERMITIDAS = [
  /^site\/media\/[^/]+\.(?:png|mp4)$/,
  /^site\/fonts\/[^/]+\.woff2$/,
];

/** @param {string} ruta  repository-relative path, forward slashes. */
export function binarioPermitido(ruta) {
  return RUTAS_BINARIAS_PERMITIDAS.some((re) => re.test(ruta));
}

/**
 * Git's own test for «binary»: a NUL byte in the first 8000 bytes. A diff against a binary old version
 * shows no lines even when the new content is text, so the new content itself is asked.
 * @param {string} contenido  the file as read from git (any decoding keeps a NUL a NUL).
 */
export function pareceTexto(contenido) {
  return !contenido.slice(0, 8000).includes("\0");
}
