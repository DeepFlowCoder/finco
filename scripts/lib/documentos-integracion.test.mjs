// tanda: rapida
// documentos-integracion — el registro de documentos contra un libro y un árbol de DESCARTE
// (SPEC-finanzas§documentos-2, PR 3): la migración 0041, el dedup por huella, el retiro que borra
// SÓLO las marcas que citan al documento, y el CLI que no dice un nombre de archivo por stdout.
// Material sintético; el árbol de punta a punta (con terminal) lo corre `falsar-documentos.sh`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, migrate, insertDocumento, retirarDocumento, leerDocumentos, leerDocumentosRetirados,
  marcarVerificacion, leerVerificaciones, fijarVigenciaDeDocumento,
} from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const CENTINELA = "FOLIO-QZ7X9";
const SHA = (c) => c.repeat(64);

function libro(dir) {
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  return { db, ruta };
}
const fila = (sha, extra = {}) => ({
  tipo: "poliza-gmm", sujeto_entidad: "seguro", sujeto_etiqueta: "gmm-familia",
  archivo: `poliza ${CENTINELA}.pdf`, origen_sha256: sha, legible: "texto", paginas: 1,
  registrado_en: "2026-10-08T00:00:00.000Z", ...extra,
});

test("0041: el CHECK cierra el tipo y el sujeto; la huella es UNIQUE", () => {
  const dir = mkdtempSync(join(tmpdir(), "documentos-"));
  try {
    const { db } = libro(dir);
    const id = insertDocumento(db, fila(SHA("a")));
    assert.equal(id, 1);
    assert.throws(() => insertDocumento(db, fila(SHA("a"), { archivo: "otro.pdf" })), /UNIQUE/);
    assert.throws(() => insertDocumento(db, fila(SHA("b"), { tipo: "factura" })), /CHECK/);
    assert.throws(() => insertDocumento(db, fila(SHA("c"), { sujeto_entidad: "cuenta" })), /CHECK/);
    assert.throws(() => insertDocumento(db, fila(SHA("d"), { legible: "pdf" })), /CHECK/);
    assert.equal(leerDocumentos(db).length, 1);
    assert.equal(leerDocumentos(db)[0].vigencia_hasta, null, "la vigencia la escribe la LECTURA, no el registro");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// documentos-2: the reading fills the validity, writing only the dates it brings, by id.
test("fijarVigenciaDeDocumento writes only the dates it receives and counts 0 for a document that is gone", () => {
  const db = openLedger(":memory:");
  try {
    migrate(db, MIGRATIONS);
    const id = insertDocumento(db, fila(SHA("a")));
    const otro = insertDocumento(db, fila(SHA("b"), { sujeto_etiqueta: "vida-titular", tipo: "poliza-vida" }));
    const vigencia = (n) => { const d = leerDocumentos(db).find((x) => x.id === n); return [d.vigencia_desde, d.vigencia_hasta]; };
    assert.equal(fijarVigenciaDeDocumento(db, { id, vigencia_desde: "2026-01-01" }), 1);
    assert.deepEqual(vigencia(id), ["2026-01-01", null]);
    assert.equal(fijarVigenciaDeDocumento(db, { id, vigencia_hasta: "2026-12-31" }), 1);
    assert.deepEqual(vigencia(id), ["2026-01-01", "2026-12-31"], "an absent date keeps the one already written");
    assert.deepEqual(vigencia(otro), [null, null], "only the document named by id changes");
    assert.equal(fijarVigenciaDeDocumento(db, { id }), 0, "nothing to write is no write");
    assert.equal(fijarVigenciaDeDocumento(db, { id: 99, vigencia_hasta: "2027-01-01" }), 0);
  } finally { db.close(); }
});

test("retirarDocumento: huella append-only, borra SÓLO las marcas que lo citan, en UNA transacción", () => {
  const dir = mkdtempSync(join(tmpdir(), "documentos-"));
  try {
    const { db } = libro(dir);
    const id = insertDocumento(db, fila(SHA("a")));
    insertDocumento(db, fila(SHA("b"), { sujeto_etiqueta: "vida-titular", tipo: "poliza-vida" }));
    marcarVerificacion(db, { entidad: "seguro", etiqueta: "gmm-familia", campo: "prima", fuente: "poliza", verificado_en: "2026-01-01", nota: `documento ${SHA("a")}` });
    marcarVerificacion(db, { entidad: "seguro", etiqueta: "gmm-familia", campo: "deducible", fuente: "poliza", verificado_en: "2026-01-01", nota: `documento ${SHA("b")}` });
    marcarVerificacion(db, { entidad: "seguro", etiqueta: "vida-titular", campo: "prima", fuente: "declarado", verificado_en: "2026-01-01", nota: null });
    const r = retirarDocumento(db, { id, motivo: "motivo sintetico", retirado_en: "2026-10-08" });
    assert.deepEqual(r, { ok: true, id, tipo: "poliza-gmm", sujeto_entidad: "seguro", sujeto_etiqueta: "gmm-familia", marcas_borradas: 1 });
    assert.deepEqual(leerVerificaciones(db).map((v) => v.campo).sort(), ["deducible", "prima"]);
    assert.equal(leerDocumentos(db).length, 1);
    const huella = leerDocumentosRetirados(db);
    assert.equal(huella.length, 1);
    assert.equal(huella[0].origen_sha256, SHA("a"));
    assert.ok(!JSON.stringify(huella).includes(CENTINELA), "la huella no guarda el nombre del archivo");
    assert.deepEqual(retirarDocumento(db, { id, motivo: "x", retirado_en: "2026-10-08" }), { ok: false, motivo: "no-encontrado" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const cli = (args, input = "") => spawnSync(process.execPath, ["scripts/documentos.mjs", ...args], { cwd: ROOT, encoding: "utf8", input });

test("CLI: plan y retirar no dicen un nombre de archivo por stdout ni stderr", () => {
  const dir = mkdtempSync(join(tmpdir(), "documentos-"));
  try {
    const { db, ruta } = libro(dir);
    insertDocumento(db, fila(SHA("a")));
    db.close();
    const raiz = join(dir, "documentos");
    mkdirSync(join(raiz, "_bandeja"), { recursive: true });
    writeFileSync(join(raiz, "_bandeja", `escaneo ${CENTINELA}.pdf`), "no es un pdf de verdad");

    const plan = cli(["plan", "--raiz", raiz, "--db", ruta]);
    assert.equal(plan.status, 0, plan.stderr);
    assert.match(plan.stdout, /bandeja: 1 sin ordenar/);
    assert.match(plan.stdout, /#1 poliza-gmm · seguro\|gmm-familia/);
    assert.match(plan.stdout, /SIN ARCHIVO EN DISCO/);
    assert.ok(!`${plan.stdout}${plan.stderr}`.includes(CENTINELA), plan.stdout);

    const sinMotivo = cli(["retirar", "1", "--db", ruta], "\n");
    assert.equal(sinMotivo.status, 1);
    assert.match(sinMotivo.stderr, /motivo-obligatorio/);

    const ret = cli(["retirar", "1", "--db", ruta, "--motivo", "motivo sintetico"], "s\n");
    assert.equal(ret.status, 0, ret.stderr);
    assert.match(ret.stdout, /✓ retirado #1 · poliza-gmm · seguro\|gmm-familia · 0 marca/);
    assert.ok(!`${ret.stdout}${ret.stderr}`.includes(CENTINELA));

    const venc = cli(["vencidos", "--db", ruta]);
    assert.equal(venc.status, 0);
    assert.match(venc.stdout, /ningún documento con vigencia registrado/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI: banderas y subcomandos fuera de la lista se rechazan (exit 2)", () => {
  assert.equal(cli(["plan", "--bd", "x"]).status, 2);
  assert.equal(cli(["leerr", "1"]).status, 2);   // `leer` existe desde el PR 4 (documentos-lectura.test.mjs)
  // The ledger is a throwaway: without `--db` the CLI would reach for the tree's own household, which the test runner refuses.
  const dir = mkdtempSync(join(tmpdir(), "documentos-"));
  try { assert.equal(cli(["retirar", "--db", join(dir, "ledger.sqlite")]).status, 2); } finally { rmSync(dir, { recursive: true, force: true }); }
});
