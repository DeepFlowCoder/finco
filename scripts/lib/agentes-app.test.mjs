// tanda: lenta
// «Lo que corre solo» de Tu registro: avisos, CFO and junta turned on and off from the app. Intent: the captain's
// goal for this block — state read from launchd (on, off or ⊘), on/off only after a confirmation that says what it does,
// how often and what goes to Claude, the same guards as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, install from
// FINCO_CARPETA with the app's node, an agent installed from another folder is named and can be changed, nothing turns
// on by itself, and only the captain on the Mac can use it.
// SYNTHETIC: a stand-in launchctl and plutil under a temporary HOME; the real LaunchAgents and launchd are never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { AGENTES_DEL_HOGAR } from "./app-local/contrato-agentes.mjs";
import { IDS_DE_AGENTES } from "./acciones/agentes.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { permiteClase } from "./personas-hogar.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOY = "2026-10-08";
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const ETIQUETAS = { avisos: "com.finanzas-control.avisos", cfo: "com.finanzas-control.cfo", junta: "com.finanzas-control.cfo-junta" };

/** A finco folder with the scripts and templates an install reads; the scripts themselves are never run. */
function folder(t, name) {
  const d = join(t, name);
  mkdirSync(join(d, "scripts"), { recursive: true });
  cpSync(join(RAIZ, "ops"), join(d, "ops"), { recursive: true });
  for (const s of ["avisos.mjs", "cfo.mjs", "cfo-junta.mjs"]) writeFileSync(join(d, "scripts", s), "");
  return d;
}

