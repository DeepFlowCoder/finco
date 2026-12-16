// Intent: exporting with the ledger in use reads that same ledger and puts the clear .zip only into the folder the
// person approved, or refuses and leaves no copy anywhere; the safety .zip an import saves first obeys the same rule.
// Another process holds the ledger open in WAL mode, the harder case of a ledger in use (finco's own ledger keeps sqlite's
// default rollback journal). Synthetic households only; no real data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

// os.tmpdir() reads TMPDIR on each call: the export's private folders land here, where this file can see that none is left.
const temporal = mkdtempSync(join(tmpdir(), "datos-fijo-"));
process.env.TMPDIR = temporal;
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(temporal, "candados-"));
const sostenes = new Set();
after(() => {
  for (const h of sostenes) h.kill("SIGKILL");
  rmSync(temporal, { recursive: true, force: true });
});

import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { abrirZip } from "./datos-zip.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./datos-importar.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const AHORA = new Date("2026-12-14T18:00:00Z");
const sha = (b) => createHash("sha256").update(b).digest("hex");
let n = 0;
const carpeta = (nombre) => { const d = join(temporal, `${nombre}-${n++}`); mkdirSync(d, { recursive: true }); return realpathSync(d); };
const poner = (p, texto) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, texto, { mode: 0o600 }); };
const sinDescarte = () => assert.deepEqual(readdirSync(temporal).filter((f) => f.startsWith("finco-exportar-")), [], "no private copy is left behind");

/** A synthetic household whose ledger nobody holds yet (journal mode DELETE), with `marcas` as its rows. */
function hogar({ en = null, marcas = ["fila-0", "fila-1", "fila-2"] } = {}) {
  const raiz = en ?? carpeta("hogar");
  const db = openLedger(join(raiz, LIBRO));
  try {
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("CREATE TABLE prueba_sintetica (marca TEXT)");
    for (const m of marcas) db.prepare("INSERT INTO prueba_sintetica VALUES (?)").run(m);
  } finally { db.close(); }
  poner(join(raiz, "data/presupuesto.json"), '{"sintetico":true}');
  poner(join(raiz, "config/preferencias.json"), '{"sintetico":1}');
  poner(join(raiz, "output/reporte.txt"), "reporte sintético\n");
  return raiz;
}

// A ledger in use, in its harder form: WAL mode with a committed row only in the log, and a read transaction left open, so
// nothing checkpoints it. It prints «listo» once that holds and stays until it is killed.
const SOSTEN = `
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1]);
db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; INSERT INTO prueba_sintetica VALUES ('solo-en-el-wal')");
const lector = new DatabaseSync(process.argv[1]);
lector.exec("BEGIN");
lector.prepare("SELECT count(*) FROM prueba_sintetica").get();
process.stdout.write("listo\\n");
setInterval(() => {}, 1 << 30);
`;
async function sostener(raiz) {
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", SOSTEN, join(raiz, LIBRO)], { stdio: ["ignore", "pipe", "inherit"] });
  sostenes.add(hijo);
  await new Promise((listo, fallo) => {
    hijo.stdout.once("data", listo);
    hijo.once("exit", (c) => fallo(new Error(`the holder ended with ${c}`)));
  });
  assert.ok(statSync(join(raiz, `${LIBRO}-wal`)).size > 0, "the holder's row is in the log");
  return () => new Promise((fin) => { hijo.once("exit", fin); hijo.kill("SIGKILL"); sostenes.delete(hijo); });
}

