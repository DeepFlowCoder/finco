// Intent (server-side privacy gate, requested by the maintainer): `self-audit` reports a clone whose
// core.hooksPath is unset or relative, and that report fails the audit; the same run is green about it
// once the path is absolute and holds a pre-push hook, and skips it on the server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIMPIO = { PATH: process.env.PATH, HOME: tmpdir(), NODE_NO_WARNINGS: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };

test("self-audit reports core.hooksPath: unset or relative is an alarm, absolute with a hook is ok, the server skips it", () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "self-audit-hooks-")));
  try {
    for (const d of ["scripts", "onboarding"]) cpSync(join(RAIZ, d), join(t, d), { recursive: true });
    const git = (...a) => execFileSync("git", a, { cwd: t, env: LIMPIO });
    // Without its canary flow a copy fails the audit for an unrelated reason, and the exit code would prove nothing.
    mkdirSync(join(t, ".github", "workflows"), { recursive: true });
    cpSync(join(RAIZ, ".github", "workflows", "canary.yml"), join(t, ".github", "workflows", "canary.yml"));
    git("init", "-q", "-b", "main");
    const linea = (env = {}) => {
      const r = spawnSync(process.execPath, [join(t, "scripts", "self-audit.mjs"), "--no-reexec", "--quiet"], { cwd: t, encoding: "utf8", env: { ...LIMPIO, ...env } });
      return { ...r, linea: r.stdout.split("\n").find((l) => l.startsWith("self-audit: git hooks")) };
    };

    const sinRuta = linea();
    assert.match(sinRuta.linea, /ALARMA \[hooks-path: core\.hooksPath is not set/);
    assert.notEqual(sinRuta.status, 0, "the alarm fails the audit");

    git("config", "core.hooksPath", ".githooks");
    assert.match(linea().linea, /ALARMA \[hooks-path: core\.hooksPath is relative/);

    const ganchos = join(t, "ganchos");
    mkdirSync(ganchos);
    git("config", "core.hooksPath", ganchos);
    assert.match(linea().linea, /ALARMA \[hooks-path: core\.hooksPath holds no pre-push hook/);

    writeFileSync(join(ganchos, "pre-push"), "#!/bin/sh\n");
    const bien = linea();
    assert.match(bien.linea, /→ OK$/);
    assert.equal(bien.status, 0, bien.stdout);

    // Git expands a leading `~` only when asked for a path; the audit must not call it relative.
    git("config", "core.hooksPath", "~/ganchos");
    const conTilde = linea({ HOME: t });
    assert.match(conTilde.linea, /→ OK$/, conTilde.linea);

    git("config", "--unset", "core.hooksPath");
    assert.match(linea({ GITHUB_ACTIONS: "true" }).linea, /→ omitido \(on the server/);
  } finally { rmSync(t, { recursive: true, force: true }); }
});
