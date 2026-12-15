// Builds the synthetic tree the window harness runs the real `datos` program against.
//   node preparar-datos.mjs arbol <carpeta-de-estado>   copy of the code + an exported .zip (and a damaged one)
//   node preparar-datos.mjs poblar <arbol>              made-up household data in the tree (a finco «in use»)
//   node preparar-datos.mjs vaciar <arbol>              the tree without data
// Everything it writes is invented; nothing of the person's is read.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const [orden, destino] = process.argv.slice(2);

async function libs(arbol) {
  const l = (n) => import(pathToFileURL(join(arbol, "scripts/lib", n)).href);
  return { ...(await l("ledger.mjs")), ...(await l("guardia-esquema.mjs")), exportar: await l("datos-exportar.mjs") };
}

async function poblar(codigo, hogar = codigo) {
  const { openLedger, migrate, MIGRACIONES_DEL_CODIGO } = await libs(codigo);
  const dir = join(hogar, "data");
  mkdirSync(join(dir, "base_datos"), { recursive: true });
  if (!existsSync(join(dir, "base_datos/ledger.sqlite"))) {
    const db = openLedger(join(dir, "base_datos/ledger.sqlite"));
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("CREATE TABLE prueba_sintetica (marca TEXT); INSERT INTO prueba_sintetica VALUES ('fila-0'),('fila-1')");
    db.close();
  }
  writeFileSync(join(dir, "presupuesto.json"), '{"sintetico":true}');
}

function vaciar(arbol) {
  for (const n of ["data", "config", "output", "antes-de-importar"]) rmSync(join(arbol, n), { recursive: true, force: true });
}

if (orden === "poblar") await poblar(destino);
else if (orden === "vaciar") vaciar(destino);
else if (orden === "arbol") {
  const estado = destino;
  const arbol = join(estado, "arbol");
  rmSync(arbol, { recursive: true, force: true });
  mkdirSync(arbol, { recursive: true });
  cpSync(join(RAIZ, "scripts"), join(arbol, "scripts"), { recursive: true });
  cpSync(join(RAIZ, "db"), join(arbol, "db"), { recursive: true });
  // The origin: a household exported by the real exporter (in the temp folder, where a ledger may be opened).
  const origen = mkdtempSync(join(tmpdir(), "finco-arnes-"));
  mkdirSync(join(origen, "config"), { recursive: true });
  writeFileSync(join(origen, "config/preferencias.json"), '{"sintetico":1}');
  const { exportar } = await libs(arbol);
  await poblar(arbol, origen);
  await exportar.exportarDatos({ raiz: origen, destino: join(estado, "origen.zip") });
  const zip = readFileSync(join(estado, "origen.zip"));
  writeFileSync(join(estado, "origen-malo.zip"), zip.subarray(0, zip.length - 40));
  rmSync(origen, { recursive: true, force: true });
  mkdirSync(join(estado, "salida"), { recursive: true });
  mkdirSync(join(estado, "casa/Library/Mobile Documents/com~apple~CloudDocs"), { recursive: true });
  cpSync(fileURLToPath(import.meta.url), join(estado, "preparar-datos.mjs"));
} else { console.error("uso: preparar-datos.mjs arbol|poblar|vaciar <carpeta>"); process.exit(2); }
