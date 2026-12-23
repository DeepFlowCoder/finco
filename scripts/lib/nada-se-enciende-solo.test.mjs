// tanda: lenta
// «Nada se enciende solo tras instalar o importar», the captain's goal for «Lo que corre solo». Intent: installing finco (the
// installer's `preparar_uso`, the first time and on an update) and then opening Tu registro leave avisos, CFO and junta off: no job
// loaded, no plist written. The import half (a `.zip` or a folder from another computer) is owned by the import task and judged by the
// same rule, `agentesEncendidos`, from `tests/herramientas/launchctl-de-utileria.mjs`.
// SYNTHETIC: a package with the shape of the real one, a stand-in launchctl that logs every call and a temporary HOME.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { agentesEncendidos, launchctlQueRegistra, plistReaderStandIn } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { redDeUtileria } from "../../tests/herramientas/red-de-utileria.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PREPARAR = join(ROOT, "instalador", "preparar.sh");

function paquete(t, version, stand) {
  const app = join(t, `finco-${version}.app`), res = join(app, "Contents", "Resources"), codigo = join(res, "codigo");
  for (const d of ["scripts", "db/migrations", "onboarding", "releases"]) mkdirSync(join(codigo, d), { recursive: true });
  cpSync(join(ROOT, "ops"), join(codigo, "ops"), { recursive: true });
  for (const s of ["avisos.mjs", "cfo.mjs", "cfo-junta.mjs"]) writeFileSync(join(codigo, "scripts", s), "");
  writeFileSync(join(codigo, "perfiles.json"), '{"reglas":[]}');
  writeFileSync(join(codigo, "taxonomy.json"), `{"v":"${version}"}`);
  writeFileSync(join(res, "version"), `${version}\n`);
  cpSync(join(ROOT, "instalador", "fonts.conf"), join(res, "fonts.conf"));
  // The installer puts the package's own `bin` first on its PATH: a launchctl there is the only one it can reach.
  cpSync(stand.bin, join(res, "bin"), { recursive: true });
  // The package must be able to run a normal turn-on, or an accidental one would stop at a missing module before it reached the
  // observer: the CLI behind the wrappers with its library, and a node that is identified as finco's own.
  for (const s of ["agentes.mjs"]) copyFileSync(join(ROOT, "scripts", s), join(codigo, "scripts", s));
  symlinkSync(join(ROOT, "scripts", "lib"), join(codigo, "scripts", "lib"));
  writeFileSync(join(app, "Contents", "Info.plist"), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></plist>\n');
  symlinkSync(process.execPath, join(res, "bin", "node"));
  // The turn-on lints its plist with `plutil`: a stand-in in the package's own `bin`, so the control reaches `bootstrap` on any machine.
  writeFileSync(join(res, "bin", "plutil"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(res, "bin", "plutil"), 0o755);
  return app;
}

// The environment of the installer's preparation, the same for the ordinary run and for the control that adds a turn-on to it: a
// reader of the package identity and a lock folder of their own, so a stop before the registry cannot hide an activation.
const preparationEnv = (t, home, uso) => ({ PATH: "/usr/bin:/bin", HOME: home, FINCO_CARPETA: uso, FC_CANDADOS_RAIZ: join(t, "candados"), FINCO_PLUTIL: plistReaderStandIn(t) });

function household(t) {
  const dir = join(t, "hogar");
  mkdirSync(dir);
  execFileSync("node", [join(ROOT, "scripts", "onboarding-mantenimiento.mjs"), "set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
    { cwd: ROOT, input: "3000\n", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  return dir;
}

test("installing finco, then updating it, then opening Tu registro leaves avisos, CFO and junta off", async () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "nada-solo-")));
  try {
    const home = join(t, "home"), uso = join(home, "finco");
    mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
    const stand = launchctlQueRegistra(t);
    const install = (app) => spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${PREPARAR}'; preparar_uso`], { env: preparationEnv(t, home, uso), encoding: "utf8" });
    for (const version of ["v1.0-aaaaaaa", "v1.1-bbbbbbb"]) {
      const r = install(paquete(t, version, stand));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(agentesEncendidos({ home, log: stand.log }), [], `after installing ${version}`);
    }
    assert.ok(existsSync(join(uso, "ops", "com.finanzas-control.avisos.plist.plantilla")), "the installed folder carries what an install would render");

    const dir = household(t);
    const ctx = { rutas: { db: join(dir, "l.sqlite"), sesiones: join(dir, "s.jsonl"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") },
      raiz: dir, bitacora: join(dir, "asesor"), aparatos: { puerta: async () => ({ estado: "apagada", programa: null }), correr: redDeUtileria() }, hoy: "2026-10-08", apagar() {}, agentes: { home, carpeta: uso, env: { PATH: `${stand.bin}:/usr/bin:/bin` }, uid: 501, node: process.execPath, sitiosDeClaude: [] } };
    const page = await manejar({ metodo: "GET", ruta: RUTAS.registro, cuerpo: {}, consulta: {}, ctx });
    assert.equal(page.codigo, 200);
    assert.equal((page.cuerpo.match(/Apagado/g) ?? []).length, 3, "the three agents read as off");
    assert.deepEqual(agentesEncendidos({ home, log: stand.log }), []);
    rmSync(dir, { recursive: true, force: true });
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test("the install observer sees a normal turn-on introduced in the preparation, through the package's own wrapper", () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "nada-solo-entrada-")));
  try {
    const home = join(t, "home"), uso = join(home, "finco");
    mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
    const stand = launchctlQueRegistra(t);
    const app = paquete(t, "v1.0-aaaaaaa", stand);
    // What a regression would look like: the preparation also runs the ordinary turn-on of the notices.
    const r = spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${PREPARAR}'; preparar_uso && sh "$FINCO_CARPETA/ops/avisos.sh" instalar`],
      { env: preparationEnv(t, home, uso), encoding: "utf8" });
    // The stand-in launchctl refuses a load, so the install itself fails: what matters is that the call reached it and was seen.
    assert.match(r.stdout, /Correrá desde /, r.stderr);
    assert.ok(agentesEncendidos({ home, log: stand.log }).some((x) => x.includes("bootstrap")), "the stand-in launchctl logged the bootstrap");
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test("the rule that judges an install or an import can fail: a loaded job or a plist of an agent is reported", () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "nada-solo-regla-")));
  try {
    const home = join(t, "home");
    mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
    const stand = launchctlQueRegistra(t);
    assert.deepEqual(agentesEncendidos({ home, log: stand.log }), []);
    writeFileSync(join(home, "Library", "LaunchAgents", "com.finanzas-control.cfo.plist"), "");
    writeFileSync(stand.log, "print gui/501/com.finanzas-control.cfo\nbootstrap gui/501 /x/y.plist\n");
    assert.deepEqual(agentesEncendidos({ home, log: stand.log }), ["launchctl bootstrap gui/501 /x/y.plist", join(home, "Library", "LaunchAgents", "com.finanzas-control.cfo.plist")]);
  } finally { rmSync(t, { recursive: true, force: true }); }
});
