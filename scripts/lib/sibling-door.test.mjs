// Siblings invited into the administrator's tailnet reach the parents' household, and only it. The plan for two
// households chose `acceso_hermanos` = `invitar`: each sibling joins the administrator's Tailscale network as a user,
// like the partner, so the network lets their phone reach the Mac and finco's own door decides who enters which
// household. These tests own that door half: a login on the parents' list enters with the role the list gives it,
// an invited login on no list is refused, and the first household's door refuses every sibling. Two invented
// installations share one throwaway Mac list; the door is the real request handler and its whois reader the real
// one, asking a stand-in `tailscale` that answers from one invented tailnet (tests/herramientas/tailnet-de-prueba.mjs).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { abrirEnrolamiento, guardarPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { migrate, openLedger } from "./ledger.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { tailscaleDePrueba } from "../../tests/herramientas/tailnet-de-prueba.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const TMP = mkdtempSync(join(tmpdir(), "hermanos-"));
process.env.FC_CANDADOS_RAIZ = join(TMP, "candados");
after(() => rmSync(TMP, { recursive: true, force: true }));
process.env.PATH = `${tailscaleDePrueba(join(TMP, "tailscale"))}${delimiter}${process.env.PATH}`;

const LISTA = join(TMP, "mac", "instalaciones.json");
process.env.FC_LISTA_INSTALACIONES = LISTA;
const CASA = join(TMP, "casa"), PADRES = join(TMP, "padres");
for (const d of [CASA, PADRES]) mkdirSync(d, { mode: 0o700 });
registrarInstalacion(LISTA, { carpeta: CASA, nombre: "Casa", fila: 1 });
registrarInstalacion(LISTA, { carpeta: PADRES, nombre: "Padres", fila: 2 });

