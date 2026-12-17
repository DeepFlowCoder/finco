// Intent: importing into a fresh install, whose ledger is the empty one its first open created, takes ONE «sí»: that
// ledger is not data in use, so the window does not say «Ya tienes datos en finco» and no .zip of it is saved. Anything
// the person made (a row, a row still in the write-ahead log, another file) keeps the second «sí» and the saved .zip,
// and so does a ledger that cannot be read. Synthetic households only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "datos-libro-vacio-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./datos-importar.mjs";
import { raizHogar, DIARIO_DE_MIGRACION } from "./hogar-unidad.mjs";
import { hogarConDatos } from "./acciones/datos.mjs";

const base = mkdtempSync(join(tmpdir(), "datos-libro-vacio-"));
after(() => rmSync(base, { recursive: true, force: true }));
const AHORA = new Date("2026-12-17T18:00:00Z");
let n = 0;
const carpeta = (nombre) => { const d = join(base, `${nombre}-${n++}`); mkdirSync(d, { recursive: true }); return d; };
const poner = (p, texto) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, texto, { mode: 0o600 }); };
const importa = (o) => importarDatos({ ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: o.origen, raiz: o.raiz }).sello, ...o });
const respaldos = (raiz) => (existsSync(join(raiz, "antes-de-importar")) ? readdirSync(join(raiz, "antes-de-importar")) : []);

