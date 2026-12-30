// tanda: rapida
// FIC-38 · version-verdad. Traslado de los agentes de launchd de la carpeta de trabajo a la de uso,
// con launchctl y plutil de descarte y un HOME de descarte: el LaunchAgents real nunca se toca.
// Cubre los dos agentes que `ops/` instala sólo con node y sh (avisos, canary); tablero y hogar
// piden tailscale y un puerto y quedan documentados, no ensayados.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { plistReaderStandIn, paqueteDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "traslado-")));
after(() => rmSync(TMP, { recursive: true, force: true }));

const HOME = join(TMP, "home");
const ESTADO = join(TMP, "launchd");
const BIN = join(TMP, "bin");
const PAQUETE = paqueteDeUtileria(TMP);
mkdirSync(join(HOME, "Library/LaunchAgents"), { recursive: true });
mkdirSync(ESTADO); mkdirSync(BIN);
// launchctl de descarte: «cargado» = existe un archivo con la etiqueta (el nombre del plist) y su contenido.
writeFileSync(join(BIN, "launchctl"), `#!/bin/sh
E="${ESTADO}"
case "$1" in
  print) [ -f "$E/\${2##*/}" ] || exit 113; tr '<>' '\n\n' < "$E/\${2##*/}" ;;
  bootstrap) cp "$3" "$E/$(basename "$3" .plist)" ;;
  bootout) rm -f "$E/\${2##*/}" ;;
  *) exit 1 ;;
esac
`);
writeFileSync(join(BIN, "plutil"), "#!/bin/sh\nexit 0\n");
for (const b of ["launchctl", "plutil"]) chmodSync(join(BIN, b), 0o755);

function carpeta(nombre) {
  const d = join(TMP, nombre);
  mkdirSync(join(d, "ops"), { recursive: true });
  mkdirSync(join(d, "scripts"), { recursive: true });
  for (const f of ["canary.sh", "avisos.sh", "agentes-comun.sh", "com.finanzas-control.self-audit.plist.plantilla", "com.finanzas-control.avisos.plist.plantilla"]) copyFileSync(join(ROOT, "ops", f), join(d, "ops", f));
  // The ops script runs the shared operation of ITS folder: the entry point is copied and the library is the real one.
  for (const s of ["agentes.mjs", "instalacion.mjs"]) copyFileSync(join(ROOT, "scripts", s), join(d, "scripts", s));
  symlinkSync(join(ROOT, "scripts", "lib"), join(d, "scripts", "lib"));
  for (const f of ["self-audit-cron.sh", "avisos.mjs"]) { writeFileSync(join(d, "scripts", f), "#!/bin/sh\nexit 0\n"); chmodSync(join(d, "scripts", f), 0o755); }
  return d;
}
const trabajo = carpeta("trabajo");
const uso = carpeta("uso");
const sh = (cwd, ...a) => spawnSync("sh", a, { cwd, encoding: "utf8", env: { ...process.env, HOME, PATH: `${PAQUETE}:${BIN}:${process.env.PATH}`, FINCO_APLICACIONES: join(TMP, "sin-aplicaciones"), FINCO_PLUTIL: plistReaderStandIn(TMP) } });
const cargado = (etiqueta) => existsSync(join(ESTADO, etiqueta));
const plistInstalado = (etiqueta) => readFileSync(join(HOME, "Library/LaunchAgents", `${etiqueta}.plist`), "utf8");
const CANARY = "com.finanzas-control.self-audit";
const AVISOS = "com.finanzas-control.avisos";

test("el canary instalado desde la carpeta de uso vigila esa carpeta, y el job se recarga con la ruta nueva", () => {
  assert.equal(sh(trabajo, "ops/canary.sh", "instalar").status, 0);
  assert.ok(plistInstalado(CANARY).includes(`<string>${trabajo}/scripts/self-audit-cron.sh</string>`), "desde la de trabajo apunta a la de trabajo");
  assert.ok(cargado(CANARY));
  // Reinstalar desde la carpeta de uso recarga el job con la ruta nueva.
  const r = sh(uso, "ops/canary.sh", "instalar");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(plistInstalado(CANARY).includes(`<string>${uso}/scripts/self-audit-cron.sh</string>`));
  assert.ok(!plistInstalado(CANARY).includes(trabajo));
  assert.ok(cargado(CANARY));
  assert.match(readFileSync(join(ESTADO, CANARY), "utf8"), new RegExp(`${uso}/scripts/self-audit-cron.sh`), "launchd cargó el plist nuevo");
  // El log lo decide el plist instalado: la carpeta de uso, no la del plist trackeado.
  mkdirSync(join(uso, "_audit"), { recursive: true });
  writeFileSync(join(uso, "_audit/self-audit.log"), "OK de la carpeta de uso\n");
  mkdirSync(join(trabajo, "_audit"), { recursive: true });
  writeFileSync(join(trabajo, "_audit/self-audit.log"), "OK de la carpeta de trabajo\n");
  assert.match(sh(uso, "ops/canary.sh", "estado").stdout, /última corrida: OK de la carpeta de uso/);
});

test("el canary se niega a instalar desde una carpeta sin wrapper y no toca lo que había", () => {
  const sinWrapper = carpeta("sin-wrapper");
  rmSync(join(sinWrapper, "scripts/self-audit-cron.sh"));
  const antes = plistInstalado(CANARY);
  const r = sh(sinWrapper, "ops/canary.sh", "instalar");
  assert.equal(r.status, 2);
  assert.equal(plistInstalado(CANARY), antes);
  assert.deepEqual(readdirSync(join(HOME, "Library/LaunchAgents")).filter((n) => n.endsWith(".tmp")), []);
});

test("launchd loads the canary as Standard, not Background: under Background the tests it re-runs ran out their clock limits (receipt 0489)", () => {
  assert.equal(sh(uso, "ops/canary.sh", "instalar").status, 0);
  assert.match(readFileSync(join(ESTADO, CANARY), "utf8"), /<key>ProcessType<\/key>\s*<string>Standard<\/string>/);
});

test("avisos: se quita desde la carpeta de trabajo y se reinstala desde la de uso con la ruta de uso", () => {
  assert.equal(sh(trabajo, "ops/avisos.sh", "instalar", "5").status, 0);
  assert.ok(plistInstalado(AVISOS).includes(trabajo));
  // Reinstalar sin quitar se niega (por eso la guía manda quitar primero): el job del árbol anterior sigue.
  assert.equal(sh(uso, "ops/avisos.sh", "instalar", "5").status, 1);
  assert.ok(plistInstalado(AVISOS).includes(trabajo));
  assert.match(sh(trabajo, "ops/avisos.sh", "estado").stdout, /anticipación \(según el archivo guardado\): 5 días/, "los días se leen antes de quitar");
  assert.equal(sh(trabajo, "ops/avisos.sh", "quitar").status, 0);
  assert.ok(!cargado(AVISOS));
  assert.equal(sh(uso, "ops/avisos.sh", "instalar", "5").status, 0);
  assert.match(sh(uso, "ops/avisos.sh", "estado").stdout, /anticipación \(según el archivo guardado\): 5 días/);
  assert.ok(plistInstalado(AVISOS).includes(uso) && !plistInstalado(AVISOS).includes(trabajo));
  assert.ok(cargado(AVISOS));
});