// The logins and the phone addresses are those of tests/fixtures/tailscale/tailnet-dos-hogares.json.
const HOST = "mac-sint.tail0000.ts.net";
const CAPITAN = { login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan", ip: "100.64.0.2" };
const PAREJA = { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja sintética", rol: "escritura", ip: "100.64.0.3" };
const HERMANA = { login: "hermana@ejemplo.invalid", persona: "hermana", nombre: "Hermana sintética", rol: "lectura", ip: "100.64.0.4" };
const HERMANO = { login: "hermano@ejemplo.invalid", persona: "hermano", nombre: "Hermano sintético", rol: "escritura", ip: "100.64.0.5" };
const PRIMO = { login: "primo@ejemplo.invalid", ip: "100.64.0.7" };
const ahora = new Date("2026-10-06T18:00:00Z");
const ESCRITURA = { metodo: "POST", ruta: RUTAS.gruposGuardar, cuerpo: {} };

/** One household's door on its own folder and list, with a real ledger so a writer's daily restore point can be made. */
function puerta(raiz, personas) {
  const config = configuracionHogar({ hogar: true, "tailnet-host": HOST, raiz });
  mkdirSync(config.datos, { recursive: true, mode: 0o700 });
  const db = openLedger(config.rutas.db);
  try { migrate(db, join(RAIZ, "db", "migrations")); } finally { db.close(); }
  guardarPersonas(config.dir, personas.map(({ ip, ...p }) => p));
  let despachos = 0;
  const manejador = crearManejadorHogar({ config, apagar() {}, reloj: () => ahora, version() {},
    despachar: () => { despachos++; return { codigo: 200, tipo: "application/json", cuerpo: "{}" }; } });
  const origen = `http://${HOST}:${config.puerto}`;
  const de = (quien, cookie) => ({ host: `${HOST}:${config.puerto}`, origin: origen, "tailscale-user-login": quien.login,
    "x-forwarded-for": quien.ip, ...(cookie ? { cookie } : {}) });
  const pedir = (quien, { metodo = "GET", ruta = RUTAS.gasto, cuerpo = {}, cookie } = {}) =>
    manejador({ metodo, ruta, cuerpo, remoto: "127.0.0.1", cabeceras: de(quien, cookie) });
  return { config, despachos: () => despachos, pedir,
    abrir: (persona, codigo) => abrirEnrolamiento(config.dir, persona, codigo, ahora),
    entrar: (quien, codigo) => pedir(quien, { metodo: "POST", ruta: "/entrar", cuerpo: { codigo } }),
    vivas: () => sesionesDeHogar(config.dir, ahora).filter((s) => s.estado === "viva").map((s) => s.persona).sort() };
}

const cookieDe = (r) => r.cabeceras["set-cookie"].split(";")[0];
const casa = puerta(CASA, [CAPITAN, PAREJA]);
const padres = puerta(PADRES, [CAPITAN, HERMANA, HERMANO]);

test("a sibling on the parents' list enters the parents' door with the role the list gives: the reader reads, the writer writes", async () => {
  padres.abrir("hermana", "CODIGO-HERMANA");
  const hermana = await padres.entrar(HERMANA, "CODIGO-HERMANA");
  assert.equal(hermana.codigo, 303, hermana.motivo);
  assert.match(cookieDe(hermana), /^hogar_sesion_2=/);
  const antes = padres.despachos();
  assert.equal((await padres.pedir(HERMANA, { cookie: cookieDe(hermana) })).codigo, 200);
  const escribe = await padres.pedir(HERMANA, { ...ESCRITURA, cookie: cookieDe(hermana) });
  assert.equal(escribe.codigo, 403);
  assert.equal(escribe.motivo, "rol-sin-permiso");
  assert.equal(padres.despachos(), antes + 1, "only her page was dispatched");

  padres.abrir("hermano", "CODIGO-HERMANO");
  const hermano = await padres.entrar(HERMANO, "CODIGO-HERMANO");
  assert.equal(hermano.codigo, 303, hermano.motivo);
  const suya = await padres.pedir(HERMANO, { ...ESCRITURA, cookie: cookieDe(hermano) });
  assert.equal(suya.codigo, 200, suya.motivo);
  assert.equal(padres.despachos(), antes + 2, "his write was dispatched");
  assert.deepEqual(padres.vivas(), ["hermana", "hermano"]);
});

test("a person invited into the tailnet who is on no list of the parents' household is refused, and spends nobody's code", async () => {
  padres.abrir("titular", "CODIGO-CAPITAN");
  const antes = padres.despachos();
  for (const intento of [{}, { metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-CAPITAN" } }, ESCRITURA]) {
    const r = await padres.pedir(PRIMO, intento);
    assert.equal(r.codigo, 403);
    assert.equal(r.motivo, "identidad-desconocida");
    assert.equal(r.cabeceras?.["set-cookie"], undefined);
  }
  assert.equal(padres.despachos(), antes);
  assert.equal((await padres.entrar(CAPITAN, "CODIGO-CAPITAN")).codigo, 303, "the captain's code still works");
});

test("the first household's door refuses every sibling, even with the session the parents' door gave them; its own people still enter", async () => {
  padres.abrir("hermana", "CODIGO-HERMANA-2");
  const deLosPadres = cookieDe(await padres.entrar(HERMANA, "CODIGO-HERMANA-2"));
  const valor = deLosPadres.split("=")[1];
  casa.abrir("titular", "CODIGO-CASA");
  for (const hermano of [HERMANA, HERMANO]) {
    for (const intento of [{}, { cookie: deLosPadres }, { cookie: `hogar_sesion=${valor}` },
      { metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-CASA" } }, ESCRITURA]) {
      const r = await casa.pedir(hermano, intento);
      assert.equal(r.codigo, 403, `${hermano.persona} ${JSON.stringify(intento)}`);
      assert.equal(r.motivo, "identidad-desconocida");
    }
  }
  assert.equal(casa.despachos(), 0);
  assert.deepEqual(casa.vivas(), []);

  casa.abrir("pareja", "CODIGO-PAREJA");
  const pareja = await casa.entrar(PAREJA, "CODIGO-PAREJA");
  assert.equal(pareja.codigo, 303, pareja.motivo);
  assert.match(cookieDe(pareja), /^hogar_sesion=/);
  assert.equal((await casa.pedir(PAREJA, { cookie: cookieDe(pareja) })).codigo, 200);
  assert.equal((await casa.entrar(CAPITAN, "CODIGO-CASA")).codigo, 303, "nobody spent the captain's code");
});

test("the partner, on the first household's list only, does not enter the parents' household", async () => {
  padres.abrir("titular", "CODIGO-CAPITAN-2");
  const r = await padres.entrar(PAREJA, "CODIGO-CAPITAN-2");
  assert.equal(r.codigo, 403);
  assert.equal(r.motivo, "identidad-desconocida");
});
