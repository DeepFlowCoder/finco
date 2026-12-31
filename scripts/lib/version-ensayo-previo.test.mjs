// tanda: lenta
// Intent: FINC-49, part volver-siempre: «before swapping the package, the new version rehearses its migrations on a
// copy of the ledger and starts its server against that rehearsal; when that fails nothing changed», and a version
// counts as installed only after it opened the household. It runs the REAL module on fake packages built from this
// repository's code (tests/herramientas/ensayo-falso.mjs) over an invented ledger; only the Mac programs are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./ledger.mjs";
import { instalacionDe, registrarInstalacion } from "./instalaciones-hogar.mjs";
import { abrirHogarConPaquete, ensayarVersionNueva } from "./version-ensayo-previo.mjs";
import { paqueteFalso, sustitutosDeMac } from "../../tests/herramientas/ensayo-falso.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const LIBRO = "data/base_datos/ledger.sqlite";
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

/**
 * Runs `rehearse(own)` with the system temp folder pointed at `own`, a new empty folder of this test's own, and returns
 * what it left there. The shared temp folder cannot judge that: other rehearsals (files of the same batch run side by
 * side, other checkouts on the computer) make and remove folders with the same prefixes while this one runs. The module
 * reads `tmpdir()` on each call, and `tmpdir()` reads TMPDIR.
 */
