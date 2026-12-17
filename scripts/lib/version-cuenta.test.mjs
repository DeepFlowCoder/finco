// tanda: lenta
// Intención (FINC-49, parte publicacion): la regla de números y las notas que dan cuenta de cada feat y fix del
// rango, con el español escrito junto al inglés. Repos sintéticos y recibos inventados; sin red ni datos.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { auditarVersiones, prepararNotas, proponerVersion, versionPropuesta } from "./version-disco.mjs";
import { notasEnEspanol, componerNovedades } from "./novedades.mjs";
import { saltoDeCambios, tipoDeAsunto, conCuenta, MAYORES_APROBADAS } from "./version.mjs";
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

test("el salto: algo nuevo sube el segundo número, sólo arreglos el tercero, y nada publicable no propone", () => {
  const a = (...s) => s.map((asunto) => ({ asunto }));
  assert.equal(saltoDeCambios(a("fix(x): y", "feat(app): z", "docs: w")), "minor");
  assert.equal(saltoDeCambios(a("fix: y", "docs: w")), "parche");
  assert.equal(saltoDeCambios(a("docs: w", "chore: v", "test(x): u")), null);
  assert.equal(tipoDeAsunto("feat(app)!: z (#12)").rompe, true);
  assert.equal(saltoDeCambios(a("feat!: z")), "minor", "una marca de ruptura no sube el mayor: el 2.0 está reservado");
  assert.equal(tipoDeAsunto("feature: z"), null);
  assert.equal(tipoDeAsunto("fixed it"), null);
});

test("la propuesta sale de los commits: feat ⇒ v1.9, sólo fix ⇒ v1.8.1, sin ninguno ⇒ nada que publicar", (t) => {
  const con = repo(t, ["fix(a): uno (#1)", "feat(b): dos (#2)"]);
  assert.equal(versionPropuesta(con.dir).version, "v1.9");
  const solo = repo(t, ["fix(a): uno (#1)", "docs: tres"]);
  assert.equal(versionPropuesta(solo.dir).version, "v1.8.1");
  const nada = repo(t, ["docs: tres", "chore: cuatro"]);
  assert.throws(() => versionPropuesta(nada.dir), /sin-feat-ni-fix/);
});

test("un feat sin recibo ni línea declarada bloquea las notas y la auditoría, y la línea declarada lo cubre en inglés y español", (t) => {
  const r = repo(t, ["feat(b): fija tarjetas (#2)", "fix(a): arregla algo (#3)"]);
  const [sFeat, sFix] = r.shas;
  r.confirmar("docs(receipts): recibo del feat", { "receipts/0601-fijar.md": feat.replace("SHA7", sFeat.slice(0, 7)) });
  // Sólo el feat está cubierto (por el code_sha del recibo): el fix no.
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), new RegExp(`feat-o-fix-sin-nota:${sFix.slice(0, 7)}$`));
  const p = proponerVersion(r.dir, { fecha: FECHA });
  assert.deepEqual([p.version, p.notas, p.faltan], ["v1.9", null, [sFix.slice(0, 7)]]);
  // La línea declarada del fix, en inglés y en español, entra a las notas.
  r.confirmar("docs(releases): línea del fix", { [`releases/lineas/${sFix.slice(0, 12)}.md`]: LINEA(sFix, "arreglo: Cards no longer jump when the board reloads.", "arreglo: Las tarjetas ya no saltan al recargar el tablero.") });
  const notas = prepararNotas(r.dir, { version: "v1.9", fecha: FECHA });
  assert.match(notas, /## Fixes\n\n- Cards no longer jump when the board reloads\. \(\[[0-9a-f]{7}\]\(\.\.\/releases\/lineas\/[0-9a-f]{12}\.md\)\)\n/);
  assert.match(notas, /## Notas en español\n\n### Lo nuevo\n\n- Ahora puedes fijar una tarjeta arriba del tablero\.\n\n### Arreglos\n\n- Las tarjetas ya no saltan al recargar el tablero\.\n/);
  const es = notasEnEspanol(notas);
  assert.deepEqual(es, { nuevos: ["Ahora puedes fijar una tarjeta arriba del tablero."], arreglos: ["Las tarjetas ya no saltan al recargar el tablero."] });
  // La app muestra ese español, no uno tecleado aparte.
  const [v] = componerNovedades({ instalada: { version: null }, notas: [notas] }).versiones;
  assert.deepEqual([v.nuevos, v.arreglos], [es.nuevos, es.arreglos]);
  // Con las notas en el árbol, la auditoría las acepta.
  r.confirmar("docs(releases): v1.9", { "releases/v1.9.md": notas });
  const a = auditarVersiones(r.dir, "v1.9");
  assert.deepEqual([a.ok, a.motivos], [true, []]);
});

