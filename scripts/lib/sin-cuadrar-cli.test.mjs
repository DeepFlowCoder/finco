// tanda: rapida
// `--cargar-sin-cuadrar` through the real CLI (FINC-322; intent: the captain's words on FINC-154 — if the
// bank's CSV does not resolve a statement's difference, leave the person the option to load it with an
// override: marked «sin cuadrar, por tu decisión», never as an exact match, withdrawable). Same synthetic
// Santander credit PDF as csv-de-referencia-cli.test.mjs: its row p2:6 is read 300.00 over what the totals imply.
//   node --test scripts/lib/sin-cuadrar-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");
const RETIRAR = join(AQUI, "..", "retirar-estado.mjs");
const DIFERENCIA = -30000;
const MOTIVO = "el banco confirmó el importe por teléfono";

const csv = (importes) => ["Fecha,Descripción,Importe",
  ...[["2026-01-05", importes[0]], ["2026-01-09", importes[1]], ["2026-01-12", importes[2]], ["2026-01-20", importes[3]]]
    .map(([f, i]) => `${f},x,${i}`)].join("\n");

function mundo(fn) {
  const tmp = mkdtempSync(join(tmpdir(), "sin-cuadrar-"));
  try {
    const pdf = join(tmp, "e.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(join(FIX, "estado-santander-credito-mal-leido.xhtml"), "utf8"))));
    const db = join(tmp, "ledger.sqlite");
    const correr = (extra, { csvTexto } = {}) => {
      const csvArgs = csvTexto ? (() => { writeFileSync(join(tmp, "banco.csv"), csvTexto); return ["--csv", join(tmp, "banco.csv")]; })() : [];
      const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "santander/likeu", "--periodo", "2026-01", "--db", db, ...csvArgs, ...extra], { encoding: "utf8", cwd: tmp });
      return { status: r.status, salida: `${r.stdout}${r.stderr}` };
    };
    const leer = (sql) => { if (!existsSync(db)) return []; const h = new DatabaseSync(db, { readOnly: true });
      try { return h.prepare(sql).all().map((x) => ({ ...x })); } catch { return []; } finally { h.close(); } };
    fn({ tmp, db, correr, leer });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const DECISION = ["--cargar-sin-cuadrar", "--motivo", MOTIVO, "--diferencia", String(DIFERENCIA)];

test("without the flag the same statement is still refused for its difference and nothing is written", () => {
  mundo(({ correr, leer }) => {
    const r = correr([]);
    assert.equal(r.status, 1, r.salida);
    assert.match(r.salida, /\[descuadre-contra-totales\]/);
    assert.deepEqual(leer("SELECT id FROM estado_cuenta"), []);
  });
});

test("the person's decision loads the rows as read, with the mark, no balance assertion and a trail without amounts", () => {
  mundo(({ tmp, correr, leer }) => {
    const r = correr(DECISION);
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /SIN CUADRAR, POR TU DECISIÓN/);
    assert.deepEqual(leer("SELECT monto_centavos m FROM transaccion ORDER BY id").map((x) => x.m), [-100000, -280000, -30000, 400000]);
    assert.deepEqual(leer("SELECT diferencia_centavos d, motivo, csv_intentado c, decidido_por p FROM estado_sin_cuadrar"),
      [{ d: DIFERENCIA, motivo: MOTIVO, c: 0, p: "persona" }]);
    assert.deepEqual(leer("SELECT id FROM asercion_saldo"), [], "a statement that does not match its totals asserts no balance");
    assert.match(r.salida, /lectura del saldo: NO \[sin-cuadrar-por-decision\]/);
    const huella = readFileSync(join(tmp, "sin-cuadrar.log"), "utf8");
    assert.match(huella, /"decidido_por":"por-decision-de-la-persona"/);
    assert.ok(!huella.includes("30000") && !huella.includes("300.00"), "the trail never carries the amount");
  });
});

test("a CSV that does not reconcile is reported and the statement still loads by decision, marking that the CSV was tried", () => {
  mundo(({ correr, leer }) => {
    const r = correr(DECISION, { csvTexto: csv(["1000.00", "2600.00", "300.00", "-4000.00"]) });
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /el CSV no resolvió la diferencia — \[sigue-sin-cuadrar\]/);
    assert.deepEqual(leer("SELECT csv_intentado c FROM estado_sin_cuadrar"), [{ c: 1 }]);
  });
});

test("a CSV that reconciles the month wins: the statement enters exact and gets no mark even with the flag", () => {
  mundo(({ correr, leer }) => {
    const r = correr(["--cargar-sin-cuadrar", "--motivo", MOTIVO, "--diferencia", "0"], { csvTexto: csv(["1000.00", "2500.00", "300.00", "-4000.00"]) });
    assert.equal(r.status, 1, r.salida);
    assert.match(r.salida, /\[nada-que-marcar\]/);
    assert.deepEqual(leer("SELECT id FROM estado_cuenta"), []);
  });
});

