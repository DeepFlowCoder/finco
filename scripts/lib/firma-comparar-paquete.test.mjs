// Intención: FINC-212, part firma-mas-estricta: «before signing, the draft's package must name HEAD and <version>-<short HEAD>,
// pass the code manifest check, and every manifest file must equal the same path in git archive HEAD restricted to
// instalador-lista.mjs, refusing with the first differing path». The package here is built from a real git repository of
// invented files with the project's own manifest writer; hdiutil (the mount) is the maintainer's Mac.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildManifest, MANIFEST_IN_PACKAGE } from "./app-code-manifest.mjs";
import { COPIAS_FUERA_DEL_CODIGO, compararPaquete, extraerDeGit } from "../../ops/dev/firma/comparar-paquete.mjs";
import { etiquetaAnterior, exigirRotacionDeLlaves } from "../../ops/dev/firma/firmar-version.mjs";

const base = mkdtempSync(join(tmpdir(), "firma-comparar-"));
after(() => rmSync(base, { recursive: true, force: true }));
const VERSION = "v7.1";

const ARCHIVOS = {
  "scripts/lib/uno.mjs": "export const uno = 1;\n",
  "scripts/lib/dos.mjs": "export const dos = 2;\n",
  "scripts/se\u00f1alar.mjs": "export const senal = 1;\n",
  "scripts/lib/dos.test.mjs": "// test: never in the package\n",
  "db/migrations/0001.sql": "-- invented\n",
  "ops/dev/solo-desarrollo.mjs": "// never in the package\n",
  "receipts/0001-a.md": "# receipt\n",
  "perfiles.json": "{}\n",
  ...Object.fromEntries(COPIAS_FUERA_DEL_CODIGO.map(([g]) => [g, `#!/bin/sh\n# invented ${g}\n`])),
  "taxonomy.json": "{}\n",
};
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } }).trim();

/** A repository of invented files at one commit, and a package built from it the way empaquetar.sh builds one. */
function escenario(nombre) {
  const repo = join(base, nombre, "repo");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  for (const [ruta, texto] of Object.entries(ARCHIVOS)) { mkdirSync(dirname(join(repo, ruta)), { recursive: true }); writeFileSync(join(repo, ruta), texto); }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "invented");
  const head = git(repo, "rev-parse", "HEAD"), corto = git(repo, "rev-parse", "--short=12", "HEAD");
  const app = join(base, nombre, "finco.app"), res = join(app, "Contents/Resources"), codigo = join(res, "codigo");
  const fuente = extraerDeGit(repo, head);
  mkdirSync(codigo, { recursive: true });
  for (const r of fuente.rutas) { mkdirSync(dirname(join(codigo, r)), { recursive: true }); cpSync(join(fuente.dir, r), join(codigo, r)); }
  writeFileSync(join(codigo, "perfiles.json"), "{}\n");
  for (const [g, enApp] of COPIAS_FUERA_DEL_CODIGO) { mkdirSync(dirname(join(app, enApp)), { recursive: true }); writeFileSync(join(app, enApp), ARCHIVOS[g]); }
  fuente.limpiar();
  const escribirManifiesto = (tag = VERSION) => writeFileSync(join(res, MANIFEST_IN_PACKAGE), JSON.stringify(buildManifest({ codeDir: codigo, commit: head, tag })));
  writeFileSync(join(res, "commit"), `${head}\n`);
  writeFileSync(join(res, "version"), `${VERSION}-${corto}\n`);
  escribirManifiesto();
  return { repo, head, app, res, codigo, escribirManifiesto };
}
function comparar(e, extra = {}) {
  const g = extraerDeGit(e.repo, e.head);
  try { return compararPaquete({ app: e.app, head: e.head, version: VERSION, git: g, ...extra }); } finally { g.limpiar(); }
}
const rechaza = (e, motivo, ruta) => assert.throws(() => comparar(e), (x) => x.motivo === motivo && x.ruta === (ruta ?? null), `${motivo} ${ruta ?? ""}`);

test("a package built from HEAD passes whatever length its abbreviated commit has, and the git side lists only what the installer lists", () => {
  const e = escenario("ok");
  assert.doesNotThrow(() => comparar(e));
  writeFileSync(join(e.res, "version"), `${VERSION}-${e.head.slice(0, 9)}\n`);
  assert.doesNotThrow(() => comparar(e));
  const g = extraerDeGit(e.repo, e.head);
  assert.deepEqual(g.rutas, ["db/migrations/0001.sql", "scripts/lib/dos.mjs", "scripts/lib/uno.mjs", "scripts/se\u00f1alar.mjs", "taxonomy.json"]);
  g.limpiar();
});

