// Intent: lsof(8) exits 1 both for «nobody listens» and for a failed search, so a port that could not be asked about is «NO COMPROBADO»:
// no shell script signals a process, takes a Serve rule down or tells the window the app is closed on that answer, and the shared
// form port is never closed from an installation that does not own its listener (review of the two-installation change).
// Every child runs with its own household, installation list and temporary folder, and with invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..", "..");
const NO_COMPROBADO = /NO COMPROBADO/;

/**
 * `respuesta` is what the stand-in lsof says to the listener search: "diagnostico" (exit 1 with a warning), "parcial" (exit 1 with the
 * disposable process's number and no diagnostic), "ajeno" (a clean answer naming that process, whose folder is not this checkout) or
 * "ilegible" (a clean answer whose process folder cannot be read).
 */
async function entorno(t, respuesta, { publicada = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "no-comprobado-"));
  const bin = join(dir, "bin"), registro = join(dir, "llamadas");
  mkdirSync(bin); mkdirSync(join(dir, "hogar"));
  // A real, disposable receiver: a script that wrongly signals the listener is seen by whether it still answers.
  const proceso = spawn(process.execPath, ["-e", "const s=require('http').createServer((q,r)=>r.end('ok')).listen(0,'127.0.0.1',()=>console.log(s.address().port))"], { stdio: ["ignore", "pipe", "ignore"] });
  const puerto = await new Promise((ok) => proceso.stdout.once("data", (d) => ok(Number(String(d).trim()))));
  t.after(() => { proceso.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
  const programa = (n, cuerpo) => { writeFileSync(join(bin, n), `#!/bin/sh\necho "${n} $*" >> '${registro}'\n${cuerpo}\n`); chmodSync(join(bin, n), 0o755); };
  const busqueda = {
    diagnostico: "echo 'lsof: WARNING: can not search the sockets' >&2; exit 1",
    parcial: `echo ${proceso.pid}; exit 1`,
    ajeno: `echo ${proceso.pid}`,
    ilegible: `echo ${proceso.pid}`,
    libre: "exit 1",
  }[respuesta];
  // A partial answer names a process that does sit in this checkout: only the answer's own exit status can keep it from being taken for the listener.
  const carpeta = { ajeno: `echo 'n${dir}/otra-instalacion'; exit 0`, parcial: `echo 'n${realpathSync(RAIZ)}'; exit 0`, ilegible: "exit 1" }[respuesta] ?? "exit 1";
  programa("lsof", `case "$*" in *"-d cwd"*) ${carpeta} ;; esac\n${busqueda}`);
  // Serve keeps its rule in a file, so what a script did to it is read back, not assumed. `publicada` is another holder's rule on 8099.
  const regla = join(dir, "regla");
  if (publicada) writeFileSync(regla, "");
  programa("tailscale", `case "$*" in
"serve status --json") if [ -f '${regla}' ]; then echo '{"TCP":{"8099":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8099":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8099"}}}}}'; else echo '{}'; fi ;;
"serve --http=8099 off") rm -f '${regla}' ;;
*) exit 0 ;; esac`);
  const llamadas = () => { try { return readFileSync(registro, "utf8"); } catch { return ""; } };
  const vivo = async () => { try { return (await (await fetch(`http://127.0.0.1:${puerto}/`, { signal: AbortSignal.timeout(2000) })).text()) === "ok"; } catch { return false; } };
  const reglaPuesta = () => { try { readFileSync(regla); return true; } catch { return false; } };
  const env = {
    ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir, TMPDIR: dir,
    FC_HOGAR_RAIZ: join(dir, "hogar"), FC_LISTA_INSTALACIONES: join(dir, "lista.json"),
  };
  const correr = (guion, ...args) => spawnSync("bash", [guion, ...args], { cwd: RAIZ, encoding: "utf8", timeout: 60000, env });
  return { dir, correr, llamadas, vivo, reglaPuesta };
}

const tailscaleOff = /^tailscale serve .*off/m;

test("ops/app.sh: estado and cerrar say «no comprobado» and signal nothing when lsof cannot answer cleanly", async (t) => {
  for (const respuesta of ["diagnostico", "parcial"]) {
    const e = await entorno(t, respuesta);
    const estado = e.correr(join(RAIZ, "ops/app.sh"), "estado");
    assert.equal(estado.status, 1, respuesta);
    assert.match(estado.stdout, /^NO COMPROBADO/);
    assert.doesNotMatch(estado.stdout, /OCUPADO POR OTRO|apagada|ENCENDIDA/);
    const cerrar = e.correr(join(RAIZ, "ops/app.sh"), "cerrar");
    assert.equal(cerrar.status, 1);
    assert.match(cerrar.stderr + cerrar.stdout, NO_COMPROBADO);
    assert.ok(await e.vivo(), `the listener survived the ${respuesta} answer`);
  }
});

test("ops/app.sh: an owner that cannot be read is «no comprobado», never «otro» or closed", async (t) => {
  const e = await entorno(t, "ilegible");
  const estado = e.correr(join(RAIZ, "ops/app.sh"), "estado");
  assert.equal(estado.status, 1);
  assert.match(estado.stdout, /^NO COMPROBADO/);
  const cerrar = e.correr(join(RAIZ, "ops/app.sh"), "cerrar");
  assert.equal(cerrar.status, 1);
  assert.match(cerrar.stderr, NO_COMPROBADO);
  assert.ok(await e.vivo());
});

test("ops/formulario.sh cerrar neither signals nor takes the Serve rule down when lsof cannot answer cleanly", async (t) => {
  for (const respuesta of ["diagnostico", "parcial"]) {
    const e = await entorno(t, respuesta);
    const r = e.correr(join(RAIZ, "ops/formulario.sh"), "cerrar");
    assert.notEqual(r.status, 0, respuesta);
    assert.match(r.stderr + r.stdout, NO_COMPROBADO);
    assert.doesNotMatch(e.llamadas(), tailscaleOff);
    assert.ok(await e.vivo(), `the listener survived the ${respuesta} answer`);
    const estado = e.correr(join(RAIZ, "ops/formulario.sh"), "estado");
    assert.match(estado.stdout, NO_COMPROBADO);
    assert.doesNotMatch(estado.stdout, /ENCENDIDO/);
  }
});

test("ops/formulario.sh cerrar leaves another installation's form running and published (port 8099 is shared)", async (t) => {
  const e = await entorno(t, "ajeno", { publicada: true });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "cerrar");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /NO SE TOCA/);
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  assert.ok(e.reglaPuesta(), "the other installation's publication is still there");
  assert.ok(await e.vivo(), "the other installation's receiver was not signalled");
});

