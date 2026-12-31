// Intent: lsof(8) exits 1 both for «nobody listens» and for a failed search, so a port that could not be asked about is «NO COMPROBADO»:
// no shell script signals a process, takes a Serve rule down or tells the window the app is closed on that answer, and the shared
// form port is never closed from an installation that does not own its listener (review of the two-installation change).
// Every child runs with its own household, installation list and temporary folder, and with invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  // Backup cleanups run before the folder that holds the recorded process ids is removed.
  const limpiezas = [];
  t.after(() => { for (const limpiar of limpiezas) limpiar(); proceso.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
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
  const correrPosix = (guion, ...args) => spawnSync("bash", ["--posix", guion, ...args], { cwd: RAIZ, encoding: "utf8", timeout: 60000, env });
  return { dir, env, correr, correrPosix, llamadas, vivo, reglaPuesta, alCerrar: (f) => limpiezas.push(f) };
}

const tailscaleOff = /^tailscale serve .*off/m;
/** KILLs the process whose id was recorded in `archivo` only while that id still names a command that matches `patron`. */
function matarSiEs(archivo, patron) {
  let pid;
  try { pid = Number(readFileSync(archivo, "utf8").trim()); } catch { return; }
  if (!Number.isInteger(pid) || pid <= 1) return;
  const orden = spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout;
  if (patron.test(orden)) try { process.kill(pid, "SIGKILL"); } catch { /* ya salió */ }
}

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
  assert.doesNotMatch(e.llamadas(), /^tailscale serve (--bg )?--http=\S+ http/m, "no publication of any kind was attempted over it");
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
function formularioAbrible(e, { serve, statusServe = null, permanece = false, saleCon = 0, ignoraTerm = false }) {
  const bin = join(e.dir, "bin"), regla = join(e.dir, "regla"), pid = join(e.dir, "receptor.pid"), señuelo = join(e.dir, "senuelo.mjs");
  const programa = (n, cuerpo) => { writeFileSync(join(bin, n), `#!/bin/sh\n${cuerpo}\n`); chmodSync(join(bin, n), 0o755); };
  // The disposable receiver notes the TERM it received, so the test sees finco ask it to stop; with `permanece` it never leaves by itself.
  writeFileSync(señuelo, `import http from "node:http"; import fs from "node:fs";
const srv = http.createServer((q, r) => r.end("sigo aqui")).listen(0, "127.0.0.1", () => fs.writeFileSync(process.env.PID_DEL_RECEPTOR + ".puerto", String(srv.address().port)));
fs.writeFileSync(process.env.PID_DEL_RECEPTOR, String(process.pid));
process.on("SIGTERM", () => { fs.writeFileSync(process.env.PID_DEL_RECEPTOR + ".term", ""); if (!process.env.IGNORA_TERM) process.exit(0); });
if (!process.env.PERMANECE) setTimeout(() => process.exit(Number(process.env.SALE_CON)), 1500);
await new Promise(() => {});
`);
  programa("node", `case "$*" in *--comprobar*) exit 0 ;; *onboarding-formulario*--puerto*) PID_DEL_RECEPTOR='${pid}' ${permanece ? "PERMANECE=1 " : ""}${ignoraTerm ? "IGNORA_TERM=1 " : ""}SALE_CON=${saleCon} NODE_OPTIONS="--import=${señuelo}" exec '${process.execPath}' "$@" ;; esac\nexec '${process.execPath}' "$@"`);
  // The listener of the shared port is the receiver's process while it lives (a zombie listens nowhere), and its folder is this checkout.
  programa("lsof", `case "$*" in *"-d cwd"*) echo 'n${realpathSync(RAIZ)}'; exit 0 ;; esac
[ -f '${pid}' ] || exit 1
estado="$(command -p ps -o stat= -p "$(cat '${pid}')" | cut -c1)"
[ -n "$estado" ] && [ "$estado" != Z ] && { cat '${pid}'; echo; exit 0; }
exit 1`);
  programa("tailscale", `echo "tailscale $*" >> '${join(e.dir, "llamadas")}'
case "$*" in
"status --self --peers=false") echo "100.64.0.1 mac-sint" ;;
"serve status --json") ${statusServe ?? `if [ -f '${regla}' ]; then echo '{"TCP":{"8099":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8099":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8099"}}}}}'; else echo '{}'; fi`} ;;
"serve --http=8099 http://127.0.0.1:8099") echo $$ > '${join(e.dir, "serve.pid")}'; ${serve} ;;
"serve --http=8099 off") rm -f '${regla}' ;;
*) exit 0 ;; esac`);
  const vivo = () => { try { const e2 = spawnSync("ps", ["-o", "stat=", "-p", String(Number(readFileSync(pid, "utf8")))], { encoding: "utf8" }).stdout.trim(); return e2 !== "" && !e2.startsWith("Z"); } catch { return false; } };
  const retirada = () => { try { readFileSync(`${pid}.term`); return true; } catch { return false; } };
  // An actual answer from the disposable receiver, asked with a deadline: a stopped one fails the call.
  const responde = async () => {
    const puerto = Number(readFileSync(`${pid}.puerto`, "utf8"));
    return (await fetch(`http://127.0.0.1:${puerto}/`, { signal: AbortSignal.timeout(3000) })).text();
  };
  // Registered for every use: a Serve double stuck in its loop or a receiver that outlives a failing case must not survive the suite.
  e.alCerrar(() => { matarSiEs(join(e.dir, "serve.pid"), /tailscale serve/); matarSiEs(pid, /onboarding-formulario/); });
  return { pid: () => Number(readFileSync(pid, "utf8")), vivo, retirada, responde };
}

// Intent: the form's documented command is `sh ops/formulario.sh abrir <label>`, which macOS runs as Bash in POSIX mode.
const abrirYCerrar = (posix) => async (t) => {
  const e = await entorno(t, "libre");
  const f = formularioAbrible(e, { serve: `: > '${join(e.dir, "regla")}'; trap "rm -f '${join(e.dir, "regla")}'; exit 3" TERM; while :; do sleep 0.1; done` });
  const r = (posix ? e.correrPosix : e.correr)(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ABRE ESTO EN SU TELÉFONO[\s\S]*http:\/\/mac-sint:8099/);
  assert.match(r.stdout, /APAGADO/);
  assert.ok(!e.reglaPuesta(), "the session's own access ended with it");
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  const llamadas = e.llamadas();
  assert.match(llamadas, /^tailscale serve --http=8099 http:\/\/127\.0\.0\.1:8099$/m, "the publication command is the foreground session");
  assert.doesNotMatch(llamadas, /--bg/);
  assert.throws(() => process.kill(f.pid(), 0), "the receiver is closed");
};
test("ops/formulario.sh abrir starts its receiver, publishes through a foreground Serve session, announces the address and closing ends that session without any «off»", abrirYCerrar(false));
test("the same opening and closing hold in POSIX mode like macOS sh", abrirYCerrar(true));

test("ops/formulario.sh abrir whose Serve session never publishes announces nothing, closes its receiver and takes no rule down by port", async (t) => {
  const e = await entorno(t, "libre");
  const f = formularioAbrible(e, { serve: "exit 1", permanece: true });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Serve NO publicó/);
  assert.doesNotMatch(r.stdout, /ABRE ESTO/, "no address is announced");
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
  assert.equal(f.retirada(), true, "finco itself asked the receiver it started to stop; it did not leave on its own");
  assert.equal(f.vivo(), false, "and it is gone");
});

