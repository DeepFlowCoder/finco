// Ayudas que comparten las pruebas de pdf-estado por banco (`scripts/lib/pdf-estado-*.test.mjs`):
// la carpeta de fixtures sintéticas y los dos accesos al perfil y a las páginas de santander-débito
// que usan también las pruebas del crédito y de las filas de alto no uniforme.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PERFILES, parsePaginas } from "../../scripts/lib/pdf-estado.mjs";

export const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "pdf-estado");
export const leer = (n) => readFileSync(join(FIX, n), "utf8");

export const debito = () => PERFILES["santander-débito"];
export const pagsDebito = () => parsePaginas(leer("estado-santander-debito-sintetico.xhtml"));
