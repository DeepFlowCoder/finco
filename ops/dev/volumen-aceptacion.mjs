#!/usr/bin/env node
// Acceptance of the encrypted household volume on a real Mac, with an INVENTED household in a temporary folder.
//   node ops/dev/volumen-aceptacion.mjs llave     the wrapped blob still opens after the helper is rebuilt (1 touch)
//   node ops/dev/volumen-aceptacion.mjs ciclo     create, open, close, non-interactive refusal, non-empty mount point (2 touches)
//   node ops/dev/volumen-aceptacion.mjs cuelgue   12 image-process interruptions on fresh volumes: rows acknowledged before the interruption kept (no touch: the passphrase is the code)
// Each prints one line per fact as `ok|FALLA <hecho>` and exits 1 on any FALLA. It needs a person at an unlocked Mac for
// the touches; it never reads the real ledger or data (the household root is a new folder under the system temp).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync, realpathSync, writeSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { codigoNuevo } from "../../scripts/lib/volumen-codigo.mjs";
import { abrirVolumen, cerrarVolumen, crearVolumen } from "../../scripts/lib/volumen-hogar.mjs";
import { estaMontado, rutasDelVolumen } from "../../scripts/lib/volumen-estado.mjs";
import { binarioLlave, crearLlave, desenvolverSecreto, envolverSecreto } from "../../scripts/lib/volumen-llave.mjs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { openLedger } from "../../scripts/lib/ledger.mjs";

const AQUI = fileURLToPath(import.meta.url);
const fallas = [];
const dice = (ok, hecho) => { console.log(`${ok ? "ok   " : "FALLA"} ${hecho}`); if (!ok) fallas.push(hecho); };
const nuevaRaiz = () => mkdtempSync(join(tmpdir(), "volumen-aceptacion-"));

