// The helpers the tests of `huecos-estado` share: synthetic ledgers on disk, the real CLI run against them,
// and the local app's «Confirmar un dato» page drawn from the same dispatch the receiver uses.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { estadoDeEntidad, indexar } from "../../scripts/lib/verificacion.mjs";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const MIGRATIONS = join(RAIZ, "db", "migrations");

export const HOY = "2026-09-20";

/**
 * «Confirmar un dato» como lo dibuja la app local (recibo 0319, FIC-100): el paso de Tu registro, pedido al MISMO
 * despacho que usa el receptor. Es la única superficie de huecos que queda.
 */
export async function paginaDeLaApp(ruta, store = null) {
  const { manejar } = await import("../../scripts/lib/app-local/app.mjs");
  const dir = dirname(ruta);
  const r = await manejar({ metodo: "GET", ruta: "/registro", consulta: {}, cuerpo: {}, ctx: {
    rutas: { db: ruta, sesiones: store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), estados: join(dir, "estados") },
    apagar() {},
  } });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  return r.cuerpo;
}

/** Un modelo en memoria con las cuatro clases de campo: verificado, vencido, declarado, nada. */
export function modeloDePrueba() {
  const tarjetas = [{ etiqueta: "Sint", saldo_centavos: 111111, limite_centavos: 222222, tasa: "33.3", corte: 5, pago: 20, cat: null, cat_supuesto: null }];
  const idx = indexar([
    // fresco ⇒ verificado
    { entidad: "tarjeta", etiqueta: "Sint", campo: "limite", fuente: "estado-de-cuenta", verificado_en: HOY },
    // `tarjeta.saldo` caduca a los 35 días: una marca de hace un año está VENCIDA
    { entidad: "tarjeta", etiqueta: "Sint", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2025-09-20" },
    // `declarado` se REGISTRA y no verifica
    { entidad: "tarjeta", etiqueta: "Sint", campo: "tasa", fuente: "declarado", verificado_en: HOY },
    // `corte` y `pago` no tienen marca: la ausencia es el default inseguro
  ]);
  const porEntidad = {
    tarjeta: estadoDeEntidad("tarjeta", tarjetas, idx, HOY),
    prestamo: [], cuenta: [], gasto_fijo: [], evento: [], ingreso: [], prestacion: [],
  };
  return { porEntidad, todos: Object.values(porEntidad).flat() };
}

export const campoDe = (est, etiqueta, campo) =>
  est.entidades.find((e) => e.etiqueta === etiqueta).campos.find((c) => c.campo === campo);

/**
 * Ledger sintético con CENTINELAS: cada cifra es un dígito repetido, irrepetible y fácil de
 * buscar en un texto. Si alguna aparece en la salida del CLI, se filtró un valor del capitán.
 * Se evitan las corridas de 10+ dígitos a propósito (tienen forma de número de cuenta y el
 * gate de privacidad las bloquearía en un commit).
 */
export async function ledgerSintetico(dir) {
  const { openLedger, migrate } = await import("../../scripts/lib/ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Tarjeta Sintetica", 1, 444444, 555555, "66.66", 7, 8, "banco-sintetico", "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sintetico", 999999, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sin Valor", null, "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)").run("Evento Sintetico", "x", "2026-12-01", "s1");
  db.close();
  return { ruta, centinelas: ["444444", "555555", "999999", "66.66", "4444.44", "5555.55", "9999.99"] };
}

export const correr = (args, ruta) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ["scripts/verificar.mjs", ...args, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }), err: "" };
  } catch (e) { return { code: e.status, out: String(e.stdout || ""), err: String(e.stderr || "") }; }
};

export const conDir = async (nombre, fn) => {
  const dir = mkdtempSync(join(tmpdir(), nombre));
  try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

/** Los bloques del plan, por INDENTACIÓN (no por una ventana de N líneas: lección 0186). */
export function bloquesDelTexto(texto) {
  const bloques = [];
  for (const l of texto.split("\n")) {
    if (/^ {2} *\d+ {2}/.test(l)) bloques.push([l]);
    else if (bloques.length && /^ {7}\S/.test(l)) bloques[bloques.length - 1].push(l);
  }
  return bloques;
}

/** `ops/verificar.sh` sobre un ledger sintético, sin escribir nada: stdin CERRADO (todo `read`
 *  trata el EOF como un NO explícito) y sin terminal, así que el carril de atestiguar se corta
 *  en `mostrar-valor`. Lo que se mide son las líneas que el guion imprime ANTES de eso. */
export function correrOps(n, ruta) {
  const r = spawnSync("sh", ["ops/verificar.sh", String(n)], {
    cwd: RAIZ, encoding: "utf8", input: "",
    env: { ...process.env, NODE_NO_WARNINGS: "1", FC_DB: ruta, FC_STORE: join(dirname(ruta), "s.jsonl") },
  });
  return String(r.stdout || "");
}

/** La CARA de un bloque del guion: sin el ordinal y sin la etiqueta, que son lo que ya distingue
 *  a dos gemelos por accidente. Es el mismo recorte de §RASTRO-PLAN (0196). */
export const caraOps = (salida, etq) => salida
  .replace(/^hueco \d+:/m, "hueco N:").replaceAll(etq, "ETQ")
  .replace(/verificar\.sh \d+/g, "verificar.sh N");
