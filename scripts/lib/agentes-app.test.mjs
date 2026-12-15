// tanda: lenta
// «Lo que corre solo» de Tu registro: avisos, CFO and junta turned on and off from the app. Intent: the captain's
// goal for this block — state read from launchd (on, off or ⊘), on/off only after a confirmation that says what it does,
// how often and what goes to Claude, the same guards as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, install from
// FINCO_CARPETA with the app's node, an agent installed from another folder is named and can be changed, nothing turns
// on by itself, and only the captain on the Mac can use it.
// SYNTHETIC: a stand-in launchctl and plutil under a temporary HOME; the real LaunchAgents and launchd are never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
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
function carpeta(t, nombre) {
  const d = join(t, nombre);
  mkdirSync(join(d, "scripts"), { recursive: true });
  cpSync(join(RAIZ, "ops"), join(d, "ops"), { recursive: true });
  for (const s of ["avisos.mjs", "cfo.mjs", "cfo-junta.mjs"]) writeFileSync(join(d, "scripts", s), "");
  return d;
}

function entorno({ conClaude = true, conLaunchctl = true } = {}) {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "agentes-app-")));
  const home = join(t, "home"), bin = join(t, "bin"), estado = join(t, "estado"), llamadas = join(t, "llamadas.log");
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  mkdirSync(bin); mkdirSync(estado);
  // «Loaded» = a file named after the label exists; `print` of anything else fails the way launchd does.
  if (conLaunchctl) writeFileSync(join(bin, "launchctl"), `#!/bin/sh
echo "$*" >> "${llamadas}"
case "$1" in
  print) [ -f "${estado}/\${2##*/}" ] || exit 113 ;;
  bootstrap) cp "$3" "${estado}/$(basename "$3" .plist)" ;;
  bootout) rm -f "${estado}/\${2##*/}" ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(join(bin, "plutil"), "#!/bin/sh\nexit 0\n");
  if (conClaude) writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 0\n");
  for (const b of ["launchctl", "plutil", "claude"]) if (existsSync(join(bin, b))) chmodSync(join(bin, b), 0o755);
  const uso = carpeta(t, "uso"), otra = carpeta(t, "otra");
  // Without the stand-in launchctl the PATH holds nothing else: this Mac's real launchctl must never answer a test.
  const deps = (extra = {}) => ({ home, carpeta: uso, env: { PATH: conLaunchctl ? `${bin}:/usr/bin:/bin` : bin }, uid: 501, ...extra });
  const plist = (id) => join(home, "Library/LaunchAgents", `${ETIQUETAS[id]}.plist`);
  const log = () => (existsSync(llamadas) ? readFileSync(llamadas, "utf8") : "");
  return { t, uso, otra, deps, plist, log, cargado: (id) => existsSync(join(estado, ETIQUETAS[id])), limpiar: () => rmSync(t, { recursive: true, force: true }) };
}

function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "agentes-hogar-"));
  execFileSync("node", [MANT, "set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
    { cwd: RAIZ, input: "3000\n", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  return dir;
}

async function conApp(opciones, fn) {
  const e = entorno(opciones), dir = hogar();
  try {
    const ctx = {
      rutas: { db: join(dir, "l.sqlite"), sesiones: join(dir, "s.jsonl"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
      raiz: dir, hoy: HOY, apagar() {}, agentes: e.deps(),
    };
    const pedir = (metodo, ruta, cuerpo = {}, extra = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx: { ...ctx, ...extra } });
    await fn({ e, pedir, ctx });
  } finally { e.limpiar(); rmSync(dir, { recursive: true, force: true }); }
}

const encender = (pedir, agente, extra = {}) => pedir("POST", RUTAS.agentesEncender, { agente, ...extra });
const fila = (html, id) => new RegExp(`<li class="age-fila" data-agente="${id}">[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";

test("the contract lists the same agents, in the same order, as the action", () => {
  assert.deepEqual([...AGENTES_DEL_HOGAR], [...IDS_DE_AGENTES]);
});

test("opening Tu registro shows the three agents off and reads launchd without turning anything on", async () => {
  await conApp({}, async ({ e, pedir }) => {
    const r = await pedir("GET", RUTAS.registro);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    for (const id of ["avisos", "cfo", "junta"]) assert.match(fila(r.cuerpo, id), /Apagado/);
    assert.match(r.cuerpo, /Lo que corre solo/);
    const llamadas = e.log().trim().split("\n");
    assert.equal(llamadas.length, 3);
    assert.ok(llamadas.every((l) => l.startsWith("print gui/501/")), llamadas.join("|"));
    for (const id of ["avisos", "cfo", "junta"]) assert.equal(existsSync(e.plist(id)), false);
  });
});

test("enabling asks first: the confirmation says what it does, how often and what goes to Claude, and runs nothing", async () => {
  await conApp({}, async ({ e, pedir }) => {
    const junta = await encender(pedir, "junta");
    assert.equal(junta.codigo, 200);
    assert.match(junta.cuerpo, /¿Encender la junta del CFO\?/);
    assert.match(junta.cuerpo, /los lunes a las 8:00/);
    assert.match(junta.cuerpo, /A Claude viajan sólo totales/);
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
  await conApp({}, async ({ e, pedir }) => {
    for (const [id, extra] of [["avisos", { dias: "5" }], ["cfo", {}], ["junta", {}]]) {
      const r = await encender(pedir, id, { confirmar: "1", ...extra });
      assert.equal(r.codigo, 200, r.cuerpo);
      const texto = readFileSync(e.plist(id), "utf8");
      assert.ok(texto.includes(`<string>${process.execPath}</string>`), "the app's node runs the job");
      assert.ok(texto.includes(`${e.uso}/scripts/`), "the job runs the folder's scripts");
      assert.doesNotMatch(texto, /@@/);
      assert.equal(statSync(e.plist(id)).mode & 0o777, 0o600);
      assert.ok(e.cargado(id));
    }
    assert.match(readFileSync(e.plist("avisos"), "utf8"), /<string>--dias<\/string><string>5<\/string>/);
    assert.ok(readFileSync(e.plist("junta"), "utf8").includes(`<key>PATH</key><string>${process.execPath.replace(/\/[^/]*$/, "")}:${e.t}/bin:`) || readFileSync(e.plist("junta"), "utf8").includes(`${e.t}/bin`), "the meeting's PATH reaches claude");
    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    for (const id of ["avisos", "cfo", "junta"]) assert.match(fila(pagina, id), /Encendido/);
    assert.match(fila(pagina, "avisos"), /con 5 días de anticipación/);

    for (const id of ["avisos", "cfo", "junta"]) {
      assert.match((await pedir("POST", RUTAS.agentesApagar, { agente: id })).cuerpo, /¿Apagar/);
      assert.ok(e.cargado(id), "asking does not turn it off");
      assert.equal((await pedir("POST", RUTAS.agentesApagar, { agente: id, confirmar: "1" })).codigo, 200);
      assert.equal(e.cargado(id), false);
      assert.equal(existsSync(e.plist(id)), false);
    }
    assert.match(e.log(), /bootout gui\/501\/com\.finanzas-control\.cfo-junta/);
  });
});

test("the guards of the ops scripts hold: days 1–14, no second install, claude required, the folder must carry the code", async () => {
  await conApp({ conClaude: false }, async ({ e, pedir, ctx }) => {
    for (const dias of ["0", "15", "abc"]) {
      const r = await encender(pedir, "avisos", { confirmar: "1", dias });
      assert.equal(r.codigo, 409);
      assert.match(r.cuerpo, /los días de anticipación van de 1 a 14/);
    }
    assert.match((await encender(pedir, "junta", { confirmar: "1" })).cuerpo, /no encuentro el programa claude/);
    assert.equal(existsSync(e.plist("junta")), false);
    assert.equal((await encender(pedir, "cfo", { confirmar: "1" })).codigo, 200);
    const otra = await encender(pedir, "cfo", { confirmar: "1" });
    assert.equal(otra.codigo, 409);
    assert.match(otra.cuerpo, /ya hay uno instalado/);
    assert.equal(e.log().split("\n").filter((l) => l.startsWith("bootstrap")).length, 1);
    const vacia = join(e.t, "vacia"); mkdirSync(vacia);
    const sinCodigo = await pedir("POST", RUTAS.agentesEncender, { agente: "avisos", confirmar: "1" }, { agentes: e.deps({ carpeta: vacia }) });
    assert.match(sinCodigo.cuerpo, /no encuentro el código de finco/);
    assert.equal(existsSync(e.plist("avisos")), false);
    assert.equal(ctx.agentes.carpeta, e.uso);
  });
});

test("a launchctl that is missing reads ⊘, offers no switch and a confirmed enable changes nothing", async () => {
  await conApp({ conLaunchctl: false }, async ({ e, pedir }) => {
    const r = await pedir("GET", RUTAS.registro);
    for (const id of ["avisos", "cfo", "junta"]) {
      assert.match(fila(r.cuerpo, id), /⊘ No pude mirar/);
      assert.doesNotMatch(fila(r.cuerpo, id), /<form/);
    }
    const intento = await encender(pedir, "cfo", { confirmar: "1" });
    assert.equal(intento.codigo, 409);
    assert.match(intento.cuerpo, /no pude mirar el estado en esta Mac/);
    assert.equal(existsSync(e.plist("cfo")), false);
  });
});

test("an agent installed from another folder is named and offered a change; confirming moves it and keeps the days", async () => {
  await conApp({}, async ({ e, pedir }) => {
    const desdeOtra = e.deps({ carpeta: e.otra });
    assert.equal((await pedir("POST", RUTAS.agentesEncender, { agente: "avisos", confirmar: "1", dias: "7" }, { agentes: desdeOtra })).codigo, 200);
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.otra}/scripts/avisos.mjs`));

    const pagina = (await pedir("GET", RUTAS.registro)).cuerpo;
    assert.ok(fila(pagina, "avisos").includes(`<code>${e.otra}</code>`), "names the other folder");
    assert.match(fila(pagina, "avisos"), /Cambiar a esta carpeta/);
    assert.equal((await encender(pedir, "avisos", { confirmar: "1" })).codigo, 409, "without asking for the change a second install is refused");

    const pregunta = await encender(pedir, "avisos", { cambiar: "1" });
    assert.ok(pregunta.cuerpo.includes(`<code>${e.otra}</code>`) && pregunta.cuerpo.includes(`<code>${e.uso}</code>`));
    assert.ok(readFileSync(e.plist("avisos"), "utf8").includes(`${e.otra}/scripts`), "asking changes nothing");

    const hecho = await encender(pedir, "avisos", { cambiar: "1", confirmar: "1" });
    assert.equal(hecho.codigo, 200, hecho.cuerpo);
    const texto = readFileSync(e.plist("avisos"), "utf8");
    assert.ok(texto.includes(`${e.uso}/scripts/avisos.mjs`) && !texto.includes(e.otra));
    assert.match(texto, /<string>--dias<\/string><string>7<\/string>/);
    assert.ok(e.cargado("avisos"));
    assert.doesNotMatch(fila((await pedir("GET", RUTAS.registro)).cuerpo, "avisos"), /otra carpeta/);
  });
});

test("only the captain on the Mac reaches the routes, and a window without launchd access draws no block", async () => {
  for (const ruta of [RUTAS.agentesEncender, RUTAS.agentesApagar]) {
    assert.equal(claseDeRuta("POST", ruta, {}), "solo-mac");
    for (const rol of ["escritura", "lectura"]) assert.equal(permiteClase(rol, "solo-mac"), false);
  }
  await conApp({}, async ({ e, pedir }) => {
    const sin = await pedir("GET", RUTAS.registro, {}, { agentes: undefined });
    assert.doesNotMatch(sin.cuerpo, /Lo que corre solo/);
    const negado = await pedir("POST", RUTAS.agentesEncender, { agente: "cfo", confirmar: "1" }, { agentes: undefined });
    assert.equal(negado.codigo, 409);
    assert.equal(e.log(), "");
  });
});