function llave() {
  const raiz = nuevaRaiz();
  const a = join(raiz, "a"); const b = join(raiz, "b");
  try {
    for (const d of [a, b]) mkdirSync(join(d, "volumen"), { recursive: true });
    const binA = binarioLlave({ raiz: a });
    const fuente = join(dirname(AQUI), "..", "..", "scripts", "lib", "llave-chip.swift");
    // A second build of the same source at another path: a different binary, signed again by the linker.
    const binB = join(b, "llave-chip-otra-compilacion");
    const c = spawnSync("swiftc", ["-O", "-swift-version", "5", "-target", `${process.arch === "x64" ? "x86_64" : "arm64"}-apple-macos12.0`, fuente, "-o", binB], { encoding: "utf8" });
    dice(c.status === 0, "el ayudante se vuelve a compilar");
    const blob = join(raiz, "llave.blob"); const envuelto = join(raiz, "codigo.envuelto");
    const secreto = Buffer.from(codigoNuevo());
    crearLlave(blob, { raiz, bin: binA });
    envolverSecreto(blob, envuelto, secreto, { raiz, bin: binA });
    const abierto = desenvolverSecreto(blob, envuelto, { raiz, bin: binB, razon: "comprobar que el blob abre con otra compilación del ayudante" });
    dice(Buffer.compare(Buffer.from(abierto), secreto) === 0, "el blob hecho con una compilación abre con otra (1 toque)");
    const sha = (p) => spawnSync("shasum", ["-a", "256", p], { encoding: "utf8" }).stdout.split(" ")[0];
    dice(sha(binA) !== sha(binB), "las dos compilaciones son binarios distintos");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
}

function ciclo() {
  const raiz = nuevaRaiz();
  const r = rutasDelVolumen(raiz);
  let mostrado = "";
  try {
    crearVolumen({ raiz, tamano: "64m", mostrarCodigo: (t) => { mostrado = t; }, pedirCodigo: () => mostrado });
  } catch (e) { dice(false, `crear: ${e.codigo ?? e.message}`); clean(raiz); return; }
  try {
    dice(existsSync(r.blob) && existsSync(r.envuelto), "el blob y el código envuelto existen fuera del volumen");
    const t0 = Date.now();
    abrirVolumen({ raiz, razon: "aceptación: abrir el hogar inventado" });
    dice(estaMontado(raiz), `abre con un toque (${Date.now() - t0} ms)`);
    const montaje = spawnSync("/sbin/mount", { encoding: "utf8" }).stdout.split("\n").find(line => line.includes(` on ${realpathSync(r.punto)} (`));
    dice(/\(apfs[,)]/.test(montaje ?? ""), "el sistema de archivos montado es APFS");
    dice(/nobrowse/.test(montaje ?? ""), "montado sin poder explorarse (nobrowse)");
    mkdirSync(join(r.punto, "hogar-inventado", "data"), { recursive: true });
    const db = openLedger(join(r.punto, "hogar-inventado", "data", "ledger.sqlite"));
    db.exec("CREATE TABLE IF NOT EXISTS t (n INTEGER PRIMARY KEY)"); db.prepare("INSERT INTO t VALUES (1)").run(); db.close();
    cerrarVolumen({ raiz });
    dice(!estaMontado(raiz) && readdirSync(r.punto).length === 0, "cierra y el punto de montaje queda vacío");
    const t1 = Date.now();
    let codigoError = null;
    try { abrirVolumen({ raiz, sinInteraccion: true }); } catch (e) { codigoError = e.codigo; }
    dice(codigoError === "llave-sin-interaccion" && Date.now() - t1 < 1000 && !estaMontado(raiz), `abrir sin interacción se niega al instante (${Date.now() - t1} ms, ${codigoError})`);
    writeFileSync(join(r.punto, "ajeno.txt"), "x");
    codigoError = null; let texto = "";
    try { abrirVolumen({ raiz, sinInteraccion: true }); } catch (e) { codigoError = e.codigo; texto = e.message; }
    dice(codigoError === "volumen-punto-ocupado" && texto.includes("ajeno.txt"), `un punto con algo se niega y dice qué hay (${codigoError})`);
    rmSync(join(r.punto, "ajeno.txt"));
    abrirVolumen({ raiz, razon: "aceptación: reabrir" });
    const db2 = openLedger(join(r.punto, "hogar-inventado", "data", "ledger.sqlite"));
    dice(db2.prepare("SELECT n FROM t").get()?.n === 1, "lo escrito sobrevive al cierre y a la reapertura (2 toques en total)");
    db2.close();
    cerrarVolumen({ raiz });
  } finally {
    clean(raiz);
  }
}

/** Child: inserts rows one by one into the ledger inside the volume and prints each acknowledged count. */
function escritor(ruta) {
  const db = openLedger(ruta);
  db.exec("CREATE TABLE IF NOT EXISTS t (n INTEGER PRIMARY KEY)");
  for (let n = 1; ; n++) { db.prepare("INSERT INTO t VALUES (?)").run(n); writeSync(1, `${n}\n`); }
}

function clean(root) {
  if (estaMontado(root)) cerrarVolumen({ raiz: root });
  if (estaMontado(root)) throw new Error("El volumen de prueba sigue montado. Conservo el temporal.");
  rmSync(root, { recursive: true, force: true });
}

// Only the disk-image service that holds this freshly created image open, owned by this user, is a crash target.
// `hdiutil info` no longer reports the service's process id (macOS 15), so the holder is read from the image's open files.
// A holder that also has any other attached image open (any format `hdiutil info` lists), or an unreadable listing, is a missing observation, never a reason to force-eject a filesystem.
function imageProcess(image) {
  const out = spawnSync("/usr/sbin/lsof", ["-F", "pc", "+D", realpathSync(image)], { encoding: "utf8" }).stdout ?? "";
  const pids = new Set(), names = new Set();
  for (const line of out.split("\n")) {
    if (line[0] === "p") pids.add(Number(line.slice(1)));
    if (line[0] === "c") names.add(line.slice(1));
  }
  if (pids.size !== 1 || [...names].some(n => n !== "diskimages-helper")) return null;
  const pid = [...pids][0];
  if (!Number.isSafeInteger(pid) || pid < 2) return null;
  const aqui = realpathSync(image);
  const listado = spawnSync("/usr/bin/hdiutil", ["info", "-plist"], { timeout: 5000, maxBuffer: 4 << 20 });
  const json = listado.status === 0 ? spawnSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], { input: listado.stdout, encoding: "utf8" }) : null;
  if (!json || json.status !== 0) return null;
  const otras = JSON.parse(json.stdout).images.map(i => i["image-path"]).filter(Boolean).map(r => existsSync(r) ? realpathSync(r) : r).filter(r => r !== aqui);
  const abiertos = spawnSync("/usr/sbin/lsof", ["-F", "n", "-p", String(pid)], { encoding: "utf8" }).stdout ?? "";
  if (!abiertos || abiertos.split("\n").some(l => l[0] === "n" && otras.some(o => l === `n${o}` || l.startsWith(`n${o}/`)))) return null;
  const owner = spawnSync("/bin/ps", ["-p", String(pid), "-o", "uid="], { encoding: "utf8" }).stdout.trim();
  return Number(owner) === process.getuid() ? pid : null;
}

