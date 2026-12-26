// tanda: rapida
// A lock its holder releases while another process checks it is free, not an orphan. Intent: the defect where a claim
// found the lock taken, then read no owner because the holder had just released it, judged the lock orphaned and
// refused at once, so a volume act waiting with a 60 s budget failed with "another act holds the lock". A lock that
// stands with no readable owner is still refused. Real processes, an invented installation, a lock root of this file.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { rutaDelCandado, tomarCandados } from "./candado-escritura.mjs";
import { conCerrojo, rutasDelVolumen } from "./volumen-estado.mjs";

const RAIZ_CANDADOS = mkdtempSync(join(tmpdir(), "candado-carrera-"));
process.env.FC_CANDADOS_RAIZ = RAIZ_CANDADOS;
const base = mkdtempSync(join(tmpdir(), "candado-carrera-hogar-"));
after(() => { rmSync(RAIZ_CANDADOS, { recursive: true, force: true }); rmSync(base, { recursive: true, force: true }); });

const MODULO = new URL("./candado-escritura.mjs", import.meta.url).href;
const SIN_HOGAR = { sinVerificarHogar: true };
const BUDGET_MS = 60000;

/** An installation root and the resource `conCerrojo(raiz, "operacion")` locks. */
function operacion() {
  const raiz = mkdtempSync(join(base, "instalacion-"));
  return { raiz, recurso: join(rutasDelVolumen(raiz).dir, "operacion") };
}

test("a waiter with a 60 s budget is never refused by a holder that takes and releases the lock in a loop", async () => {
  const { raiz, recurso } = operacion();
  // The holder yields to its event loop between rounds so the end of its stdin can stop it.
  const titular = spawn(process.execPath, ["--input-type=module", "-e", `
    import { tomarCandados } from ${JSON.stringify(MODULO)};
    let tomadas = 0, huerfanas = 0, seguir = true;
    process.stdin.on("end", () => { seguir = false; }).resume();
    function vuelta() {
      for (let i = 0; i < 200; i++) {
        try { tomarCandados([process.argv[1]], { acto: "prueba" }, [], ${JSON.stringify(SIN_HOGAR)}).liberar(); }
        catch (e) { if (e.codigo !== "escritura-en-curso") throw e; if (e.huerfano) huerfanas++; continue; }
        if (++tomadas === 1) console.log("listo");
      }
      if (seguir) setImmediate(vuelta); else console.log(JSON.stringify({ tomadas, huerfanas }));
    }
    vuelta();`, recurso], { stdio: ["pipe", "pipe", "inherit"] });
  let salida = "";
  titular.stdout.on("data", (b) => { salida += b; });
  const cerrado = once(titular, "close");
  const rechazos = [];
  try {
    await Promise.race([once(titular.stdout, "data"), cerrado.then(() => { throw new Error("the holder ended before it took the lock"); })]);
    assert.match(salida, /^listo/, "the holder took and released the lock before the waits began");
    for (let i = 0; i < 300; i++) {
      try { conCerrojo(raiz, "operacion", () => {}, { esperaMs: BUDGET_MS }); }
      catch (e) { rechazos.push(e.codigo ?? String(e)); }
    }
  } finally { titular.stdin.end(); }
  assert.equal((await cerrado)[0], 0, "the holder ended cleanly");
  const titularVio = JSON.parse(salida.trim().split("\n").at(-1));
  assert.deepEqual(rechazos, [], "no wait was refused");
  assert.equal(titularVio.huerfanas, 0, "the holder never took the waiter's released lock for an orphan");
  assert.ok(titularVio.tomadas > 1, "the holder kept taking the lock while the waits ran");
  assert.deepEqual(readdirSync(RAIZ_CANDADOS), [], "no lock and no half-built claim is left behind");
});

test("a lock that stands with no readable owner is still refused at once", () => {
  const { raiz, recurso } = operacion();
  mkdirSync(rutaDelCandado(recurso), { mode: 0o700 });
  try {
    assert.throws(() => tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR), { codigo: "escritura-en-curso", huerfano: true });
    const desde = performance.now();
    assert.throws(() => conCerrojo(raiz, "operacion", () => {}, { esperaMs: BUDGET_MS }), { codigo: "volumen-ocupado-por-otro-acto" });
    assert.ok(performance.now() - desde < BUDGET_MS, "the waiter refused without spending its budget");
    assert.equal(existsSync(rutaDelCandado(recurso)), true, "the owner-less lock stays where it was");
  } finally { rmSync(rutaDelCandado(recurso), { recursive: true, force: true }); }
});

test("an owner that released its lock just before it died leaves the lock free", () => {
  const { recurso } = operacion();
  const muerto = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { tomarCandados } from ${JSON.stringify(MODULO)};
    tomarCandados([process.argv[1]], { acto: "prueba" }, [], ${JSON.stringify(SIN_HOGAR)});
    process.kill(process.pid, "SIGKILL");`, recurso]);
  assert.equal(muerto.signal, "SIGKILL");
  const candado = rutaDelCandado(recurso);
  assert.throws(() => tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR), { codigo: "escritura-en-curso", huerfano: true }, "the killed owner's lock is an orphan while it stays");
  // The claim checks the owner's process after reading its owner file: the lock goes in between, as a release would.
  const kill = process.kill;
  process.kill = function (pid, senal) {
    if (pid === muerto.pid) rmSync(candado, { recursive: true, force: true });
    return kill.call(this, pid, senal);
  };
  let tomado;
  try { tomado = tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR); }
  finally { process.kill = kill; }
  assert.equal(JSON.parse(readFileSync(join(candado, "dueno.json"), "utf8")).pid, process.pid, "this process holds the lock now");
  tomado.liberar();
  assert.equal(existsSync(candado), false);
});
