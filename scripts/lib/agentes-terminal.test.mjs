// tanda: lenta
// «Lo que corre solo» from the terminal: `ops/avisos.sh` and `ops/cfo.sh` run the SAME operation as the app (`scripts/agentes.mjs`),
// so the write lock, the switch from another folder and the unknown state (⊘) behave the same. Intent: the captain's goal that the
// app «hace lo mismo que su script de ops, con sus guardas», and the review's choice to share one mechanism between app and terminal.
// SYNTHETIC: a stand-in launchctl and plutil under a temporary HOME; the real LaunchAgents and launchd are never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { claveDeRecurso, retirarCandadoHuerfano, rutaDelCandado, tomarCandados } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { plistReaderStandIn, paqueteDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const AVISOS = "com.finanzas-control.avisos";

function folder(t, name) {
  const d = join(t, name);
  mkdirSync(join(d, "scripts"), { recursive: true });
  cpSync(join(ROOT, "ops"), join(d, "ops"), { recursive: true });
  for (const s of ["agentes.mjs"]) copyFileSync(join(ROOT, "scripts", s), join(d, "scripts", s));
  symlinkSync(join(ROOT, "scripts", "lib"), join(d, "scripts", "lib"));
  for (const s of ["avisos.mjs", "cfo.mjs", "cfo-junta.mjs"]) writeFileSync(join(d, "scripts", s), "");
  return d;
}

const MAC_PLUTIL = existsSync("/usr/bin/plutil");
const NEEDS_MAC = MAC_PLUTIL ? false : "the package identity is read with macOS's plutil";
const FINCO_ID = "local.finco.instalable";
const infoPlist = (id) => `<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`;

/**
 * A terminal with nothing on its PATH but the stand-in programs and the basic tools (no node), and an installed `finco.app` whose
 * node is this process's. `plistText` is the app's Info.plist; `run(env, ...args)` is `ops/avisos.sh` in that terminal.
 */
function cleanTerminal(e, plistText) {
  const tools = join(e.t, "solo-herramientas");
  mkdirSync(tools);
  for (const b of ["launchctl", "plutil"]) symlinkSync(join(e.t, "bin", b), join(tools, b));
  // The stand-in launchctl itself needs these tools, and the wrapper needs `dirname`.
  for (const b of ["dirname", "cp", "basename", "rm", "tr", "awk", "grep", "sed"]) symlinkSync(spawnSync("sh", ["-c", `command -v ${b}`], { encoding: "utf8" }).stdout.trim(), join(tools, b));
  const apps = join(e.t, "aplicaciones");
  const appBin = join(apps, "finco.app", "Contents", "Resources", "bin");
  mkdirSync(appBin, { recursive: true });
  symlinkSync(process.execPath, join(appBin, "node"));
  const infoPath = join(apps, "finco.app", "Contents", "Info.plist");
  writeFileSync(infoPath, plistText);
  const clean = { PATH: tools, FINCO_APLICACIONES: apps };
  // `sh` is named by path: the PATH under test holds no program but the stand-ins.
  const run = (env, ...a) => spawnSync("/bin/sh", [join(e.uso, "ops", "avisos.sh"), ...a], { encoding: "utf8", env: { HOME: e.home, FC_CANDADOS_RAIZ: e.locks, ...env } });
  return { tools, apps, clean, run, infoPath };
}

