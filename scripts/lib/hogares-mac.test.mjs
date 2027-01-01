// «Tus hogares» in the Mac's window and the household's name in its header: FINC-379, part hogar-nuevo-en-tu-mac. Intents,
// from that approved plan:
//   · the header names the household and leads to «Tus hogares»; the phone's door draws no name there; the Mac's pages say
//     the header's name;
//   · the Mac's households, «Abrir» and «Crear otro hogar» show only to whoever administers at the Mac («¿Quién eres?»);
//     anyone else at the Mac, and every phone, sees only this household, and cannot create one either;
//   · creating takes the free row and puts only the folder, the row and the name on the Mac-level list; a shared book's people
//     go to the Terminal's request, never to the list;
//   · a refusal creates nothing.
// And the project's plain-language rule (`lenguaje-claro.mjs`): the Terminal is what the app opens, never where a person is sent.
// Each test is its own invented Mac: a temp folder with its household and its own Mac-level list (`FC_LISTA_INSTALACIONES`).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";
import { configuracionHogar } from "./hogar-receptor.mjs";
import { sembrarHogar } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { MARCA_HOGAR_NUEVO } from "./hogares-mac.mjs";
import { contextoDelHogar, iniciarLibro } from "./libro-disco.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";
import { MAX_PERSONAS_LIBRO } from "./libro-juez.mjs";

const TMP = mkdtempSync(join(tmpdir(), "hogares-mac-"));
process.env.FC_CANDADOS_RAIZ = join(TMP, "candados");
after(() => rmSync(TMP, { recursive: true, force: true }));

