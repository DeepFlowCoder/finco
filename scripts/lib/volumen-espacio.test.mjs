// tanda: rapida
// Intent: from «Tus datos», finco says whether the household would fit in the encrypted volume by measuring file metadata and the
// free space; it moves, copies, overwrites and deletes nothing and gives no total it cannot attribute to the household.
// Invented households only; every size below is typed from the files the test writes.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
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

/** The same household in the old layout (no pointer): data/, config/ and output/ sit in the install itself, with what stays with the install beside them. */
function hogarAntiguo() {
  const raiz = join(base, `h${n++}`);
  for (const c of ["data/base_datos", "data/estados_cuenta", "config", "output", "data/restauracion/p1"]) mkdirSync(join(raiz, c), { recursive: true });
  writeFileSync(join(raiz, "data/base_datos/ledger.sqlite"), Buffer.alloc(1000, 1));
  writeFileSync(join(raiz, "data/estados_cuenta/banco-inventado.pdf"), Buffer.alloc(2000, 2));
  writeFileSync(join(raiz, "config/perfil.json"), Buffer.alloc(500, 3));
  writeFileSync(join(raiz, "data/restauracion/p1/libro.sqlite"), Buffer.alloc(4000, 4));
  return raiz;
}
/** What stays with the install and does not travel (the version record and the dashboard session), and a .zip saved before importing (3000 bytes) that does. */
function conRestos(raiz, bytesDelRespaldo = 3000) {
  writeFileSync(join(raiz, "data/version-instalada.json"), Buffer.alloc(77, 5));
  mkdirSync(join(raiz, "data/tablero"), { recursive: true });
  writeFileSync(join(raiz, "data/tablero/sesiones.json"), Buffer.alloc(88, 6));
  mkdirSync(join(raiz, "antes-de-importar"));
  writeFileSync(join(raiz, "antes-de-importar/respaldo.zip"), Buffer.alloc(bytesDelRespaldo, 7));
  return raiz;
}

/** A volume that was created and is not in use: its state, its folder and its image agree. */
function conVolumenInactivo(raiz) {
  mkdirSync(join(raiz, "volumen/hogar.sparsebundle"), { recursive: true });
  writeFileSync(join(raiz, "volumen/estado.json"), JSON.stringify({ formato: 1, activo: false }));
  return raiz;
}

const arbol = (dir, raiz = dir) => readdirSync(dir).sort().flatMap((nombre) => {
  const ruta = join(dir, nombre);
  const t = lstatSync(ruta);
  return [[relative(raiz, ruta), t.mode, t.size, t.mtimeMs, t.ino], ...(t.isDirectory() ? arbol(ruta, raiz) : [])];
});

test("the household fits: it counts the generation and what stays with the install, 7500 bytes in 4 files and 7 folders", () => {
  const r = comprobarEspacio({ raiz: hogar(), libre: () => 500 * GB });
  assert.equal(r.veredicto, "cabe");
  assert.equal(r.archivos, 4);
  assert.equal(r.bytes, 7500);
  assert.equal(r.carpetas, 7);
  assert.equal(r.necesita, 7500 + 256 * 1024 ** 2, "a small household still asks for the 256 MiB margin");
  assert.equal(r.volumen, 64 * GB);
});

test("the same household gives the same total in the old layout and in a generation, counting the .zip saved before importing once and not what stays with the install", () => {
  const nueva = comprobarEspacio({ raiz: conRestos(hogar()) });
  const vieja = comprobarEspacio({ raiz: conRestos(hogarAntiguo()) });
  for (const r of [nueva, vieja]) {
    assert.equal(r.archivos, 5);
    assert.equal(r.bytes, 10500);
    assert.equal(r.carpetas, 8);
  }
});

test("a saved .zip that fills the volume turns «cabe» into «no cabe»", () => {
  const raiz = hogar();
  assert.equal(comprobarEspacio({ raiz, libre: () => 500 * GB }).veredicto, "cabe");
  conRestos(raiz, 0);
  truncateSync(join(raiz, "antes-de-importar/respaldo.zip"), 64 * GB);
  assert.equal(comprobarEspacio({ raiz, libre: () => 500 * GB }).veredicto, "no-cabe-en-el-volumen");
});

test("the proportional margin decides at the boundary: 56 GiB fits the 64 GiB volume with 10 %, 60 GiB fits only without it", () => {
  const raiz = hogar();
  const pdf = join(raiz, "hogares", ID, "data/estados_cuenta/banco-inventado.pdf");
  truncateSync(pdf, 56 * GB);
  assert.equal(comprobarEspacio({ raiz, libre: () => 500 * GB }).veredicto, "cabe");
  truncateSync(pdf, 60 * GB);
  const r = comprobarEspacio({ raiz, libre: () => 500 * GB });
  assert.equal(r.veredicto, "no-cabe-en-el-volumen");
  assert.ok(r.bytes + 256 * 1024 ** 2 <= 64 * GB, "the fixed minimum margin alone would have fit");
});