async function unCuelgue(i) {
  const raiz = nuevaRaiz(), r = rutasDelVolumen(raiz), clave = codigoNuevo();
  let child, closed;
  const attach = () => spawnSync("hdiutil", ["attach", "-stdinpass", "-noautoopen", "-nobrowse", "-mountpoint", r.punto, r.imagen], { input: clave });
  try {
    mkdirSync(r.dir); mkdirSync(r.punto);
    const made = spawnSync("diskutil", ["image", "--stdinpassphrase", "create", "blank", "--encrypt", "--format", "UDSB", "--size", "64m", r.imagen], { input: clave });
    if (made.status !== 0 || attach().status !== 0 || !estaMontado(raiz)) return { i, estado: "no-monta" };
    const pid = imageProcess(r.imagen);
    if (!pid) return { i, estado: "sin-proceso-de-imagen-propio" };
    const ruta = join(r.punto, "ledger.sqlite");
    child = spawn(process.execPath, [AQUI, "__escritor", ruta], { stdio: ["ignore", "pipe", "ignore"] });
    closed = once(child, "close");
    const acknowledged = new Set();
    let tail = "", malformed = false;
    child.stdout.setEncoding("utf8").on("data", text => {
      const lines = (tail + text).split("\n"); tail = lines.pop();
      for (const line of lines) {
        if (!/^[1-9]\d*$/.test(line)) malformed = true;
        else acknowledged.add(Number(line));
      }
    });
    for (let n = 0; !acknowledged.size && n < 200; n++) await delay(25);
    if (!acknowledged.size || imageProcess(r.imagen) !== pid) return { i, estado: "cuelgue-no-observado" };
    // Only rows acknowledged before the service died count: the writer keeps getting answers from the dead mount until it is stopped.
    const beforeKill = new Set(acknowledged);
    process.kill(pid, "SIGKILL");
    for (let n = 0; estaMontado(raiz) && n < 200; n++) await delay(25);
    if (estaMontado(raiz)) return { i, estado: "no-desmonto" };
    child.kill("SIGKILL"); await closed;
    if (malformed || tail || !acknowledged.size) return { i, estado: "acuse-incompleto" };
    if (attach().status !== 0 || !estaMontado(raiz)) return { i, estado: "no-reabre" };
    let db;
    try { db = openLedger(ruta); } catch { return { i, estado: "libro-no-reabre" }; }
    try {
      const intact = db.prepare("PRAGMA integrity_check").get().integrity_check === "ok";
      const stored = new Set(db.prepare("SELECT n FROM t").all().map(row => row.n));
      const lost = [...beforeKill].filter(id => !stored.has(id)).length;
      const after = [...acknowledged].filter(id => !beforeKill.has(id));
      const lostAfter = after.filter(id => !stored.has(id)).length;
      return { i, estado: !intact ? "dañado" : lost ? "perdió" : "intacto", reconocidasAntes: beforeKill.size, perdidasAntes: lost, reconocidasDespues: after.length, perdidasDespues: lostAfter };
    } finally { db.close(); }
  } finally { if (child) { child.kill("SIGKILL"); await closed; } clean(raiz); }
}

async function cuelgue() {
  const cuentas = { intacto: 0, perdió: 0, dañado: 0, otro: 0 };
  for (let i = 1; i <= 12; i++) {
    const r = await unCuelgue(i);
    console.log(JSON.stringify(r));
    cuentas[r.estado in cuentas ? r.estado : "otro"]++;
    if (r.estado === "sin-proceso-de-imagen-propio") break;
  }
  console.log(JSON.stringify(cuentas));
  dice(cuentas.intacto === 12, `12 de 12 cuelgues conservan lo reconocido antes del cuelgue (intactos ${cuentas.intacto}, perdió ${cuentas.perdió}, dañado ${cuentas.dañado}, otro ${cuentas.otro})`);
}

const [modo, ...resto] = process.argv.slice(2);
if (modo === "__escritor") escritor(resto[0]);
else if (modo === "llave") { llave(); process.exit(fallas.length ? 1 : 0); }
else if (modo === "ciclo") { ciclo(); process.exit(fallas.length ? 1 : 0); }
else if (modo === "cuelgue") { await cuelgue(); process.exit(fallas.length ? 1 : 0); }
else { console.error("uso: node ops/dev/volumen-aceptacion.mjs llave | ciclo | cuelgue"); process.exit(2); }
