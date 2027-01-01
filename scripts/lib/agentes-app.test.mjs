// tanda: lenta
// «Lo que corre solo» de Tu registro: avisos, CFO and junta turned on and off from the app. Intent: the captain's
// goal for this block — state read from launchd (on, off or ⊘), on/off only after a confirmation that says what it does,
// how often and what goes to Claude, the same guards as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, install from
// FINCO_CARPETA with the app's node, an agent installed from another folder is named and can be changed, nothing turns
// on by itself, and only the captain on the Mac can use it.
// SYNTHETIC: a stand-in launchctl and plutil under a temporary HOME; the real LaunchAgents and launchd are never touched.
import { removePrivateLog } from "../../tests/herramientas/registro-de-escritura-propio.mjs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { AGENTES_DEL_HOGAR } from "./app-local/contrato-agentes.mjs";
import { IDS_DE_AGENTES, agentes } from "./acciones/agentes.mjs";
import { lineasDeCondiciones } from "./asesor/condiciones.mjs";
import { leerConfirmacion } from "./asesor/condiciones-disco.mjs";
import { esc } from "./pagina-local.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { claveDeRecurso, retirarCandadoHuerfano, rutaDelCandado, tomarCandados } from "./candado-escritura.mjs";
import { RUTA_REGISTRO, autorDeEscritura, conEscritura, recursosDeApp } from "./escritura-real.mjs";
import { permiteClase } from "./personas-hogar.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";
import { redDeUtileria } from "../../tests/herramientas/red-de-utileria.mjs";
import { countFilledButtons } from "../../tests/herramientas/arnes-reglas.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
after(removePrivateLog);
const TODAY = "2026-10-08";
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const MAINTENANCE = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const LABELS = { avisos: "com.finanzas-control.avisos", cfo: "com.finanzas-control.cfo", junta: "com.finanzas-control.cfo-junta" };

/** A finco folder with the scripts and templates an install reads; the scripts themselves are never run. */
function folder(t, name) {
  const d = join(t, name);
  mkdirSync(join(d, "scripts"), { recursive: true });
  cpSync(join(ROOT, "ops"), join(d, "ops"), { recursive: true });
  for (const s of ["avisos.mjs", "cfo.mjs", "cfo-junta.mjs"]) writeFileSync(join(d, "scripts", s), "");
  return d;
}

