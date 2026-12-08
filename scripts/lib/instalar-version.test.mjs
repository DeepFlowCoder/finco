import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, statSync, realpathSync, symlinkSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

// Raíz de candados PROPIA de este archivo (recibo 0404): el instalador y sus nietos la
// heredan por entorno; la raíz real /tmp/finco-candados-<uid> queda intocable.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "v3-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
import { openLedger, migrate, abrirLedgerLectura } from "./ledger.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
import { tomarCandados, inventarioDeCandados, claveDeRecurso, retirarCandadoHuerfano } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { restaurarParaVersion } from "./version-restaurar.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REAL_GIT = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
const escribir = (p, s) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); assert.deepEqual(readFileSync(p), Buffer.from(s)); };
const ejecutable = (p, s) => { escribir(p, s); chmodSync(p, 0o755); assert.equal(statSync(p).mode & 0o777, 0o755); };
function git(raiz, ...args) {
  return execFileSync(REAL_GIT, ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgSign=false", ...args], {
    cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env,
      GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
  }).trim();
}
function commit(raiz) { git(raiz, "add", "--", ".gitignore", "ops", "scripts", "db", "receipts", "releases"); git(raiz, "commit", "-qm", "fixture"); assert.equal(git(raiz, "status", "--porcelain"), ""); }
function cortar(raiz, version) {
  const r = spawnSync(process.execPath, ["scripts/version.mjs", "notas", version, "--escribir", "--fecha", "2026-11-19"], { cwd: raiz, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(readFileSync(join(raiz, "releases", `${version}.md`), "utf8").includes(`version: ${version}`));
  commit(raiz);
  git(raiz, "tag", "-a", version, "-m", "fixture");
  assert.equal(git(raiz, "cat-file", "-t", `refs/tags/${version}`), "tag");
}
// LA PLANTILLA: el repositorio de la fixture (dos versiones, ledger migrado, stubs de host) se
// arma UNA vez por archivo. Antes cada prueba repetía los commits de la fixture, que cada uno
// hacía `git add` sobre scripts/ (12 MB). Cada prueba recibe una COPIA y sólo muta esa copia;
// ninguna aserción cambia.
function construirPlantilla() {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "fc-instalar-plantilla-")));
  for (const sub of ["scripts", "db/migrations"]) { cpSync(join(ROOT, sub), join(raiz, sub), { recursive: true }); assert.ok(existsSync(join(raiz, sub))); }
  escribir(join(raiz, "ops/version.sh"), readFileSync(join(ROOT, "ops/version.sh")));
  escribir(join(raiz, ".gitignore"), "data/\n.harness/\n");
  const h = join(raiz, ".harness");
  mkdirSync(h);
  assert.ok(existsSync(h));
  const stubPaso = (nombre) => `import { appendFileSync, readFileSync, existsSync } from 'node:fs';
    appendFileSync('.harness/orden', '${nombre}\\n');
    const fallo = existsSync('.harness/fallo') ? readFileSync('.harness/fallo', 'utf8') : '';
    if (fallo === '${nombre}') { console.error('canario-privado-no-debe-salir'); process.exit(1); }
  `;
  escribir(join(raiz, "scripts/tandas.mjs"), "console.log('scripts/fixture.test.mjs');\n");
  escribir(join(raiz, "scripts/fixture.test.mjs"), stubPaso("rapidas"));
  escribir(join(raiz, "scripts/regresion-estados.mjs"), stubPaso("lectores"));
  escribir(join(raiz, "scripts/self-audit.mjs"), stubPaso("auditoria") + `
    if (fallo === 'mutacion') {
      const { openLedger } = await import('./lib/ledger.mjs');
      const db = openLedger('data/base_datos/ledger.sqlite');
      db.prepare('INSERT INTO _migraciones VALUES (?, ?)').run('9999_futuro.sql', 'sintetico'); db.close(); process.exit(1);
    }
  `);
  escribir(join(raiz, "receipts/0001-fixture.md"), "---\nreceipt: 0001\nclauses: [SPEC-app-local§versiones]\ncode_sha: abcdefa\nverifier: code\n---\n## green\n`test => PASS`\n");
  mkdirSync(join(raiz, "releases"));
  assert.ok(existsSync(join(raiz, "releases")));
  git(raiz, "init", "-q", "-b", "main");
  commit(raiz);
  cortar(raiz, "v1.0");
  const v1 = git(raiz, "rev-parse", "HEAD");
  escribir(join(raiz, "db/migrations/9999_futuro.sql"), "-- migración sintética\n");
  escribir(join(raiz, "receipts/0002-fixture.md"), readFileSync(join(raiz, "receipts/0001-fixture.md"), "utf8").replace("0001", "0002"));
  commit(raiz);
  cortar(raiz, "v1.1");
  const v2 = git(raiz, "rev-parse", "HEAD");
  git(raiz, "checkout", "--detach", v1);
  assert.equal(git(raiz, "rev-parse", "HEAD"), v1);
  const datos = join(raiz, "data"), libro = join(datos, "base_datos/ledger.sqlite");
  mkdirSync(dirname(libro), { recursive: true });
  const db = openLedger(libro); migrate(db, join(raiz, "db/migrations")); db.close();
  assert.ok(existsSync(libro));
  const bin = join(h, "bin");
  // TODO comando con efectos de host está simulado, también las credenciales.
  for (const n of ["security", "op", "tailscale"]) ejecutable(join(bin, n), "#!/bin/sh\necho forbidden-host-command >&2\nexit 99\n");
  ejecutable(join(bin, "lsof"), "#!/bin/sh\nif [ -e \"$FC_HARNESS/app\" ]; then echo fixture; exit 0; fi\nexit 1\n");
  // Sustituto de git, en sh a propósito: la instalación y su auditoría llaman a git decenas de
  // veces, y medido en un equipo cargado un proceso de node por llamada tardaba 0.4–1.7 s (la
  // auditoría de notas sola, 15 s). Misma lógica que antes: sólo su propio árbol, sin red,
  // `checkout` anotado y `git-falla` una sola vez.
  ejecutable(join(bin, "git"), `#!/bin/sh
h="$FC_HARNESS"
[ "$(pwd -P)" = "$(cd "$h/.." && pwd -P)" ] || exit 99
case "$1" in
  fetch|pull|push) exit 99 ;;
  checkout)
    echo checkout >> "$h/orden"
    if [ -e "$h/git-falla" ]; then rm -f "$h/git-falla"; exit 1; fi ;;
esac
exec ${JSON.stringify(REAL_GIT)} -c core.hooksPath=/dev/null "$@"
`);
  ejecutable(join(bin, "launchctl"), `#!${process.execPath}
    const fs = require('node:fs'), path = require('node:path');
    const [op, target, plist] = process.argv.slice(2).filter(a => a !== '-k'), h = process.env.FC_HARNESS;
    const name = op === 'bootstrap' ? path.basename(plist, '.plist').split('.').at(-1) : target.split('.').at(-1);
    const marker = h + '/cargado-' + name;
    if (op === 'print') { if (!fs.existsSync(marker)) process.exit(113); console.log('state = running'); process.exit(0); }
    fs.appendFileSync(h + '/orden', op + ':' + name + '\\n');
    if (fs.existsSync(h + '/launch-falla') && op !== 'bootout') { fs.unlinkSync(h + '/launch-falla'); process.exit(1); }
    if (op === 'bootout') { fs.unlinkSync(marker); if (fs.existsSync(marker)) process.exit(1); }
    else if (op === 'bootstrap') { fs.writeFileSync(marker, 'cargado'); if (fs.readFileSync(marker, 'utf8') !== 'cargado') process.exit(1); }
    else if (op !== 'kickstart') process.exit(99);
  `);
  return { raiz, v1, v2 };
}
const PLANTILLA = construirPlantilla();
after(() => rmSync(PLANTILLA.raiz, { recursive: true, force: true }));
function hogar(t) {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "fc-instalar-")));
  t.after(() => { rmSync(raiz, { recursive: true, force: true }); assert.equal(existsSync(raiz), false); });
  cpSync(PLANTILLA.raiz, raiz, { recursive: true });
  const { v1, v2 } = PLANTILLA;
  const h = join(raiz, ".harness"), bin = join(h, "bin");
  const datos = join(raiz, "data"), libro = join(datos, "base_datos/ledger.sqlite");
  assert.ok(existsSync(join(bin, "git")) && existsSync(libro));
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: join(h, "home"), FC_HARNESS: h,
    FC_LAUNCHAGENTS: join(h, "agentes"), FC_REGISTRO_ESCRITURA: join(datos, "invocaciones-escritura.log"), NODE_NO_WARNINGS: "1", TZ: "America/Mexico_City" };
  delete env.FC_CANDADOS_ESCRITURA;
  const cli = (...args) => spawnSync("sh", [join(raiz, "ops/version.sh"), ...args], { cwd: raiz, env, input: "sí\nsí\n", encoding: "utf8", timeout: 30000 });
  const correr = (args, input) => spawnSync("sh", [join(raiz, "ops/version.sh"), ...args], { cwd: raiz, env, input, encoding: "utf8", timeout: 30000 });
  const servicio = (s, otra = false) => {
    escribir(join(h, `cargado-${s}`), "cargado");
    escribir(join(env.FC_LAUNCHAGENTS, `com.finanzas-control.${s}.plist`), `<string>${otra ? '/otro' : raiz}/scripts/fixture.sh</string>`);
  };
  const estado = () => JSON.parse(readFileSync(join(datos, "version-instalada.json"), "utf8"));
  const orden = () => existsSync(join(h, "orden")) ? readFileSync(join(h, "orden"), "utf8") : "";
  return { raiz, datos, libro, h, v1, v2, cli, correr, servicio, estado, orden };
}
function ok(r) { assert.equal(r.status, 0, r.stderr); return r.stdout; }
function esquema(libro) { const db = abrirLedgerLectura(libro); try { return db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all(); } finally { db.close(); } }

