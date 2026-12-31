// Intent: a rehearsal must not read or ask the Mac user's Tailscale, launchd or home (review of the two-installation change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { entornoDeEnsayo } from "./entorno-de-ensayo.mjs";

test("the rehearsal environment has a private home, the launchd flag and a Tailscale that is missing and records what it is asked", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "ensayo-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const e = entornoDeEnsayo(tmp);
  assert.ok(e.HOME.startsWith(tmp) && e.HOME !== homedir());
  assert.equal(statSync(e.HOME).mode & 0o777, 0o700);
  assert.equal(e.FC_ENSAYO_DE_VERSION, "1");
  // The package's own launcher (instalador/tailscale.sh) is what «Tu registro» runs; it must find only the stand-in.
  const r = spawnSync("sh", [join(import.meta.dirname, "../../instalador/tailscale.sh"), "serve", "status", "--json"], { env: { PATH: "/usr/bin:/bin", FC_TAILSCALE_CANDIDATES: e.FC_TAILSCALE_CANDIDATES } });
  assert.equal(r.status, 127);
  assert.equal(readFileSync(e.consultasDeTailscale, "utf8"), "serve status --json\n");
});
