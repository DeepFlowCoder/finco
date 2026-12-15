// FIC-38 · actualizar-en-app (la ventana de finco ofrece instalar una versión aprobada y volver a la
// anterior con el motor de `ops/version.sh`). De punta a punta con DOS carpetas sintéticas: la FUENTE
// (donde se desarrolla y se etiqueta) y la CARPETA DE USO (clon fijo en una versión, su `origin` es la
// fuente por ruta local). Aquí corren de verdad `scripts/version-ofertas.mjs` (lo que lanza la ventana),
// la pantalla «Novedades», el cuerpo del `cambiar` de finco.app y el motor `ops/version.sh`.
// Lo que sólo existe en una Mac (los diálogos y el apagado de la ventana) lo mide
// `tests/herramientas/falsar-ventana-mac.sh`.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

// Raíz de candados PROPIA de este archivo: el motor y sus nietos la heredan por entorno.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "of-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
import { openLedger, migrate } from "./ledger.mjs";
import { buscarOferta, guardarOferta, leerOferta, ARCHIVO_OFERTA } from "./version-ofertas.mjs";
import { novedades as actoNovedades } from "./acciones/novedades.mjs";
import { paginaNovedades } from "./app-local/pantallas/novedades.mjs";
import { manejar, RUTAS_CONOCIDAS } from "./app-local/app.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const ROOT = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const GIT = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
const ENV_GIT = { GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "f@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "f@example.invalid" };
const git = (cwd, ...args) => execFileSync(GIT, ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgSign=false", ...args],
  { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...ENV_GIT } }).trim();
const escribir = (p, s) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); assert.deepEqual(readFileSync(p), Buffer.from(s)); };
const ejecutable = (p, s) => { escribir(p, s); chmodSync(p, 0o755); };
const temporal = (p) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const recibo = (n, novedad) => `---\nreceipt: ${n}\nclauses: [SPEC-app-local§versiones]\ncode_sha: abcdefa\nverifier: code\n${novedad ? `novedad: ${novedad}\n` : ""}---\n## green\n\`test => PASS\`\n`;

