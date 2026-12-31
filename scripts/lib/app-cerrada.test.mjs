// Intent: lsof(8) exits 1 both for «nobody listens» and for a failed search, so a version change or a household move continues only on
// the clean empty answer (review of the two-installation change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exigirAppCerrada as deLaVersion } from "./version-registro.mjs";
import { exigirAppCerrada as deLaCarpeta } from "./hogar-copia.mjs";

const CASOS = [
  ["nobody listens (exit 1, no output)", "exit 1", null],
  ["a listener holds the port", "echo 4242; exit 0", /cierra-app|abierta/],
  ["exit 1 with a diagnostic", "echo 'lsof: WARNING: can not search the sockets' >&2; exit 1", /no-verificable/],
  ["exit 1 with a pid on stdout and nothing on stderr", "echo 4242; exit 1", /no-verificable/],
  ["exit 2", "exit 2", /no-verificable/],
];

for (const [nombre, exigir] of [["the version change", deLaVersion], ["the household move", deLaCarpeta]]) {
  for (const [caso, lsof, esperado] of CASOS) {
    test(`${nombre} with lsof: ${caso}`, (t) => {
      const dir = mkdtempSync(join(tmpdir(), "app-cerrada-"));
      t.after(() => { process.env.PATH = antes; rmSync(dir, { recursive: true, force: true }); });
      const antes = process.env.PATH;
      writeFileSync(join(dir, "lsof"), `#!/bin/sh\n${lsof}\n`);
      chmodSync(join(dir, "lsof"), 0o755);
      process.env.PATH = `${dir}:${antes}`;
      if (esperado === null) return assert.doesNotThrow(() => exigir(dir));
      assert.throws(() => exigir(dir), (e) => esperado.test(e.codigo ?? e.message));
    });
  }
}