function sandbox({ withClaude = true, withLaunchctl = true, claudeAt = null } = {}) {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "agentes-app-")));
  const home = join(t, "home"), bin = join(t, "bin"), stateDir = join(t, "estado"), calls = join(t, "calls.log");
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  mkdirSync(bin); mkdirSync(stateDir);
  // «Loaded» = a file named after the label exists; `print` of anything else fails the way launchd does.
  // «Loaded» = a file named after the label exists, and `print` shows its plist one string per line the way launchd
  // lists the program arguments; anything else fails with 113 like a service launchd does not know.
  // Switches a test flips by creating a file in `stateDir`: FALLA (print answers 1, as when launchd is sick),
  // NOCARGA (bootstrap refuses a plist that holds the text in that file), INCIERTO (print fails once bootstrap ran),
  // FALLA_TRAS_BOOTOUT (print fails once bootout ran), AJENO (another install rewrites the cfo plist during bootout),
  // QUITA (another install removes it during bootout).
  if (withLaunchctl) writeFileSync(join(bin, "launchctl"), `#!/bin/sh
echo "$*" >> "${calls}"
case "$1" in
  print) [ -f "${stateDir}/FALLA" ] && exit 1; [ -f "${stateDir}/\${2##*/}" ] || exit 113; tr '<>' '\n\n' < "${stateDir}/\${2##*/}" ;;
  bootstrap) if [ -f "${stateDir}/NOCARGA" ] && grep -qF "$(cat "${stateDir}/NOCARGA")" "$3"; then exit 5; fi
    cp "$3" "${stateDir}/$(basename "$3" .plist)"; [ -f "${stateDir}/INCIERTO" ] && touch "${stateDir}/FALLA"; exit 0 ;;
  bootout) rm -f "${stateDir}/\${2##*/}"; [ -f "${stateDir}/FALLA_TRAS_BOOTOUT" ] && touch "${stateDir}/FALLA"
    [ -f "${stateDir}/QUITA" ] && rm -f "${home}/Library/LaunchAgents/com.finanzas-control.cfo.plist"
    [ -f "${stateDir}/AJENO" ] && printf ajeno > "${home}/Library/LaunchAgents/com.finanzas-control.cfo.plist"; exit 0 ;;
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
  const deps = (overrides = {}) => ({ home, carpeta: inUse, env: { PATH: withLaunchctl ? `${bin}:/usr/bin:/bin` : bin }, uid: 501, node: process.execPath, sitiosDeClaude: [], dirAsesor: join(t, "asesor"), ...overrides });
  const plist = (id) => join(home, "Library/LaunchAgents", `${LABELS[id]}.plist`);
  const log = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
  const flip = (name, content = "") => writeFileSync(join(stateDir, name), content);
  return { t, home, bin, inUse, other, deps, plist, log, flip, isLoaded: (id) => existsSync(join(stateDir, LABELS[id])), cleanup: () => rmSync(t, { recursive: true, force: true }) };
}

function householdDir() {
  const dir = mkdtempSync(join(tmpdir(), "agentes-hogar-"));
  execFileSync("node", [MAINTENANCE, "set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
    { cwd: ROOT, input: "3000\n", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  return dir;
}

async function withApp(options, fn) {
  const e = sandbox(options), dir = householdDir();
  try {
    const ctx = {
      rutas: { db: join(dir, "l.sqlite"), sesiones: join(dir, "s.jsonl"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: TODAY, apagar() {}, agentes: e.deps(),
      aparatos: { puerta: async () => ({ estado: "apagada", programa: null }), correr: redDeUtileria() },
    };
    const request = (method, route, body = {}, overrides = {}) => manejar({ metodo: method, ruta: route, cuerpo: body, consulta: {}, ctx: { ...ctx, ...overrides } });
    await fn({ e, request, ctx });
  } finally { e.cleanup(); rmSync(dir, { recursive: true, force: true }); }
}

const seenTokenOf = (html) => /name="visto" value="([^"]+)"/.exec(html)?.[1];
/** A confirmed POST the way the browser makes it: ask first, then send the token the confirmation panel carried. */
async function confirmed(request, route, body, overrides = {}) {
  const question = await request("POST", route, { ...body, confirmar: undefined }, overrides);
  // Turning the junta on needs the person's word about the account setting; a test that is not about it gives it, one that is passes `ajuste_apagado: ""`.
  const word = body.agente === "junta" && !("ajuste_apagado" in body) ? { ajuste_apagado: "1" } : {};
  return request("POST", route, { ...body, ...word, visto: seenTokenOf(question.cuerpo) }, overrides);
}
const turnOn = (request, agent, overrides = {}) => (overrides.confirmar === "1" ? confirmed(request, RUTAS.agentesEncender, { agente: agent, ...overrides }) : request("POST", RUTAS.agentesEncender, { agente: agent, ...overrides }));
const turnOff = (request, agent, overrides = {}) => (overrides.confirmar === "1" ? confirmed(request, RUTAS.agentesApagar, { agente: agent, ...overrides }) : request("POST", RUTAS.agentesApagar, { agente: agent, ...overrides }));
/** The resource the write lock names for a service: the launchd service, never a plist path or a HOME. */
const serviceOf = (id) => join("/", "gui", "501", LABELS[id]);
const rowOf = (html, id) => new RegExp(`<li class="age-fila" data-agente="${id}">[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";

test("the contract lists the same agents, in the same order, as the action", () => {
  assert.deepEqual([...AGENTES_DEL_HOGAR], [...IDS_DE_AGENTES]);
});

test("opening Tu registro shows the three agents off, each «Encender…» bordered, and reads launchd without turning anything on", async () => {
  await withApp({}, async ({ e, request }) => {
    const r = await request("GET", RUTAS.registro);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(r.cuerpo, id), /Apagado/);
    assert.ok(countFilledButtons(r.cuerpo) <= 1, `${countFilledButtons(r.cuerpo)} filled buttons: «Encender…» is the first of two steps`);
    assert.match(r.cuerpo, /Lo que corre solo/);
    const calls = e.log().trim().split("\n");
    // Three agents of this installation, plus only the other row's junta label that the panel «Lo que sale de esta Mac» reads.
    assert.equal(calls.length, 4, calls.join("|"));
    assert.equal(calls[3], "print gui/501/com.finanzas-control.2.cfo-junta");
    assert.ok(calls.every((l) => l.startsWith("print gui/501/")), calls.join("|"));
    for (const id of ["avisos", "cfo", "junta"]) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("enabling asks first: the confirmation says what it does, how often and what goes to Claude, and runs nothing", async () => {
  await withApp({}, async ({ e, request }) => {
    const junta = await turnOn(request, "junta");
    assert.equal(junta.codigo, 200);
    assert.match(junta.cuerpo, /¿Encender la junta del CFO\?/);
    assert.match(junta.cuerpo, /los lunes a las 8:00/);
    assert.match(junta.cuerpo, /Sólo viajan los agregados que admite el filtro del asesor, nunca tus movimientos ni tus estados de cuenta/);
    assert.match(junta.cuerpo, /qué cortes y pagos vienen/);
    const cfo = await turnOn(request, "cfo");
    assert.match(cfo.cuerpo, /todos los días a las 7:30/);
    assert.match(cfo.cuerpo, /No manda nada a Claude/);
    const avisos = await turnOn(request, "avisos", { dias: "5" });
    assert.match(avisos.cuerpo, /todos los días a las 9:00, con 5 días de anticipación/);
    assert.doesNotMatch(e.log(), /bootstrap/);
    for (const id of ["avisos", "cfo", "junta"]) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("a list of installations that becomes unreadable with the window open still draws «Tu registro», with the switches unavailable", async () => {
  const lista = join(mkdtempSync(join(tmpdir(), "lista-rota-")), "instalaciones.json");
  chmodSync(dirname(lista), 0o700);
  writeFileSync(lista, "{no es json", { mode: 0o600 });
  const antes = process.env.FC_LISTA_INSTALACIONES;
  process.env.FC_LISTA_INSTALACIONES = lista;
  try {
    await withApp({}, async ({ e, request }) => {
      const r = await request("GET", RUTAS.registro);
      assert.equal(r.codigo, 200, JSON.stringify(r.errores));
      assert.match(r.cuerpo, /Lo que corre solo/);
      for (const id of ["avisos", "cfo", "junta"]) assert.equal(rowOf(r.cuerpo, id), "", "no switch is drawn without a row");
      assert.equal(e.log().trim(), "", "launchd is asked nothing about any row while the list cannot say whose window this is");
    });
  } finally { if (antes === undefined) delete process.env.FC_LISTA_INSTALACIONES; else process.env.FC_LISTA_INSTALACIONES = antes; rmSync(dirname(lista), { recursive: true, force: true }); }
});

test("confirmed enable installs from FINCO_CARPETA with the app's node, mode 0600, and disable removes it", async () => {
  await withApp({}, async ({ e, request }) => {
    for (const [id, extra] of [["avisos", { dias: "5" }], ["cfo", {}], ["junta", {}]]) {
      const r = await turnOn(request, id, { confirmar: "1", ...extra });
      assert.equal(r.codigo, 200, r.cuerpo);
      const text = readFileSync(e.plist(id), "utf8");
      assert.ok(text.includes(`<string>${process.execPath}</string>`), "the app's node runs the job");
      assert.ok(text.includes(`${e.inUse}/scripts/`), "the job runs the folder's scripts");
      assert.doesNotMatch(text, /@@/);
      assert.equal(statSync(e.plist(id)).mode & 0o777, 0o600);
      assert.ok(e.isLoaded(id));
    }
    assert.match(readFileSync(e.plist("avisos"), "utf8"), /<string>--dias<\/string><string>5<\/string>/);
    assert.match(readFileSync(e.plist("junta"), "utf8"), new RegExp(`<key>PATH</key><string>[^<]*${e.bin}[^<]*</string>`), "the meeting's PATH reaches claude");
    const page = (await request("GET", RUTAS.registro)).cuerpo;
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(page, id), /Encendido/);
    assert.match(rowOf(page, "avisos"), /su archivo guardado dice 5 días de anticipación/);

    for (const id of ["avisos", "cfo", "junta"]) {
      const turnOffQuestion = (await turnOff(request, id)).cuerpo;
      assert.match(turnOffQuestion, /¿Apagar/);
      assert.match(turnOffQuestion, /Según su archivo guardado, [^;]+ corre solo (todos los días a las \d+:\d\d|los lunes a las 8:00); no comprobé que launchd lo corra así/);
      assert.ok(e.isLoaded(id), "asking does not turn it off");
      assert.equal((await turnOff(request, id, { confirmar: "1" })).codigo, 200);
      assert.equal(e.isLoaded(id), false);
      assert.equal(existsSync(e.plist(id)), false);
    }
    assert.match(e.log(), /bootout gui\/501\/com\.finanzas-control\.cfo-junta/);
  });
});

test("the guards of the ops scripts hold: days 1–14, no second install, claude required, the folder must carry the code", async () => {
  await withApp({ withClaude: false }, async ({ e, request, ctx }) => {
    for (const days of ["0", "15", "abc"]) {
      const r = await turnOn(request, "avisos", { confirmar: "1", dias: days });
      assert.equal(r.codigo, 409);
      assert.match(r.cuerpo, /los días de anticipación van de 1 a 14/);
    }
    assert.match((await turnOn(request, "junta", { confirmar: "1" })).cuerpo, /no encuentro el programa claude/);
    assert.equal(existsSync(e.plist("junta")), false);
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    // Already on: the page offers no second «Sí, encender», and the act itself, even with a token read now, refuses a second install.
    assert.doesNotMatch((await turnOn(request, "cfo")).cuerpo, /Sí, encender/);
    const second = await agentes.encender("cfo", { visto: (await agentes.preguntar("cfo", "encender", ctx.agentes, {})).visto }, ctx.agentes);
    assert.equal(second.motivo, "ya-existe");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, 1);
    const emptyDir = join(e.t, "vacia"); mkdirSync(emptyDir);
    const noCode = await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1" }, { agentes: e.deps({ carpeta: emptyDir }) });
    assert.match(noCode.cuerpo, /no encuentro el código de finco/);
    assert.equal(existsSync(e.plist("avisos")), false);
    assert.equal(ctx.agentes.carpeta, e.inUse);
  });
});

test("a launchctl that is missing reads ⊘, offers no switch and a confirmed enable changes nothing", async () => {
  await withApp({ withLaunchctl: false }, async ({ e, request }) => {
    const r = await request("GET", RUTAS.registro);
    for (const id of ["avisos", "cfo", "junta"]) {
      assert.match(rowOf(r.cuerpo, id), /⊘ No pude mirar/);
      assert.doesNotMatch(rowOf(r.cuerpo, id), /<form/);
    }
    const attempt = await turnOn(request, "cfo", { confirmar: "1" });
    assert.equal(attempt.codigo, 409);
    assert.match(attempt.cuerpo, /no pude mirar el estado en esta Mac/);
    assert.equal(existsSync(e.plist("cfo")), false);
  });
});

test("an agent installed from another folder is named and offered a change; confirming moves it and keeps the days", async () => {
  await withApp({}, async ({ e, request }) => {
    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "7" }, { agentes: fromOther })).codigo, 200);
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.other}/scripts/avisos.mjs`));

    const page = (await request("GET", RUTAS.registro)).cuerpo;
    assert.ok(rowOf(page, "avisos").includes(`<code>${e.other}</code>`), "names the other folder");
    assert.match(rowOf(page, "avisos"), /Cambiar a esta carpeta/);
    assert.equal((await turnOn(request, "avisos", { confirmar: "1" })).codigo, 409, "without asking for the change a second install is refused");

    const question = await turnOn(request, "avisos", { cambiar: "1" });
    assert.ok(question.cuerpo.includes(`<code>${e.other}</code>`) && question.cuerpo.includes(`<code>${e.inUse}</code>`));
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.other}/scripts`), "asking changes nothing");

    const done = await turnOn(request, "avisos", { cambiar: "1", confirmar: "1" });
    assert.equal(done.codigo, 200, done.cuerpo);
    const text = readFileSync(e.plist("avisos"), "utf8");
    assert.ok(text.includes(`${e.inUse}/scripts/avisos.mjs`) && !text.includes(e.other));
    assert.match(text, /<string>--dias<\/string><string>7<\/string>/);
    assert.ok(e.isLoaded("avisos"));
    assert.doesNotMatch(rowOf((await request("GET", RUTAS.registro)).cuerpo, "avisos"), /otra carpeta/);
  });
});

