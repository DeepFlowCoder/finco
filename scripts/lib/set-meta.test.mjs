// La PUERTA de `meta` por el CLI real (SPEC-finanzas§horizontes-H2, GO 2026-10-08): `set-meta` y su
// atajo `ops/metas.sh`, sobre un ledger y un store SINTÉTICOS en temporales. Etiquetas y montos
// INVENTADOS; ningún test lee data/.
//
// Correr: node --test scripts/lib/set-meta.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const OBJETIVO = "48,765.00"; // centinela sintético: jamás puede salir en ningún mensaje
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

function conPar(fn) {
  const dir = mkdtempSync(join(tmpdir(), "set-meta-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const correr = (args, input = "") => {
    const r = spawnSync(process.execPath, [CLI, ...args, "--db", db, "--store", store], { cwd: ROOT, encoding: "utf8", input, env });
    return { status: r.status, out: `${r.stdout}${r.stderr}`, stderr: r.stderr };
  };
  const store_ = () => (existsSync(store) ? readFileSync(store, "utf8") : "");
  const metas = () => {
    const d = new DatabaseSync(db, { readOnly: true });
    try { return d.prepare("SELECT etiqueta, descripcion, target_centavos, deadline, orden, depende_de, estado, cuenta FROM meta ORDER BY etiqueta").all().map((m) => ({ ...m })); }
    finally { d.close(); }
  };
  try { fn({ dir, db, store, correr, store_, metas }); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("§SM-1 el objetivo por ARGV se niega por su nombre (exit 2) y nada se escribe; por STDIN entra", () => conPar(({ db, correr, store_, metas }) => {
  for (const b of ["--target", "--monto", "--valor", "--objetivo"]) {
    const r = correr(["set-meta", "--etiqueta", "viaje-sintetico", b, "1000"]);
    assert.equal(r.status, 2, `${b}: ${r.out}`);
    assert.match(r.stderr, /objetivo-por-argv/);
  }
  assert.match(correr(["set-meta", "--etiqueta", "viaje-sintetico", "--target=1000"]).stderr, /objetivo-por-argv/);
  assert.equal(store_(), "");
  assert.equal(existsSync(db), false, "ni siquiera se abrió el libro");

  const r = correr(["set-meta", "--etiqueta", "viaje-sintetico", "--deadline", "2031-12"], `$${OBJETIVO}\n`);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out.includes("48") || r.out.includes("4876500"), false, "la salida no lleva el objetivo");
  assert.match(r.out, /nace activa/);
  assert.match(r.out, /objetivo: declarado/);
  assert.deepEqual(metas(), [{ etiqueta: "viaje-sintetico", descripcion: null, target_centavos: 4876500, deadline: "2031-12", orden: null, depende_de: null, estado: "activa", cuenta: null }]);
}));

test("§SM-2 re-proyectar NO vacía el objetivo: sin STDIN no se toca, y otra entidad tampoco lo borra", () => conPar(({ correr, metas }) => {
  assert.equal(correr(["set-meta", "--etiqueta", "viaje-sintetico"], "3000\n").status, 0);
  // sin tubería (entrada vacía): el comando cambia SÓLO lo que nombra
  const r = correr(["set-meta", "--etiqueta", "Viaje-Sintetico", "--estado", "pausada"]);
  assert.equal(r.status, 0, r.out);
  assert.equal(correr(["set-evento", "--etiqueta", "evento-sintetico", "--deadline", "2031-01"]).status, 0);
  const [m] = metas();
  assert.deepEqual([m.etiqueta, m.target_centavos, m.estado], ["viaje-sintetico", 300000, "pausada"]);
  // una meta que ya existe no vuelve a «nacer activa»
  assert.doesNotMatch(r.out, /nace activa/);
}));

test("§SM-3 depende_de y cuenta FAIL-CLOSED, ciclo rechazado, estado cerrado: cada rechazo sin escribir un byte", () => conPar(({ correr, store_, metas }) => {
  assert.equal(correr(["set-meta", "--etiqueta", "viaje-sintetico", "--orden", "1"]).status, 0);
  const antes = store_();
  const casos = [
    [["--depende-de", "inventada"], /depende-de-inexistente[\s\S]*metas en el modelo: viaje-sintetico/],
    [["--cuenta", "inventada"], /cuenta-inexistente/],
    [["--estado", "lista"], /estado-invalido/],
    [["--orden", "0"], /orden-invalido/],
    [["--deadline", "dic 2031"], /deadline-invalido/],
    [["--fuente", "declarado"], /fuente-no-aplica-a-meta/],
  ];
  for (const [args, re] of casos) {
    const r = correr(["set-meta", "--etiqueta", "casa-sintetica", ...args]);
    assert.notEqual(r.status, 0, args.join(" "));
    assert.match(r.out, re, args.join(" "));
    assert.equal(store_(), antes, `${args.join(" ")} escribió el store`);
  }
  const ajena = correr(["set-meta", "--etiqueta", "casa-sintetica", "--saldo", "1"]);
  assert.equal(ajena.status, 2);
  assert.match(ajena.out, /bandera-no-aplica/);

  // con la referencia real, entra y se guarda CANÓNICA
  assert.equal(correr(["set-cuenta", "--etiqueta", "ahorro-sintetico", "--saldo", "10"]).status, 0);
  const ok = correr(["set-meta", "--etiqueta", "casa-sintetica", "--depende-de", "VIAJE-SINTETICO", "--cuenta", "Ahorro-Sintetico", "--orden", "2"]);
  assert.equal(ok.status, 0, ok.out);
  const casa = metas().find((m) => m.etiqueta === "casa-sintetica");
  assert.deepEqual([casa.depende_de, casa.cuenta, casa.orden], ["viaje-sintetico", "ahorro-sintetico", 2]);
  // el ciclo: viaje no puede esperar a casa, que espera a viaje
  const despues = store_();
  const ciclo = correr(["set-meta", "--etiqueta", "viaje-sintetico", "--depende-de", "casa-sintetica"]);
  assert.equal(ciclo.status, 1);
  assert.match(ciclo.out, /depende-de-ciclo/);
  const propia = correr(["set-meta", "--etiqueta", "viaje-sintetico", "--depende-de", "viaje-sintetico"]);
  assert.match(propia.out, /depende-de-si-misma/);
  assert.equal(store_(), despues);
}));

test("§SM-4 la cadena entra SÓLO por set-meta: slot-set la niega, y la forma vieja (descripción, plazo) sigue", () => conPar(({ correr, store_ }) => {
  for (const campo of ["target", "orden", "depende_de", "estado", "cuenta"]) {
    const r = correr(["slot-set", "--slot", `meta[viaje-sintetico].${campo}`, "--valor", campo === "estado" ? "activa" : "1"]);
    assert.equal(r.status, 1, campo);
    assert.match(r.out, /campo-solo-por-set-meta/, campo);
  }
  assert.equal(store_(), "");
  assert.equal(correr(["slot-set", "--slot", "meta[viaje-sintetico].deadline", "--valor", "2031-12"]).status, 0);
}));

test("§SM-4b `--depende-de libre-de-deudas` (D7 = a, M5) entra sin ninguna meta previa y se guarda canónico; una meta que se llame así se NIEGA por las dos puertas", () => conPar(({ correr, store_, metas }) => {
  const ok = correr(["set-meta", "--etiqueta", "depto-sintetico", "--depende-de", "Libre-De-Deudas", "--orden", "1"]);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(metas().find((m) => m.etiqueta === "depto-sintetico").depende_de, "libre-de-deudas");
  const antes = store_();
  for (const etq of ["libre-de-deudas", "LIBRE-DE-DEUDAS"]) {
    const r = correr(["set-meta", "--etiqueta", etq, "--orden", "2"]);
    assert.equal(r.status, 1, etq);
    assert.match(r.out, /etiqueta-reservada/, etq);
  }
  const lateral = correr(["slot-set", "--slot", "meta[libre-de-deudas].deadline", "--valor", "2031-12"]);
  assert.equal(lateral.status, 1);
  assert.match(lateral.out, /etiqueta-reservada/);
  assert.equal(store_(), antes, "ningún rechazo escribió el store");
  // el mensaje de una referencia inexistente nombra la reservada como opción
  assert.match(correr(["set-meta", "--etiqueta", "viaje-sintetico", "--depende-de", "libre-de-deuda"]).out, /depende-de-inexistente[\s\S]*«libre-de-deudas»/);
}));

// En el CI (Linux) `sh` es dash; en la Mac es bash. El guion se corre con los dos que haya, para que
// un bashismo no pase en local y reviente en el CI.
const SHELLS = ["sh", ...(existsSync("/bin/dash") ? ["/bin/dash"] : [])];

for (const shell of SHELLS) test(`§SM-5 ops/metas.sh (${shell}): pregunta, manda el objetivo por STDIN, y \`ver\` no imprime ni un peso`, () => conPar(({ db, store, metas }) => {
  const guion = (args, input) => spawnSync(shell, [join(ROOT, "ops", "metas.sh"), ...args], { cwd: ROOT, encoding: "utf8", input, env });
  // etiqueta, objetivo, plazo, orden, depende, estado, cuenta, descripción
  const nueva = guion(["nueva", db, store], `ahorro-sintetico\n${OBJETIVO}\n2032-06\n1\n\n\n\n\n`);
  assert.equal(nueva.status, 0, `${nueva.stdout}${nueva.stderr}`);
  // cambiar sin objetivo: Enter vacío no lo toca
  const cambio = guion(["nueva", db, store], "ahorro-sintetico\n\n\n\n\npausada\n\n\n");
  assert.equal(cambio.status, 0, `${cambio.stdout}${cambio.stderr}`);
  assert.deepEqual(metas().map((m) => [m.etiqueta, m.target_centavos, m.deadline, m.orden, m.estado]),
    [["ahorro-sintetico", 4876500, "2032-06", 1, "pausada"]]);
  const ver = guion(["ver", db, store], "");
  assert.equal(ver.status, 0, ver.stderr);
  assert.match(ver.stdout, /1 · ahorro-sintetico · pausada/);
  assert.match(ver.stdout, /objetivo declarado/);
  for (const s of ["48", "765", "4876500"]) assert.equal(ver.stdout.includes(s), false, `ver imprimió ${s}`);
  assert.equal(guion(["otra", db, store], "").status, 2);
}));
