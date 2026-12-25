// bounded-reader — the one way finco starts a PDF reader: pdftotext, pdftohtml, pdfinfo, pdftoppm, tesseract and the
// Vision shim. Every call has a deadline, is SIGKILLed when the deadline passes or when it prints more than
// its cap, and does not outlive the process that started it.
//
// A READER DIES WITH ITS PARENT. The app runs each statement load as a child process that it SIGKILLs at
// its own deadline (verificar-receptor.mjs). A SIGKILL cannot be caught, so that child cannot stop its
// reader, and the reader kept running with nobody waiting for it. So the reader is started through
// /bin/sh: sh starts a watcher and then `exec`s the reader. The reader keeps sh's pid, so Node's deadline
// and output cap reach the reader itself, and the watcher is the reader's child. Once a second the watcher
// checks that the reader's parent is still this Node process. When it is not, the watcher checks that its
// own parent is still the reader, and only then SIGKILLs it: a process that is still the watcher's parent
// cannot be an unrelated process that reused a finished reader's pid. A reader that ends normally leaves
// the watcher without its parent, and the watcher exits within a second without killing anything.
//
// Errors name the reader and the reason and never the arguments: an argument is the path of a statement.

import { execFileSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { basename, delimiter, join } from "node:path";

const MIB = 1024 * 1024;

/**
 * The bound of each kind of call. A deadline here stops a reader that will never finish; it is not a
 * speed budget, so each one sits far above what a long statement takes. Output caps are the largest a
 * caller of that kind used before this module; a caller may pass a lower one, never a higher one.
 */
export const READER_LIMITS = Object.freeze({
  /** `-v`, `--version`, `--list-langs`: is the program there. */
  probe: Object.freeze({ timeoutMs: 5_000, maxBuffer: 1 * MIB }),
  /** pdftotext, plain or `-bbox-layout`, over a whole statement. */
  text: Object.freeze({ timeoutMs: 120_000, maxBuffer: 128 * MIB }),
  /** pdftohtml -xml over a whole statement, to its stdout. */
  html: Object.freeze({ timeoutMs: 120_000, maxBuffer: 128 * MIB }),
  /** pdftoppm of ONE page to its stdout, as a PGM; a page taller than a poster would not fit. */
  render: Object.freeze({ timeoutMs: 60_000, maxBuffer: 64 * MIB }),
  /** pdfinfo. */
  info: Object.freeze({ timeoutMs: 30_000, maxBuffer: 1 * MIB }),
  /** pdftoppm, one call per page in the OCR lane (a caller lowers it to 60 s) and one for a crop; it writes files, not output. */
  raster: Object.freeze({ timeoutMs: 600_000, maxBuffer: 1 * MIB }),
  /** tesseract, one call per page; it writes its TSV to a file. */
  ocr: Object.freeze({ timeoutMs: 300_000, maxBuffer: 1 * MIB }),
  /** The Vision shim, one call for every page, its words on stdout. */
  vision: Object.freeze({ timeoutMs: 900_000, maxBuffer: 256 * MIB }),
});

const OPTIONS = new Set(["limit", "timeout", "maxBuffer", "encoding", "stdio", "cwd", "env"]);
const SH = "/bin/sh";
const SYSTEM = [SH, "/bin/ps", "/bin/sleep"];

// $1 is this Node's pid and $2 the reader's. `$$` inside `sh -c` is the watcher's own pid.
const WATCHER = [
  'p=$1 r=$2',
  'while /bin/sleep 1; do',
  '  case " $(/bin/ps -o ppid= -p "$r" 2>/dev/null) " in *" $p "*) continue ;; esac',
  '  case " $(/bin/ps -o ppid= -p "$$" 2>/dev/null) " in *" $r "*) kill -9 "$r" ;; esac',
  '  exit 0',
  'done',
].join("\n");

// The watcher's stdio is /dev/null so that it holds none of the pipes Node waits on to close.
const LAUNCHER = `p=$1; shift; ${SH} -c '${WATCHER}' fc-reader-watch "$p" "$$" </dev/null >/dev/null 2>&1 & exec "$@"`;

function failure(code, message, extra = {}) {
  const e = new Error(message);
  e.code = code;
  return Object.assign(e, extra);
}

function executable(path) {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch { return false; }
}

/** The reader's path the way a spawn would find it: as given when it holds a `/`, else on PATH. */
function resolveReader(bin, env = process.env) {
  if (bin.includes("/")) return executable(bin) ? bin : null;
  for (const dir of String(env.PATH ?? "/usr/bin:/bin").split(delimiter)) {
    if (dir && executable(join(dir, bin))) return join(dir, bin);
  }
  return null;
}

/** Under `node --test` only, FC_READER_TIMEOUT_MS shortens every deadline, so a test can wait less. */
function testDeadline() {
  if (!process.env.NODE_TEST_CONTEXT) return Infinity;
  const ms = Number(process.env.FC_READER_TIMEOUT_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : Infinity;
}

/**
 * Runs one reader to completion, like `execFileSync`, and returns its stdout.
 * @param {string} bin  the reader's name on PATH, or its path
 * @param {string[]} args
 * @param {{limit: {timeoutMs:number, maxBuffer:number}, timeout?: number, maxBuffer?: number,
 *          encoding?: string, stdio?: any, cwd?: string, env?: object}} options
 *        `limit` is one of READER_LIMITS; `timeout` and `maxBuffer` may only lower it.
 */
export function runReader(bin, args, options) {
  const { limit, timeout, maxBuffer, env, ...rest } = options ?? {};
  for (const key of Object.keys(options ?? {})) {
    if (!OPTIONS.has(key)) throw new TypeError(`runReader: unknown option ${key}`);
  }
  if (!limit || !Number.isFinite(limit.timeoutMs) || !Number.isFinite(limit.maxBuffer)) {
    throw new TypeError("runReader: options.limit must be one of READER_LIMITS");
  }
  const name = basename(bin);
  const path = resolveReader(bin, env ?? process.env);
  if (!path) throw failure("ENOENT", `${name}: not found`);
  const missing = SYSTEM.find((p) => !executable(p));
  if (missing) throw failure("ENOENT", `${name}: cannot be bounded without ${missing}`);
  const deadline = Math.max(1, Math.floor(Math.min(limit.timeoutMs, timeout ?? Infinity, testDeadline())));
  const cap = Math.min(limit.maxBuffer, maxBuffer ?? Infinity);
  try {
    return execFileSync(SH, ["-c", LAUNCHER, "sh", String(process.pid), path, ...args], {
      ...rest, ...(env ? { env } : {}), timeout: deadline, killSignal: "SIGKILL", maxBuffer: cap,
    });
  } catch (e) {
    const reason = e.code === "ETIMEDOUT" ? `stopped after ${deadline} ms`
      : e.code === "ENOBUFS" ? `stopped after printing more than ${cap} bytes`
        : e.signal ? `ended by ${e.signal}`
          : `exited with status ${e.status}`;
    throw failure(e.code ?? "EREADER", `${name}: ${reason}`, { status: e.status ?? null, signal: e.signal ?? null });
  }
}

/** Whether the reader answers its version flag within the probe bound. */
export function readerPresent(bin, flag = "-v") {
  try { runReader(bin, [flag], { limit: READER_LIMITS.probe, stdio: ["ignore", "ignore", "ignore"] }); return true; }
  catch { return false; }
}