test("only the captain on the Mac reaches the routes, and a window without launchd access draws no block", async () => {
  for (const route of [RUTAS.agentesEncender, RUTAS.agentesApagar]) {
    assert.equal(claseDeRuta("POST", route, {}), "solo-mac");
    for (const role of ["escritura", "lectura"]) assert.equal(permiteClase(role, "solo-mac"), false);
  }
  await withApp({}, async ({ e, request }) => {
    const without = await request("GET", RUTAS.registro, {}, { agentes: undefined });
    assert.doesNotMatch(without.cuerpo, /Lo que corre solo/);
    const refused = await request("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: undefined });
    assert.equal(refused.codigo, 409);
    assert.equal(e.log(), "");
  });
});

test("a launchctl that answers with an error is ⊘, not «off»: nothing is written and nothing installed is deleted", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const before = readFileSync(e.plist("cfo"), "utf8");
    e.flip("FALLA");
    const page = (await request("GET", RUTAS.registro)).cuerpo;
    for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(page, id), /⊘ No pude mirar/);
    const turnedOff = await turnOff(request, "cfo", { confirmar: "1" });
    assert.equal(turnedOff.codigo, 409);
    assert.match(turnedOff.cuerpo, /no pude mirar el estado en esta Mac/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), before, "the installed plist is untouched");
    const turnedOn = await turnOn(request, "avisos", { confirmar: "1" });
    assert.equal(turnedOn.codigo, 409);
    assert.equal(existsSync(e.plist("avisos")), false);
    assert.doesNotMatch(e.log(), /bootout/);
  });
});

test("a plist nobody loaded is named with its folder and days, refuses a new install and is removed on request", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "avisos", { confirmar: "1", dias: "6" })).codigo, 200);
    rmSync(join(e.t, "estado", LABELS.avisos));
    const page = (await request("GET", RUTAS.registro)).cuerpo;
    assert.match(rowOf(page, "avisos"), /Apagado/);
    assert.ok(rowOf(page, "avisos").includes(`<code>${e.inUse}</code>`) && /con 6 días de anticipación/.test(rowOf(page, "avisos")));
    assert.equal((await turnOn(request, "avisos", { confirmar: "1" })).codigo, 409);
    assert.equal((await turnOff(request, "avisos", { confirmar: "1" })).codigo, 200);
    assert.equal(existsSync(e.plist("avisos")), false);
  });
});

test("a change that does not load puts the old job back, and one that launchd cannot confirm keeps the new plist and says so", async () => {
  await withApp({}, async ({ e, request }) => {
    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    const previous = readFileSync(e.plist("cfo"), "utf8");
    e.flip("NOCARGA", `${e.inUse}/scripts/cfo.mjs`);
    const failed = await turnOn(request, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(failed.codigo, 409);
    assert.match(failed.cuerpo, /el anterior volvió a quedar encendido como estaba/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), previous, "the old plist is back as it was");
    assert.ok(e.isLoaded("cfo"), "and loaded again");
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), [], "no candidate file is left behind");
    rmSync(join(e.t, "estado", "NOCARGA"));

    e.flip("INCIERTO");
    const uncertain = await turnOn(request, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(uncertain.codigo, 409);
    assert.match(uncertain.cuerpo, /la Mac no dijo en qué estado quedó/);
    assert.ok(readFileSync(e.plist("cfo"), "utf8").includes(`${e.inUse}/scripts/cfo.mjs`), "the replacement stays on disk: it may well be loaded");
  });
});

test("a confirmation made from a state that has since changed is asked again instead of acting", async () => {
  await withApp({}, async ({ e, request, ctx }) => {
    const question = await turnOn(request, "cfo");
    const seenToken = seenTokenOf(question.cuerpo);
    assert.ok(seenToken);
    // Another window turns it on while this one still shows the question.
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const stale = await request("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1", visto: seenToken });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    const withoutToken = await request("POST", RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" });
    assert.match(withoutToken.cuerpo, /algo cambió mientras decidías/);
    assert.ok(e.isLoaded("cfo"), "a stale confirmation turned nothing off");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, 1);
    assert.equal(ctx.agentes.carpeta, e.inUse);
  });
});

test("the job runs on the package's node and with a PATH that reaches claude and the statement readers when the app was opened from the Finder", async () => {
  await withApp({ claudeAt: ".local/bin" }, async ({ e, request }) => {
    const pkgBin = join(e.t, "finco.app", "Contents", "Resources", "bin"), readers = join(e.t, "readers");
    mkdirSync(pkgBin, { recursive: true }); mkdirSync(readers);
    writeFileSync(join(pkgBin, "..", "..", "Info.plist"), "<plist><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></plist>");
    symlinkSync(process.execPath, join(pkgBin, "node"));
    for (const p of ["pdftotext", "tesseract"]) { writeFileSync(join(readers, p), "#!/bin/sh\n"); chmodSync(join(readers, p), 0o755); }
    // No injected node: the app finds the package's on its PATH, as when it is opened from the Finder.
    const { node: _injected, ...withoutNode } = e.deps({ env: { PATH: `${pkgBin}:${readers}:${e.bin}:/usr/bin:/bin` } });
    const finder = { agentes: withoutNode };
    for (const id of ["cfo", "junta"]) assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: id, confirmar: "1" }, finder)).codigo, 200, id);
    const cfo = readFileSync(e.plist("cfo"), "utf8"), junta = readFileSync(e.plist("junta"), "utf8");
    for (const text of [cfo, junta]) assert.ok(text.includes(`<string>${join(pkgBin, "node")}</string>`), "the package's node runs the job");
    assert.ok(new RegExp(`<key>PATH</key><string>${pkgBin}:[^<]*${readers}[^<]*:/usr/bin`).test(cfo), "the CFO reaches pdftotext and tesseract");
    assert.ok(junta.includes(`${e.home}/.local/bin`), "the meeting reaches claude where its installer put it");
  });
});

