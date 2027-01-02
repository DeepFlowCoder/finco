// tanda: lenta
// Intent (FINC-49, part publicacion): the number rule and the notes that account for every feat and fix of the
// range, with the Spanish written beside the English. Synthetic repos and invented receipts; no network or data.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { auditarVersiones, prepararNotas, proponerVersion, proximaVersion } from "./version-disco.mjs";
import { componerNovedades } from "./novedades.mjs";
import { saltoDeCambios, tipoDeAsunto, conCuenta, renderNotas, MAYORES_APROBADAS } from "./version.mjs";
import { NOTAS_ES } from "./notas-es.mjs";

const ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@ejemplo.org", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@ejemplo.org" };
const FECHA = "2026-12-20";

const recibo = (n, { codigo, novedad, novedad_es }) => `---\nreceipt: ${n}\nclauses: [SPEC-app-local§versiones]\ncode_sha: ${codigo}\nverifier: code\n${novedad ? `novedad: ${novedad}\n` : ""}${novedad_es ? `novedad_es: ${novedad_es}\n` : ""}---\n## green\n\`test => PASS\`\n## note\nSintético.\n`;

/** A history with one tag (v1.8) and then one commit per `[asunto]`; returns helpers to add files. */
function repo(t, asuntos = []) {
  const dir = mkdtempSync(join(tmpdir(), "version-cuenta-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, encoding: "utf8" }).trim();
  const poner = (ruta, texto) => { mkdirSync(dirname(join(dir, ruta)), { recursive: true }); writeFileSync(join(dir, ruta), texto); };
  g("init", "-q", "-b", "main");
  poner("base.txt", "base\n");
  g("add", "-A"); g("commit", "-q", "-m", "chore: base");
  g("tag", "-a", "v1.8", "-m", "v1.8");
  const shas = asuntos.map((a, i) => { poner(`c${i}.txt`, `${i}\n`); g("add", "-A"); g("commit", "-q", "-m", a); return g("rev-parse", "HEAD"); });
  const confirmar = (asunto, archivos) => { for (const [r, x] of Object.entries(archivos)) poner(r, x); g("add", "-A"); g("commit", "-q", "-m", asunto); return g("rev-parse", "HEAD"); };
  return { dir, g, shas, confirmar };
}

const LINEA = (sha, novedad, novedad_es) => `---\ncommit: ${sha}\nnovedad: ${novedad}\nnovedad_es: ${novedad_es}\n---\n`;
const feat = recibo("0601", { codigo: "SHA7", novedad: "You can now pin a card to the top of the board.", novedad_es: "Ahora puedes fijar una tarjeta arriba del tablero." });

test("the jump: something new raises the second number, only fixes the third, and nothing publishable proposes nothing", () => {
  const a = (...s) => s.map((asunto) => ({ asunto }));
  assert.equal(saltoDeCambios(a("fix(x): y", "feat(app): z", "docs: w")), "minor");
  assert.equal(saltoDeCambios(a("fix: y", "docs: w")), "parche");
  assert.equal(saltoDeCambios(a("docs: w", "chore: v", "test(x): u")), null);
  assert.equal(tipoDeAsunto("feat(app)!: z (#12)").rompe, true);
  assert.equal(saltoDeCambios(a("feat!: z")), "minor", "a breaking mark does not raise the major: 2.0 is reserved");
  assert.equal(tipoDeAsunto("feature: z"), null);
  assert.equal(tipoDeAsunto("fixed it"), null);
});

test("the proposal comes from the commits: feat ⇒ v1.9, only fix ⇒ v1.8.1, neither ⇒ nothing to publish", (t) => {
  const con = repo(t, ["fix(a): uno (#1)", "feat(b): dos (#2)"]);
  assert.equal(proximaVersion(con.dir), "v1.9");
  const solo = repo(t, ["fix(a): uno (#1)", "docs: tres"]);
  assert.equal(proximaVersion(solo.dir), "v1.8.1");
  const nada = repo(t, ["docs: tres", "chore: cuatro"]);
  assert.throws(() => proximaVersion(nada.dir), /sin-feat-ni-fix/);
});

test("a feat with no receipt or declared line blocks the notes and the audit, and the declared line covers it in English and Spanish", (t) => {
  const r = repo(t, ["feat(b): fija tarjetas (#2)", "fix(a): arregla algo (#3)"]);
  const [sFeat, sFix] = r.shas;
  r.confirmar("docs(receipts): recibo del feat", { "receipts/0601-fijar.md": feat.replace("SHA7", sFeat.slice(0, 7)) });
  // Only the feat is covered (by the receipt's code_sha): the fix is not.
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), new RegExp(`feat-o-fix-sin-nota:${sFix.slice(0, 7)}$`));
  const p = proponerVersion(r.dir, { fecha: FECHA });
  assert.deepEqual([p.version, p.notas, p.faltan], ["v1.9", null, [sFix.slice(0, 7)]]);
  // The fix's declared line, in English and Spanish, enters the notes.
  r.confirmar("docs(releases): línea del fix", { [`releases/lineas/${sFix.slice(0, 12)}.md`]: LINEA(sFix, "arreglo: Cards no longer jump when the board reloads.", "arreglo: Las tarjetas ya no saltan al recargar el tablero.") });
  const notas = prepararNotas(r.dir, { version: "v1.9", fecha: FECHA });
  assert.match(notas, /## Fixes\n\n- Cards no longer jump when the board reloads\. \(\[[0-9a-f]{7}\]\(\.\.\/releases\/lineas\/[0-9a-f]{12}\.md\)\)\n/);
  assert.match(notas, /## Notas en español\n\n### Lo nuevo\n\n- Ahora puedes fijar una tarjeta arriba del tablero\.\n\n### Arreglos\n\n- Las tarjetas ya no saltan al recargar el tablero\.\n/);
  // The app shows that Spanish, not one typed apart.
  const [v] = componerNovedades({ instalada: { version: null }, notas: [notas] }).versiones;
  assert.deepEqual(v.nuevos, ["Ahora puedes fijar una tarjeta arriba del tablero."]);
  assert.deepEqual(v.arreglos, ["Las tarjetas ya no saltan al recargar el tablero."]);
  // With the notes in the tree, the audit accepts them.
  r.confirmar("docs(releases): v1.9", { "releases/v1.9.md": notas });
  const a = auditarVersiones(r.dir, "v1.9");
  assert.deepEqual([a.ok, a.motivos], [true, []]);
});

/** A range with a feat covered by a receipt and a fix covered by a line, with its notes already in the tree. */
function conNotas(t) {
  const r = repo(t, ["feat(b): fija tarjetas (#2)", "fix(a): arregla algo (#3)"]);
  const [sFeat, sFix] = r.shas;
  r.confirmar("docs(receipts): recibo del feat", { "receipts/0601-fijar.md": feat.replace("SHA7", sFeat.slice(0, 7)) });
  const linea = `releases/lineas/${sFix.slice(0, 12)}.md`;
  r.confirmar("docs(releases): línea del fix", { [linea]: LINEA(sFix, "arreglo: Cards no longer jump when the board reloads.", "arreglo: Las tarjetas ya no saltan al recargar el tablero.") });
  const notas = prepararNotas(r.dir, { version: "v1.9", fecha: FECHA });
  r.confirmar("docs(releases): v1.9", { "releases/v1.9.md": notas });
  return { ...r, linea, sFeat, sFix };
}

test("sabotage: removing a fix's declared line turns the audit of finished notes red", (t) => {
  const r = conNotas(t);
  const antes = auditarVersiones(r.dir, "v1.9");
  assert.deepEqual([antes.ok, antes.motivos], [true, []]);
  r.g("rm", "-q", r.linea);
  r.g("commit", "-q", "-m", "docs(releases): quita la línea");
  const a = auditarVersiones(r.dir, "v1.9");
  assert.equal(a.ok, false);
  // Declared lines are read at the notes' `hasta`, so removing one later shows as stale notes, not as a missing line.
  assert.deepEqual(a.motivos, ["notas-desactualizadas"]);
});

/** Notes for the range up to the receipt commit, rendered by hand so they leave the fix uncovered: `prepararNotas` refuses to. */
function notasConFixSinCubrir(t, version) {
  const r = repo(t, ["feat(b): fija tarjetas (#2)", "fix(a): arregla algo (#3)"]);
  const recibos = [{ archivo: "0601-fijar.md", texto: feat.replace("SHA7", r.shas[0].slice(0, 7)) }];
  const hasta = r.confirmar("docs(receipts): recibo del feat", { "receipts/0601-fijar.md": recibos[0].texto });
  const notas = renderNotas({ version, desde: "v1.8", hasta, fecha: FECHA, recibos, declaradas: [] });
  r.confirmar(`docs(releases): ${version}`, { [`releases/${version}.md`]: notas });
  return r;
}

test("the audit turns red for notes that leave a fix with no receipt or declared line", (t) => {
  const r = notasConFixSinCubrir(t, "v1.9");
  const a = auditarVersiones(r.dir, "v1.9");
  assert.equal(a.ok, false);
  assert.deepEqual(a.motivos, [`feat-o-fix-sin-nota:${r.shas[1].slice(0, 7)}`]);
});

test("the audit turns red for notes whose number is outside the rule", (t) => {
  const r = notasConFixSinCubrir(t, "v1.8.1");
  r.confirmar("docs(releases): línea del fix", { [`releases/lineas/${r.shas[1].slice(0, 12)}.md`]: LINEA(r.shas[1], "arreglo: Cards no longer jump.", "arreglo: Las tarjetas ya no saltan.") });
  const a = auditarVersiones(r.dir, "v1.8.1");
  assert.equal(a.ok, false);
  assert.ok(a.motivos.includes("version-fuera-de-la-regla"), a.motivos.join());
});

test("sabotage: a receipt with a novelty but no Spanish breaks the notes instead of leaving them untranslated", (t) => {
  const r = repo(t, ["feat(b): fija tarjetas (#2)"]);
  r.confirmar("docs(receipts): recibo sin español", { "receipts/0601-fijar.md": recibo("0601", { codigo: r.shas[0].slice(0, 7), novedad: "You can now pin a card to the top of the board." }) });
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), /recibo-0601-novedad-es-ausente/);
  r.confirmar("docs(receipts): la clase del español no calza", { "receipts/0601-fijar.md": recibo("0601", { codigo: r.shas[0].slice(0, 7), novedad: "You can now pin a card to the top of the board.", novedad_es: "arreglo: Ahora puedes fijar una tarjeta." }) });
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), /recibo-0601-novedad-es-clase-distinta/);
});