test("V3: instalar valida en orden, reinicia sólo los servicios propios y registra; estado detecta deriva", (t) => {
  const f = hogar(t);
  assert.match(ok(f.cli("estado")), /Sin versión/);
  f.servicio("tablero"); f.servicio("avisos");
  ok(f.cli("instalar", "v1.1"));
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v2);
  assert.equal(f.estado().actual.version, "v1.1");
  assert.equal(f.estado().anterior.commit, f.v1);
  verificarPunto({ raizDatos: f.datos, id: f.estado().anterior.punto });
  assert.match(f.orden(), /checkout\nrapidas\nlectores\nauditoria\nkickstart:tablero\nkickstart:avisos/);
  assert.doesNotMatch(f.orden(), /hogar|bootstrap/);
  assert.equal(statSync(join(f.datos, "version-instalada.json")).mode & 0o777, 0o600);
  assert.match(ok(f.cli("estado")), /checkout coincide/);
  const e = f.estado(); e.instalada_en = "2026-11-19T01:30:00Z";
  escribir(join(f.datos, "version-instalada.json"), JSON.stringify(e));
  assert.match(ok(f.cli("estado")), /instalada 2026-11-18 19:30/);
  assert.match(f.cli("instalar", "v1.1").stderr, /version-ya-instalada/);
  git(f.raiz, "checkout", "--detach", f.v1);
  assert.equal(f.cli("estado").status, 1);
  assert.match(f.cli("instalar", "v1.1").stderr, /version-checkout-difiere/);
});