const TITULAR = { login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" };
const PAREJA = { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja sintética", rol: "escritura" };
const EN_LA_MAC = "titular:mac";
const PAREJA_EN_LA_MAC = "pareja:mac";
const PAQUETE = "/Applications/finco.app";
let macs = 0;

/** An invented Mac: one household folder (with its people, when given) and the Mac-level list, empty until something registers. */
function unaMac({ personas = [TITULAR, PAREJA] } = {}) {
  const mac = join(TMP, `mac-${++macs}`);
  const raiz = join(mac, "casa-propia");
  mkdirSync(join(raiz, "data", "hogar"), { recursive: true, mode: 0o700 });
  if (personas.length) guardarPersonas(join(raiz, "data", "hogar"), personas);
  const lista = join(mac, "lista", "instalaciones.json");
  process.env.FC_LISTA_INSTALACIONES = lista;
  const pedidos = [];
  const pedir = async (metodo, ruta, { cuerpo = {}, consulta = {}, ...ctx } = {}) => manejar({
    metodo, ruta, cuerpo, consulta,
    ctx: { rutas: { db: join(mac, "sin-libro", "ledger.sqlite") }, raiz, bitacora: join(mac, "asesor"), apagar() {}, hogarNuevo: { paquete: PAQUETE, pedir: (p) => pedidos.push(p) }, ...ctx },
  });
  const listada = () => (existsSync(lista) ? JSON.parse(readFileSync(lista, "utf8")) : null);
  const vecinas = () => readdirSync(mac).filter((n) => n !== "lista").sort();
  return { mac, raiz, lista, pedir, pedidos, listada, vecinas };
}

const cabeza = (html) => /<a class="hogar-cabeza" href="([^"]*)" title="([^"]*)">([^<]*)<\/a>/.exec(html);
// The Mac's other households as the page lists them: this one is the card above, never a row; a row carries a state only while it cannot open.
const hogaresDe = (html) => [...html.matchAll(/<li class="hm-hogar" data-fila="(\d)"><div><b>([^<]*)<\/b>(?:<span class="tj-estado">([^<]*)<\/span>)?/g)].map((m) => ({ fila: Number(m[1]), nombre: m[2], estado: m[3] ?? null }));
const formulario = (html) => html.includes(`action="${RUTAS.hogaresCrear}"`);

test("the header names the household from the Mac-level list and leads to «Tus hogares»; on the phone's door it names none", async () => {
  const m = unaMac();
  const antes = await m.pedir("GET", RUTAS.hogares);
  assert.deepEqual(cabeza(antes.cuerpo)?.slice(1), [RUTAS.hogares, "Tus hogares", "Hogar de Capitán sintético"], "before it is listed, the name «Tus tarjetas» gives it");
  registrarInstalacion(m.lista, { carpeta: m.raiz, nombre: "Casa propia sint", fila: 1 });
  const r = await m.pedir("GET", RUTAS.hogares);
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.deepEqual(cabeza(r.cuerpo)?.slice(1), [RUTAS.hogares, "Tus hogares", "Casa propia sint"]);
  const telefono = await m.pedir("GET", RUTAS.hogares, { via: "hogar", quien: "titular:d-1" });
  assert.equal(telefono.codigo, 200, telefono.cuerpo.slice(0, 300));
  assert.equal(cabeza(telefono.cuerpo), null);
  assert.doesNotMatch(telefono.cuerpo, /<!--fc-hogar-->/, "the mark never reaches a page");
});

test("«Tus tarjetas» at the Mac names the household as the header does, a shared book too; on the phone it keeps the name its people give it", async () => {
  const m = unaMac();
  const config = configuracionHogar({ hogar: true, raiz: m.raiz, "tailnet-host": "mac-sint.ejemplo.invalid" });
  await sembrarHogar(config.rutas.db, { raiz: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), variante: "vacio" });
  registrarInstalacion(m.lista, { carpeta: m.raiz, nombre: "Casa propia sint", fila: 1 });
  const barra = (html) => /<a class="tj-hogar" href="\/hogares" title="Tus hogares">([^<]*) <span/.exec(html)?.[1];
  const mac = await m.pedir("GET", RUTAS.tarjetas, { rutas: config.rutas });
  assert.equal(mac.codigo, 200, mac.cuerpo.slice(0, 300));
  assert.deepEqual([barra(mac.cuerpo), cabeza(mac.cuerpo)?.[3]], ["Casa propia sint", "Casa propia sint"]);
  const telefono = await m.pedir("GET", RUTAS.tarjetas, { rutas: config.rutas, via: "hogar", quien: "titular:d-1" });
  assert.equal(telefono.codigo, 200, telefono.cuerpo.slice(0, 300));
  assert.equal(barra(telefono.cuerpo), "Hogar de Capitán sintético");
  const libro = unaMac();
  iniciarLibro(contextoDelHogar(libro.raiz), { persona: "titular", via: "mac" });
  registrarInstalacion(libro.lista, { carpeta: libro.raiz, nombre: "Casa padres sint", fila: 1 });
  const cartas = await libro.pedir("GET", RUTAS.tarjetas);
  assert.equal(cartas.codigo, 200, cartas.cuerpo.slice(0, 300));
  assert.deepEqual([barra(cartas.cuerpo), cabeza(cartas.cuerpo)?.[3]], ["Casa padres sint", "Casa padres sint"]);
});

test("whoever administers at the Mac sees the Mac's other household with «Abrir»; the partner at the Mac and every phone see only this household", async () => {
  const m = unaMac();
  const padres = join(m.mac, "finco-casa-padres-sint");
  mkdirSync(padres, { mode: 0o700 });
  registrarInstalacion(m.lista, { carpeta: m.raiz, nombre: "Casa propia sint", fila: 1 });
  registrarInstalacion(m.lista, { carpeta: padres, nombre: "Casa padres sint", fila: 2 });
  const admin = await m.pedir("GET", RUTAS.hogares, { quien: EN_LA_MAC });
  assert.equal(admin.codigo, 200, admin.cuerpo.slice(0, 300));
  assert.deepEqual(hogaresDe(admin.cuerpo), [{ fila: 2, nombre: "Casa padres sint", estado: null }]);
  assert.match(admin.cuerpo, /<a class="k-boton is-filled" href="finco-ventana:cambiarhogar\?fila=2" data-solo-ventana>Abrir<\/a>/);
  assert.doesNotMatch(admin.cuerpo, /cambiarhogar\?fila=1/, "this household has nothing to open");
  assert.equal(formulario(admin.cuerpo), false, "both rows are taken");
  for (const ctx of [{ quien: PAREJA_EN_LA_MAC }, { via: "hogar", quien: "titular:d-1" }, { via: "hogar", quien: "pareja:d-2" }]) {
    const r = await m.pedir("GET", RUTAS.hogares, ctx);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.deepEqual(hogaresDe(r.cuerpo), [], JSON.stringify(ctx));
    assert.doesNotMatch(r.cuerpo, /Casa padres sint|cambiarhogar|Crear otro hogar/, JSON.stringify(ctx));
    assert.match(r.cuerpo, /Capitán sintético<\/b><span class="tj-rol" data-rol="capitan">Administra</, "this household's people are still there");
    const nombre = ctx.via === "hogar" ? "Hogar de Capitán sintético" : "Casa propia sint";
    assert.match(r.cuerpo, new RegExp(`<h2 class="tj-titulo">${nombre}</h2>`), "at the Mac the card names the household as the header does");
  }
});

test("the partner at the Mac cannot create a household: the request changes neither the list nor the folders", async () => {
  const m = unaMac();
  const antes = m.vecinas();
  const r = await m.pedir("POST", RUTAS.hogaresCrear, { quien: PAREJA_EN_LA_MAC, cuerpo: { nombre: "Casa padres sint", tipo: "hogar", nombre_este: "Casa propia sint" } });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.equal(m.listada(), null);
  assert.deepEqual(m.vecinas(), antes);
  assert.deepEqual(m.pedidos, []);
  assert.equal(formulario(r.cuerpo), false);
});

test("creating takes the free row, names this household first, lists only folder, row and name, and hands the rest to the Terminal", async () => {
  const m = unaMac();
  const pagina = await m.pedir("GET", RUTAS.hogares);
  assert.ok(formulario(pagina.cuerpo), "a free row offers «Crear otro hogar»");
  assert.deepEqual(juzgarPagina(pagina.cuerpo), []);
  assert.match(pagina.cuerpo, /¿Cómo se llama este hogar\?<input type="text" name="nombre_este"/, "an unlisted household is named first");
  assert.match(pagina.cuerpo, /<input type="radio" name="tipo" value="hogar" checked required><span><b>Hogar<\/b>/);
  assert.match(pagina.cuerpo, /<input type="radio" name="tipo" value="libro" required><span><b>Libro compartido<\/b>/);
  // A book's people: the titles «Nombre» and «Peso» show once, and every field still says to a screen reader which it is.
  assert.equal(pagina.cuerpo.match(/<span>Nombre<\/span><span>Peso<\/span>/g)?.length, 1);
  const campos = [...pagina.cuerpo.matchAll(/<input type="(?:text|number)" name="persona_(\d+)_(nombre|peso)"[^>]*>/g)];
  assert.ok(campos.length > 0);
  for (const [campo, n, cual] of campos) assert.match(campo, new RegExp(`aria-label="${cual === "nombre" ? "Nombre" : "Peso"} de la persona ${n}"`), campo);

  const r = await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo: { nombre: "Casa padres sint", tipo: "hogar", nombre_este: "Casa propia sint" } });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  const nueva = join(realpathSync(m.mac), "finco-casa-padres-sint");
  assert.deepEqual(m.listada(), [
    { carpeta: realpathSync(m.raiz), nombre: "Casa propia sint", fila: 1 },
    { carpeta: nueva, nombre: "Casa padres sint", fila: 2 },
  ]);
  assert.deepEqual(readdirSync(nueva), [MARCA_HOGAR_NUEVO], "the new folder holds only its mark until the Terminal makes the household");
  assert.deepEqual(JSON.parse(readFileSync(join(nueva, MARCA_HOGAR_NUEVO), "utf8")), { formato: 1, tipo: "hogar" });
  assert.deepEqual(m.pedidos, [{ raiz: m.raiz, fila: 2, personas: [], paquete: PAQUETE }]);
  assert.match(r.cuerpo, /<h2 class="tj-titulo">La Terminal crea «Casa padres sint»<\/h2><p class="tj-detalle">Ahí ves su código de recuperación una sola vez\./);
  assert.deepEqual(juzgarPagina(r.cuerpo), []);
  assert.deepEqual(hogaresDe(r.cuerpo), [{ fila: 2, nombre: "Casa padres sint", estado: "Sin terminar" }]);
  assert.doesNotMatch(r.cuerpo, /Terminar de crear/, "while the Terminal makes it, nothing here starts a second one");
  assert.match(r.cuerpo, new RegExp(`<a class="k-boton is-filled" href="${RUTAS.hogares}">Volver a cargar</a></div></article>`), "the card reloads «Tus hogares»");
  const recargada = await m.pedir("GET", RUTAS.hogares);
  assert.match(recargada.cuerpo, new RegExp(`<a class="k-action" href="${RUTAS.hogares}\\?terminar=2">Terminar de crear</a>`), "reloaded, a making that stopped can be finished");

  const terminar = await m.pedir("GET", RUTAS.hogares, { consulta: { terminar: "2" } });
  assert.match(terminar.cuerpo, /<h2 class="tj-titulo">Terminar de crear «Casa padres sint»<\/h2>/);
  assert.deepEqual(juzgarPagina(terminar.cuerpo), []);
  assert.match(terminar.cuerpo, /<input type="hidden" name="fila" value="2">/);
  assert.doesNotMatch(terminar.cuerpo, /name="nombre"|Personas del libro compartido/, "finishing asks nothing again");
  await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo: { fila: "2" } });
  assert.deepEqual(m.pedidos.at(-1), { raiz: m.raiz, fila: 2, personas: [], paquete: PAQUETE });
  assert.equal(m.listada().length, 2, "finishing lists nothing again");

  const tercera = await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo: { nombre: "Otra casa sint", tipo: "hogar" } });
  assert.match(tercera.cuerpo, /Esta Mac ya tiene sus dos hogares\./);
  assert.equal(m.listada().length, 2);
  assert.equal(m.pedidos.length, 2);
  assert.deepEqual(m.vecinas(), ["casa-propia", "finco-casa-padres-sint"]);
});

