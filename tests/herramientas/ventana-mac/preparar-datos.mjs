// Builds the synthetic tree the window harness runs the real `datos` program against.
//   node preparar-datos.mjs arbol                       makes a NEW state folder under the system temp folder, with a copy
//                                                       of the code and an exported .zip (and a damaged one); prints its path
//   (the other two only act on the `arbol` of a state folder this script made: it carries a marker file)
//   node preparar-datos.mjs poblar <arbol>              made-up household data in the tree (a finco «in use»)
//   node preparar-datos.mjs vaciar <arbol>              the tree without data
//   node preparar-datos.mjs primera-vez <arbol>         the tree as a fresh install leaves it: only the empty ledger of its first open
//   node preparar-datos.mjs contador <arbol>            the invented household of the accountant's package (hogar-contador.mjs)
// Everything it writes is invented; nothing of the person's is read.
import { basename } from "node:path";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const [orden, destino] = process.argv.slice(2);
const MARCA = ".finco-arnes-propio";

/** Writes or deletes only inside a tree this script made: named `arbol`, beside the marker, under the system temp folder. */
function exigirPropio(arbol) {
  const real = realpathSync(arbol);
  const estado = dirname(real);
  if (basename(real) !== "arbol" || !existsSync(join(estado, MARCA)) || !estado.startsWith(`${realpathSync(tmpdir())}/`)) {
    console.error("preparar-datos: no es un árbol sintético de este arnés"); process.exit(2);
  }
  return real;
}

async function libs(arbol) {
  const l = (n) => import(pathToFileURL(join(arbol, "scripts/lib", n)).href);
  return { ...(await l("ledger.mjs")), ...(await l("guardia-esquema.mjs")), exportar: await l("datos-exportar.mjs") };
}

/** An import left half done keeps its folder; the next run of the harness starts from a tree without it. */
function sinImportacionesAMedias(arbol) {
  for (const n of readdirSync(arbol)) if (n.startsWith(".finco-importar-")) rmSync(join(arbol, n), { recursive: true, force: true });
}

async function poblar(codigo, hogar = codigo) {
  const { openLedger, migrate, MIGRACIONES_DEL_CODIGO } = await libs(codigo);
  // An earlier import leaves the household behind its pointer, which the program reads instead of data/ here: this
  // makes the tree an install «in use» WITHOUT a pointer, the first import of every existing install.
  for (const n of ["hogar-actual", "hogares"]) rmSync(join(hogar, n), { recursive: true, force: true });
  sinImportacionesAMedias(hogar);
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
  // An import leaves the household behind its pointer; if it stayed, the tree would still read as «in use».
  for (const n of ["data", "config", "output", "antes-de-importar", "hogar-actual", "hogares"]) rmSync(join(arbol, n), { recursive: true, force: true });
  sinImportacionesAMedias(arbol);
}

/** The first open of a fresh install runs the tree's own `crear-libro` (through `ops/app.sh abrir`) and leaves nothing else. */
function primeraVez(arbol) {
  vaciar(arbol);
  execFileSync(process.execPath, [join(arbol, "scripts/crear-libro.mjs")], { cwd: arbol, stdio: "ignore", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(arbol, "data/invocaciones-escritura.log") } });
}

/** Two people with their accounts and a year of statements, built by the tree's copy of the tests' own household. */
async function contador(arbol) {
  vaciar(arbol);
  const { hogarContador } = await import(pathToFileURL(join(arbol, "tests/herramientas/hogar-contador.mjs")).href);
  hogarContador({ en: arbol });
}

if (orden === "poblar") await poblar(exigirPropio(destino));
else if (orden === "contador") await contador(exigirPropio(destino));
else if (orden === "vaciar") vaciar(exigirPropio(destino));
else if (orden === "primera-vez") primeraVez(exigirPropio(destino));
else if (orden === "arbol") {
  const estado = mkdtempSync(join(tmpdir(), "finco-arnes-estado-"));
  writeFileSync(join(estado, MARCA), "");
  const arbol = join(estado, "arbol");
  mkdirSync(arbol, { recursive: true });
  cpSync(join(RAIZ, "scripts"), join(arbol, "scripts"), { recursive: true });
  cpSync(join(RAIZ, "db"), join(arbol, "db"), { recursive: true });
  // The accountant's package sorts movements with the categories, and its household is the tests' own.
  cpSync(join(RAIZ, "taxonomy.json"), join(arbol, "taxonomy.json"));
  mkdirSync(join(arbol, "tests/herramientas"), { recursive: true });
  cpSync(join(RAIZ, "tests/herramientas/hogar-contador.mjs"), join(arbol, "tests/herramientas/hogar-contador.mjs"));
  // The origin: a household exported by the real exporter (in the temp folder, where a ledger may be opened).
  const origen = mkdtempSync(join(tmpdir(), "finco-arnes-"));
  mkdirSync(join(origen, "config"), { recursive: true });
  writeFileSync(join(origen, "config/preferencias.json"), '{"sintetico":1}');
  const { exportar } = await libs(arbol);
  await poblar(arbol, origen);
  await exportar.exportarDatos({ raiz: origen, destino: join(estado, "origen.zip") });
  const zip = readFileSync(join(estado, "origen.zip"));
  writeFileSync(join(estado, "origen-malo.zip"), zip.subarray(0, zip.length - 40));
  // The same household as a plain folder with its fingerprint list: the second kind of source a person can pick.
  const { abrirZip } = await import(pathToFileURL(join(arbol, "scripts/lib/datos-zip.mjs")).href);
  const z = abrirZip(join(estado, "origen.zip"));
  for (const e of z.entradas) {
    mkdirSync(dirname(join(estado, "origen-carpeta", e.nombre)), { recursive: true });
    writeFileSync(join(estado, "origen-carpeta", e.nombre), z.leer(e));
  }
  z.cerrar();
  rmSync(origen, { recursive: true, force: true });
  // The backup finco itself saves for a home with settings but no ledger: the source of «No trae libro».
  const ajustes = mkdtempSync(join(tmpdir(), "finco-arnes-"));
  mkdirSync(join(ajustes, "config"), { recursive: true });
  writeFileSync(join(ajustes, "config/preferencias.json"), '{"sintetico":2}');
  await exportar.exportarDatos({ raiz: ajustes, destino: join(estado, "origen-ajustes.zip"), permitirSinDatos: true });
  rmSync(ajustes, { recursive: true, force: true });
  mkdirSync(join(estado, "salida"), { recursive: true });
  mkdirSync(join(estado, "casa/Library/Mobile Documents/com~apple~CloudDocs"), { recursive: true });
  cpSync(fileURLToPath(import.meta.url), join(estado, "preparar-datos.mjs"));
  cpSync(join(dirname(fileURLToPath(import.meta.url)), "importar-a-medias.mjs"), join(estado, "importar-a-medias.mjs"));
  console.log(estado);
} else { console.error("uso: preparar-datos.mjs arbol | poblar <arbol> | vaciar <arbol> | primera-vez <arbol> | contador <arbol>"); process.exit(2); }
