// The code manifest of finco.app: which commit and annotated tag the package's code was built from, and
// the SHA256 of every code file. The app copies its code to a folder without git (`~/finco`,
// instalador/preparar.sh), where `git rev-parse` and `git status` cannot prove which version runs; the
// manifest travels with that copy so a guard can still require the registered, tagged version, byte for
// byte. Like the git checks it stands in for, it stops accidents (an edited or half-copied file, a build
// that was not the tag), not a deliberate rewrite by the same user.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Its name inside the package, under `Contents/Resources` (ops/dev/empaquetar.sh writes it). */
export const MANIFEST_IN_PACKAGE = "code-manifest.json";
/** Its name beside the copied code (instalador/preparar.sh copies it there with the code). */
export const MANIFEST_IN_FOLDER = ".finco-code-manifest.json";

// The person's learned reader rules: instalador/preparar.sh keeps their copy over the package's on every
// update, so the package does not vouch for it.
export const PERSON_OWNED = new Set(["perfiles.json"]);
// Finder writes one into every folder a person opens in it; the repository ignores it too (.gitignore).
const FINDER_METADATA = ".DS_Store";

const RE_SHA = /^[a-f0-9]{40}$/;
const RE_TAG = /^v\d+\.\d+(?:\.\d+)?$/;
const RE_SHA256 = /^[a-f0-9]{64}$/;
const RE_ROOT = /^(?!\.\.?$)[^/\0]+$/;
const RE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\0]+$/;

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const mismatch = (reason) => Object.assign(new Error(reason), { reason });

/** Calls `onFile(path, name)` for every regular file under `base/root`; a link or a special file is not code. */
function walk(base, root, onFile) {
  const visit = (relative) => {
    for (const entry of readdirSync(join(base, relative), { withFileTypes: true })) {
      const path = `${relative}/${entry.name}`;
      const stat = lstatSync(join(base, path));
      if (stat.isDirectory()) visit(path);
      else if (stat.isFile()) onFile(path, entry.name);
      else throw mismatch("file-special");
    }
  };
  visit(root);
}

/**
 * The manifest of a package's code folder (`Contents/Resources/codigo`). `tag` is the annotated tag that
 * points at `commit` with a clean tree, or null when the build was anything else.
 * @param {{codeDir: string, commit: string, tag: string | null}} options
 */
export function buildManifest({ codeDir, commit, tag }) {
  if (!RE_SHA.test(commit) || (tag !== null && !RE_TAG.test(tag))) throw new Error("commit or tag malformed");
  const roots = [], files = new Map();
  for (const entry of readdirSync(codeDir, { withFileTypes: true })) {
    const stat = lstatSync(join(codeDir, entry.name));
    if (stat.isDirectory()) {
      roots.push(entry.name);
      walk(codeDir, entry.name, (path) => files.set(path, sha256(join(codeDir, path))));
    } else if (!stat.isFile()) throw mismatch("file-special");
    else if (!PERSON_OWNED.has(entry.name)) files.set(entry.name, sha256(join(codeDir, entry.name)));
  }
  if (!files.size) throw new Error("no code to describe");
  return { format: 1, commit, tag, roots: roots.sort(), files: Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1))) };
}

/** The manifest in `text`, or null when it does not have the manifest's shape. */
export function parseManifest(text) {
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  if (m?.format !== 1 || !RE_SHA.test(m.commit ?? "") || !(m.tag === null || RE_TAG.test(m.tag ?? ""))) return null;
  if (!Array.isArray(m.roots) || !m.roots.every((r) => typeof r === "string" && RE_ROOT.test(r))) return null;
  const entries = Object.entries(m.files ?? {});
  if (!entries.length || !entries.every(([path, hash]) => RE_PATH.test(path) && typeof hash === "string" && RE_SHA256.test(hash))) return null;
  return m;
}

/**
 * Does the code in `codeRoot` run the registered version (`version`, `commit`) exactly as the manifest in
 * `manifestText` describes it? `{ok: true}` or `{ok: false, reason}`; the reason names no file.
 * @param {{codeRoot: string, manifestText: string, version: string, commit: string}} options
 */
export function checkCode({ codeRoot, manifestText, version, commit }) {
  const m = parseManifest(manifestText);
  if (!m) return { ok: false, reason: "manifest-invalid" };
  if (m.tag === null) return { ok: false, reason: "untagged-build" };
  if (m.tag !== version) return { ok: false, reason: "version-differs" };
  if (m.commit !== commit) return { ok: false, reason: "commit-differs" };
  const expected = new Map(Object.entries(m.files));
  try {
    // A file the manifest does not name is an edit too, like an untracked file in a checkout.
    for (const root of m.roots) {
      const stat = lstatSync(join(codeRoot, root), { throwIfNoEntry: false });
      // A missing root leaves its files to the check below, which names them missing.
      if (!stat) continue;
      if (!stat.isDirectory()) return { ok: false, reason: "file-special" };
      walk(codeRoot, root, (path, name) => { if (!expected.has(path) && name !== FINDER_METADATA) throw mismatch("file-extra"); });
    }
    for (const [path, hash] of expected) {
      const stat = lstatSync(join(codeRoot, path), { throwIfNoEntry: false });
      if (!stat) return { ok: false, reason: "file-missing" };
      if (!stat.isFile()) return { ok: false, reason: "file-special" };
      if (sha256(join(codeRoot, path)) !== hash) return { ok: false, reason: "file-differs" };
    }
  } catch (e) { return { ok: false, reason: e.reason ?? "file-unreadable" }; }
  return { ok: true };
}
