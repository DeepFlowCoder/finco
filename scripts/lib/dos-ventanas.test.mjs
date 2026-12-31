// Intent: the captain chose to keep the two-household window journey in the automatic tests (review of the two-installation change).
// Observer: a person who opens finco's window for two households of one Mac and uses one browser for both. Resources: one synthetic
// package, two invented usage folders registered in a Mac list of their own, two app receivers on ephemeral ports (PUERTO_APP), no
// FC_LOG (each window must pick its log by itself); no launchd, Tailscale or account. Limit: the opening link is read from the window's
// output instead of opened in a browser, and the ports are not the rows' own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { instalacionDe, registrarInstalacion } from "./instalaciones-hogar.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));

/** A synthetic finco.app: the repository's own code and installer scripts, no tests. */
function paquete(tmp, llamadas) {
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
  // preparar.sh replaces the PATH with the package's bin first, so a stand-in that must see the package's own programs lives there.
  for (const n of ["launchctl", "tailscale"]) { writeFileSync(join(res, "bin", n), `#!/bin/sh\necho "${n} $*" >> '${llamadas}'\nexit 1\n`); chmodSync(join(res, "bin", n), 0o755); }
  mkdirSync(join(res, "programas"));
  cpSync(join(RAIZ, "instalador/apagar.sh"), join(res, "programas", "apagar"));
  return { servidor: join(res, "bin", "servidor.sh"), apagar: join(res, "programas", "apagar") };
}

test("journey: two windows of one Mac keep their own logs and sessions; closing the second with the package's own «apagar» and reopening it leaves the first's page and log working", { timeout: 120_000 }, async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "dos-ventanas-"));
  const registros = join(tmp, "registros"), lista = join(tmp, "mac", "instalaciones.json");
  const usoA = join(tmp, "casa"), usoB = join(tmp, "padres");
  mkdirSync(registros);
  for (const d of [usoA, usoB]) mkdirSync(d, { mode: 0o700 });
  registrarInstalacion(lista, { carpeta: usoA, nombre: "Casa", fila: 1 });
  registrarInstalacion(lista, { carpeta: usoB, nombre: "Padres", fila: 2 });
  const llamadas = join(tmp, "llamadas-al-anfitrion");
  const { servidor, apagar } = paquete(tmp, llamadas);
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
  async function intentar(uso, nombre) {
    const puerto = await puertoDeDescarte();
    const salida = join(tmp, `${nombre}.out`), fd = openSync(salida, "w");
    const proceso = spawn("sh", [servidor], { cwd: tmp, env: entorno(uso, puerto), stdio: ["ignore", fd, fd] });
    closeSync(fd);
    const v = { uso, puerto, proceso, salida };
    ventanas.push(v);
    const limite = Date.now() + 60_000;
    let enlace;
    while (!(enlace = /http:\/\/127\.0\.0\.1:\d+\/entrar\?t=[\w-]+/.exec(readFileSync(salida, "utf8"))) && proceso.exitCode === null && Date.now() < limite) await new Promise((r) => setTimeout(r, 200));
    v.enlace = enlace?.[0] ?? null;
    return v;
  }
  async function abrir(uso, nombre) {
    const v = await intentar(uso, nombre);
    assert.ok(v.enlace, `the window gave no link:\n${readFileSync(v.salida, "utf8")}`);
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
  const titulo = async (v, ruta, cookie = galleta()) => {
    const r = await fetch(`http://127.0.0.1:${v.puerto}${ruta}`, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(5000) });
    return { codigo: r.status, titulo: /<title>([^<]*)/.exec(await r.text())?.[1] ?? null };
  };
  // A page that asks nothing of the host's services; the household is told by its own cookie, which only its own window accepts.
  const PAGINA = { codigo: 200, titulo: "finco · tablero del hogar" };
  for (const [v, ajena] of [[A, `sesion_2=${jar.get("sesion_2")}`], [B, `sesion=${jar.get("sesion")}`]]) {
    assert.equal(await estado(v, ""), 403, "without a session the window answers nothing");
    assert.equal(await estado(v, ajena), 403, "a window refuses the other household's cookie");
    assert.deepEqual(await titulo(v, "/tablero"), PAGINA, "with both cookies in the jar each window serves its page");
  }
  const registroDeA = readFileSync(logA, "utf8");
  // Closing the second window the way the app does it (the package's «apagar») closes its receiver only.
  const cierre = spawnSync("sh", [apagar], { cwd: tmp, env: entorno(usoB, B.puerto), encoding: "utf8" });
  assert.equal(cierre.status, 0, cierre.stdout + cierre.stderr);
  await assert.rejects(estado(B, galleta()), "the second window's receiver is gone");
  assert.deepEqual(await titulo(A, "/tablero"), PAGINA, "the first window still serves its page");
  assert.equal(readFileSync(logA, "utf8"), registroDeA, "closing the second window left the first window's log as it was");
  // Reopen it with the same browser jar: its new session replaces only its own cookie and the first window's page and log stay.
  const B2 = await abrir(usoB, "b2");
  assert.equal(await entrar(B2), "sesion_2");
  assert.deepEqual([...jar.keys()].sort(), ["sesion", "sesion_2"]);
  assert.deepEqual(await titulo(B2, "/tablero"), PAGINA);
  assert.deepEqual(await titulo(A, "/tablero"), PAGINA);
  assert.equal(readFileSync(logA, "utf8"), registroDeA, "reopening the second window left the first window's log as it was");
  // A damaged list never lets a window guess a row: the second window refuses to open and the first goes on.
  spawnSync("bash", [join(usoB, "ops", "app.sh"), "cerrar"], { cwd: usoB, env: entorno(usoB, B2.puerto) });
  writeFileSync(lista, "{no es json", { mode: 0o600 });
  const rota = await intentar(usoB, "b3");
  assert.equal(rota.enlace, null, "with a damaged list the window opens no link");
  assert.deepEqual(await titulo(A, "/tablero"), PAGINA, "the first window answers while the list is damaged");
  assert.equal(readFileSync(logA, "utf8"), registroDeA);
  // Scope: launchctl and tailscale as the package's own programs resolve them (its PATH), proven reachable by the control below;
  // the macOS disk-encryption query uses an absolute path and is not watched here.
  assert.equal(existsSync(llamadas) ? readFileSync(llamadas, "utf8") : "", "", "no window of the journey asked launchd or Tailscale");
  spawnSync("sh", ["-c", `PAQUETE='${join(tmp, "finco.app")}'; . "$PAQUETE/Contents/Resources/preparar.sh"; launchctl print control; tailscale status`], { env: entorno(usoA, A.puerto) });
  assert.match(readFileSync(llamadas, "utf8"), /^launchctl print control\ntailscale status\n$/, "control: the stand-ins are what the package's programs reach");
});
