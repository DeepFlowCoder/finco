#!/usr/bin/env node
// exportar-beancount — el PUENTE: el ledger de este repo, rendido en formato beancount para que
// Fava sirva de superficie de consulta local (SPEC-finanzas§reporting · §tablero-familiar).
//
// Uso:
//   node scripts/exportar-beancount.mjs [--db <ruta>] [--salida <ruta>]
//
// UNA SOLA DIRECCIÓN, Y ES UNA PROPIEDAD DE CONSTRUCCIÓN, NO DE DISCIPLINA. El ledger se abre
// con `readOnly: true` — no se usa `openLedger`, que abre en lectura-escritura y crea el archivo
// si falta. Este proceso NO PUEDE escribir sqlite ni aunque alguien le agregue un INSERT. Nada
// vuelve: el `.beancount` no se lee de vuelta para decidir nada, y Fava se levanta con
// `--read-only`, que responde 401 a `PUT /api/source` y `PUT /api/add_entries`.
//
// NO ES UN SEGUNDO MODELO. No juzga, no cuadra, no deduplica, no clasifica: compone un texto con
// lo que el ledger YA declara. Todo lo que no esté declarado se OMITE y se CUENTA
// (`lib/puente-beancount.mjs`, PURO, que es donde viven las dos guardas y sus motivos).
//
// LEAK-SAFE EN LA TERMINAL: lo que se imprime son nombres de cuenta, motivos y CONTEOS. Jamás un
// importe, jamás una descripción. El ARCHIVO sí lleva las cifras — es el libro — y por eso nace
// en `output/` (gitignored) y el CLI se NIEGA a escribirlo donde git podría rastrearlo.
//
// Exit: 0 ok · 2 uso/banderas/salida rastreable · 3 no hay ledger que leer.

import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { closeSync, constants, existsSync, fchmodSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exigirLibroDelArbol } from "./lib/confinamiento.mjs";
import { leerAserciones } from "./lib/ledger.mjs";
import { libroBeancount, permisoDeSalida } from "./lib/puente-beancount.mjs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..");

// LISTA BLANCA (AGENTS.md): una bandera mal tecleada no puede caer al default y exportar otra
// base con exit 0 y salida de aspecto normal.
const BANDERAS = new Set(["db", "salida"]);
const args = parseArgsCLI("exportar-beancount", process.argv.slice(2), new Set(), BANDERAS);

const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), RAIZ);
const salida = resolve(args.salida || rutaHogar(join("output", "libro.beancount"), RAIZ));

// ── Guarda de salida: el archivo exportado NO puede acabar en un commit ─────────────────────
//
// SE JUZGA EL ARCHIVO QUE SE VA A ESCRIBIR, NO LA RUTA QUE SE PIDIÓ. Juzgar la ruta pedida tenía
// un agujero medido: un SYMLINK en la HOJA (`output/libro.beancount` → `../docs/algo.beancount`)
// hace que `git check-ignore` conteste «ignorada» —evalúa `output/`— mientras la escritura sigue
// el enlace y deja el libro entero en territorio trackeado. Por eso: (1) una hoja que es enlace
// se niega por su nombre, (2) la decisión corre sobre la ruta REAL, y (3) la escritura usa
// `O_NOFOLLOW`, que es lo que cierra la ventana entre decidir y escribir.

/** ¿La hoja es un symlink? `false` si no existe (el caso normal); `null` si no se pudo mirar. */
function hojaSymlink(p) {
  try { return lstatSync(p).isSymbolicLink(); }
  catch (e) { return e?.code === "ENOENT" ? false : null; }
}

/**
 * La ruta REAL: resuelve el ancestro más profundo que EXISTE y le vuelve a pegar lo que falta.
 * Así un `output/` que sea enlace a un directorio trackeado se juzga por donde apunta, y no hace
 * falta crear ningún directorio antes de decidir (una negativa no debe dejar rastro).
 */
function resolverRuta(p) {
  const pendientes = [];
  let actual = p;
  for (;;) {
    try { return join(realpathSync(actual), ...pendientes); }
    catch {
      const padre = dirname(actual);
      if (padre === actual) return null;
      pendientes.unshift(basename(actual));
      actual = padre;
    }
  }
}

const git = (...a) => { try { return execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim(); } catch { return null; } };
const raizGit = git("rev-parse", "--show-toplevel");
const esSymlink = hojaSymlink(salida);
const rutaResuelta = resolverRuta(salida);
// `check-ignore` sale 0 si la ruta está ignorada, 1 si no. Cualquier otra cosa (git ausente,
// ruta fuera del repo, error) es NO MEDIBLE, y `permisoDeSalida` lo trata como ciego, no verde.
let ignorada = null;
if (raizGit && rutaResuelta) {
  try { execFileSync("git", ["check-ignore", "-q", rutaResuelta], { cwd: RAIZ, stdio: "ignore" }); ignorada = true; }
  catch (e) { ignorada = e?.status === 1 ? false : null; }
}
const permiso = permisoDeSalida({ rutaResuelta, raizGit, ignoradaPorGit: ignorada, hojaEsSymlink: esSymlink });
if (!permiso.ok) {
  console.error(`exportar-beancount: RECHAZADO [${permiso.motivo}]`);
  console.error("  el libro exportado lleva montos y descripciones REALES (clase raw-data):");
  console.error("  sólo se escribe donde git no lo puede rastrear (p. ej. output/, gitignored).");
  if (permiso.motivo === "salida-es-symlink") {
    console.error("  la salida es un ENLACE: se juzgaría una ruta y se escribiría en otra.");
  }
  process.exit(2);
}

