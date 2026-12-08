// tanda: rapida
// Intención: la suite y los falsadores pasan igual en una copia de trabajo cuya ruta tiene espacios
// (las copias de trabajo de Infinitary viven bajo «Application Support») que en CI, donde no los tiene.
//
// Dos mitades. (1) De conducta: el generador de PDF de fixtures y el reloj fijo funcionan DESDE una
// carpeta con espacio. (2) De sintaxis: nadie vuelve a las tres formas que rompían con espacio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { nodeOptionsConRelojFijo, RELOJ_FIJO } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function carpetaConEspacio() {
  const base = mkdtempSync(join(tmpdir(), "fc-espacio-"));
  const dir = join(base, "Application Support", "copia");
  mkdirSync(dir, { recursive: true });
  return { base, dir };
}

test("fixture-a-pdf escribe el PDF cuando se corre desde una ruta con espacio", () => {
  const { base, dir } = carpetaConEspacio();
  try {
    const cli = join(dir, "fixture-a-pdf.mjs");
    copyFileSync(join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), cli);
    const entrada = join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-aclaracion-cruza-pagina.xhtml");
    const salida = join(dir, "salida.pdf");
    execFileSync(process.execPath, [cli, entrada, salida]);
    assert.equal(existsSync(salida), true, "el guardia de arranque no reconoció su propia ruta");
    assert.equal(readFileSync(salida).subarray(0, 5).toString("latin1"), "%PDF-");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test("el reloj fijo se precarga por NODE_OPTIONS desde una ruta con espacio", () => {
  const { base, dir } = carpetaConEspacio();
  try {
    const reloj = join(dir, "reloj-fijo.mjs");
    copyFileSync(RELOJ_FIJO, reloj);
    const salida = execFileSync(process.execPath, ["-e", "console.log(new Date().toISOString())"], {
      env: { ...process.env, FC_RELOJ_FIJO: "2026-10-08T17:00:00Z", NODE_OPTIONS: nodeOptionsConRelojFijo("", reloj) },
      encoding: "utf8",
    });
    assert.equal(salida.trim(), "2026-10-08T17:00:00.000Z");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

function archivosJs(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "data") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) archivosJs(p, acc);
    else if (/\.(mjs|js)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

// Patrones armados por partes para que este archivo no se acuse a sí mismo.
const URL_PATHNAME = new RegExp("import\\.meta\\.url\\)\\" + ".pathname");
const IMPORT_SIN_URL = new RegExp("--import \\$" + "\\{(?!pathToFileURL)");
const GUARDIA_FILE = new RegExp("file:" + "//\\$\\{process\\.argv");

test("ningún archivo vuelve a las formas que rompen con espacio en la ruta", () => {
  const propio = fileURLToPath(import.meta.url);
  const culpables = [];
  for (const raiz of ["scripts", "tests", "ops"]) {
    const dir = join(RAIZ, raiz);
    if (!existsSync(dir)) continue;
    for (const f of archivosJs(dir)) {
      if (f === propio) continue;
      const t = readFileSync(f, "utf8");
      if (URL_PATHNAME.test(t)) culpables.push(`${relative(RAIZ, f)}: .pathname de import.meta.url deja %20 (usa fileURLToPath)`);
      if (IMPORT_SIN_URL.test(t)) culpables.push(`${relative(RAIZ, f)}: --import con ruta sin pasar por pathToFileURL (usa nodeOptionsConRelojFijo)`);
      if (GUARDIA_FILE.test(t)) culpables.push(`${relative(RAIZ, f)}: guardia de arranque con file:// y argv[1] (usa fileURLToPath)`);
    }
  }
  assert.deepEqual(culpables, []);
});
