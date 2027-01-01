// «Crear otro hogar», «Abrir» another household and «Actualizar a vX» across households: FINC-379, part hogar-nuevo-en-tu-mac.
// Intents, from that approved plan:
//   · creating opens the Terminal on a private request, which leaves the disk as soon as it is read;
//   · the package's code goes into the new folder (its own finco.app), and that copy's own program makes the household, with
//     the new folder as FINCO_CARPETA;
//   · switching opens only a listed household that is whole, with its own package;
//   · «Actualizar a vX» installs into each other household in turn through its own package, and one that fails keeps its version
//     and says why, without stopping the next;
//   · a household still being made is no other installation to the bridge (FC-Entry 153): nothing runs there and the board
//     shows nothing of it until it is whole; a whole «Hogar» with no ledger yet answers the bridge that it is no shared book,
//     while a shared book with no ledger still says its book is missing.
// Programs (`open`, `ditto`, the package's own programs) are stand-ins that record their calls. Every household is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { guardarPersonas } from "./hogar-disco.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { MARCA_HOGAR_NUEVO, destinoDeFila } from "./hogares-mac.mjs";
import { crearDesdeLaTerminal, pedirEnLaTerminal, prepararHogarNuevo } from "./hogar-nuevo.mjs";
import { instalarEnLosDemas } from "./hogares-version.mjs";
import { cuentaDelPuente, leerVistaDelPuente } from "./puente-cliente.mjs";
import { ejecutarPuente } from "./puente-libro.mjs";
import { VERSION_PUENTE } from "./puente-contrato.mjs";

const TMP = mkdtempSync(join(tmpdir(), "hogar-nuevo-"));
process.env.FC_CANDADOS_RAIZ = join(TMP, "candados");
after(() => rmSync(TMP, { recursive: true, force: true }));
// The identity the real package carries, read where it is written, so a stand-in package is one the code accepts as finco's.
const IDENTIDAD = /<key>CFBundleIdentifier<\/key><string>([^<]+)<\/string>/.exec(readFileSync(fileURLToPath(new URL("../../ops/dev/empaquetar.sh", import.meta.url)), "utf8"))[1];
const TITULAR = { login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" };
let macs = 0;

/** A stand-in finco.app at `app`: its Info.plist with finco's identity and its window's program, as `esPaqueteDeFinco` reads them. */
function paquete(app) {
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  writeFileSync(join(app, "Contents", "Info.plist"), `<plist><dict><key>CFBundleIdentifier</key><string>${IDENTIDAD}</string></dict></plist>\n`);
  writeFileSync(join(app, "Contents", "MacOS", "finco"), "");
  return app;
}

/** An invented Mac with «Casa propia sint» on row 1, its administrator, and its own Mac-level list. */
function unaMac() {
  const mac = join(TMP, `mac-${++macs}`);
  const raiz = join(mac, "casa-propia");
  mkdirSync(join(raiz, "data", "hogar"), { recursive: true, mode: 0o700 });
  guardarPersonas(join(raiz, "data", "hogar"), [TITULAR]);
  const lista = join(mac, "lista", "instalaciones.json");
  process.env.FC_LISTA_INSTALACIONES = lista;
  registrarInstalacion(lista, { carpeta: raiz, nombre: "Casa propia sint", fila: 1 });
  return { mac, raiz, lista, temporal: mkdtempSync(join(mac, "temporal-")) };
}

/** Records every program run; `ditto` copies, and any other answers `estados[nombre]` (0 when absent). */
function programas(estados = {}) {
  const llamadas = [];
  const ejecutar = (programa, args, opciones = {}) => {
    llamadas.push({ programa, args, ...opciones });
    if (programa === "ditto") cpSync(args[0], args[1], { recursive: true });
    const nombre = programa.split("/").at(-1);
    return { estado: estados[nombre] ?? 0, salida: "", errores: "" };
  };
  return { llamadas, ejecutar };
}

test("creating opens the Terminal on a private request, and the request is gone once the Terminal reads it", () => {
  const m = unaMac();
  const { fila } = prepararHogarNuevo({ raiz: m.raiz, nombre: "Casa padres sint", tipo: "libro", ruta: m.lista });
  const personas = [{ nombre: "Mamá sint", peso: 2, yo: false }, { nombre: "Yo sint", peso: 1, yo: true }];
  const terminal = programas();
  pedirEnLaTerminal({ raiz: m.raiz, fila, personas, paquete: "/Applications/finco.app", nodo: "/Applications/finco.app/Contents/Resources/bin/node", ejecutar: terminal.ejecutar, temporal: m.temporal });
  const [abrir] = terminal.llamadas;
  assert.deepEqual(abrir.args.slice(0, 2), ["-a", "Terminal"]);
  assert.equal(abrir.programa, "open");
  const orden = abrir.args[2];
  const carpeta = dirname(orden);
  assert.equal(statSync(carpeta).mode & 0o777, 0o700);
  assert.equal(statSync(join(carpeta, "pedido.json")).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(join(carpeta, "pedido.json"), "utf8")), { formato: 1, fila, personas });
  assert.equal(readFileSync(orden, "utf8"), `#!/bin/sh\nexec '/Applications/finco.app/Contents/Resources/bin/node' '${join(m.raiz, "scripts", "hogar-nuevo.mjs")}' crear --pedido '${join(carpeta, "pedido.json")}' --paquete '/Applications/finco.app'\n`);

  const app = paquete(join(m.mac, "Applications", "finco.app"));
  const paso = programas();
  crearDesdeLaTerminal({ raiz: m.raiz, pedido: join(carpeta, "pedido.json"), paquete: app, ruta: m.lista, ejecutar: paso.ejecutar });
  assert.equal(existsSync(carpeta), false, "the request and its folder leave as soon as they are read");

  const roto = programas({ open: 1 });
  assert.throws(() => pedirEnLaTerminal({ raiz: m.raiz, fila, personas, paquete: app, ejecutar: roto.ejecutar, temporal: m.temporal }), { motivo: "terminal-no-abrio" });
  assert.deepEqual(readdirSync(m.temporal), [], "a Terminal that does not open leaves no request behind");
});

