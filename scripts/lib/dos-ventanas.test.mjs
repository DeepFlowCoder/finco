// Intent: the captain chose to keep the two-household window journey in the automatic tests (review of the two-installation change).
// Observer: a person who opens finco's window for two households of one Mac and uses one browser for both. Resources: one synthetic
// package, two invented usage folders registered in a Mac list of their own, two app receivers on ephemeral ports (PUERTO_APP), no
// FC_LOG (each window must pick its log by itself); no launchd, Tailscale or account. Limit: the opening link is read from the window's
// output instead of opened in a browser, and the ports are not the rows' own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { instalacionDe, registrarInstalacion } from "./instalaciones-hogar.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));

/** A synthetic finco.app: the repository's own code and installer scripts, no tests. */
function paquete(tmp) {
  const app = join(tmp, "finco.app"), res = join(app, "Contents", "Resources");
  mkdirSync(join(res, "bin"), { recursive: true });
  cpSync(join(RAIZ, "scripts"), join(res, "codigo", "scripts"), { recursive: true, filter: (o) => !o.endsWith(".test.mjs") });
  cpSync(join(RAIZ, "ops"), join(res, "codigo", "ops"), { recursive: true });
  cpSync(join(RAIZ, "db"), join(res, "codigo", "db"), { recursive: true });
  mkdirSync(join(res, "codigo", "onboarding"), { recursive: true });
  for (const f of ["perfiles.json", "taxonomy.json"]) cpSync(join(RAIZ, f), join(res, "codigo", f));
  writeFileSync(join(res, "version"), "v1.0-prueba\n");
  cpSync(join(RAIZ, "instalador/fonts.conf"), join(res, "fonts.conf"));
  cpSync(join(RAIZ, "instalador/preparar.sh"), join(res, "preparar.sh"));
  cpSync(join(RAIZ, "instalador/servidor.sh"), join(res, "bin", "servidor.sh"));
  symlinkSync(process.execPath, join(res, "bin", "node"));
  return join(res, "bin", "servidor.sh");
}

test("journey: two windows of one Mac keep their own logs and sessions, and closing the second leaves the first working", { timeout: 120_000 }, async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "dos-ventanas-"));
  const registros = join(tmp, "registros"), lista = join(tmp, "mac", "instalaciones.json");
  const usoA = join(tmp, "casa"), usoB = join(tmp, "padres");
  mkdirSync(registros);
  for (const d of [usoA, usoB]) mkdirSync(d, { mode: 0o700 });
  registrarInstalacion(lista, { carpeta: usoA, nombre: "Casa", fila: 1 });
  registrarInstalacion(lista, { carpeta: usoB, nombre: "Padres", fila: 2 });
  const servidor = paquete(tmp);
  const ventanas = [];
  const entorno = (uso, puerto) => {
    const { NODE_TEST_CONTEXT, FC_LOG, ...base } = process.env;
    return { ...base, PATH: `${dirname(process.execPath)}:/usr/sbin:/usr/bin:/bin`, HOME: tmp, TMPDIR: registros, FINCO_CARPETA: uso, FC_LISTA_INSTALACIONES: lista,
      FC_CANDADOS_RAIZ: join(tmp, "candados"), PUERTO_APP: String(puerto), FC_ABRIR: "echo" };
  };
  t.after(() => {
    for (const v of ventanas) { spawnSync("bash", [join(v.uso, "ops", "app.sh"), "cerrar"], { cwd: v.uso, env: entorno(v.uso, v.puerto) }); v.proceso.kill(); }
    rmSync(tmp, { recursive: true, force: true });
  });
  async function abrir(uso, nombre) {
    const puerto = await puertoDeDescarte();
    const salida = join(tmp, `${nombre}.out`), fd = openSync(salida, "w");
    const proceso = spawn("sh", [servidor], { cwd: tmp, env: entorno(uso, puerto), stdio: ["ignore", fd, fd] });
    closeSync(fd);
    const v = { uso, puerto, proceso, salida };
    ventanas.push(v);
    const limite = Date.now() + 60_000;
    let enlace;
    while (!(enlace = /http:\/\/127\.0\.0\.1:\d+\/entrar\?t=[\w-]+/.exec(readFileSync(salida, "utf8"))) && proceso.exitCode === null && Date.now() < limite) await new Promise((r) => setTimeout(r, 200));
    assert.ok(enlace, `the window gave no link:\n${readFileSync(salida, "utf8")}`);
    v.enlace = enlace[0];
    return v;
  }
  const jar = new Map();
  const entrar = async (v) => {
    const r = await fetch(v.enlace, { redirect: "manual" });
    assert.equal(r.status, 303);
    const [n, val] = r.headers.get("set-cookie").split(";")[0].split("=");
    jar.set(n, val);
    return n;
  };
  const galleta = () => [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
  const estado = async (v, cookie) => (await fetch(`http://127.0.0.1:${v.puerto}/`, { headers: cookie ? { cookie } : {}, redirect: "manual", signal: AbortSignal.timeout(3000) })).status;

  const A = await abrir(usoA, "a");
  const logA = join(registros, instalacionDe(usoA, { ruta: lista }).ventana), logB = join(registros, instalacionDe(usoB, { ruta: lista }).ventana);
  assert.equal(logA, join(registros, "finco.log"));
  // The first window keeps writing its log while the second one opens.
  appendFileSync(logA, "linea de la primera ventana\n");
  const antes = readFileSync(logA, "utf8");
  const B = await abrir(usoB, "b");
  assert.equal(readFileSync(logA, "utf8"), antes, "opening the second window left the first window's log as it was");
  assert.ok(existsSync(logB) && logB !== logA, "the second window has a log of its own");
  assert.doesNotMatch(readFileSync(logB, "utf8"), /primera ventana/);
  assert.equal(await entrar(A), instalacionDe(usoA, { ruta: lista }).cookieApp);
  assert.equal(await entrar(B), instalacionDe(usoB, { ruta: lista }).cookieApp);
  assert.deepEqual([...jar.keys()].sort(), ["sesion", "sesion_2"], "one browser holds both windows' cookies");
  for (const v of [A, B]) {
    assert.equal(await estado(v, ""), 403, "without a session the window answers nothing");
    assert.notEqual(await estado(v, galleta()), 403, "with both cookies in the jar each window recognizes its own");
  }
  // Closing the second window closes its receiver only.
  const cierre = spawnSync("bash", [join(usoB, "ops", "app.sh"), "cerrar"], { cwd: usoB, env: entorno(usoB, B.puerto), encoding: "utf8" });
  assert.equal(cierre.status, 0, cierre.stdout + cierre.stderr);
  await assert.rejects(estado(B, galleta()), "the second window's receiver is gone");
  assert.notEqual(await estado(A, galleta()), 403, "the first window still answers its own session");
});
