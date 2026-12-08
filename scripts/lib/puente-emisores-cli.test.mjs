// tanda: rapida
// E2E enteramente sintético contra db/store temporales; jamás lee data/ del capitán.
// Correr: node --test scripts/lib/puente-emisores-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crearSesion } from "./onboarding-sesion.mjs";
import { openLedger, leerTarjetas } from "./ledger.mjs";
import { costosPorTarjetaPeriodo } from "./costo-tarjetas.mjs";
import { documentosDe } from "./verificar-receptor.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const MODELO = join(RAIZ, "scripts", "onboarding-modelo.mjs");
const MAPA = join(RAIZ, "tests", "fixtures", "onboarding", "emisores-sinteticos.json");
const ENV = { ...process.env, NODE_NO_WARNINGS: "1" };

function ejecutar(script, args) {
  try {
    const salida = execFileSync(process.execPath, [script, ...args], {
      cwd: RAIZ, encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, salida };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

function preparar(dir) {
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const sesion = crearSesion("sintetica", {
    "tarjeta[Tarjeta Sol].titular": "mancomunada",
    "tarjeta[Tarjeta Luna].titular": "mancomunada",
    "tarjeta[Tarjeta Nube].titular": "mancomunada",
    "tarjeta[Tarjeta Nube].institucion": "banco-previo",
  }, "2026-01-01T00:00:00.000Z");
  writeFileSync(store, `${JSON.stringify(sesion)}\n`);
  assert.equal(ejecutar(MODELO, ["--db", db, "--store", store]).code, 0);
  return { db, store };
}

test("CLI: propone sin escribir; confirmar escribe sólo cubiertas y verifica la proyección", () => {
  const dir = mkdtempSync(join(tmpdir(), "puente-emisores-"));
  try {
    const { db, store } = preparar(dir);
    const antes = readFileSync(store, "utf8");
    const args = ["vincular-emisores", "--emisores", MAPA, "--db", db, "--store", store];

    const propuesta = ejecutar(CLI, args);
    assert.equal(propuesta.code, 0, propuesta.salida);
    assert.match(propuesta.salida, /ESCRIBIRÍA\s+Tarjeta Sol → banco-sol/);
    assert.match(propuesta.salida, /SIN CUBRIR\s+Tarjeta Luna \[sin-cobertura-en-mapa\]/);
    assert.match(propuesta.salida, /INTACTA\s+Tarjeta Nube \(ya tiene institucion=banco-previo\)/);
    assert.match(propuesta.salida, /DRY-RUN — no se escribió nada/);
    assert.equal(readFileSync(store, "utf8"), antes, "el plan no agrega una sesión");
    assert.equal(leerTarjetas(openLedger(db)).find((t) => t.etiqueta === "Tarjeta Sol").institucion, null);

    const confirmada = ejecutar(CLI, [...args, "--confirmar"]);
    assert.equal(confirmada.code, 0, confirmada.salida);
    assert.match(confirmada.salida, /CONFIRMADO — 1 institución\(es\) escritas/);
    const porEtiqueta = new Map(leerTarjetas(openLedger(db)).map((t) => [t.etiqueta, t.institucion]));
    assert.equal(porEtiqueta.get("Tarjeta Sol"), "banco-sol", "cubierta: se escribe");
    assert.equal(porEtiqueta.get("Tarjeta Luna"), null, "no cubierta: no se adivina");
    assert.equal(porEtiqueta.get("Tarjeta Nube"), "banco-previo", "declarada: no se pisa");

    const tarjetas = leerTarjetas(openLedger(db));
    const costos = costosPorTarjetaPeriodo(tarjetas, []);
    assert.ok(!costos.problemas.some((p) => p.tarjeta === "Tarjeta Sol" && p.motivo === "sin-institucion"),
      "costo-tarjetas ya puede ligar la tarjeta cubierta");
    const estados = join(dir, "estados");
    mkdirSync(join(estados, "banco-sol"), { recursive: true });
    writeFileSync(join(estados, "banco-sol", "estado-sintetico.pdf"), "fixture");
    assert.equal(documentosDe(estados, porEtiqueta.get("Tarjeta Sol")).ok, true,
      "el formulario ya puede encontrar documentos para la tarjeta cubierta");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI: mapa ausente o ilegible rechaza antes de escribir", () => {
  const dir = mkdtempSync(join(tmpdir(), "puente-emisores-rojo-"));
  try {
    const { db, store } = preparar(dir);
    const antes = readFileSync(store, "utf8");
    const base = ["vincular-emisores", "--db", db, "--store", store, "--confirmar"];
    const ausente = ejecutar(CLI, [...base, "--emisores", join(dir, "no-existe.json")]);
    assert.equal(ausente.code, 1);
    assert.match(ausente.salida, /\[mapa-ausente\].*cero cambios/);

    const ilegible = join(dir, "ilegible.json");
    writeFileSync(ilegible, "{");
    const roto = ejecutar(CLI, [...base, "--emisores", ilegible]);
    assert.equal(roto.code, 1);
    assert.match(roto.salida, /\[mapa-ilegible\].*cero cambios/);
    assert.equal(readFileSync(store, "utf8"), antes);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("causa cerrada: set-tarjeta no puede dar de alta una tarjeta nueva sin institución", () => {
  const dir = mkdtempSync(join(tmpdir(), "alta-tarjeta-sin-institucion-"));
  try {
    const db = join(dir, "ledger.sqlite");
    const store = join(dir, "sesiones.jsonl");
    const r = ejecutar(CLI, ["set-tarjeta", "--etiqueta", "Tarjeta Nueva", "--titular", "mancomunada", "--db", db, "--store", store]);
    assert.equal(r.code, 1);
    assert.match(r.salida, /\[institucion-requerida-para-alta\]/);
    assert.match(r.salida, /--institucion <carpeta>/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
