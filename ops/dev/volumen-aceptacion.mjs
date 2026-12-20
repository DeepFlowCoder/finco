#!/usr/bin/env node
// Acceptance of the encrypted household volume on a real Mac, with an INVENTED household in a temporary folder.
//   node ops/dev/volumen-aceptacion.mjs llave     the wrapped blob still opens after the helper is rebuilt (1 touch)
//   node ops/dev/volumen-aceptacion.mjs ciclo     create, open, close, non-interactive refusal, non-empty mount point (2 touches)
//   node ops/dev/volumen-aceptacion.mjs cuelgue   12 abrupt detaches (force eject mid-write) on fresh volumes: acknowledged rows kept (no touch: the passphrase is the code)
// Each prints one line per fact as `ok|FALLA <hecho>` and exits 1 on any FALLA. It needs a person at an unlocked Mac for
// the touches; it never reads the real ledger or data (the household root is a new folder under the system temp).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { codigoNuevo } from "../../scripts/lib/volumen-codigo.mjs";
import { abrirVolumen, cerrarVolumen, crearVolumen, exigirPuntoVacio } from "../../scripts/lib/volumen-hogar.mjs";
import { estaMontado, rutasDelVolumen } from "../../scripts/lib/volumen-estado.mjs";
import { binarioLlave, crearLlave, desenvolverSecreto, envolverSecreto } from "../../scripts/lib/volumen-llave.mjs";
import { DatabaseSync } from "node:sqlite";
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
  } catch (e) { dice(false, `crear: ${e.codigo ?? e.message}`); return; }
  try {
    dice(existsSync(r.blob) && existsSync(r.envuelto), "el blob y el código envuelto existen fuera del volumen");
    const t0 = Date.now();
    abrirVolumen({ raiz, razon: "aceptación: abrir el hogar inventado" });
    dice(estaMontado(raiz), `abre con un toque (${Date.now() - t0} ms)`);
    dice(/nobrowse/.test(montaje), "montado sin poder explorarse (nobrowse)");
    mkdirSync(join(r.punto, "hogar-inventado", "data"), { recursive: true });
    const db = openLedger(join(r.punto, "hogar-inventado", "data", "ledger.sqlite"));
    db.exec("CREATE TABLE IF NOT EXISTS t (n INTEGER PRIMARY KEY)"); db.prepare("INSERT INTO t VALUES (1)").run(); db.close();
    cerrarVolumen({ raiz });
    dice(!estaMontado(raiz) && readdirSync(r.punto).length === 0, "cierra y el punto de montaje queda vacío");
    const t1 = Date.now();
    let codigoError = null;
    try { abrirVolumen({ raiz, sinInteraccion: true }); } catch (e) { codigoError = e.codigo; }
    dice(codigoError === "llave-sin-interaccion" && !estaMontado(raiz), `abrir sin interacción se niega al instante (${Date.now() - t1} ms, ${codigoError})`);
    writeFileSync(join(r.punto, "ajeno.txt"), "x");
    codigoError = null; let texto = "";
    try { exigirPuntoVacio(r.punto); } catch (e) { codigoError = e.codigo; texto = e.message; }
    dice(codigoError === "volumen-punto-ocupado" && texto.includes("ajeno.txt"), `un punto con algo se niega y dice qué hay (${codigoError})`);
    rmSync(join(r.punto, "ajeno.txt"));
    abrirVolumen({ raiz, razon: "aceptación: reabrir" });
    const db2 = openLedger(join(r.punto, "hogar-inventado", "data", "ledger.sqlite"));
    dice(db2.prepare("SELECT n FROM t").get()?.n === 1, "lo escrito sobrevive al cierre y a la reapertura (2 toques en total)");
    db2.close();
    cerrarVolumen({ raiz });
  } finally {
    if (estaMontado(raiz)) spawnSync("diskutil", ["eject", r.punto]);
    rmSync(raiz, { recursive: true, force: true });
  }
}

/** Child: inserts rows one by one into the ledger inside the volume and prints each acknowledged count. */
function escritor(ruta) {
  const db = openLedger(ruta);
  db.exec("CREATE TABLE IF NOT EXISTS t (n INTEGER PRIMARY KEY)");
  for (let n = 1; ; n++) { db.prepare("INSERT INTO t VALUES (?)").run(n); process.stdout.write(`${n}\n`); }
}

