// git-shim — a folder whose `git` answers one kind of call itself and hands every other call to the git behind
// it, for a test that needs git to fail or to say less than it should. Put the folder first on the PATH of the
// program under test.
//
// The hand-over runs `git` again under the PATH the test process had, which does not hold this folder. Running the
// path `which git` printed is not enough: where that path is a launcher that steps aside by looking git up on PATH
// again (a Mac can have one first on PATH, and it steps aside when the program's environment lacks its variables),
// the launcher finds this folder first, and on its second visit it answers «git: not found» to every call.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/**
 * @param {string} matching text the call's arguments hold, joined by spaces, for the shim to answer itself
 * @param {string} answer the sh commands that answer such a call; they end in `exit`
 * @returns {{ PATH: string, remove: () => void }} the PATH to give the program, and what deletes the folder
 */
export function gitShim(matching, answer) {
  const dir = mkdtempSync(join(tmpdir(), "git-shim-"));
  const behind = process.env.PATH ?? "";
  writeFileSync(join(dir, "git"), `#!/bin/sh\ncase "$*" in *${quoted(matching)}*) ${answer};; esac\nPATH=${quoted(behind)}\nexport PATH\nexec git "$@"\n`);
  chmodSync(join(dir, "git"), 0o755);
  return { PATH: `${dir}:${behind}`, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