function sandbox({ sick = false } = {}) {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "agentes-terminal-")));
  const home = join(t, "home"), bin = join(t, "bin"), stateDir = join(t, "estado"), calls = join(t, "calls.log"), locks = join(t, "candados");
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  mkdirSync(bin); mkdirSync(stateDir);
  writeFileSync(join(bin, "launchctl"), sick ? "#!/bin/sh\nexit 1\n" : `#!/bin/sh
echo "$*" >> "${calls}"
case "$1" in
  print) [ -f "${stateDir}/\${2##*/}" ] || exit 113; tr '<>' '\\n\\n' < "${stateDir}/\${2##*/}" ;;
  bootstrap) cp "$3" "${stateDir}/$(basename "$3" .plist)" ;;
  bootout) rm -f "${stateDir}/\${2##*/}" ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(join(bin, "plutil"), "#!/bin/sh\nexit 0\n");
  for (const b of ["launchctl", "plutil"]) chmodSync(join(bin, b), 0o755);
  const env = { ...process.env, HOME: home, PATH: `${paqueteDeUtileria(t)}:${bin}:${process.env.PATH}`, FC_CANDADOS_RAIZ: locks,
    // The wrapper looks for the installed app in these folders: never this Mac's own finco.app.
    FINCO_APLICACIONES: join(t, "sin-aplicaciones"), FINCO_PLUTIL: plistReaderStandIn(t) };
  const sh = (dir, script, ...a) => spawnSync("sh", [join(dir, "ops", script), ...a], { encoding: "utf8", env });
  const shWith = (dir, script, opts, ...a) => spawnSync("sh", [join(dir, "ops", script), ...a], { encoding: "utf8", env: { ...env, ...opts.env }, input: opts.input });
  return {
    t, home, sh, shWith, locks, uso: folder(t, "uso"), otra: folder(t, "otra"),
    plist: (label) => join(home, "Library/LaunchAgents", `${label}.plist`),
    log: () => (existsSync(calls) ? readFileSync(calls, "utf8") : ""),
    loadedCopy: (label) => join(stateDir, label),
    cleanup: () => rmSync(t, { recursive: true, force: true }),
  };
}

test("the terminal and the app share one write lock: a change held elsewhere is refused, and goes through once it is released", () => {
  const e = sandbox();
  const before = process.env.FC_CANDADOS_RAIZ;
  process.env.FC_CANDADOS_RAIZ = e.locks;
  try {
    const service = join("/", "gui", String(process.getuid()), AVISOS);
    const held = tomarCandados([service], autorDeEscritura({ acto: "agentes.avisos" }));
    const busy = e.sh(e.uso, "avisos.sh", "instalar", "4");
    held.liberar();
    assert.equal(busy.status, 1, busy.stderr);
    assert.match(busy.stderr, /otra ventana o la terminal está cambiando este agente/);
    assert.equal(e.log().includes("bootstrap"), false);
    assert.equal(existsSync(e.plist(AVISOS)), false);

    // A lock whose owner is gone (what a SIGKILL leaves) is never taken over: the terminal says how to retire it.
    const key = claveDeRecurso(service);
    mkdirSync(rutaDelCandado(service), { recursive: true });
    writeFileSync(join(rutaDelCandado(service), "dueno.json"), JSON.stringify({ clave: key, token: "t", pid: spawnSync(process.execPath, ["-e", ""]).pid, autor: autorDeEscritura({ acto: "agentes.avisos" }) }));
    const orphan = e.sh(e.uso, "avisos.sh", "instalar", "4");
    assert.equal(orphan.status, 1);
    assert.match(orphan.stderr, /sh ops\/candados\.sh limpiar/);
    assert.equal(existsSync(e.plist(AVISOS)), false);
    assert.equal(retirarCandadoHuerfano(key).retirado, true);

    const done = e.sh(e.uso, "avisos.sh", "instalar", "4");
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /Avisos:[\s\S]*Correrá solo todos los días/);
    assert.match(readFileSync(e.plist(AVISOS), "utf8"), /<string>--dias<\/string><string>4<\/string>/);
  } finally {
    if (before === undefined) delete process.env.FC_CANDADOS_RAIZ; else process.env.FC_CANDADOS_RAIZ = before;
    e.cleanup();
  }
});

test("from the terminal an agent installed from another folder is switched with `cambiar`, and a folder launchd disagrees about is not", () => {
  const e = sandbox();
  try {
    assert.equal(e.sh(e.otra, "avisos.sh", "instalar", "6").status, 0);
    assert.equal(e.sh(e.uso, "avisos.sh", "instalar", "6").status, 1, "a plain install never replaces another folder's job");
    assert.match(e.sh(e.uso, "avisos.sh", "estado").stdout, /corre desde otra carpeta: /);

    const loaded = e.loadedCopy(AVISOS);
    const kept = readFileSync(loaded, "utf8");
    writeFileSync(loaded, kept.replaceAll(e.otra, e.uso));
    writeFileSync(e.plist(AVISOS), readFileSync(e.plist(AVISOS), "utf8").replaceAll(e.otra, join(e.t, "tercera")));
    const refused = e.shWith(e.uso, "avisos.sh", { input: "sí\n" }, "cambiar");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /launchd corre este agente desde una carpeta y el archivo guardado dice otra/);
    assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");

    writeFileSync(loaded, kept);
    writeFileSync(e.plist(AVISOS), kept);
    // Without a terminal a switch needs a typed yes: an empty input, EOF or a «no» cancels it before anything is unloaded.
    for (const input of ["", "\n", "no\n"]) {
      const cancelled = e.shWith(e.uso, "avisos.sh", { input }, "cambiar");
      assert.equal(cancelled.status, 1, JSON.stringify(input));
      assert.match(cancelled.stdout, /Cancelado; no cambió nada/);
      assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");
    }
    const done = e.shWith(e.uso, "avisos.sh", { input: "sí\n" }, "cambiar");
    assert.equal(done.status, 0, done.stderr);
    const text = readFileSync(e.plist(AVISOS), "utf8");
    assert.ok(text.includes(`${e.uso}/scripts/avisos.mjs`) && !text.includes(e.otra));
    assert.match(text, /<string>--dias<\/string><string>6<\/string>/, "the days are kept");
    assert.match(done.stdout, /Ahora corre desde .*otra; pasará a correr desde .*uso/, "the switch says both folders, as the screen does");
    assert.doesNotMatch(done.stdout, /primera revisión|a las nueve|a las ocho/, "the acknowledgement states no schedule");
  } finally { e.cleanup(); }
});

test("the terminal picks the node and the folder the way the app does: a node that is not finco's is refused, and `plist` never asks launchd", () => {
  const e = sandbox();
  try {
    // Without the package's bin on the PATH the node is some other install's: refused, with the way out for a terminal.
    const strangerBin = join(e.t, "bin-sin-paquete");
    mkdirSync(strangerBin);
    symlinkSync(process.execPath, join(strangerBin, "node"));
    for (const b of ["launchctl", "plutil"]) symlinkSync(join(e.t, "bin", b), join(strangerBin, b));
    const refused = spawnSync("sh", [join(e.uso, "ops", "avisos.sh"), "instalar"], { encoding: "utf8", env: { ...process.env, HOME: e.home, PATH: `${strangerBin}:/usr/bin:/bin`, FC_CANDADOS_RAIZ: e.locks, FINCO_APLICACIONES: join(e.t, "sin-aplicaciones") } });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /necesitan el node de finco\.app/);
    assert.match(refused.stderr, /Contents\/Resources\/bin/);
    assert.equal(existsSync(e.plist(AVISOS)), false);

    // A `FINCO_CARPETA` that is already set is the folder of use (the wrapper does not replace it with its own checkout).
    const chosen = e.shWith(e.uso, "avisos.sh", { env: { FINCO_CARPETA: e.otra } }, "instalar", "4");
    assert.equal(chosen.status, 0, chosen.stderr);
    assert.ok(readFileSync(e.plist(AVISOS), "utf8").includes(`${e.otra}/scripts/avisos.mjs`), "installed from the folder chosen");
    assert.equal(e.sh(e.uso, "avisos.sh", "quitar").status, 0);

    // The entry point without a folder is a usage error, not a guess.
    const bare = spawnSync(process.execPath, [join(e.uso, "scripts", "agentes.mjs"), "avisos", "estado"], { encoding: "utf8", env: { ...process.env, HOME: e.home, FINCO_CARPETA: "" } });
    assert.equal(bare.status, 2);

    const before = e.log();
    // The preview of the meeting needs neither launchd nor `claude`; the other two never had one.
    // The stand-in launchctl stays on the PATH so that a preview that did ask launchd would leave a call in its log.
    const shown = e.shWith(e.uso, "cfo-junta.sh", { env: { PATH: `${paqueteDeUtileria(e.t)}:${join(e.t, "bin")}:/usr/bin:/bin` } }, "plist");
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /scripts\/cfo-junta\.mjs/);
    assert.equal(e.log(), before, "showing the plist asked launchd nothing");
    assert.equal(e.sh(e.uso, "avisos.sh", "plist").status, 2);
    assert.equal(e.sh(e.uso, "cfo.sh", "plist").status, 2);
  } finally { e.cleanup(); }
});

test("from a clean terminal the wrappers use the node of the installed finco app: `estado` and `quitar` need no node on the PATH, and with none anywhere they say so", { skip: NEEDS_MAC }, () => {
  const e = sandbox();
  try {
    const { tools, apps, clean, run, infoPath } = cleanTerminal(e, infoPlist(FINCO_ID));

    const installed = run(clean, "instalar", "4");
    assert.equal(installed.status, 0, `the app's node installs too: it is finco's. ${installed.stderr}`);
    const state = run(clean, "estado");
    assert.equal(state.status, 0, state.stderr);
    assert.match(state.stdout, /plantilla instalada/);
    assert.equal(run(clean, "quitar").status, 0);
    assert.equal(existsSync(e.plist(AVISOS)), false);

    // Another application's node first on the PATH does not hide the installed finco: it is not finco's, so the search goes on.
    const foreignBin = join(e.t, "ajena.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    // The other app's node must never run, not even to be asked who it is: it leaves a mark if it does.
    const ran = join(e.t, "ajeno-corrio");
    writeFileSync(join(foreignBin, "node"), `#!/bin/sh\necho x > "${ran}"\nexit 3\n`);
    chmodSync(join(foreignBin, "node"), 0o755);
    // The finco identity sits in a NESTED dict: only the root one counts.
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"), '<plist><dict><key>CFBundleIdentifier</key><string>com.example.ajena</string><key>Otra</key><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></dict></plist>');
    const behindForeign = run({ ...clean, PATH: `${foreignBin}:${tools}` }, "instalar", "4");
    assert.equal(behindForeign.status, 0, behindForeign.stderr);
    assert.equal(existsSync(ran), false, "the candidate node was never executed");
    assert.equal(run(clean, "quitar").status, 0);

    // A rejected bundle is not picked again by the fallback: an install refuses, and `estado` finds no node either.
    const rejectedOnly = { ...clean, PATH: `${foreignBin}:${tools}`, FINCO_APLICACIONES: join(e.t, "vacia") };
    const noInstall = run(rejectedOnly, "instalar", "4");
    assert.equal(noInstall.status, 1);
    assert.match(noInstall.stderr, /necesitan el node de finco\.app/);
    assert.equal(existsSync(ran), false, "the rejected node never ran");
    assert.match(run(rejectedOnly, "estado").stderr, /no encuentro node/);
    assert.equal(existsSync(ran), false);

    // The search goes past a rejected bundle: a finco package or an ordinary node further on the PATH is still found.
    const plainDir = join(e.t, "node-corriente");
    mkdirSync(plainDir);
    symlinkSync(process.execPath, join(plainDir, "node"));
    const behindRejected = { ...clean, PATH: `${foreignBin}:${plainDir}:${tools}`, FINCO_APLICACIONES: join(e.t, "vacia") };
    assert.match(run(behindRejected, "estado").stdout, /plantilla/, "an ordinary node behind the rejected bundle serves `estado`");
    assert.match(run(behindRejected, "instalar", "4").stderr, /necesitan el node de finco\.app/, "but never an install");
    assert.equal(existsSync(ran), false);
    // An unknown subcommand is a usage error (2) whether or not a package exists.
    const unknown = run(rejectedOnly, "correr");
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /^uso: sh ops\/avisos\.sh/);

    // What the reader does not take as a string `CFBundleIdentifier` of the ROOT dict is not finco's: a dict inside a list, a
    // value of another type, a plist cut short.
    for (const [what, text] of [
      ["a dict inside a list", `<plist><array><dict><key>CFBundleIdentifier</key><string>${FINCO_ID}</string></dict></array></plist>`],
      ["a value that is not a string", "<plist><dict><key>CFBundleIdentifier</key><integer>1</integer></dict></plist>"],
      ["a plist cut short", `<plist><dict><key>CFBundleIdentifier</key><string>${FINCO_ID}</string>`],
      ["a dict that has the identity for a key", `<plist><dict><key>CFBundleIdentifier</key><dict><key>${FINCO_ID}</key><string>x</string></dict></dict></plist>`],
      ["a string that ends with a newline", `<plist><dict><key>CFBundleIdentifier</key><string>${FINCO_ID}\n</string></dict></plist>`],
    ]) {
      writeFileSync(infoPath, text);
      assert.match(run({ ...clean, PATH: tools }, "instalar", "4").stderr, /necesitan el node de finco\.app/, what);
    }

    const none = run({ ...clean, FINCO_APLICACIONES: join(e.t, "vacia") }, "estado");
    assert.equal(none.status, 1);
    assert.match(none.stderr, /no encuentro node/);
  } finally { e.cleanup(); }
});