test("the Terminal copies finco.app into the new folder once, and runs that copy's own program with the new folder and the administrator", () => {
  const m = unaMac();
  const { fila, carpeta } = prepararHogarNuevo({ raiz: m.raiz, nombre: "Casa padres sint", tipo: "hogar", ruta: m.lista });
  const app = paquete(join(m.mac, "Applications", "finco.app"));
  const pedido = () => { const p = join(m.temporal, `pedido-${Math.random()}.json`); writeFileSync(p, JSON.stringify({ formato: 1, fila, personas: [] })); return p; };
  const p1 = programas();
  const dichos = [];
  assert.equal(crearDesdeLaTerminal({ raiz: m.raiz, pedido: pedido(), paquete: app, ruta: m.lista, ejecutar: p1.ejecutar, decir: (t) => dichos.push(t) }), 0);
  const copia = join(carpeta, "finco.app");
  assert.deepEqual(p1.llamadas.map((l) => [l.programa, l.args]), [["ditto", [app, copia]], [join(copia, "Contents", "Resources", "programas", "hogar-nuevo"), []]]);
  const paso3 = p1.llamadas[1];
  assert.equal(paso3.env.FINCO_CARPETA, carpeta);
  assert.equal(paso3.heredar, true, "the recovery code is shown on the person's own terminal");
  assert.equal(paso3.plazoMs, null, "the step where the person saves and types back their code is never killed for taking long");
  assert.deepEqual(JSON.parse(paso3.entrada), { formato: 1, titular: { login: TITULAR.login, nombre: TITULAR.nombre }, personas: [] });
  assert.deepEqual(dichos, ["Copiando finco a la carpeta de «Casa padres sint»…", "Preparando «Casa padres sint»…"]);

  const p2 = programas();
  crearDesdeLaTerminal({ raiz: m.raiz, pedido: pedido(), paquete: app, ruta: m.lista, ejecutar: p2.ejecutar });
  assert.deepEqual(p2.llamadas.map((l) => l.programa), [join(copia, "Contents", "Resources", "programas", "hogar-nuevo")], "a whole copy is not copied again");

  rmSync(join(carpeta, MARCA_HOGAR_NUEVO));
  const p3 = programas();
  const tercero = pedido();
  assert.throws(() => crearDesdeLaTerminal({ raiz: m.raiz, pedido: tercero, paquete: app, ruta: m.lista, ejecutar: p3.ejecutar }), { motivo: "hogar-no-esta-por-crear" });
  assert.deepEqual(p3.llamadas, [], "a household already made is never made again");
  assert.equal(existsSync(tercero), false, "the request leaves even when it is refused");
});