test("ops/hogar.sh instalar keeps a loaded service loaded when lsof cannot say who listens", async (t) => {
  const e = await entorno(t, "parcial");
  const lista = join(e.dir, "bin");
  for (const [n, c] of [["launchctl", "exit 0"], ["caffeinate", "exit 0"]]) { writeFileSync(join(lista, n), `#!/bin/sh\necho "${n} $*" >> '${join(e.dir, "llamadas")}'\n${c}\n`); chmodSync(join(lista, n), 0o755); }
  const r = e.correr(join(RAIZ, "ops/hogar.sh"), "instalar");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no pude comprobar quién escucha/);
  assert.doesNotMatch(e.llamadas(), /^launchctl (bootout|bootstrap)/m);
  assert.ok(await e.vivo());
});

test("ops/formulario.sh keeps a Serve rule it cannot attribute even when no receiver listens, and does not open over it", async (t) => {
  const e = await entorno(t, "libre", { publicada: true });
  const cerrar = e.correr(join(RAIZ, "ops/formulario.sh"), "cerrar");
  assert.equal(cerrar.status, 1);
  assert.match(cerrar.stderr, /NO SE TOCA/);
  assert.ok(e.reglaPuesta(), "closing from another installation leaves the publication");
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  const abrir = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(abrir.status, 1, abrir.stdout + abrir.stderr);
  assert.match(abrir.stdout, /ya está publicado/);
  assert.ok(e.reglaPuesta(), "opening does not replace it");
  assert.doesNotMatch(e.llamadas(), /^tailscale serve --bg/m);
});

