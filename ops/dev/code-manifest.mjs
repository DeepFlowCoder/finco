#!/usr/bin/env node
// code-manifest — writes and checks finco.app's code manifest (scripts/lib/app-code-manifest.mjs).
//
// `write` describes a package's code folder and prints the manifest. Its tag is `--version` only when git
// shows here the same three facts the phone door requires of a checkout (scripts/lib/hogar-receptor.mjs):
// `--version` is an annotated tag, it points at HEAD, and the tree is clean, because the code folder is
// copied from this working tree. Otherwise the tag is null and the door will not start from that package.
// `check` reads a built finco.app and fails unless its manifest names `--version` and the package's commit
// and describes its code byte for byte: the release workflow runs it on every dmg.
//
// Usage:
//   node ops/dev/code-manifest.mjs write --codigo <Contents/Resources/codigo> --version vX.Y
//   node ops/dev/code-manifest.mjs check --app <finco.app> --version vX.Y
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildManifest, checkCode, MANIFEST_IN_PACKAGE } from "../../scripts/lib/app-code-manifest.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USAGE = "usage: code-manifest write --codigo <folder> --version vX.Y | check --app <finco.app> --version vX.Y";

let o, mode;
try {
  const parsed = parseArgs({ options: { codigo: { type: "string" }, app: { type: "string" }, version: { type: "string" } }, allowPositionals: true, strict: true });
  o = parsed.values;
  [mode] = parsed.positionals;
  if (parsed.positionals.length !== 1 || !/^v\d+\.\d+(?:\.\d+)?$/.test(o.version ?? "")) throw new Error();
  if (mode === "write" ? !o.codigo || o.app : mode === "check" ? !o.app || o.codigo : true) throw new Error();
} catch { console.error(USAGE); process.exit(2); }

const git = (...args) => {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
};

if (mode === "write") {
  const commit = git("rev-parse", "HEAD");
  if (!commit) { console.error("code-manifest: git cannot read HEAD here"); process.exit(1); }
  const tagged = git("cat-file", "-t", `refs/tags/${o.version}`) === "tag"
    && git("rev-parse", `refs/tags/${o.version}^{commit}`) === commit
    && git("status", "--porcelain", "--untracked-files=all") === "";
  if (!tagged) console.error(`code-manifest: this build is not the annotated tag ${o.version} on a clean tree; the phone door will not start from this package.`);
  process.stdout.write(`${JSON.stringify(buildManifest({ codeDir: o.codigo, commit, tag: tagged ? o.version : null }), null, 1)}\n`);
} else {
  const res = join(o.app, "Contents/Resources");
  let manifestText, commit;
  try { manifestText = readFileSync(join(res, MANIFEST_IN_PACKAGE), "utf8"); commit = readFileSync(join(res, "commit"), "utf8").trim(); }
  catch { console.error(`code-manifest: ${o.app} has no ${MANIFEST_IN_PACKAGE} or no commit`); process.exit(1); }
  const r = checkCode({ codeRoot: join(res, "codigo"), manifestText, version: o.version, commit });
  if (!r.ok) { console.error(`code-manifest: the package's manifest does not hold for ${o.version} [${r.reason}]`); process.exit(1); }
  console.log(`code-manifest: ${o.version} at ${commit.slice(0, 7)}, every code file matches`);
}