test("«Lo que corre solo» stays on every page of Tu registro and is hidden from a role that cannot use it", async () => {
  await withApp({}, async ({ e, request }) => {
    const noRecord = await request("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "no existe" });
    assert.equal(noRecord.codigo, 409);
    assert.match(noRecord.cuerpo, /Lo que corre solo/);
    const before = e.log();
    const partner = await request("GET", RUTAS.registro, {}, { persona: { persona: "pareja", nombre: "Pareja sint", rol: "escritura" } });
    assert.doesNotMatch(partner.cuerpo, /Lo que corre solo/);
    assert.equal(e.log(), before, "launchd is not asked for a role that cannot use the block");
    const captain = await request("GET", RUTAS.registro, {}, { persona: { persona: "titular", nombre: "Titular sint", rol: "capitan" } });
    assert.match(captain.cuerpo, /Lo que corre solo/);
  });
});

test("a node that is not the package's is refused, and a restore that fails is told apart from one that worked", async () => {
  await withApp({}, async ({ e, request }) => {
    const { node: _injected, ...foreign } = e.deps();
    const r = await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: foreign });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /no identifico el programa de finco/);
    assert.equal(existsSync(e.plist("cfo")), false);

    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    // Neither the new nor the old plist loads: the old one cannot be put back, and the page does not say it was.
    e.flip("NOCARGA", "/scripts/cfo.mjs");
    const notRestored = await turnOn(request, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(notRestored.codigo, 409);
    assert.match(notRestored.cuerpo, /no pude volver a dejar el anterior/);
    assert.doesNotMatch(notRestored.cuerpo, /volvió a quedar encendido/);
  });
});

test("turning off says how often it runs and what stops going to Claude, and a leftover file is called what it is", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "junta", { confirmar: "1" })).codigo, 200);
    const question = (await turnOff(request, "junta")).cuerpo;
    assert.match(question, /Según su archivo guardado, la junta del CFO corre solo los lunes a las 8:00/);
    assert.match(question, /Deja de pedirle a Claude estas consultas: .*qué cortes y pagos vienen/);
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    assert.match((await turnOff(request, "cfo")).cuerpo, /No manda nada a Claude/);
    rmSync(join(e.t, "estado", LABELS.cfo));
    const looseFile = (await turnOff(request, "cfo")).cuerpo;
    assert.match(looseFile, /quedó de un intento anterior y no corre/);
    assert.doesNotMatch(looseFile, /Según su archivo guardado/);
  });
});

test("only the finco bundle counts as the package, and an install that another instance rewrote is neither overwritten nor restored over", async () => {
  await withApp({}, async ({ e, request }) => {
    // Another app's `bin` with a node inside, ending the same way, is not finco's.
    const foreignBin = join(e.t, "otra.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"), "<plist><dict><key>CFBundleIdentifier</key><string>com.otra.app</string></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);

    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: fromOther })).codigo, 200);
    e.flip("AJENO");
    const before = e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length;
    const changed = await turnOn(request, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(changed.codigo, 409);
    assert.match(changed.cuerpo, /otra instalación cambió el archivo/);
    assert.equal(readFileSync(e.plist("cfo"), "utf8"), "ajeno", "the other install's file is untouched");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, before, "nothing was bootstrapped over it");
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), []);
  });
});

test("an unload launchd cannot confirm is ⊘ and keeps the plist; a stop of a job whose plist is gone does not invent its schedule", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    rmSync(e.plist("cfo"));
    assert.match((await turnOff(request, "cfo")).cuerpo, /No pude comprobar cada cuánto corre el CFO/);
    assert.equal((await turnOn(request, "junta", { confirmar: "1" })).codigo, 200);
    e.flip("FALLA_TRAS_BOOTOUT");
    const r = await turnOff(request, "junta", { confirmar: "1" });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /la Mac no dijo en qué estado quedó/);
    assert.ok(existsSync(e.plist("junta")), "the plist stays: nobody knows whether the job is still loaded");
  });
});

test("a plist removed while the change runs is not recreated or loaded, and is not called another install's", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ carpeta: e.other }) })).codigo, 200);
    e.flip("QUITA");
    const before = e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length;
    const r = await turnOn(request, "cfo", { cambiar: "1", confirmar: "1" });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /no pude confirmar que el archivo siga siendo el anterior/);
    assert.doesNotMatch(r.cuerpo, /otra instalación/);
    assert.equal(existsSync(e.plist("cfo")), false, "the removed file is not written back");
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, before);
    assert.deepEqual(readdirSync(dirname(e.plist("cfo"))).filter((f) => f.endsWith(".nuevo")), []);
  });
});

test("only the identifier key names the bundle: the finco identity under another key is not the package", async () => {
  await withApp({}, async ({ e, request }) => {
    const foreignBin = join(e.t, "mixta.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"),
      "<plist><dict><key>CFBundleIdentifier</key><string>com.otra.app</string><key>CFBundleURLName</key><string>local.finco.instalable</string></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);
    assert.equal(e.log().includes("bootstrap"), false);
  });
});

test("a schedule the screen cannot state in full is called unverified, and a template changed after the question is asked again", async () => {
  await withApp({}, async ({ e, request }) => {
    const template = join(e.inUse, "ops", "com.finanzas-control.cfo.plist.plantilla");
    const original = readFileSync(template, "utf8");
    writeFileSync(template, original.replace(/<key>Minute<\/key>\s*<integer>\d+<\/integer>/, ""));
    const question = await turnOn(request, "cfo");
    assert.match(question.cuerpo, /con un horario que no pude comprobar/);
    assert.doesNotMatch(question.cuerpo, /null|undefined/);

    writeFileSync(template, original);
    const seenToken = seenTokenOf((await turnOn(request, "cfo")).cuerpo);
    writeFileSync(template, original.replace(/(<key>Hour<\/key>\s*<integer>)\d+/, (_m, key) => `${key}23`));
    const stale = await request("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1", visto: seenToken });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    assert.equal(e.log().includes("bootstrap"), false, "the confirmed schedule is the one applied: a different one is not installed");
  });
});

test("a leftover plist swapped for another with the same folder and days after the question is not the one removed", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "avisos", { confirmar: "1", dias: "6" })).codigo, 200);
    rmSync(join(e.t, "estado", LABELS.avisos));
    const question = await turnOff(request, "avisos");
    const seen = seenTokenOf(question.cuerpo);
    writeFileSync(e.plist("avisos"), readFileSync(e.plist("avisos"), "utf8").replace("<key>RunAtLoad</key>", "<!-- replaced -->\n<key>RunAtLoad</key>"));
    const stale = await request("POST", RUTAS.agentesApagar, { agente: "avisos", confirmar: "1", visto: seen });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /algo cambió mientras decidías/);
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes("<!-- replaced -->"), "the replacement stays");
  });
});

test("a schedule that is not one daily or weekly interval is never described as one, turning on or off", async () => {
  await withApp({}, async ({ e, request }) => {
    const template = join(e.inUse, "ops", "com.finanzas-control.cfo.plist.plantilla");
    const original = readFileSync(template, "utf8");
    for (const [label, mutated] of [
      ["a day of the month", original.replace("<key>Hour</key>", "<key>Day</key><integer>1</integer><key>Hour</key>")],
      ["a fixed interval", original.replace("<key>RunAtLoad</key>", "<key>StartInterval</key><integer>60</integer><key>RunAtLoad</key>")],
      ["a weekday out of range", original.replace("<key>Hour</key>", "<key>Weekday</key><integer>9</integer><key>Hour</key>")],
      ["a run at load switched on", original.replace(/<key>RunAtLoad<\/key>\s*<false\/>/, "<key>RunAtLoad</key><true/>")],
      ["a job kept alive", original.replace("<key>RunAtLoad</key>", "<key>KeepAlive</key><true/><key>RunAtLoad</key>")],
      ["a socket that also starts it", original.replace("<key>RunAtLoad</key>", "<key>Sockets</key><dict></dict><key>RunAtLoad</key>")],
      ["a Mach service that also starts it", original.replace("<key>RunAtLoad</key>", "<key>MachServices</key><dict></dict><key>RunAtLoad</key>")],
    ]) {
      writeFileSync(template, mutated);
      const question = (await turnOn(request, "cfo")).cuerpo;
      assert.match(question, /con un horario que no pude comprobar/, label);
      assert.doesNotMatch(question, /todos los días a las/, label);
    }
    writeFileSync(template, original);
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const installed = readFileSync(e.plist("cfo"), "utf8");
    writeFileSync(e.plist("cfo"), installed.replace("<key>Hour</key>", "<key>Day</key><integer>1</integer><key>Hour</key>"));
    assert.match((await turnOff(request, "cfo")).cuerpo, /No pude comprobar cada cuánto corre el CFO/);
    const ack = await turnOn(request, "junta", { confirmar: "1" });
    assert.equal(ack.codigo, 200);
    assert.match(ack.cuerpo, /La junta del CFO quedó encendida\./);
    assert.doesNotMatch(ack.cuerpo, /cada lunes|cada día/, "the acknowledgement states no schedule of its own");
  });
});