test("V3: volver sin migración preserva cambios; requiere un sí y no reinicia si se cancela", (t) => {
  const f = hogar(t);
  ok(f.cli("instalar", "v1.1"));
  escribir(join(f.datos, "presupuesto.json"), "cambio-posterior-sintetico");
  const antes = f.orden();
  assert.match(f.correr(["volver"], "no\n").stderr, /version-cancelada/);
  assert.equal(f.orden(), antes);
  assert.match(ok(f.correr(["volver"], "si\n")), /conserva los datos/);
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
  assert.equal(readFileSync(join(f.datos, "presupuesto.json"), "utf8"), "cambio-posterior-sintetico");
  assert.equal(f.estado().anterior, null);
  assert.match(f.cli("volver").stderr, /version-sin-anterior/);
});

test("V3: volver con migración exige dos sí, restaura WAL/JSON/ausencias y conserva exclusiones", (t) => {
  const f = hogar(t);
  escribir(join(f.datos, "presupuesto.json"), "antes-sintetico");
  f.servicio("tablero");
  ok(f.cli("instalar", "v1.1"));
  const anterior = esquema(f.libro);
  const db = openLedger(f.libro);
  db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("9999_futuro.sql", "sintetico"); db.close();
  escribir(join(f.datos, "presupuesto.json"), "despues-sintetico");
  escribir(join(f.datos, "etiquetas.json"), "nuevo-sintetico");
  const historial = ['titular', 'pareja', 'titular'].map((quien, i) => JSON.stringify({ escrito: true, exit: i === 2 ? 1 : 0, quien })).join("\n") + "\n";
  escribir(join(f.datos, "invocaciones-escritura.log"), historial);
  for (const p of ["comentarios.jsonl", "tablero/sesiones.json", "hogar/sesiones.json", "estados_cuenta/fixture.pdf"]) escribir(join(f.datos, p), "se-conserva-sintetico");
  const negado = f.correr(["volver"], "sí\nno\n");
  assert.match(negado.stderr, /version-cancelada/);
  assert.match(negado.stdout, /3 cambios registrados: 2 tuyos, 1 de otra persona/);
  assert.notDeepEqual(esquema(f.libro), anterior);
  ok(f.cli("volver"));
  assert.deepEqual(esquema(f.libro), anterior);
  assert.equal(readFileSync(join(f.datos, "presupuesto.json"), "utf8"), "antes-sintetico");
  assert.equal(existsSync(join(f.datos, "etiquetas.json")), false);
  assert.equal(readFileSync(join(f.datos, "invocaciones-escritura.log"), "utf8"), historial);
  for (const p of ["comentarios.jsonl", "tablero/sesiones.json", "hogar/sesiones.json", "estados_cuenta/fixture.pdf"]) assert.equal(readFileSync(join(f.datos, p), "utf8"), "se-conserva-sintetico");
  assert.match(f.orden(), /bootout:tablero\ncheckout\nrapidas\nlectores\nauditoria\nbootstrap:tablero/);
});