function sandbox({ withClaude = true, withLaunchctl = true, claudeAt = null } = {}) {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "agentes-app-")));
  const home = join(t, "home"), bin = join(t, "bin"), estado = join(t, "estado"), calls = join(t, "calls.log");
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  mkdirSync(bin); mkdirSync(estado);
  // «Loaded» = a file named after the label exists; `print` of anything else fails the way launchd does.
  // «Loaded» = a file named after the label exists, and `print` shows its plist one string per line the way launchd
  // lists the program arguments; anything else fails with 113 like a service launchd does not know.
  // Switches a test flips by creating a file in `estado`: FALLA (print answers 1, as when launchd is sick),
  // NOCARGA (bootstrap refuses a plist that holds the text in that file), INCIERTO (print fails once bootstrap ran),
  // FALLA_TRAS_BOOTOUT (print fails once bootout ran), AJENO (another install rewrites the cfo plist during bootout),
  // QUITA (another install removes it during bootout).
  if (withLaunchctl) writeFileSync(join(bin, "launchctl"), `#!/bin/sh
echo "$*" >> "${calls}"
case "$1" in
  print) [ -f "${estado}/FALLA" ] && exit 1; [ -f "${estado}/\${2##*/}" ] || exit 113; tr '<>' '\n\n' < "${estado}/\${2##*/}" ;;
  bootstrap) if [ -f "${estado}/NOCARGA" ] && grep -qF "$(cat "${estado}/NOCARGA")" "$3"; then exit 5; fi
    cp "$3" "${estado}/$(basename "$3" .plist)"; [ -f "${estado}/INCIERTO" ] && touch "${estado}/FALLA"; exit 0 ;;
  bootout) rm -f "${estado}/\${2##*/}"; [ -f "${estado}/FALLA_TRAS_BOOTOUT" ] && touch "${estado}/FALLA"
    [ -f "${estado}/QUITA" ] && rm -f "${home}/Library/LaunchAgents/com.finanzas-control.cfo.plist"
    [ -f "${estado}/AJENO" ] && printf ajeno > "${home}/Library/LaunchAgents/com.finanzas-control.cfo.plist"; exit 0 ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(join(bin, "plutil"), "#!/bin/sh\nexit 0\n");
  // `claudeAt`: where the installer of Claude puts it (a folder the Finder-opened app's PATH does not list).
  const claudeDir = claudeAt ? join(home, claudeAt) : bin;
  if (claudeAt) mkdirSync(claudeDir, { recursive: true });
  if (withClaude) writeFileSync(join(claudeDir, "claude"), "#!/bin/sh\nexit 0\n");
  for (const b of ["launchctl", "plutil"]) if (existsSync(join(bin, b))) chmodSync(join(bin, b), 0o755);
  if (withClaude) chmodSync(join(claudeDir, "claude"), 0o755);
  const inUse = folder(t, "uso"), other = folder(t, "otra");
  // Without the stand-in launchctl the PATH holds nothing else: this Mac's real launchctl must never answer a test.
  const deps = (extra = {}) => ({ home, carpeta: inUse, env: { PATH: withLaunchctl ? `${bin}:/usr/bin:/bin` : bin }, uid: 501, node: process.execPath, sitiosDeClaude: [], ...extra });
  const plist = (id) => join(home, "Library/LaunchAgents", `${ETIQUETAS[id]}.plist`);
  const log = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
  const flip = (name, content = "") => writeFileSync(join(estado, name), content);
  return { t, home, bin, inUse, other, deps, plist, log, flip, isLoaded: (id) => existsSync(join(estado, ETIQUETAS[id])), cleanup: () => rmSync(t, { recursive: true, force: true }) };
}

function householdDir() {
  const dir = mkdtempSync(join(tmpdir(), "agentes-hogar-"));
  execFileSync("node", [MANT, "set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
    { cwd: RAIZ, input: "3000\n", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  return dir;
}

async function withApp(opciones, fn) {
  const e = sandbox(opciones), dir = householdDir();
  try {
    const ctx = {
      rutas: { db: join(dir, "l.sqlite"), sesiones: join(dir, "s.jsonl"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
      raiz: dir, hoy: HOY, apagar() {}, agentes: e.deps(),
    };
    const pedir = (metodo, ruta, cuerpo = {}, extra = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx: { ...ctx, ...extra } });
    await fn({ e, pedir, ctx });
  } finally { e.cleanup(); rmSync(dir, { recursive: true, force: true }); }
}

const seenTokenOf = (html) => /name="visto" value="([^"]+)"/.exec(html)?.[1];
/** A confirmed POST the way the browser makes it: ask first, then send the token the confirmation panel carried. */
async function confirmed(pedir, ruta, cuerpo, extra = {}) {
  const question = await pedir("POST", ruta, { ...cuerpo, confirmar: undefined }, extra);
  return pedir("POST", ruta, { ...cuerpo, visto: seenTokenOf(question.cuerpo) }, extra);
}
const encender = (pedir, agente, extra = {}) => (extra.confirmar === "1" ? confirmed(pedir, RUTAS.agentesEncender, { agente, ...extra }) : pedir("POST", RUTAS.agentesEncender, { agente, ...extra }));
const apagar = (pedir, agente, extra = {}) => (extra.confirmar === "1" ? confirmed(pedir, RUTAS.agentesApagar, { agente, ...extra }) : pedir("POST", RUTAS.agentesApagar, { agente, ...extra }));
const rowOf = (html, id) => new RegExp(`<li class="age-fila" data-agente="${id}">[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";

test("the contract lists the same agents, in the same order, as the action", () => {
  assert.deepEqual([...AGENTES_DEL_HOGAR], [...IDS_DE_AGENTES]);
});

test("opening Tu registro shows the three agents off and reads launchd without turning anything on", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const r = await pedir("GET", RUTAS.registro);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(r.cuerpo, id), /Apagado/);
    assert.match(r.cuerpo, /Lo que corre solo/);
    const calls = e.log().trim().split("\n");
    assert.equal(calls.length, 3);
    assert.ok(calls.every((l) => l.startsWith("print gui/501/")), calls.join("|"));
    for (const id of ["avisos", "cfo", "junta"]) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("enabling asks first: the confirmation says what it does, how often and what goes to Claude, and runs nothing", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const junta = await encender(pedir, "junta");
    assert.equal(junta.codigo, 200);
    assert.match(junta.cuerpo, /¿Encender la junta del CFO\?/);
    assert.match(junta.cuerpo, /los lunes a las 8:00/);
    assert.match(junta.cuerpo, /Sólo viajan los agregados que admite el filtro del asesor, nunca tus movimientos ni tus estados de cuenta/);
    assert.match(junta.cuerpo, /qué cortes y pagos vienen/);
    const cfo = await encender(pedir, "cfo");
    assert.match(cfo.cuerpo, /todos los días a las 7:30/);
    assert.match(cfo.cuerpo, /No manda nada a Claude/);
    const avisos = await encender(pedir, "avisos", { dias: "5" });
    assert.match(avisos.cuerpo, /todos los días a las 9:00, con 5 días de anticipación/);
    assert.doesNotMatch(e.log(), /bootstrap/);
    for (const id of ["avisos", "cfo", "junta"]) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("confirmed enable installs from FINCO_CARPETA with the app's node, mode 0600, and disable removes it", async () => {
  await withApp({}, async ({ e, pedir }) => {
    for (const [id, extra] of [["avisos", { dias: "5" }], ["cfo", {}], ["junta", {}]]) {
      const r = await encender(pedir, id, { confirmar: "1", ...extra });
      assert.equal(r.codigo, 200, r.cuerpo);
      const texto = readFileSync(e.plist(id), "utf8");
      assert.ok(texto.includes(`<string>${process.execPath}</string>`), "the app's node runs the job");
      assert.ok(texto.includes(`${e.inUse}/scripts/`), "the job runs the folder's scripts");
      assert.doesNotMatch(texto, /@@/);
      assert.equal(statSync(e.plist(id)).mode & 0o777, 0o600);
      assert.ok(e.isLoaded(id));
    }
    assert.match(readFileSync(e.plist("avisos"), "utf8"), /<string>--dias<\/string><string>5<\/string>/);
    assert.match(readFileSync(e.plist("junta"), "utf8"), new RegExp(`<key>PATH</key><string>[^<]*${e.bin}[^<]*</string>`), "the meeting's PATH reaches claude");
    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(pagina, id), /Encendido/);
    assert.match(rowOf(pagina, "avisos"), /con 5 días de anticipación/);

    for (const id of ["avisos", "cfo", "junta"]) {
      const preguntaDeApagar = (await apagar(pedir, id)).cuerpo;
      assert.match(preguntaDeApagar, /¿Apagar/);
      assert.match(preguntaDeApagar, /Hoy corre solo (todos los días a las \d+:\d\d|los lunes a las 8:00)/);
      assert.ok(e.isLoaded(id), "asking does not turn it off");
      assert.equal((await apagar(pedir, id, { confirmar: "1" })).codigo, 200);
      assert.equal(e.isLoaded(id), false);
      assert.equal(existsSync(e.plist(id)), false);
    }
    assert.match(e.log(), /bootout gui\/501\/com\.finanzas-control\.cfo-junta/);
  });
});

test("the guards of the ops scripts hold: days 1–14, no second install, claude required, the folder must carry the code", async () => {
  await withApp({ withClaude: false }, async ({ e, pedir, ctx }) => {
    for (const dias of ["0", "15", "abc"]) {
      const r = await encender(pedir, "avisos", { confirmar: "1", dias });
      assert.equal(r.codigo, 409);
      assert.match(r.cuerpo, /los días de anticipación van de 1 a 14/);
    }
    assert.match((await encender(pedir, "junta", { confirmar: "1" })).cuerpo, /no encuentro el programa claude/);
    assert.equal(existsSync(e.plist("junta")), false);
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const second = await encender(pedir, "cfo", { confirmar: "1" });
    assert.equal(second.codigo, 409);
    assert.match(second.cuerpo, /ya hay uno instalado/);
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, 1);
    const vacia = join(e.t, "vacia"); mkdirSync(vacia);
    const sinCodigo = await confirmed(pedir, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1" }, { agentes: e.deps({ carpeta: vacia }) });
    assert.match(sinCodigo.cuerpo, /no encuentro el código de finco/);
    assert.equal(existsSync(e.plist("avisos")), false);
    assert.equal(ctx.agentes.carpeta, e.inUse);
  });
});

test("a launchctl that is missing reads ⊘, offers no switch and a confirmed enable changes nothing", async () => {
  await withApp({ withLaunchctl: false }, async ({ e, pedir }) => {
    const r = await pedir("GET", RUTAS.registro);
    for (const id of ["avisos", "cfo", "junta"]) {
      assert.match(rowOf(r.cuerpo, id), /⊘ No pude mirar/);
      assert.doesNotMatch(rowOf(r.cuerpo, id), /<form/);
    }
    const intento = await encender(pedir, "cfo", { confirmar: "1" });
    assert.equal(intento.codigo, 409);
    assert.match(intento.cuerpo, /no pude mirar el estado en esta Mac/);
    assert.equal(existsSync(e.plist("cfo")), false);
  });
});

test("an agent installed from another folder is named and offered a change; confirming moves it and keeps the days", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "7" }, { agentes: fromOther })).codigo, 200);
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.other}/scripts/avisos.mjs`));

    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    assert.ok(rowOf(pagina, "avisos").includes(`<code>${e.other}</code>`), "names the other folder");
    assert.match(rowOf(pagina, "avisos"), /Cambiar a esta carpeta/);
    assert.equal((await encender(pedir, "avisos", { confirmar: "1" })).codigo, 409, "without asking for the change a second install is refused");

    const question = await encender(pedir, "avisos", { cambiar: "1" });
    assert.ok(question.cuerpo.includes(`<code>${e.other}</code>`) && question.cuerpo.includes(`<code>${e.inUse}</code>`));
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.other}/scripts`), "asking changes nothing");

    const hecho = await encender(pedir, "avisos", { cambiar: "1", confirmar: "1" });
    assert.equal(hecho.codigo, 200, hecho.cuerpo);
    const texto = readFileSync(e.plist("avisos"), "utf8");
    assert.ok(texto.includes(`${e.inUse}/scripts/avisos.mjs`) && !texto.includes(e.other));
    assert.match(texto, /<string>--dias<\/string><string>7<\/string>/);
    assert.ok(e.isLoaded("avisos"));
    assert.doesNotMatch(rowOf((await pedir("GET", RUTAS.registro)).cuerpo, "avisos"), /otra carpeta/);
  });
});

