// hogar-de-prueba — a throwaway ledger path for a test file whose in-process writes reach for the
// household's default ledger (`escritura-real.mjs` reads `--db` from the process's own argv and falls
// back to the tree's `data/`). Under the test runner the tree is no longer a permitted root
// (`confinamiento.mjs`), so a test that forgets to isolate fails instead of reading the real household.
// Import it first in such a file: it points the in-process door at an empty temp folder and removes it on exit.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "hogar-de-prueba-"));
/** A folder to use as `cwd` of a spawned CLI that is addressed by absolute path: its household defaults (`data/…`) land here. */
export const CWD_DE_PRUEBA = dir;
export const LIBRO_DE_PRUEBA = join(dir, "base_datos", "ledger.sqlite");
process.argv.push("--db", LIBRO_DE_PRUEBA);
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