function commit(raiz) { git(raiz, "add", "-A", "--", "."); git(raiz, "commit", "-qm", "fixture"); }
function cortar(raiz, version, { novedad, n, anotada = true, estropear = false } = {}) {
  escribir(join(raiz, `receipts/${n}-fixture.md`), recibo(n, novedad));
  commit(raiz);
  const r = spawnSync(process.execPath, ["scripts/version.mjs", "notas", version, "--escribir", "--fecha", "2026-11-19"], { cwd: raiz, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  if (estropear) writeFileSync(join(raiz, "releases", `${version}.md`), `${readFileSync(join(raiz, "releases", `${version}.md`), "utf8")}\nTexto añadido a mano.\n`);
  commit(raiz);
  if (anotada) git(raiz, "tag", "-a", version, "-m", "fixture"); else git(raiz, "tag", version);
  return git(raiz, "rev-parse", "HEAD");
}

// LA PLANTILLA, una vez: fuente con v1.0 y una carpeta de uso clonada de ella, fija en v1.0 y con su
// libro migrado y su registro de versión. Cada prueba recibe copias y apunta su `origin` a SU fuente.
function construirPlantilla() {
  const fuente = temporal("of-fuente-");
  for (const sub of ["scripts", "db/migrations"]) cpSync(join(ROOT, sub), join(fuente, sub), { recursive: true });
  escribir(join(fuente, "ops/version.sh"), readFileSync(join(ROOT, "ops/version.sh")));
  escribir(join(fuente, "ops/instalar-icono.sh"), readFileSync(join(ROOT, "ops/instalar-icono.sh")));
  escribir(join(fuente, ".gitignore"), "data/\n.harness/\n");
  // Las comprobaciones de la versión que se instala: registradoras que se pueden hacer fallar.
  const paso = (nombre) => `import { appendFileSync, readFileSync, existsSync } from 'node:fs';
    appendFileSync('.harness/orden', '${nombre}\\n');
    if ((existsSync('.harness/fallo') ? readFileSync('.harness/fallo', 'utf8') : '') === '${nombre}') { console.error('canario-privado-no-debe-salir'); process.exit(1); }
  `;
  escribir(join(fuente, "scripts/tandas.mjs"), "console.log('scripts/fixture.test.mjs');\n");
  escribir(join(fuente, "scripts/fixture.test.mjs"), paso("rapidas"));
  escribir(join(fuente, "scripts/regresion-estados.mjs"), paso("lectores"));
  escribir(join(fuente, "scripts/self-audit.mjs"), paso("auditoria"));
  git(fuente, "init", "-q", "-b", "main");
  commit(fuente);
  const v1 = cortar(fuente, "v1.0", { n: "0001", novedad: "Puedes ver tus cuentas en una sola pantalla" });
  const uso = temporal("of-uso-");
  rmSync(uso, { recursive: true });
  git(tmpdir(), "clone", "-q", fuente, uso);
  git(uso, "checkout", "-q", "--detach", v1);
  const datos = join(uso, "data");
  const libro = join(datos, "base_datos/ledger.sqlite");
  mkdirSync(dirname(libro), { recursive: true });
  const db = openLedger(libro); migrate(db, join(uso, "db/migrations")); db.close();
  escribir(join(datos, "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { commit: v1, version: "v1.0" },
    anterior: null, servicios: [], instalada_en: "2026-11-19T18:00:00.000Z" }));
  mkdirSync(join(uso, ".harness"));
  return { fuente, uso, v1, guiones: hornearGuiones(uso) };
}
// `ofertas` y `cambiar` tal como los hornea `ops/instalar-icono.sh` en finco.app (cabecera incluida): se
// corre el instalador de verdad, con el compilador y las herramientas de imagen de mentira, y se toman del
// bundle. Una sola vez; cada prueba les cambia sólo la raíz, que apunta a la plantilla.
function hornearGuiones(uso) {
  const bin = temporal("of-bin-"), escritorio = temporal("of-escritorio-");
  const guion = (n, c) => ejecutable(join(bin, n), `#!/bin/sh\n${c}\n`);
  guion("sips", 'while [ $# -gt 0 ]; do [ "$1" = --out ] && out="$2"; shift; done; : > "$out"');
  guion("iconutil", 'while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; : > "$out"');
  guion("swiftc", `while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; printf '#!/bin/sh\\n' > "$out"`);
  const r = spawnSync("bash", [join(uso, "ops/instalar-icono.sh")], { cwd: uso, encoding: "utf8", timeout: 180000,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_ESCRITORIO: escritorio, FC_DATOS: join(uso, "data") } });
  assert.equal(r.status, 0, r.stderr);
  const dir = join(escritorio, "finco.app", "Contents", "MacOS");
  const guiones = { cambiar: readFileSync(join(dir, "cambiar"), "utf8"), ofertas: readFileSync(join(dir, "ofertas"), "utf8") };
  rmSync(bin, { recursive: true, force: true }); rmSync(escritorio, { recursive: true, force: true });
  return guiones;
}
const PLANTILLA = construirPlantilla();
after(() => { rmSync(PLANTILLA.fuente, { recursive: true, force: true }); rmSync(PLANTILLA.uso, { recursive: true, force: true }); });