test("a package that names another commit or another version refuses", () => {
  const e = escenario("nombres");
  writeFileSync(join(e.res, "commit"), `${"0".repeat(40)}\n`);
  rechaza(e, "commit-distinto");
  writeFileSync(join(e.res, "commit"), `${e.head}\n`);
  writeFileSync(join(e.res, "version"), `v7.2-${e.head.slice(0, 7)}\n`);
  rechaza(e, "version-distinta");
  writeFileSync(join(e.res, "version"), "no es una versión\n");
  rechaza(e, "identidad-ilegible");
});

test("a package whose code does not match its own manifest refuses with the manifest's reason", () => {
  const e = escenario("manifiesto");
  writeFileSync(join(e.codigo, "scripts/lib/uno.mjs"), "export const uno = 99;\n");
  assert.throws(() => comparar(e), (x) => x.motivo === "manifiesto-no-sostiene-file-differs" && x.ruta === null);
  e.escribirManifiesto(null);
  assert.throws(() => comparar(e), (x) => x.motivo === "manifiesto-no-sostiene-untagged-build");
  rmSync(join(e.res, MANIFEST_IN_PACKAGE));
  rechaza(e, "manifiesto-ausente");
});

test("code edited together with its manifest differs from git: the first differing path is named", () => {
  const e = escenario("editado");
  writeFileSync(join(e.codigo, "scripts/lib/uno.mjs"), "export const uno = 99;\n");
  writeFileSync(join(e.codigo, "db/migrations/0001.sql"), "-- changed\n");
  e.escribirManifiesto();
  rechaza(e, "contenido-distinto", "db/migrations/0001.sql");
});

test("a file the package adds, or one it drops, refuses by path even when the manifest describes the package", () => {
  const e = escenario("lista");
  writeFileSync(join(e.codigo, "scripts/lib/tres.mjs"), "export const tres = 3;\n");
  e.escribirManifiesto();
  rechaza(e, "sobra-en-el-paquete", "scripts/lib/tres.mjs");
  rmSync(join(e.codigo, "scripts/lib/tres.mjs"));
  rmSync(join(e.codigo, "scripts/lib/dos.mjs"));
  e.escribirManifiesto();
  rechaza(e, "falta-en-el-paquete", "scripts/lib/dos.mjs");
});

test("a launcher or program copied from git outside the code folder is compared too, by its path in the package", () => {
  const e = escenario("copias");
  writeFileSync(join(e.app, "Contents/Resources/programas/servidor"), "#!/bin/sh\n# edited\n");
  rechaza(e, "contenido-distinto", "Contents/Resources/programas/servidor");
  writeFileSync(join(e.app, "Contents/Resources/programas/servidor"), ARCHIVOS["instalador/servidor.sh"]);
  rmSync(join(e.app, "Contents/Resources/bin/tailscale"));
  rechaza(e, "falta-en-el-paquete", "Contents/Resources/bin/tailscale");
});

