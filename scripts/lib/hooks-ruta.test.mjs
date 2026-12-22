// tanda: rapida
// Intent (server-side privacy gate, requested by the maintainer): a clone whose core.hooksPath is
// unset or relative is reported, because AGENTS.md requires an absolute path; the server and a
// folder that is not a clone are not asked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { veredictoHooksPath } from "./hooks-ruta.mjs";

const clon = { enCI: false, hayGit: true, hayGancho: true };

test("unset or relative core.hooksPath is an alarm that breaks the audit", () => {
  for (const hooksPath of [null, "", "  ", ".githooks", "./.githooks", "../otro/.githooks"]) {
    const v = veredictoHooksPath({ ...clon, hooksPath });
    assert.deepEqual([v.estado, v.rompe], ["alarma", true], JSON.stringify(hooksPath));
    assert.match(v.motivo, hooksPath?.trim() ? /relative/ : /not set/, "says which of the two it is");
  }
});

test("an absolute core.hooksPath is ok", () => {
  assert.equal(veredictoHooksPath({ ...clon, hooksPath: "/opt/finco-checkout/.githooks" }).estado, "ok");
  assert.equal(veredictoHooksPath({ ...clon, hooksPath: "C:\\finco\\.githooks" }).estado, "ok");
});

test("an absolute path that holds no pre-push hook is an alarm, as /dev/null would be", () => {
  const v = veredictoHooksPath({ ...clon, hooksPath: "/dev/null", hayGancho: false });
  assert.deepEqual([v.estado, v.rompe], ["alarma", true]);
  assert.match(v.motivo, /no pre-push hook/);
});

test("the server and a folder that is not a clone are skipped, never green", () => {
  assert.deepEqual(veredictoHooksPath({ hooksPath: null, enCI: true, hayGit: true, hayGancho: false }).estado, "omitido");
  assert.deepEqual(veredictoHooksPath({ hooksPath: null, enCI: false, hayGit: false, hayGancho: false }).estado, "omitido");
  assert.equal(veredictoHooksPath({ hooksPath: null, enCI: true, hayGit: true, hayGancho: false }).rompe, false);
});