function carpetas(t) {
  const fuente = temporal("of-f-"), uso = temporal("of-u-");
  t.after(() => { rmSync(fuente, { recursive: true, force: true }); rmSync(uso, { recursive: true, force: true }); });
  cpSync(PLANTILLA.fuente, fuente, { recursive: true });
  cpSync(PLANTILLA.uso, uso, { recursive: true });
  git(uso, "remote", "set-url", "origin", fuente);
  const bin = join(uso, ".harness", "bin");
  // El host está simulado: ni servicios de la Mac ni la app local abierta.
  ejecutable(join(bin, "lsof"), "#!/bin/sh\nexit 1\n");
  ejecutable(join(bin, "launchctl"), "#!/bin/sh\nexit 113\n");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: join(uso, ".harness", "home"), FC_HARNESS: join(uso, ".harness"),
    FC_LAUNCHAGENTS: join(uso, ".harness", "agentes"), FC_REGISTRO_ESCRITURA: join(uso, "data", "invocaciones-escritura.log"), NODE_NO_WARNINGS: "1", TZ: "America/Mexico_City" };
  delete env.FC_CANDADOS_ESCRITURA;
  const estado = () => JSON.parse(readFileSync(join(uso, "data", "version-instalada.json"), "utf8"));
  // Los guiones horneados de finco.app, apuntando a ESTA copia de la carpeta de uso.
  const hornear = (nombre) => {
    const ruta = join(uso, ".harness", nombre);
    const crudo = PLANTILLA.guiones[nombre];
    assert.match(crudo, /^RAIZ=.*$/m);
    // El host está simulado: los lsof y launchctl de mentira van antes que los del sistema.
    escribir(ruta, crudo.replace(/^RAIZ=.*$/m, `RAIZ='${uso}'`).replace(/^PATH=(.*)$/m, (_, v) => `PATH='${bin}':${v}`));
    return ruta;
  };
  const cambiar = hornear("cambiar"), ofertas = hornear("ofertas");
  return {
    fuente, uso, estado,
    cortar: (...a) => cortar(fuente, ...a),
    ofertas: () => spawnSync("sh", [ofertas], { cwd: tmpdir(), encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" }, timeout: 120000 }),
    cambiar: (args, input = "") => spawnSync("sh", [cambiar, ...args], { cwd: tmpdir(), env, input, encoding: "utf8", timeout: 120000 }),
    cabeza: () => git(uso, "rev-parse", "HEAD"),
    orden: () => (existsSync(join(uso, ".harness", "orden")) ? readFileSync(join(uso, ".harness", "orden"), "utf8") : ""),
    falla: (nombre) => escribir(join(uso, ".harness", "fallo"), nombre),
  };
}
const leerSalida = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
const html = (x) => (typeof x === "string" ? x : x.cuerpo);

test("la ventana lee la fuente local: Novedades dice «v1.1 está lista», muestra sus notas y ofrece «Instalar»", (t) => {
  const f = carpetas(t);
  f.cortar("v1.1", { n: "0002", novedad: "Tu registro dice qué falta para cada cuenta" });
  const antes = f.cabeza();
  const salida = leerSalida(f.ofertas());
  assert.deepEqual(salida, { estado: "lista", version: "v1.1", actual: "v1.0", puede_volver: false });
  // Leer no instala ni mueve nada: el motor exige la carpeta limpia y en su versión.
  assert.equal(f.cabeza(), antes);
  assert.equal(git(f.uso, "status", "--porcelain"), "");
  const pagina = html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: true }) }));
  assert.match(pagina, /v1\.1 está lista/);
  assert.match(pagina, /Tu registro dice qué falta para cada cuenta/);
  assert.match(pagina, /href="finco-ventana:instalar\?v=v1\.1">Instalar v1\.1</);
  assert.doesNotMatch(pagina, /Volver a la versión anterior/, "con una sola versión no hay a cuál volver");
  // La puerta del hogar (conOferta: false) jamás ofrece instalar ni volver.
  const hogar = html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: false }) }));
  assert.doesNotMatch(hogar, /finco-ventana|Instalar|está lista/);
});

test("nunca abre red: una fuente que no es una carpeta local se dice y no se lee", (t) => {
  for (const url of ["https://example.invalid/finco.git", "ssh://git@example.invalid/finco.git", "git@example.invalid:finco.git", "git://example.invalid/finco.git"]) {
    const f = carpetas(t);
    git(f.uso, "remote", "set-url", "origin", url);
    const o = buscarOferta({ codigo: f.uso });
    assert.equal(o.estado, "fuente-no-local", url);
    assert.equal(o.version, undefined);
    guardarOferta(f.uso, o);
    const pagina = html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: true }) }));
    assert.match(pagina, /no es una carpeta de esta Mac/);
    // El comando no se dice acá (lenguaje claro): la página manda al bloque plegado de «Tu registro», donde sí vive.
    assert.match(pagina, /href="[^"]*#mantenimiento">Tu registro</, "deja el camino de la terminal");
    assert.doesNotMatch(pagina, /sh ops\/version\.sh/);
    assert.doesNotMatch(pagina, /Instalar v/);
  }
});

test("una `origin` reescrita hacia la red por la configuración de Git no se alcanza: sólo hay protocolo de archivo", (t) => {
  const f = carpetas(t);
  git(f.uso, "config", `url.https://example.invalid/.insteadOf`, f.fuente);
  assert.equal(buscarOferta({ codigo: f.uso }).estado, "fuente-no-local");
});