/** What the first open leaves (`crear-libro`: a migrated ledger, nothing else) plus what belongs to the installation. */
function primeraVez(nombre) {
  const raiz = carpeta(nombre);
  const db = openLedger(join(raiz, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  mkdirSync(join(raiz, "data/estados_cuenta"), { recursive: true });
  poner(join(raiz, "data/invocaciones-escritura.log"), "crear-libro\n");
  poner(join(raiz, "data/version-instalada.json"), '{"actual":{"version":"v1.7"},"anterior":null}');
  poner(join(raiz, "data/tablero/sesiones.json"), "sesion-de-este-aparato");
  return raiz;
}

/** A made-up household exported by the real exporter: the .zip a person picks. */
async function origen() {
  const raiz = carpeta("origen");
  const db = openLedger(join(raiz, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.prepare("INSERT INTO cuenta (etiqueta, institucion) VALUES (?, ?)").run("Cuenta sintetica", "Banco inventado");
  db.close();
  poner(join(raiz, "config/preferencias.json"), '{"sintetico":1}');
  const zip = join(carpeta("salida"), "origen.zip");
  await exportarDatos({ raiz, destino: zip, ahora: AHORA });
  return zip;
}

const cuentaEn = (raiz) => {
  const db = new DatabaseSync(join(raizHogar(raiz), LIBRO), { readOnly: true });
  try { return db.prepare("SELECT etiqueta FROM cuenta").all().map((f) => f.etiqueta); } finally { db.close(); }
};

test("a fresh install's empty ledger is not data in use: no second «sí», no saved .zip, and the import lands", async () => {
  const zip = await origen();
  const v = primeraVez("primera-vez");
  const visto = inspeccionarOrigen({ origen: zip, raiz: v });
  assert.deepEqual([visto.enUso.libro, visto.enUso.archivos, visto.enUso.vacio], [true, 1, true]);
  const r = await importa({ origen: zip, raiz: v });
  assert.equal(r.antes, null, "nothing of the person's was there to save");
  assert.deepEqual(respaldos(v), []);
  assert.deepEqual(cuentaEn(v), ["Cuenta sintetica"]);
});

test("anything the person made keeps the second «sí» and the saved .zip", async () => {
  const zip = await origen();
  const casos = {
    "a row in the ledger": (raiz) => {
      const db = openLedger(join(raiz, LIBRO));
      db.prepare("INSERT INTO cuenta (etiqueta) VALUES ('Mi cuenta')").run();
      db.close();
    },
    "a setting beside the empty ledger": (raiz) => poner(join(raiz, "config/preferencias.json"), '{"mio":1}'),
    "a report beside the empty ledger": (raiz) => poner(join(raiz, "output/reporte.txt"), "reporte\n"),
  };
  for (const [caso, hacer] of Object.entries(casos)) {
    const v = primeraVez("con-algo");
    hacer(v);
    assert.equal(inspeccionarOrigen({ origen: zip, raiz: v }).enUso.vacio, false, caso);
    const r = await importa({ origen: zip, raiz: v });
    assert.ok(r.antes && respaldos(v).length === 1, `${caso}: the .zip of what was there is saved`);
  }
});

test("a row still in the ledger's write-ahead log counts, read as sqlite reads it", async () => {
  const zip = await origen();
  const v = primeraVez("wal");
  const db = openLedger(join(v, LIBRO));
  try {
    db.exec("PRAGMA wal_autocheckpoint=0; PRAGMA journal_mode=WAL; INSERT INTO cuenta (etiqueta) VALUES ('solo en el log')");
    assert.ok(existsSync(join(v, `${LIBRO}-wal`)));
    assert.equal(inspeccionarOrigen({ origen: zip, raiz: v }).enUso.vacio, false);
  } finally { db.close(); }
});

test("a ledger that cannot be read as finco's is never taken as empty", async () => {
  const zip = await origen();
  const casos = {
    "not a database": (p) => writeFileSync(p, Buffer.alloc(4096, 7)),
    "a database without finco's migration log": (p) => { const d = new DatabaseSync(p); d.exec("CREATE TABLE otra (x)"); d.close(); },
    // A table with no index reads empty once its page says it holds no cell; only the integrity check sees the lost row.
    "a damaged ledger whose one row no longer reads": (p) => {
      const d = openLedger(p);
      migrate(d, MIGRACIONES_DEL_CODIGO);
      d.prepare("INSERT INTO participante (nombre, sesion_id) VALUES ('Persona sintetica', 's')").run();
      const { rootpage } = d.prepare("SELECT rootpage FROM sqlite_master WHERE name = 'participante'").get();
      const tamano = d.prepare("PRAGMA page_size").get().page_size;
      d.close();
      const bytes = readFileSync(p);
      bytes.writeUInt16BE(0, (rootpage - 1) * tamano + 3);
      writeFileSync(p, bytes);
      const leido = new DatabaseSync(p, { readOnly: true });
      try { assert.equal(leido.prepare("SELECT 1 FROM participante").get(), undefined, "the damage hides the row"); } finally { leido.close(); }
    },
  };
  for (const [caso, hacer] of Object.entries(casos)) {
    const v = carpeta("ilegible");
    mkdirSync(join(v, "data/base_datos"), { recursive: true });
    hacer(join(v, LIBRO));
    assert.equal(inspeccionarOrigen({ origen: zip, raiz: v }).enUso.vacio, false, caso);
  }
});

test("a row added after the look is a change: the one «sí» never covered it, and nothing is replaced", async () => {
  const zip = await origen();
  const v = primeraVez("cambia");
  const visto = inspeccionarOrigen({ origen: zip, raiz: v });
  assert.equal(visto.enUso.vacio, true);
  const db = openLedger(join(v, LIBRO));
  db.prepare("INSERT INTO cuenta (etiqueta) VALUES ('Anotada despues')").run();
  db.close();
  await assert.rejects(importarDatos({ origen: zip, raiz: v, sello: visto.sello, ahora: AHORA, comprobarApp: () => {} }), { codigo: "datos-cambio-origen" });
  assert.deepEqual(cuentaEn(v), ["Anotada despues"]);
  assert.deepEqual(respaldos(v), []);
});

// FINC-44: «Tu registro» says «Tu registro está vacío» only over a household the importer would also take as empty, so the
// welcome and the import's second «sí» never disagree; a household it cannot read keeps the plain welcome.
test("«Tu registro» judges the household with the importer's judge, and a doubt answers that nothing is there", async () => {
  const zip = await origen();
  const casos = {
    "the fresh install's empty ledger": [() => {}, false],
    "a fixed expense but no account, card or loan": [(raiz) => {
      const db = openLedger(join(raiz, LIBRO));
      db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos) VALUES ('Renta sintetica', 100)").run();
      db.close();
    }, true],
    "a setting beside the empty ledger": [(raiz) => poner(join(raiz, "config/preferencias.json"), '{"mio":1}'), true],
  };
  for (const [caso, [hacer, conDatos]] of Object.entries(casos)) {
    const v = primeraVez("registro");
    hacer(v);
    assert.equal(hogarConDatos(v), conDatos, caso);
    assert.equal(inspeccionarOrigen({ origen: zip, raiz: v }).enUso.vacio, !conDatos, `${caso}: the importer agrees`);
  }
  const aMedias = primeraVez("migracion-a-medias");
  poner(join(aMedias, DIARIO_DE_MIGRACION), "{}");
  assert.throws(() => inspeccionarOrigen({ origen: zip, raiz: aMedias }), { codigo: "hogar-migracion-pendiente" });
  assert.equal(hogarConDatos(aMedias), false);
  assert.equal(hogarConDatos(null), false);
});