test("ops/formulario.sh cerrar with nothing listening and nothing published says it is closed", async (t) => {
  const e = await entorno(t, "libre");
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "cerrar");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /APAGADO/);
});

// Intent: the form's receiver comes up first, Serve publishes only once this folder's receiver listens, the access is the foreground
// session this run opened, and closing ends that session and never removes a rule by port (review of the two-installation change).
// The receiver is the real command line `node scripts/onboarding-formulario.mjs --etiqueta …` whose entry a preloaded module replaces by a
// disposable listener, so the script's ownership check reads a genuine process; the port, Serve and lsof answers are stand-ins.
function formularioAbrible(e, { serve, statusServe = null }) {
  const bin = join(e.dir, "bin"), regla = join(e.dir, "regla"), pid = join(e.dir, "receptor.pid"), señuelo = join(e.dir, "senuelo.mjs");
  const programa = (n, cuerpo) => { writeFileSync(join(bin, n), `#!/bin/sh\n${cuerpo}\n`); chmodSync(join(bin, n), 0o755); };
  writeFileSync(señuelo, `import http from "node:http"; import fs from "node:fs";
http.createServer().listen(0, "127.0.0.1");
fs.writeFileSync(process.env.PID_DEL_RECEPTOR, String(process.pid));
setTimeout(() => process.exit(0), 1500);
await new Promise(() => {});
`);
  programa("node", `case "$*" in *--comprobar*) exit 0 ;; *onboarding-formulario*--puerto*) PID_DEL_RECEPTOR='${pid}' NODE_OPTIONS="--import=${señuelo}" exec '${process.execPath}' "$@" ;; esac\nexec '${process.execPath}' "$@"`);
  // The listener of the shared port is the receiver's process while it lives, and its folder is this checkout.
  programa("lsof", `case "$*" in *"-d cwd"*) echo 'n${realpathSync(RAIZ)}'; exit 0 ;; esac
[ -f '${pid}' ] && kill -0 "$(cat '${pid}')" 2>/dev/null && { cat '${pid}'; echo; exit 0; }
exit 1`);
  programa("tailscale", `echo "tailscale $*" >> '${join(e.dir, "llamadas")}'
case "$*" in
"status --self --peers=false") echo "100.64.0.1 mac-sint" ;;
"serve status --json") ${statusServe ?? `if [ -f '${regla}' ]; then echo '{"TCP":{"8099":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8099":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8099"}}}}}'; else echo '{}'; fi`} ;;
"serve --http=8099 http://127.0.0.1:8099") ${serve} ;;
"serve --http=8099 off") rm -f '${regla}' ;;
*) exit 0 ;; esac`);
  return { pid: () => Number(readFileSync(pid, "utf8")) };
}

test("ops/formulario.sh abrir starts its receiver, publishes through a foreground Serve session, announces the address and closing ends that session without any «off»", async (t) => {
  const e = await entorno(t, "libre");
  const f = formularioAbrible(e, { serve: `: > '${join(e.dir, "regla")}'; trap "rm -f '${join(e.dir, "regla")}'; exit 3" TERM; while :; do sleep 0.1; done` });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ABRE ESTO EN SU TELÉFONO[\s\S]*http:\/\/mac-sint:8099/);
  assert.match(r.stdout, /APAGADO/);
  assert.ok(!e.reglaPuesta(), "the session's own access ended with it");
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  const llamadas = e.llamadas();
  assert.match(llamadas, /^tailscale serve --http=8099 http:\/\/127\.0\.0\.1:8099$/m, "the publication command is the foreground session");
  assert.doesNotMatch(llamadas, /--bg/);
  assert.throws(() => process.kill(f.pid(), 0), "the receiver is closed");
});

