#!/usr/bin/env node
// juzgar-commits — the server's privacy judgment: every commit in a range, one by one, with the same
// reading (`lib/leer-commits.mjs`) and the same verdict (`juzgarSalida`) the pre-push guard uses.
//
// WHY PER COMMIT. A value added in one commit and removed in a later one is invisible to the net
// diff of a pull request, yet it stays in public history. Judging each commit closes that, and it
// does not depend on a local hook: a fresh clone has no `core.hooksPath`.
//
// The private marker list stays off the runner, so only the recognizer, the message and the closed
// binary list run here (`marcadores: null`, `propio: false`). The identity rule (who signed) runs only
// when `--identidad` asks for it: the workflow does so for the pull requests of this same repository and
// for pushes to `main`, never for forks, whose authors sign as they choose.
//
// Usage: juzgar-commits.mjs --desde <rev> [--hasta <rev>] [--identidad completa|committer]   judges the commits of `hasta` (default
// HEAD) that `desde` does not have. Fail-closed: a git failure, an unreadable commit or a missing
// base refuses, naming the commit. Leak-safe output: short commit, path, line and category.
// Exit: 0 clean · 1 refused · 2 usage.

import { execFileSync } from "node:child_process";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { juzgarSalida } from "./lib/pre-push.mjs";
import { leerCommit } from "./lib/leer-commits.mjs";

const args = parseArgsCLI("juzgar-commits", process.argv.slice(2), new Set(), new Set(["desde", "hasta", "identidad"]));
if (!args.desde || args._.length) {
  console.error("juzgar-commits: usage: juzgar-commits.mjs --desde <rev> [--hasta <rev>] [--identidad completa|committer]");
  process.exit(2);
}
const hasta = args.hasta ?? "HEAD";
// Only the publishing account's own repository asks who signed: `completa` for the pull requests of that
// repository, `committer` for `main`. Anything else is a usage error, never a silently skipped rule.
const identidad = args.identidad ?? null;
if (process.argv.includes("--identidad") && !["completa", "committer"].includes(identidad)) {
  console.error("juzgar-commits: --identidad is completa or committer");
  process.exit(2);
}

const git = (a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
const refusar = (msg) => {
  console.error(`juzgar-commits: refused — ${msg}`);
  process.exit(1);
};

// A new branch has a zero `before`: there is no base to judge from, and judging all of history
// would blame old commits for what this change did not add.
if (/^0+$/.test(args.desde)) refusar("the base is the empty commit, so there is no range to judge");

let commits;
try {
  const shas = git(["rev-list", "--reverse", hasta, "--not", args.desde]).split("\n").filter(Boolean);
  commits = shas.map((sha) => leerCommit(git, sha));
} catch (e) {
  refusar(String(e?.message ?? e).split("\n")[0]);
}

const { acusaciones } = juzgarSalida({ commits, marcadores: null, propio: false, identidad });
if (acusaciones.length) {
  console.error(`juzgar-commits: ${acusaciones.length} findings in ${commits.length} commits:`);
  for (const a of acusaciones) console.error(`  ${a}`);
  console.error("  (leak-safe output: commit, path and line, never the value)");
  process.exit(1);
}
console.log(`juzgar-commits: ${commits.length} commits checked, 0 findings`);
