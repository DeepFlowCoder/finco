// The one helper that starts a PDF reader stops it at its deadline and at its output cap, and no caller can raise
// either. Intent: the maintainer's approved plan for the PDF readers asks for one helper with a deadline, SIGKILL and
// an output cap for every reader call. Each call site is checked in reader-call-sites.test.mjs.
// SYNTHETIC: a real pdftotext waits on a named pipe that never delivers a statement; the other readers are stand-ins.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { READER_LIMITS, readerPresent, runReader } from "./bounded-reader.mjs";

const LIMIT = { timeout: 30_000 };
let work;
let hangs;
let prints8k;

function script(name, body) {
  const path = join(work, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

before(() => {
  work = mkdtempSync(join(tmpdir(), "fc-bounded-reader-"));
  hangs = script("hangs", "exec /bin/sleep 600");
  prints8k = script("prints-8k", "/usr/bin/head -c 8192 /dev/zero");
});
after(() => rmSync(work, { recursive: true, force: true }));

function elapsed(call) {
  const t = Date.now();
  try { call(); } catch (e) { return { e, ms: Date.now() - t }; }
  return { e: null, ms: Date.now() - t };
}

test("a real pdftotext waiting on a statement that never arrives is killed at its deadline", { ...LIMIT, skip: !readerPresent("pdftotext") && "no pdftotext" }, () => {
  const pipe = join(work, "estado-que-no-llega.pdf");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0, "mkfifo failed");
  const { e, ms } = elapsed(() => runReader("pdftotext", [pipe, "-"], { limit: READER_LIMITS.text, timeout: 500, encoding: "utf8" }));
  assert.equal(e?.code, "ETIMEDOUT", `pdftotext was not stopped: ${e?.message}`);
  assert.equal(e.signal, "SIGKILL");
  assert.equal(e.message, "pdftotext: stopped after 500 ms");
  assert.ok(ms < 5000, `it took ${ms} ms`);
});

test("a reader that prints more than its cap is killed, and one under the cap is read whole", LIMIT, () => {
  const over = elapsed(() => runReader(prints8k, [], { limit: READER_LIMITS.probe, maxBuffer: 4096 }));
  assert.equal(over.e?.code, "ENOBUFS", "8 KiB went through a 4 KiB cap");
  assert.equal(runReader(prints8k, [], { limit: READER_LIMITS.probe, maxBuffer: 8192 }).length, 8192);
});

test("a caller cannot raise the deadline or the cap of its kind of call", LIMIT, () => {
  const kind = { timeoutMs: 300, maxBuffer: 4096 };
  const slow = elapsed(() => runReader(hangs, [], { limit: kind, timeout: 60_000 }));
  assert.equal(slow.e?.code, "ETIMEDOUT");
  assert.ok(slow.ms < 5000, `it took ${slow.ms} ms`);
  assert.equal(elapsed(() => runReader(prints8k, [], { limit: kind, maxBuffer: 1 << 30 })).e?.code, "ENOBUFS");
});

test("a call without a kind of bound is refused before anything starts", () => {
  assert.throws(() => runReader(hangs, [], {}), /options\.limit must be one of READER_LIMITS/);
});