test("sólo se ofrecen etiquetas anotadas, en la rama principal de la fuente y con notas que pasan `auditar`", (t) => {
  const f = carpetas(t);
  f.cortar("v1.1", { n: "0002", novedad: "Tu registro dice qué falta para cada cuenta" });
  f.cortar("v1.2", { n: "0003", novedad: "Tu gasto agrupa mejor lo del mes", estropear: true });
  const c3 = f.cortar("v1.3", { n: "0004", novedad: "Tu plan dice cuánto falta para saldar" });
  // Una etiqueta anotada de otra rama: sus notas son buenas pero no está en `main`.
  git(f.fuente, "checkout", "-q", "-b", "otra");
  f.cortar("v1.4", { n: "0005", novedad: "Tu semana te dice qué hacer hoy" });
  git(f.fuente, "checkout", "-q", "main");
  // `notas` exige la anterior anotada: se aligera la etiqueta después de cortar las demás.
  git(f.fuente, "tag", "-d", "v1.3"); git(f.fuente, "tag", "v1.3", c3);
  const o = buscarOferta({ codigo: f.uso });
  assert.equal(o.estado, "lista");
  assert.equal(o.version, "v1.1", "la única que cumple las tres condiciones");
  const motivos = Object.fromEntries(o.omitidas.map((x) => [x.version, x.motivo]));
  assert.deepEqual(motivos, { "v1.4": "fuera-de-main", "v1.3": "no-anotada", "v1.2": "notas-no-pasan-auditoria" });
  guardarOferta(f.uso, o);
  const pagina = html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: true }) }));
  assert.match(pagina, /v1\.4, v1\.3, v1\.2 no se ofrecen/);
  assert.equal(git(f.uso, "worktree", "list").split("\n").length, 1, "el árbol temporal de la auditoría se retira");
});

test("sin versión nueva la página dice «Ya tienes vX»; una oferta de otra versión instalada no se muestra", (t) => {
  const f = carpetas(t);
  const sola = leerSalida(f.ofertas());
  assert.equal(sola.estado, "al-dia");
  assert.match(html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: true }) })), /Ya tienes <b>v1\.0<\/b>/);
  // El registro cambió por otro camino (la terminal): la oferta guardada ya no corresponde.
  const e = f.estado(); e.actual.commit = "a".repeat(40);
  escribir(join(f.uso, "data/version-instalada.json"), JSON.stringify(e));
  assert.equal(leerOferta(f.uso), null);
  // Un archivo manipulado no se dibuja: se rechaza por forma.
  const hoy = buscarOferta({ codigo: f.uso, ahora: new Date("2026-12-04T12:00:00Z") });
  assert.equal(hoy.estado, "al-dia");
  const falso = { ...hoy, actual: { version: "v1.0", commit: e.actual.commit }, estado: "lista", version: "v9.9", commit: "b".repeat(40), notas: "no son notas" };
  escribir(join(f.uso, "data", ARCHIVO_OFERTA), JSON.stringify(falso));
  assert.equal(leerOferta(f.uso), null);
});

