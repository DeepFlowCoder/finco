// FIC-83 · «Mandar estado» desde el teléfono del capitán (SPEC-app-local§hogar H8, §elegir-pdf).
// Intención: la pregunta del capitán «¿se pueden incluir los estados de cuenta desde el celular?».
// Hogar INVENTADO en un árbol de descarte, personas y nodo sintéticos, estados FABRICADOS desde
// `tests/fixtures/pdf-estado/`; el receptor y los actos son los REALES (el hijo `ordenar-estados`
// clasifica). Ningún test lee `data/`. El techo del cuerpo y el 415 se miden por HTTP en `hogar.test.mjs`.
//
// Correr: node --test scripts/lib/hogar-estados.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAREJA = "pareja@ejemplo.invalid";
const AHORA = new Date("2026-10-06T18:00:00Z");
const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];

const bbva = () => {
  const x = readFileSync(join(ROOT, "tests/fixtures/pdf-estado/estado-bbva-sintetico.xhtml"), "utf8")
    .replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}
    <word xMin="24.000000" yMin="40.000000" xMax="50.000000" yMax="49.000000">BBVA</word>
    <word xMin="56.000000" yMin="40.000000" xMax="90.000000" yMax="49.000000">Mexico</word>`);
  return Buffer.from(pdfDeTexto(parseFixture(x)));
};

const FRONTERA = "----frontera-hogar-fic83";
const multipart = (archivos) => ({ tipo: `multipart/form-data; boundary=${FRONTERA}`, cuerpo: Buffer.concat([
  ...archivos.flatMap((a) => [Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="pdf"; filename="${a.nombre}"\r\nContent-Type: application/pdf\r\n\r\n`), a.bytes, Buffer.from("\r\n")]),
  Buffer.from(`--${FRONTERA}--\r\n`)]) });

