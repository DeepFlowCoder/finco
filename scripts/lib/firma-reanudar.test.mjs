// Intent: after the maintainer signs a draft, `firmar-version.mjs` re-runs the failed release run of that draft even when other
// commits reached main before the notes commit's suite finished, and exits non-zero when it re-runs nothing. A run started by the
// end of a suite is filed under main's tip at that moment, so the script finds it by the title release.yml gives it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { corridaDelBorrador, reanudarFlujo } from "../../ops/dev/firma/firmar-version.mjs";

const REPO = "ejemplo/finco";
const ANTES = "a1".repeat(20), NOTAS = "b2".repeat(20), LUEGO = "c3".repeat(20);
const corrida = (databaseId, displayTitle, createdAt, conclusion = "success", status = "completed") =>
  ({ databaseId, displayTitle, status, conclusion, createdAt, url: `https://github.com/${REPO}/actions/runs/${databaseId}` });

function ghFalso(corridas, { rerunFalla = false } = {}) {
  const llamadas = [];
  const gh = (...a) => {
    llamadas.push(a);
    if (a[0] === "run" && a[1] === "list") return JSON.stringify(corridas);
    if (a[0] === "run" && a[1] === "rerun") { if (rerunFalla) throw new Error("HTTP 403: Resource not accessible\nmore"); return ""; }
    throw new Error(`unexpected gh ${a.join(" ")}`);
  };
  return { gh, llamadas, reruns: () => llamadas.filter((a) => a[1] === "rerun") };
}

// The v1.9 shape: the notes commit merged, another commit merged before its suite finished, and the suite of that later commit
// started its own run. Newest first, as `gh run list` answers; the run titled «release» is one from before the title existed.
const TRAS_LA_FIRMA = [
  corrida(105, `release ${LUEGO}`, "2026-01-10T20:16:59Z"),
  corrida(104, "release", "2026-01-10T20:03:01Z"),
  corrida(103, `release ${NOTAS}`, "2026-01-10T20:01:44Z", "failure"),
  corrida(102, `release ${ANTES}`, "2026-01-10T19:40:00Z", "failure"),
];

test("re-runs the failed jobs of the notes commit's run when later commits reached main first", () => {
  const f = ghFalso(TRAS_LA_FIRMA);
  const c = reanudarFlujo({ repo: REPO, sha: NOTAS, version: "v1.9", gh: f.gh });
  assert.equal(c.databaseId, 103);
  assert.deepEqual(f.reruns(), [["run", "rerun", "103", "--failed", "--repo", REPO]]);
  const lista = f.llamadas.find((a) => a[1] === "list");
  for (const [bandera, valor] of [["--workflow", "release.yml"], ["--branch", "main"], ["--repo", REPO]]) assert.equal(lista[lista.indexOf(bandera) + 1], valor);
});

test("a manual repeat is found by its version, and the newest run of the draft is the one resumed", () => {
  const repeticion = corrida(106, "release v1.9", "2026-01-11T09:00:00Z", "failure");
  for (const corridas of [[repeticion, ...TRAS_LA_FIRMA], [...TRAS_LA_FIRMA, repeticion]]) {
    const f = ghFalso(corridas);
    assert.equal(reanudarFlujo({ repo: REPO, sha: NOTAS, version: "v1.9", gh: f.gh }).databaseId, 106);
    assert.deepEqual(f.reruns(), [["run", "rerun", "106", "--failed", "--repo", REPO]]);
  }
});

test("re-runs nothing and throws when there is no run of the draft, it is still going, it did not fail, or gh refuses", () => {
  const casos = [
    [[corrida(104, "release", "2026-01-10T20:03:01Z", "failure"), corrida(105, `release ${LUEGO}`, "2026-01-10T20:16:59Z", "failure")], {}, /none of the last 100 release runs on main is titled «release b2b2/],
    [[corrida(103, `release ${NOTAS}`, "2026-01-10T20:01:44Z", "", "in_progress")], {}, /release run 103 is still in_progress: if it ends red, run gh run rerun 103 --failed --repo ejemplo\/finco$/],
    [[corrida(103, `release ${NOTAS}`, "2026-01-10T20:01:44Z", "success")], {}, /release run 103 ended «success», which this script does not resume/],
    [TRAS_LA_FIRMA, { rerunFalla: true }, /gh could not re-run release run 103 \(HTTP 403: Resource not accessible\): run gh run rerun 103 --failed --repo ejemplo\/finco$/],
  ];
  for (const [corridas, opciones, mensaje] of casos) {
    const f = ghFalso(corridas, opciones);
    assert.throws(() => reanudarFlujo({ repo: REPO, sha: NOTAS, version: "v1.9", gh: f.gh }), mensaje);
    if (!opciones.rerunFalla) assert.deepEqual(f.reruns(), []);
  }
});

// The title is written in release.yml and read here: render its `run-name` for both triggers and look for the run with it.
// Only a run-name of context paths joined by `||` is understood; any other shape fails here instead of passing.
function tituloDeLaCorrida(contexto) {
  const linea = /^run-name:\s*(.+?)\s*$/m.exec(readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8"))?.[1];
  assert.ok(linea, "release.yml has no run-name");
  return linea.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expr) => {
    const caminos = expr.split("||").map((s) => s.trim());
    assert.ok(caminos.every((c) => /^[a-z_]+(?:\.[a-z_]+)+$/.test(c)), `run-name expression not understood: ${expr}`);
    return caminos.map((c) => c.split(".").reduce((o, k) => o?.[k], contexto)).find(Boolean) ?? "";
  });
}

test("the title release.yml gives a run names what it publishes, and it is the title the script looks for", () => {
  const delSuite = (sha) => tituloDeLaCorrida({ github: { event: { workflow_run: { head_sha: sha } } } });
  const repeticion = tituloDeLaCorrida({ github: { event: { inputs: { version: "v1.9" } } } });
  const busca = (titulo) => corridaDelBorrador([corrida(1, titulo, "2026-01-10T20:01:44Z", "failure")], { sha: NOTAS, version: "v1.9" })?.databaseId ?? null;
  assert.equal(busca(delSuite(NOTAS)), 1);
  assert.equal(busca(repeticion), 1);
  assert.equal(busca(delSuite(LUEGO)), null);
  assert.equal(busca(tituloDeLaCorrida({ github: { event: { inputs: { version: "v1.10" } } } })), null);
});
