#!/usr/bin/env node
// volumen — the encrypted volume that holds the household (scripts/lib/volumen-hogar.mjs).
//
//   node scripts/volumen.mjs estado                      says whether there is a volume and whether it is open
//   node scripts/volumen.mjs crear [--tamano 64g]        shows the recovery code ONCE (on your terminal), asks you to type it back, creates the volume
//   node scripts/volumen.mjs abrir [--si-hace-falta] [--sin-interaccion]
//                                                        asks for your fingerprint and mounts the volume; `--si-hace-falta` does nothing
//                                                        (and succeeds) when there is no volume or it is already open
//   node scripts/volumen.mjs cerrar                      stops finco's own processes and ejects the volume; never forces
//   node scripts/volumen.mjs recuperar                   opens the volume with the recovery code and wraps a new chip key
//   node scripts/volumen.mjs guardia                     the process that closes the volume after 15 minutes of no use and at sleep
//   node scripts/volumen.mjs repetir                     runs the jobs that came due while the household was closed
//
// The household of another installation (tests) is named by `FC_HOGAR_RAIZ`, as in `hogar-unidad.mjs`.
import { closeSync, existsSync, openSync, readSync, writeSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { exigirLibroDelArbol } from "./lib/confinamiento.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { pendientesDe } from "./lib/hogar-cerrado.mjs";
import { abrirVolumen, cerrarVolumen, crearVolumen, estadoDelVolumen, falloVolumen, recuperarVolumen } from "./lib/volumen-hogar.mjs";
import { INACTIVIDAD_MS, iniciarGuardia, vigilarVolumen } from "./lib/volumen-guardia.mjs";
import { binarioLlave } from "./lib/volumen-llave.mjs";
import { marcarUso, rutasDelVolumen } from "./lib/volumen-estado.mjs";
import { repetirPendientes } from "./lib/volumen-repetir.mjs";

const AQUI = fileURLToPath(import.meta.url);
const BANDERAS = new Set(["tamano", "si-hace-falta", "sin-interaccion"]);
const args = parseArgsCLI("volumen", process.argv.slice(2), new Set(["si-hace-falta", "sin-interaccion"]), BANDERAS);
const raiz = process.env.FC_HOGAR_RAIZ ? resolve(process.env.FC_HOGAR_RAIZ) : join(dirname(AQUI), "..");
const [sub, ...resto] = args._;
// Create, recover and eject act on whatever root they are given: it must be this code's tree or a temporary folder, the
// same boundary the ledger keeps, so a variable cannot point them at somebody else's folder.

/** One line typed on the controlling terminal. The code is typed there and nowhere else: no pipe, no argument, no variable. */
function leerDeLaTerminal(pregunta) {
  let fd;
  try { fd = openSync("/dev/tty", "r+"); } catch { throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí."); }
  // Echo off while the code is typed, and back as it was whatever happens: the screen and its scrollback never get it again.
  const antes = spawnSync("stty", ["-f", "/dev/tty", "-g"], { encoding: "utf8" }).stdout?.trim();
  spawnSync("stty", ["-f", "/dev/tty", "-echo"]);
  try {
    writeSync(fd, pregunta);
    const uno = Buffer.alloc(1);
    let linea = "";
    while (readSync(fd, uno, 0, 1, null) === 1 && uno[0] !== 10) linea += String.fromCharCode(uno[0]);
    return linea;
  } finally {
    if (antes) spawnSync("stty", ["-f", "/dev/tty", antes]);
    writeSync(fd, "\n");
    closeSync(fd);
  }
}

function mostrarCodigo(texto) {
  const r = escribirEnPantalla(`\nTu código de recuperación (guárdalo donde no se pierda; no vuelve a mostrarse):\n\n    ${texto}\n`);
  if (!r.ok) throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí.");
}

/** After an opening: the guardian that closes it, the «in use» marker, and the jobs that came due while it was closed. */
function vigilar() {
  marcarUso(raiz);
  const g = iniciarGuardia(raiz);
  if (!g.vivo) console.error("volumen: la guardia no arrancó; el hogar no se cerrará solo. Ciérralo con `node scripts/volumen.mjs cerrar`.");
}

function alAbrir() {
  vigilar();
  if (!pendientesDe(raiz).length) return;
  const log = openSync(join(rutasDelVolumen(raiz).dir, "repetir.log"), "a", 0o600);
  spawn(process.execPath, [AQUI, "repetir"], { cwd: raiz, detached: true, stdio: ["ignore", log, log], env: { ...process.env, FC_HOGAR_RAIZ: raiz } }).unref();
  closeSync(log);
}

async function guardia() {
  let sueno = null;
  try {
    sueno = spawn(binarioLlave({ raiz }), ["vigilar-sueno", "--", process.execPath, AQUI, "cerrar"], { stdio: "ignore", env: { ...process.env, FC_HOGAR_RAIZ: raiz } });
    sueno.on("exit", (c) => console.log(`volumen: el aviso de sueño del chip terminó (${c}); el cierre al dormir queda por el salto del reloj`));
  } catch (e) { console.log(`volumen: sin aviso de sueño del chip [${e.codigo ?? "fallo"}]; el cierre al dormir queda por el salto del reloj`); }
  try { console.log(`volumen: guardia termina: ${await vigilarVolumen({ raiz, inactividadMs: INACTIVIDAD_MS })}`); } finally { sueno?.kill(); }
}

try {
  if (process.env.FC_HOGAR_RAIZ) exigirLibroDelArbol(join(raiz, "volumen"), "volumen");
  if (sub === "estado" && !resto.length) {
    const e = estadoDelVolumen(raiz);
    console.log(!e.configurado ? "volumen: no hay uno en esta instalación" : e.abierto ? "volumen: abierto" : "volumen: cerrado");
  } else if (sub === "crear" && !resto.length) {
    crearVolumen({ raiz, tamano: args.tamano, mostrarCodigo, pedirCodigo: () => leerDeLaTerminal("Teclea el código para confirmar que lo guardaste: ") });
    console.log("volumen: creado. Aún no guarda tu hogar: mover tus datos adentro es un paso aparte.");
  } else if (sub === "abrir" && !resto.length) {
    const e = estadoDelVolumen(raiz);
    // A volume that was created but not made active (nothing moved into it yet) does not own the household: the launch
    // goes on as before, and opening it would only fail on a mount point that still holds the household's folders.
    if (args["si-hace-falta"] === true && (!e.configurado || !e.activo)) process.exit(0);
    if (args["si-hace-falta"] === true && e.abierto) { vigilar(); process.exit(0); }
    const r = abrirVolumen({ raiz, sinInteraccion: args["sin-interaccion"] === true });
    alAbrir();
    console.log(r.yaAbierto ? "volumen: ya estaba abierto" : "volumen: abierto");
  } else if (sub === "cerrar" && !resto.length) {
    // The app's receiver can keep listening with no file open on the volume: it ends first, so the window finds it gone
    // and opens the household again (fingerprint) instead of showing a closed page with no way in.
    const lanzador = join(raiz, "ops", "app.sh");
    if (existsSync(lanzador)) spawnSync("bash", [lanzador, "cerrar"], { cwd: raiz, stdio: "ignore", timeout: 30000 });
    console.log(cerrarVolumen({ raiz }).yaCerrado ? "volumen: ya estaba cerrado" : "volumen: cerrado");
  } else if (sub === "recuperar" && !resto.length) {
    try {
      recuperarVolumen({ raiz, pedirCodigo: () => leerDeLaTerminal("Teclea tu código de recuperación: ") });
    } catch (e) {
      // It mounts before the new key is made: a failure in between must not leave an open volume with no guardian.
      if (estadoDelVolumen(raiz).abierto) { try { cerrarVolumen({ raiz }); } catch { vigilar(); } }
      throw e;
    }
    alAbrir();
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
