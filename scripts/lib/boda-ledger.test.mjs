// tanda: rapida
// boda-ledger.test — la liga entre el ledger (`gasto.boda`) y la foto de la boda (`boda_pago`):
// nunca se suman, y un pago marcado EN o DESPUÉS del día de la foto la delata como vieja.
// Material SINTÉTICO: hashes, fechas y montos inventados.
//
// Correr: node --test scripts/lib/boda-ledger.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pagosDeBodaEnLedger, estadoDeLaFoto, lineasDeLaFoto, CATEGORIA_BODA, ESTADOS_DE_FOTO } from "./boda-ledger.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const TAX = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const H = (c) => c.repeat(64);
const MOV = [
  { fecha: "2026-01-10", linea_hash: H("a"), monto_centavos: -500000 },
  { fecha: "2026-03-01", linea_hash: H("b"), monto_centavos: -300000 },
  { fecha: "2026-03-02", linea_hash: H("c"), monto_centavos: 250000 }, // un ABONO marcado: contradicho
  { fecha: "2026-03-03", linea_hash: H("d"), monto_centavos: -9900 },  // sin marcar
];
const STORE = { version: 1, overrides: [H("a"), H("b"), H("c")].map((linea_hash) => ({ linea_hash, categoria: CATEGORIA_BODA })) };

test("§BL-1 · los pagos de la boda son los overrides a gasto.boda sobre un CARGO; un abono marcado se cuenta aparte", () => {
  const r = pagosDeBodaEnLedger({ tax: TAX, store: STORE, movimientos: MOV });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pagos.map((p) => p.fecha), ["2026-01-10", "2026-03-01"]);
  assert.equal(r.contradichos, 1);
  assert.deepEqual(pagosDeBodaEnLedger({ tax: TAX, store: null, movimientos: MOV }).pagos, [], "sin store no hay marcados");
});

test("§BL-2 · FAIL-CLOSED: si gasto.boda gana reglas (o deja de ser solo_override) los overrides dejan de ser TODO, y se NIEGA", () => {
  const conRegla = { ...TAX, categorias: TAX.categorias.map((c) => (c.id === CATEGORIA_BODA ? { ...c, reglas: ["boda"] } : c)) };
  assert.equal(pagosDeBodaEnLedger({ tax: conRegla, store: STORE, movimientos: MOV }).motivo, "categoria-no-solo-override");
  const sinFlag = { ...TAX, categorias: TAX.categorias.map((c) => (c.id === CATEGORIA_BODA ? { ...c, solo_override: undefined } : c)) };
  assert.equal(pagosDeBodaEnLedger({ tax: sinFlag, store: STORE, movimientos: MOV }).motivo, "categoria-no-solo-override");
  const sinCat = { ...TAX, categorias: TAX.categorias.filter((c) => c.id !== CATEGORIA_BODA) };
  assert.equal(pagosDeBodaEnLedger({ tax: sinCat, store: STORE, movimientos: MOV }).motivo, "sin-categoria-boda");
});

test("§BL-3 · la foto: un pago del MISMO día o posterior la marca posiblemente vieja; anteriores no; los cuatro estados", () => {
  const { pagos } = pagosDeBodaEnLedger({ tax: TAX, store: STORE, movimientos: MOV });
  const vieja = estadoDeLaFoto({ importadoEn: "2026-03-01", pagos });
  assert.equal(vieja.estado, "posiblemente-vieja");
  assert.equal(vieja.posteriores, 1, "el pago del mismo día de la foto cuenta como posterior");
  assert.equal(vieja.salido_centavos, 800000);
  assert.equal(vieja.posteriores_centavos, 300000);
  assert.equal(estadoDeLaFoto({ importadoEn: "2026-03-02", pagos }).estado, "sin-pagos-posteriores");
  assert.equal(estadoDeLaFoto({ importadoEn: "2026-03-02", pagos: [] }).estado, "sin-pagos-marcados");
  assert.equal(estadoDeLaFoto({ importadoEn: null, pagos }).estado, "sin-foto");
  assert.equal(estadoDeLaFoto({ importadoEn: "ayer", pagos }).estado, "sin-foto");
  for (const e of ESTADOS_DE_FOTO) assert.ok(lineasDeLaFoto({ estado: e, marcados: 2, posteriores: 1 }).length >= 1, e);
});