test("«Abrir» goes to a listed household that is whole, through its own finco.app; a half-made or unknown one does not open", () => {
  const m = unaMac();
  const { carpeta } = prepararHogarNuevo({ raiz: m.raiz, nombre: "Casa padres sint", tipo: "hogar", ruta: m.lista });
  assert.throws(() => destinoDeFila(2, { ruta: m.lista }), { motivo: "hogar-sin-terminar" });
  assert.throws(() => destinoDeFila(3, { ruta: m.lista }), { motivo: "hogar-desconocido" });
  rmSync(join(carpeta, MARCA_HOGAR_NUEVO));
  assert.throws(() => destinoDeFila(2, { ruta: m.lista, aplicaciones: join(m.mac, "sin-aplicaciones") }), { motivo: "hogar-sin-paquete" });
  paquete(join(carpeta, "finco.app"));
  assert.deepEqual(destinoDeFila(2, { ruta: m.lista, aplicaciones: join(m.mac, "sin-aplicaciones") }), { carpeta, nombre: "Casa padres sint", app: join(carpeta, "finco.app", "Contents", "MacOS", "finco") });
  const aplicaciones = join(m.mac, "Applications");
  paquete(join(aplicaciones, "finco.app"));
  assert.deepEqual(destinoDeFila(1, { ruta: m.lista, aplicaciones }), { carpeta: realpathSync(m.raiz), nombre: "Casa propia sint", app: join(aplicaciones, "finco.app", "Contents", "MacOS", "finco") }, "a household made before this opens with the package in Aplicaciones");
});

test("while a household is still being made, the bridge finds no other installation and runs nothing in its folder", async () => {
  const m = unaMac();
  const { carpeta } = prepararHogarNuevo({ raiz: m.raiz, nombre: "Casa padres sint", tipo: "libro", ruta: m.lista });
  const corridas = [];
  const ejecutar = async (archivo, args) => { corridas.push([archivo, ...args]); return { error: null, stdout: "" }; };
  const puente = { hogarDir: join(m.raiz, "data", "hogar"), raiz: m.raiz, ruta: m.lista, ejecutar };
  assert.equal(cuentaDelPuente(puente), null);
  assert.equal(await leerVistaDelPuente(puente), null, "the board draws no «Con tus hermanos» for a book not made yet");
  assert.deepEqual(corridas, []);
  rmSync(join(carpeta, MARCA_HOGAR_NUEVO));
  assert.equal(cuentaDelPuente(puente), TITULAR.login, "once whole, it is the installation the bridge asks");
});