if (!existsSync(dbPath)) {
  console.error(`exportar-beancount: no hay ledger en '${dbPath}' — nada que exportar.`);
  process.exit(3);
}

// El libro tiene que ser de ESTE árbol (SPEC-privacy-finanzas§4). Este CLI no pasa por
// `openLedger` —a propósito: abre read-write y crearía el fichero— así que la guarda del
// chokepoint no lo ve, y sin esta línea exportaba el libro REAL de otra copia del repo
// entero a `output/`. MEDIDO el 2026-09-19: 1874 movimientos, 366 KB. Un `readOnly:true`
// protege el ORIGEN, no dice nada sobre de quién es.
exigirLibroDelArbol(dbPath, "exportar-beancount");

// ── Lectura. READ-ONLY, y las tres consultas degradan con gracia a un esquema más viejo ──────
const db = new DatabaseSync(dbPath, { readOnly: true });
const columnas = (tabla) => { try { return db.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name); } catch { return []; } };
const colsTx = columnas("transaccion");
const recon = (c) => (colsTx.includes(c) ? `t.${c}` : `NULL AS ${c}`);
const movimientos = colsTx.length
  ? db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo, ec.origen_sha256 AS origen_sha256,
              t.fecha AS fecha, t.descripcion AS descripcion, t.monto_centavos AS monto_centavos,
              t.moneda AS moneda, ${recon("reconstruida_importe_por")}, ${recon("reconstruida_resto_por")},
              ${recon("adoptada_de")}
         FROM transaccion t JOIN estado_cuenta ec ON ec.id = t.estado_id
        ORDER BY ec.institucion, t.fecha, t.ordinal, t.id`,
    ).all()
  : [];
// El CAJÓN de §D1 NO entra al libro: son renglones que el propio banco excluyó de su total, y
// dentro de beancount entrarían a todos los reportes de Fava — justo lo que la migración 0022
// existe para impedir. Se CUENTA para que la ausencia no sea silenciosa.
let fueraDeDetalle = 0;
try { fueraDeDetalle = db.prepare("SELECT COUNT(*) AS n FROM movimiento_fuera_de_detalle").get().n; } catch { fueraDeDetalle = 0; }
const aserciones = leerAserciones(db);
db.close();

const { texto, censo } = libroBeancount({ movimientos, aserciones, fueraDeDetalle });

// ── La escritura, que NO puede ser redirigida ───────────────────────────────────────────────
//
// `O_NOFOLLOW` hace que abrir FALLE (ELOOP) si la hoja es un enlace, en vez de seguirlo. Es la
// SEGUNDA capa: la primera (negarse por nombre) mira el disco ANTES de decidir, y entre ese
// momento y éste hay una ventana. Acá la comprobación y la apertura son el MISMO acto del
// sistema operativo, así que un enlace que aparezca en esa ventana produce un fallo RUIDOSO y
// cero bytes escritos — nunca un libro en el directorio equivocado.
//
// LO QUE ESTA CAPA NO CUBRE, DECLARADO: `O_NOFOLLOW` sólo gobierna el ÚLTIMO componente. Si en
// esa misma ventana alguien cambia un DIRECTORIO de la ruta por un enlace, la escritura lo
// seguiría. Node no expone `openat`/`RESOLVE_BENEATH`, que es lo único que lo cerraría de raíz;
// lo que sí se hace es COMPROBARLO DESPUÉS y, si el archivo no quedó donde se juzgó, borrarlo y
// gritar. Requiere un escritor concurrente dentro del árbol, y deja de ser una fuga silenciosa.
tomarHogarParaEscribir([rutaResuelta], "exportar-beancount", "exportar-beancount");
mkdirSync(dirname(rutaResuelta), { recursive: true });
let fd;
try {
  fd = openSync(rutaResuelta, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  fchmodSync(fd, 0o600);
  writeSync(fd, texto);
} catch (e) {
  console.error(`exportar-beancount: RECHAZADO [escritura-no-segura] ${e?.code ?? "desconocido"}`);
  console.error("  la salida dejó de ser un archivo normal entre la comprobación y la escritura.");
  process.exit(2);
} finally {
  if (fd !== undefined) closeSync(fd);
}
const quedo = resolverRuta(rutaResuelta);
if (quedo !== rutaResuelta) {
  try { unlinkSync(rutaResuelta); } catch { /* ya no está donde se creyó */ }
  console.error("exportar-beancount: RECHAZADO [salida-se-movio] el libro no quedó donde se juzgó.");
  process.exit(2);
}
const salidaFinal = rutaResuelta;

// ── Censo, leak-safe: nombres, motivos y conteos ─────────────────────────────────────────────
console.log(`libro escrito: ${salidaFinal}`);
console.log(`cuentas: ${censo.cuentas.length} · movimientos: ${censo.movimientos} · cajón §D1 fuera: ${censo.fueraDeDetalle}`);
for (const c of censo.cuentas) {
  console.log(`  ${c.cuenta}  (${c.institucion}) · ${c.movimientos} mov · aserción de saldo: ${c.asercion ? "sí" : "NO"}`);
}
for (const o of censo.omitidas) console.log(`  OMITIDA  ${o.institucion}  [${o.motivo}]`);
for (const s of censo.sinAsercion) console.log(`  sin aserción  ${s.institucion}  [${s.motivo}]`);
if (censo.fueraDeDetalle) console.log(`  ${censo.fueraDeDetalle} renglón(es) del cajón §D1 NO entraron (el banco los excluyó de su total).`);
console.log("");
console.log("El juez sigue siendo este repo: `bean-check` NO cuadra estados contra documentos.");
console.log("Para mirarlo:  fava --read-only --incognito --host 127.0.0.1 <ruta del libro>");