test("§BL-4 · la redacción no lleva un solo monto, y el aviso nombra la cura", () => {
  const { pagos } = pagosDeBodaEnLedger({ tax: TAX, store: STORE, movimientos: MOV });
  const txt = lineasDeLaFoto(estadoDeLaFoto({ importadoEn: "2026-01-01", pagos })).join("\n");
  assert.match(txt, /2 de 2 pago\(s\) gasto\.boda/);
  assert.match(txt, /ops\/actualizar-boda\.sh/);
  assert.ok(!/5,000|500000|3,000|300000|8,000|800000/.test(txt), "un monto en la redacción");
  assert.match(lineasDeLaFoto(null, { motivo: "store-ilegible" })[0], /no se pudo medir.*store-ilegible/, "ilegible no es «cero pagos»");
});

test("§BL-5 · NINGÚN consumidor suma las dos: quien lee la foto no lee categorías, y quien suma categorías no lee la foto", () => {
  const leer = (f) => readFileSync(join(ROOT, "scripts", f), "utf8");
  for (const f of ["lib/compromisos.mjs", "lib/escenarios-prestamo.mjs", "lib/abono-deuda.mjs"]) {
    assert.ok(!/categoriz|gasto\.boda|reclasificaciones/.test(leer(f)), `${f} (lee la foto) mira el ledger categorizado`);
  }
  for (const f of ["lib/reconciliar.mjs", "reconciliar.mjs"]) {
    assert.ok(!/boda_pago|leerBodaPagos/.test(leer(f)), `${f} (suma categorías) lee la foto de la boda`);
  }
});

// ---------------------------------------------------------------- los dos CLIs, en vivo
function ledgerConFoto(dir, importadoEn) {
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const e = insertEstado(db, { institucion: "_cuentas/banco-sintetico/cheques", periodo: "2026-03", archivo: "d.pdf", origen_sha256: H("e"), formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha: "2026-03-05", descripcion: "SPEI ENVIADO PERSONA SINTETICA", monto_centavos: -500000, moneda: "MXN" },
    { fecha: "2026-03-20", descripcion: "SPEI ENVIADO PERSONA SINTETICA", monto_centavos: -300000, moneda: "MXN" },
  ], H("e"));
  db.prepare("INSERT INTO boda_pago (proveedor, restante_centavos, observacion, fecha_estimada, regla_fecha, importado_en) VALUES (?,?,?,?,?,?)")
    .run("PROVEEDOR SINTETICO", 700000, "1 semana antes", "2026-04-10", "semanas-antes", importadoEn);
  const hashes = db.prepare("SELECT linea_hash FROM transaccion ORDER BY fecha").all().map((r) => r.linea_hash);
  db.close();
  return { ruta, hashes };
}
const node = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });

test("§BL-CLI · boda --estado y compromisos dicen lo MISMO: ningún marcado → la puerta; uno posterior a la foto → el aviso", () => {
  const dir = mkdtempSync(join(tmpdir(), "bodaled-"));
  try {
    const { ruta, hashes } = ledgerConFoto(dir, "2026-03-10");
    const store = join(dir, "recl.json");
    const estado = () => node(["scripts/boda.mjs", "--estado", "--db", ruta, "--reclasificaciones", store]);
    const comp = () => node(["scripts/compromisos.mjs", "--db", ruta, "--reclasificaciones", store, "--msi-dir", join(dir, "no-hay")]);
    let e = estado();
    assert.equal(e.status, 0, e.stderr);
    assert.match(e.stdout, /ningún movimiento marcado gasto\.boda/);
    writeFileSync(store, JSON.stringify({ version: 1, overrides: hashes.map((linea_hash) => ({ linea_hash, categoria: CATEGORIA_BODA })) }));
    e = estado();
    assert.match(e.stdout, /⚠ ledger: 1 de 2 pago\(s\) gasto\.boda son del día de la foto o posteriores/);
    const c = comp();
    assert.match(c.stdout, /⚠ ledger: 1 de 2 pago\(s\) gasto\.boda son del día de la foto o posteriores/, `${c.stdout}${c.stderr}`);
    for (const out of [e.stdout, c.stdout]) assert.ok(!/5,000|3,000|7,000|500000|300000|700000/.test(out), "un monto salió sin --montos");
    assert.match(node(["scripts/boda.mjs", "--estado", "--db", ruta, "--reclasificaciones", store, "--montos"]).stdout, /ya salió del banco para la boda: \$8,000\.00 \(NO se suma a lo que falta\)/);
    writeFileSync(store, "{ no es json");
    assert.match(estado().stdout, /no se pudo medir lo pagado por el banco \[store-ilegible\]/, "un store roto no se lee como «cero pagos»");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
