// Orphan retirers racing claims never take out a lock its holder still holds. Intent: the defect where two retirers saw
// the same orphan, the first retired it, a claim took the freed path, and the second one moved that live lock out to
// judge it; when another claim landed before it could put the lock back, it deleted it, and two holders believed they
// held the same lock. Real processes: one plants orphans, three retire them, three take and hold the lock and look,
// while they hold it, that it is still theirs. A lock root of this file and an invented resource.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { rutaDelCandado } from "./candado-escritura.mjs";

const RAIZ_CANDADOS = mkdtempSync(join(tmpdir(), "candado-retiro-carrera-"));
process.env.FC_CANDADOS_RAIZ = RAIZ_CANDADOS;
const base = mkdtempSync(join(tmpdir(), "candado-retiro-carrera-recurso-"));
after(() => { rmSync(RAIZ_CANDADOS, { recursive: true, force: true }); rmSync(base, { recursive: true, force: true }); });

const MODULO = new URL("./candado-escritura.mjs", import.meta.url).href;
const CARRERA_MS = 1000;

// Each role waits for the start file so all race at once, runs for CARRERA_MS and prints its counts as its last line.
const PRELUDIO = `
  import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
  import { randomUUID } from "node:crypto";
  import { join } from "node:path";
  import { claveDeRecurso, raizDeCandados, retirarCandadoHuerfano, rutaDelCandado, tomarCandados } from ${JSON.stringify(MODULO)};
  const [recurso, salida, muerto] = process.argv.slice(1);
  const ruta = rutaDelCandado(recurso);
  const clave = claveDeRecurso(recurso);
  const token = () => { try { return JSON.parse(readFileSync(join(ruta, "dueno.json"), "utf8")).token; } catch { return null; } };
  const esperar = (us) => { const hasta = performance.now() + us / 1000; while (performance.now() < hasta); };
  console.log("listo");
  while (!existsSync(salida));
  const fin = performance.now() + ${CARRERA_MS};
`;
const PAPELES = {
  // Plants a lock whose owner is a dead process whenever the path is free, a little after it saw it free, so the
  // holders win the path some of the time.
  plantador: `${PRELUDIO}
    let plantados = 0;
    while (performance.now() < fin) {
      if (existsSync(ruta)) continue;
      esperar(30);
      const armado = join(raizDeCandados(), ".armando-" + randomUUID());
      mkdirSync(armado);
      writeFileSync(join(armado, "dueno.json"), JSON.stringify({ clave, token: randomUUID(), pid: Number(muerto), autor: { acto: "prueba.huerfano" } }));
      try { renameSync(armado, ruta); plantados++; } catch { rmSync(armado, { recursive: true, force: true }); }
    }
    console.log(JSON.stringify({ plantados }));`,
  retirador: `${PRELUDIO}
    let retirados = 0;
    while (performance.now() < fin) if (retirarCandadoHuerfano(clave).retirado) retirados++;
    console.log(JSON.stringify({ retirados }));`,
  titular: `${PRELUDIO}
    let tomadas = 0, perdidas = 0;
    while (performance.now() < fin) {
      let candado;
      try { candado = tomarCandados([recurso], { acto: "prueba.titular" }, [], { sinVerificarHogar: true }); }
      catch (e) { if (e.codigo !== "escritura-en-curso") throw e; continue; }
      tomadas++;
      const propio = candado.permisos[0].token;
      const hasta = performance.now() + 0.1;
      do { if (token() !== propio) { perdidas++; break; } } while (performance.now() < hasta);
      candado.liberar();
    }
    console.log(JSON.stringify({ tomadas, perdidas }));`,
};

test("orphan retirers racing claims never take out a lock its holder still holds", async () => {
  const recurso = join(base, "recurso");
  const salida = join(base, "salida");
  const muerto = spawnSync(process.execPath, ["-e", ""]).pid;
  const roles = ["plantador", "retirador", "retirador", "retirador", "titular", "titular", "titular"];
  const hijos = roles.map((papel) => {
    const hijo = spawn(process.execPath, ["--input-type=module", "-e", PAPELES[papel], recurso, salida, String(muerto)], { stdio: ["ignore", "pipe", "inherit"] });
    let texto = "";
    hijo.stdout.on("data", (b) => { texto += b; });
    const listo = once(hijo.stdout, "data");
    const cuentas = once(hijo, "close").then(([codigo]) => {
      assert.equal(codigo, 0, `the ${papel} ended cleanly`);
      return JSON.parse(texto.trim().split("\n").at(-1));
    });
    return { papel, listo, cuentas };
  });
  await Promise.all(hijos.map((h) => h.listo));
  writeFileSync(salida, "");
  const cuentas = await Promise.all(hijos.map((h) => h.cuentas));
  const suma = (papel, campo) => cuentas.filter((_, i) => hijos[i].papel === papel).reduce((s, c) => s + c[campo], 0);
  assert.ok(suma("retirador", "retirados") > 0, "the retirers retired orphans while the holders raced them");
  assert.ok(suma("titular", "tomadas") > 0, "the holders took the lock while the retirers raced them");
  assert.equal(suma("titular", "perdidas"), 0, "no holder found its lock gone from the path while it held it");
  // The planter may have planted the last orphan after the retirers stopped.
  rmSync(rutaDelCandado(recurso), { recursive: true, force: true });
  assert.deepEqual(readdirSync(RAIZ_CANDADOS), [], "no lock dir taken out, set aside or half built is left behind");
});