test("the identity under a nested dictionary does not name the package", async () => {
  await withApp({}, async ({ e, request }) => {
    const foreignBin = join(e.t, "anidada.app", "Contents", "Resources", "bin");
    mkdirSync(foreignBin, { recursive: true });
    symlinkSync(process.execPath, join(foreignBin, "node"));
    writeFileSync(join(foreignBin, "..", "..", "Info.plist"),
      "<plist><dict><key>Extra</key><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></dict></plist>");
    const { node: _n, ...withoutNode } = e.deps({ env: { PATH: `${foreignBin}:${e.bin}:/usr/bin:/bin` } });
    const r = await confirmed(request, RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: withoutNode });
    assert.match(r.cuerpo, /no identifico el programa de finco/);
  });
});

test("two finco windows never change the same agent at once, and a lock a killed process left is shown for the captain to retire, never taken over", async () => {
  await withApp({}, async ({ e, request }) => {
    const file = e.plist("cfo"), service = serviceOf("cfo");
    // A live owner (this very process): the second change is refused and nothing is touched.
    const held = tomarCandados([service], autorDeEscritura({ acto: "agentes.cfo" }));
    try {
      const busy = await turnOn(request, "cfo", { confirmar: "1" });
      assert.equal(busy.codigo, 409);
      assert.match(busy.cuerpo, /otra ventana o la terminal está cambiando este agente/);
      assert.equal(e.log().includes("bootstrap"), false);
      assert.equal(existsSync(file), false);
    } finally { held.liberar(); }
    // An owner that no longer exists (the lock a SIGKILL leaves): refused, and told how to retire it; nothing is taken over.
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    const key = claveDeRecurso(service);
    mkdirSync(rutaDelCandado(service), { recursive: true });
    writeFileSync(join(rutaDelCandado(service), "dueno.json"), JSON.stringify({ clave: key, token: "t", pid: dead, autor: autorDeEscritura({ acto: "agentes.cfo" }) }));
    const orphan = await turnOn(request, "cfo", { confirmar: "1" });
    assert.equal(orphan.codigo, 409);
    assert.match(orphan.cuerpo, /dejó su candado de escritura/);
    assert.equal(e.log().includes("bootstrap"), false);
    assert.equal(existsSync(file), false);
    assert.equal(existsSync(rutaDelCandado(service)), true, "the orphan lock is still there: only the captain's yes retires it");
    // Retired through the project's own tool, the same change goes through and releases its lock.
    assert.equal(retirarCandadoHuerfano(key).retirado, true);
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    assert.equal(existsSync(rutaDelCandado(service)), false, "the lock is released");
  });
});

test("a plist that cannot be read is not described as gone or unloaded: turning off touches nothing", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    chmodSync(e.plist("cfo"), 0o000);
    try {
      const r = await turnOff(request, "cfo", { confirmar: "1" });
      assert.equal(r.codigo, 409);
      assert.match(r.cuerpo, /no pude leer el archivo de este agente/);
      assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");
      assert.ok(e.isLoaded("cfo"));
    } finally { chmodSync(e.plist("cfo"), 0o600); }
  });
});

test("after the job is unloaded, a plist that stays or cannot be read afterwards is told as what the file did", async () => {
  await withApp({}, async ({ e, request, ctx }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const stays = await confirmed(request, RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ remove: () => {} }) });
    assert.equal(stays.codigo, 409);
    assert.match(stays.cuerpo, /el agente está apagado, pero en la ruta de su archivo sigue habiendo un archivo/);
    assert.doesNotMatch(stays.cuerpo, /descargué|no pude descargarlo/);
    assert.equal(e.isLoaded("cfo"), false, "the job is unloaded");
    // A directory in its place afterwards: not a regular file, so it can be neither confirmed gone nor read, and it never blocks.
    const unreadable = await confirmed(request, RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" }, { agentes: e.deps({ remove: (f) => { rmSync(f); mkdirSync(f); } }) });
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
       const r = await leer(JSON.parse(process.argv[1]));
       console.log(JSON.stringify(r.agentes.map((a) => [a.id, a.estado])));`, JSON.stringify(e.deps())],
      { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
    assert.equal(child.error, undefined, "the read finished within its limit");
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), [["avisos", "apagado"], ["cfo", "apagado"], ["junta", "apagado"]]);
  });
});

test("launchd and the saved plist name different folders: both are shown, the switch is refused and turning off still works", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "avisos", { confirmar: "1", dias: "5" })).codigo, 200);
    // launchd now holds a job from the other folder while the file saved for it still names this one.
    const loadedCopy = join(e.t, "estado", LABELS.avisos);
    writeFileSync(loadedCopy, readFileSync(loadedCopy, "utf8").replaceAll(e.inUse, e.other));
    const row = rowOf((await request("GET", RUTAS.registro)).cuerpo, "avisos");
    assert.ok(row.includes(`<code>${e.other}</code>`) && row.includes(`<code>${e.inUse}</code>`), "names both folders");
    assert.doesNotMatch(row, /Cambiar a esta carpeta/);
    assert.match(row, /Apagar…/);
    const asked = await turnOn(request, "avisos", { cambiar: "1" });
    assert.equal(asked.codigo, 409);
    assert.match(asked.cuerpo, /launchd corre este agente desde una carpeta y el archivo guardado dice otra/);
    const forced = await request("POST", RUTAS.agentesEncender, { agente: "avisos", cambiar: "1", confirmar: "1", visto: "0".repeat(16) });
    assert.equal(forced.codigo, 409);
    // Even with the token of a fresh read the act itself refuses: the page is not the only guard.
    const read = await agentes.preguntar("avisos", "cambiar", e.deps());
    assert.deepEqual(await agentes.encender("avisos", { cambiar: true, visto: read.visto }, e.deps()), { ok: false, motivo: "carpetas-distintas" });
    assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(e.inUse), "the saved plist was not rewritten");
    assert.equal((await confirmed(request, RUTAS.agentesApagar, { agente: "avisos", confirmar: "1" })).codigo, 200);
    assert.equal(existsSync(e.plist("avisos")), false);
  });
});

test("a launchd that answers slowly holds only its own request: the event loop keeps turning and the read ends at its limit", async () => {
  await withApp({}, async ({ e, request }) => {
    // `exec` so that the timeout kills the sleeping process itself and not only the shell around it.
    writeFileSync(join(e.bin, "launchctl"), `#!/bin/sh\nexec sleep 20\n`);
    let last = Date.now(), worst = 0;
    const ticker = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last); last = now; }, 25);
    const started = Date.now();
    try {
      const page = await request("GET", RUTAS.registro);
      assert.equal(page.codigo, 200);
      for (const id of ["avisos", "cfo", "junta"]) assert.match(rowOf(page.cuerpo, id), /⊘ No pude mirar/);
    } finally { clearInterval(ticker); }
    assert.ok(Date.now() - started < 8000, "the three reads ran together and each stopped at its limit");
    assert.ok(worst < 1000, `the receiver stayed responsive while launchd did not answer (longest stall ${worst} ms)`);
  });
});

