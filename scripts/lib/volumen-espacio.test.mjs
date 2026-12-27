// tanda: rapida
// Intent: from «Tus datos», finco says whether the household would fit in the encrypted volume by measuring file metadata and the
// free space; it moves, copies, overwrites and deletes nothing and gives no total it cannot attribute to the household.
// Invented households only; every size below is typed from the files the test writes.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { comprobarEspacio } from "./volumen-espacio.mjs";
import { comprobarVolumen } from "./acciones/datos.mjs";
import { panelDeDatos } from "./app-local/pantallas/registro.mjs";

const base = mkdtempSync(join(tmpdir(), "volumen-espacio-"));
after(() => rmSync(base, { recursive: true, force: true }));
const ID = "11111111-2222-4333-8444-555555555555";
const GB = 1024 ** 3;
let n = 0;

/** A household of the generation layout: three files in the generation (1000 + 2000 + 500 bytes) and, beside the install, a restore point of 4000 bytes. */
function hogar() {
  const raiz = join(base, `h${n++}`);
  const gen = join(raiz, "hogares", ID);
  for (const c of ["data/base_datos", "data/estados_cuenta", "config", "output"]) mkdirSync(join(gen, c), { recursive: true });
  writeFileSync(join(raiz, "hogar-actual"), `${ID}\n`);
  writeFileSync(join(gen, "data/base_datos/ledger.sqlite"), Buffer.alloc(1000, 1));
  writeFileSync(join(gen, "data/estados_cuenta/banco-inventado.pdf"), Buffer.alloc(2000, 2));
  writeFileSync(join(gen, "config/perfil.json"), Buffer.alloc(500, 3));
  mkdirSync(join(raiz, "data/restauracion/p1"), { recursive: true });
  writeFileSync(join(raiz, "data/restauracion/p1/libro.sqlite"), Buffer.alloc(4000, 4));
  return raiz;
}

const arbol = (dir, raiz = dir) => readdirSync(dir).sort().flatMap((nombre) => {
  const ruta = join(dir, nombre);
  const t = lstatSync(ruta);
  return [[relative(raiz, ruta), t.mode, t.size, t.mtimeMs, t.ino], ...(t.isDirectory() ? arbol(ruta, raiz) : [])];
});

test("the household fits: it counts the generation and what stays with the install, 7500 bytes in 4 files and 7 folders", () => {
  const r = comprobarEspacio({ raiz: hogar() });
  assert.equal(r.veredicto, "cabe");
  assert.equal(r.archivos, 4);
  assert.equal(r.bytes, 7500);
  assert.equal(r.carpetas, 7);
  assert.equal(r.necesita, 7500 + 256 * 1024 ** 2, "a small household still asks for the 256 MiB margin");
  assert.equal(r.volumen, 64 * GB);
});

test("a disk with less free space than the copy needs says so", () => {
  const raiz = hogar();
  const r = comprobarEspacio({ raiz, libre: () => 1024 ** 2 });
  assert.equal(r.veredicto, "no-cabe-en-el-disco");
  assert.equal(r.libre, 1024 ** 2);
});

test("a household bigger than the volume says so", () => {
  const raiz = hogar();
  truncateSync(join(raiz, "hogares", ID, "data/estados_cuenta/banco-inventado.pdf"), 70 * GB);
  assert.equal(comprobarEspacio({ raiz, libre: () => 200 * GB }).veredicto, "no-cabe-en-el-volumen");
  assert.equal(comprobarEspacio({ raiz, libre: () => 1024 ** 2 }).veredicto, "no-cabe-en-el-volumen", "when both limits fail, the volume's size is the one named");
});

test("a link is counted as one entry and never followed", () => {
  const raiz = hogar();
  const fuera = join(base, "fuera");
  mkdirSync(fuera);
  writeFileSync(join(fuera, "grande.bin"), Buffer.alloc(50000));
  symlinkSync(fuera, join(raiz, "hogares", ID, "output", "enlace"));
  const r = comprobarEspacio({ raiz });
  assert.equal(r.bytes, 7500);
  assert.equal(r.archivos, 5);
});

test("a household already in the volume is reported as such", () => {
  const raiz = hogar();
  mkdirSync(join(raiz, "volumen"));
  writeFileSync(join(raiz, "volumen", "estado.json"), JSON.stringify({ formato: 1, activo: true }));
  assert.equal(comprobarEspacio({ raiz }).veredicto, "ya-en-volumen");
});

test("the check writes nothing: the whole install is the same before and after, and no file is opened for writing", () => {
  const raiz = hogar();
  const antes = arbol(raiz);
  comprobarEspacio({ raiz });
  comprobarVolumen(raiz);
  assert.deepEqual(arbol(raiz), antes);
  assert.deepEqual(readdirSync(raiz).sort(), ["data", "hogar-actual", "hogares"]);
});

test("a household it cannot read gives «no-se-pudo» instead of a guess", () => {
  const raiz = hogar();
  writeFileSync(join(raiz, "hogar-actual"), "no es un id\n");
  assert.equal(comprobarVolumen(raiz).veredicto, "no-se-pudo");
});

test("the panel names the verdict, in counts and sizes, and says nothing was moved", () => {
  const cabe = panelDeDatos({ datos: { importacion: null, volumen: comprobarEspacio({ raiz: hogar() }) } });
  assert.match(cabe, /data-volumen="cabe"[^>]*>Tu hogar cabe en el volumen cifrado: 4 archivos, 7 KB \(con margen, 256\.0 MB\) de 64\.0 GB del volumen/);
  assert.match(cabe, /No moví, copié ni borré nada\./);
  const lleno = panelDeDatos({ datos: { importacion: null, volumen: comprobarEspacio({ raiz: hogar(), libre: () => 1024 ** 2 }) } });
  assert.match(lleno, /data-volumen="no-cabe-en-el-disco"[^>]*>El disco no tiene espacio para copiar tu hogar al volumen cifrado: necesita 256\.0 MB libres y hay 1\.0 MB\./);
  assert.doesNotMatch(panelDeDatos({ datos: { importacion: null, volumen: null } }), /data-volumen/);
});
