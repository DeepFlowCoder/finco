// tanda: rapida
// Tests del ACTO `etiquetas` y de su CLI: la vista con filtros (las ya categorizadas incluidas,
// las sin asignar visibles, mayor peso primero), la fusión independiente de las dos dimensiones,
// el token y la huella (un store que cambió ⇒ `simulacion-caducada`), la ORTOGONALIDAD (la
// categoría, la `linea_hash` y el ledger entero NO se tocan) y la IDENTIDAD terminal↔acción: el
// CLI alimentado por tubería y la acción llamada directo dejan el MISMO `etiquetas.json`.
//
// Ledgers SINTÉTICOS de descarte (`tests/fixtures/categorizacion/ledgers-sinteticos.mjs`); ningún
// test lee `data/`.
//
// Correr: node --test scripts/lib/acciones/etiquetas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../tests/herramientas/hogar-de-prueba.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openLedger } from "../ledger.mjs";
import { localVacio } from "../categorizacion-local.mjs";
import { escribirJsonPrivado, leerJsonPrivado } from "./json-privado.mjs";
import { armarInsumos, leerLedger, GLOSAS_DE_ACCION, IO_DISCO } from "./comun.mjs";
import * as accion from "./etiquetas.mjs";
import { storeVacio, indexar, validarMarca } from "../etiquetas.mjs";
import { sembrarLedger, lineaHashDe, DEB, TAR } from "../../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CLI = join(ROOT, "scripts", "etiquetas.mjs");
const TAX = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const HOY = "2026-11-14";

// Dos gemelos (la terminal y la acción) sobre el MISMO ledger sintético.
async function gemelos() {
  const dir = mkdtempSync(join(tmpdir(), "etiquetas-"));
  const semilla = join(dir, "semilla.sqlite");
  await sembrarLedger("grupos", semilla, { raiz: ROOT });
  const lado = (nombre) => {
    const d = join(dir, nombre);
    mkdirSync(d);
    copyFileSync(semilla, join(d, "l.sqlite"));
    return { dir: d, db: join(d, "l.sqlite"), etiquetas: join(d, "etiquetas.json") };
  };
  return { dir, cli: lado("cli"), acc: lado("accion") };
}

function insumosDe(r, etiquetasStore = storeVacio(), sha = null) {
  const db = openLedger(r.db);
  let ledger;
  try { ledger = leerLedger(db); } finally { db.close(); }
  return armarInsumos({
    tax: TAX, local: localVacio(), store: null, etiquetas: etiquetasStore, ledger,
    rutas: { etiquetas: r.etiquetas }, shas: { etiquetas: sha }, hoy: HOY,
  });
}

const ioDe = () => IO_DISCO;

// Las filas del ledger, como las ve la acción.
async function conGemelos(fn) {
  const g = await gemelos();
  try { await fn(g); } finally { rmSync(g.dir, { recursive: true, force: true }); }
}

test("ver: la historia trae TODAS las filas (categorizadas incluidas), mayor peso primero, sin asignar visible", async () => {
  await conGemelos(async ({ acc }) => {
    const est = accion.etiquetas.ver(insumosDe(acc), {});
    assert.equal(est.ok, true);
    assert.equal(est.total, 18); // los 9 de cada carpeta sintética
    assert.equal(est.vista.sin_asignar, 18); // nada nace atribuido
    assert.ok(est.cola.every((f) => f.etiqueta === null));
    assert.ok(est.cola.every((f) => typeof f.categoria === "string")); // su categoría de hoy, al lado
    for (let i = 1; i < est.cola.length; i++) {
      assert.ok(Math.abs(est.cola[i - 1].monto_centavos) >= Math.abs(est.cola[i].monto_centavos));
    }
    const pesoEsperado = est.filas.reduce((s, f) => s + Math.abs(f.monto_centavos), 0);
    assert.equal(est.base.peso_centavos, pesoEsperado);
  });
});

test("ver: los filtros del juez (lado, convención, instituciones, ventana, etiquetas)", async () => {
  await conGemelos(async ({ acc }) => {
    const deuda = accion.etiquetas.ver(insumosDe(acc), { convencion: "deuda" });
    assert.ok(deuda.cola.every((f) => f.institucion === TAR));
    const una = accion.etiquetas.ver(insumosDe(acc), { institucion: `${DEB}` });
    assert.ok(una.cola.every((f) => f.institucion === DEB));
    const cargo = accion.etiquetas.ver(insumosDe(acc), { lado: "cargo" });
    assert.ok(cargo.cola.every((f) => f.monto_centavos < 0));
    const negado = accion.etiquetas.ver(insumosDe(acc), { atribucion: "primo" });
    assert.equal(negado.ok, false);
    assert.equal(negado.motivo, "etiqueta-invalida");
    assert.ok(GLOSAS_DE_ACCION["etiqueta-invalida"].includes("padres"));
    const mes = accion.etiquetas.ver(insumosDe(acc), { desde: "2026-04" });
    assert.equal(mes.cola.length, 0); // el fixture es 2026-03: la vista se vacía, la base también
  });
});