/** Un hogar con las dos personas ya enroladas, cada una con su nodo y su cookie. */
async function hogar(t, { rol = "escritura", version = () => {} } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-hogar-estados-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  mkdirSync(join(config.datos, "base_datos"), { recursive: true, mode: 0o700 });
  mkdirSync(config.rutas.estados, { recursive: true, mode: 0o700 });
  const h = openLedger(config.rutas.db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  guardarPersonas(config.dir, personas(rol));
  let nodo = null;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => nodo, reloj: () => AHORA, version });
  const cabecerasDe = (login) => ({ host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": login, "x-forwarded-for": "100.64.0.2" });
  const quienes = {};
  for (const [persona, login] of [["titular", CUENTA_SINT], ["pareja", PAREJA]]) {
    nodo = { id: `nodo-${persona}`, login };
    abrirEnrolamiento(config.dir, persona, "CODIGO-SINTETICO", AHORA);
    const r = await manejador({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" }, cabeceras: cabecerasDe(login), remoto: "127.0.0.1" });
    assert.equal(r.codigo, 303, r.motivo);
    quienes[persona] = { login, cookie: r.cabeceras["set-cookie"].split(";")[0] };
  }
  const pedir = (persona, { metodo = "GET", ruta, cuerpo = {}, archivos = null, soloJuicio = false, sinCookie = false }) => {
    nodo = { id: `nodo-${persona}`, login: quienes[persona].login };
    return manejador({ metodo, ruta, cuerpo, archivos, soloJuicio, consulta: {}, remoto: "127.0.0.1", cabeceras: { ...cabecerasDe(quienes[persona].login), ...(sinCookie ? {} : { cookie: quienes[persona].cookie }) } });
  };
  const bandeja = join(config.rutas.estados, "_bandeja");
  return { config, pedir, bandeja, enBandeja: () => (existsSync(bandeja) ? readdirSync(bandeja).sort() : []) };
}

const RUTAS_NUEVAS = [["POST", RUTAS.estadosRecibirGuardar]];
const RUTAS_DE_LA_MAC = [["POST", RUTAS.estadosSimular], ["POST", RUTAS.estadosGuardar], ["POST", RUTAS.estadosOcrSimular], ["POST", RUTAS.estadosOcrGuardar],
  ["POST", RUTAS.bandejaOrdenarSimular], ["POST", RUTAS.bandejaOrdenarGuardar], ["POST", RUTAS.bandejaCargarSimular], ["POST", RUTAS.bandejaCargarGuardar]];

test("FIC-83 · el capitán abre «Tus estados de cuenta», manda un PDF y queda en la bandeja; la pantalla dice cuenta y mes y no promete incorporar", async (t) => {
  const h = await hogar(t);
  const vista = await h.pedir("titular", { ruta: RUTAS.estados });
  assert.equal(vista.codigo, 200);
  assert.match(vista.cuerpo, /<input type="file" name="pdf"/);
  assert.doesNotMatch(vista.cuerpo, /en tu Mac/);
  const r = await h.pedir("titular", { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, archivos: multipart([{ nombre: "2026-01.pdf", bytes: bbva() }]) });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 500));
  assert.equal(h.enBandeja().length, 1, "el PDF queda en data/estados_cuenta/_bandeja");
  assert.match(r.cuerpo, /data-lote="se-intentara"[\s\S]*?<span class="es-sub">bbva · ene/i, "dice cuenta y mes");
  assert.match(r.cuerpo, /Incorpóralo en finco de tu Mac/);
  assert.doesNotMatch(r.cuerpo, /en tu Mac|Incorporar \d|action="\/estados\/guardar|action="\/estados\/ocr/, "ni «en tu Mac» como lugar de quien mira, ni botón de incorporar ni de OCR");
  // Mandar el mismo archivo otra vez no lo duplica.
  const otra = await h.pedir("titular", { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, archivos: multipart([{ nombre: "otra.pdf", bytes: bbva() }]) });
  assert.equal(otra.codigo, 200);
  assert.equal(h.enBandeja().length, 1);
  assert.match(otra.cuerpo, /ya estaba en la bandeja de tu Mac/);
});

test("FIC-83 · el capitán no incorpora ni lee por OCR desde el teléfono: esas cuatro rutas siguen siendo de la Mac (403)", async (t) => {
  const h = await hogar(t);
  for (const [metodo, ruta] of RUTAS_DE_LA_MAC) {
    const r = await h.pedir("titular", { metodo, ruta, cuerpo: { lote: "a".repeat(64), token: "b".repeat(64) } });
    assert.equal(r.codigo, 403, `${metodo} ${ruta}`);
  }
  assert.deepEqual(h.enBandeja(), []);
});

test("FIC-83 · la pareja, en lectura y en escritura, recibe 403 en cada ruta de estados y nada llega a la bandeja", async (t) => {
  for (const rol of ["lectura", "escritura"]) {
    const h = await hogar(t, { rol });
    for (const [metodo, ruta] of [...RUTAS_NUEVAS, ...RUTAS_DE_LA_MAC]) {
      const r = await h.pedir("pareja", { metodo, ruta, archivos: metodo === "POST" ? multipart([{ nombre: "x.pdf", bytes: bbva() }]) : null });
      assert.equal(r.codigo, 403, `${rol} ${metodo} ${ruta}`);
    }
    // FIC-99: la lista de la bandeja es lectura (como lo era GET /bandeja), pero sin elegir, mandar ni incorporar.
    const g = await h.pedir("pareja", { metodo: "GET", ruta: RUTAS.estados, archivos: null });
    assert.equal(g.codigo, 200, `${rol} GET ${RUTAS.estados}`);
    assert.doesNotMatch(g.cuerpo, /multipart\/form-data|Incorporar|Elegir PDF|Cargar todo/, `${rol}: la pareja no ve los bloques de mandar ni de cargar`);
    assert.deepEqual(h.enBandeja(), []);
  }
});

test("FIC-83 · sin versión instalada aprobada, recibir no copia nada", async (t) => {
  const h = await hogar(t, { version: () => { throw Object.assign(new Error("x"), { motivo: "hogar-sin-version-aprobada" }); } });
  const r = await h.pedir("titular", { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, archivos: multipart([{ nombre: "descarga.pdf", bytes: bbva() }]) });
  assert.equal(r.codigo, 409);
  assert.deepEqual(h.enBandeja(), []);
  assert.equal(existsSync(h.bandeja), false);
});

test("FIC-83 · un no-PDF mandado por el teléfono se juzga como en la Mac: no se copia", async (t) => {
  const h = await hogar(t);
  const r = await h.pedir("titular", { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, archivos: multipart([{ nombre: "falso.pdf", bytes: Buffer.from("esto no es un PDF") }]) });
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /data-recibido="no-es-pdf"/);
  assert.deepEqual(h.enBandeja(), []);
});

test("FIC-83 · antes de leer un cuerpo grande el receptor juzga la identidad: sin sesión o la pareja reciben 403; el capitán puede subir", async (t) => {
  const h = await hogar(t);
  const juicio = (persona) => h.pedir(persona, { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, soloJuicio: true });
  assert.equal(await juicio("titular"), null);
  assert.equal((await juicio("pareja")).codigo, 403);
  assert.equal((await h.pedir("titular", { metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, soloJuicio: true, sinCookie: true })).codigo, 403);
});
