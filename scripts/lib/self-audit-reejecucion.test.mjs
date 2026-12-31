// Recibo 0483: self-audit re-ejecuta las pruebas de las subcarpetas de `scripts/lib` y de
// `scripts/`, y un `node --test` con varios archivos los corre TODOS. Corre el CLI real, con
// re-ejecución, en una copia de `scripts/` sin data; las pruebas citadas son de la copia.
// Recibo 0484: una prueba que se borró a propósito (`pruebas-retiradas.mjs`) no pone rojo.
//
// Correr: node --test scripts/lib/self-audit-reejecucion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const PASA = 'import { test } from "node:test";\ntest("pasa", () => {});\n';
const FALLA = 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("falla", () => assert.equal(1, 2));\n';

function escribir(dir, ruta, texto) {
  mkdirSync(dirname(join(dir, ruta)), { recursive: true });
  writeFileSync(join(dir, ruta), texto);
}

function recibo(numero, comando) {
  return `---\nreceipt: ${numero}\nclauses: [SPEC-finanzas§self-audit]\ncode_sha: abc1234\nverifier: code\n---\n\n## green\n\n- \`${comando} => exit 0\`\n`;
}

/** Corre el CLI con re-ejecución sobre una copia de `scripts/` con estos archivos agregados. */
function selfAuditSobre(t, archivos, banderas = [], { entorno = {}, launchctl = "#!/bin/sh\nexit 1\n" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fc-self-audit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["scripts", "onboarding"]) cpSync(join(ROOT, sub), join(dir, sub), { recursive: true });
  for (const [ruta, texto] of Object.entries(archivos)) escribir(dir, ruta, texto);
  // launchctl de mentira: el veredicto del canary cargado no depende de la Mac que corre la prueba.
  escribir(dir, "stub/launchctl", launchctl);
  chmodSync(join(dir, "stub/launchctl"), 0o755);
  const r = spawnSync(process.execPath, [join(dir, "scripts/self-audit.mjs"), ...banderas], {
    encoding: "utf8",
    env: { ...process.env, ...entorno, PATH: `${join(dir, "stub")}:${process.env.PATH}` },
  });
  return { ...r, dir };
}

