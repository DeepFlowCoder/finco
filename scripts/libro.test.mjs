// tanda: rapida
// Intent: the terminal door of the shared book keeps what it shows on the person's screen only: stdin carries the act, stdout
// stays empty, nothing runs without a screen, one household root decides every path, and an unknown flag is exit 2.
// Invented household in a temp folder; the screen is a temp file standing in for /dev/tty (only a test passes another).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, openSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ejecutarLibro } from "./lib/libro-terminal.mjs";

function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "libro-cli-"));
  mkdirSync(join(dir, "data/hogar"), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "data/hogar/personas.json"), JSON.stringify([{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }]), { mode: 0o600 });
  const pantalla = join(dir, "pantalla.txt");
  writeFileSync(pantalla, "");
  const errores = [];
  const correr = (argv, stdin = "", { sinPantalla = false } = {}) => {
    const codigo = ejecutarLibro([...argv, "--raiz", dir], {
      stdin: () => stdin, err: (t) => errores.push(t),
      abrir: sinPantalla ? () => { throw new Error("no tty"); } : () => openSync(pantalla, "a"),
    });
    return { codigo, pantalla: readFileSync(pantalla, "utf8") };
  };
  return { dir, correr, errores, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}
const PERSONA = JSON.stringify({ acto: "persona-anadir", nombre: "Ana", persona_hogar: "titular:ana@ejemplo.test" });
const GASTO = JSON.stringify({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial invented", categoria: "gasto.vivienda", centavos: 123456, pagador_id: 1, prueba: "dicho" });

test("start a new household's book, simulate on the screen, save with the token, read balances on the screen", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    assert.equal(h.correr(["iniciar"]).codigo, 1, "an existing ledger is never started again from here");
    assert.match(h.errores.at(-1), /hogar-ya-existe/);
    const sim = h.correr(["simular"], PERSONA);
    assert.equal(sim.codigo, 0);
    const ultimoToken = (t) => [...t.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
    const token = ultimoToken(sim.pantalla);
    assert.match(sim.pantalla, /se escribiría/);
    assert.match(sim.pantalla, /"nombre":"Ana"/, "the preview shows what would be written");
    assert.equal(h.correr(["aplicar", "--token", "0".repeat(64)], PERSONA).codigo, 1);
    assert.match(h.errores.at(-1), /simulacion-caducada/);
    assert.equal(h.correr(["aplicar", "--token", token], PERSONA).codigo, 0);
    const g = h.correr(["simular"], GASTO);
    assert.equal(h.correr(["aplicar", "--token", ultimoToken(g.pantalla)], GASTO).codigo, 0);
    assert.match(h.correr(["saldos"]).pantalla, /Ana: 0/);
    assert.ok(h.errores.every((e) => !/Predial|123456|Ana/.test(e)), "what stderr carries is a category, never a name, a concept or an amount");
  } finally { h.limpiar(); }
});

test("without a screen nothing runs and nothing is written", () => {
  const h = hogar();
  try {
    const r = h.correr(["iniciar"], "", { sinPantalla: true });
    assert.equal(r.codigo, 3);
    assert.match(h.errores.at(-1), /sin-terminal/);
    assert.equal(existsSync(join(h.dir, "data/base_datos")), false);
  } finally { h.limpiar(); }
});

test("an unknown flag, such as the old per-path ones, is exit 2 naming it", () => {
  const h = hogar();
  try {
    for (const bandera of ["--bd", "--db", "--config", "--dir", "--datos", "--acto"]) {
      const errores = [];
      const codigo = ejecutarLibro(["saldos", bandera, "x"], { stdin: () => "", err: (t) => errores.push(t), abrir: () => openSync(join(h.dir, "pantalla.txt"), "a") });
      assert.equal(codigo, 2, bandera);
      assert.match(errores[0], new RegExp(bandera));
    }
  } finally { h.limpiar(); }
});
