// tanda: rapida
// Tests de la MENSUALIDAD DEL CONTRATO de un préstamo (SPEC-finanzas§documentos-6, migración 0042;
// GO del capitán 2026-10-08, «pago-contractual-donde» = (a)). La promesa que se falsea:
//   · entra por la puerta auditada (`set-prestamo --pago-mensual -`, el importe por STDIN), es un
//     importe POSITIVO, y otra escritura del préstamo no la vacía;
//   · la lectura del contrato la manda por STDIN (jamás en argv) y la marca con fuente `contrato`;
//   · es un campo verificable SÓLO si está presente: sin contrato, ningún préstamo gana un hueco.
//
// TODOS LOS VALORES SON FICTICIOS: etiquetas de fantasía y montos redondos. Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, leerPrestamos } from "./ledger.mjs";
import { actosDeEscritura } from "./documento-campos.mjs";
import { estadoDeEntidad, indexar, CAMPOS_OPCIONALES, notaDeDocumento } from "./verificacion.mjs";
import { FUENTES_POR_CAMPO } from "./plan-verificacion.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };
const SHA = "a".repeat(64);

function correr(dir, args, entrada = null) {
  const full = [CLI, "set-prestamo", ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    return { code: 0, salida: execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, input: entrada ?? "", stdio: ["pipe", "pipe", "pipe"] }) };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "pago-mensual-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const leer = (dir) => {
  const db = openLedger(join(dir, "l.sqlite"));
  try { return leerPrestamos(db); } finally { db.close(); }
};

test("set-prestamo --pago-mensual -: el importe llega por STDIN al ledger, y otra escritura NO lo vacía", () => {
  conDir((dir) => {
    assert.equal(correr(dir, ["--etiqueta", "sint-p", "--monto", "100", "--plazo", "12"]).code, 0);
    const r = correr(dir, ["--etiqueta", "sint-p", "--pago-mensual", "-"], "4321.50\n");
    assert.equal(r.code, 0, r.salida);
    assert.equal(r.salida.includes("4321"), false, "leak-safe: la salida no lleva el monto");
    assert.equal(correr(dir, ["--etiqueta", "sint-p", "--tasa", "5"]).code, 0);
    assert.deepEqual(leer(dir).map((p) => [p.etiqueta, p.pago_mensual_centavos, p.tasa]), [["sint-p", 432150, "5"]]);
  });
});

test("--pago-mensual de cero, negativo o sin forma se RECHAZA nombrado y no escribe nada", () => {
  conDir((dir) => {
    assert.equal(correr(dir, ["--etiqueta", "sint-p", "--monto", "100"]).code, 0);
    for (const malo of ["0", "-5", "mucho"]) {
      const r = correr(dir, ["--etiqueta", "sint-p", "--pago-mensual", "-"], `${malo}\n`);
      assert.equal(r.code, 1, `${malo}: ${r.salida}`);
      assert.match(r.salida, /valor-invalido-para-pago_mensual/);
    }
    const vacia = correr(dir, ["--etiqueta", "sint-p", "--pago-mensual", "-"], "");
    assert.match(vacia.salida, /monto-stdin-ausente/);
    assert.deepEqual(leer(dir).map((p) => p.pago_mensual_centavos), [null]);
  });
});

test("la lectura del contrato escribe la mensualidad por STDIN como observación de `contrato`, fechada con la disposición (I5: sin sello aparte)", () => {
  const a = actosDeEscritura({
    tipo: "contrato-credito", etiqueta: "auto", sha: SHA,
    confirmados: { pago_mensual: "4218.89", fecha_disposicion: "2026-04-10" },
  });
  assert.equal(a.ok, true);
  const acto = a.actos.find((x) => x.campo === "pago_mensual");
  assert.deepEqual(acto.set, ["set-prestamo", "--etiqueta", "auto", "--pago-mensual", "-", "--fuente", "contrato", "--fecha", "2026-04-10", "--nota", notaDeDocumento(SHA)], "el importe NO va en argv");
  assert.equal(acto.stdin, "4218.89\n");
  assert.equal(acto.marca, null, "el ✓ lo decide la resolución del dato");
  assert.deepEqual(FUENTES_POR_CAMPO.prestamo.pago_mensual, ["contrato"], "sólo el contrato: un cruce contra un recuerdo no prueba nada");
});

test("verificable SÓLO si está presente: un préstamo sin contrato no gana un hueco", () => {
  assert.ok(CAMPOS_OPCIONALES.has("prestamo.pago_mensual"));
  const idx = indexar([]);
  const [sin] = estadoDeEntidad("prestamo", [{ etiqueta: "p", monto_centavos: 1, plazo: "12", tasa: "5" }], idx, "2026-10-06");
  assert.equal(sin.campos.some((c) => c.campo === "pago_mensual"), false);
  const [con] = estadoDeEntidad("prestamo", [{ etiqueta: "p", monto_centavos: 1, plazo: "12", tasa: "5", pago_mensual_centavos: 99 }], idx, "2026-10-06");
  assert.equal(con.campos.find((c) => c.campo === "pago_mensual").verificado, false);
});