test("only the captain on the Mac reaches the routes, and a window without launchd access draws no block", async () => {
  for (const ruta of [RUTAS.agentesEncender, RUTAS.agentesApagar]) {
    assert.equal(claseDeRuta("POST", ruta, {}), "solo-mac");
    for (const rol of ["escritura", "lectura"]) assert.equal(permiteClase(rol, "solo-mac"), false);
  }
  await withApp({}, async ({ e, pedir }) => {
    const sin = await pedir("GET", RUTAS.registro, {}, { agentes: undefined });
    assert.doesNotMatch(sin.cuerpo, /Lo que corre solo/);
    const refused = await pedir("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: undefined });
    assert.equal(refused.codigo, 409);
    assert.equal(e.log(), "");
  });
});

test("a launchctl that answers with an error is ⊘, not «off»: nothing is written and nothing installed is deleted", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const before = readFileSync(e.plist("cfo"), "utf8");
    e.flip("FALLA");
    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(pagina, id), /⊘ No pude mirar/);
    const apagado = await apagar(pedir, "cfo", { confirmar: "1" });
    assert.equal(apagado.codigo, 409);
    assert.match(apagado.cuerpo, /no pude mirar el estado en esta Mac/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), before, "the installed plist is untouched");
    const encendido = await encender(pedir, "avisos", { confirmar: "1" });
    assert.equal(encendido.codigo, 409);
    assert.equal(existsSync(e.plist("avisos")), false);
    assert.doesNotMatch(e.log(), /bootout/);
  });
});

