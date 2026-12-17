// tanda: rapida
// instalar-icono.test — las invariantes del ICONO de escritorio, en la forja.
//
// POR QUÉ APARTE DEL FALSADOR. `tests/herramientas/falsar-instalar-icono.sh` mide lo que sólo
// existe en vivo y en macOS: que el bundle se arme, que `sips` lea el `.icns`, que dos doble
// clic dejen UN solo servidor, que el diálogo salga cuando no arranca. Pero el CI corre
// `node --test` sobre **ubuntu**, donde no hay `sips`, ni `iconutil`, ni `osascript`, ni
// Escritorio. Sin este archivo, ninguna de las reglas del icono se vuelve a medir en un PR.
//
// SE JUZGA EL LANZADOR GENERADO, no sólo el instalador: el guion que el capitán va a ejecutar
// con doble clic vive DENTRO de un heredoc, así que un error de sintaxis ahí no lo caza ningún
// `bash -n` sobre el instalador — aparecería recién en su Escritorio, como un icono que no
// hace nada.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LIMITE_COLUMNAS, lineasQueExceden } from "./plan-verificacion.mjs";
import { TAMANOS_ICONSET } from "./icono-base.mjs";
import { nombreDeLaTailnet } from "./acciones/aparatos.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUTA = join(RAIZ, "ops", "instalar-icono.sh");
const GUION = readFileSync(RUTA, "utf8");
// El CÓDIGO sin la prosa: la cabecera NOMBRA lo que NO se hace (una tercera vía de apagado, un
// segundo chequeo de instancia viva) justo para explicar por qué, así que una afirmación sobre
// el texto entero se pondría roja por la explicación. Mismo tropiezo que en ops-huecos.test.
const CODIGO = GUION.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

/** El guion que el doble clic ejecuta, tal como se escribe dentro del bundle. */
const LANZADOR = (() => {
  const abre = GUION.indexOf("cat <<'CUERPO'\n");
  const cierra = GUION.indexOf("\nCUERPO\n", abre);
  assert.ok(abre > 0 && cierra > abre, "el cuerpo del lanzador tiene que estar en su heredoc");
  return GUION.slice(abre + "cat <<'CUERPO'\n".length, cierra);
})();
const LANZADOR_CODIGO = LANZADOR.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
// Lo que hace el INSTALADOR, sin lo que hace el lanzador que escribe: son dos programas en un
// archivo, y confundirlos hace que una regla del uno se lea como cumplida por el otro.
const INSTALADOR = GUION.replace(LANZADOR, "").split("\n")
  .filter((l) => !/^\s*#/.test(l)).join("\n");

function lineasDeUso(texto) {
  return texto
    .split("\n")
    .filter((l) => /^#\s+sh ops\/instalar-icono\.sh/.test(l))
    .map((l) => l.replace(/^#\s+/, ""));
}

test("el instalador es bash válido", () => {
  execFileSync("bash", ["-n", RUTA], { encoding: "utf8" });
});

test("el LANZADOR GENERADO también parsea: un error ahí se ve recién en el Escritorio", () => {
  const dir = mkdtempSync(join(tmpdir(), "icono-"));
  const archivo = join(dir, "lanzador.sh");
  writeFileSync(archivo, `#!/bin/sh\nRAIZ=/tmp/no-existe\nNOMBRE=x\nGUION_APP=ops/app.sh\nLOG_POR_DEFECTO=x.log\n${LANZADOR}`);
  execFileSync("bash", ["-n", archivo], { encoding: "utf8" });
});

test("toda línea pegable cabe en la terminal del capitán", () => {
  const lineas = lineasDeUso(GUION);
  assert.ok(lineas.length >= 2, "la cabecera lista instalar y quitar");
  assert.deepEqual(lineasQueExceden(lineas), [],
    `ninguna puede pasar de ${LIMITE_COLUMNAS} columnas`);
});

test("un subcomando o un icono que no está en el vocabulario se rechaza nombrado, sin tocar nada", () => {
  const escritorio = mkdtempSync(join(tmpdir(), "icono-esc-"));
  for (const args of [["xyzzy"], ["quitar", "xyzzy"], ["instalar", "xyzzy"], ["finanzas", "de-mas"], ["quitar", "huecos", "de-mas"]]) {
    const r = spawnSync("bash", [RUTA, ...args], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_ESCRITORIO: escritorio } });
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stdout, /instalar-icono\.sh quitar huecos/, "y se dice cuáles SÍ son");
  }
  assert.deepEqual(readdirSync(escritorio), [], "el Escritorio de descarte quedó intacto");
});

test("«Los Huecos» ya no se construye (recibo 0319): pedirlo DICE dónde quedó y cómo sacar el viejo, sin tocar nada", () => {
  const escritorio = mkdtempSync(join(tmpdir(), "icono-esc-"));
  for (const args of [["huecos"], ["instalar", "huecos"]]) {
    const r = spawnSync("bash", [RUTA, ...args], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_ESCRITORIO: escritorio } });
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stdout, /ya no tiene icono propio: es un\npaso de Tu registro en «finco»/);
    assert.match(r.stdout, /sh ops\/instalar-icono\.sh quitar huecos/);
  }
  assert.deepEqual(readdirSync(escritorio), []);
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// (a) DOS DOBLE CLIC NO LEVANTAN DOS SERVIDORES
// ─────────────────────────────────────────────────────────────────────────────────────────

