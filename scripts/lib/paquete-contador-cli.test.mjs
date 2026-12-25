// Intent: the window saves the accountant's package by running `node scripts/datos.mjs contador` (FC-Entry 100). The
// program builds and saves it with the network denied (finco never sends it), the privacy gate finds nothing in the
// two files it holds, and a request it cannot honour is refused before anything is written. Invented household only
// (`tests/herramientas/hogar-contador.mjs`), in a copy of finco's tree.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirZip } from "./datos-zip.mjs";
import { hogarContador } from "../../tests/herramientas/hogar-contador.mjs";

const AQUI = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// By its real path: Node's permission model grants the folder by the path it is given, and starting the program
// resolves its path, which reads each symlink above the folder, outside the grant (on a Mac, `/var` above the temp folder).
const base = realpathSync(mkdtempSync(join(tmpdir(), "contador-cli-")));
after(() => rmSync(base, { recursive: true, force: true }));
const arbol = join(base, "arbol");
for (const p of ["scripts", "db", "taxonomy.json"]) cpSync(join(AQUI, p), join(arbol, p), { recursive: true });
hogarContador({ en: arbol });
const env = { ...process.env, FC_CANDADOS_RAIZ: join(base, "candados"), TMPDIR: base };
mkdirSync(env.FC_CANDADOS_RAIZ);
let n = 0;
const carpeta = () => { const d = join(base, `destino-${n++}`); mkdirSync(d); return d; };
const corre = (args, { permisos = [] } = {}) => spawnSync(process.execPath, [...permisos, join(arbol, "scripts/datos.mjs"), ...args], { encoding: "utf8", env, cwd: base });
const dicho = (r) => JSON.parse(r.stdout.trim().split("\n").at(-1));

test("the program saves Ana's package with the network and child processes denied, and the privacy gate finds nothing in it", () => {
  const destino = join(carpeta(), "finco-contador-2025.zip");
  // Node's permission model: files only under this test's folder; no --allow-net, no --allow-child-process.
  const r = corre(["contador", destino, "-", "2025", "Ana"], { permisos: ["--permission", `--allow-fs-read=${base}/*`, `--allow-fs-write=${base}/*`] });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(dicho(r), { ok: true, sincronizada: null, movimientos: 8, texto: "Guardé el paquete de 2025 para Ana: 8 movimientos y su LEEME, igual a lo que armé." });
  const sacados = carpeta();
  const z = abrirZip(destino);
  try { for (const e of z.entradas) writeFileSync(join(sacados, e.nombre), z.leer(e)); } finally { z.cerrar(); }
  assert.deepEqual(readdirSync(sacados).sort(), ["LEEME.html", "movimientos.csv"]);
  const gate = spawnSync(process.execPath, [join(AQUI, "scripts/privacy-gate.mjs"), join(sacados, "LEEME.html"), join(sacados, "movimientos.csv")], { encoding: "utf8" });
  assert.equal(gate.status, 0, gate.stdout + gate.stderr);
  assert.match(gate.stdout, /OK \(0 hits/);
});

test("the program refuses a malformed request with its usage line, and a destination inside finco's folders with a sentence", () => {
  const dest = carpeta();
  for (const args of [
    ["contador", join(dest, "p.zip"), "-", "2025"],
    ["contador", join(dest, "p.txt"), "-", "2025", "Ana"],
    ["contador", "p.zip", "-", "2025", "Ana"],
    ["contador", join(dest, "p.zip"), "-", "2025", "Ana", "--bd", "x"],
  ]) {
    const r = corre(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.equal(r.stdout, "");
  }
  assert.deepEqual(readdirSync(dest), []);
  const dentro = corre(["contador", join(arbol, "data", "p.zip"), "-", "2025", "Ana"]);
  assert.equal(dentro.status, 1);
  assert.deepEqual(dicho(dentro), { ok: false, codigo: "datos-destino-dentro", texto: "Guarda el .zip fuera de las carpetas de datos de finco." });
  assert.deepEqual(readdirSync(join(arbol, "data")).filter((f) => f.endsWith(".zip")), []);
});
