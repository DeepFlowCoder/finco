// Intent: a rehearsal must not read or ask the Mac user's Tailscale, launchd or home (review of the two-installation change). The consumers that
// must pass this environment on are observed in version-ensayo-previo.test.mjs, where the package under test opens «Tu registro».
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { entornoDeEnsayo } from "./entorno-de-ensayo.mjs";

test("the rehearsal environment has a private home, the launchd flag and a Tailscale the package's launcher reports as not installed", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "ensayo-it's-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const e = entornoDeEnsayo(tmp);
  assert.ok(e.HOME.startsWith(tmp) && e.HOME !== homedir());
  assert.equal(statSync(e.HOME).mode & 0o777, 0o700);
  assert.equal(e.FC_ENSAYO_DE_VERSION, "1");
  // The folder name holds an apostrophe on purpose: the path must stay a path.
  const r = spawnSync("sh", [join(import.meta.dirname, "../../instalador/tailscale.sh"), "serve", "status", "--json"], { env: { PATH: "/usr/bin:/bin", FC_TAILSCALE_CANDIDATES: e.FC_TAILSCALE_CANDIDATES } });
  assert.equal(r.status, 127);
});
