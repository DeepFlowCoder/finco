// Intent (FINC-50, permisos-y-disco): every folder under the household root is 0700 and every file 0600, from one
// helper, even under a loose umask; an older household that has wider modes is tightened; a temporary copy of
// household data is made only in 0700 folders and is gone on every exit path. Invented households only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "permisos-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./datos-importar.mjs";
import { apretarAlArrancar, modosMasAnchos, crearCarpetaPrivada, escribirArchivoPrivado } from "./permisos-hogar.mjs";

// apretarAlArrancar reports a failure on its error line instead of throwing, so the test turns that line into a failure.
const apretarHogar = (raiz) => apretarAlArrancar(raiz, { log: () => {}, error: (t) => assert.fail(t) });

const base = mkdtempSync(join(tmpdir(), "permisos-hogar-"));
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
const casa = () => { const d = join(base, `casa-${n++}`); mkdirSync(d); return d; };
const modo = (p) => lstatSync(p).mode & 0o777;
const octal = (m) => m.toString(8);
const AHORA = new Date("2026-12-17T18:00:00Z");

/** Runs `f` with the umask of a shell that lets the group write (the one that made a 0775 folder and a 0644 ledger). */
async function conUmask(mascara, f) {
  const previa = process.umask(mascara);
  try { return await f(); } finally { process.umask(previa); }
}

test("openLedger on an empty household under umask 0002 makes the folder 0700 and the ledger 0600", async () => {
  await conUmask(0o002, () => {
    const raiz = casa();
    const db = openLedger(join(raiz, LIBRO));
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.close();
    assert.equal(octal(modo(join(raiz, "data/base_datos"))), "700");
    assert.equal(octal(modo(join(raiz, LIBRO))), "600");
    // The ancestors this open created are private as well, not only the leaf.
    assert.equal(octal(modo(join(raiz, "data"))), "700");
  });
});

test("the -wal and -shm files of an open ledger copy the 0600 of the ledger", async () => {
  await conUmask(0o002, () => {
    const raiz = casa();
    const db = openLedger(join(raiz, LIBRO));
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("PRAGMA journal_mode=WAL");
    db.exec("CREATE TABLE IF NOT EXISTS t (x)"); db.exec("INSERT INTO t VALUES (1)");
    for (const sufijo of ["-wal", "-shm"]) assert.equal(octal(modo(join(raiz, LIBRO) + sufijo)), "600", sufijo);
    db.close();
  });
});

test("openLedger tightens a ledger an older version left at 0644", () => {
  const raiz = casa();
  const db = openLedger(join(raiz, LIBRO)); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  chmodSync(join(raiz, LIBRO), 0o644);
  openLedger(join(raiz, LIBRO)).close();
  assert.equal(octal(modo(join(raiz, LIBRO))), "600");
});

test("crearCarpetaPrivada and escribirArchivoPrivado give 0700 and 0600 under umask 0002, also over a wider file", async () => {
  await conUmask(0o002, () => {
    const raiz = casa();
    escribirArchivoPrivado(join(raiz, "config/a/b.json"), "{}");
    assert.equal(octal(modo(join(raiz, "config"))), "700");
    assert.equal(octal(modo(join(raiz, "config/a"))), "700");
    assert.equal(octal(modo(join(raiz, "config/a/b.json"))), "600");
    chmodSync(join(raiz, "config/a/b.json"), 0o666);
    escribirArchivoPrivado(join(raiz, "config/a/b.json"), "{}");
    assert.equal(octal(modo(join(raiz, "config/a/b.json"))), "600");
    crearCarpetaPrivada(join(raiz, "output/x/y"));
    assert.equal(octal(modo(join(raiz, "output/x/y"))), "700");
  });
});

function hogarAncho() {
  const raiz = casa();
  for (const d of ["data/base_datos", "config", "output/informes", "hogares/uno/data", "hogares/uno/config", "hogares/uno/output"]) mkdirSync(join(raiz, d), { recursive: true, mode: 0o775 });
  for (const [f, m] of [["data/base_datos/ledger.sqlite", 0o644], ["config/c.json", 0o664], ["output/informes/i.html", 0o644], ["hogares/uno/data/d.json", 0o644]]) writeFileSync(join(raiz, f), "x", { mode: m });
  for (const d of ["data", "data/base_datos", "config", "output", "output/informes", "hogares", "hogares/uno", "hogares/uno/data"]) chmodSync(join(raiz, d), 0o775);
  for (const [f, m] of [["data/base_datos/ledger.sqlite", 0o644], ["config/c.json", 0o664], ["output/informes/i.html", 0o644], ["hogares/uno/data/d.json", 0o644]]) chmodSync(join(raiz, f), m);
  writeFileSync(join(raiz, "hogar-actual"), "uno\n", { mode: 0o644 });
  return raiz;
}