/** Un rango con un feat cubierto por recibo y un fix cubierto por línea, con sus notas ya en el árbol. */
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

test("sabotaje: quitar la línea declarada de un fix deja la auditoría de notas ya hechas en rojo", (t) => {
  const r = conNotas(t);
  const antes = auditarVersiones(r.dir, "v1.9");
  assert.deepEqual([antes.ok, antes.motivos], [true, []]);
  r.g("rm", "-q", r.linea);
  r.g("commit", "-q", "-m", "docs(releases): quita la línea");
  const a = auditarVersiones(r.dir, "v1.9");
  assert.equal(a.ok, false);
  assert.ok(a.motivos.some((m) => m === `feat-o-fix-sin-nota:${r.sFix.slice(0, 7)}`) || a.motivos.includes("notas-desactualizadas"), a.motivos.join());
});

test("sabotaje: un recibo con novedad pero sin su español rompe las notas, no las deja sin traducción", (t) => {
  const r = repo(t, ["feat(b): fija tarjetas (#2)"]);
  r.confirmar("docs(receipts): recibo sin español", { "receipts/0601-fijar.md": recibo("0601", { codigo: r.shas[0].slice(0, 7), novedad: "You can now pin a card to the top of the board." }) });
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), /recibo-0601-novedad-es-ausente/);
  r.confirmar("docs(receipts): la clase del español no calza", { "receipts/0601-fijar.md": recibo("0601", { codigo: r.shas[0].slice(0, 7), novedad: "You can now pin a card to the top of the board.", novedad_es: "arreglo: Ahora puedes fijar una tarjeta." }) });
  assert.throws(() => prepararNotas(r.dir, { version: "v1.9", fecha: FECHA }), /recibo-0601-novedad-es-clase-distinta/);
});

test("sabotaje: la regla de números rechaza un parche con un feat, un minor con sólo fixes y un mayor sin aprobar", (t) => {
  const conFeat = repo(t, ["feat(b): fija tarjetas (#2)"]);
  conFeat.confirmar("docs(receipts): r", { "receipts/0601-fijar.md": feat.replace("SHA7", conFeat.shas[0].slice(0, 7)) });
  assert.match(prepararNotas(conFeat.dir, { version: "v1.9", fecha: FECHA }), /^---\nversion: v1\.9\n/);
  assert.throws(() => prepararNotas(conFeat.dir, { version: "v1.8.1", fecha: FECHA }), /version-fuera-de-la-regla/);
  assert.throws(() => prepararNotas(conFeat.dir, { version: "v2.0", fecha: FECHA }), /version-mayor-reservada/);
  const soloFix = repo(t, ["fix(a): arregla algo (#3)"]);
  soloFix.confirmar("docs(releases): línea", { [`releases/lineas/${soloFix.shas[0].slice(0, 12)}.md`]: LINEA(soloFix.shas[0], "arreglo: Cards no longer jump.", "arreglo: Las tarjetas ya no saltan.") });
  assert.throws(() => prepararNotas(soloFix.dir, { version: "v1.9", fecha: FECHA }), /version-fuera-de-la-regla/);
  assert.match(prepararNotas(soloFix.dir, { version: "v1.8.1", fecha: FECHA }), /^---\nversion: v1\.8\.1\n/);
  assert.equal(MAYORES_APROBADAS.size, 0, "el 2.0 sigue reservado: se aprueba editando MAYORES_APROBADAS en un pull request");
});

test("una línea declarada mal formada o de un commit ajeno deja la auditoría en rojo", (t) => {
  const r = repo(t, ["fix(a): arregla algo (#3)"]);
  r.confirmar("docs(releases): línea sin español", { [`releases/lineas/${r.shas[0].slice(0, 12)}.md`]: `---\ncommit: ${r.shas[0]}\nnovedad: arreglo: Cards no longer jump.\n---\n` });
  assert.ok(auditarVersiones(r.dir).motivos.includes("linea-invalida"));
  const ajena = repo(t, ["fix(a): arregla algo (#3)"]);
  ajena.confirmar("docs(releases): línea de otro", { [`releases/lineas/${"a".repeat(12)}.md`]: LINEA("a".repeat(40), "arreglo: Cards no longer jump.", "arreglo: Las tarjetas ya no saltan.") });
  assert.ok(auditarVersiones(ajena.dir).motivos.includes("linea-commit-ajeno"));
});

test("el español de una versión nueva no se teclea aparte: notas-es.mjs no tiene entradas después de la última anterior a la regla", () => {
  assert.deepEqual(Object.keys(NOTAS_ES).filter(conCuenta), []);
});
