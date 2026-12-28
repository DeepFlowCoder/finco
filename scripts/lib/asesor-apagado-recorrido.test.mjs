// Intent (FINC-349 buscar-claude): the release journey's «advisor off» proof reads a recorder in the install's HOME; a
// `claude` that the package's PATH reaches first must be refused before the household starts, or the log would stay empty.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { claudeAntesDelRegistrador } from "../../ops/dev/publicacion/asesor-apagado.mjs";

test("a claude in a PATH folder is reported, and a folder without one, a non-executable or a relative entry is not", () => {
  const dir = mkdtempSync(join(tmpdir(), "fc-apagado-"));
  try {
    const [con, sin, sinPermiso] = ["con", "sin", "sin-permiso"].map((n) => { const d = join(dir, n); mkdirSync(d); return d; });
    writeFileSync(join(con, "claude"), "#!/bin/sh\n"); chmodSync(join(con, "claude"), 0o755);
    writeFileSync(join(sinPermiso, "claude"), "x"); chmodSync(join(sinPermiso, "claude"), 0o644);
    assert.deepEqual(claudeAntesDelRegistrador([sin, sinPermiso, relative(process.cwd(), con), con]), [join(con, "claude")]);
    assert.deepEqual(claudeAntesDelRegistrador([sin, sinPermiso]), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