test("sabotage: the number rule rejects a patch with a feat, a minor with only fixes and an unapproved major", (t) => {
  const conFeat = repo(t, ["feat(b): fija tarjetas (#2)"]);
  conFeat.confirmar("docs(receipts): r", { "receipts/0601-fijar.md": feat.replace("SHA7", conFeat.shas[0].slice(0, 7)) });
  assert.match(prepararNotas(conFeat.dir, { version: "v1.9", fecha: FECHA }), /^---\nversion: v1\.9\n/);
  assert.throws(() => prepararNotas(conFeat.dir, { version: "v1.8.1", fecha: FECHA }), /version-fuera-de-la-regla/);
  assert.match(prepararNotas(conFeat.dir, { version: "v2.0", fecha: FECHA }), /^---\nversion: v2\.0\n/);
  const soloFix = repo(t, ["fix(a): arregla algo (#3)"]);
  soloFix.confirmar("docs(releases): línea", { [`releases/lineas/${soloFix.shas[0].slice(0, 12)}.md`]: LINEA(soloFix.shas[0], "arreglo: Cards no longer jump.", "arreglo: Las tarjetas ya no saltan.") });
  assert.throws(() => prepararNotas(soloFix.dir, { version: "v1.9", fecha: FECHA }), /version-fuera-de-la-regla/);
  assert.match(prepararNotas(soloFix.dir, { version: "v1.8.1", fecha: FECHA }), /^---\nversion: v1\.8\.1\n/);
  assert.deepEqual([...MAYORES_APROBADAS], ["v2.0"], "2.0 is the one approved major; any other major stays reserved until it is added to MAYORES_APROBADAS in a pull request");
});

