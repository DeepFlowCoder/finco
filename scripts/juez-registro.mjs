// The checkout's own phone gate, run as a separate process by the recording act (scripts/version-registrar.mjs).
// It exits 0 when `exigirVersionHogar` accepts the household data folder given as its argument, and 1 otherwise.
// A process of its own keeps the judge the checkout's, not the copy of the act's.
import { exigirVersionHogar } from "./lib/hogar-receptor.mjs";

try {
  exigirVersionHogar(process.argv[2]);
} catch (e) {
  console.error(e.codigo ?? e.message);
  process.exit(1);
}
