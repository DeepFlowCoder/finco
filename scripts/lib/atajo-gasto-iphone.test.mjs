// atajo-gasto-iphone.test — what finco's iPhone app reads of the «Gasto» key contract, proved against the real door.
// Intent: «a node test pinning the pairing link and response fields the app parses, read from finco's own source»
// (docs/atajo-gasto.md, docs/iphone.md). The app's mirror is `ios/FincoCore/Sources/FincoCore/GastoContract.swift`; each
// value is read from finco's own source or from what the door answers, never typed twice. Hogar INVENTADO, whois de
// mentira y reloj inyectado; the door (`crearManejadorHogar`) and the Mac's «Aparatos» are the real ones.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The line act takes real locks: a root of its own.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "atajo-iphone-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { IPHONE_APP } from "./app-local/contrato-aparatos.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";
import { MAX_LINEAS_POR_LOTE, MAX_TEXTO } from "./acciones/atajo-gasto.mjs";
import { aparatos } from "./acciones/aparatos.mjs";
import { FILAS_DE_HOGAR } from "./instalaciones-hogar.mjs";
import { MOTIVOS_DE_SESION } from "./sesiones-telefono.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const ESPEJO = join(RAIZ, "ios", "FincoCore", "Sources", "FincoCore", "GastoContract.swift");
const PAREJA = "pareja@ejemplo.invalid";
const leer = (ruta) => readFileSync(join(RAIZ, ruta), "utf8");
const DIA_S = 86_400;

/** The app's literal for each value, one `public static let` per line: a string, an integer or a list of strings. */
function espejoSwift() {
  const valores = {};
  for (const [, nombre, valor] of readFileSync(ESPEJO, "utf8").matchAll(/^\s*public static let (\w+)(?:: [^=]+)? = (.+)$/gm)) valores[nombre] = JSON.parse(valor.startsWith('"') ? `"${valor.split(/"\s*\+\s*"/).join("").slice(1, -1)}"` : valor);
  return valores;
}
const swift = espejoSwift();

function hogar(t, { rol = "escritura" } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-atajo-iphone-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
    { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }]);
  mkdirSync(join(config.datos, "base_datos"), { recursive: true });
  const db = openLedger(config.rutas.db);
  try {
    migrate(db, join(RAIZ, "db/migrations"));
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, sesion_id) VALUES (?,?,?)").run("Amex", "banco-sint", "s");
  } finally { db.close(); }
  let ahora = new Date("2026-10-06T18:00:00Z");
  let nodo = { id: "nodo-iphone", login: PAREJA };
  const deps = { puerta: async () => ({ estado: "encendida", programa: null }), nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }), ahora: () => ahora };
  const receptor = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => nodo, despachar: (p) => manejar(p) });
  const base = { host: `${NOMBRE_SINT}:${IPHONE_APP.ports[0]}`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  // What the app sends: JSON, no Origin, the key as a bearer (`GastoURLSessionTransport`).
  const post = (ruta, cuerpo, llave, metodo = "POST") => receptor({ metodo, ruta, remoto: "127.0.0.1", formato: "json", cuerpo,
    cabeceras: { ...base, ...(llave ? { authorization: `Bearer ${llave}` } : {}) } });
  const json = (r) => JSON.parse(r.cuerpo);
  // The phone page's «Conectar el atajo «Gasto»» button: finco open in a paired browser.
  const navegar = async () => {
    const r = await manejar({ metodo: "POST", ruta: RUTAS.aparatosEmparejar, consulta: {}, cuerpo: { persona: "pareja" }, ctx: { rutas: config.rutas, raiz, aparatos: deps } });
    const codigo = /class="ap-codigo">([^<]+)</.exec(String(r.cuerpo))[1];
    const entrada = await receptor({ metodo: "POST", ruta: "/entrar", remoto: "127.0.0.1", formato: "form", cuerpo: { codigo },
      cabeceras: { ...base, origin: `http://${NOMBRE_SINT}:${IPHONE_APP.ports[0]}` } });
    const cookie = entrada.cabeceras["set-cookie"].split(";")[0];
    return (metodo, ruta) => receptor({ metodo, ruta, remoto: "127.0.0.1", formato: "form", cuerpo: {},
      cabeceras: { ...base, origin: `http://${NOMBRE_SINT}:${IPHONE_APP.ports[0]}`, cookie } });
  };
  const aparatosAtajo = async () => {
    const r = await aparatos.emparejarAtajo({ dir: config.dir, raiz, persona: "pareja", deps });
    assert.ok(r.ok, r.motivo);
    return new URL(r.emparejamiento.url);
  };
  return { config, post, json, navegar, aparatosAtajo, nodo: (n) => { nodo = n; }, avanzar: (s) => { ahora = new Date(ahora.getTime() + s * 1000); } };
}
const codigoDe = (url) => url.searchParams.get(swift.codeField);