test("simular → aplicar: las marcas persisten, la fusión es independiente y NADA del ledger se toca", async () => {
  await conGemelos(async ({ acc }) => {
    const antes = () => {
      const db = new DatabaseSync(acc.db, { readOnly: true });
      try { return db.prepare("SELECT fecha, descripcion, monto_centavos, linea_hash FROM transaccion ORDER BY id").all(); } finally { db.close(); }
    };
    const filasAntes = antes();
    const hashZorvex = await lineaHashDe(acc.db, "ZORVEX VELMONTE", { raiz: ROOT });
    const hashLunaria = await lineaHashDe(acc.db, "LUNARIA", { raiz: ROOT });
    const hashPlatafx = await lineaHashDe(acc.db, "PLATAFX QUIMBAMEDIA", { raiz: ROOT });

    const est = accion.etiquetas.ver(insumosDe(acc), {});
    const respuestas = [
      { linea_hash: hashZorvex, beneficiario: "padres" },
      { linea_hash: hashZorvex, atribucion: "hermano" }, // no le quita el beneficiario
      { linea_hash: hashLunaria, beneficiario: "padres", atribucion: "propia" },
      { linea_hash: hashPlatafx, atribucion: "propia" },
    ];
    const plan = accion.etiquetas.simular(est, respuestas);
    assert.equal(plan.ok, true);
    assert.equal(plan.aceptadas.length, 4);
    const acuse = accion.etiquetas.aplicar(plan, { token: plan.token }, ioDe());
    assert.equal(acuse.ok, true);

    // Persisten tras «releer el disco»: el store escrito es lo que se vuelve a leer.
    const leido = leerJsonPrivado(acc.etiquetas);
    assert.equal(leido.ok, true);
    const idx = indexar(leido.valor);
    assert.equal(idx.get(hashZorvex).beneficiario, "padres");
    assert.equal(idx.get(hashZorvex).atribucion, "hermano");
    assert.equal(idx.get(hashLunaria).atribucion, "propia");
    assert.equal(idx.get(hashPlatafx).beneficiario ?? null, null);

    // ORTOGONALIDAD: la composición (categoría) y las filas del ledger quedan BYTE A BYTE.
    assert.deepEqual(antes(), filasAntes);
    const estDespues = accion.etiquetas.ver(insumosDe(acc, leido.valor, leido.sha), {});
    const porHash = new Map(estDespues.filas.map((f) => [f.linea_hash, f]));
    assert.equal(porHash.get(hashZorvex).categoria, est.filas.find((f) => f.linea_hash === hashZorvex).categoria);

    // La vista filtrada es un subconjunto: pesa menos o igual que la base y la base no se movió.
    const hermano = accion.etiquetas.ver(insumosDe(acc, leido.valor, leido.sha), { atribucion: "hermano" });
    assert.ok(hermano.vista.peso_centavos <= hermano.base.peso_centavos);
    assert.equal(hermano.vista.n, 1);
    // Las sin asignar siguen VISIBLES (no se esconden al filtrar).
    const sin = accion.etiquetas.ver(insumosDe(acc, leido.valor, leido.sha), { sinEtiqueta: true });
    assert.ok(sin.total >= 1);
    assert.ok(sin.cola.every((f) => f.etiqueta === null));
  });
});

test("simular: una fila fuera de la cola niega el lote; un valor fuera del catálogo no entra", async () => {
  await conGemelos(async ({ acc }) => {
    const est = accion.etiquetas.ver(insumosDe(acc), {});
    const fuera = accion.etiquetas.simular(est, [{ linea_hash: "f".repeat(64), beneficiario: "padres" }]);
    assert.equal(fuera.ok, false);
    assert.equal(fuera.motivo, "fila-no-esta");
    const hash = est.cola[0].linea_hash;
    const plan = accion.etiquetas.simular(est, [{ linea_hash: hash, atribucion: "primo" }]);
    assert.equal(plan.ok, true);
    assert.equal(plan.aceptadas.length, 0);
    assert.equal(plan.veredictos[0].ok, false);
    assert.equal(validarMarca({ linea_hash: hash, atribucion: "primo" }).ok, false);
  });
});

test("aplicar: un store que cambió debajo ⇒ simulacion-caducada, nada escrito; y el token manda", async () => {
  await conGemelos(async ({ acc }) => {
    const hash = await lineaHashDe(acc.db, "ZORVEX VELMONTE", { raiz: ROOT });
    const est = accion.etiquetas.ver(insumosDe(acc), {});
    const plan = accion.etiquetas.simular(est, [{ linea_hash: hash, beneficiario: "padres" }]);
    // Otro proceso escribió el archivo entre simular y aplicar.
    escribirJsonPrivado(acc.etiquetas, { version: 1, marcas: [{ linea_hash: hash, atribucion: "propia" }] });
    const acuse = accion.etiquetas.aplicar(plan, { token: plan.token }, ioDe());
    assert.equal(acuse.ok, false);
    assert.equal(acuse.motivo, "simulacion-caducada");
    // El token de otro plan tampoco escribe.
    const est2 = accion.etiquetas.ver(insumosDe(acc), {});
    const plan2 = accion.etiquetas.simular(est2, [{ linea_hash: hash, beneficiario: "padres" }]);
    const acuse2 = accion.etiquetas.aplicar(plan2, { token: "token-ajeno" }, ioDe());
    assert.equal(acuse2.ok, false);
    assert.equal(acuse2.motivo, "simulacion-caducada");
  });
});

