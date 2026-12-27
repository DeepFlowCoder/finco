// fuente-receptor — the source text of the receiver for the tests that judge it by syntax. The receiver
// (`scripts/onboarding-formulario.mjs`) runs parts of its work from `scripts/lib/receptor-*.mjs`: a test
// about one part reads the file that holds it, and a test that a text appears never, or on every line of
// a kind, reads the whole family, so code moved into another part is still seen.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts");

export const RUTA_DEL_RECEPTOR = "scripts/onboarding-formulario.mjs";

export const fuenteDelReceptor = () => readFileSync(join(SCRIPTS, "onboarding-formulario.mjs"), "utf8");

export function fuenteDeLaParte(nombre) {
  return readFileSync(join(SCRIPTS, "lib", `receptor-${nombre}.mjs`), "utf8");
}

/** Every file of the family, as `[path from the repository root, text]`, the receiver first. */
export function archivosDelReceptor() {
  const partes = readdirSync(join(SCRIPTS, "lib")).filter((f) => /^receptor-.*\.mjs$/.test(f) && !f.endsWith(".test.mjs")).sort();
  return [
    [RUTA_DEL_RECEPTOR, fuenteDelReceptor()],
    ...partes.map((f) => [`scripts/lib/${f}`, readFileSync(join(SCRIPTS, "lib", f), "utf8")]),
  ];
}

export const fuenteDeLaFamilia = () => archivosDelReceptor().map(([, texto]) => texto).join("\n");