async function leftoversOf(t, rehearse) {
  const own = mkdtempSync(join(tmpdir(), "ensayo-previo-tmp-"));
  t.after(() => rmSync(own, { recursive: true, force: true }));
  const shared = process.env.TMPDIR;
  process.env.TMPDIR = own;
  try { await rehearse(own); } finally { if (shared === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = shared; }
  return readdirSync(own);
}

/** An installed household: its ledger has every migration but the newest, as if the previous version wrote it. */
function hogar(t) {
  const base = mkdtempSync(join(tmpdir(), "ensayo-previo-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const migraciones = join(base, "migraciones");
  mkdirSync(migraciones);
  const todas = readdirSync(join(RAIZ, "db/migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const f of todas.slice(0, -1)) cpSync(join(RAIZ, "db/migrations", f), join(migraciones, f));
  const carpeta = join(base, "finco");
  mkdirSync(join(carpeta, "data/base_datos"), { recursive: true });
  const db = openLedger(join(carpeta, LIBRO));
  migrate(db, migraciones);
  db.close();
  return { base, carpeta, libro: join(carpeta, LIBRO) };
}

/** A fake finco.app of `version`; `ajustar` breaks its code. Returns the app folder. */
function paquete(t, base, version, ajustar = () => {}) {
  const sust = sustitutosDeMac(join(base, `sust-${version}`));
  // The package copies these stand-ins into its own bin and its launcher replaces PATH with that bin plus the system's, so a launchctl
  // made after the package is built would never be reached: it is made first and records every question it is asked.
  const registroDeConsultas = join(sust, "launchctl.consultas");
  writeFileSync(join(sust, "launchctl"), `#!/bin/sh\necho "$*" >> '${registroDeConsultas}'\nexit 113\n`, { mode: 0o755 });
  // The real package carries Tailscale's launcher as its own `tailscale`; without it «Tu registro» would never ask anyone.
  copyFileSync(join(RAIZ, "instalador/tailscale.sh"), join(sust, "tailscale"));
  chmodSync(join(sust, "tailscale"), 0o755);
  const destino = join(base, `dmg-${version}`);
  paqueteFalso({ version, destino, sustitutos: sust, ajustar });
  const montaje = join(base, `app-${version}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(montaje);
  execFileSync("tar", ["-xf", join(destino, readdirSync(destino).find((f) => f.endsWith(".dmg"))), "-C", montaje]);
  return { app: join(montaje, "finco.app"), sust, consultas: () => (existsSync(registroDeConsultas) ? readFileSync(registroDeConsultas, "utf8") : "") };
}

const puertoLibre = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** `filas` are `[carpeta, fila]` pairs of the Mac's list the children read; without them the list is empty, never the real Mac's. */
async function entorno(t, sust, filas = []) {
  // The children inherit this process's HOME and PATH: a throwaway HOME and a launchctl that knows no service keep «Tu registro»
  // from reading the Mac's own LaunchAgents and services while the version under test draws it.
  const casaDeEnsayo = mkdtempSync(join(tmpdir(), "ensayo-previo-casa-"));
  const antes = { HOME: process.env.HOME, FC_TAILSCALE_CANDIDATES: process.env.FC_TAILSCALE_CANDIDATES, PATH: process.env.PATH, PUERTO_APP: process.env.PUERTO_APP, FC_CANDADOS_RAIZ: process.env.FC_CANDADOS_RAIZ, FC_LISTA_INSTALACIONES: process.env.FC_LISTA_INSTALACIONES };
  const dirLista = mkdtempSync(join(tmpdir(), "ensayo-previo-lista-"));
  process.env.FC_LISTA_INSTALACIONES = join(dirLista, "instalaciones.json");
  for (const [carpeta, fila] of filas) registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta, nombre: `Hogar sintético ${fila}`, fila });
  process.env.HOME = casaDeEnsayo;
  // The package's Tailscale launcher tries absolute paths that HOME and PATH do not move: every case points them at a recorder of its own,
  // so no case can reach the Mac user's Tailscale and the one that must see the reopening ask it can read what was asked.
  const tailscale = join(casaDeEnsayo, "tailscale-de-la-mac");
  writeFileSync(tailscale, `#!/bin/sh\necho "$*" >> "$0.consultas"\nexit 127\n`, { mode: 0o755 });
  process.env.FC_TAILSCALE_CANDIDATES = tailscale;
  process.env.PATH = `${sust}:${antes.PATH}`;
  process.env.PUERTO_APP = String(await puertoLibre());
  process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "ensayo-previo-candados-"));
  t.after(() => {
    rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true });
    rmSync(dirLista, { recursive: true, force: true });
    rmSync(casaDeEnsayo, { recursive: true, force: true });
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  return { consultasDeTailscale: () => (existsSync(`${tailscale}.consultas`) ? readFileSync(`${tailscale}.consultas`, "utf8") : "") };
}

const escucha = (puerto) => fetch(`http://127.0.0.1:${puerto}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);

/** The local ports this system gives outgoing connections, as its kernel reports them; null where it has no such report. */
function puertosDeSalida() {
  const texto = process.platform === "linux" ? readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8")
    : process.platform === "darwin" ? execFileSync("sysctl", ["-n", "net.inet.ip.portrange.first", "net.inet.ip.portrange.last"], { encoding: "utf8" })
      : null;
  if (texto === null) return null;
  const [desde, hasta] = texto.trim().split(/\s+/).map(Number);
  return { desde, hasta };
}

test("a healthy new version migrates the copy, starts on it and leaves the live ledger and no folder behind", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8");
  await entorno(t, sust);
  const ledgerBefore = sha(h.libro);
  let whileServing = [];
  const left = await leftoversOf(t, (own) => ensayarVersionNueva({
    app, libro: h.libro, puerto: Number(process.env.PUERTO_APP),
    fetchFn: (url, init) => { whileServing = readdirSync(own); return fetch(url, init); },
  }));
  assert.equal(sha(h.libro), ledgerBefore, "the rehearsal wrote to the live ledger");
  assert.notDeepEqual(whileServing, [], "the rehearsal kept its copy outside the system temp folder, where this test cannot see it");
  assert.deepEqual(left, [], "the rehearsal left its copy behind");
  assert.equal(await escucha(process.env.PUERTO_APP), false);
});

// Intent: FINC-274, a healthy version refused by its own rehearsal: the drawn port was the local end of an outgoing
// connection, so the server's listen failed with EADDRINUSE while the free-port check, which sees only listeners, passed.
test("the rehearsal's server never draws a port this system gives outgoing connections", { timeout: 240_000 }, async (t) => {
  const salida = puertosDeSalida();
  if (!salida) return t.skip(`${process.platform} reports no range of outgoing ports`);
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8");
  await entorno(t, sust);
  // The two ends of the draw. When a listener holds an end, the next draw is an ordinary one and is judged the same way.
  for (const azar of [0, 1 - Number.EPSILON]) {
    t.mock.method(Math, "random", () => azar, { times: 1 });
    let puerto = null;
    await ensayarVersionNueva({ app, libro: h.libro, fetchFn: (url, init) => { puerto ??= Number(new URL(url).port); return fetch(url, init); } });
    assert.ok(puerto < salida.desde || puerto > salida.hasta, `the rehearsal drew ${puerto}, inside ${salida.desde}-${salida.hasta}`);
  }
});

test("a new version whose migration fails is refused with its own code and the live ledger is untouched", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8", (c) => writeFileSync(join(c, "db/migrations/9999_rota.sql"), "ESTO NO ES SQL;\n"));
  await entorno(t, sust);
  const ledgerBefore = sha(h.libro);
  const left = await leftoversOf(t, () => assert.rejects(ensayarVersionNueva({ app, libro: h.libro, fetchFn: fetch }), { codigo: "version-ensayo-migracion" }));
  assert.equal(sha(h.libro), ledgerBefore);
  assert.deepEqual(left, []);
});

test("a new version whose server does not start is refused with its own code and leaves the live ledger and no folder behind", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8", (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs")));
  await entorno(t, sust);
  const ledgerBefore = sha(h.libro);
  const left = await leftoversOf(t, () => assert.rejects(ensayarVersionNueva({ app, libro: h.libro, fetchFn: fetch }), { codigo: "version-ensayo-arranque" }));
  assert.equal(sha(h.libro), ledgerBefore);
  assert.deepEqual(left, []);
});

test("with both rows of the Mac's list taken, the rehearsal of the copy runs on its own list and the real household still opens", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust, consultas } = paquete(t, h.base, "v1.8");
  const otra = join(h.base, "otro-hogar");
  mkdirSync(otra);
  const { consultasDeTailscale } = await entorno(t, sust, [[otra, 1], [h.carpeta, 2]]);
  // The rehearsal must not reach the Mac's Tailscale, the real reopening (which keeps the Mac's environment) does: that difference is the
  // consumer passing the rehearsal environment on.
  await ensayarVersionNueva({ app, libro: h.libro, fetchFn: fetch, puerto: Number(process.env.PUERTO_APP) });
  assert.equal(consultas(), "", "the rehearsal of the copy asks launchd nothing: the copy would read as row 1 and look at the first household's services");
  assert.equal(consultasDeTailscale(), "", "the rehearsal of the copy asks the Mac's Tailscale nothing");
  const cookies = [];
  await abrirHogarConPaquete({ app, carpeta: h.carpeta, fetchFn: async (url, init) => { const r = await fetch(url, init); const c = r.headers.get("set-cookie"); if (c) cookies.push(c.split("=")[0]); return r; } });
  assert.deepEqual([...new Set(cookies)], [instalacionDe(h.carpeta).cookieApp], "the reopening is answered with row 2's own session cookie");
  assert.match(consultasDeTailscale(), /serve status --json/, "the real reopening does ask Tailscale, so the empty answer above is the rehearsal's isolation and not a page that never asks");
  assert.match(consultas(), /print gui\/\d+\/com\.finanzas-control\.[a-z-]*2\./, "the reopening reached the stand-in launchctl and asked about row 2's own labels, never the Mac's");
});

test("opening the real household: a version that opens it passes and one that does not is refused", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const sano = paquete(t, h.base, "v1.8");
  await entorno(t, sano.sust);
  await abrirHogarConPaquete({ app: sano.app, carpeta: h.carpeta, fetchFn: fetch });
  assert.equal(await escucha(process.env.PUERTO_APP), false, "the server stayed up after the check");
  const roto = paquete(t, h.base, "v1.9", (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs")));
  await assert.rejects(abrirHogarConPaquete({ app: roto.app, carpeta: h.carpeta, fetchFn: fetch }), { codigo: "version-no-abrio-hogar" });
});

// Intent: «La versión nueva no abrió tu registro después de instalarse»: on a household where the Mac asks «¿Quién
// eres?» (a partner on the list, or a list finco cannot read), every page without a chosen person redirects to that
// question, so the open check refused every new version. Invented people and logins.
const PAREJA = [
  { login: "titular@ejemplo.invalid", persona: "titular", nombre: "Titular Inventado", rol: "capitan" },
  { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja Inventada", rol: "lectura" },
];
const ILEGIBLE = [{ login: "otra@ejemplo.invalid", persona: "abuela", nombre: "Persona Inventada", rol: "lectura" }];

function conPersonas(t, personas) {
  const h = hogar(t);
  mkdirSync(join(h.carpeta, "data/hogar"), { mode: 0o700 });
  writeFileSync(join(h.carpeta, "data/hogar/personas.json"), `${JSON.stringify(personas)}\n`, { mode: 0o600 });
  return h;
}

/** `fetch`, keeping each request as "METHOD /path, status" in `pedidas`. */
const anotando = (pedidas) => async (url, init = {}) => {
  const r = await fetch(url, init);
  pedidas.push(`${init.method ?? "GET"} ${new URL(url).pathname}, ${r.status}`);
  return r;
};

for (const [caso, personas] of [["a partner on the list", PAREJA], ["a list finco cannot read", ILEGIBLE]]) {
  test(`opening the real household where the Mac asks «¿Quién eres?» (${caso}) passes as the captain`, { timeout: 240_000 }, async (t) => {
    const h = conPersonas(t, personas);
    const { app, sust } = paquete(t, h.base, "v1.8");
    await entorno(t, sust);
    const pedidas = [];
    await abrirHogarConPaquete({ app, carpeta: h.carpeta, fetchFn: anotando(pedidas) });
    // Without the question in the way this test would pass without proving anything.
    assert.deepEqual(pedidas.slice(1), ["GET /registro, 303", "POST /quien, 303", "GET /registro, 200"]);
    assert.equal(await escucha(process.env.PUERTO_APP), false, "the server stayed up after the check");
  });
}

test("a version that cannot show «Tu registro» is still refused on a household where the Mac asks «¿Quién eres?»", { timeout: 240_000 }, async (t) => {
  const h = conPersonas(t, PAREJA);
  const { app, sust } = paquete(t, h.base, "v1.8", (c) => {
    const ruta = join(c, "scripts/lib/app-local/rutas/comun.mjs");
    writeFileSync(ruta, readFileSync(ruta, "utf8").replace("paginaRegistro(estado)", "paginaRegistroRota(estado)"));
  });
  await entorno(t, sust);
  const pedidas = [];
  await assert.rejects(abrirHogarConPaquete({ app, carpeta: h.carpeta, fetchFn: anotando(pedidas) }), { codigo: "version-no-abrio-hogar" });
  assert.ok(pedidas.includes("POST /quien, 303"), `the check refused before answering «¿Quién eres?»: ${pedidas.join(" | ")}`);
});

test("a version whose own go-back program does not run counts as not opened: the window could not offer the way back", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8", (c) => writeFileSync(join(c, "scripts/actualizar-paquete.mjs"), "process.exit(1);\n"));
  await entorno(t, sust);
  await assert.rejects(abrirHogarConPaquete({ app, carpeta: h.carpeta, fetchFn: fetch }), { codigo: "version-no-abrio-hogar" });
});

test("a new version whose server starts but cannot show «Tu registro» is refused", { timeout: 240_000 }, async (t) => {
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8", (c) => {
    const ruta = join(c, "scripts/lib/app-local/rutas/comun.mjs");
    writeFileSync(ruta, readFileSync(ruta, "utf8").replace("paginaRegistro(estado)", "paginaRegistroRota(estado)"));
  });
  await entorno(t, sust);
  await assert.rejects(ensayarVersionNueva({ app, libro: h.libro, fetchFn: fetch, puerto: Number(process.env.PUERTO_APP) }), { codigo: "version-ensayo-arranque" });
  // Here the server did listen: it must be gone once the refusal is raised.
  assert.equal(await escucha(process.env.PUERTO_APP), false);
});

test("the rehearsal's copy of the ledger and the server's temporary folder live in the folder it is given, not in the system's", { timeout: 240_000 }, async (t) => {
  // Intent: FINC-71 part volumen-cifrado, (4): with the household in the encrypted volume no copy of its ledger may sit in clear (review FINC-210).
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8");
  await entorno(t, sust);
  const trabajo = mkdtempSync(join(tmpdir(), "trabajo-ensayo-"));
  t.after(() => rmSync(trabajo, { recursive: true, force: true }));
  const vistas = [], enElSistemaMientrasSirve = [];
  const enElSistema = await leftoversOf(t, async (own) => {
    const fetchFn = (...a) => { vistas.push(readdirSync(trabajo)); enElSistemaMientrasSirve.push(...readdirSync(own)); return fetch(...a); };
    await ensayarVersionNueva({ app, libro: h.libro, fetchFn, puerto: Number(process.env.PUERTO_APP), trabajo });
    assert.ok(vistas.length > 0);
    for (const dentro of vistas) { assert.equal(dentro.length, 1); assert.match(dentro[0], /^finco-ensayo-previo-/); }
    assert.deepEqual(readdirSync(trabajo), [], "nothing left behind");
    vistas.length = 0;
    await abrirHogarConPaquete({ app, carpeta: h.carpeta, fetchFn, trabajo });
    assert.ok(vistas.length > 0);
    for (const dentro of vistas) { assert.equal(dentro.length, 1); assert.match(dentro[0], /^finco-abrir-/); }
    assert.deepEqual(readdirSync(trabajo), []);
  });
  assert.deepEqual(enElSistemaMientrasSirve, [], "the system's temporary folder held something while the rehearsal served");
  assert.deepEqual(enElSistema, [], "the system's temporary folder was used");
});

test("the migration of the rehearsal opens a copy that lives outside the system's temporary folder", { timeout: 240_000 }, async (t) => {
  // Intent: FINC-71 part volumen-cifrado, (4), review FINC-210: the package's confinement admits only its tree and its TMPDIR, and the volume is neither.
  const h = hogar(t);
  const { app, sust } = paquete(t, h.base, "v1.8");
  await entorno(t, sust);
  const trabajo = mkdtempSync(join(tmpdir(), "trabajo-ensayo-"));
  const otroTmp = mkdtempSync(join(tmpdir(), "otro-tmp-"));
  t.after(() => rmSync(trabajo, { recursive: true, force: true }));
  t.after(() => rmSync(otroTmp, { recursive: true, force: true }));
  const antes = process.env.TMPDIR;
  process.env.TMPDIR = otroTmp;
  t.after(() => { if (antes === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antes; });
  await ensayarVersionNueva({ app, libro: h.libro, fetchFn: fetch, puerto: Number(process.env.PUERTO_APP), trabajo });
});