/** Another writer, outside finco's locks: one committed row. */
const escribirFila = (raiz, marca) => {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { DatabaseSync } from "node:sqlite"; new DatabaseSync(process.argv[1]).prepare("INSERT INTO prueba_sintetica VALUES (?)").run(process.argv[2]);`, join(raiz, LIBRO), marca]);
  assert.equal(r.status, 0, String(r.stderr));
};

/** Bytes and identity of the live ledger and every file sqlite keeps beside it. */
const vivo = (raiz) => Object.fromEntries(["", "-wal", "-shm", "-journal"].map((l) => {
  const p = join(raiz, LIBRO) + l;
  if (!existsSync(p)) return [l, null];
  const st = lstatSync(p);
  return [l, { ino: st.ino, sha: sha(readFileSync(p)) }];
}));

/** What the ledger inside a .zip says: its rows, its integrity check, and whether it still needs a log beside it. */
function libroDelZip(zip) {
  const z = abrirZip(zip);
  try {
    const bytes = z.leer(z.entradas.find((e) => e.nombre === LIBRO));
    const p = join(carpeta("leido"), "ledger.sqlite");
    writeFileSync(p, bytes);
    const db = new DatabaseSync(p, { readOnly: true });
    try {
      return {
        marcas: db.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all().map((r) => r.marca),
        integro: db.prepare("PRAGMA integrity_check").get().integrity_check,
        // Bytes 18 and 19 of the header are 2 for a ledger in WAL mode, 1 for one that stands alone.
        enWal: bytes[18] === 2 || bytes[19] === 2,
      };
    } finally { db.close(); }
  } finally { z.cerrar(); }
}

const exportar = (raiz, destino, extra = {}) => exportarDatos({ raiz, destino, ahora: AHORA, ...extra });

// ── the ledger ────────────────────────────────────────────────────────────────────────────────────

test("a ledger held open in WAL mode exports with the rows still in its log, and the live files are not touched", async () => {
  const raiz = hogar();
  const soltar = await sostener(raiz);
  const antes = vivo(raiz);
  const salida = carpeta("salida");
  const r = await exportar(raiz, join(salida, "x.zip"));
  assert.equal(r.texto, `${r.archivos} archivos, iguales a tu libro`);
  assert.deepEqual(readdirSync(salida), ["x.zip"], "the folder holds the .zip and nothing else");
  assert.deepEqual(libroDelZip(join(salida, "x.zip")), { marcas: ["fila-0", "fila-1", "fila-2", "solo-en-el-wal"], integro: "ok", enWal: false });
  assert.deepEqual(vivo(raiz), antes, "the live ledger, its log and its index keep their identity and bytes");
  sinDescarte();

  // The .zip imports into an empty install with the row that was only in the log.
  const destino = carpeta("destino");
  const i = await importarDatos({ origen: join(salida, "x.zip"), raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: join(salida, "x.zip"), raiz: destino }).sello });
  assert.match(i.texto, /archivos, iguales al \.zip$/);
  const db = new DatabaseSync(rutaHogar(LIBRO, destino), { readOnly: true });
  try { assert.deepEqual(db.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all().map((f) => f.marca), ["fila-0", "fila-1", "fila-2", "solo-en-el-wal"]); }
  finally { db.close(); }
  await soltar();
});

test("a ledger whose name becomes another file while it is copied is refused, and nothing is left", async () => {
  const raiz = hogar();
  const senuelo = hogar({ marcas: ["senuelo"] });
  const ledger = join(raiz, LIBRO), aparte = `${ledger}.aparte`;
  const cambiar = () => { renameSync(ledger, aparte); cpSync(join(senuelo, LIBRO), ledger); };
  const casos = {
    // The name is another file from before the copy to the end.
    "swapped once opened": { abierto: cambiar },
    "swapped once copied": { copiado: cambiar },
  };
  for (const [nombre, pasos] of Object.entries(casos)) {
    const salida = carpeta("salida");
    await assert.rejects(exportar(raiz, join(salida, "x.zip"), { ganchos: { libro: (p) => pasos[p]?.() } }), { codigo: "datos-cambio-en-curso" }, nombre);
    assert.deepEqual(readdirSync(salida), [], `${nombre}: no .zip and no temporary in the chosen folder`);
    sinDescarte();
    if (existsSync(aparte)) { rmSync(ledger, { force: true }); renameSync(aparte, ledger); }
  }

  // With another process holding it in WAL mode, the log is replaced by a file with its same bytes.
  const soltar = await sostener(raiz);
  const log = `${ledger}-wal`;
  const salida = carpeta("salida");
  const reemplazarLog = () => { cpSync(log, `${log}.nuevo`); renameSync(`${log}.nuevo`, log); };
  await assert.rejects(exportar(raiz, join(salida, "x.zip"), { ganchos: { libro: (p) => p === "abierto" && reemplazarLog() } }), { codigo: "datos-cambio-en-curso" });
  assert.deepEqual(readdirSync(salida), []);
  sinDescarte();
  await soltar();
});

test("a ledger changed while it is copied is refused: a row from another process, a rewrite that keeps size and time, a new journal", async () => {
  const raiz = hogar();
  const soltar = await sostener(raiz);
  const salida = carpeta("salida");
  await assert.rejects(exportar(raiz, join(salida, "x.zip"), { ganchos: { libro: (p) => p === "abierto" && escribirFila(raiz, "durante-la-copia") } }), { codigo: "datos-cambio-en-curso" });
  assert.deepEqual(readdirSync(salida), []);
  sinDescarte();
  await soltar();

  // Rewritten in place with its size and modification time kept: only the change time, which no program can set, tells.
  const quieto = hogar();
  const ledger = join(quieto, LIBRO), hora = new Date("2026-12-01T12:00:00Z");
  utimesSync(ledger, hora, hora);
  const reescribir = () => {
    const fd = openSync(ledger, "r+"), b = Buffer.alloc(1);
    try { readSync(fd, b, 0, 1, statSync(ledger).size - 1); b[0] ^= 0xff; writeSync(fd, b, 0, 1, statSync(ledger).size - 1); } finally { closeSync(fd); }
    utimesSync(ledger, hora, hora);
  };
  await assert.rejects(exportar(quieto, join(salida, "x.zip"), { ganchos: { libro: (p) => p === "abierto" && reescribir() } }), { codigo: "datos-cambio-en-curso" });
  assert.deepEqual(readdirSync(salida), []);
  sinDescarte();

  const otro = hogar();
  await assert.rejects(exportar(otro, join(salida, "x.zip"), { ganchos: { libro: (p) => p === "abierto" && writeFileSync(join(otro, `${LIBRO}-journal`), "") } }), { codigo: "datos-cambio-en-curso" });
  assert.deepEqual(readdirSync(salida), []);
  sinDescarte();
});

// ── the destination ───────────────────────────────────────────────────────────────────────────────

test("a folder renamed, moved or replaced at its place while the .zip is saved gets nothing, at any step", async () => {
  const raiz = hogar();
  const cwd = process.cwd();
  const movidas = {
    renamed: (salida) => { renameSync(salida, `${salida}-otro`); return [`${salida}-otro`]; },
    moved: (salida) => { const a = join(carpeta("otro-padre"), "movida"); renameSync(salida, a); return [a]; },
    replaced: (salida) => { renameSync(salida, `${salida}-vieja`); mkdirSync(salida); return [`${salida}-vieja`, salida]; },
  };
  for (const paso of ["antes", "colocado", "publicado"]) {
    for (const [como, mover] of Object.entries(movidas)) {
      const salida = join(carpeta("padre"), "elegida");
      mkdirSync(salida);
      let lugares = [];
      await assert.rejects(exportar(raiz, join(salida, "x.zip"), { ganchos: { publicando: (p) => { if (p === paso) lugares = mover(salida); } } }), { codigo: "datos-destino-cambio" }, `${como} at ${paso}`);
      assert.ok(lugares.length > 0, `${como} at ${paso}: the folder moved`);
      for (const l of lugares) assert.deepEqual(readdirSync(l), [], `${como} at ${paso}: nothing in ${l === salida ? "the folder now at that place" : "the approved folder"}`);
      if (!lugares.includes(salida)) assert.ok(!existsSync(salida), `${como} at ${paso}: nothing was made at the old place`);
      assert.equal(process.cwd(), cwd, "the working directory is put back");
      sinDescarte();
    }
  }
  // The caller checked one folder (the import's backup folder) and another one is at that place when the export starts.
  const salida = carpeta("salida");
  await assert.rejects(exportar(raiz, join(salida, "x.zip"), { carpetaAprobada: statSync(carpeta("otra")) }), { codigo: "datos-destino-cambio" });
  assert.deepEqual(readdirSync(salida), []);
  sinDescarte();
});

test("a folder that starts to sync while the .zip is saved gets nothing, at any step", async () => {
  const raiz = hogar();
  for (const paso of ["antes", "colocado", "publicado"]) {
    const salida = carpeta("salida");
    let nube = null;
    const sincroniza = () => nube;
    await assert.rejects(exportar(raiz, join(salida, "x.zip"), { sincroniza, autorizada: null, ganchos: { publicando: (p) => { if (p === paso) nube = "iCloud Drive"; } } }), { codigo: "datos-destino-cambio" }, paso);
    assert.deepEqual(readdirSync(salida), [], `${paso}: no .zip and no temporary`);
    sinDescarte();
  }
});

test("a .zip the person confirmed replacing is replaced, a saved one is never overwritten, and another volume works", async (t) => {
  const raiz = hogar();
  const salida = carpeta("salida");
  writeFileSync(join(salida, "x.zip"), "un zip anterior");
  await exportar(raiz, join(salida, "x.zip"));
  assert.deepEqual(readdirSync(salida), ["x.zip"]);
  assert.deepEqual(libroDelZip(join(salida, "x.zip")).marcas, ["fila-0", "fila-1", "fila-2"]);

  writeFileSync(join(salida, "y.zip"), "un respaldo guardado");
  await assert.rejects(exportar(raiz, join(salida, "y.zip"), { sinReemplazar: true }), { codigo: "datos-destino-existe" });
  assert.equal(readFileSync(join(salida, "y.zip"), "utf8"), "un respaldo guardado");
  assert.deepEqual(readdirSync(salida).sort(), ["x.zip", "y.zip"], "no temporary is left beside them");
  sinDescarte();

  // FC_OTRO_VOLUMEN names a folder on another volume, such as an attached FAT32 disk image on a Mac, where a new empty file
  // has a placeholder inode that changes once it is written. Named, it must be another volume: a skip would hide that.
  const pedido = process.env.FC_OTRO_VOLUMEN;
  const otro = pedido || "/dev/shm";
  if (!pedido && (!existsSync(otro) || statSync(otro).dev === statSync(temporal).dev)) return t.skip("no folder on another volume here");
  assert.notEqual(statSync(otro).dev, statSync(temporal).dev, `FC_OTRO_VOLUMEN (${otro}) is on the temporary folder's volume`);
  const lejos = mkdtempSync(join(otro, "datos-fijo-"));
  try {
    const soltar = await sostener(raiz);
    const r = await exportar(raiz, join(lejos, "x.zip"));
    await soltar();
    assert.equal(r.igualesAlLibro, true);
    // On a volume without extended attributes, such as FAT32, macOS keeps a file's attributes in an AppleDouble file
    // «._<name>» beside it, which starts with the AppleDouble magic number; only x.zip's may sit beside it.
    const appleDouble = readdirSync(lejos).filter((n) => n.startsWith("._"));
    for (const n of appleDouble) assert.equal(readFileSync(join(lejos, n)).readUInt32BE(0), 0x00051607, `${n} is an AppleDouble file`);
    assert.deepEqual(readdirSync(lejos).filter((n) => !appleDouble.includes(n)), ["x.zip"]);
    assert.ok(appleDouble.every((n) => n === "._x.zip"), `only x.zip has attributes beside it: ${appleDouble}`);
    assert.deepEqual(libroDelZip(join(lejos, "x.zip")).marcas, ["fila-0", "fila-1", "fila-2", "solo-en-el-wal"]);
    sinDescarte();
  } finally { rmSync(lejos, { recursive: true, force: true }); }
});

