// Two invented installations on one invented Mac, for the bridge between a finance household and the shared book of the
// administrator's parents. Each folder holds its own copy of this code, so each runs as its own installation and the bridge
// reaches the other one only through its command; the Mac's list of installations is a file named by FC_LISTA_INSTALACIONES.
// Every name, login, amount and row is invented. Used by the bridge tests and by the bridge's live proof.
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sembrarHogar } from "../fixtures/tablero-hogar/sembrar.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const LOGIN_ADMIN = "ana@ejemplo.test";
/** The finance household: the administrator and their partner. */
export const PERSONAS_PROPIO = [
  { persona: "titular", login: LOGIN_ADMIN, nombre: "Ana", rol: "capitan" },
  { persona: "pareja", login: "pau@ejemplo.test", nombre: "Pau", rol: "escritura" },
];
/** The parents' household: the same administrator and two siblings. */
export const PERSONAS_PADRES = [
  { persona: "titular", login: LOGIN_ADMIN, nombre: "Ana", rol: "capitan" },
  { persona: "beto", login: "beto@ejemplo.test", nombre: "Beto", rol: "escritura" },
  { persona: "carla", login: "carla@ejemplo.test", nombre: "Carla", rol: "escritura" },
];
/** The rows of the finance household's own statement that the bridge acts on. */
export const FILAS_DEL_PUENTE = Object.freeze({
  padres: { fecha: "2026-09-20", descripcion: "FARMACIA SINT MARCA-BANCO-7Q", monto_centavos: -180000 },
  hermano: { fecha: "2026-09-22", descripcion: "CINEPOLIS SINT MARCA-BANCO-7Q", monto_centavos: -45000 },
  transferencia: { fecha: "2026-09-25", descripcion: "SPEI RECIBIDO SINT MARCA-BANCO-7Q", monto_centavos: 60000 },
});
/** The text the bank prints in every bridge row: it must never reach the parents' household. */
export const MARCA_DEL_BANCO = "MARCA-BANCO-7Q";
/** The sender the bank names on the incoming transfer; «Beto» is a person of the parents' book. */
export const REMITENTE = "BETO EJEMPLO SINT";

const importar = (raiz, rel) => import(pathToFileURL(join(raiz, rel)).href);

/** Copies the tracked and untracked files of this working copy (what `git` does not ignore) into `destino`. */
export function copiarCodigo(destino) {
  const archivos = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: RAIZ, encoding: "utf8" }).split("\0").filter(Boolean);
  for (const rel of archivos) {
    const a = join(destino, rel);
    mkdirSync(dirname(a), { recursive: true });
    let s;
    try { s = lstatSync(join(RAIZ, rel)); } catch (e) { if (e.code === "ENOENT") continue; throw e; }
    if (s.isSymbolicLink()) symlinkSync(readlinkSync(join(RAIZ, rel)), a);
    else copyFileSync(join(RAIZ, rel), a);
  }
  return destino;
}

const escribirPrivado = (ruta, texto) => { mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 }); writeFileSync(ruta, texto, { mode: 0o600 }); };

/**
 * The finance household at `raiz`, a copy of the code: the board's complete invented household, plus one statement of a
 * debit account with the three bridge rows, their labels and the incoming transfer's sender.
 * Returns the `linea_hash` of each bridge row.
 */
export async function sembrarPropio(raiz) {
  const ledger = join(raiz, "data", "base_datos", "ledger.sqlite");
  mkdirSync(dirname(ledger), { recursive: true, mode: 0o700 });
  await sembrarHogar(ledger, { raiz });
  const L = await importar(raiz, "scripts/lib/ledger.mjs");
  const db = L.openLedger(ledger);
  const hashes = {};
  try {
    const sha = "f".repeat(64);
    const e = L.insertEstado(db, { institucion: "banco-sint", periodo: "2026-09", archivo: "debito.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    L.insertTransacciones(db, e, Object.values(FILAS_DEL_PUENTE).map((f) => ({ ...f, moneda: "MXN" })), sha);
    for (const [clave, f] of Object.entries(FILAS_DEL_PUENTE)) hashes[clave] = db.prepare("SELECT linea_hash FROM transaccion WHERE descripcion = ?").get(f.descripcion).linea_hash;
    db.prepare("INSERT INTO transferencia_detalle (estado_id, linea_hash, beneficiario, con_rastreo, lectura, fuente, lado) VALUES (?, ?, ?, 1, 'texto', 'ingesta', 'entrada')")
      .run(e, hashes.transferencia, REMITENTE);
  } finally { db.close(); }
  escribirPrivado(join(raiz, "data", "etiquetas.json"), JSON.stringify({ version: 1, marcas: [
    { linea_hash: hashes.padres, beneficiario: "padres", fecha: "2026-10-01" },
    { linea_hash: hashes.hermano, atribucion: "hermano", fecha: "2026-10-01" },
  ] }) + "\n");
  escribirPrivado(join(raiz, "data", "hogar", "personas.json"), JSON.stringify(PERSONAS_PROPIO) + "\n");
  return hashes;
}

/**
 * The parents' household at `raiz`, a copy of the code, started as a shared book by its own code: Ana, Beto and Carla linked to
 * their accounts, and one expense Beto paid among the three so the book already holds positions. Returns the book people's ids.
 */
export async function sembrarPadres(raiz, { ahora = "2026-10-01T18:00:00Z" } = {}) {
  escribirPrivado(join(raiz, "data", "hogar", "personas.json"), JSON.stringify(PERSONAS_PADRES) + "\n");
  const D = await importar(raiz, "scripts/lib/libro-disco.mjs");
  const ctx = D.contextoDelHogar(raiz);
  const admin = { persona: "titular", via: "mac" };
  D.iniciarLibro(ctx, admin);
  const hacer = (actor, acto) => {
    const s = D.simular(ctx, actor, acto);
    if (!s.ok) throw new Error(`sembrarPadres: ${acto.acto} ${s.motivo}`);
    const r = D.aplicar(ctx, actor, acto, s.token, ahora);
    if (!r.ok) throw new Error(`sembrarPadres: ${acto.acto} ${r.motivo}`);
  };
  for (const p of PERSONAS_PADRES) hacer(admin, { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` });
  const ids = Object.fromEntries(D.leerLibro(ctx, admin).personas.map((p) => [p.nombre, p.id]));
  hacer({ persona: "beto", via: "app" }, { acto: "gasto-anotar", fecha: "2026-09-15", concepto: "Súper de mamá", centavos: 120000, categoria: "Despensa", pagador_id: ids.Beto, prueba: "dicho" });
  return ids;
}

/**
 * Both installations under `base` and the Mac's list naming them (row 1 the finance household, row 2 the parents'). Sets
 * FC_LISTA_INSTALACIONES for this process, which is how the finance household finds the other folder.
 */
export async function armarDosHogares(base) {
  const propio = copiarCodigo(join(base, "propio")), padres = copiarCodigo(join(base, "padres"));
  const lista = join(base, "mac", "instalaciones.json");
  mkdirSync(dirname(lista), { recursive: true, mode: 0o700 });
  process.env.FC_LISTA_INSTALACIONES = lista;
  const I = await importar(RAIZ, "scripts/lib/instalaciones-hogar.mjs");
  I.registrarInstalacion(lista, { carpeta: propio, nombre: "Finanzas", fila: 1 });
  I.registrarInstalacion(lista, { carpeta: padres, nombre: "Papás", fila: 2 });
  const hashes = await sembrarPropio(propio);
  const ids = await sembrarPadres(padres);
  return { propio, padres, lista, hashes, ids };
}