test("a shared book's people, weights and «Soy yo» go to the Terminal's request and never onto the Mac-level list", async () => {
  const m = unaMac();
  registrarInstalacion(m.lista, { carpeta: m.raiz, nombre: "Casa propia sint", fila: 1 });
  const cuerpo = { nombre: "Casa padres sint", tipo: "libro", persona_1_nombre: "Mamá sint", persona_1_peso: "2", persona_2_nombre: "", persona_3_nombre: "Yo sint", persona_3_peso: "", yo: "3" };
  const r = await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.deepEqual(m.pedidos.map((p) => p.personas), [[{ nombre: "Mamá sint", peso: 2, yo: false }, { nombre: "Yo sint", peso: 1, yo: true }]]);
  const nueva = join(realpathSync(m.mac), "finco-casa-padres-sint");
  assert.deepEqual(JSON.parse(readFileSync(join(nueva, MARCA_HOGAR_NUEVO), "utf8")), { formato: 1, tipo: "libro" });
  const lista = readFileSync(m.lista, "utf8");
  for (const dato of ["Mamá sint", "Yo sint", TITULAR.login, TITULAR.nombre]) assert.equal(lista.includes(dato), false, dato);
  const terminar = await m.pedir("GET", RUTAS.hogares, { consulta: { terminar: "2" } });
  assert.match(terminar.cuerpo, /Personas del libro compartido/, "a book whose making stopped asks its people again: the request left with the Terminal");
});