test("a volume that already exists keeps its real size unknown: the standard size is an estimate and «cabe» is not promised", () => {
  const raiz = conVolumenInactivo(hogar());
  const r = comprobarEspacio({ raiz, libre: () => 500 * GB });
  assert.equal(r.veredicto, "volumen-existente");
  assert.equal(r.superaElEstandar, false);
  truncateSync(join(raiz, "hogares", ID, "data/estados_cuenta/banco-inventado.pdf"), 70 * GB);
  assert.equal(comprobarEspacio({ raiz, libre: () => 500 * GB }).superaElEstandar, true);
  assert.equal(comprobarEspacio({ raiz, libre: () => 1024 ** 2 }).veredicto, "no-cabe-en-el-disco");
});

test("a volume whose state, folder and image disagree is not taken for a new standard one", () => {
  const sinImagen = hogar();
  mkdirSync(join(sinImagen, "volumen"));
  writeFileSync(join(sinImagen, "volumen/estado.json"), JSON.stringify({ formato: 1, activo: false }));
  const imagenSinEstado = hogar();
  mkdirSync(join(imagenSinEstado, "volumen/hogar.sparsebundle"), { recursive: true });
  const imagenComun = hogar();
  mkdirSync(join(imagenComun, "volumen"));
  writeFileSync(join(imagenComun, "volumen/hogar.sparsebundle"), "no es un paquete");
  const carpetaSola = hogar();
  mkdirSync(join(carpetaSola, "volumen"));
  for (const raiz of [sinImagen, imagenSinEstado, imagenComun, carpetaSola]) assert.deepEqual(comprobarEspacio({ raiz, libre: () => 500 * GB }), { veredicto: "volumen-incoherente" });
});

test("a linked folder on the way, or another disk inside the household, gives no total", () => {
  const raiz = hogar();
  const fuera = join(base, `fuera-${n++}`);
  mkdirSync(join(fuera, "personas"), { recursive: true });
  writeFileSync(join(fuera, "personas/personas.json"), Buffer.alloc(50000));
  symlinkSync(join(fuera, "personas"), join(raiz, "data/hogar"));
  assert.equal(comprobarEspacio({ raiz }).veredicto, "inventario-incompleto");
  const otro = hogar();
  const ino = lstatSync(join(otro, "hogares", ID, "output")).ino;
  assert.equal(comprobarEspacio({ raiz: otro, dispositivo: (t) => (t.ino === ino ? -1 : t.dev) }).veredicto, "inventario-incompleto");
  assert.equal(comprobarEspacio({ raiz: otro, libre: () => 500 * GB }).veredicto, "cabe");
});