/** La tabla de los iconos: `elegir`, rama por rama, como {icono: {VARIABLE: valor}}. */
const TABLA = (() => {
  const cuerpo = CODIGO.slice(CODIGO.indexOf("elegir() {"), CODIGO.indexOf("uso() {"));
  const out = {};
  for (const [, nombre, rama] of cuerpo.matchAll(/^ {4}(\w+)\)\n([\s\S]*?);;/gm)) {
    out[nombre] = Object.fromEntries([...rama.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  }
  return out;
})();

test("se instala UNO —finco, la app— y «Los Huecos» sólo se CONOCE para quitar el viejo", () => {
  assert.deepEqual(Object.keys(TABLA).sort(), ["finanzas", "huecos"]);
  assert.equal(TABLA.finanzas.GUION_APP, "ops/app.sh", "«finco» es la app local (SPEC-app-local)");
  assert.equal(TABLA.finanzas.NOMBRE, "finco", "el nombre VISIBLE (pedido del capitán, 2026-12-01)");
  assert.equal(TABLA.finanzas.NOMBRES_VIEJOS, "Finanzas", "el nombre de antes se conoce para quitar su bundle");
  assert.equal(TABLA.finanzas.IDENTIFICADOR, "local.finanzas-control.finanzas", "el identificador NO cambió: el viejo sigue siendo nuestro");
  assert.match(CODIGO, /^ICONOS="finanzas"$/m, "sin nombre se instala sólo «finco»");
  assert.match(CODIGO, /^CONOCIDOS="finanzas huecos"$/m, "y `quitar` sin nombre saca también el viejo");
  // Del viejo sólo queda lo que lo IDENTIFICA: nada con qué construirlo.
  assert.deepEqual(Object.keys(TABLA.huecos).sort(), ["IDENTIFICADOR", "NOMBRE"]);
  assert.notEqual(TABLA.finanzas.IDENTIFICADOR, TABLA.huecos.IDENTIFICADOR, "un identificador no pasa por el otro");
  assert.ok(existsSync(join(RAIZ, "scripts", `${TABLA.finanzas.FUENTE}.mjs`)), "el fuente del icono existe");
});

test("el lanzador delega el encendido en el `abrir` de su app, que ya sabe reusar la instancia viva", () => {
  assert.match(LANZADOR_CODIGO, /"\$RAIZ\/\$GUION_APP" abrir/);
  assert.doesNotMatch(LANZADOR_CODIGO, /--huecos-app|--app\b|onboarding-formulario/,
    "arrancar el receptor por su cuenta esquivaría el reúso y ahí nacen los dos servidores");
});

test("y NO reimplementa «¿ya está viva?»: una segunda definición es la que un día discrepa", () => {
  assert.doesNotMatch(LANZADOR_CODIGO, /lsof/, "quién tiene el puerto lo contesta `estado`");
  assert.doesNotMatch(LANZADOR_CODIGO, /curl|nc /,
    "y no se le pregunta a la RED: cualquier cosa que sirva un 200 contestaría igual");
  assert.match(LANZADOR_CODIGO, /"\$RAIZ\/\$GUION_APP" estado/);
});

test("el instalador tampoco enciende nada: sólo construye el bundle", () => {
  assert.doesNotMatch(INSTALADOR, /" abrir|--huecos-app|--app\b/,
    "instalar el icono no puede levantar el servidor de paso");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// (b) SE DEJA APAGAR — y el icono NO estrena una tercera vía
// ─────────────────────────────────────────────────────────────────────────────────────────

test("el lanzador no mata a nadie: apagar es del botón de la pantalla o del `cerrar` de su guion", () => {
  assert.doesNotMatch(LANZADOR_CODIGO, /\bkill\b(?! -0)/,
    "el único `kill` admitido es `kill -0`, que no mata: pregunta si el hijo sigue vivo");
  assert.doesNotMatch(LANZADOR_CODIGO, /" cerrar/,
    "un icono que apaga con el mismo doble clic con que enciende es un interruptor ciego");
});

test("la cabecera NOMBRA la vía de apagado sin terminal, que es el requisito", () => {
  assert.match(GUION, /\/apagar/, "el botón de la propia pantalla es esa vía");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// (c) SI NO ARRANCA, LO DICE — visible, sin terminal
// ─────────────────────────────────────────────────────────────────────────────────────────

test("hay un aviso VISIBLE (un diálogo del sistema), no un echo que nadie va a leer", () => {
  assert.match(LANZADOR_CODIGO, /osascript/);
  assert.match(LANZADOR_CODIGO, /display dialog/);
});

test("el mensaje viaja como ARGUMENTO de osascript, jamás interpolado en el AppleScript", () => {
  // Interpolarlo rompe el script con la primera comilla de una ruta, y el aviso se pierde
  // justo en el caso que existe para avisar.
  assert.match(LANZADOR_CODIGO, /on run argv/);
  assert.match(LANZADOR_CODIGO, /item 1 of argv/);
  assert.match(LANZADOR_CODIGO, /with title \(item 2 of argv\)/, "el título (el nombre del icono) también");
  assert.match(LANZADOR, /<<'APPLESCRIPT'/, "heredoc CITADO: sin expansión del shell adentro");
});

test("el camino del fallo avisa, y sale ≠ 0", () => {
  const cola = LANZADOR_CODIGO.slice(LANZADOR_CODIGO.lastIndexOf("avisar "));
  assert.match(cola, /No se pudo levantar/);
  assert.match(cola, /exit 1/);
});

test("el aviso lleva el ESTADO además del log: con el puerto de un tercero el log sale vacío", () => {
  const cola = LANZADOR_CODIGO.slice(LANZADOR_CODIGO.lastIndexOf("avisar "));
  assert.match(cola, /\$ESTADO/);
  assert.match(cola, /tail -n/);
  assert.match(cola, /\$LOG/, "y dice dónde está el detalle entero");
});

test("no se espera en vano: si el proceso que lanzamos murió y nadie escucha, se corta", () => {
  assert.match(LANZADOR_CODIGO, /kill -0 "\$HIJO"[\s\S]{0,40}break/,
    "esperar los 15 s completos le hace creer al capitán que todavía está cargando");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// DÓNDE ESCRIBE — el único guion del repo que sale del árbol
// ─────────────────────────────────────────────────────────────────────────────────────────

test("el destino es el Escritorio, y el override es del falsador", () => {
  assert.match(CODIGO, /ESCRITORIO="\$\{FC_ESCRITORIO:-\$HOME\/Desktop\}"/);
  for (const v of ["FC_ESCRITORIO"]) {
    assert.ok(!lineasDeUso(GUION).some((l) => l.includes(v)), `${v} no va en el bloque de Uso`);
  }
});

test("lo único que se borra es el bundle, y sólo si es NUESTRO", () => {
  const borra = [...CODIGO.matchAll(/rm -rf "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(borra)].sort(), ['$APP', '$TMP', '$viejo'],
    "un `rm -rf` sobre cualquier otra cosa es un borrado que nadie pidió");
  // Las dos puertas que pueden pisar algo del capitán consultan `esNuestro` ANTES.
  const funcion = (n) => CODIGO.slice(CODIGO.indexOf(`${n}() {`), CODIGO.indexOf("\n}\n", CODIGO.indexOf(`${n}() {`)));
  const instalar = funcion("puedeInstalar");
  const quitar = funcion("quitarUno");
  for (const [nombre, rama] of [["instalar", instalar], ["quitar", quitar]]) {
    assert.match(rama, /esNuestro "\$APP"/, `${nombre} tiene que comprobar de quién es`);
    assert.match(rama, /NO es este icono[\s\S]*return 1/, `${nombre} se niega ruidosamente si no lo es`);
  }
  assert.ok(quitar.indexOf("esNuestro") < quitar.indexOf("rm -rf"), "se pregunta ANTES de borrar");
  const viejos = funcion("quitarViejos");
  assert.ok(viejos.indexOf('esNuestro "$viejo"') > 0 && viejos.indexOf('esNuestro "$viejo"') < viejos.indexOf("rm -rf"),
    "el bundle del nombre de antes también se pregunta ANTES de borrar");
  // Y con dos iconos, la comprobación de TODOS va antes de construir NINGUNO: negarse a mitad
  // dejaría uno puesto y el otro no.
  const rama = CODIGO.slice(CODIGO.lastIndexOf("  instalar)"));
  assert.ok(rama.indexOf("puedeInstalar") < rama.indexOf("instalarUno"));
});

test("el nombre de antes («Finanzas.app», mismo identificador) se QUITA; uno ajeno con ese nombre no se toca", () => {
  const plist = (id) => `<plist><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>\n`;
  const armar = (id) => {
    const escritorio = mkdtempSync(join(tmpdir(), "icono-esc-"));
    execFileSync("mkdir", ["-p", join(escritorio, "Finanzas.app", "Contents")]);
    writeFileSync(join(escritorio, "Finanzas.app", "Contents", "Info.plist"), plist(id));
    return escritorio;
  };
  const nuestro = armar(TABLA.finanzas.IDENTIFICADOR);
  const r = spawnSync("bash", [RUTA, "quitar", "finanzas"], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_ESCRITORIO: nuestro } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /QUITADO \(nombre de antes\): .*Finanzas\.app/);
  assert.deepEqual(readdirSync(nuestro), [], "el bundle viejo, que es nuestro, se fue");
  const ajeno = armar("com.otro.finanzas");
  const s2 = spawnSync("bash", [RUTA, "quitar", "finanzas"], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_ESCRITORIO: ajeno } });
  assert.equal(s2.status, 0);
  assert.match(s2.stderr, /NO es este icono\. No lo toco\./);
  assert.deepEqual(readdirSync(ajeno), ["Finanzas.app"], "lo que coincide de nombre y no es nuestro sigue ahí");
});

test("`esNuestro` se decide por el IDENTIFICADOR del bundle, no por el nombre de la carpeta", () => {
  const cuerpo = CODIGO.slice(CODIGO.indexOf("esNuestro() {"), CODIGO.indexOf("faltan_herramientas"));
  assert.match(cuerpo, /Contents\/Info\.plist/);
  assert.match(cuerpo, /<string>\$IDENTIFICADOR<\/string>/,
    "ENTERO, entre sus etiquetas: un identificador no puede pasar por otro que lo contenga");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// EL BUNDLE Y EL ICONO
// ─────────────────────────────────────────────────────────────────────────────────────────

test("el bundle es el mínimo: ejecutable, Info.plist e icono, y nada más", () => {
  assert.match(CODIGO, /mkdir -p "\$CONT\/MacOS" "\$CONT\/Resources"/);
  assert.match(CODIGO, /CFBundleExecutable/);
  assert.match(CODIGO, /CFBundleIconFile/);
  assert.doesNotMatch(CODIGO, /automator|Automator|codesign/,
    "sin Automator, sin firmar, sin permisos especiales");
});

test("el icono se GENERA con las herramientas del sistema, desde el fuente versionado", () => {
  assert.match(CODIGO, /node "scripts\/\$FUENTE\.mjs"/, "el fuente es del repo, el de CADA icono");
  assert.match(CODIGO, /\bsips -z/);
  assert.match(CODIGO, /\biconutil -c icns/);
});

test("la lista de tamaños NO se copia en el shell: se le pide a la fuente", () => {
  for (const [nombre] of TAMANOS_ICONSET) {
    assert.ok(!CODIGO.includes(nombre),
      `${nombre} está escrito a mano en el guion; dos listas del mismo hecho se separan`);
  }
  assert.match(CODIGO, /TAMANOS_ICONSET/);
});

test("faltando sips/iconutil/node se DICE, en vez de dejar un bundle a medias", () => {
  assert.match(CODIGO, /for h in sips iconutil;/);
  assert.match(CODIGO, /faltan herramientas del sistema/);
  assert.match(CODIGO, /no encuentro node en el PATH de esta terminal/);
});

// El Finder no hereda el PATH de la terminal (recibo 0304): el lanzador lleva HORNEADO el de la
// instalación, con la carpeta de cada binario que la app llama, y dice si node se fue de ahí.
test("el lanzador hornea el PATH de la instalación y verifica node", () => {
  assert.match(CODIGO, /printf 'PATH=%q\\n' "\$\(path_lanzador\)"/);
  assert.match(CODIGO, /printf 'export PATH\\n'/);
  assert.match(CODIGO, /if \[ ! -x "\$DIR_NODE\/node" \]; then/);
  assert.match(CODIGO, /No encuentro node donde estaba al instalar el icono/);
});

/** Una carpeta de descarte con un solo programa: `nombre`, un guion de `sh` con `cuerpo`. */
function carpetaCon(nombre, cuerpo) {
  const dir = mkdtempSync(join(tmpdir(), `icono-bin-${nombre}-`));
  writeFileSync(join(dir, nombre), `#!/bin/sh\n${cuerpo}\n`);
  chmodSync(join(dir, nombre), 0o755);
  return dir;
}
/** A program's absolute path in the PATH the tests themselves run with. */
function absolutePath(program) {
  return execFileSync("bash", ["-c", 'command -v "$1"', "bash", program], { encoding: "utf8" }).trim();
}
/** A throwaway folder standing in for the system folders: it holds only `dirname`, the one outside program `path_lanzador` runs. */
function systemStandIn() {
  const dir = mkdtempSync(join(tmpdir(), "icono-bin-system-"));
  symlinkSync(absolutePath("dirname"), join(dir, "dirname"));
  return dir;
}
/** The PATH the installer would bake if its terminal had `path`: `path_lanzador` as is, run in bash. */
function pathHorneado(path) {
  const funcion = CODIGO.slice(CODIGO.indexOf("path_lanzador() {"), CODIGO.indexOf("exigir_version() {"));
  // Node looks the program up in the child's PATH, and `path` holds only throwaway folders: bash goes by its absolute path.
  // `--norc`: a top-level `bash -c` whose stdin is a socket (Node's pipes are) reads the system bashrc as if sshd had
  // started it, and nix-darwin's /etc/bashrc then replaces PATH with the system profile's.
  return execFileSync(absolutePath("bash"), ["--norc", "-c", `${funcion}\npath_lanzador`], { encoding: "utf8", env: { PATH: path } });
}
const ESTADO_SINT = JSON.stringify({ BackendState: "Running", Self: { DNSName: `${NOMBRE_SINT}.`, UserID: 1 }, User: { 1: { LoginName: CUENTA_SINT } } });

// «Aparatos» llama a `tailscale` para el QR: sin su carpeta en el PATH horneado (en macOS, /usr/local/bin),
// finco abierto con doble clic no da QR aunque la puerta del hogar esté encendida.
test("el PATH horneado lleva la carpeta de tailscale, y con ese PATH «Aparatos» encuentra el nombre de la Mac", async (t) => {
  const node = carpetaCon("node", "exit 0"), lsof = carpetaCon("lsof", "exit 0"), open = carpetaCon("open", "exit 0");
  const tailscale = carpetaCon("tailscale", `[ "$1 $2" = "status --json" ] || exit 2\nprintf '%s' '${ESTADO_SINT}'`);
  // The terminal's system folders are a stand-in, never the real /usr/bin and /bin: a host's /usr/bin can hold
  // tailscale or claude (a Linux server running Tailscale does), and `command -v` would then bake /usr/bin among
  // the program folders.
  const sistema = systemStandIn();
  t.after(() => { for (const d of [node, lsof, open, tailscale, sistema]) rmSync(d, { recursive: true, force: true }); });
  const SISTEMA = "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin";

  const horneado = pathHorneado(`${node}:${lsof}:${open}:${tailscale}:${sistema}`);
  assert.equal(horneado, `${node}:${lsof}:${open}:${tailscale}:${SISTEMA}`, "each folder once, the system folders after");
  // With no tailscale in the terminal (or a PATH already baked without it), /usr/local/bin still follows: Tailscale puts it there on macOS.
  assert.equal(pathHorneado(`${node}:${lsof}:${open}:${sistema}`), `${node}:${lsof}:${open}:${SISTEMA}`);

  // «Tu semana» runs `claude` through the PATH (§asesor-A9): its folder (such as ~/.local/bin from the native installer) is baked too.
  const claude = carpetaCon("claude", "exit 0");
  t.after(() => rmSync(claude, { recursive: true, force: true }));
  assert.equal(pathHorneado(`${node}:${lsof}:${open}:${claude}:${sistema}`), `${node}:${lsof}:${open}:${claude}:${SISTEMA}`);

  // La app abierta desde el icono corre con ESE PATH. El `tailscale` de descarte va antes que /usr/local/bin,
  // así que el real jamás se invoca.
  const antes = process.env.PATH;
  t.after(() => { process.env.PATH = antes; });
  process.env.PATH = horneado;
  assert.deepEqual(await nombreDeLaTailnet(), { nombre: NOMBRE_SINT, motivo: null });
  // Sin el programa en el PATH: «sin-programa», no un nombre que falta.
  process.env.PATH = `${node}:${lsof}:${open}`;
  assert.deepEqual(await nombreDeLaTailnet(), { nombre: null, motivo: "sin-programa" });
  // El programa está pero no da nombre (Tailscale detenido): «sin-nombre».
  const detenido = carpetaCon("tailscale", "echo 'failed to connect to local tailscaled' >&2; exit 1");
  t.after(() => rmSync(detenido, { recursive: true, force: true }));
  process.env.PATH = `${detenido}`;
  assert.deepEqual(await nombreDeLaTailnet(), { nombre: null, motivo: "sin-nombre" });
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// LOS MONTOS SIGUEN ENMASCARADOS
// ─────────────────────────────────────────────────────────────────────────────────────────

test("el icono abre la forma ENMASCARADA: ni --montos en el proceso ni montos=1 en la URL", () => {
  assert.doesNotMatch(LANZADOR_CODIGO, /montos/,
    "revelar montos exige que el capitán lo pida con la palabra; un doble clic no la dice");
  assert.doesNotMatch(CODIGO, /montos/);
});
