// tanda: rapida
// PR 4 de SPEC-app-local: contrato no interactivo de ingesta-pdf y acción corregir.
// Todo el material es sintético y vive en temporales; estas pruebas nunca leen `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { detalleDeIngesta, acuseDePlanManual, correccionesDePlanJson } from "./ingesta-contrato.mjs";
import { argumentosDeDetalle, argumentosDePlan, simular, aplicar } from "./acciones/corregir.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..");
const CLI = join(RAIZ, "scripts", "ingesta-pdf.mjs");
const FIX = join(RAIZ, "tests", "fixtures", "pdf-estado");

function temporal(fn) {
  const d = mkdtempSync(join(tmpdir(), "ingesta-contrato-"));
  try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}

async function temporalAsync(fn) {
  const d = mkdtempSync(join(tmpdir(), "ingesta-contrato-"));
  try { return await fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}

function fabricar(d, nombre) {
  const ruta = join(d, `${nombre}.pdf`);
  const xhtml = readFileSync(join(FIX, `estado-${nombre}.xhtml`), "utf8");
  writeFileSync(ruta, pdfDeTexto(parseFixture(xhtml)));
  return ruta;
}

function correr(args, input = null) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: RAIZ, encoding: "utf8", input });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function base(pdf, db, extra = []) {
  return ["--file", pdf, "--institucion", "santander/likeu", "--periodo", "2026-01", "--db", db, ...extra];
}

function filasYAprendizaje(db) {
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return {
      filas: h.prepare("SELECT fecha, descripcion, monto_centavos, linea_hash FROM transaccion ORDER BY fecha, descripcion, monto_centavos").all().map((x) => ({ ...x })),
      aprendizaje: h.prepare("SELECT perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion, delta_glifos, n_cambios_glifo, campos_provistos, ancla_de_clase FROM aprendizaje_ingesta ORDER BY id").all().map((x) => ({ ...x })),
    };
  } finally { h.close(); }
}

test("el contrato puro conserva geometría en el detalle y vuelve leak-safe el acuse", () => {
  const detalle = detalleDeIngesta({ filas: [{ ref: "p1:2", pagina: 1, y0: 10, y1: 11, fecha: "2026-01-02", descripcion: "CENTINELA", monto_centavos: -123 }], base: "produccion" });
  assert.equal(detalle.filas[0].descripcion, "CENTINELA");
  assert.deepEqual([detalle.filas[0].pagina, detalle.filas[0].y0, detalle.filas[0].y1], [1, 10, 11]);
  const acuse = acuseDePlanManual({
    hechos: [{ modo_fallo: "fila-ausente", operacion: "agregar", direccion: "cargo", fila_ref: "m1", importe: "CENTINELA", descripcion: "CENTINELA" }],
    simulacion: { ok: true, asercion: { posible: true }, cuadre: { ok: true, delta_centavos: 0 }, lados: { ok: true } },
  });
  assert.equal(JSON.stringify(acuse).includes("CENTINELA"), false);
  assert.equal(correccionesDePlanJson('{"correcciones":[]}').ok, true);
  assert.equal(correccionesDePlanJson("no-json").motivo, "plan-json-invalido");
});

test("--detalle-json sólo con --dry-run: una línea de datos con filas y geometría", () => temporal((d) => {
  const pdf = fabricar(d, "santander-debito-manual-importe");
  const db = join(d, "detalle.sqlite");
  const sinDry = correr(base(pdf, db, ["--detalle-json", "--perfil", "santander-débito"]));
  assert.equal(sinDry.status, 2);
  assert.match(sinDry.stderr, /\[detalle-json-sin-dry-run\]/);
  const r = correr(base(pdf, db, ["--dry-run", "--detalle-json", "--perfil", "santander-débito"]));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim().split("\n").length, 1);
  const j = JSON.parse(r.stdout);
  assert.equal(j.version, 1);
  assert.equal(j.ok, true);
  assert.ok(j.filas.length > 0);
  assert.ok(j.filas.every((f) => f.ref && Number.isInteger(f.pagina) && Number.isFinite(f.y0)));
  assert.equal(j.base, "produccion");
  assert.equal(existsSync(db), false, "el detalle no abre ni migra el ledger");
}));

test("--plan-json simula sin escribir y el acuse no filtra valores", () => temporal((d) => {
  const pdf = fabricar(d, "santander-debito-manual-importe");
  const db = join(d, "simular.sqlite");
  const entrada = JSON.stringify({ correcciones: [{ modo: "importe-mal-leido", ref: "p2:4", importe: "2300.00" }] });
  const r = correr(base(pdf, db, ["--manual", "--plan-json", "--perfil", "santander-débito"]), entrada);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.escrito, false);
  for (const centinela of ["2300.00", "TRASPASO", "2026-01-"]) assert.equal(r.stdout.includes(centinela), false, centinela);
  assert.equal(existsSync(db), false, "simular no crea el ledger");
}));

test("identidad prompt vs --plan-json --escribir: mismas filas y aprendizaje con dos correcciones", () => temporal((d) => {
  const pdf = fabricar(d, "santander-credito-direccion-y-falta");
  const dbPrompt = join(d, "prompt.sqlite");
  const dbJson = join(d, "json.sqlite");
  const ref = "p2:10";
  const prompt = `1\n2026-01-12\nTIENDA SINTETICA TRES\n300.00\ncargo\n5\n${ref}\n\ns\n`;
  const a = correr(base(pdf, dbPrompt, ["--manual"]), prompt);
  assert.equal(a.status, 0, a.stderr);
  const correcciones = [
    { modo: "fila-ausente", fecha: "2026-01-12", descripcion: "TIENDA SINTETICA TRES", importe: "300.00", direccion: "cargo" },
    { modo: "direccion-mal-leida", ref },
  ];
  const b = correr(base(pdf, dbJson, ["--manual", "--plan-json", "--escribir"]), JSON.stringify({ correcciones }));
  assert.equal(b.status, 0, b.stderr);
  const acuse = JSON.parse(b.stdout);
  assert.equal(acuse.escrito, true);
  assert.deepEqual(filasYAprendizaje(dbJson), filasYAprendizaje(dbPrompt));
}));

test("la acción usa stdin, firma el plan y niega un token o documento cambiado", async () => temporalAsync(async (d) => {
  const archivo = join(d, "sintetico.pdf");
  writeFileSync(archivo, "bytes-1");
  const vistos = [];
  const ejecutar = async (args, opciones) => {
    vistos.push({ args, opciones });
    return { codigo: 0, stdout: `${JSON.stringify({ version: 1, ok: true, hechos: [], escrito: args.includes("--escribir") })}\n`, stderr: "" };
  };
  assert.ok(argumentosDeDetalle({ archivo }).includes("--detalle-json"));
  assert.ok(argumentosDePlan({ archivo }, { escribir: true }).includes("--escribir"));
  const plan = await simular({ archivo }, [{ modo: "fila-ausente", importe: "123.45" }], ejecutar);
  assert.equal(plan.ok, true);
  assert.equal(vistos[0].args.includes("123.45"), false, "el valor no va en argv");
  assert.match(vistos[0].opciones.entrada, /123\.45/);
  assert.equal((await aplicar(plan, { token: "otro" }, ejecutar)).motivo, "simulacion-caducada");
  const guardado = await aplicar(plan, { token: plan.token }, ejecutar);
  assert.equal(guardado.ok, true);
  assert.ok(vistos[1].args.includes("--escribir"));
  writeFileSync(archivo, "bytes-2");
  assert.equal((await aplicar(plan, { token: plan.token }, ejecutar)).motivo, "simulacion-caducada");
}));