test("a plist nobody loaded is named with its folder and days, refuses a new install and is removed on request", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "avisos", { confirmar: "1", dias: "6" })).codigo, 200);
    rmSync(join(e.t, "estado", ETIQUETAS.avisos));
    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    assert.match(rowOf(pagina, "avisos"), /Apagado/);
    assert.ok(rowOf(pagina, "avisos").includes(`<code>${e.inUse}</code>`) && /con 6 días de anticipación/.test(rowOf(pagina, "avisos")));
    assert.equal((await encender(pedir, "avisos", { confirmar: "1" })).codigo, 409);
    assert.equal((await apagar(pedir, "avisos", { confirmar: "1" })).codigo, 200);
    assert.equal(existsSync(e.plist("avisos")), false);
  });
});

test("a change that does not load puts the old job back, and one that launchd cannot confirm keeps the new plist and says so", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    const viejo = readFileSync(e.plist("cfo"), "utf8");
    e.flip("NOCARGA", `${e.inUse}/scripts/cfo.mjs`);
    const fallo = await encender(pedir, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(fallo.codigo, 409);
    assert.match(fallo.cuerpo, /el anterior volvió a quedar encendido como estaba/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), viejo, "the old plist is back as it was");
    assert.ok(e.isLoaded("cfo"), "and loaded again");
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), [], "no candidate file is left behind");
    rmSync(join(e.t, "estado", "NOCARGA"));

    e.flip("INCIERTO");
    const incierto = await encender(pedir, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(incierto.codigo, 409);
    assert.match(incierto.cuerpo, /la Mac no dijo en qué estado quedó/);
    assert.ok(readFileSync(e.plist("cfo"), "utf8").includes(`${e.inUse}/scripts/cfo.mjs`), "the replacement stays on disk: it may well be loaded");
  });
});