// Intent: review FINC-244: a launcher empaquetar.sh starts copying from instalador/ must not go uncompared. The pairs are read from the script.
const pares = (lista) => lista.map(([g, a]) => `${g} -> ${a}`).sort();
function copiasDeEmpaquetar(texto) {
  const salida = [];
  for (const l of texto.split("\n")) {
    let m = /^\s*cp ((?:instalador\/\S+ )+)"\$RES\/(\S*)"/.exec(l);
    if (m) for (const g of m[1].trim().split(" ")) salida.push([g, `Contents/Resources/${m[2]}${m[2] === "" || m[2].endsWith("/") ? g.split("/").pop() : ""}`]);
    m = /for p in ([a-z -]+); do cp "instalador\/\$p\.sh" "\$RES\/programas\/\$p"/.exec(l);
    if (m) for (const p of m[1].trim().split(" ")) salida.push([`instalador/${p}.sh`, `Contents/Resources/programas/${p}`]);
    if (!m && /instalador\//.test(l) && !/^\s*#/.test(l) && !l.includes("LEEME.md") && !salida.some(([g]) => l.includes(g))) throw new Error(`a line that names instalador/ in a form this reader does not know: ${l.trim()}`);
  }
  return salida;
}

// Intent: a real macOS run of the comparison refused a good package because git names scripts/señalar.mjs composed and the package's manifest named it decomposed.
test("a path spelled decomposed in the package and composed in git is the same path, and an edit under it is still found", () => {
  const e = escenario("nfd");
  const compuesto = join(e.codigo, "scripts/se\u00f1alar.mjs"), descompuesto = join(e.codigo, "scripts/sen\u0303alar.mjs");
  const bytes = readFileSync(compuesto);
  rmSync(compuesto);
  writeFileSync(descompuesto, bytes);
  e.escribirManifiesto();
  assert.ok(Object.keys(JSON.parse(readFileSync(join(e.res, MANIFEST_IN_PACKAGE), "utf8")).files).includes("scripts/sen\u0303alar.mjs"), "the fixture's manifest holds the decomposed name");
  assert.doesNotThrow(() => comparar(e));
  writeFileSync(descompuesto, "export const senal = 2;\n");
  e.escribirManifiesto();
  rechaza(e, "contenido-distinto", "scripts/se\u00f1alar.mjs");
});

// Intent: matching by composed spelling must not let two names that share one spelling hide each other (review of 3493e1d).
test("two paths that share a composed spelling on either side refuse", () => {
  const e = escenario("repetidos");
  const g = extraerDeGit(e.repo, e.head);
  try {
    const a = { app: e.app, head: e.head, version: VERSION };
    assert.throws(() => compararPaquete({ ...a, git: { ...g, rutas: [...g.rutas, "scripts/sen\u0303alar.mjs"] } }), (x) => x.motivo === "nombres-repetidos" && x.ruta === "scripts/se\u00f1alar.mjs");
  } finally { g.limpiar(); }
  const compuesto = join(e.codigo, "scripts/se\u00f1alar.mjs");
  writeFileSync(join(e.codigo, "scripts/sen\u0303alar.mjs"), readFileSync(compuesto));
  // A normalization-insensitive volume (a Mac's APFS) keeps one file for both spellings; only the git half above proves the refusal there.
  const quedan = readdirSync(join(e.codigo, "scripts")).filter((n) => n.normalize("NFC") === "se\u00f1alar.mjs").length;
  if (quedan !== 2) return;
  e.escribirManifiesto();
  rechaza(e, "nombres-repetidos", "scripts/se\u00f1alar.mjs");
});

test("COPIAS_FUERA_DEL_CODIGO lists exactly the files empaquetar.sh copies from instalador/ into the app", () => {
  const texto = readFileSync(new URL("../../ops/dev/empaquetar.sh", import.meta.url), "utf8");
  assert.deepEqual(pares(COPIAS_FUERA_DEL_CODIGO), pares(copiasDeEmpaquetar(texto)));
  const nueva = `${texto}\ncp instalador/nuevo.sh "$RES/bin/nuevo"\n`;
  assert.notDeepEqual(pares(COPIAS_FUERA_DEL_CODIGO), pares(copiasDeEmpaquetar(nueva)), "a copy the list lacks is seen");
  assert.throws(() => copiasDeEmpaquetar(`${texto}\ncp -p instalador/otro.sh "$CONT/Resources/otro"\n`), /does not know/);
});

test("etiquetaAnterior picks the newest release tag below the version, numerically", () => {
  assert.equal(etiquetaAnterior(["v1.9", "v1.10", "v1.8", "v1.11", "nota", "v2"], "v1.11"), "v1.10");
  assert.equal(etiquetaAnterior(["v1.9"], "v1.9"), null);
});

test("signing with the recovery key needs the keys file to differ from the previous release's", () => {
  const archivos = { "v1.9": '{"formato":1,"llaves":[]}', HEAD: '{"formato":1,"llaves":[]}' };
  const fake = (nuevo) => (...a) => a[0] === "tag" ? "v1.8\nv1.9\n" : a[0] === "show" ? (a[1].startsWith("v1.9:") ? archivos["v1.9"] : nuevo) : "";
  assert.throws(() => exigirRotacionDeLlaves({ repo: "x", head: "HEAD", version: "v1.10", git: fake(archivos.HEAD) }), { codigo: "version-recuperacion-sin-rotacion" });
  assert.doesNotThrow(() => exigirRotacionDeLlaves({ repo: "x", head: "HEAD", version: "v1.10", git: fake('{"formato":1,"llaves":[],"revocadas":["' + "a".repeat(64) + '"]}') }));
  assert.throws(() => exigirRotacionDeLlaves({ repo: "x", head: "HEAD", version: "v1.0", git: (...a) => { if (a[0] === "tag") return ""; throw new Error("no such tag"); } }), { codigo: "version-recuperacion-sin-rotacion" });
});