// ── the safety .zip of an import ──────────────────────────────────────────────────────────────────

test("an import over a ledger in use saves its rows first, and refuses when the backup folder is replaced meanwhile", async () => {
  const origen = carpeta("origen");
  poner(join(origen, "data/nuevo.json"), '{"importado":true}');
  const importar = (raiz, ganchos = {}) => importarDatos({ origen, raiz, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen, raiz }).sello, ganchos });

  const raiz = hogar();
  const soltar = await sostener(raiz);
  const r = await importar(raiz);
  assert.deepEqual(libroDelZip(r.antes), { marcas: ["fila-0", "fila-1", "fila-2", "solo-en-el-wal"], integro: "ok", enWal: false });
  assert.deepEqual(readdirSync(dirname(r.antes)), [r.antes.slice(dirname(r.antes).length + 1)]);
  await soltar();

  const otra = hogar();
  const soltarOtra = await sostener(otra);
  const fotoHogar = () => ["data/presupuesto.json", "config/preferencias.json", "output/reporte.txt", LIBRO, `${LIBRO}-wal`].map((f) => sha(readFileSync(rutaHogar(f, otra))));
  const antes = fotoHogar();
  const respaldos = join(otra, "antes-de-importar"), aparte = join(otra, "respaldos-apartados");
  const reemplazar = (p) => { if (p === "colocado") { renameSync(respaldos, aparte); mkdirSync(respaldos); } };
  await assert.rejects(importar(otra, { respaldo: { publicando: reemplazar } }), { codigo: "datos-destino-cambio" });
  assert.deepEqual(readdirSync(aparte), [], "the folder the backup was approved for holds no .zip and no temporary");
  assert.deepEqual(readdirSync(respaldos), [], "the folder that took its place holds nothing either");
  assert.deepEqual(fotoHogar(), antes, "the household is as it was");
  assert.ok(!readdirSync(otra).some((f) => f.startsWith(".finco-importar-")), "no staging folder was made");
  sinDescarte();
  await soltarOtra();
});

// ── the real program ──────────────────────────────────────────────────────────────────────────────

test("the program exports a ledger another process holds, and says «iguales a tu libro»", async () => {
  const arbol = carpeta("arbol");
  const aqui = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  cpSync(join(aqui, "scripts"), join(arbol, "scripts"), { recursive: true });
  cpSync(join(aqui, "db"), join(arbol, "db"), { recursive: true });
  hogar({ en: arbol });
  const soltar = await sostener(arbol);
  const salida = carpeta("salida");
  const r = spawnSync(process.execPath, [join(arbol, "scripts/datos.mjs"), "exportar", join(salida, "x.zip"), "-"], { encoding: "utf8", cwd: arbol });
  await soltar();
  const dicho = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.deepEqual([r.status, dicho.ok], [0, true], r.stderr);
  assert.match(dicho.texto, /^\d+ archivos, iguales a tu libro$/);
  assert.deepEqual(readdirSync(salida), ["x.zip"]);
  assert.deepEqual(libroDelZip(join(salida, "x.zip")).marcas, ["fila-0", "fila-1", "fila-2", "solo-en-el-wal"]);
  sinDescarte();
});