test("the bridge's «estado» in a whole «Hogar» with no ledger yet says it is no shared book; a shared book with no ledger says its book is missing", () => {
  const m = unaMac();
  const preguntar = (raiz) => {
    const lineas = [];
    const entrada = Buffer.from(JSON.stringify({ version: VERSION_PUENTE, cuenta: TITULAR.login }));
    const codigo = ejecutarPuente(["estado"], { esTubo: () => true, entrada: () => entrada, salida: (l) => lineas.push(JSON.parse(l)), err: () => {}, raiz });
    return { codigo, lineas };
  };
  const hogar = join(m.mac, "finco-casa-hermanos-sint");
  mkdirSync(join(hogar, "data", "hogar"), { recursive: true, mode: 0o700 });
  guardarPersonas(join(hogar, "data", "hogar"), [TITULAR]);
  assert.deepEqual(preguntar(hogar), { codigo: 1, lineas: [{ ok: false, version: VERSION_PUENTE, motivo: "hogar-sin-libro" }] });
  assert.equal(existsSync(join(hogar, "data", "base_datos", "ledger.sqlite")), false, "asking creates no ledger");
  const libro = join(m.mac, "finco-casa-padres-sint");
  mkdirSync(join(libro, "data", "hogar"), { recursive: true, mode: 0o700 });
  guardarPersonas(join(libro, "data", "hogar"), [TITULAR]);
  mkdirSync(join(libro, "config"), { mode: 0o700 });
  writeFileSync(join(libro, "config", "tipo-hogar.json"), JSON.stringify({ tipo: "libro-compartido" }) + "\n");
  assert.deepEqual(preguntar(libro), { codigo: 1, lineas: [{ ok: false, version: VERSION_PUENTE, motivo: "ledger-ausente" }] });
});

test("«Actualizar a vX» installs into each other household through its own package, and one that fails keeps its version and says why", () => {
  const m = unaMac();
  const { carpeta } = prepararHogarNuevo({ raiz: m.raiz, nombre: "Casa padres sint", tipo: "hogar", ruta: m.lista });
  const opciones = { ruta: m.lista, aplicaciones: join(m.mac, "sin-aplicaciones") };
  const nada = programas();
  assert.deepEqual(instalarEnLosDemas({ raiz: m.raiz, version: "v1.1", ejecutar: nada.ejecutar, opciones }), [{ nombre: "Casa padres sint", ok: false, codigo: "hogar-sin-terminar" }]);
  rmSync(join(carpeta, MARCA_HOGAR_NUEVO));
  assert.deepEqual(instalarEnLosDemas({ raiz: m.raiz, version: "v1.1", ejecutar: nada.ejecutar, opciones }), [{ nombre: "Casa padres sint", ok: false, codigo: "hogar-sin-paquete" }]);
  assert.deepEqual(nada.llamadas, [], "nothing runs for a household that cannot take it");

  paquete(join(carpeta, "finco.app"));
  const llamadas = [];
  const ok = instalarEnLosDemas({ raiz: m.raiz, version: "v1.1", opciones, ejecutar: (programa, args, o) => { llamadas.push({ programa, args, ...o }); return { estado: 0, salida: "" }; } });
  assert.deepEqual(ok, [{ nombre: "Casa padres sint", ok: true, codigo: null }]);
  assert.deepEqual(llamadas, [{ programa: join(carpeta, "finco.app", "Contents", "Resources", "programas", "cambiar"), args: ["instalar", "v1.1"], carpeta }], "this household is left out, and the other runs its own cambiar");

  // The package engine's own failure line (scripts/actualizar-paquete.mjs), as `cambiar` prints it after a failed rehearsal.
  const fallo = instalarEnLosDemas({ raiz: m.raiz, version: "v1.2", opciones, ejecutar: () => ({ estado: 1, salida: "\nversion: [version-ensayo-migracion] operación no completada.\n" }) });
  assert.deepEqual(fallo, [{ nombre: "Casa padres sint", ok: false, codigo: "version-ensayo-migracion" }]);
  const mudo = instalarEnLosDemas({ raiz: m.raiz, version: "v1.2", opciones, ejecutar: () => ({ estado: 137, salida: "" }) });
  assert.deepEqual(mudo, [{ nombre: "Casa padres sint", ok: false, codigo: "version-fallo" }], "an install that ends with no reason still says it failed");
});