test("the node search resolves each folder and takes only a regular executable file: a link cannot hide an application, a folder named node is no node", () => {
  const e = sandbox();
  try {
    // The stand-in reader answers on any machine; what the real reader accepts is tested above.
    const { tools, apps, clean, run } = cleanTerminal(e, infoPlist(FINCO_ID));
    const portable = { ...clean, FINCO_PLUTIL: plistReaderStandIn(e.t), FINCO_APLICACIONES: join(e.t, "vacia") };
    const ran = join(e.t, "ajeno-corrio");
    const foreignBin = join(e.t, "ajena.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    writeFileSync(join(foreignBin, "node"), `#!/bin/sh\necho x > "${ran}"\nexit 3\n`);
    chmodSync(join(foreignBin, "node"), 0o755);
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"), infoPlist("com.example.ajena"));
    // A link to another application's folder is that application's, not an ordinary node: it is neither run nor used for `estado`.
    symlinkSync(foreignBin, join(e.t, "enlace-ajeno"));
    const linked = run({ ...portable, PATH: `${join(e.t, "enlace-ajeno")}:${tools}` }, "estado");
    assert.equal(linked.status, 1);
    assert.match(linked.stderr, /no encuentro node/);
    assert.equal(existsSync(ran), false, "the node behind the link was never run");
    // A folder with a directory named `node` (searchable, not executable as a program) is no node.
    const trap = join(e.t, "con-carpeta-node");
    mkdirSync(join(trap, "node"), { recursive: true });
    assert.match(run({ ...portable, PATH: `${trap}:${tools}` }, "estado").stderr, /no encuentro node/);
    // A link to finco's own package folder IS the package: the install goes through.
    symlinkSync(join(apps, "finco.app", "Contents", "Resources", "bin"), join(e.t, "enlace-paquete"));
    const viaLink = run({ ...portable, PATH: `${join(e.t, "enlace-paquete")}:${tools}` }, "instalar", "4");
    assert.equal(viaLink.status, 0, viaLink.stderr);
    assert.equal(existsSync(e.plist(AVISOS)), true);
  } finally { e.cleanup(); }
});

test("each wrapper answers an unknown subcommand with its own usage line and status 2, before it resolves its folder or looks for any program", () => {
  const e = sandbox();
  try {
    // `dirname` is the first program a wrapper runs to find its folder: this one leaves a mark when it is run.
    const bin = join(e.t, "con-marca");
    mkdirSync(bin);
    const mark = join(e.t, "dirname-corrio");
    const realDirname = spawnSync("sh", ["-c", "command -v dirname"], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(bin, "dirname"), `#!/bin/sh\n: > '${mark}'\nexec '${realDirname}' "$@"\n`);
    chmodSync(join(bin, "dirname"), 0o755);
    const env = { PATH: bin, HOME: e.home, FINCO_APLICACIONES: join(e.t, "vacia") };
    const asked = (script, ...a) => spawnSync("/bin/sh", [join(e.uso, "ops", script), ...a], { encoding: "utf8", env });
    // The notices take a number of days; the CFO and the meeting do not; only the meeting has a `plist` preview.
    for (const [script, bad, usage] of [["avisos.sh", "plist", /instalar \[días\] \| cambiar \[días\] \| estado \| quitar$/m], ["cfo.sh", "plist", /instalar \| cambiar \| estado \| quitar$/m], ["cfo.sh", "correr", /instalar \| cambiar \| estado \| quitar$/m], ["cfo-junta.sh", "correr", /estado \| quitar \| plist$/m], ["avisos.sh", "", /instalar \[días\]/]]) {
      const r = asked(script, ...(bad ? [bad] : []));
      assert.equal(r.status, 2, `${script} ${bad}: ${r.stderr}`);
      assert.match(r.stderr, usage, `${script} ${bad}`);
      assert.equal(existsSync(mark), false, `${script} ${bad}: the usage check ran before the folder was resolved`);
    }
    // A valid subcommand gets past the usage check: it resolves its folder and then stops, by name, at the node it needs.
    const valid = asked("cfo-junta.sh", "plist");
    assert.equal(existsSync(mark), true);
    assert.equal(valid.status, 1, valid.stderr);
    assert.match(valid.stderr, /no encuentro node/);
  } finally { e.cleanup(); }
});

test("without macOS's plist reader no package is recognised: an app whose Info.plist names finco is not taken, and an install is refused", () => {
  const e = sandbox();
  try {
    const { clean, run } = cleanTerminal(e, infoPlist(FINCO_ID));
    const refused = run({ ...clean, FINCO_PLUTIL: join(e.t, "no-hay-plutil") }, "instalar", "4");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /necesitan el node de finco\.app/);
    assert.equal(existsSync(e.plist(AVISOS)), false);
    // A bare name is no path: the reader that was tested would not be the one run, so it is refused even where it would work.
    // The reader is on the PATH and in the current folder, so a bare name would both pass the file test and be found when run.
    symlinkSync(plistReaderStandIn(e.t), join(clean.PATH, "reader"));
    const bare = spawnSync("/bin/sh", [join(e.uso, "ops", "avisos.sh"), "instalar", "4"], { encoding: "utf8", cwd: clean.PATH, env: { HOME: e.home, FC_CANDADOS_RAIZ: e.locks, ...clean, FINCO_PLUTIL: "reader" } });
    assert.equal(bare.status, 1);
    assert.match(bare.stderr, /necesitan el node de finco\.app/);
    assert.equal(existsSync(e.plist(AVISOS)), false);
  } finally { e.cleanup(); }
});

