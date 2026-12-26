#!/usr/bin/env node
// volumen — the encrypted volume that holds the household (scripts/lib/volumen-hogar.mjs).
//
//   node scripts/volumen.mjs estado                      says whether there is a volume and whether it is open
//   node scripts/volumen.mjs crear [--tamano 64g]        shows the recovery code ONCE (on your terminal), asks you to type it back, creates the volume
//   node scripts/volumen.mjs abrir [--si-hace-falta] [--sin-interaccion]
//                                                        asks for your fingerprint and mounts the volume; `--si-hace-falta` does nothing
//                                                        (and succeeds) when there is no active volume; one already open is marked in use, kept watched and its pending jobs replayed;
//                                                        it says when the open starts and when the volume is open (`LINEAS_DE_APERTURA`)
//   node scripts/volumen.mjs cerrar                      stops finco's own processes and ejects the volume; never forces
//   node scripts/volumen.mjs recuperar                   opens the volume with the recovery code and wraps a new chip key
//   node scripts/volumen.mjs guardia                     the process that closes the volume after 15 minutes of no use and at sleep
//   node scripts/volumen.mjs repetir                     runs the jobs that came due while the household was closed
//
// The household of another installation (tests) is named by `FC_HOGAR_RAIZ`, as in `hogar-unidad.mjs`.
import { closeSync, openSync, writeFileSync, rmSync, writeSync, lstatSync } from "node:fs";
import { createInterface } from "node:readline";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { exigirLibroDelArbol } from "./lib/confinamiento.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { pendientesDe } from "./lib/hogar-cerrado.mjs";
import { LINEAS_DE_APERTURA, abrirSiHaceFalta, abrirVolumen, cerrarVolumen, crearVolumen, estadoDelVolumen, falloVolumen, recuperarVolumen } from "./lib/volumen-hogar.mjs";
import { iniciarGuardia, vigilarVolumen } from "./lib/volumen-guardia.mjs";
import { binarioLlave } from "./lib/volumen-llave.mjs";
import { marcarUso, rutasDelVolumen } from "./lib/volumen-estado.mjs";
import { repetirPendientes } from "./lib/volumen-repetir.mjs";

const AQUI = fileURLToPath(import.meta.url);
const BANDERAS = new Set(["tamano", "si-hace-falta", "sin-interaccion", "al-dormir"]);
const args = parseArgsCLI("volumen", process.argv.slice(2), new Set(["si-hace-falta", "sin-interaccion", "al-dormir"]), BANDERAS);
const raiz = process.env.FC_HOGAR_RAIZ ? resolve(process.env.FC_HOGAR_RAIZ) : join(dirname(AQUI), "..");
const [sub, ...resto] = args._;

/** One line typed on the controlling terminal. The code is typed there and nowhere else: no pipe, no argument, no variable. */
function leerDeLaTerminal(pregunta) {
  let fd;
  try { fd = openSync("/dev/tty", "r+"); } catch { throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí."); }
  try {
    writeSync(fd, pregunta);
    // The child owns echo restoration, including signals received while Node waits synchronously for the line.
    const script = `saved=$(/bin/stty -g) && [ -n "$saved" ] || exit 1
trap '/bin/stty "$saved" || exit 1' EXIT
trap 'exit 1' HUP INT TERM
/bin/stty -echo && IFS= read -r code || exit 1
printf '%s' "$code"`;
    const r = spawnSync("/bin/bash", ["-c", script], { stdio: [fd, "pipe", fd], maxBuffer: 4096 });
    if (r.status !== 0) throw falloVolumen("volumen-sin-terminal", "No pude leer el código sin mostrarlo en tu terminal.");
    try { return r.stdout.toString(); } finally { r.stdout.fill(0); }
  } finally { writeSync(fd, "\n"); closeSync(fd); }
}

function mostrarCodigo(texto) {
  const r = escribirEnPantalla(`\nTu código de recuperación (guárdalo donde no se pierda; no vuelve a mostrarse):\n\n    ${texto}\n`);
  if (!r.ok) throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí.");
}

/** After an opening: the guardian that closes it, the «in use» marker, and the jobs that came due while it was closed. */
function vigilar() {
  const g = iniciarGuardia(raiz);
  if (!g.vivo) {
    cerrarVolumen({ raiz });
    throw falloVolumen("volumen-sin-guardia", "No pude confirmar la vigilancia del sueño. Cerré el hogar.");
  }
}

// A close-at-sleep marker that outlived its guardian (the Mac shut down before the retry) must not close the session
// this mount starts: the guardian reads it on its first turn, right after the touch.
function alAbrir({ recienMontado }) {
  if (recienMontado) rmSync(rutasDelVolumen(raiz).sleepPending, { force: true });
  marcarUso(raiz);
  vigilar();
  if (!pendientesDe(raiz).length) return;
  const log = openSync(join(rutasDelVolumen(raiz).dir, "repetir.log"), "a", 0o600);
  spawn(process.execPath, [AQUI, "repetir"], { cwd: raiz, detached: true, stdio: ["ignore", log, log], env: { ...process.env, FC_HOGAR_RAIZ: raiz } }).unref();
  closeSync(log);
}

async function guardia() {
  const paths = rutasDelVolumen(raiz);
  const child = spawn(binarioLlave({ raiz }), ["vigilar-sueno", "--", process.execPath, AQUI, "cerrar", "--al-dormir"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, FC_HOGAR_RAIZ: raiz } });
  let failed = false;
  const ready = await new Promise(resolve => {
    const timer = setTimeout(() => { child.kill(); fail(); }, 2500);
    const fail = () => { clearTimeout(timer); failed = true; resolve(false); };
    child.once("error", fail);
    child.once("exit", fail);
    const lines = createInterface({ input: child.stderr });
    lines.on("line", line => {
      try { const d = JSON.parse(line); if (d.ok && d.paso === "vigilar-sueno") { clearTimeout(timer); resolve(true); } else if (d.error) fail(); } catch { /* not the acknowledgement */ }
    });
  });
  try {
    await vigilarVolumen({ raiz, ready, closePending: () => failed || lstatSync(paths.sleepPending, { throwIfNoEntry: false }) != null });
  } finally { child.kill(); }
}

