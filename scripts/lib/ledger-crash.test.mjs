// tanda: rapida
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abrirLedgerLectura, openLedger } from "./ledger.mjs";
import { MOTIVO_ESQUEMA } from "./guardia-esquema.mjs";

function interruptedLedger(t, { future = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ledger-crash-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "ledger #1?.sqlite");
  // Spilling beyond the tiny page cache makes the journal hot before the kill, without a timing race.
  const writer = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { openLedger } from ${JSON.stringify(import.meta.resolve("./ledger.mjs"))};
    const db = openLedger(process.argv[1]);
    db.exec(\`
      PRAGMA journal_mode=DELETE;
      PRAGMA cache_size=5;
      CREATE TABLE sample(label, payload);
      INSERT INTO sample VALUES ('committed', zeroblob(4096));
      CREATE TABLE _migraciones(nombre TEXT PRIMARY KEY);
    \`);
    if (process.argv[2] === "future") db.exec("INSERT INTO _migraciones VALUES ('future.sql')");
    db.exec(\`
      BEGIN IMMEDIATE;
      DELETE FROM _migraciones;
      DELETE FROM sample;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<64)
        INSERT INTO sample SELECT 'pending', zeroblob(4096) FROM n;
    \`);
    process.kill(process.pid, "SIGKILL");
  `, path, future ? "future" : "current"], { encoding: "utf8" });
  assert.equal(writer.signal, "SIGKILL", writer.stderr);
  assert.ok(existsSync(`${path}-journal`));
  return path;
}

test("only a writer recovers an interrupted transaction; acknowledged rows survive", (t) => {
  const path = interruptedLedger(t);
  const reader = abrirLedgerLectura(path);
  try { assert.throws(() => reader.prepare("SELECT label FROM sample").all(), { errcode: 776 }); }
  finally { reader.close(); }

  const db = openLedger(path);
  try {
    assert.deepEqual(db.prepare("SELECT label FROM sample").all().map(r => r.label), ["committed"]);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    db.exec("INSERT INTO sample(label) VALUES ('after recovery')");
  } finally { db.close(); }
  const reopened = abrirLedgerLectura(path);
  try { assert.deepEqual(reopened.prepare("SELECT label FROM sample ORDER BY rowid").all().map(r => r.label), ["committed", "after recovery"]); }
  finally { reopened.close(); }
});

test("a writer refuses a future migration restored by journal recovery", (t) => {
  const path = interruptedLedger(t, { future: true });
  assert.throws(() => openLedger(path), { codigo: MOTIVO_ESQUEMA });
  const reader = abrirLedgerLectura(path);
  try { assert.equal(reader.prepare("SELECT nombre FROM _migraciones").get().nombre, "future.sql"); }
  finally { reader.close(); }
});
