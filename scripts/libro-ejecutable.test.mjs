// Intent: the real executable of the shared book's terminal door writes nothing to stdout, whatever the outcome, and without
// a screen it runs nothing (exit 3). The child has no controlling terminal (a new session), so /dev/tty cannot be opened.
// Invented household in a temp folder.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const LIBRO = fileURLToPath(new URL("./libro.mjs", import.meta.url));
const correr = (argv, input = "") => spawnSync(process.execPath, [LIBRO, ...argv], { input, encoding: "utf8", detached: true });

test("without a screen the executable runs nothing: exit 3, a category on stderr, stdout empty, no household created", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-ejecutable-"));
  try {
    for (const sub of ["iniciar", "saldos", "simular", "aplicar"]) {
      const r = correr([sub, "--raiz", dir, ...(sub === "aplicar" ? ["--token", "0".repeat(64)] : [])], '{"acto":"persona-anadir","nombre":"Dora Invented"}');
      assert.equal(r.status, 3, sub);
      assert.equal(r.stdout, "", `${sub}: stdout stays empty`);
      assert.match(r.stderr, /RECHAZADO — \[sin-terminal\]/);
      assert.ok(!/Dora/.test(r.stderr), "stderr carries a category, never the act");
    }
    assert.equal(existsSync(join(dir, "data")) || existsSync(join(dir, "config")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a usage error leaves stdout empty too", () => {
  const r = correr(["saldos", "--bd", "x"]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /--bd/);
});