test("modosMasAnchos lists every wider entry and apretarHogar closes them all, leaving 0400 alone", () => {
  const raiz = hogarAncho();
  writeFileSync(join(raiz, "config/solo-lectura.json"), "x", { mode: 0o400 });
  const anchos = modosMasAnchos(raiz).map((a) => a.ruta).sort();
  assert.deepEqual(anchos, ["config", "config/c.json", "data", "data/base_datos", "data/base_datos/ledger.sqlite", "hogar-actual", "hogares", "hogares/uno", "hogares/uno/config", "hogares/uno/data", "hogares/uno/data/d.json", "hogares/uno/output", "output", "output/informes", "output/informes/i.html"]);
  assert.equal(apretarHogar(raiz), 15);
  assert.deepEqual(modosMasAnchos(raiz), []);
  assert.equal(octal(modo(join(raiz, "data/base_datos/ledger.sqlite"))), "600");
  assert.equal(octal(modo(join(raiz, "hogares/uno/data"))), "700");
  assert.equal(octal(modo(join(raiz, "config/solo-lectura.json"))), "400");
  assert.equal(apretarHogar(raiz), 0);
});

test("apretarHogar does not follow a symbolic link out of the household", () => {
  const raiz = casa(), fuera = casa();
  writeFileSync(join(fuera, "ajeno.txt"), "x", { mode: 0o644 });
  mkdirSync(join(raiz, "data"), { mode: 0o700 });
  symlinkSync(fuera, join(raiz, "data/enlace"));
  apretarHogar(raiz);
  assert.equal(octal(modo(join(fuera, "ajeno.txt"))), "644");
});

function libroInventado(raiz) {
  const db = openLedger(join(raiz, LIBRO)); migrate(db, MIGRACIONES_DEL_CODIGO);
  db.prepare("INSERT INTO cuenta (etiqueta, institucion) VALUES (?, ?)").run("Cuenta sintetica", "Banco inventado");
  db.close();
}

test("export stages the ledger copy in a 0700 folder and removes it on success and on a failure after staging", async () => {
  const antesTmp = process.env.TMPDIR;
  const tmp = casa();
  const dentro = () => mkdtempSync(join(tmp, "casa-")); // under the runner the only ledger root is TMPDIR
  const restos = () => readdirSync(tmp).filter((x) => !x.startsWith("casa-"));
  process.env.TMPDIR = tmp;
  try {
    await conUmask(0o000, async () => {
      const raiz = dentro(); libroInventado(raiz);
      const visto = [];
      const mira = () => { for (const d of readdirSync(tmp).filter((x) => x.startsWith("finco-exportar-"))) { visto.push(octal(modo(join(tmp, d)))); for (const s of readdirSync(join(tmp, d), { recursive: true })) visto.push(`${s}:${octal(modo(join(tmp, d, s)))}`); } };
      const salida = dentro();
      await exportarDatos({ raiz, destino: join(salida, "a.zip"), ahora: AHORA, ganchos: { publicando: () => { if (!visto.length) mira(); } } });
      assert.ok(visto.length > 2, "the hook saw the staging folder");
      for (const v of visto) assert.match(v, /^(700|[^:]+:(700|600))$/, v);
      assert.deepEqual(restos(), [], "nothing left after success");
      visto.length = 0;
      await assert.rejects(exportarDatos({ raiz, destino: join(salida, "b.zip"), ahora: AHORA, ganchos: { publicando: () => { mira(); throw new Error("falla despues de preparar"); } } }), /falla despues de preparar/);
      assert.ok(visto.length > 2);
      for (const v of visto) assert.match(v, /^(700|[^:]+:(700|600))$/, v);
      assert.deepEqual(restos(), [], "nothing left after a failure");
    });
  } finally { if (antesTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antesTmp; }
});

test("import stages in a 0700 folder and removes it when the import fails before the household changes", async () => {
  const antesTmp = process.env.TMPDIR;
  const tmp = casa();
  const dentro = () => mkdtempSync(join(tmp, "casa-")); // under the runner the only ledger root is TMPDIR
  const restos = () => readdirSync(tmp).filter((x) => !x.startsWith("casa-"));
  process.env.TMPDIR = tmp;
  try {
    await conUmask(0o000, async () => {
      const origen = dentro(); libroInventado(origen);
      const zip = join(dentro(), "o.zip");
      await exportarDatos({ raiz: origen, destino: zip, ahora: AHORA });
      const destino = dentro(); libroInventado(destino);
      const visto = [];
      const mira = () => { for (const d of readdirSync(destino).filter((x) => x.startsWith(".finco-importar-"))) visto.push(octal(modo(join(destino, d)))); };
      await assert.rejects(importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz: destino }).sello,
        ganchos: { alCambiar: (paso) => { mira(); if (paso === "antes-del-puntero") throw Object.assign(new Error("falla"), { codigo: "datos-prueba" }); } } }), /falla/);
      assert.ok(visto.length > 0 && visto.every((v) => v === "700"), `staging modes ${visto}`);
      assert.deepEqual(readdirSync(destino).filter((x) => x.startsWith(".finco-importar-")), [], "staging gone");
      assert.deepEqual(restos(), [], "no scratch left in the temp folder");
    });
  } finally { if (antesTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antesTmp; }
});
