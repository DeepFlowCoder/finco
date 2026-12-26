// tanda: rapida
// A lock its holder releases while another process checks it is free, not an orphan. Intent: the defect where a claim
// found the lock taken, then read no owner because the holder had just released it, judged the lock orphaned and
// refused at once, so a volume act waiting with a 60 s budget failed with "another act holds the lock". A lock that
// stands with no readable owner is still refused. Removing a lock never deletes one its holder still holds: a lock dir
// taken out that is not the one judged and cannot go back is set aside until its holder releases it. Real processes, an
// invented installation, a lock root of this file.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { once } from "node:events";
import { inventarioDeCandados, retirarCandadoHuerfano, rutaDelCandado, tomarCandados } from "./candado-escritura.mjs";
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

function duenoEn(candado) {
  try { return JSON.parse(readFileSync(join(candado, "dueno.json"), "utf8")); } catch { return null; }
}

/** Runs `fn` while the first move of `candado` out of the lock root calls `antes` just before it and `despues` just after. */
function alSacar(candado, { antes = () => {}, despues = () => {} }, fn) {
  const real = fs.renameSync;
  let hecho = false;
  fs.renameSync = function (de, a) {
    if (hecho || de !== candado || !basename(String(a)).startsWith(".retirando-")) return real.call(this, de, a);
    hecho = true;
    antes();
    real.call(this, de, a);
    despues();
  };
  syncBuiltinESMExports();
  try { return fn(); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
}

test("a lock dir taken out by mistake that cannot go back stays until its holder releases it", async () => {
  const { recurso } = operacion();
  const candado = rutaDelCandado(recurso);
  const muerto = spawnSync(process.execPath, ["-e", ""]).pid;
  mkdirSync(candado, { mode: 0o700 });
  writeFileSync(join(candado, "dueno.json"), JSON.stringify({ clave: basename(candado), token: "huerfano", pid: muerto, autor: { acto: "prueba" } }));
  const senal = join(base, "toma-ya");
  const titular = spawn(process.execPath, ["--input-type=module", "-e", `
    import { existsSync } from "node:fs";
    import { tomarCandados } from ${JSON.stringify(MODULO)};
    while (!existsSync(process.argv[2]));
    const candado = tomarCandados([process.argv[1]], { acto: "prueba" }, [], ${JSON.stringify(SIN_HOGAR)});
    console.log(candado.permisos[0].token);
    process.stdin.on("end", () => { candado.liberar(); console.log("liberado"); }).resume();`, recurso, senal], { stdio: ["pipe", "pipe", "inherit"] });
  let salida = "";
  titular.stdout.on("data", (b) => { salida += b; });
  const cerrado = once(titular, "close");
  // A remover outside the rules swaps the orphan for the holder's live lock just before the retirer moves the lock dir
  // out, and a claim takes the freed path at once: the retirer finds it took out a lock it must decline.
  let otro;
  const retiro = alSacar(candado, {
    antes: () => {
      rmSync(candado, { recursive: true, force: true });
      writeFileSync(senal, "");
      const hasta = Date.now() + 10000;
      while (duenoEn(candado)?.pid !== titular.pid) if (Date.now() > hasta) throw new Error("the holder did not take the lock");
    },
    despues: () => { otro = tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR); },
  }, () => retirarCandadoHuerfano(basename(candado)));
  try {
    assert.deepEqual(retiro, { retirado: false, motivo: "cambio" });
    while (!salida.includes("\n")) await once(titular.stdout, "data");
    const apartado = join(RAIZ_CANDADOS, `.apartado-${salida.trim()}`);
    assert.equal(duenoEn(apartado)?.pid, titular.pid, "the holder's lock dir was set aside, not deleted");
    assert.equal(duenoEn(candado)?.token, otro.permisos[0].token, "the claim that took the path keeps it");
    titular.stdin.end();
    assert.equal((await cerrado)[0], 0, "the holder ended cleanly");
    assert.match(salida, /liberado/);
    assert.equal(existsSync(apartado), false, "the holder's release removed its set-aside lock dir");
    assert.equal(duenoEn(candado)?.token, otro.permisos[0].token, "the holder's release left the other claim's lock alone");
  } finally {
    titular.stdin.end();
    otro?.liberar();
  }
  assert.deepEqual(readdirSync(RAIZ_CANDADOS), [], "no lock, turn or set-aside lock dir is left behind");
});

test("a second release of a claim leaves the claim that followed it in place", () => {
  const { recurso } = operacion();
  const candado = rutaDelCandado(recurso);
  const primero = tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR);
  primero.liberar();
  const siguiente = tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR);
  // Were the second release to move the lock dir out, a claim would take the freed path before it could go back.
  let otro;
  try {
    alSacar(candado, { despues: () => { otro = tomarCandados([recurso], { acto: "prueba" }, [], SIN_HOGAR); } }, () => primero.liberar());
    assert.equal(otro, undefined, "the second release did not move the lock dir");
    assert.equal(duenoEn(candado)?.token, siguiente.permisos[0].token, "the claim that followed still holds the lock");
  } finally {
    otro?.liberar();
    siguiente.liberar();
  }
  assert.deepEqual(readdirSync(RAIZ_CANDADOS), [], "no lock or set-aside lock dir is left behind");
});

test("a retirer killed during its turn leaves the turn as an orphan that is retired like any other", () => {
  const { recurso } = operacion();
  const candado = rutaDelCandado(recurso);
  const clave = basename(candado);
  const muerto = spawnSync(process.execPath, ["-e", ""]).pid;
  mkdirSync(candado, { mode: 0o700 });
  writeFileSync(join(candado, "dueno.json"), JSON.stringify({ clave, token: "huerfano", pid: muerto, autor: { acto: "prueba" } }));
  // The retirer checks the dead owner once before its turn and once inside it: it dies at the second check.
  const retirador = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { retirarCandadoHuerfano } from ${JSON.stringify(MODULO)};
    const kill = process.kill;
    let vistas = 0;
    process.kill = function (pid, senal) {
      if (pid === ${muerto} && ++vistas === 2) kill.call(process, process.pid, "SIGKILL");
      return kill.call(this, pid, senal);
    };
    retirarCandadoHuerfano(process.argv[1]);`, clave]);
  assert.equal(retirador.signal, "SIGKILL");
  const turno = inventarioDeCandados().find((c) => c.dueno?.autor?.acto === "candados.retirar");
  assert.equal(turno?.estado, "huerfano", "the killed retirer's turn is an orphan");
  assert.deepEqual(retirarCandadoHuerfano(clave), { retirado: false, motivo: "en-retiro" }, "the lock waits while the orphaned turn stands");
  assert.equal(retirarCandadoHuerfano(turno.clave).retirado, true, "the orphaned turn is retired like any orphan");
  assert.equal(retirarCandadoHuerfano(clave).retirado, true, "then the lock is retired");
  assert.deepEqual(readdirSync(RAIZ_CANDADOS), [], "no lock or turn is left behind");
});