test("a confirmation made from a state that has since changed is asked again instead of acting", async () => {
  await withApp({}, async ({ e, pedir, ctx }) => {
    const question = await encender(pedir, "cfo");
    const visto = seenTokenOf(question.cuerpo);
    assert.ok(visto);
    // Another window turns it on while this one still shows the question.
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const stale = await pedir("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1", visto });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    const withoutToken = await pedir("POST", RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" });
    assert.match(withoutToken.cuerpo, /algo cambió mientras decidías/);
    assert.ok(e.isLoaded("cfo"), "a stale confirmation turned nothing off");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, 1);
    assert.equal(ctx.agentes.carpeta, e.inUse);
  });
});

test("the job runs on the package's node and with a PATH that reaches claude and the statement readers when the app was opened from the Finder", async () => {
  await withApp({ claudeAt: ".local/bin" }, async ({ e, pedir }) => {
    const pkgBin = join(e.t, "finco.app", "Contents", "Resources", "bin"), readers = join(e.t, "readers");
    mkdirSync(pkgBin, { recursive: true }); mkdirSync(readers);
    writeFileSync(join(pkgBin, "..", "..", "Info.plist"), "<plist><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></plist>");
    symlinkSync(process.execPath, join(pkgBin, "node"));
    for (const p of ["pdftotext", "tesseract"]) { writeFileSync(join(readers, p), "#!/bin/sh\n"); chmodSync(join(readers, p), 0o755); }
    // No injected node: the app finds the package's on its PATH, as when it is opened from the Finder.
    const { node: _inyectado, ...withoutNode } = e.deps({ env: { PATH: `${pkgBin}:${readers}:${e.bin}:/usr/bin:/bin` } });
    const finder = { agentes: withoutNode };
    for (const id of ["cfo", "junta"]) assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: id, confirmar: "1" }, finder)).codigo, 200, id);
    const cfo = readFileSync(e.plist("cfo"), "utf8"), junta = readFileSync(e.plist("junta"), "utf8");
    for (const texto of [cfo, junta]) assert.ok(texto.includes(`<string>${join(pkgBin, "node")}</string>`), "the package's node runs the job");
    assert.ok(new RegExp(`<key>PATH</key><string>${pkgBin}:[^<]*${readers}[^<]*:/usr/bin`).test(cfo), "the CFO reaches pdftotext and tesseract");
    assert.ok(junta.includes(`${e.home}/.local/bin`), "the meeting reaches claude where its installer put it");
  });
});