test("the Info.plist that `ops/dev/empaquetar.sh` writes is recognised as finco's by the wrapper's reader", { skip: NEEDS_MAC }, () => {
  const e = sandbox();
  try {
    // The packager's own heredoc, with its variables filled in, is what an installed app carries.
    const script = readFileSync(join(ROOT, "ops", "dev", "empaquetar.sh"), "utf8");
    const heredoc = /cat > "\$CONT\/Info\.plist" <<PLIST\n([\s\S]*?)\nPLIST\n/.exec(script)?.[1];
    assert.ok(heredoc, "the packager still writes its Info.plist from a heredoc");
    const generated = heredoc.replaceAll("${VERSION#v}", "1.2.3").replaceAll("$COMMIT", "abc1234").replaceAll("$MINIMO", "13.0");
    const { clean, run } = cleanTerminal(e, generated);
    const installed = run(clean, "instalar", "4");
    assert.equal(installed.status, 0, installed.stderr);
    assert.equal(existsSync(e.plist(AVISOS)), true);
  } finally { e.cleanup(); }
});

test("a launchctl that answers with an error is ⊘ from the terminal too, and nothing is installed or removed", () => {
  const e = sandbox({ sick: true });
  try {
    assert.match(e.sh(e.uso, "cfo.sh", "estado").stdout, /launchd: ⊘ no pude mirar/);
    const attempt = e.sh(e.uso, "cfo.sh", "instalar");
    assert.equal(attempt.status, 1);
    assert.match(attempt.stderr, /no pude mirar el estado en esta Mac/);
    assert.equal(existsSync(e.plist("com.finanzas-control.cfo")), false);
    assert.equal(e.sh(e.uso, "cfo.sh", "correr").status, 2);
    assert.equal(e.sh(e.uso, "avisos.sh", "instalar", "15").status, 2);
  } finally { e.cleanup(); }
});

test("quitar says only what it observed: an agent already off with no file has nothing to remove, and an unreadable launchd is refused before any yes", () => {
  const off = sandbox();
  try {
    const r = off.sh(off.uso, "avisos.sh", "quitar");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ya está apagado y no encontré un archivo guardado en la ruta que consulté/);
    assert.doesNotMatch(r.stdout, /deja de correr solo|¿Seguir/);
  } finally { off.cleanup(); }
  const sick = sandbox({ sick: true });
  try {
    const r = sick.sh(sick.uso, "cfo.sh", "quitar");
    assert.equal(r.status, 1);
    // Without a terminal the question itself is never printed, so the header and the description that come before it are the observer.
    assert.equal(r.stdout, "", "nothing is described before the refusal");
    assert.match(r.stderr, /no dijo en qué estado/);
  } finally { sick.cleanup(); }
});
