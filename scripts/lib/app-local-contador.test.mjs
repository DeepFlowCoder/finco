// Intent: «Paquete para tu contador» (FC-Entry 099). A link beside «Exportar mis datos» in «Tu registro» opens a page
// where the person chooses a calendar year and a person; the package is saved only from the finco window on the Mac,
// through its `finco-ventana:contador` link, and nothing on the page sends it anywhere. Invented household only
// (`tests/herramientas/hogar-contador.mjs`).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { copiaDeHogar, hogarContador } from "../../tests/herramientas/hogar-contador.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const base = mkdtempSync(join(tmpdir(), "contador-app-"));
after(() => rmSync(base, { recursive: true, force: true }));
const hogar = hogarContador({ base });

const contexto = (h, extra = {}) => ({
  rutas: { db: h.libro, sesiones: join(h.raiz, "s.jsonl"), local: join(h.raiz, "local.json"), store: join(h.raiz, "recl.json"), sesion: join(h.raiz, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
  // January 20 of 2026: the last closed year is 2025.
  hoy: "2026-01-20", apagar() {}, raiz: h.raiz, ...extra,
});
async function pagina(consulta = {}, { h = hogar, ...extra } = {}) {
  const r = await manejar({ metodo: "GET", ruta: RUTAS.registroContador, consulta, cuerpo: {}, ctx: contexto(h, extra) });
  assert.equal(r.codigo, 200, JSON.stringify(r.errores ?? null));
  return String(r.cuerpo);
}
const enlacesDeVentana = (html) => [...html.matchAll(/href="(finco-ventana:contador[^"]*)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
const seleccionado = (html, nombre) => html.match(new RegExp(`<select name="${nombre}"[^>]*>.*?<option value="([^"]*)" selected>`, "s"))?.[1] ?? null;

test("«Tu registro» shows «Paquete para tu contador» beside «Exportar mis datos», leading to its page", async () => {
  const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: {}, cuerpo: {}, ctx: contexto(hogar) });
  assert.equal(r.codigo, 200);
  const enlaces = [...String(r.cuerpo).matchAll(/<a class="reg-volver" href="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);
  const i = enlaces.findIndex(([texto]) => texto === "Exportar mis datos");
  assert.deepEqual(enlaces[i + 1], ["Paquete para tu contador", "/registro/contador"]);
});

test("with nothing chosen, the page offers the last closed year and the first person, and saves only through the window", async () => {
  const html = await pagina();
  assert.equal(seleccionado(html, "anio"), "2025");
  assert.equal(seleccionado(html, "persona"), "Ana");
  assert.match(html, /8 movimientos de 2 cuentas y tarjetas cuyo titular declarado es Ana\./);
  assert.match(html, /1 movimiento sin categoría y 1 retiro de efectivo de sus cuentas; 1 cuenta sin titular declarado \(1 movimiento de estas secciones\); 1 cuenta de los dos \(1 movimiento de estas secciones\)\./);
  assert.deepEqual(enlacesDeVentana(html), ["finco-ventana:contador?a=2025&p=Ana"]);
  // Nothing on the page sends the package: no form that writes, no address outside the app. The frame around it
  // (navigation and «apagar la app») is every page's and is left out.
  const propio = html.slice(html.indexOf('<div class="cont-hoja">'), html.indexOf("</main>"));
  assert.match(propio, /<form method="get" action="\/registro\/contador">/);
  assert.doesNotMatch(propio, /method="post"/i);
  assert.doesNotMatch(propio, /(href|action|src)="(https?:|mailto:|sms:)/i);
});

test("the person of the session is the default, and a chosen year and person are kept", async () => {
  assert.equal(seleccionado(await pagina({}, { persona: { nombre: "Beto", rol: "pareja" } }), "persona"), "Beto");
  const html = await pagina({ anio: "2024", persona: "beto" });
  assert.equal(seleccionado(html, "anio"), "2024");
  assert.equal(seleccionado(html, "persona"), "Beto");
  assert.deepEqual(enlacesDeVentana(html), ["finco-ventana:contador?a=2024&p=Beto"]);
});

test("a year without movements, an unknown person or a malformed year offer nothing to save and say why", async () => {
  for (const [consulta, motivo] of [
    [{ anio: "2019" }, "Ese año no tiene movimientos en finco. Elige uno de la lista."],
    [{ anio: "20x5" }, "Ese año no tiene movimientos en finco. Elige uno de la lista."],
    [{ persona: "Carla" }, "Esa persona no está declarada en tu hogar. Elige una de la lista."],
  ]) {
    const html = await pagina(consulta);
    assert.ok(html.includes(motivo), JSON.stringify(consulta));
    assert.deepEqual(enlacesDeVentana(html), [], JSON.stringify(consulta));
  }
});

test("a person who holds no account gets no save link, and a name is sent to the window encoded", async () => {
  const propio = copiaDeHogar(hogar, { base });
  const db = new DatabaseSync(propio.libro);
  db.exec("INSERT INTO participante (nombre, sesion_id) VALUES ('José Ñ', 's'); UPDATE cuenta SET titular = 'José Ñ' WHERE etiqueta = 'Cuenta Beto'");
  db.close();
  const beto = await pagina({ persona: "Beto" }, { h: propio });
  assert.ok(beto.includes("Ninguna cuenta ni tarjeta declara a esta persona como titular."));
  assert.deepEqual(enlacesDeVentana(beto), []);
  assert.deepEqual(enlacesDeVentana(await pagina({ persona: "José Ñ" }, { h: propio })), ["finco-ventana:contador?a=2025&p=Jos%C3%A9%20%C3%91"]);
});

test("a household with no declared people says so and offers nothing to save", async () => {
  const propio = copiaDeHogar(hogar, { base });
  const db = new DatabaseSync(propio.libro);
  db.exec("UPDATE seguro SET participante_id = NULL; DELETE FROM participante");
  db.close();
  const html = await pagina({}, { h: propio });
  assert.ok(html.includes("Tu hogar todavía no tiene personas declaradas. Declara quién es titular de cada cuenta y tarjeta en «Tu registro»."));
  assert.deepEqual(enlacesDeVentana(html), []);
});

test("without a ledger the page says so and offers nothing to save", async () => {
  const vacio = { raiz: mkdtempSync(join(base, "vacio-")), libro: null };
  vacio.libro = join(vacio.raiz, "data", "finance.sqlite");
  const html = await pagina({}, { h: vacio });
  assert.ok(html.includes("Aún no hay movimientos: carga tus estados de cuenta primero."));
  assert.deepEqual(enlacesDeVentana(html), []);
});