/** Pair the way the app does: the «Aparatos» QR's link, its code posted to the route the link names. */
async function emparejar(h) {
  const url = await h.aparatosAtajo();
  const r = await h.post(url.pathname, { [swift.codeField]: codigoDe(url) });
  assert.equal(r.codigo, 200, String(r.cuerpo));
  return { url, r, llave: h.json(r)[swift.keyField] };
}

test("the Swift mirror holds exactly the values the app reads, each one finco's own", () => {
  const ids = /RE_ID = \/\^\[A-Za-z0-9-\]\{(\d+),(\d+)\}\$\//.exec(leer("scripts/lib/acciones/atajo-gasto.mjs"));
  assert.ok(ids, "the door's id rule is still the one the app mirrors");
  const estados = Object.fromEntries([...leer("scripts/lib/app-local/rutas/anotar-linea.mjs").matchAll(/ESTADOS_DEL_ATAJO = Object\.freeze\(\{([^}]+)\}/g)][0][1]
    .split(",").map((par) => par.split(":").map((x) => x.trim().replaceAll('"', ""))));
  const sinEmparejar = JSON.parse(/MOTIVOS_SIN_EMPAREJAR = (\[[^\]]+\])/.exec(leer("scripts/lib/atajo-gasto-archivo.mjs"))[1]);
  const atajoEmparejar = leer("scripts/lib/acciones/atajo-gasto.mjs");
  const enlace = /shortcuts:\/\/(run-shortcut)\?name=(Gasto%20emparejar)&input=text&text=/.exec(atajoEmparejar);
  assert.ok(enlace, "the phone page's link is the one the app takes");
  const esperado = {
    pairPath: RUTAS.atajoEmparejar,
    linePath: RUTAS.anotarLinea,
    codeField: "codigo",
    keyField: "llave",
    routeField: "ruta",
    pairedState: "emparejado",
    batchSize: MAX_LINEAS_POR_LOTE,
    maxTextLength: MAX_TEXTO,
    minIdLength: Number(ids[1]),
    maxIdLength: Number(ids[2]),
    idAlphabet: [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", ..."abcdefghijklmnopqrstuvwxyz", ..."01234", ..."56789", "-"].join(""),
    stateNoted: estados.anotada,
    stateReview: estados["por-revisar"],
    stateDenied: estados.negada,
    statePending: estados.pendiente,
    readOnlyReason: "rol-sin-permiso",
    notPaired: sinEmparejar,
    shortcutScheme: "shortcuts",
    shortcutHost: enlace[1],
    shortcutName: decodeURIComponent(enlace[2]),
    shortcutNameField: "name",
    shortcutTextField: "text",
    firstDoorPort: FILAS_DE_HOGAR[0].puertoHogar,
    secondDoorPort: FILAS_DE_HOGAR[1].puertoHogar,
  };
  assert.deepEqual(Object.keys(swift).sort(), Object.keys(esperado).sort());
  for (const [clave, valor] of Object.entries(esperado)) assert.deepEqual(Array.isArray(valor) ? [...swift[clave]].sort() : swift[clave], Array.isArray(valor) ? [...valor].sort() : valor, clave);
  assert.equal(swift.firstDoorPort, IPHONE_APP.ports[0], "the first household's door is the one the browser pairing already reads");
  assert.deepEqual(swift.notPaired.filter((m) => !(m in MOTIVOS_DE_SESION)), [], "only words the session judge says");
});

