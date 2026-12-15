// Import this FIRST in a test that reads the write log: `escritura-real.mjs` fixes its path when it is loaded, and the path every
// test of the suite shares lets another process add a row between a write and the read of it. This gives the test file a log of its own.
// Call `removePrivateLog()` from the file's `after` hook so the folder does not outlive the run, even when an assertion failed.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const logPath = join(mkdtempSync(join(tmpdir(), "registro-escritura-")), "invocaciones.log");
process.env.FC_REGISTRO_ESCRITURA = logPath;

export const removePrivateLog = () => rmSync(dirname(logPath), { recursive: true, force: true });