for (const fallo of ["rapidas", "lectores", "auditoria", "mutacion"]) test(`V3: ${fallo} rojo recupera código/datos sin filtrar el error del hijo`, (t) => {
  const f = hogar(t);
  f.servicio("tablero");
  const antes = esquema(f.libro);
  escribir(join(f.h, "fallo"), fallo);
  const r = f.cli("instalar", "v1.1");
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout + r.stderr, /canario-privado/);
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
  assert.equal(existsSync(join(f.datos, "version-instalada.json")), false);
  assert.deepEqual(esquema(f.libro), antes);
  assert.match(f.orden(), /bootstrap:tablero/);
});

test("V3: fallos de git y launchctl no dejan una instalación falsa", (t) => {
  const f = hogar(t);
  escribir(join(f.h, "git-falla"), "una-vez");
  assert.equal(f.cli("instalar", "v1.1").status, 1);
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
  f.servicio("avisos");
  escribir(join(f.h, "launch-falla"), "una-vez");
  assert.equal(f.cli("instalar", "v1.1").status, 1);
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
  assert.equal(existsSync(join(f.datos, "version-instalada.json")), false);
  assert.ok(existsSync(join(f.h, "cargado-avisos")));
});

test("V3: rechaza árbol sucio, tag ligero/ausente, app abierta y servicio de otro checkout antes del punto", (t) => {
  const f = hogar(t);
  escribir(join(f.raiz, "sin-track"), "fixture");
  assert.match(f.cli("instalar", "v1.1").stderr, /version-arbol-sucio/);
  rmSync(join(f.raiz, "sin-track")); assert.equal(existsSync(join(f.raiz, "sin-track")), false);
  git(f.raiz, "tag", "v1.9");
  assert.match(f.cli("instalar", "v1.9").stderr, /version-tag-no-anotado/);
  assert.equal(f.cli("instalar", "v9.9").status, 1);
  escribir(join(f.h, "app"), "ocupado");
  assert.match(f.cli("instalar", "v1.1").stderr, /version-cierra-app-local/);
  rmSync(join(f.h, "app")); assert.equal(existsSync(join(f.h, "app")), false);
  f.servicio("hogar", true);
  assert.match(f.cli("instalar", "v1.1").stderr, /version-servicio-de-otro-arbol/);
  assert.equal(existsSync(join(f.datos, "restauracion")), false);
  for (const args of [["instalar"], ["instalar", "../escape"], ["volver", "extra"], ["estado", "--bd", "x"], ["estado", "--confirmar"]]) assert.equal(f.cli(...args).status, 2);
});

test("V3: ningún camino de salida deja candado, y el huérfano señala a ops/candados.sh", (t) => {
  const f = hogar(t);
  const suyos = () => inventarioDeCandados().filter((i) => i.dueno?.autor?.acto?.startsWith("version."));
  escribir(join(f.h, "fallo"), "auditoria");
  assert.equal(f.cli("instalar", "v1.1").status, 1);
  assert.deepEqual(suyos(), [], "el fallo de validación liberó");
  rmSync(join(f.h, "fallo")); assert.equal(existsSync(join(f.h, "fallo")), false);
  assert.equal(f.cli("instalar", "v9.9").status, 1);
  assert.deepEqual(suyos(), [], "el tag ausente liberó");
  ok(f.cli("instalar", "v1.1"));
  assert.deepEqual(suyos(), [], "la instalación buena liberó");
  // Un huérfano sembrado (pid muerto) bloquea y el mensaje nombra la herramienta de limpieza.
  const muerto = spawnSync(process.execPath, ["-e", ""]);
  const clave = claveDeRecurso(f.libro);
  mkdirSync(join(process.env.FC_CANDADOS_RAIZ, clave), { mode: 0o700 });
  escribir(join(process.env.FC_CANDADOS_RAIZ, clave, "dueno.json"), JSON.stringify({ clave, token: "sintetico", pid: muerto.pid, autor: { quien: "titular", dispositivo: "mac", via: "terminal", acto: "version.instalar", entidad: "modelo" } }));
  const r = f.cli("instalar", "v1.1");
  assert.match(r.stderr, /escritura-en-curso/);
  assert.match(r.stderr, /sh ops\/candados\.sh listar/);
  assert.equal(retirarCandadoHuerfano(clave).retirado, true);
});

