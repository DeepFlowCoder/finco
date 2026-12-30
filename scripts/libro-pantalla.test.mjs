// Intent: the real executable, run with an active screen (a pseudo-terminal as its controlling terminal) and stdout and
// stderr redirected apart into files, puts names, amounts and the token on the screen only: stdout stays empty and stderr carries a category, never a value. Invented household in a
// temp folder, no personal data. The pseudo-terminal comes from Python's `pty`, which Linux and macOS both ship.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const LIBRO = fileURLToPath(new URL("./libro.mjs", import.meta.url));
// The child gets the pseudo-terminal as its controlling terminal; the parent hands back what reached the screen.
const PUENTE = `import os, pty, sys
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sh", ["sh", "-c", sys.argv[1]])
buf = b""
while True:
    try:
        d = os.read(fd, 4096)
    except OSError:
        break
    if not d:
        break
    buf += d
_, st = os.waitpid(pid, 0)
sys.stdout.buffer.write(buf)
sys.exit(os.waitstatus_to_exitcode(st))
`;

function entorno() {
  const dir = mkdtempSync(join(tmpdir(), "libro-pantalla-"));
  const raiz = join(dir, "casa");
  const aparte = join(dir, "salidas");
  mkdirSync(join(raiz, "data/hogar"), { recursive: true, mode: 0o700 });
  mkdirSync(aparte);
  writeFileSync(join(raiz, "data/hogar/personas.json"), JSON.stringify([{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }]), { mode: 0o600 });
  const correr = (argv, { entrada = false } = {}) => {
    const sh = (s) => `'${s.replaceAll("'", "'\\''")}'`;
    const cmd = `${sh(process.execPath)} ${sh(LIBRO)} ${argv.map(sh).join(" ")} ${entrada ? `<${sh(join(aparte, "acto.json"))}` : ""} >${sh(join(aparte, "stdout"))} 2>${sh(join(aparte, "stderr"))}`;
    const r = spawnSync("python3", ["-I", "-c", PUENTE, cmd], { encoding: "utf8", env: { ...process.env, FC_CANDADOS_RAIZ: join(dir, "candados") } });
    assert.equal(r.error, undefined, "python3 with pty must be there");
    return { pantalla: r.stdout, estado: r.status, stdout: readFileSync(join(aparte, "stdout"), "utf8"), stderr: readFileSync(join(aparte, "stderr"), "utf8") };
  };
  const acto = (a) => writeFileSync(join(aparte, "acto.json"), JSON.stringify(a), { mode: 0o600 });
  return { raiz, correr, acto, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

test("with an active screen the names, amounts and token reach the screen and neither redirected stream", () => {
  const e = entorno();
  try {
    const inicio = e.correr(["iniciar", "--raiz", e.raiz]);
    assert.equal(inicio.estado, 0);
    assert.match(inicio.pantalla, /libro: iniciado/);

    const vacios = (paso, r) => { assert.equal(r.stdout, "", `${paso}: stdout stays empty`); assert.equal(r.stderr, "", `${paso}: stderr stays empty on success`); };
    const guardar = (a) => {
      e.acto(a);
      const simulado = e.correr(["simular", "--raiz", e.raiz], { entrada: true });
      assert.equal(simulado.estado, 0);
      vacios("simular", simulado);
      const token = /token ([0-9a-f]{64})/.exec(simulado.pantalla)?.[1];
      assert.ok(token, "the token is shown on the screen");
      const aplicado = e.correr(["aplicar", "--token", token, "--raiz", e.raiz], { entrada: true });
      assert.equal(aplicado.estado, 0);
      vacios("aplicar", aplicado);
      return [simulado, aplicado];
    };
    const [simulado, aplicado] = guardar({ acto: "persona-anadir", nombre: "Dora Inventada", persona_hogar: "titular:ana@ejemplo.test" });
    assert.match(simulado.pantalla, /Dora Inventada/, "the name is shown on the screen");
    const [, segunda] = guardar({ acto: "persona-anadir", nombre: "Eli Inventada" });
    const [, gasto] = guardar({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial inventado", categoria: "gasto.vivienda", centavos: 100000, pagador_id: 1, prueba: "dicho", reparto: [1, 2] });

    const saldos = e.correr(["saldos", "--raiz", e.raiz]);
    assert.equal(saldos.estado, 0);
    assert.deepEqual(saldos.pantalla.split(/\r?\n/).filter(Boolean), ["Dora Inventada: $500.00", "Eli Inventada: \u2212$500.00", "Eli Inventada paga a Dora Inventada: $500.00"], "Dora is owed half of 1,000.00 and Eli pays it");

    for (const [paso, r] of Object.entries({ inicio, simulado, aplicado, segunda, gasto, saldos })) vacios(paso, r);
  } finally { e.limpiar(); }
});

test("a refusal with an active screen names a category on stderr and no value on either redirected stream", () => {
  const e = entorno();
  try {
    assert.equal(e.correr(["iniciar", "--raiz", e.raiz]).estado, 0);
    e.acto({ acto: "persona-anadir", nombre: "Dora Inventada", persona_hogar: "titular:ana@ejemplo.test" });
    const r = e.correr(["aplicar", "--token", "0".repeat(64), "--raiz", e.raiz], { entrada: true });
    assert.equal(r.estado, 1);
    assert.equal(r.stdout, "");
    assert.equal(r.stderr, "libro: RECHAZADO — [simulacion-caducada]\n");
    assert.ok(!/Dora|Inventada/.test(r.stderr + r.stdout), "no value on the redirected streams");
  } finally { e.limpiar(); }
});