test("de punta a punta: la oferta, instalar, una comprobación que falla no instala, y volver", (t) => {
  const f = carpetas(t);
  const v2 = f.cortar("v1.1", { n: "0002", novedad: "Tu registro dice qué falta para cada cuenta" });
  assert.equal(leerSalida(f.ofertas()).version, "v1.1");

  // Una comprobación falla: queda la versión anterior y el motor lo dice por categoría, sin filtrar su salida.
  f.falla("rapidas");
  const roja = f.cambiar(["instalar", "v1.1"]);
  assert.equal(roja.status, 1);
  assert.match(roja.stderr, /version: \[version-pruebas-rojas\]/);
  assert.doesNotMatch(roja.stdout + roja.stderr, /canario-privado/);
  assert.equal(f.cabeza(), PLANTILLA.v1);
  assert.equal(f.estado().actual.version, "v1.0");
  assert.equal(git(f.uso, "status", "--porcelain"), "");
  rmSync(join(f.uso, ".harness", "fallo"));

  // Instalar: el mismo motor, con el código nuevo comprobado en este orden.
  const ok = f.cambiar(["instalar", "v1.1"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(f.cabeza(), v2);
  assert.equal(f.estado().actual.version, "v1.1");
  assert.equal(f.estado().anterior.version, "v1.0");
  assert.equal(f.orden(), "rapidas\nrapidas\nlectores\nauditoria\n", "la roja corta en la primera comprobación; la buena corre las tres en orden");

  // La ventana relee la fuente tras instalar: «Ya tienes v1.1», y ahora hay a cuál volver.
  assert.deepEqual(leerSalida(f.ofertas()), { estado: "al-dia", version: null, actual: "v1.1", puede_volver: true });
  const pagina = html(paginaNovedades({ novedades: actoNovedades.ver({ raiz: f.uso, codigo: f.uso, conOferta: true }) }));
  assert.match(pagina, /Ya tienes <b>v1\.1<\/b>/);
  assert.match(pagina, /href="finco-ventana:volver">Volver a la versión anterior</);

  // Volver pide la confirmación de hoy: un «no» no cambia nada; un «sí» vuelve y conserva los datos.
  const cancelado = f.cambiar(["volver"], "no\n");
  assert.equal(cancelado.status, 1);
  assert.match(cancelado.stderr, /\[version-cancelada\]/);
  assert.match(cancelado.stdout, /¿Volver a la versión anterior\? Escribe sí:/);
  assert.equal(f.cabeza(), v2);
  const vuelto = f.cambiar(["volver"], "sí\n");
  assert.equal(vuelto.status, 0, vuelto.stderr);
  assert.equal(f.cabeza(), PLANTILLA.v1);
  assert.equal(f.estado().actual.version, "v1.0");
});

test("`cambiar` es el motor y nada más: sin banderas, sin otra acción, sin una versión que no parece una", (t) => {
  const f = carpetas(t);
  for (const args of [[], ["desinstalar"], ["instalar"], ["instalar", "main"], ["instalar", "--force"], ["volver", "v1.0"], ["estado"]]) {
    const r = f.cambiar(args);
    assert.equal(r.status, 2, args.join(" "));
  }
  assert.equal(f.cabeza(), PLANTILLA.v1);
});

// ── ninguna ruta HTTP instala ni vuelve ─────────────────────────────────────────────────────
const RUTAS_DE_CAMBIO = ["/instalar", "/volver", "/version/instalar", "/version/volver", "/novedades/instalar", "/novedades/volver",
  "/novedades/buscar", "/actualizar", "/api/instalar", "/instalar/v1.1", "/ops/version"];

test("la app local niega con 404 o 405 cualquier ruta de instalar o volver, con cualquier método, y no cambia nada", async (t) => {
  const f = carpetas(t);
  f.cortar("v1.1", { n: "0002", novedad: "Tu registro dice qué falta para cada cuenta" });
  leerSalida(f.ofertas());
  const estadoAntes = readFileSync(join(f.uso, "data/version-instalada.json"), "utf8");
  const ctx = { raiz: f.uso, rutas: {}, via: "app-local", apagar() {} };
  for (const ruta of RUTAS_DE_CAMBIO) {
    assert.equal(RUTAS_CONOCIDAS.includes(ruta), false, `${ruta} no es una ruta de la app`);
    for (const metodo of ["GET", "POST", "PUT", "DELETE"]) {
      const r = await manejar({ metodo, ruta, cuerpo: { version: "v1.1", confirmar: "sí" }, consulta: { version: "v1.1" }, ctx });
      assert.equal(r.codigo, 404, `${metodo} ${ruta}`);
    }
  }
  // La propia página de Novedades acepta sólo GET: un POST a ella no instala.
  for (const metodo of ["POST", "PUT", "DELETE"]) assert.equal((await manejar({ metodo, ruta: "/novedades", cuerpo: { version: "v1.1" }, ctx })).codigo, 405);
  assert.equal(f.cabeza(), PLANTILLA.v1);
  assert.equal(readFileSync(join(f.uso, "data/version-instalada.json"), "utf8"), estadoAntes);
});

test("la puerta del hogar niega esas rutas al capitán mismo, antes de despachar", async (t) => {
  const raiz = temporal("of-hogar-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  const ahora = new Date("2026-10-06T18:00:00Z");
  let despachos = 0;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: CUENTA_SINT }), reloj: () => ahora, version() {},
    despachar: () => { despachos++; return { codigo: 200, cuerpo: "despachado" }; } });
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": CUENTA_SINT, "x-forwarded-for": "100.64.0.2" };
  abrirEnrolamiento(config.dir, "titular", "CODIGO-SINTETICO", ahora);
  const entrada = await manejador({ metodo: "POST", ruta: "/entrar", remoto: "127.0.0.1", cabeceras, cuerpo: { codigo: "CODIGO-SINTETICO" } });
  assert.equal(entrada.codigo, 303);
  cabeceras.cookie = entrada.cabeceras["set-cookie"].split(";")[0];
  // Control positivo: con la misma sesión, una ruta del catálogo sí llega al despachador.
  assert.equal((await manejador({ metodo: "GET", ruta: "/novedades", remoto: "127.0.0.1", cabeceras })).codigo, 200);
  assert.equal(despachos, 1);
  for (const ruta of RUTAS_DE_CAMBIO) {
    for (const metodo of ["GET", "POST"]) {
      const r = await manejador({ metodo, ruta, remoto: "127.0.0.1", cabeceras, cuerpo: { version: "v1.1" } });
      assert.equal(r.codigo, 403, `${metodo} ${ruta}`);
      assert.equal(r.motivo, "ruta-sin-clase");
    }
  }
  assert.equal(despachos, 1, "ninguna llegó a la app");
});