test("the decision is refused, writing nothing, without a real reason or with a difference other than the one shown", () => {
  mundo(({ correr, leer }) => {
    const corto = correr(["--cargar-sin-cuadrar", "--motivo", "ok", "--diferencia", String(DIFERENCIA)]);
    assert.equal(corto.status, 1, corto.salida);
    assert.match(corto.salida, /\[motivo-obligatorio\]/);
    const otra = correr(["--cargar-sin-cuadrar", "--motivo", MOTIVO, "--diferencia", "-30001"]);
    assert.equal(otra.status, 1, otra.salida);
    assert.match(otra.salida, /\[diferencia-distinta\]/);
    assert.deepEqual(leer("SELECT id FROM estado_cuenta"), []);
  });
});

test("the dry run says what would enter and the difference to decide on, and writes nothing", () => {
  mundo(({ correr, leer }) => {
    const r = correr(["--dry-run", "--montos", "--cargar-sin-cuadrar", "--motivo", MOTIVO]);
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /sin-cuadrar: diferencia_centavos=-30000/);
    assert.deepEqual(leer("SELECT id FROM estado_cuenta"), []);
  });
});

test("withdrawing the statement removes its rows and its mark and keeps the withdrawal trail", () => {
  mundo(({ tmp, db, correr, leer }) => {
    assert.equal(correr(DECISION).status, 0);
    const r = spawnSync(process.execPath, [RETIRAR, "--institucion", "santander/likeu", "--periodo", "2026-01", "--motivo", "me equivoqué de estado", "--confirmar", "--db", db], { encoding: "utf8", cwd: tmp });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.deepEqual(leer("SELECT id FROM estado_sin_cuadrar"), []);
    assert.deepEqual(leer("SELECT id FROM transaccion"), []);
    assert.equal(leer("SELECT motivo FROM estado_retirado").length, 1);
  });
});

test("the CFO's load arguments, for every way it loads a statement, never carry the person's override", async () => {
  const { argumentosDeIngesta } = await import("./acciones/cargar.mjs");
  for (const item of [
    { ruta: "/x/e.pdf", institucion: "santander/likeu", periodo: "2026-01" },
    { ruta: "/x/e.pdf", institucion: "santander/likeu", periodo: "2026-01", corte: 12, dpi: 300, via: "ocr" },
  ]) {
    const args = argumentosDeIngesta(item, { db: "/x/l.sqlite" });
    for (const bandera of ["--cargar-sin-cuadrar", "--diferencia", "--csv", "--sin-asercion"]) assert.ok(!args.includes(bandera), bandera);
  }
});

test("an Amex difference of 2 cents, inside the tolerance and untyped, is refused alone and loads marked by decision", async () => {
  const { estadoAmex } = await import("../../tests/herramientas/recorrido-estados.mjs");
  const tmp = mkdtempSync(join(tmpdir(), "sin-cuadrar-amex-"));
  try {
    const pdf = join(tmp, "amex.pdf");
    const db = join(tmp, "ledger.sqlite");
    writeFileSync(pdf, estadoAmex({ centavosDeMas: 2, anteriorIlegible: true }));
    const base = [CLI, "--file", pdf, "--institucion", "amex", "--periodo", "2026-01", "--db", db];
    const sola = spawnSync(process.execPath, base, { encoding: "utf8", cwd: tmp });
    assert.equal(sola.status, 1, `${sola.stdout}${sola.stderr}`);
    assert.equal(existsSync(db), false);
    const seco = spawnSync(process.execPath, [...base, "--dry-run", "--montos", "--cargar-sin-cuadrar", "--motivo", MOTIVO], { encoding: "utf8", cwd: tmp });
    const diferencia = /sin-cuadrar: diferencia_centavos=(-?\d+)/.exec(seco.stdout)?.[1];
    assert.equal(Math.abs(Number(diferencia)), 2, `${seco.stdout}${seco.stderr}`);
    const r = spawnSync(process.execPath, [...base, "--cargar-sin-cuadrar", "--motivo", MOTIVO, "--diferencia", diferencia], { encoding: "utf8", cwd: tmp });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const h = new DatabaseSync(db, { readOnly: true });
    try {
      assert.equal(h.prepare("SELECT diferencia_centavos d FROM estado_sin_cuadrar").get().d, Number(diferencia));
      assert.equal(h.prepare("SELECT COUNT(*) n FROM asercion_saldo").get().n, 0);
    } finally { h.close(); }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
