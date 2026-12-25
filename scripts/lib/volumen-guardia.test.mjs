// When the volume closes by itself. Intent: FINC-71 plan card, «cierre»: the captain chose «A los 15 minutos sin usar finco y
// al dormir la Mac». The real sleep notification is the chip helper's and cannot be provoked here; what is checked is the
// decision, the loop and the wake-up net (a clock that jumped means the Mac slept).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { iniciarGuardia, vigilarVolumen } from "./volumen-guardia.mjs";
import { rutasDelVolumen } from "./volumen-estado.mjs";

const MIN = 60 * 1000;

// Runs the guardian on a clock the test drives and returns how long after the last use it closed, and why.
async function cierraDespuesDe({ salto = 0, motivoEsperado = false } = {}) {
  const raiz = instalacion(), r = reloj(1_000_000_000), lineas = [];
  utimesSync(writeUso(raiz), r.ahora() / 1000, r.ahora() / 1000);
  let abierto = true, primera = true;
  await vigilarVolumen({
    raiz, ahora: r.ahora, montado: () => abierto, log: (l) => lineas.push(l), cerrar: () => { abierto = false; },
    esperar: async (ms) => { r.saltar(primera ? salto || ms : ms); primera = false; },
  });
  return { tras: r.ahora() - 1_000_000_000, motivo: lineas.find((l) => /cerrado por/.test(l)) };
}

test("the volume closes at 15 minutes without use, never earlier", async () => {
  const { tras, motivo } = await cierraDespuesDe();
  assert.ok(tras >= 15 * MIN && tras < 15 * MIN + 30 * 1000, `closed ${tras} ms after the last use`);
  assert.match(motivo, /inactividad/);
});

test("a tick that came much later than planned means the Mac slept, even with recent use", async () => {
  const { tras, motivo } = await cierraDespuesDe({ salto: 8 * MIN });
  assert.ok(tras >= 8 * MIN && tras < 9 * MIN, `closed ${tras} ms after the last use`);
  assert.match(motivo, /sueno/);
});

test("a close owed at sleep is carried out on the next tick even with recent use, and the owed marker is removed", async () => {
  const raiz = instalacion(), r = reloj(3_000_000_000), lineas = [];
  utimesSync(writeUso(raiz), r.ahora() / 1000, r.ahora() / 1000);
  writeFileSync(rutasDelVolumen(raiz).sleepPending, "");
  let abierto = true;
  await vigilarVolumen({ raiz, ahora: r.ahora, esperar: r.esperar, montado: () => abierto, log: (l) => lineas.push(l), closePending: () => existsSync(rutasDelVolumen(raiz).sleepPending), cerrar: () => { abierto = false; } });
  assert.match(lineas.join("\n"), /cerrado por sueno/);
  assert.ok(r.ahora() - 3_000_000_000 <= 15 * 1000, "closed on the first tick");
  assert.equal(existsSync(rutasDelVolumen(raiz).sleepPending), false);
});

test("a pid on file that is dead, or alive but not this installation's guardian, does not count as a guardian", () => {
  // Intent: FINC-123 «guardia-fallo-silencioso»: a reused pid must not keep the volume unwatched.
  for (const pid of [4_000_000, process.pid]) {
    const raiz = instalacion();
    writeFileSync(rutasDelVolumen(raiz).guardia, `${pid}\n`);
    let lanzados = 0;
    iniciarGuardia(raiz, { lanzar: () => { lanzados++; }, esperar: () => {} });
    assert.equal(lanzados, 1, `pid ${pid} was taken for the guardian`);
  }
});

let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-guardia-")); });
after(() => rmSync(base, { recursive: true, force: true }));
const instalacion = () => {
  const raiz = mkdtempSync(join(base, "inst-"));
  mkdirSync(rutasDelVolumen(raiz).dir);
  return raiz;
};

/** A clock the test moves; `esperar` advances it by the tick, like time passing between ticks. */
function reloj(inicio) {
  let t = inicio, vueltas = 0;
  // 15 idle minutes are 60 ticks; a guardian that never closes must fail the test, not spin on a clock that cannot time out.
  const contar = () => { if (++vueltas > 500) throw new Error("the guardian never closed"); };
  return { ahora: () => t, esperar: async (ms) => { contar(); t += ms; }, saltar: (ms) => { contar(); t += ms; } };
}

test("the loop closes the volume after 15 idle minutes, ends once it is closed, and removes its pid file", async () => {
  const raiz = instalacion(), r = reloj(1_000_000_000);
  utimesSync(writeUso(raiz), r.ahora() / 1000, r.ahora() / 1000);
  let abierto = true, cierres = 0;
  const fin = await vigilarVolumen({ raiz, ahora: r.ahora, esperar: r.esperar, montado: () => abierto, log: () => {}, cerrar: () => { cierres++; abierto = false; } });
  assert.equal(fin, "cerrado");
  assert.equal(cierres, 1);
  assert.ok(r.ahora() - 1_000_000_000 >= 15 * MIN && r.ahora() - 1_000_000_000 < 15 * MIN + 30 * 1000);
  assert.equal(existsSync(rutasDelVolumen(raiz).guardia), false);
});

