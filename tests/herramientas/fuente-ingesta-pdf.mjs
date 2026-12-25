// fuente-ingesta-pdf — the source text of the statement-loading command for the tests that judge it by
// syntax. The command (`scripts/ingesta-pdf.mjs`) runs its steps from the parts in
// `scripts/lib/ingesta-pdf/`: a test about one step reads the file that holds it, and a test that a text
// appears once, or never, reads the whole family, so a copy moved into another part is still seen.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts");
const PARTES = join(SCRIPTS, "lib", "ingesta-pdf");

export const fuenteDelComando = () => readFileSync(join(SCRIPTS, "ingesta-pdf.mjs"), "utf8");

export function fuenteDeLaParte(nombre) {
  return readFileSync(join(PARTES, `${nombre}.mjs`), "utf8");
}

/** Every file of the family, as `[path from the repository root, text]`, the command first. */
export function archivosDeLaFamilia() {
  const partes = readdirSync(PARTES).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).sort();
  return [
    ["scripts/ingesta-pdf.mjs", fuenteDelComando()],
    ...partes.map((f) => [`scripts/lib/ingesta-pdf/${f}`, readFileSync(join(PARTES, f), "utf8")]),
  ];
}

export const fuenteDeLaFamilia = () => archivosDeLaFamilia().map(([, texto]) => texto).join("\n");