test("the «Aparatos» QR for the «Gasto» key is the link the app parses, and its answer has the fields the app reads", async (t) => {
  const h = hogar(t);
  const { url, r, llave } = await emparejar(h);
  assert.equal(url.protocol, `${IPHONE_APP.scheme}:`);
  assert.equal(url.hostname, NOMBRE_SINT);
  assert.ok(/^[a-z0-9-]+(\.[a-z0-9-]+){3,}$/.test(url.hostname) && url.hostname.endsWith(".ts.net"), "a tailnet name the app's address rule takes");
  assert.equal(url.port, String(swift.firstDoorPort));
  assert.equal(url.pathname, swift.pairPath);
  assert.deepEqual([...url.searchParams.keys()], [swift.codeField]);
  const codigo = codigoDe(url).toUpperCase();
  assert.equal(codigo.length, IPHONE_APP.codeLength);
  assert.ok([...codigo].every((c) => IPHONE_APP.codeAlphabet.includes(c)), codigo);
  assert.equal(url.hash + url.username + url.password, "");

  const cuerpo = h.json(r);
  assert.deepEqual(Object.keys(cuerpo).sort(), ["estado", swift.keyField, swift.routeField, "vence"].sort());
  assert.equal(cuerpo.estado, swift.pairedState);
  assert.equal(cuerpo[swift.routeField], swift.linePath);
  assert.match(llave, /^[A-Za-z0-9_-]{20,64}$/, "a key of the shape the app keeps: it travels in a header");
  assert.equal(r.tipo.split(";")[0], "application/json");
});

test("the phone page's «Conectar el atajo «Gasto»» link is the one the app takes instead of opening Shortcuts", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  const r = await pagina("POST", RUTAS.atajoConectar);
  assert.equal(r.codigo, 200, String(r.cuerpo));
  const href = /href="(shortcuts:\/\/[^"]+)"/.exec(String(r.cuerpo))?.[1].replaceAll("&amp;", "&");
  assert.ok(href, "the page carries the link");
  const enlace = new URL(href);
  assert.equal(enlace.protocol, `${swift.shortcutScheme}:`);
  assert.equal(enlace.host, swift.shortcutHost);
  assert.equal(enlace.searchParams.get(swift.shortcutNameField), swift.shortcutName);
  const emparejar = new URL(enlace.searchParams.get(swift.shortcutTextField));
  assert.deepEqual([emparejar.origin, emparejar.pathname, [...emparejar.searchParams.keys()]],
    [`${IPHONE_APP.scheme}://${NOMBRE_SINT}:${swift.firstDoorPort}`, swift.pairPath, [swift.codeField]]);
  // The link's code is lower case, and the door takes it as the app sends it.
  const codigo = codigoDe(emparejar);
  assert.equal(codigo, codigo.toLowerCase());
  const canje = await h.post(emparejar.pathname, { [swift.codeField]: codigo });
  assert.equal(canje.codigo, 200, String(canje.cuerpo));
});

test("a refused pairing says its reason in the field the app reads, and a person who only reads gets no key", async (t) => {
  const h = hogar(t);
  const url = await h.aparatosAtajo();
  const mal = await h.post(url.pathname, { [swift.codeField]: "ZZZZZZZZ" });
  assert.deepEqual([mal.codigo, h.json(mal).estado, h.json(mal).motivo], [403, "negado", "codigo-incorrecto"]);
  assert.ok("codigo-incorrecto" in MOTIVOS_DE_SESION);

  const lector = hogar(t, { rol: "lectura" });
  const r = await lector.post(swift.pairPath, { [swift.codeField]: "ABCDEFGH" });
  assert.deepEqual([r.codigo, lector.json(r).estado, lector.json(r).motivo], [403, "negado", swift.readOnlyReason]);
  assert.equal(lector.json(r)[swift.keyField], undefined);
});