test("«Lo que corre solo» stays on every page of Tu registro and is hidden from a role that cannot use it", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const sinFicha = await pedir("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "no existe" });
    assert.equal(sinFicha.codigo, 409);
    assert.match(sinFicha.cuerpo, /Lo que corre solo/);
    const before = e.log();
    const pareja = await pedir("GET", RUTAS.registro, {}, { persona: { persona: "pareja", nombre: "Pareja sint", rol: "escritura" } });
    assert.doesNotMatch(pareja.cuerpo, /Lo que corre solo/);
    assert.equal(e.log(), before, "launchd is not asked for a role that cannot use the block");
    const capitan = await pedir("GET", RUTAS.registro, {}, { persona: { persona: "titular", nombre: "Titular sint", rol: "capitan" } });
    assert.match(capitan.cuerpo, /Lo que corre solo/);
  });
});

test("a node that is not the package's is refused, and a restore that fails is told apart from one that worked", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const { node: _inyectado, ...ajeno } = e.deps();
    const r = await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: ajeno });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /no identifico el programa de finco/);
    assert.equal(existsSync(e.plist("cfo")), false);

    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    // Neither the new nor the old plist loads: the old one cannot be put back, and the page does not say it was.
    e.flip("NOCARGA", "/scripts/cfo.mjs");
    const sinVolver = await encender(pedir, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(sinVolver.codigo, 409);
    assert.match(sinVolver.cuerpo, /no pude volver a dejar el anterior/);
    assert.doesNotMatch(sinVolver.cuerpo, /volvió a quedar encendido/);
  });
});

test("turning off says how often it runs and what stops going to Claude, and a leftover file is called what it is", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "junta", { confirmar: "1" })).codigo, 200);
    const question = (await apagar(pedir, "junta")).cuerpo;
    assert.match(question, /Hoy corre solo los lunes a las 8:00/);
    assert.match(question, /Deja de pedirle a Claude estas consultas: .*qué cortes y pagos vienen/);
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    assert.match((await apagar(pedir, "cfo")).cuerpo, /No manda nada a Claude/);
    rmSync(join(e.t, "estado", ETIQUETAS.cfo));
    const suelto = (await apagar(pedir, "cfo")).cuerpo;
    assert.match(suelto, /quedó de un intento anterior y no corre/);
    assert.doesNotMatch(suelto, /Hoy corre solo/);
  });
});

test("only the finco bundle counts as the package, and an install that another instance rewrote is neither overwritten nor restored over", async () => {
  await withApp({}, async ({ e, pedir }) => {
    // Another app's `bin` with a node inside, ending the same way, is not finco's.
    const foreignBin = join(e.t, "otra.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"), "<plist><dict><key>CFBundleIdentifier</key><string>com.otra.app</string></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);

    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    e.flip("AJENO");
    const before = e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length;
    const cambio = await encender(pedir, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(cambio.codigo, 409);
    assert.match(cambio.cuerpo, /otra instalación cambió el archivo/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), "ajeno", "the other install's file is untouched");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, before, "nothing was bootstrapped over it");
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), []);
  });
});

test("an unload launchd cannot confirm is ⊘ and keeps the plist; a stop of a job whose plist is gone does not invent its schedule", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    rmSync(e.plist("cfo"));
    assert.match((await apagar(pedir, "cfo")).cuerpo, /Hoy corre solo con un horario que no pude comprobar/);
    assert.equal((await encender(pedir, "junta", { confirmar: "1" })).codigo, 200);
    e.flip("FALLA_TRAS_BOOTOUT");
    const r = await apagar(pedir, "junta", { confirmar: "1" });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /la Mac no dijo en qué estado quedó/);
    assert.ok(existsSync(e.plist("junta")), "the plist stays: nobody knows whether the job is still loaded");
  });
});