test("«Soy yo» on the form's last row, past rows left empty, marks that person and is never read as «Ninguna soy yo»", async () => {
  const m = unaMac();
  registrarInstalacion(m.lista, { carpeta: m.raiz, nombre: "Casa propia sint", fila: 1 });
  const pagina = await m.pedir("GET", RUTAS.hogares);
  assert.match(pagina.cuerpo, new RegExp(`<input type="radio" name="yo" value="${MAX_PERSONAS_LIBRO}">Soy yo`), "the form offers «Soy yo» on its last row");
  const cuerpo = { nombre: "Casa hermanos sint", tipo: "libro", persona_1_nombre: "Hermana sint", [`persona_${MAX_PERSONAS_LIBRO}_nombre`]: "Yo sint", yo: String(MAX_PERSONAS_LIBRO) };
  const r = await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.deepEqual(m.pedidos.map((p) => p.personas), [[{ nombre: "Hermana sint", peso: 1, yo: false }, { nombre: "Yo sint", peso: 1, yo: true }]]);
});

test("a refusal says why and creates nothing: a weight out of range, a repeated name, «Soy yo» on a row left empty or past the form's rows, a book with no administrator, and the app run from a checkout", async () => {
  const casos = [
    [{}, { nombre: "Casa padres sint", tipo: "libro", nombre_este: "Casa propia sint", persona_1_nombre: "Mamá sint", persona_1_peso: "0" }, "El peso de cada persona es un número entero del 1 al 99."],
    [{}, { nombre: "Casa propia sint", tipo: "hogar", nombre_este: "casa propia sint" }, "Ya hay un hogar con ese nombre en esta Mac."],
    [{}, { nombre: "Casa padres sint", tipo: "libro", nombre_este: "Casa propia sint", persona_1_nombre: "Mamá sint", yo: "2" }, "«Soy yo» va en una persona que escribiste."],
    [{}, { nombre: "Casa padres sint", tipo: "libro", nombre_este: "Casa propia sint", persona_1_nombre: "Mamá sint", yo: String(MAX_PERSONAS_LIBRO + 1) }, "«Soy yo» va en una persona que escribiste."],
    [{ personas: [] }, { nombre: "Casa padres sint", tipo: "libro", nombre_este: "Casa propia sint", persona_1_nombre: "Mamá sint" }, "El libro compartido necesita saber quién eres: agrégate primero en «Aparatos»."],
    [{ sinPaquete: true }, { nombre: "Casa padres sint", tipo: "hogar", nombre_este: "Casa propia sint" }, "«Crear otro hogar» se usa desde finco.app, no desde una carpeta de desarrollo."],
  ];
  for (const [{ sinPaquete, ...mac }, cuerpo, frase] of casos) {
    const m = unaMac(mac);
    const antes = m.vecinas();
    const r = await m.pedir("POST", RUTAS.hogaresCrear, { cuerpo, ...(sinPaquete ? { hogarNuevo: { pedir: (p) => m.pedidos.push(p) } } : {}) });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.ok(r.cuerpo.includes(`<p class="hm-rechazo" role="alert">${frase}</p>`), `${frase}\n${r.cuerpo.match(/hm-rechazo[^<]*<\/p>|$/)[0]}`);
    assert.match(r.cuerpo, /<details class="hm-crear hm-elige" id="crear" open>/, "the folded form opens again to show why");
    assert.equal(m.listada(), null, frase);
    assert.deepEqual(m.vecinas(), antes, frase);
    assert.deepEqual(m.pedidos, [], frase);
  }
});
