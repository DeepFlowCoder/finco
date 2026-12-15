// Import this FIRST in a test that reads the write log: `escritura-real.mjs` fixes its path when it is loaded, and the path every
// test of the suite shares lets another process add a row between a write and the read of it. This gives the test file a log of its own.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FC_REGISTRO_ESCRITURA = join(mkdtempSync(join(tmpdir(), "registro-escritura-")), "invocaciones.log");