test("a GET to the agent routes is refused and opening Tu registro turns nothing on", async () => {
  await withApp({}, async ({ e, request }) => {
    for (const route of [RUTAS.agentesEncender, RUTAS.agentesApagar]) {
      const r = await request("GET", route, {});
      assert.equal(r.codigo, 405);
    }
    await request("GET", RUTAS.registro);
    assert.equal(e.log().includes("bootstrap"), false);
    for (const id of IDS_DE_AGENTES) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("a loaded job whose folder cannot be told is not moved: «they match» was never observed, and turning off still works", async () => {
  await withApp({}, async ({ e, request }) => {
    const fromOther = e.deps({ carpeta: e.other });
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "4" }, { agentes: fromOther })).codigo, 200);
    // launchd lists a job whose program arguments name no finco folder at all.
    const loadedCopy = join(e.t, "estado", LABELS.avisos);
    writeFileSync(loadedCopy, readFileSync(loadedCopy, "utf8").replaceAll("avisos.mjs", "otra-cosa.mjs"));
    const row = rowOf((await request("GET", RUTAS.registro)).cuerpo, "avisos");
    assert.match(row, /Launchd: no pude leer desde qué carpeta lo corre\. Archivo guardado: dice <code>/);
    assert.doesNotMatch(row, /Cambiar a esta carpeta/);
    const asked = await turnOn(request, "avisos", { cambiar: "1" });
    assert.equal(asked.codigo, 409);
    assert.match(asked.cuerpo, /no pude comprobar que la carpeta desde la que corre este agente sea la del archivo guardado/);
    const read = await agentes.preguntar("avisos", "cambiar", e.deps());
    assert.deepEqual(await agentes.encender("avisos", { cambiar: true, visto: read.visto }, e.deps()), { ok: false, motivo: "carpeta-sin-identificar" });
    assert.equal(e.log().includes("bootout"), false, "nothing was unloaded");
    assert.equal((await confirmed(request, RUTAS.agentesApagar, { agente: "avisos", confirmar: "1" })).codigo, 200);
  });
});

test("a confirmation made before the move became forbidden is refused, never offered again", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "4" }, { agentes: e.deps({ carpeta: e.other }) })).codigo, 200);
    const question = await turnOn(request, "avisos", { cambiar: "1" });
    const token = seenTokenOf(question.cuerpo);
    assert.ok(token, "the move was offered while the folders agreed");
    // Meanwhile launchd came to run it from yet another folder than the saved plist names.
    const loadedCopy = join(e.t, "estado", LABELS.avisos);
    writeFileSync(loadedCopy, readFileSync(loadedCopy, "utf8").replaceAll(e.other, e.inUse));
    const stale = await request("POST", RUTAS.agentesEncender, { agente: "avisos", cambiar: "1", confirmar: "1", visto: token });
    assert.equal(stale.codigo, 409);
    assert.match(stale.cuerpo, /launchd corre este agente desde una carpeta y el archivo guardado dice otra/);
    assert.doesNotMatch(stale.cuerpo, /name="visto"/, "no confirmation to click again");
    assert.equal(e.log().includes("bootout"), false);
  });
});

test("a plist that is a symlink or has a second hard link is never read through, replaced or removed", async () => {
  await withApp({}, async ({ e, request }) => {
    const target = join(e.t, "otro-plist");
    writeFileSync(target, "<plist><dict/></plist>");
    for (const make of [() => symlinkSync(target, e.plist("cfo")), () => linkSync(target, e.plist("cfo"))]) {
      make();
      const [cfo] = (await agentes.leer(e.deps())).agentes.filter((x) => x.id === "cfo");
      assert.equal(cfo.estado, "apagado");
      assert.equal(cfo.archivo, true, "the leftover is shown, not hidden as absent");
      const off = await agentes.apagar("cfo", e.deps());
      assert.deepEqual(off, { ok: false, motivo: "archivo-no-leido" });
      assert.equal(readFileSync(target, "utf8"), "<plist><dict/></plist>", "what the name points at was not touched");
      assert.equal(existsSync(e.plist("cfo")), true, "the name was not removed");
      rmSync(e.plist("cfo"));
    }
  });
});

test("only the responses that draw the registro page read launchd: a slow launchd does not hold the others", async () => {
  await withApp({}, async ({ e, request }) => {
    writeFileSync(join(e.bin, "launchctl"), `#!/bin/sh\necho "$*" >> "${join(e.t, "calls.log")}"\nexec sleep 20\n`);
    const started = Date.now();
    // Opening a card's ficha draws the ficha, never the block.
    const ficha = await request("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint" });
    assert.equal(ficha.codigo, 200);
    assert.doesNotMatch(ficha.cuerpo, /Lo que corre solo/);
    assert.ok(Date.now() - started < 2500, "the ficha did not wait for launchd");
    assert.equal(e.log(), "", "launchd was not asked for a page that does not draw the block");
    const page = await request("GET", RUTAS.registro);
    assert.match(page.cuerpo, /Lo que corre solo/);
    assert.match(e.log(), /print/);
  });
});

test("the home's write lock is released before launchd is read for the page that follows a save, so another window is not refused after the write is done", async () => {
  await withApp({}, async ({ e, ctx, request }) => {
    // A launchd that answers late (its read ends at its own limit): the page that follows the save waits for it, the lock must not.
    writeFileSync(join(e.bin, "launchctl"), `#!/bin/sh\nexec sleep 20\n`);
    const logBefore = existsSync(RUTA_REGISTRO) ? readFileSync(RUTA_REGISTRO, "utf8").length : 0;
    const pending = request("POST", RUTAS.registroDatoGuardar, { token: "x", entidad: "cuenta", etiqueta: "Nadie", bandera: "saldo", acto: "usar" });
    await new Promise((done) => setTimeout(done, 400));
    const other = conEscritura(recursosDeApp(ctx), { db: ctx.rutas.db, via: "app-local", acto: "otra-ventana" }, () => "pudo escribir");
    assert.equal(other, "pudo escribir", "a second window takes the lock while the first waits for launchd");
    const first = await pending;
    assert.equal(first.codigo, 409);
    assert.match(first.cuerpo, /Lo que corre solo/, "the answer still draws the block, read after the lock");
    // The write log keeps the status the write decided: a refusal is an exit 1 row, never the 0 of a response still pending.
    const rows = readFileSync(RUTA_REGISTRO, "utf8").slice(logBefore).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    assert.ok(rows.some((r) => r.exit === 1 && r.via === "app-local"), JSON.stringify(rows.map((r) => [r.comando, r.exit])));
  });
});