test("ops/formulario.sh abrir does not announce an address when Serve publishes the port to another destination", async (t) => {
  const e = await entorno(t, "libre");
  const otro = '{"TCP":{"8099":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8099":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:9"}}}}}';
  const f = formularioAbrible(e, { serve: `: > '${join(e.dir, "regla")}'; trap "exit 3" TERM; while :; do sleep 0.1; done`, statusServe: `if [ -f '${join(e.dir, "regla")}' ]; then echo '${otro}'; else echo '{}'; fi`, permanece: true });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /ABRE ESTO/, "a «published» answer for another destination is not this receiver's address");
  assert.equal(f.retirada(), true);
  assert.doesNotMatch(e.llamadas(), tailscaleOff);
});

test("ops/formulario.sh abrir does not announce an address when its receiver stops listening while Serve publishes", async (t) => {
  const e = await entorno(t, "libre");
  const regla = join(e.dir, "regla");
  const f = formularioAbrible(e, { serve: `: > '${regla}'; kill -TERM "$(cat '${join(e.dir, "receptor.pid")}')"; trap "rm -f '${regla}'; exit 3" TERM; while :; do sleep 0.1; done`, permanece: true });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /ya no escucha/);
  assert.doesNotMatch(r.stdout, /ABRE ESTO/);
  assert.ok(!e.reglaPuesta(), "the session it opened ended");
});