test("a plist removed while the change runs is not recreated or loaded, and is not called another install's", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ carpeta: e.other }) })).codigo, 200);
    e.flip("QUITA");
    const before = e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length;
    const r = await encender(pedir, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /no pude confirmar que el archivo siga siendo el anterior/);
    assert.doesNotMatch(r.cuerpo, /otra instalación/);
    assert.equal(existsSync(e.plist("cfo")), false, "the removed file is not written back");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, before);
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), []);
  });
});

test("only the identifier key names the bundle: the finco identity under another key is not the package", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const foreignBin = join(e.t, "mixta.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"),
      "<plist><dict><key>CFBundleIdentifier</key><string>com.otra.app</string><key>CFBundleURLName</key><string>local.finco.instalable</string></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);
    assert.equal(e.log().includes("bootstrap"), false);
  });
});

test("a schedule the screen cannot state in full is called unverified, and a template changed after the question is asked again", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const template = join(e.inUse, "ops", "com.finanzas-control.cfo.plist.plantilla");
    const original = readFileSync(template, "utf8");
    writeFileSync(template, original.replace(/<key>Minute<\/key>\s*<integer>\d+<\/integer>/, ""));
    const question = await encender(pedir, "cfo");
    assert.match(question.cuerpo, /con un horario que no pude comprobar/);
    assert.doesNotMatch(question.cuerpo, /null|undefined/);

    writeFileSync(template, original);
    const visto = seenTokenOf((await encender(pedir, "cfo")).cuerpo);
    writeFileSync(template, original.replace(/(<key>Hour<\/key>\s*<integer>)\d+/, (_m, key) => `${key}23`));
    const stale = await pedir("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1", visto });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    assert.equal(e.log().includes("bootstrap"), false, "the confirmed schedule is the one applied: a different one is not installed");
  });
});

test("a leftover plist swapped for another with the same folder and days after the question is not the one removed", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "avisos", { confirmar: "1", dias: "6" })).codigo, 200);
    rmSync(join(e.t, "estado", ETIQUETAS.avisos));
    const question = await apagar(pedir, "avisos");
    const seen = seenTokenOf(question.cuerpo);
    writeFileSync(e.plist("avisos"), readFileSync(e.plist("avisos"), "utf8").replace("<key>RunAtLoad</key>", "<!-- replaced -->\n<key>RunAtLoad</key>"));
    const stale = await pedir("POST", RUTAS.agentesApagar, { agente: "avisos", confirmar: "1", visto: seen });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes("<!-- replaced -->"), "the replacement stays");
  });
});

test("a schedule that is not one daily or weekly interval is never described as one, turning on or off", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const template = join(e.inUse, "ops", "com.finanzas-control.cfo.plist.plantilla");
    const original = readFileSync(template, "utf8");
    for (const [label, mutated] of [
      ["a day of the month", original.replace("<key>Hour</key>", "<key>Day</key><integer>1</integer><key>Hour</key>")],
      ["a fixed interval", original.replace("<key>RunAtLoad</key>", "<key>StartInterval</key><integer>60</integer><key>RunAtLoad</key>")],
      ["a weekday out of range", original.replace("<key>Hour</key>", "<key>Weekday</key><integer>9</integer><key>Hour</key>")],
    ]) {
      writeFileSync(template, mutated);
      const question = (await encender(pedir, "cfo")).cuerpo;
      assert.match(question, /con un horario que no pude comprobar/, label);
      assert.doesNotMatch(question, /todos los días a las/, label);
    }
    writeFileSync(template, original);
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const installed = readFileSync(e.plist("cfo"), "utf8");
    writeFileSync(e.plist("cfo"), installed.replace("<key>Hour</key>", "<key>Day</key><integer>1</integer><key>Hour</key>"));
    assert.match((await apagar(pedir, "cfo")).cuerpo, /con un horario que no pude comprobar/);
    const ack = await encender(pedir, "junta", { confirmar: "1" });
    assert.equal(ack.codigo, 200);
    assert.match(ack.cuerpo, /La junta del CFO quedó encendida\./);
    assert.doesNotMatch(ack.cuerpo, /cada lunes|cada día/, "the acknowledgement states no schedule of its own");
  });
});