test("limpiar deja la fila sin asignar y quitar saca el registro entero", async () => {
  await conGemelos(async ({ acc }) => {
    const hash = await lineaHashDe(acc.db, "LUNARIA", { raiz: ROOT });
    let insumos = insumosDe(acc);
    let est = accion.etiquetas.ver(insumos, {});
    let plan = accion.etiquetas.simular(est, [{ linea_hash: hash, beneficiario: "padres", atribucion: "hermano" }]);
    accion.etiquetas.aplicar(plan, { token: plan.token }, ioDe());
    let leido = leerJsonPrivado(acc.etiquetas);
    // x = sin asignar: el registro desaparece del store (la ausencia no se guarda como valor).
    insumos = insumosDe(acc, leido.valor, leido.sha);
    est = accion.etiquetas.ver(insumos, {});
    plan = accion.etiquetas.simular(est, [{ linea_hash: hash, limpiar: true }]);
    accion.etiquetas.aplicar(plan, { token: plan.token }, ioDe());
    leido = leerJsonPrivado(acc.etiquetas);
    assert.equal(indexar(leido.valor).get(hash), undefined);
    // y la fila vuelve a ser visible como sin asignar.
    const sin = accion.etiquetas.ver(insumosDe(acc, leido.valor, leido.sha), { sinEtiqueta: true });
    assert.ok(sin.cola.some((f) => f.linea_hash === hash));
    // quitar es el plan hermano: escribe aunque no hubiera nada que quitar.
    const q = accion.quitar.simular(insumosDe(acc, leido.valor, leido.sha), hash);
    assert.equal(q.quitados, 0);
  });
});

test("CLI↔acción IDENTIDAD: la terminal por tubería y la acción dejan el MISMO etiquetas.json", async () => {
  await conGemelos(async ({ cli, acc }) => {
    const entradas = ["p", "h", "p h", "x", "q"];
    const r = spawnSync(process.execPath, [CLI, "--db", cli.db, "--etiquetas", cli.etiquetas, "--hoy", HOY], {
      input: `${entradas.join("\n")}\n`, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" },
    });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.ok(existsSync(cli.etiquetas));

    // La acción, con las mismas respuestas sobre el gemelo.
    const est = accion.etiquetas.ver(insumosDe(acc), {});
    const hashes = est.cola.slice(0, 4).map((f) => f.linea_hash);
    const respuestas = [
      { linea_hash: hashes[0], beneficiario: "padres" },
      { linea_hash: hashes[1], atribucion: "hermano" },
      { linea_hash: hashes[2], beneficiario: "padres", atribucion: "hermano" },
      { linea_hash: hashes[3], limpiar: true },
    ];
    const plan = accion.etiquetas.simular(est, respuestas);
    accion.etiquetas.aplicar(plan, { token: plan.token }, ioDe());

    const bytesCli = readFileSync(cli.etiquetas, "utf8");
    const bytesAcc = readFileSync(acc.etiquetas, "utf8");
    assert.equal(bytesCli, bytesAcc);
  });
});

test("CLI: --estado cuenta sin tocar el ledger; banderas desconocidas y valores inválidos se niegan nombrados", async () => {
  await conGemelos(async ({ cli }) => {
    const marcado = spawnSync(process.execPath, [CLI, "--etiquetas", cli.etiquetas, "--estado"], { encoding: "utf8" });
    assert.equal(marcado.status, 0);
    assert.match(marcado.stdout, /0 marca\(s\)/);

    const mala = spawnSync(process.execPath, [CLI, "--atribucion", "primo"], { encoding: "utf8" });
    assert.equal(mala.status, 2);
    assert.match(mala.stderr, /Otra palabra no entra/);

    const bandera = spawnSync(process.execPath, [CLI, "--atribuciones", "hermano"], { encoding: "utf8" });
    assert.equal(bandera.status, 2);
    assert.match(bandera.stderr, /--atribuciones/);
  });
});

test("CLI: los totales declaran el subconjunto y la base intacta", async () => {
  await conGemelos(async ({ cli, acc }) => {
    const hash = await lineaHashDe(acc.db, "ZORVEX VELMONTE", { raiz: ROOT });
    escribirJsonPrivado(cli.etiquetas, { version: 1, marcas: [{ linea_hash: hash, atribucion: "hermano", fecha: HOY }] });
    const r = spawnSync(process.execPath, [CLI, "--db", cli.db, "--etiquetas", cli.etiquetas, "--atribucion", "hermano", "--hoy", HOY], {
      input: "q\n", encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" },
    });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /base del alcance/);
    assert.match(r.stdout, /intacta/);
    // El subconjunto filtrado (1 fila) se muestra contra la base (18): la deuda no se reduce.
    assert.match(r.stdout, /1 de 1 fila\(s\)/);
  });
});