test("ops/formulario.sh abrir returns the receiver's own result: a form that expired unsent is not a success", async (t) => {
  const e = await entorno(t, "libre");
  formularioAbrible(e, { serve: `: > '${join(e.dir, "regla")}'; trap "rm -f '${join(e.dir, "regla")}'; exit 3" TERM; while :; do sleep 0.1; done`, saleCon: 3 });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.ok(!e.reglaPuesta(), "the session's access still ended");
});

test("ops/formulario.sh abrir interrupted before its receiver listens ends and collects the receiver it started", async (t) => {
  const e = await entorno(t, "libre");
  formularioAbrible(e, { serve: "exit 0" });
  const marca = join(e.dir, "lento.pid");
  writeFileSync(join(e.dir, "bin", "node"), `#!/bin/sh\ncase "$*" in *--comprobar*) exit 0 ;; *onboarding-formulario*--puerto*) echo $$ > '${marca}'; exec sleep 60 ;; esac\nexec '${process.execPath}' "$@"\n`);
  const hijo = spawn("bash", [join(RAIZ, "ops/formulario.sh"), "abrir", "Luna"], { cwd: RAIZ, env: e.env, stdio: "ignore" });
  e.alCerrar(() => { hijo.kill("SIGKILL"); matarSiEs(marca, /^sleep 60/); });
  for (let i = 0; i < 100; i++) { try { readFileSync(marca); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const lento = Number(readFileSync(marca, "utf8"));
  const salida = new Promise((ok) => hijo.on("close", (codigo) => ok(codigo)));
  hijo.kill("SIGTERM");
  assert.equal(await salida, 1);
  const estado = spawnSync("ps", ["-o", "stat=", "-p", String(lento)], { encoding: "utf8" }).stdout.trim();
  assert.ok(estado === "" || estado.startsWith("Z"), "the receiver the run started is not left running");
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

test("ops/formulario.sh abrir that lost the race for the port ends only its own child: the receiver of the same folder that is listening keeps serving", async (t) => {
  const e = await entorno(t, "libre");
  const f = formularioAbrible(e, { serve: "exit 0", permanece: true });
  // This run's receiver never listens; meanwhile another run of the same folder starts listening on the shared port.
  writeFileSync(join(e.dir, "bin", "node"), `#!/bin/sh
case "$*" in *--comprobar*) exit 0 ;; *onboarding-formulario*--puerto*)
  ( PID_DEL_RECEPTOR='${join(e.dir, "receptor.pid")}' PERMANECE=1 NODE_OPTIONS="--import=${join(e.dir, "senuelo.mjs")}" '${process.execPath}' "$@" >/dev/null 2>&1 & )
  sleep 1; exit 1 ;; esac
exec '${process.execPath}' "$@"
`, { mode: 0o755 });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /no escuchó/);
  assert.equal(f.retirada(), false, "the receiver that was listening never received a TERM from the run that lost");
  assert.equal(f.vivo(), true, "and it is still alive");
  assert.equal(await f.responde(), "sigo aqui", "and it still answers a request after the failed opening");
  assert.doesNotMatch(r.stdout + r.stderr, /APAGADO/, "the port is not declared closed while somebody else holds it");
});

test("ops/formulario.sh abrir closes its Serve access and its receiver within a bound even when the receiver ignores TERM", async (t) => {
  const e = await entorno(t, "libre");
  const regla = join(e.dir, "regla");
  const f = formularioAbrible(e, { serve: `: > '${regla}'; trap "rm -f '${regla}'; exit 3" TERM; while :; do sleep 0.1; done`, permanece: true, ignoraTerm: true });
  const hijo = spawn("bash", [join(RAIZ, "ops/formulario.sh"), "abrir", "Luna"], { cwd: RAIZ, env: e.env, stdio: ["ignore", "pipe", "ignore"] });
  e.alCerrar(() => hijo.kill("SIGKILL"));
  let salida = "";
  const termina = new Promise((ok) => hijo.on("close", (codigo) => ok(codigo)));
  // Both waits are bounded and an early exit before the announcement is a failure, so the cleanup always runs.
  const espera = (ms, valor) => { let id; const p = new Promise((ok) => { id = setTimeout(() => ok(valor), ms); }); return { p, cancelar: () => clearTimeout(id) }; };
  const anuncio = espera(15000, "sin anuncio");
  const anunciado = new Promise((ok) => hijo.stdout.on("data", (d) => { salida += d; if (/ABRE ESTO/.test(salida)) ok("anunciado"); }));
  const primero = await Promise.race([anunciado, termina.then(() => "salio antes"), anuncio.p]);
  anuncio.cancelar();
  assert.equal(primero, "anunciado", `the address was announced (${salida})`);
  hijo.kill("SIGTERM");
  const limite = espera(20000, "sin cerrar");
  const codigo = await Promise.race([termina, limite.p]);
  limite.cancelar();
  assert.equal(codigo, 1, "the close finished instead of waiting on the receiver");
  assert.ok(!e.reglaPuesta(), "the session's access ended");
  assert.equal(f.retirada(), true, "the receiver was asked to stop");
  assert.equal(f.vivo(), false, "and was killed when it ignored the request");
});

// Intent: finco signals only a child this run still holds, running or stopped (review: an identifier the system reassigned after the child ended).
test("ops/formulario.sh terminar_hijo never signals a process that is not a child of the shell, and ends running and stopped children", async (t) => {
  const fuente = readFileSync(join(RAIZ, "ops/formulario.sh"), "utf8");
  const desde = fuente.indexOf("hijo_vivo() {"), inicio = fuente.indexOf("terminar_hijo() {");
  const hasta = fuente.indexOf("\n}\n", inicio) + 3;
  assert.ok(desde > 0 && inicio > desde && hasta > inicio, "the helpers were found");
  const dir = mkdtempSync(join(tmpdir(), "fc-hijo-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ajeno = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
  t.after(() => ajeno.kill("SIGKILL"));
  // Each child notes the TERM it handled, so a child that was only KILLed after the bounded wait leaves no note: the stopped one
  // handles TERM only if finco also continued it.
  const hijo = (nombre) => `( trap ': > "$DIR/${nombre}"; exit 0' TERM; : > "$DIR/${nombre}.listo"; while :; do sleep 0.1; done ) & ${nombre}=$!; while [ ! -e "$DIR/${nombre}.listo" ]; do sleep 0.05; done`;
  writeFileSync(join(dir, "f.sh"), `set -euo pipefail\n${fuente.slice(desde, hasta)}
terminar_hijo "$AJENO"
${hijo("corriendo")}; echo "corriendo=$corriendo"; terminar_hijo "$corriendo"
${hijo("parado")}; kill -STOP "$parado"; echo "parado=$parado"; terminar_hijo "$parado"\n`);
  const r = spawnSync("bash", [join(dir, "f.sh")], { env: { ...process.env, AJENO: String(ajeno.pid), DIR: dir }, encoding: "utf8", timeout: 20000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // spawnSync blocked the loop, so a signalled child would still be an unreaped zombie: let Node collect it first.
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(ajeno.exitCode ?? ajeno.signalCode, null, "a process that is not this shell's child was not signalled");
  assert.doesNotThrow(() => process.kill(ajeno.pid, 0));
  for (const nombre of ["corriendo", "parado"]) assert.ok(existsSync(join(dir, nombre)), `the ${nombre} child handled the TERM finco sent (not only a late KILL)`);
  for (const m of r.stdout.matchAll(/(?:corriendo|parado)=(\d+)/g)) {
    // Seen from outside the shell's own job table: the id no longer names a live process.
    const estado = spawnSync("ps", ["-o", "stat=", "-p", m[1]], { encoding: "utf8" }).stdout.trim();
    assert.ok(estado === "" || estado.startsWith("Z"), `child ${m[1]} ended (${estado})`);
  }
});

// Intent: the documented `sh ops/app.sh estado` and the form's must not leave early when nobody listens (lsof exits 1 with no output), under errexit; abrir in POSIX mode is run by the two journey tests.
test("the listener probe of app.sh and formulario.sh survives lsof's normal exit 1 when run in POSIX mode like macOS sh", async (t) => {
  const e = await entorno(t, "libre");
  for (const [guion, esperado] of [["ops/app.sh", /^apagada: nadie escucha en el puerto \d+$/m], ["ops/formulario.sh", /^apagado: nadie escucha en el puerto 8099$/m]]) {
    const r = e.correrPosix(join(RAIZ, guion), "estado");
    assert.equal(r.status, 0, `${guion}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, esperado, guion);
  }
});

// Intent: the shared probe (scripts/lib/puerto-escucha.sh) tells free, busy and not-checked apart, under errexit in POSIX mode.
test("puerto-escucha.sh answers free, busy or «?» for each lsof answer, and escuchan fails on «?»", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fc-escucha-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "bin"));
  const lsof = (cuerpo) => { writeFileSync(join(dir, "bin", "lsof"), `#!/bin/sh\n${cuerpo}\n`); chmodSync(join(dir, "bin", "lsof"), 0o755); };
  const correr = () => spawnSync("bash", ["--posix", "-c", `set -euo pipefail; . '${join(RAIZ, "scripts/lib/puerto-escucha.sh")}'; q="$(puerto_quien 8099)"; printf 'q=[%s]' "$q"; if e="$(puerto_escuchan 8099)"; then printf ' e=[%s]' "$e"; else printf ' e=FALLA'; fi`],
    { encoding: "utf8", env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` } });
  for (const [cuerpo, esperado] of [
    ["exit 1", "q=[] e=[]"],
    ["echo 4242; exit 0", "q=[4242] e=[4242]"],
    ["echo 'lsof: WARNING: can not search' >&2; exit 1", "q=[?] e=FALLA"],
    ["echo 4242; exit 1", "q=[?] e=FALLA"],
    ["echo 'texto'; exit 0", "q=[?] e=FALLA"],
  ]) {
    lsof(cuerpo);
    const r = correr();
    assert.equal(r.stdout, esperado, `${cuerpo}: ${r.stderr}`);
  }
});

test("ops/formulario.sh abrir does not start when Funnel is on, even with no rule on the shared port", async (t) => {
  const e = await entorno(t, "libre");
  formularioAbrible(e, { serve: "exit 0", statusServe: `echo '{"AllowFunnel":{"mac-sint.tail0000.ts.net:443":true}}'` });
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "abrir", "Luna");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Funnel/);
  assert.doesNotMatch(e.llamadas(), /^tailscale serve (--bg )?--http=\S+ http/m, "no access was asked for");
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
