// Intent: FINC-71 part volumen-cifrado, (5): keep SQLite's current sync. On the encrypted volume PRAGMA fullfsync=ON lost
// acknowledged rows in 8 of 12 image crashes where the default kept 12 of 12, so the ledger must open with the default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger } from "./ledger.mjs";

test("a ledger opens with SQLite's default sync: FULL, with neither fullfsync nor checkpoint_fullfsync on", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-sync-"));
  try {
    const db = openLedger(join(dir, "ledger.sqlite"));
    const valor = (p) => Object.values(db.prepare(`PRAGMA ${p}`).get())[0];
    assert.equal(valor("synchronous"), 2);
    assert.equal(valor("fullfsync"), 0);
    assert.equal(valor("checkpoint_fullfsync"), 0);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