test("V3: candado impide instalar; symlink y punto corrupto no cambian checkout ni datos", (t) => {
  const f = hogar(t);
  const c = tomarCandados([f.libro], autorDeEscritura({ acto: "fixture" }), []);
  try { assert.match(f.cli("instalar", "v1.1").stderr, /escritura-en-curso/); } finally { c.liberar(); }
  ok(f.cli("instalar", "v1.1"));
  const archivo = join(f.datos, "restauracion", f.estado().anterior.punto, "contenido/base_datos/ledger.sqlite");
  escribir(archivo, "corrupto-sintetico");
  assert.equal(f.cli("volver").status, 1);
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v2);
  const man = readFileSync(join(f.datos, "version-instalada.json"));
  rmSync(join(f.datos, "version-instalada.json")); assert.equal(existsSync(join(f.datos, "version-instalada.json")), false);
  escribir(join(f.h, "estado"), man);
  symlinkSync(join(f.h, "estado"), join(f.datos, "version-instalada.json"));
  assert.match(f.cli("estado").stderr, /version-ruta-insegura/);
  assert.deepEqual(readFileSync(join(f.h, "estado")), man);
});

test("V3: una recuperación interrumpida se declara y volver puede retomarla", (t) => {
  const f = hogar(t);
  ok(f.cli("instalar", "v1.1"));
  const estado = f.estado(); estado.fase = "instalando";
  escribir(join(f.datos, "version-instalada.json"), JSON.stringify(estado));
  assert.equal(f.cli("estado").status, 1);
  assert.match(f.cli("instalar", "v1.1").stderr, /version-recuperacion-pendiente/);
  ok(f.cli("volver"));
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
  assert.equal(f.estado().fase, "instalada");
});

test("V3: retención conserva el punto de vuelta aun después de nuevos respaldos", async (t) => {
  const f = hogar(t);
  ok(f.cli("instalar", "v1.1"));
  const id = f.estado().anterior.punto;
  await crearPunto({ raizDatos: f.datos, retener: 1 });
  await crearPunto({ raizDatos: f.datos, retener: 1 });
  verificarPunto({ raizDatos: f.datos, id });
  ok(f.cli("volver"));
});

test("V3: fallo entre reemplazos ejecuta las inversas y deja todos los datos vivos intactos", async (t) => {
  const f = hogar(t);
  escribir(join(f.datos, "presupuesto.json"), "antes-sintetico");
  const punto = await crearPunto({ raizDatos: f.datos });
  escribir(join(f.datos, "presupuesto.json"), "despues-sintetico");
  const libro = readFileSync(f.libro);
  let pasos = 0;
  assert.throws(() => restaurarParaVersion(f.datos, punto.id, { renombrar: (a, b) => {
    if (++pasos === 4) throw new Error("fallo-sintetico");
    renameSync(a, b);
  } }), /fallo-sintetico/);
  assert.deepEqual(readFileSync(f.libro), libro);
  assert.equal(readFileSync(join(f.datos, "presupuesto.json"), "utf8"), "despues-sintetico");
  verificarPunto({ raizDatos: f.datos, id: punto.id });
});

test("V3: recuperación pendiente puede restaurar incluso si falta el libro tras un corte", (t) => {
  const f = hogar(t);
  ok(f.cli("instalar", "v1.1"));
  const e = f.estado(); e.fase = "recuperacion-pendiente"; e.restaurar = true;
  escribir(join(f.datos, "version-instalada.json"), JSON.stringify(e));
  rmSync(f.libro); assert.equal(existsSync(f.libro), false);
  ok(f.cli("volver"));
  assert.ok(esquema(f.libro).length);
  assert.equal(f.estado().fase, "instalada");
  assert.equal(git(f.raiz, "rev-parse", "HEAD"), f.v1);
});