test("a switch is not offered once the job it would move is gone, and the notices' days are not told when launchd and the file disagree", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "6" }, { agentes: e.deps({ carpeta: e.other }) })).codigo, 200);
    const loadedCopy = join(e.t, "estado", LABELS.avisos);
    // The other window turns it off while this window still shows «Cambiar a esta carpeta…».
    assert.equal((await agentes.apagar("avisos", e.deps())).ok, true);
    const gone = await turnOn(request, "avisos", { cambiar: "1" });
    assert.equal(gone.codigo, 409);
    assert.match(gone.cuerpo, /algo cambió mientras decidías/);
    assert.doesNotMatch(gone.cuerpo, /name="visto"|Sí, cambiar/, "no switch is offered for a job that is not there");
    assert.equal(e.log().includes("bootstrap gui/501 " + e.plist("avisos")) && e.isLoaded("avisos"), false);

    // Loaded from one folder while the saved file names another: the days are the file's, and the row says so; the stop states no schedule.
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "6" }, { agentes: e.deps({ carpeta: e.other }) })).codigo, 200);
    writeFileSync(loadedCopy, readFileSync(loadedCopy, "utf8").replaceAll(e.other, e.inUse));
    const row = rowOf((await request("GET", RUTAS.registro)).cuerpo, "avisos");
    assert.match(row, /su archivo guardado dice 6 días de anticipación/);
    assert.doesNotMatch(row, /con 6 días de anticipación/, "never said as the running job's own");
    const stop = await turnOff(request, "avisos");
    assert.match(stop.cuerpo, /No pude comprobar cada cuánto corre los avisos/);
    assert.doesNotMatch(stop.cuerpo, /todos los días a las/);
  });
});

test("one lock per launchd service: another HOME or LaunchAgents folder naming a plist for the same label is refused while a change is held", async () => {
  await withApp({}, async ({ e, request }) => {
    const elsewhere = join(e.t, "otros-launchagents"), otherHome = join(e.t, "otro-home");
    mkdirSync(elsewhere); mkdirSync(join(otherHome, "Library", "LaunchAgents"), { recursive: true });
    const held = tomarCandados([serviceOf("avisos")], autorDeEscritura({ acto: "agentes.avisos" }));
    try {
      for (const deps of [e.deps({ env: { PATH: `${e.bin}:/usr/bin:/bin`, FC_LAUNCHAGENTS: elsewhere } }), e.deps({ home: otherHome })]) {
        const busy = await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1" }, { agentes: deps });
        assert.equal(busy.codigo, 409);
        assert.match(busy.cuerpo, /otra ventana o la terminal está cambiando este agente/);
      }
      assert.equal(e.log().includes("bootstrap"), false);
      assert.deepEqual(readdirSync(elsewhere), []);
      assert.deepEqual(readdirSync(join(otherHome, "Library", "LaunchAgents")), []);
    } finally { held.liberar(); }
  });
});

test("a job unloaded while its file is looked for elsewhere says only that: the saved file stays and nothing is deleted at a path nobody confirmed", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "avisos", { confirmar: "1", dias: "4" })).codigo, 200);
    const empty = join(e.t, "carpeta-vacia");
    mkdirSync(empty);
    const moved = e.deps({ env: { PATH: `${e.bin}:/usr/bin:/bin`, FC_LAUNCHAGENTS: empty } });
    const r = await confirmed(request, RUTAS.agentesApagar, { agente: "avisos", confirmar: "1" }, { agentes: moved });
    assert.match(r.cuerpo, /Descargué los avisos de launchd, pero no encontré su archivo/);
    assert.doesNotMatch(r.cuerpo, /ya no corren solos/, "the saved file can still start it at the next login");
    assert.equal(e.isLoaded("avisos"), false);
    assert.ok(existsSync(e.plist("avisos")), "the original plist is not deleted");
    assert.deepEqual(readdirSync(empty), []);
    assert.doesNotMatch(r.cuerpo, /volverá a encenderse/, "another file is only a possibility, never promised");
    assert.match(r.cuerpo, /podría volver a encenderse/);
  });
});

test("a confirmation whose agent changed before the page was drawn is not drawn again, and an already-off agent is not offered «Apagar»", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const asked = await turnOff(request, "cfo");
    assert.match(asked.cuerpo, /¿Apagar el CFO\?/);
    // Another window turns it off between the question and the page's own read of the list.
    const seen = (await agentes.preguntar("cfo", "apagar", e.deps(), {})).info;
    await confirmed(request, RUTAS.agentesApagar, { agente: "cfo", confirmar: "1" });
    assert.equal(e.isLoaded("cfo"), false);
    assert.equal(seen.estadoVisto, "encendido");
    const again = await request("POST", RUTAS.agentesApagar, { agente: "cfo" });
    assert.doesNotMatch(again.cuerpo, /name="visto"[^>]*>[\s\S]*Sí, apagar/, "no confirmation to turn off what is already off");
    assert.doesNotMatch(rowOf(again.cuerpo, "cfo"), /Apagar…/);
  });
});

test("a retry with the token of a question another window already answered offers nothing: an agent that is off is not offered «Apagar» again", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    const token = seenTokenOf((await turnOff(request, "cfo")).cuerpo);
    assert.ok(token);
    // Another window turns it off while this one still shows the question.
    assert.equal((await turnOff(request, "cfo", { confirmar: "1" })).codigo, 200);
    const retry = await request("POST", RUTAS.agentesApagar, { agente: "cfo", confirmar: "1", visto: token });
    assert.equal(retry.codigo, 409);
    assert.match(retry.cuerpo, /algo cambió mientras decidías/);
    assert.doesNotMatch(retry.cuerpo, /Sí, apagar|name="visto"/, "nothing left to confirm");
    // The same for turning on an agent the other window already turned on.
    const onToken = seenTokenOf((await turnOn(request, "junta")).cuerpo);
    assert.equal((await turnOn(request, "junta", { confirmar: "1" })).codigo, 200);
    const again = await request("POST", RUTAS.agentesEncender, { agente: "junta", confirmar: "1", visto: onToken });
    assert.doesNotMatch(again.cuerpo, /Sí, encender|name="visto"/);
  });
});

test("turning off a loaded job never promises it stays off: two identical plist copies name the same folder, and only the one that was checked is removed", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "avisos", { confirmar: "1", dias: "5" })).codigo, 200);
    // A second copy in another folder names the very same script folder, so launchd's folder and the file's folder agree.
    const copies = join(e.t, "copias");
    mkdirSync(copies);
    writeFileSync(join(copies, `${LABELS.avisos}.plist`), readFileSync(e.plist("avisos")));
    const viaCopy = { agentes: e.deps({ env: { PATH: `${e.bin}:/usr/bin:/bin`, FC_LAUNCHAGENTS: copies } }) };
    const asked = await request("POST", RUTAS.agentesApagar, { agente: "avisos" }, viaCopy);
    assert.match(asked.cuerpo, /no puedo comprobar desde qué archivo lo cargó launchd/);
    assert.doesNotMatch(asked.cuerpo, /Al apagarlo deja de correr solo/);
    const done = await confirmed(request, RUTAS.agentesApagar, { agente: "avisos", confirmar: "1" }, viaCopy);
    assert.match(done.cuerpo, /No comprobé desde qué archivo lo cargó launchd/);
    assert.doesNotMatch(done.cuerpo, /ya no corren solos/);
    assert.equal(e.isLoaded("avisos"), false);
    assert.deepEqual(readdirSync(copies), [], "the copy that was checked is gone");
    assert.ok(existsSync(e.plist("avisos")), "the other copy is neither searched for nor deleted");
  });
});