test("self-audit corre las pruebas de subcarpetas y de scripts/, y todos los archivos de un comando", (t) => {
  const r = selfAuditSobre(t, {
    "scripts/lib/asesor/recibo-pasa.test.mjs": PASA,
    "scripts/recibo-pasa.test.mjs": PASA,
    "scripts/lib/recibo-pasa.test.mjs": PASA,
    "scripts/lib/recibo-falla.test.mjs": FALLA,
    "receipts/9001-subcarpeta-y-raiz.md":
      recibo("9001", "node --test scripts/lib/asesor/recibo-pasa.test.mjs scripts/recibo-pasa.test.mjs"),
    "receipts/9002-el-segundo-falla.md":
      recibo("9002", "node --test scripts/lib/recibo-pasa.test.mjs scripts/lib/recibo-falla.test.mjs"),
  });

  // 9001 sólo se re-ejecuta si las DOS rutas valen; 9002 sólo sale rojo si corrió el segundo archivo.
  assert.match(r.stdout, /^ {2}9001: válido — verde=1 omitido=0$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9002: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
});

// Recibo 0484: `huecos-app.test.mjs` la borró el recibo 0322 y está en `pruebas-retiradas.mjs`;
// `recibo-borrada.test.mjs` nunca existió, como una prueba que se perdió sin que nadie lo decidiera.
test("una prueba retirada a propósito no pone rojo; una existente que falla, o una que falta sin retirarse, sí", (t) => {
  const r = selfAuditSobre(t, {
    "scripts/lib/recibo-pasa.test.mjs": PASA,
    "scripts/lib/recibo-falla.test.mjs": FALLA,
    "receipts/9003-solo-retirada.md": recibo("9003", "node --test scripts/lib/huecos-app.test.mjs"),
    "receipts/9004-retirada-y-una-que-pasa.md":
      recibo("9004", "node --test scripts/lib/huecos-app.test.mjs scripts/lib/recibo-pasa.test.mjs"),
    "receipts/9005-retirada-y-una-que-falla.md":
      recibo("9005", "node --test scripts/lib/huecos-app.test.mjs scripts/lib/recibo-falla.test.mjs"),
    "receipts/9006-falta-sin-retirarse.md": recibo("9006", "node --test scripts/lib/recibo-borrada.test.mjs"),
  });

  assert.match(r.stdout, /^ {2}9003: válido — verde=0 omitido=0 retirada=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9004: válido — verde=0 omitido=0 retirada=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9005: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9006: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
  assert.match(r.stdout, /^self-audit: re-ejecución green → 0 verde, 2 rojo, 0 omitido \(forma-solo\), 2 con una prueba retirada /m, r.stdout);
  assert.deepEqual(bajoElRecibo(r.stdout, "9003"), []);
  assert.deepEqual(bajoElRecibo(r.stdout, "9004"), []);
  assert.deepEqual(bajoElRecibo(r.stdout, "9005"),
    ["    red: node --test scripts/lib/huecos-app.test.mjs scripts/lib/recibo-falla.test.mjs (exit 1)"]);
});

// Recibo 0485: un comando idéntico que citan varios recibos se corre una sola vez y su exit vale
// para cada uno. Cada script anota una línea por corrida en `<nombre>.corridas`, junto a sí mismo.
const anotaYSale = (nombre, codigo) =>
  `import { appendFileSync } from "node:fs";\nappendFileSync(new URL("./${nombre}.corridas", import.meta.url), "x\\n");\nprocess.exitCode = ${codigo};\n`;
const corridas = (r, ruta) => readFileSync(join(r.dir, ruta), "utf8").split("\n").filter(Boolean).length;

test("un `node --test` que citan varios recibos corre una vez; su exit vale para cada recibo", (t) => {
  const r = selfAuditSobre(t, {
    "scripts/lib/recibo-una-vez.test.mjs": anotaYSale("recibo-una-vez", 0),
    "scripts/lib/recibo-falla-una-vez.test.mjs": anotaYSale("recibo-falla-una-vez", 1),
    "receipts/9007-cita-la-que-pasa.md": recibo("9007", "node --test scripts/lib/recibo-una-vez.test.mjs"),
    "receipts/9008-cita-la-misma.md": recibo("9008", "node --test scripts/lib/recibo-una-vez.test.mjs"),
    // Sin la retirada se ejecuta lo mismo que en 9007: la llave es lo que corre, no el texto.
    "receipts/9009-la-misma-y-una-retirada.md":
      recibo("9009", "node --test scripts/lib/huecos-app.test.mjs scripts/lib/recibo-una-vez.test.mjs"),
    "receipts/9010-cita-la-que-falla.md": recibo("9010", "node --test scripts/lib/recibo-falla-una-vez.test.mjs"),
    "receipts/9011-cita-la-que-falla-otra-vez.md": recibo("9011", "node --test scripts/lib/recibo-falla-una-vez.test.mjs"),
  });

  assert.equal(corridas(r, "scripts/lib/recibo-una-vez.corridas"), 1, r.stdout);
  assert.equal(corridas(r, "scripts/lib/recibo-falla-una-vez.corridas"), 1, r.stdout);
  assert.match(r.stdout, /^ {2}9007: válido — verde=1 omitido=0$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9008: válido — verde=1 omitido=0$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9009: válido — verde=0 omitido=0 retirada=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9010: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9011: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
});

// El gate de la copia se cambia por uno que anota y sale con 1, como ante un archivo con un dato.
test("el gate sobre un mismo archivo corre una vez, y cada recibo lo juzga contra su propio exit esperado", (t) => {
  const r = selfAuditSobre(t, {
    "scripts/privacy-gate.mjs": anotaYSale("privacy-gate", 1),
    "scripts/lib/recibo-pasa.test.mjs": PASA,
    "receipts/9012-espera-exit-1.md":
      recibo("9012", "node scripts/privacy-gate.mjs scripts/lib/recibo-pasa.test.mjs").replace("exit 0", "exit 1"),
    "receipts/9013-espera-exit-0.md": recibo("9013", "node scripts/privacy-gate.mjs scripts/lib/recibo-pasa.test.mjs"),
  });

  assert.equal(corridas(r, "scripts/privacy-gate.corridas"), 1, r.stdout);
  assert.match(r.stdout, /^ {2}9012: válido — verde=1 omitido=0$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9013: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
});

// Node 26 hands the parent's `--test-concurrency` to each test file's process in its `execArgv`, so this
// test passes only when the re-run carried the flag.
const PASA_DE_A_UNO =
  'import { test } from "node:test";\nimport assert from "node:assert/strict";\n' +
  'test("de a uno", () => assert.ok(process.execArgv.includes("--test-concurrency=1"), process.execArgv.join(" ")));\n';

test("a `node --test` with --test-concurrency re-runs with the flag; any other flag leaves it shape-only", (t) => {
  const r = selfAuditSobre(t, {
    "scripts/lib/recibo-de-a-uno.test.mjs": PASA_DE_A_UNO,
    "scripts/lib/recibo-falla.test.mjs": FALLA,
    "scripts/lib/recibo-no-corre.test.mjs": anotaYSale("recibo-no-corre", 0),
    "receipts/9014-concurrencia-con-igual.md":
      recibo("9014", "node --test --test-concurrency=1 scripts/lib/recibo-de-a-uno.test.mjs"),
    "receipts/9015-concurrencia-con-espacio.md":
      recibo("9015", "node --test --test-concurrency 1 scripts/lib/recibo-de-a-uno.test.mjs"),
    "receipts/9016-concurrencia-y-una-que-falla.md":
      recibo("9016", "node --test --test-concurrency=1 scripts/lib/recibo-de-a-uno.test.mjs scripts/lib/recibo-falla.test.mjs"),
    "receipts/9017-patron-de-nombre.md":
      recibo("9017", "node --test --test-name-pattern pasa scripts/lib/recibo-no-corre.test.mjs"),
    "receipts/9018-bandera-fuera-de-la-lista.md": recibo("9018", "node --test --watch scripts/lib/recibo-no-corre.test.mjs"),
    "receipts/9019-concurrencia-sin-numero.md":
      recibo("9019", "node --test --test-concurrency=uno scripts/lib/recibo-no-corre.test.mjs"),
  });

  assert.match(r.stdout, /^ {2}9014: válido — verde=1 omitido=0$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9015: válido — verde=1 omitido=0$/m, r.stdout);
  // Red only if the second file ran too.
  assert.match(r.stdout, /^ {2}9016: válido — verde=0 omitido=0 FALLA=1$/m, r.stdout);
  assert.deepEqual(bajoElRecibo(r.stdout, "9016"),
    ["    red: node --test --test-concurrency=1 scripts/lib/recibo-de-a-uno.test.mjs scripts/lib/recibo-falla.test.mjs (exit 1)"]);
  assert.match(r.stdout, /^ {2}9017: válido — verde=0 omitido=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9018: válido — verde=0 omitido=1$/m, r.stdout);
  assert.match(r.stdout, /^ {2}9019: válido — verde=0 omitido=1$/m, r.stdout);
  assert.equal(existsSync(join(r.dir, "scripts/lib/recibo-no-corre.corridas")), false, r.stdout);
});

function bajoElRecibo(stdout, recibo) {
  const lineas = stdout.split("\n");
  const desde = lineas.findIndex((l) => l.startsWith(`  ${recibo}: `));
  assert.notEqual(desde, -1, stdout);
  const bajo = [];
  for (let i = desde + 1; lineas[i].startsWith("    "); i++) bajo.push(lineas[i]);
  return bajo;
}

const FALLA_CON_SALIDA = 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("falla", () => assert.equal("output-that-stays-out", "x"));\n';

// A red command is named under its receipt, so the canary issue says what to run again. The launchd
// job runs with --quiet, which lists only the receipts in trouble, so the name must show there too.
// The failing test's assertion message is what its output would carry: it never reaches the report.
for (const banderas of [[], ["--quiet"]]) {
  test(`each red command is named under its receipt as the receipt cites it, with why it is red (${banderas.join(" ") || "full report"})`, (t) => {
    const r = selfAuditSobre(t, {
      "scripts/lib/recibo-pasa.test.mjs": PASA,
      "scripts/lib/recibo-falla.test.mjs": FALLA_CON_SALIDA,
      "receipts/9020-una-falla.md": recibo("9020", "node --test scripts/lib/recibo-falla.test.mjs"),
      "receipts/9021-dos-una-falla.md": recibo("9021", "node --test scripts/lib/recibo-pasa.test.mjs  scripts/lib/recibo-falla.test.mjs"),
      "receipts/9022-falta.md": recibo("9022", "node --test scripts/lib/recibo-borrada.test.mjs"),
      "receipts/9023-gate-espera-1.md":
        recibo("9023", "node scripts/privacy-gate.mjs scripts/lib/recibo-pasa.test.mjs").replace("exit 0", "exit 1"),
      "receipts/9024-pasa.md": recibo("9024", "node --test scripts/lib/recibo-pasa.test.mjs"),
    }, banderas);

    assert.deepEqual(bajoElRecibo(r.stdout, "9020"), ["    red: node --test scripts/lib/recibo-falla.test.mjs (exit 1)"]);
    assert.deepEqual(bajoElRecibo(r.stdout, "9021"),
      ["    red: node --test scripts/lib/recibo-pasa.test.mjs scripts/lib/recibo-falla.test.mjs (exit 1)"]);
    assert.deepEqual(bajoElRecibo(r.stdout, "9022"),
      ["    red: node --test scripts/lib/recibo-borrada.test.mjs (no test file matches scripts/lib/recibo-borrada.test.mjs)"]);
    assert.deepEqual(bajoElRecibo(r.stdout, "9023"),
      ["    red: node scripts/privacy-gate.mjs scripts/lib/recibo-pasa.test.mjs (exit 0, the receipt expects exit 1)"]);
    if (banderas.length === 0) assert.deepEqual(bajoElRecibo(r.stdout, "9024"), []);
    else assert.doesNotMatch(r.stdout, /^ {2}9024: /m);
    assert.doesNotMatch(r.stdout + r.stderr, /output-that-stays-out/);
    assert.equal(r.status, 1, r.stdout);
  });
}

test("a canary whose installation cannot be identified says so and never asks launchd about an invented label", (t) => {
  const aislada = mkdtempSync(join(tmpdir(), "fc-lista-rota-"));
  t.after(() => rmSync(aislada, { recursive: true, force: true }));
  const lista = join(aislada, "instalaciones.json");
  writeFileSync(lista, "{no es json", { mode: 0o600 });
  const llamadas = join(aislada, "launchctl.log");
  const r = selfAuditSobre(t, { "receipts/9003-sin-instalacion.md": recibo("9003", "node --test scripts/lib/recibo-pasa.test.mjs"), "scripts/lib/recibo-pasa.test.mjs": PASA },
    ["--no-reexec"], { entorno: { FC_LISTA_INSTALACIONES: lista }, launchctl: `#!/bin/sh\necho "$*" >> '${llamadas}'\nexit 0\n` });
  assert.match(r.stdout, /ALARMA \[instalacion-sin-identificar/, r.stdout);
  assert.equal(existsSync(llamadas), false, "launchd was not asked about a label nobody owns");
});