function writeUso(raiz) { writeFileSync(rutasDelVolumen(raiz).uso, ""); return rutasDelVolumen(raiz).uso; }

test("use keeps it open; a close refused because a program holds the volume is retried on the next tick, never forced", async () => {
  const raiz = instalacion(), r = reloj(2_000_000_000);
  const uso = writeUso(raiz);
  let abierto = true, intentos = 0;
  const fin = await vigilarVolumen({
    raiz, ahora: r.ahora, montado: () => abierto, log: () => {},
    esperar: async (ms) => { r.saltar(ms); if (r.ahora() < 2_000_000_000 + 10 * MIN) utimesSync(uso, r.ahora() / 1000, r.ahora() / 1000); },
    cerrar: () => { intentos++; if (intentos < 3) throw Object.assign(new Error("ocupado"), { codigo: "volumen-ocupado" }); abierto = false; },
  });
  assert.equal(fin, "cerrado");
  assert.equal(intentos, 3);
  assert.ok(r.ahora() >= 2_000_000_000 + 25 * MIN, "closed only after the last use plus 15 minutes");
});

test("a clock that jumped while the process was frozen closes the volume at once, whatever the last use", async () => {
  const raiz = instalacion(), r = reloj(3_000_000_000);
  const uso = writeUso(raiz);
  let abierto = true, tick = 0;
  const fin = await vigilarVolumen({
    raiz, ahora: r.ahora, montado: () => abierto, log: () => {},
    esperar: async (ms) => { tick++; r.saltar(tick === 2 ? 6 * MIN : ms); utimesSync(uso, r.ahora() / 1000, r.ahora() / 1000); },
    cerrar: () => { abierto = false; },
  });
  assert.equal(fin, "cerrado");
  assert.ok(r.ahora() - 3_000_000_000 < 8 * MIN, "closed on waking, long before 15 idle minutes");
});

test("a second guardian is not started while one runs, and a stale pid file does not stop a new one", () => {
  const raiz = instalacion();
  const lanzados = [];
  const lanzar = (cmd, args, opciones) => lanzados.push({ cmd, args, opciones });
  let viva = false;
  const sin = { lanzar, esperar: () => { viva = true; }, vivaAhora: () => viva };
  assert.deepEqual(iniciarGuardia(raiz, sin), { iniciada: true, vivo: true });
  assert.match(lanzados[0].args[0], /scripts\/volumen\.mjs$/);
  assert.equal(lanzados[0].args[1], "guardia");
  assert.equal(lanzados[0].opciones.detached, true);
  assert.deepEqual(iniciarGuardia(raiz, { ...sin, vivaAhora: () => true }), { iniciada: false, vivo: true });
  assert.equal(lanzados.length, 1);
});

test("a guardian that never writes its pid is reported as not running, so the caller can say the volume will not close by itself", () => {
  // Intent: FINC-123 «guardia-fallo-silencioso»: starting is confirmed, never assumed.
  const raiz = instalacion();
  assert.deepEqual(iniciarGuardia(raiz, { lanzar: () => {}, esperar: () => {}, vivaAhora: () => false }), { iniciada: true, vivo: false });
});

test("a close refused around a sleep stays owed on the next tick, even though the marker is recent by then", async () => {
  // Intent: FINC-123 «guardia-fallo-silencioso»: the sleep reason must not be lost when the first close is refused.
  const raiz = instalacion(), r = reloj(4_000_000_000);
  const uso = writeUso(raiz);
  let abierto = true, tick = 0, intentos = 0;
  const fin = await vigilarVolumen({
    raiz, ahora: r.ahora, montado: () => abierto, log: () => {},
    esperar: async (ms) => { tick++; r.saltar(tick === 2 ? 6 * MIN : ms); utimesSync(uso, r.ahora() / 1000, r.ahora() / 1000); },
    cerrar: () => { intentos++; if (intentos === 1) throw Object.assign(new Error("ocupado"), { codigo: "volumen-ocupado" }); abierto = false; },
  });
  assert.equal(fin, "cerrado");
  assert.equal(intentos, 2);
  assert.ok(r.ahora() - 4_000_000_000 < 8 * MIN, "retried at the next tick, not after 15 more minutes");
});

test("a missing use marker closes the volume at the first tick instead of keeping it open unwatched", async () => {
  // Intent: FINC-123 «guardia-fallo-silencioso»: no marker is «never used», not «used now».
  const raiz = instalacion(), r = reloj(5_000_000_000);
  let abierto = true;
  const fin = await vigilarVolumen({ raiz, ahora: r.ahora, esperar: r.esperar, montado: () => abierto, log: () => {}, cerrar: () => { abierto = false; } });
  assert.equal(fin, "cerrado");
  assert.ok(r.ahora() - 5_000_000_000 <= 15 * 1000, "closed at the first tick");
});
