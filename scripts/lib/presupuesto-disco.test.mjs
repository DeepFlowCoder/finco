// Public loading and composition must preserve declared account ownership.
// Invented fixtures only; never opens the operator's ledger or declarations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones, insertDetallesDeTransferencia, insertTerminaciones, reemplazarActividadProvisional } from "./ledger.mjs";
import { leerCategorizacion, componerLedger, gastoPorMesDelLedger } from "./presupuesto-disco.mjs";
import { leerLedger, armarInsumos, componer } from "./acciones/comun.mjs";
import { filasDeGasto } from "./gasto-modelo.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TAX = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques", TAR = "banco-sintetico/tarjeta";
const LOCAL = { version: 1, reglas: [], cuentas_propias: [{ terminacion: "5555" }], nombres_propios: [{ participante: "Uno", nombre: "Persona Ejemplo Sintetica" }] };
const ROWS = [
  ["severance", DEB, "01", "ABONO TRANSFERENCIA SPEI SINTETICO", 900000, null],
  ["to-yield", DEB, "02", "PAGO TRANSFERENCIA SPEI HORA 10:00:00", -800000, { terminacion: "5555" }],
  ["return", DEB, "08", "ABONO TRANSFERENCIA SPEI HORA 11:00:00", 200000, { beneficiario: "Persona Ejemplo Sintetica", lado: "entrada" }],
  ["interest", DEB, "09", "ABONO INTERESES INVERSION PLAZO SINTETICO", 1000, null],
  ["purchase", DEB, "10", "SUPERMERCADO SINTETICO", -30000, null],
  ["card-purchase", TAR, "11", "COMPRA SUPERMERCADO SINTETICO", -40000, null],
  ["card-payment", DEB, "12", "PAGO TRANSFERENCIA SPEI HORA 12:00:00", -40000, { terminacion: "4321" }],
  ["card-payment-in", TAR, "12", "SU PAGO GRACIAS", 40000, null],
  ["refund", DEB, "13", "ABONO REEMBOLSO SINTETICO", 5000, null],
  ["unknown", TAR, "14", "GRANCOMPRA QZXW SINTETICA", -600000, null],
];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "presupuesto-ownership-"));
  const db = openLedger(join(dir, "l.sqlite")); migrate(db, join(ROOT, "db", "migrations"));
  db.prepare("INSERT INTO participante(nombre,sesion_id) VALUES (?,?)").run("Uno", "s1");
  const labels = new Map();
  for (const [inst, conv] of [[DEB, "activo"], [TAR, "deuda"]]) {
    const sha = createHash("sha256").update(inst).digest("hex");
    const id = insertEstado(db, { institucion: inst, periodo: "2026-09", archivo: "sintetico.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    const rows = ROWS.filter(r => r[1] === inst);
    insertTransacciones(db, id, rows.map(r => ({ fecha: `2026-09-${r[2]}`, descripcion: r[3], monto_centavos: r[4], moneda: "MXN" })), sha);
    db.prepare("INSERT INTO asercion_saldo(institucion,periodo,convencion,saldo_cierre_centavos,origen_sha256,fuente,creada_en) VALUES (?,'2026-09',?,0,?,'documento','2026-10-01T00:00:00Z')").run(inst, conv, sha);
    const saved = db.prepare("SELECT id,linea_hash FROM transaccion WHERE estado_id=? ORDER BY ordinal").all(id);
    rows.forEach((r, i) => labels.set(saved[i].id, r[0]));
    insertDetallesDeTransferencia(db, id, rows.flatMap((r, i) => r[5] ? [{ linea_hash: saved[i].linea_hash, ...r[5] }] : []), { fuente: "ingesta", lectura: "texto" });
    if (inst === TAR) insertTerminaciones(db, id, [{ terminacion: "4321", rol: "titular" }]);
  }
  const localPath = join(dir, "local.json"), storePath = join(dir, "overrides.json");
  writeFileSync(localPath, JSON.stringify(LOCAL));
  return { dir, db, labels, localPath, storePath, close() { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const load = f => leerCategorizacion({ raiz: f.dir, localPath: f.localPath, storePath: f.storePath });
const categories = (filas, labels) => Object.fromEntries(filas.map(f => [labels.get(f.id), f.categoria]));
test("public loader retains the complete validated ownership contract", () => {
  const f = fixture(); try { assert.deepEqual(load(f).local, LOCAL); } finally { f.close(); }
});
test("spending and categorization compose identical ownership, purchases and income", () => {
  const f = fixture(); try {
    const read = load(f); assert.equal(read.ok, true);
    const direct = componer(armarInsumos({ tax: TAX, local: LOCAL, ledger: leerLedger(f.db), hoy: "2026-11-13" }));
    const actual = componerLedger(f.db, { ...read, hoy: "2026-11-13" });
    assert.deepEqual(categories(actual.filas, f.labels), categories(direct.filas, f.labels));
    const cats = categories(actual.filas, f.labels);
    for (const k of ["to-yield", "return"]) assert.equal(cats[k], "mecanica.traspaso-propio");
    for (const k of ["card-payment", "card-payment-in"]) assert.equal(cats[k], "mecanica.pago-deuda");
    assert.equal(cats.severance, "ingreso.transferencia");
    assert.equal(cats.interest, "ingreso.rendimientos"); assert.equal(cats.refund, "ingreso.reembolso");
    assert.deepEqual(filasDeGasto(actual.filas, TAX).map(r => f.labels.get(r.id)).sort(), ["card-purchase", "purchase", "unknown"]);
    const monthly = gastoPorMesDelLedger(f.db, { raiz: f.dir, localPath: f.localPath, storePath: f.storePath, hoy: "2026-11-13" });
    assert.equal(monthly.ok, true);
  } finally { f.close(); }
});
test("unknown ownership remains visible; a missing declaration never invents a transfer", () => {
  const f = fixture(); try {
    writeFileSync(f.localPath, JSON.stringify({ version: 1, reglas: [] }));
    const read = load(f); const actual = componerLedger(f.db, { ...read, hoy: "2026-11-13" });
    assert.equal(categories(actual.filas, f.labels)["to-yield"], "sin-categoria");
    assert.equal(filasDeGasto(actual.filas, TAX).some(r => f.labels.get(r.id) === "to-yield"), true);
  } finally { f.close(); }
});
test("provisional activity preserves declared transfers and card payment evidence in public spending composition", () => {
  const f = fixture(); try {
    reemplazarActividadProvisional(f.db, {
      archivo: "export-sintetico.csv", origen_sha256: "a".repeat(64),
      ingerido_en: "2026-10-03T00:00:00Z", institucion: TAR,
    }, [{ fecha: "2026-10-02", descripcion: "SUPERMERCADO PROVISIONAL SINTETICO", monto_centavos: -2000 }]);
    const actual = componerLedger(f.db, { ...load(f), hoy: "2026-11-13" });
    const cats = categories(actual.filas, f.labels);
    for (const k of ["to-yield", "return"]) assert.equal(cats[k], "mecanica.traspaso-propio");
    for (const k of ["card-payment", "card-payment-in"]) assert.equal(cats[k], "mecanica.pago-deuda");
    const expenses = filasDeGasto(actual.filas, TAX);
    assert.deepEqual(expenses.filter(r => f.labels.has(r.id)).map(r => f.labels.get(r.id)).sort(), ["card-purchase", "purchase", "unknown"]);
    assert.ok(expenses.some(r => r.descripcion === "SUPERMERCADO PROVISIONAL SINTETICO"));
  } finally { f.close(); }
});
test("invalid ownership declarations are rejected rather than silently omitted", () => {
  const f = fixture(); try {
    writeFileSync(f.localPath, JSON.stringify({ ...LOCAL, cuentas_propias: "invalid" }));
    assert.deepEqual({ ok: load(f).ok, motivo: load(f).motivo }, { ok: false, motivo: "local-invalido" });
  } finally { f.close(); }
});