test("a 409 save whose page waits for launchd names the author of the change that refused it, and keeps its own exit-1 write-log row", async () => {
  await withApp({}, async ({ ctx, request }) => {
    // Another person changes a resource of the home (its mtime moves, its content stays readable), so the refusal is theirs to explain.
    conEscritura(recursosDeApp(ctx), { db: ctx.rutas.db, via: "terminal", acto: "otra-ventana", quien: "luis:mac" }, () => { const later = new Date(Date.now() + 5000); utimesSync(ctx.rutas.db, later, later); return "escribió"; });
    assert.match(RUTA_REGISTRO, /registro-escritura-/, "the rows read below are this file's own, not the log every test shares");
    const logBefore = readFileSync(RUTA_REGISTRO, "utf8").length;
    const r = await request("POST", RUTAS.registroDatoGuardar, { token: "x", entidad: "cuenta", etiqueta: "Nadie", bandera: "saldo", acto: "usar" }, { quien: "ana:mac" });
    assert.equal(r.codigo, 409, r.cuerpo.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500));
    assert.match(r.cuerpo, /Lo que corre solo/);
    assert.match(r.cuerpo, /luis guardó un cambio desde mac/, "the refusal names who changed the home, not the person who asked");
    const rows = readFileSync(RUTA_REGISTRO, "utf8").slice(logBefore).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const own = rows.filter((x) => x.comando === "registro.dato.guardar");
    assert.equal(own.length, 1, JSON.stringify(rows.map((x) => [x.comando, x.exit])));
    assert.equal(own[0].exit, 1);
    assert.equal(own[0].quien, "ana", "the row is the asking person's, not the one who wrote before");
  });
});

test("the second read of one request is the one that decides: an agent that goes off between the question and the page's list is not confirmed", async () => {
  await withApp({}, async ({ e, request }) => {
    assert.equal((await turnOn(request, "cfo", { confirmar: "1" })).codigo, 200);
    // Stand-in launchd that answers «loaded» to the first print of the cfo job and «not found» to every later one.
    const real = readFileSync(join(e.bin, "launchctl"), "utf8");
    const counter = join(e.t, "prints-cfo");
    writeFileSync(join(e.bin, "launchctl"), real.replace('  print) ', `  print) case "$2" in *cfo) echo x >> "${counter}"; [ "$(wc -l < "${counter}")" -ge 2 ] && exit 113 ;; esac; `));
    const asked = await request("POST", RUTAS.agentesApagar, { agente: "cfo" });
    assert.match(asked.cuerpo, /Esto cambió mientras decidías/);
    assert.doesNotMatch(asked.cuerpo, /Sí, apagar|name="visto"/);
  });
});

test("an agent launchd cannot be asked about is not offered a confirmation to turn off or on", async () => {
  await withApp({}, async ({ e, request }) => {
    e.flip("FALLA");
    for (const route of [RUTAS.agentesApagar, RUTAS.agentesEncender]) {
      const r = await request("POST", route, { agente: "cfo" });
      assert.doesNotMatch(r.cuerpo, /Sí, apagar|Sí, encender|name="visto"/, route);
      assert.match(r.cuerpo, /No pude mirar si está encendido/);
    }
  });
});

test("a switch whose agent moves from one folder to another between the two reads, both still eligible, is not confirmed against the first folder", async () => {
  await withApp({}, async ({ e, request }) => {
    const first = e.other, second = folder(e.t, "tercera");
    assert.equal((await confirmed(request, RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "6" }, { agentes: e.deps({ carpeta: first }) })).codigo, 200);
    // After answering the first print, the stand-in moves launchd's copy and the saved file to the other folder: the second read finds both there, and the switch to this app's folder stays possible.
    const real = readFileSync(join(e.bin, "launchctl"), "utf8");
    const moved = join(e.t, "moved-avisos");
    const move = `perl -pi -e 's#${first}#${second}#g' "${join(e.t, "estado", LABELS.avisos)}" "${e.plist("avisos")}"`;
    const printed = "tr '<>' '\n\n' < \"" + join(e.t, "estado") + "/${2##*/}\" ;;";
    assert.ok(real.includes(printed), "the stand-in's print line is the one this test extends");
    writeFileSync(join(e.bin, "launchctl"), real.replace(printed, printed.slice(0, -2) + `; case "$2" in *avisos) [ -f "${moved}" ] || { touch "${moved}"; ${move}; } ;; esac ;;`));
    const asked = await request("POST", RUTAS.agentesEncender, { agente: "avisos", cambiar: "1" });
    assert.equal(asked.codigo, 200, asked.cuerpo.slice(0, 300));
    assert.match(asked.cuerpo, /Esto cambió mientras decidías/);
    // The list below the notice names the folder the agent runs from now and still offers the switch to this app's folder.
    assert.ok(asked.cuerpo.includes(`Corre desde otra carpeta: <code>${second}</code>`), "the row names the second folder");
    assert.match(asked.cuerpo, /Cambiar a esta carpeta…/);
    assert.doesNotMatch(asked.cuerpo, /Sí, cambiar|name="visto"/);
  });
});

// Intent (FINC-50, piece cfo-condiciones): the app states the conditions under which totals leave where the junta is turned on, asks
// once whether «Ayudar a mejorar Claude» is off, remembers the date and shows it; finco cannot read the setting and says so.
// SYNTHETIC: the household above and a temporary folder for the record; the real `data/asesor/` is never written.
test("turning the junta on states the conditions and asks for the account setting; without the word nothing is installed", async () => {
  await withApp({}, async ({ e, request, ctx }) => {
    const ask = await turnOn(request, "junta");
    for (const l of lineasDeCondiciones()) assert.ok(ask.cuerpo.includes(esc(l)), l);
    assert.match(ask.cuerpo, /name="ajuste_apagado" value="1" form="age-confirmar-encendido" required/);
    const refused = await turnOn(request, "junta", { confirmar: "1", ajuste_apagado: "" });
    assert.equal(refused.codigo, 409);
    assert.match(refused.cuerpo, /confirma que «Ayudar a mejorar Claude» está apagado/);
    assert.equal(existsSync(e.plist("junta")), false);
    assert.deepEqual(leerConfirmacion(ctx.agentes.dirAsesor), { estado: "sin-confirmar", fecha: null });
  });
});

test("the word is remembered with the date once: the screen shows it, the second turn-on does not ask again and finco says it cannot read the setting", async () => {
  await withApp({}, async ({ e, request, ctx }) => {
    assert.equal((await turnOn(request, "junta", { confirmar: "1" })).codigo, 200);
    assert.deepEqual(leerConfirmacion(ctx.agentes.dirAsesor), { estado: "confirmada", fecha: TODAY });
    assert.equal(statSync(join(ctx.agentes.dirAsesor, "condiciones-confirmadas.json")).mode & 0o777, 0o600);
    const row = rowOf((await request("GET", RUTAS.registro)).cuerpo, "junta");
    assert.match(row, new RegExp(`confirmadas el ${TODAY}\\. finco no puede leer ese ajuste`));
    assert.equal((await turnOff(request, "junta", { confirmar: "1" })).codigo, 200);
    const again = await turnOn(request, "junta");
    assert.doesNotMatch(again.cuerpo, /name="ajuste_apagado"/);
    assert.match(again.cuerpo, new RegExp(`Confirmaste el ${TODAY}`));
    assert.equal((await turnOn(request, "junta", { confirmar: "1", ajuste_apagado: "" })).codigo, 200);
  });
});

test("a record made on other words is asked again, and a junta turned on from the terminal shows it never got the word", async () => {
  await withApp({}, async ({ e, request, ctx }) => {
    mkdirSync(ctx.agentes.dirAsesor, { recursive: true });
    writeFileSync(join(ctx.agentes.dirAsesor, "condiciones-confirmadas.json"), JSON.stringify({ fecha: "2026-01-02", version: "00000000" }));
    const ask = await turnOn(request, "junta");
    assert.match(ask.cuerpo, /cambiaron desde que confirmaste el 2026-01-02/);
    assert.match(ask.cuerpo, /name="ajuste_apagado"/);
    rmSync(join(ctx.agentes.dirAsesor, "condiciones-confirmadas.json"));
    assert.equal((await agentes.encender("junta", {}, ctx.agentes)).ok, true);
    assert.match(rowOf((await request("GET", RUTAS.registro)).cuerpo, "junta"), /sin que confirmaras en finco/);
  });
});