test("the identity under a nested dictionary does not name the package", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const foreignBin = join(e.t, "anidada.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"),
      "<plist><dict><key>Extra</key><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(pedir, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);
  });
});

test("two finco windows never change the same agent at once, and a lock left by a dead process is taken over", async () => {
  await withApp({}, async ({ e, pedir }) => {
    const lock = `${e.plist("cfo")}.lock`;
    mkdirSync(lock);
    writeFileSync(join(lock, "pid"), String(process.pid));
    const busy = await encender(pedir, "cfo", { confirmar: "1" });
    assert.equal(busy.codigo, 409);
    assert.match(busy.cuerpo, /otra ventana de finco está cambiando este agente/);
    assert.equal(e.log().includes("bootstrap"), false);
    assert.equal(existsSync(e.plist("cfo")), false);
    writeFileSync(join(lock, "pid"), String(spawnSync(process.execPath, ["-e", ""]).pid));
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    assert.equal(existsSync(lock), false, "the lock is released");
  });
});

test("a plist that cannot be read is not described as gone or unloaded: turning off touches nothing", async () => {
  await withApp({}, async ({ e, pedir }) => {
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    chmodSync(e.plist("cfo"), 0o000);
    try {
      const r = await apagar(pedir, "cfo", { confirmar: "1" });
      assert.equal(r.codigo, 409);
      assert.match(r.cuerpo, /no pude leer el archivo de este agente/);
      assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");
      assert.ok(e.isLoaded("cfo"));
    } finally { chmodSync(e.plist("cfo"), 0o600); }
  });
});

test("after the job is unloaded, a plist that stays or cannot be read afterwards is told as what the file did", async () => {
  await withApp({}, async ({ e, pedir, ctx }) => {
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const stays = await confirmed(pedir, RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ remove: () => {} }) });
    assert.equal(stays.codigo, 409);
    assert.match(stays.cuerpo, /el agente está apagado, pero en la ruta de su archivo sigue habiendo un archivo/);
    assert.doesNotMatch(stays.cuerpo, /descargué|no pude descargarlo/);
    assert.equal(e.isLoaded("cfo"), false, "the job is unloaded");
    // A directory in its place afterwards: not a regular file, so it can be neither confirmed gone nor read, and it never blocks.
    const unreadable = await confirmed(pedir, RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ remove: (f) => { rmSync(f); mkdirSync(f); } }) });
    assert.match(unreadable.cuerpo, /no pude comprobar qué hay ahora en la ruta de su archivo/);
    assert.doesNotMatch(unreadable.cuerpo, /descargué|no lo toqué|desapareció/);
  });
});

test("a plist that is not a regular file is not read, so reading the agents does not wait on it", async () => {
  await withApp({}, async ({ e }) => {
    execFileSync("mkfifo", [e.plist("avisos")]);
    // A child process with a time limit: a regression leaves the child blocked on the FIFO and fails here instead of hanging the suite.
    const child = spawnSync(process.execPath, ["--input-type=module", "-e",
      `import { leer } from ${JSON.stringify(new URL("./agentes-disco.mjs", import.meta.url).href)};
       const r = leer(JSON.parse(process.argv[1]));
       console.log(JSON.stringify(r.agentes.map((a) => [a.id, a.estado])));`, JSON.stringify(e.deps())],
      { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
    assert.equal(child.error, undefined, "the read finished within its limit");
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), [["avisos", "apagado"], ["cfo", "apagado"], ["junta", "apagado"]]);
  });
});