const esperarMs = (ms) => spawnSync("sleep", [String(ms / 1000)]);

async function unCuelgue(i) {
  const raiz = nuevaRaiz();
  const r = rutasDelVolumen(raiz);
  const clave = codigoNuevo();
  let hijo = null;
  const adjuntar = () => spawnSync("diskutil", ["image", "--stdinpassphrase", "attach", "--nobrowse", "--mountPoint", r.punto, r.imagen], { input: clave, encoding: "utf8" });
  try {
    mkdirSync(r.dir, { recursive: true }); mkdirSync(r.punto, { recursive: true });
    spawnSync("diskutil", ["image", "--stdinpassphrase", "create", "blank", "--encrypt", "--format", "UDSB", "--size", "64m", "--volumeName", "finco", r.imagen], { input: clave });
    if (adjuntar().status !== 0) return { i, estado: "no-monta" };
    const ruta = join(r.punto, "ledger.sqlite");
    hijo = spawn(process.execPath, [AQUI, "__escritor", ruta], { stdio: ["ignore", "pipe", "inherit"] });
    let ultimo = 0;
    hijo.stdout.on("data", (d) => { for (const l of String(d).split("\n")) if (l) ultimo = Math.max(ultimo, Number(l)); });
    await new Promise((res) => setTimeout(res, 1500));
    // The image process belongs to a system user and cannot be killed without root, so the crash is the abrupt detach
    // `eject force` while the writer is mid-write: the volume vanishes under it and whatever it had not flushed is gone.
    spawnSync("diskutil", ["eject", "force", r.punto]);
    const reconocidas = ultimo;
    await new Promise((res) => setTimeout(res, 500));
    hijo.kill("SIGKILL");
    const otra = adjuntar();
    if (otra.status !== 0) return { i, estado: "no-reabre", reconocidas };
    // An abrupt detach leaves a hot journal. `openLedger` reads the schema through a read-only connection first, which
    // cannot roll a journal back and refuses ("readonly database") until something opens the file for writing; the
    // plain open below is that something. The refusal is counted so the report can say how often it happened.
    let rechazadaAlAbrir = false;
    try { openLedger(ruta).close(); } catch { rechazadaAlAbrir = true; }
    const db = new DatabaseSync(ruta);
    const integra = db.prepare("PRAGMA integrity_check").get().integrity_check === "ok";
    const filas = db.prepare("SELECT COUNT(*) c FROM t").get().c;
    db.close();
    return { i, estado: !integra ? "dañado" : filas < reconocidas ? "perdió" : "intacto", reconocidas, filas, rechazadaAlAbrir };
  } finally {
    hijo?.kill("SIGKILL");
    for (let k = 0; k < 5 && estaMontado(raiz); k++) { spawnSync("diskutil", ["eject", r.punto]); esperarMs(500); }
    if (estaMontado(raiz)) console.error(`sin desmontar: ${r.punto}`); else rmSync(raiz, { recursive: true, force: true });
  }
}

async function cuelgue() {
  const cuentas = { intacto: 0, perdió: 0, dañado: 0, otro: 0 };
  for (let i = 1; i <= 12; i++) {
    const r = await unCuelgue(i);
    console.log(JSON.stringify(r));
    cuentas[r.estado in cuentas ? r.estado : "otro"]++;
  }
  console.log(JSON.stringify(cuentas));
  dice(cuentas.intacto === 12, `12 de 12 cuelgues conservan lo reconocido (intactos ${cuentas.intacto}, perdió ${cuentas.perdió}, dañado ${cuentas.dañado}, otro ${cuentas.otro})`);
}

const [modo, ...resto] = process.argv.slice(2);
if (modo === "__escritor") escritor(resto[0]);
else if (modo === "llave") { llave(); process.exit(fallas.length ? 1 : 0); }
else if (modo === "ciclo") { ciclo(); process.exit(fallas.length ? 1 : 0); }
else if (modo === "cuelgue") { await cuelgue(); process.exit(fallas.length ? 1 : 0); }
else { console.error("uso: node ops/dev/volumen-aceptacion.mjs llave | ciclo | cuelgue"); process.exit(2); }