test("ops/formulario.sh abrir whose Serve session never publishes announces nothing, closes its receiver and takes no rule down by port", async (t) => {
  const e = await entorno(t, "libre");
  const f = formularioAbrible(e, { serve: "exit 1" });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Serve NO publicó/);
  assert.doesNotMatch(r.stdout, /ABRE ESTO/, "no address is announced");
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  assert.throws(() => process.kill(f.pid(), 0), "the receiver it started is closed");
});

test("ops/formulario.sh abrir publishes nothing when its receiver never listens", async (t) => {
  const e = await entorno(t, "libre");
  formularioAbrible(e, { serve: "exit 0" });
  writeFileSync(join(e.dir, "bin", "node"), `#!/bin/sh\ncase "$*" in *--comprobar*) exit 0 ;; *onboarding-formulario*--puerto*) exit 1 ;; esac\nexec '${process.execPath}' "$@"\n`);
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /no escuchó/);
  assert.doesNotMatch(e.llamadas(), /^tailscale serve --http/m, "Serve was never asked to publish");
});

test("ops/formulario.sh estado does not say «no publicado» when Serve cannot be asked, and does when it answered empty", async (t) => {
  const roto = await entorno(t, "libre");
  formularioAbrible(roto, { serve: "exit 0", statusServe: "exit 1" });
  const r = roto.correr(join(RAIZ, "ops/formulario.sh"), "estado");
  assert.match(r.stdout, /apagado: nadie escucha/, "the local port is checked and free");
  assert.match(r.stdout, /NO COMPROBADO: no pude leer Serve/);
  assert.doesNotMatch(r.stdout, /no publicado/);
  const vacio = await entorno(t, "libre");
  formularioAbrible(vacio, { serve: "exit 0" });
  assert.match(vacio.correr(join(RAIZ, "ops/formulario.sh"), "estado").stdout, /\(no publicado\)/);
});

function paquete(e) {
  const p = join(e.dir, "finco.app");
  mkdirSync(join(p, "Contents/Resources/programas"), { recursive: true });
  writeFileSync(join(p, "Contents/Resources/preparar.sh"), `USO='${RAIZ}'\n`);
  copyFileSync(join(RAIZ, "instalador/apagar.sh"), join(p, "Contents/Resources/programas/apagar"));
  return join(p, "Contents/Resources/programas/apagar");
}

test("the package's «apagar» fails, closing nothing, unless the app's state is a recognised positive answer", async (t) => {
  for (const respuesta of ["diagnostico", "parcial", "ilegible"]) {
    const e = await entorno(t, respuesta);
    const r = e.correr(paquete(e));
    assert.equal(r.status, 1, respuesta);
    assert.ok(await e.vivo());
  }
  // A port that checked as another program's is a closed finco: the close stays idempotent.
  const ajeno = await entorno(t, "ajeno");
  assert.equal(ajeno.correr(paquete(ajeno)).status, 0);
  assert.ok(await ajeno.vivo());
});

test("the package's «apagar» fails for an installation that lost its checker, and succeeds for a first use with nothing installed", async (t) => {
  const e = await entorno(t, "libre");
  const uso = join(e.dir, "uso");
  const apagar = paquete(e);
  const preparar = join(apagar, "..", "..", "preparar.sh");
  writeFileSync(preparar, `USO='${uso}'\n`);
  mkdirSync(uso);
  assert.equal(e.correr(apagar).status, 0, "first use: nothing installed, nothing to close");
  mkdirSync(join(uso, "scripts"));
  assert.equal(e.correr(apagar).status, 1, "an installation without its ops/app.sh cannot say its receiver is closed");
  rmSync(join(uso, "scripts"), { recursive: true });
  chmodSync(uso, 0o000);
  try { assert.equal(e.correr(apagar).status, 1, "a folder that cannot be inspected is not a first use"); } finally { chmodSync(uso, 0o700); }
  rmSync(uso, { recursive: true });
  assert.equal(e.correr(apagar).status, 0, "a folder that does not exist yet, under a folder that can be inspected, is a first use");
  symlinkSync(join(e.dir, "no-esta-aqui"), uso);
  assert.equal(e.correr(apagar).status, 1, "a link whose target cannot be inspected is not a first use");
});