// Every path the subcommands touch must sit in this code's tree or a temporary folder, the ledger's own boundary, so
// FC_HOGAR_RAIZ cannot point create, recover or eject at somebody else's folder.
try {
  for (const destino of Object.values(rutasDelVolumen(raiz))) {
    exigirLibroDelArbol(destino, "volumen");
    if (lstatSync(destino, { throwIfNoEntry: false })?.isSymbolicLink()) throw falloVolumen("volumen-enlace", "Una ruta del volumen es un enlace. No la uso.");
  }
  if (sub === "estado" && !resto.length) {
    const e = estadoDelVolumen(raiz);
    console.log(!e.configurado ? "volumen: no hay uno en esta instalación" : e.abierto ? "volumen: abierto" : "volumen: cerrado");
  } else if (sub === "crear" && !resto.length) {
    crearVolumen({ raiz, tamano: args.tamano, mostrarCodigo, pedirCodigo: () => leerDeLaTerminal("Teclea el código para confirmar que lo guardaste: ") });
    console.log("volumen: creado. Aún no guarda tu hogar: mover tus datos adentro es un paso aparte.");
  } else if (sub === "abrir" && !resto.length) {
    // A volume that was created but not made active (nothing moved into it yet) does not own the household: the launch
    // goes on as before, and opening it would only fail on a mount point that still holds the household's folders.
    // Whether it is already open is decided under the lock a close holds, never here.
    // The start line goes out with writeSync: Node writes stdout to a pipe asynchronously on POSIX, and the touch that
    // follows blocks this process, so a console.log could reach the window only after the touch.
    const opciones = { raiz, sinInteraccion: args["sin-interaccion"] === true, alEmpezar: () => writeSync(1, `${LINEAS_DE_APERTURA.empieza}\n`) };
    const r = args["si-hace-falta"] === true ? abrirSiHaceFalta(opciones) : abrirVolumen(opciones);
    if (r.sinVolumen) process.exit(0);
    alAbrir({ recienMontado: !r.yaAbierto });
    console.log(r.yaAbierto ? LINEAS_DE_APERTURA.yaAbierto : LINEAS_DE_APERTURA.abierto);
  } else if (sub === "cerrar" && !resto.length) {
    const paths = rutasDelVolumen(raiz);
    if (args["al-dormir"] && estadoDelVolumen(raiz).abierto) writeFileSync(paths.sleepPending, "", { mode: 0o600 });
    const result = cerrarVolumen({ raiz });
    rmSync(paths.sleepPending, { force: true });
    console.log(result.yaCerrado ? "volumen: ya estaba cerrado" : "volumen: cerrado");
  } else if (sub === "recuperar" && !resto.length) {
    try {
      recuperarVolumen({ raiz, pedirCodigo: () => leerDeLaTerminal("Teclea tu código de recuperación: ") });
    } catch (e) {
      // It mounts before the new key is made: a failure in between must not leave an open volume with no guardian.
      if (e.codigo === "volumen-recuperacion-abierta") vigilar();
      throw e;
    }
    alAbrir({ recienMontado: true });
    console.log("volumen: abierto con el código; una llave nueva del chip lo abrirá con tu huella la próxima vez.");
  } else if (sub === "guardia" && !resto.length) {
    await guardia();
  } else if (sub === "repetir" && !resto.length) {
    repetirPendientes({ raiz });
  } else {
    console.error("uso: node scripts/volumen.mjs estado | crear [--tamano 64g] | abrir [--si-hace-falta] [--sin-interaccion] | cerrar | recuperar | guardia | repetir");
    process.exit(2);
  }
} catch (e) {
  console.error(`volumen: [${e.codigo ?? e.code ?? "volumen-fallo"}] ${e.codigo || e.code ? e.message : "no se completó la operación."}`);
  process.exit(1);
}