test("a line answers with the fields and words the app reads, and resending an id is safe", async (t) => {
  const h = hogar(t);
  const { llave } = await emparejar(h);
  const lineas = [
    { id: "20261006-120000-1-aaaaaaaa", texto: "230 tacos amex", capturada: "2026-10-06" },
    { id: "20261006-120000-2-bbbbbbbb", texto: "algo sin monto", capturada: "2026-10-06" },
  ];
  const r = await h.post(swift.linePath, { lineas }, llave);
  assert.equal(r.codigo, 200, String(r.cuerpo));
  const { resultados } = h.json(r);
  assert.deepEqual(resultados.map((x) => x.id), lineas.map((l) => l.id));
  assert.deepEqual(resultados.map((x) => x.estado), [swift.stateNoted, swift.stateReview]);
  assert.ok(resultados.every((x) => typeof x.id === "string" && typeof x.estado === "string"));
  const otra = await h.post(swift.linePath, { lineas }, llave);
  assert.deepEqual(h.json(otra).resultados.map((x) => [x.id, x.estado]), resultados.map((x) => [x.id, x.estado]), "the same id answers the same");
  // Ids at the bounds of the door's rule are taken; the app makes its own inside them.
  const corto = await h.post(swift.linePath, { lineas: [{ id: "a".repeat(swift.minIdLength), texto: "9 pan amex", capturada: "2026-10-06" }] }, llave);
  const largo = await h.post(swift.linePath, { lineas: [{ id: "a".repeat(swift.maxIdLength + 1), texto: "9 pan amex", capturada: "2026-10-06" }] }, llave);
  assert.equal(h.json(corto).resultados[0].estado, swift.stateNoted);
  assert.equal(h.json(largo).resultados[0].estado, swift.stateDenied, "a denied line leaves the queue: resending it would not mend it");
  const mucho = await h.post(swift.linePath, { lineas: Array.from({ length: swift.batchSize + 1 }, (_, n) => ({ id: `lote-${String(n).padStart(4, "0")}`, texto: "1 pan amex" })) }, llave);
  assert.equal(mucho.codigo, 400, "a batch over the app's size is refused whole");
});

test("each refusal the app answers with pairing again is the door's own word, and the queue's line is not written", async (t) => {
  const h = hogar(t);
  const linea = { lineas: [{ id: "20261006-120000-1-aaaaaaaa", texto: "230 tacos amex", capturada: "2026-10-06" }] };
  const motivo = async (llave) => { const r = await h.post(swift.linePath, linea, llave); assert.equal(r.codigo, 403); assert.equal(h.json(r).estado, "negado"); return h.json(r).motivo; };

  assert.equal(await motivo("una-llave-que-nunca-existio-0000"), "sin-sesion");

  const revocada = (await emparejar(h)).llave;
  const [viva] = (await import("./atajo-disco.mjs")).llavesDeHogar(h.config.dir, new Date("2026-10-06T18:00:00Z")).filter((k) => k.estado === "viva");
  assert.ok(aparatos.revocar({ dir: h.config.dir, persona: "pareja", id: viva.id, tipo: "atajo" }).ok);
  assert.equal(await motivo(revocada), "sesion-revocada");

  const cambiada = (await emparejar(h)).llave;
  h.nodo({ id: "otro-nodo-iphone", login: PAREJA });
  assert.equal(await motivo(cambiada), "nodo-cambio");
  h.nodo({ id: "nodo-iphone", login: PAREJA });

  const caducada = (await emparejar(h)).llave;
  h.avanzar(91 * DIA_S);
  assert.equal(await motivo(caducada), "sesion-caducada");

  for (const visto of ["sin-sesion", "sesion-revocada", "nodo-cambio", "sesion-caducada"]) assert.ok(swift.notPaired.includes(visto), visto);
});

test("a key opens only the line route: the page of the phone door refuses it", async (t) => {
  const h = hogar(t);
  const { llave } = await emparejar(h);
  const r = await h.post("/tarjetas", {}, llave, "GET");
  assert.equal(r.codigo, 403);
  assert.equal(h.json(r).motivo, "llave-fuera-de-ruta");
});