test("the volume's state and the household's folders are checked before they are read: a linked one gives no total", () => {
  const enlazado = hogar();
  const fuera = join(base, `fuera-${n++}`);
  mkdirSync(fuera);
  writeFileSync(join(fuera, "estado.json"), JSON.stringify({ formato: 1, activo: true }));
  mkdirSync(join(enlazado, "volumen"));
  symlinkSync(join(fuera, "estado.json"), join(enlazado, "volumen/estado.json"));
  assert.equal(comprobarEspacio({ raiz: enlazado }).veredicto, "inventario-incompleto", "a linked state saying «activo» is not the install's");
  const generacion = hogar();
  const aparte = join(base, `aparte-${n++}`);
  renameSync(join(generacion, "hogares"), aparte);
  symlinkSync(aparte, join(generacion, "hogares"));
  assert.equal(comprobarEspacio({ raiz: generacion }).veredicto, "inventario-incompleto");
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

test("a link anywhere in the household, even the folder of saved copies, gives no total and is never followed", () => {
  const raiz = hogar();
  const fuera = join(base, `fuera-${n++}`);
  mkdirSync(fuera);
  writeFileSync(join(fuera, "grande.bin"), Buffer.alloc(50000));
  symlinkSync(fuera, join(raiz, "hogares", ID, "output", "enlace"));
  assert.deepEqual(comprobarEspacio({ raiz }), { veredicto: "inventario-incompleto" });
  const copias = hogar();
  symlinkSync(fuera, join(copias, "antes-de-importar"));
  assert.deepEqual(comprobarEspacio({ raiz: copias }), { veredicto: "inventario-incompleto" });
});

test("a household in its own volume is reported as such, although its generations sit on the volume's device", () => {
  const raiz = hogar();
  mkdirSync(join(raiz, "volumen/hogar.sparsebundle"), { recursive: true });
  writeFileSync(join(raiz, "volumen", "estado.json"), JSON.stringify({ formato: 1, activo: true }));
  const ino = lstatSync(join(raiz, "hogares")).ino;
  const montado = (t) => (t.ino === ino ? -1 : t.dev);
  assert.deepEqual(comprobarEspacio({ raiz, dispositivo: montado }), { veredicto: "ya-en-volumen", volumen: 64 * GB });
  const enClaro = hogar();
  const inoClaro = lstatSync(join(enClaro, "hogares")).ino;
  assert.equal(comprobarEspacio({ raiz: enClaro, dispositivo: (t) => (t.ino === inoClaro ? -1 : t.dev) }).veredicto, "inventario-incompleto", "another disk under a plain household is not the install's");
});

test("a state that says «activo» without its image is not a household in the volume", () => {
  const raiz = hogar();
  mkdirSync(join(raiz, "volumen"));
  writeFileSync(join(raiz, "volumen", "estado.json"), JSON.stringify({ formato: 1, activo: true }));
  assert.deepEqual(comprobarEspacio({ raiz }), { veredicto: "volumen-incoherente" });
});

test("a folder that is refused ends the walk down to the generation: nothing below it is looked at", () => {
  const raiz = hogar();
  const aparte = join(base, `aparte-${n++}`);
  renameSync(join(raiz, "hogares"), aparte);
  symlinkSync(aparte, join(raiz, "hogares"));
  const fs = process.getBuiltinModule("fs");
  const original = fs.lstatSync;
  const vistas = [];
  fs.lstatSync = (ruta, ...resto) => { vistas.push(String(ruta)); return original(ruta, ...resto); };
  syncBuiltinESMExports();
  try { assert.equal(comprobarEspacio({ raiz }).veredicto, "inventario-incompleto"); } finally { fs.lstatSync = original; syncBuiltinESMExports(); }
  assert.ok(vistas.includes(join(raiz, "hogares")), "the refused folder itself was looked at");
  assert.deepEqual(vistas.filter((r) => r === join(raiz, "hogares", ID)), [], "its child was not asked before the refusal");
});

test("the check leaves nothing behind: the whole install is the same before and after, down to modes, sizes, times and inodes", () => {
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
  const panel = (v) => panelDeDatos({ datos: { importacion: null, volumen: v } });
  const cabe = panel(comprobarEspacio({ raiz: hogar(), libre: () => 500 * GB }));
  assert.match(cabe, /data-volumen="cabe"[^>]*>Tu hogar cabe en el volumen cifrado: 4 archivos, 7 KB \(con margen, 256\.0 MB\) de 64\.0 GB del volumen/);
  assert.match(cabe, /y el disco tiene 500\.0 GB libres\. No moví, copié ni borré nada\.<\/p>/, "with no earlier copy there is nothing to say about the scope");
  const conCopia = panelDeDatos({ datos: { importacion: null, volumen: comprobarEspacio({ raiz: hogar(), libre: () => 500 * GB }), copias: 1 } });
  assert.match(conCopia, /No moví, copié ni borré nada\. No cuenta la copia anterior de tu hogar que sigue guardada: de ella no prometo nada\./);
  const lleno = panel(comprobarEspacio({ raiz: hogar(), libre: () => 1024 ** 2 }));
  assert.match(lleno, /data-volumen="no-cabe-en-el-disco"[^>]*>El disco no tiene espacio para copiar tu hogar al volumen cifrado: necesita 256\.0 MB libres y hay 1\.0 MB\./);
  const justo = panel(comprobarEspacio({ raiz: hogar(), libre: () => 7500 + 256 * 1024 ** 2 - 1 }));
  assert.match(justo, /necesita 256\.0 MB libres y hay 256\.0 MB\. Faltan 1 bytes\./, "the same rounded figure on both sides says how much is missing");
  const vacio = hogar();
  rmSync(join(vacio, "data/restauracion"), { recursive: true });
  for (const c of ["data/base_datos", "data/estados_cuenta", "config", "output"]) rmSync(join(vacio, "hogares", ID, c), { recursive: true });
  for (const c of ["data/base_datos", "data/estados_cuenta", "config", "output"]) mkdirSync(join(vacio, "hogares", ID, c), { recursive: true });
  assert.match(panel(comprobarEspacio({ raiz: vacio, libre: () => 500 * GB })), /0 archivos, 0 KB \(con margen, 256\.0 MB\)/, "zero bytes are shown as zero");
  const existente = panel(comprobarEspacio({ raiz: conVolumenInactivo(hogar()), libre: () => 500 * GB }));
  assert.match(existente, /data-volumen="volumen-existente"[^>]*>Ya hay un volumen cifrado creado y no sé su tamaño real sin abrirlo, así que no te prometo que quepa\. Con el tamaño estándar de 64\.0 GB, tu hogar \(4 archivos, 7 KB, con margen 256\.0 MB\) cabría\./);
  assert.match(panel({ veredicto: "volumen-incoherente" }), /data-volumen="volumen-incoherente"[^>]*>La carpeta del volumen cifrado no está completa/);
  assert.match(panel({ veredicto: "inventario-incompleto" }), /data-volumen="inventario-incompleto"[^>]*>No pude medir todo tu hogar/);
  assert.doesNotMatch(panel(null), /data-volumen/);
});