test("a malformed declared line, or one about a foreign commit, turns the audit red", (t) => {
  const r = repo(t, ["fix(a): arregla algo (#3)"]);
  r.confirmar("docs(releases): línea sin español", { [`releases/lineas/${r.shas[0].slice(0, 12)}.md`]: `---\ncommit: ${r.shas[0]}\nnovedad: arreglo: Cards no longer jump.\n---\n` });
  assert.ok(auditarVersiones(r.dir).motivos.includes("linea-invalida"));
  const ajena = repo(t, ["fix(a): arregla algo (#3)"]);
  ajena.confirmar("docs(releases): línea de otro", { [`releases/lineas/${"a".repeat(12)}.md`]: LINEA("a".repeat(40), "arreglo: Cards no longer jump.", "arreglo: Las tarjetas ya no saltan.") });
  assert.ok(auditarVersiones(ajena.dir).motivos.includes("linea-commit-ajeno"));
});

test("a declared line that breaks the notes contract is red in the audit, with or without a base, before notas refuses it", (t) => {
  const r = repo(t, ["fix(a): arregla algo (#3)"]);
  const [sha] = r.shas, archivo = `releases/lineas/${sha.slice(0, 12)}.md`;
  const larga = (largo) => `${"arreglo: Cards no longer jump".padEnd(largo - 1, " and stay put")}.`;
  assert.equal(larga(241).length, 241);
  const es = "arreglo: Las tarjetas ya no saltan.";
  for (const [novedad, novedad_es, motivo] of [
    [larga(240), es, null],
    [larga(241), es, "novedad-forma"],
    ["arreglo: Cards no longer jump twice in a row.", `arreglo: ${"Las tarjetas ya no saltan".padEnd(240, " ni se mueven")}.`, "novedad-es-forma"],
    ["arreglo: Cards no longer jump for more than a second.", "arreglo: Las tarjetas ya no saltan 3 veces.", "novedad-es-con-cifras"],
    ["arreglo: Cards no longer jump on `reload`.", es, "novedad-marcado"],
    ["arreglo: Cards no longer jump.", "Las tarjetas ya no saltan.", "novedad-es-clase-distinta"],
  ]) {
    r.confirmar("docs(releases): línea del fix", { [archivo]: LINEA(sha, novedad, novedad_es) });
    const esperado = motivo ? [`line-breaks-notes-contract:${sha.slice(0, 7)}:${motivo}`] : [];
    for (const opciones of [{}, { base: sha }]) {
      assert.deepEqual(auditarVersiones(r.dir, undefined, opciones).motivos.filter((m) => m.startsWith("line")), esperado, `${motivo ?? "a 240-character line"} ${JSON.stringify(opciones)}`);
    }
  }
});

test("the Spanish of a new version is not typed apart: notas-es.mjs has no entries after the last one before the rule", () => {
  assert.deepEqual(Object.keys(NOTAS_ES).filter(conCuenta), []);
});
