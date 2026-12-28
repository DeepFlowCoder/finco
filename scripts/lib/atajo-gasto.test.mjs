// Intención: FIC-65 / atajo-gasto — el atajo «Gasto» del iPhone escribe una línea por la puerta del hogar con una
// llave atada al nodo, a la persona y a UNA ruta. Hogar INVENTADO, whois de mentira y reloj inyectado; los dos
// lados son los de verdad: la app de la Mac (`manejar`, para «Aparatos») y el receptor del hogar.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Raíz de candados PROPIA de este archivo: el acto de la línea toma candados reales.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "atajo-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { configuracionHogar, crearManejadorHogar, leerCuerpoHogar } from "./hogar-receptor.mjs";
import { CLASES_POR_RUTA, EXCEPCIONES_DE_ORIGEN } from "./rutas-hogar.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";
import { rutasDeAtajo, llavesDeHogar, MAX_RECIBIDOS } from "./atajo-disco.mjs";
import { MAX_LINEAS_POR_LOTE, recibirLote } from "./acciones/atajo-gasto.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { rutaDeAnotaciones, rutaDeLineas } from "./gasto-anotado-disco.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { anotar } from "./acciones/anotar.mjs";
import { crearQR } from "./qr.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const PAREJA = "pareja@ejemplo.invalid";
const CODIGO = "ABCDEFGH";
const personas = (rol = "escritura") => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];
const J = { "content-type": "application/json" };

function hogar(t, { rol = "escritura" } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-atajo-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  guardarPersonas(config.dir, personas(rol));
  mkdirSync(join(config.datos, "base_datos"), { recursive: true });
  const db = openLedger(config.rutas.db);
  try {
    migrate(db, join(RAIZ, "db/migrations"));
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, sesion_id) VALUES (?,?,?)").run("Amex", "banco-sint", "s");
  } finally { db.close(); }
  let ahora = new Date("2026-10-06T18:00:00Z");
  let nodo = { id: "nodo-iphone", login: PAREJA };
  let despachos = 0;
  // Un código distinto por ventana abierta: el primero es CODIGO y los siguientes son «OTRO…».
  let sorteos = 0;
  const deps = { puerta: async () => ({ estado: "encendida", programa: null }), nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }), ahora: () => ahora,
    sortear: () => (sorteos++ === 0 ? CODIGO : `OTRO${String(sorteos).padStart(4, "0")}`) };
  const mac = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx: { rutas: config.rutas, raiz, aparatos: deps } });
  const fabricar = () => crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => nodo,
    despachar: (p) => { despachos++; return manejar(p); } });
  let receptor = fabricar();
  const base = { host: `${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  // Lo que manda «Atajos»: JSON, sin Origin, con la llave en Authorization.
  const atajo = (metodo, ruta, cuerpo, { llave, cabeceras = {}, formato = "json" } = {}) => receptor({ metodo, ruta, remoto: "127.0.0.1", formato, cuerpo,
    cabeceras: { ...base, ...(llave ? { authorization: `Bearer ${llave}` } : {}), ...cabeceras } });
  const enviar = (lineas, llave, extra) => atajo("POST", RUTAS.anotarLinea, { lineas }, { llave, ...extra });
  const cuerpoDe = (r) => JSON.parse(r.cuerpo);
  const emparejarAtajo = async (persona = "pareja") => {
    const r = await mac("POST", RUTAS.aparatosEmparejarAtajo, { persona });
    assert.equal(r.codigo, 200, String(r.cuerpo));
    const codigo = /class="ap-codigo">([^<]+)</.exec(String(r.cuerpo))[1];
    const c = await atajo("POST", RUTAS.atajoEmparejar, { codigo });
    assert.equal(c.codigo, 200, c.cuerpo);
    return cuerpoDe(c).llave;
  };
  // finco abierto en un navegador ya emparejado (cookie de sesión y Origin, como en el iPhone): el código del navegador sale de «Aparatos».
  const navegar = async (persona = "pareja") => {
    const r = await mac("POST", RUTAS.aparatosEmparejar, { persona });
    const codigo = /class="ap-codigo">([^<]+)</.exec(String(r.cuerpo))[1];
    const entrada = await receptor({ metodo: "POST", ruta: "/entrar", remoto: "127.0.0.1", formato: "form", cuerpo: { codigo },
      cabeceras: { ...base, origin: `http://${NOMBRE_SINT}:8094` } });
    assert.equal(entrada.codigo, 303);
    const cookie = entrada.cabeceras["set-cookie"].split(";")[0];
    return (metodo, ruta, { cuerpo = {}, origin = `http://${NOMBRE_SINT}:8094`, conCookie = true } = {}) => receptor({ metodo, ruta, remoto: "127.0.0.1", formato: "form", cuerpo,
      cabeceras: { ...base, ...(origin ? { origin } : {}), ...(conCookie ? { cookie } : {}) } });
  };
  return { config, mac, atajo, navegar, enviar, cuerpoDe, emparejarAtajo, base, deps, ahora: () => ahora, avanzar: (s) => { ahora = new Date(ahora.getTime() + s * 1000); },
    nodo: (n) => { nodo = n; }, despachos: () => despachos, reiniciar: () => { receptor = fabricar(); },
    ver: () => anotar.ver(config.rutas, { hoy: hoyLocal() }), llaves: () => llavesDeHogar(config.dir, ahora) };
}
const L = (id, texto) => ({ id, texto });
const ID1 = "linea-0001-aaaaaaaa", ID2 = "linea-0002-bbbbbbbb", ID3 = "linea-0003-cccccccc";

test("emparejar: la Mac muestra QR y código; el atajo canjea el código UNA vez y recibe una llave que no queda en claro", async (t) => {
  const h = hogar(t);
  const abierta = await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" });
  assert.equal(abierta.codigo, 200);
  const html = String(abierta.cuerpo);
  assert.ok(html.includes("ABCD-EFGH"));
  // El QR lo escanea un atajo APARTE de «Gasto»: la pantalla nombra el de la receta, y renombrarlo allá la pone roja.
  const receta = readFileSync(join(RAIZ, "docs/atajo-gasto.md"), "utf8").split(/^### Atajo «/m).slice(1);
  const escanea = receta.filter((r) => r.includes("«Escanear código QR")).map((r) => r.slice(0, r.indexOf("»")));
  assert.equal(escanea.length, 1, "la receta tiene un solo atajo que escanea el QR");
  assert.ok(html.includes(`abre el atajo «${escanea[0]}»`), `«Aparatos» manda a abrir «${escanea[0]}»`);
  // El QR lleva la dirección de la puerta y el código; sus módulos se comparan con los que el SVG dibuja.
  const n = crearQR(`http://${NOMBRE_SINT}:8094/atajo/emparejar?codigo=abcdefgh`).modulos.length;
  const m = Array.from({ length: n }, () => Array(n).fill(false));
  for (const r of /aria-label="Código QR[^>]*>.*?<path d="([^"]*)"/s.exec(html)[1].matchAll(/M(\d+) (\d+)h(\d+)v1/g)) for (let i = 0; i < +r[3]; i++) m[+r[2] - 4][+r[1] - 4 + i] = true;
  assert.deepEqual(m, crearQR(`http://${NOMBRE_SINT}:8094/atajo/emparejar?codigo=abcdefgh`).modulos);
  const c = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: "abcd-efgh" });
  assert.equal(c.codigo, 200, c.cuerpo);
  const { llave, ruta, estado } = h.cuerpoDe(c);
  assert.deepEqual([estado, ruta, typeof llave], ["emparejado", "/anotar/linea", "string"]);
  assert.ok(!readFileSync(rutasDeAtajo(h.config.dir, "pareja").llaves, "utf8").includes(llave), "en disco sólo queda su hash");
  const otra = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO });
  assert.deepEqual([otra.codigo, h.cuerpoDe(otra).motivo], [403, "sin-ventana"], "el código es de un solo uso");
});

test("emparejar: tres fallos cierran la ventana, vence a los dos minutos y un whois que no resuelve no gasta el código", async (t) => {
  const h = hogar(t);
  await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" });
  h.nodo(null);
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO })).motivo, "nodo-desconocido");
  h.nodo({ id: "nodo-iphone", login: PAREJA });
  for (const quedan of ["codigo-incorrecto", "codigo-incorrecto", "ventana-cerrada"]) {
    assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: "MALO" })).motivo, quedan);
  }
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO })).motivo, "sin-ventana", "ni el código bueno abre una ventana cerrada");
  await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" });
  h.avanzar(121);
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO })).motivo, "sin-ventana");
  assert.equal(h.llaves().length, 0);
});

test("el código del atajo no abre un navegador ni el del navegador un atajo", async (t) => {
  const h = hogar(t);
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" }); // código de navegador: CODIGO
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO })).motivo, "sin-ventana");
  await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" }); // código del atajo: OTRO0002
  const dePagina = { cabeceras: { origin: `http://${NOMBRE_SINT}:8094` }, formato: "form" };
  const r = await h.atajo("POST", "/entrar", { codigo: "OTRO0002" }, dePagina);
  assert.deepEqual([r.codigo, r.motivo], [403, "codigo-incorrecto"]);
  const bueno = await h.atajo("POST", "/entrar", { codigo: CODIGO }, dePagina);
  assert.equal(bueno.codigo, 303, "su propio código sí abre el navegador");
  assert.equal(h.llaves().length, 0);
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: "OTRO0002" })).estado, "emparejado");
});

test("mandar: una línea completa se anota, una incompleta va a «Por revisar» con motivo y un id inválido se niega; todo firmado por la llave", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const r = await h.enviar([L(ID1, "230 tacos amex"), L(ID2, "1.250 súper"), L("no", "100 café amex"), L(ID3, "")], llave);
  assert.equal(r.codigo, 200, r.cuerpo);
  assert.equal(r.tipo, "application/json; charset=utf-8");
  const [a, b, c, d] = h.cuerpoDe(r).resultados;
  assert.deepEqual([a.id, a.estado], [ID1, "anotado"]);
  assert.match(a.resumen, /230 · tacos · Amex · hoy/);
  assert.deepEqual([b.id, b.estado, b.motivos], [ID2, "por-revisar", ["importe-ambiguo", "sin-medio"]]);
  assert.ok(b.falta.length === 2 && b.falta.every((x) => typeof x === "string" && x));
  assert.deepEqual([c.estado, c.motivo], ["negado", "id-invalido"]);
  assert.deepEqual([d.id, d.estado, d.motivo], [ID3, "negado", "texto-invalido"]);
  const est = h.ver();
  const id = h.llaves()[0].id;
  assert.deepEqual(est.vigentes.map((x) => [x.centavos, x.concepto, x.etiqueta, x.autor]), [[23000, "tacos", "Amex", `pareja:d-${id}`]]);
  assert.deepEqual(est.porRevisar.map((x) => [x.texto, x.autor]), [["1.250 súper", `pareja:d-${id}`]]);
});

test("reenviar: el mismo id vuelve con su respuesta sin duplicar, también tras reiniciar; otro texto con el mismo id se niega", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const lote = [L(ID1, "230 tacos amex"), L(ID2, "1.250 súper")];
  const primero = h.cuerpoDe(await h.enviar(lote, llave));
  assert.deepEqual(h.cuerpoDe(await h.enviar(lote, llave)), primero);
  h.reiniciar();
  assert.deepEqual(h.cuerpoDe(await h.enviar(lote, llave)), primero);
  assert.equal(h.ver().vigentes.length, 1);
  assert.equal(h.ver().porRevisar.length, 1);
  const otro = h.cuerpoDe(await h.enviar([L(ID1, "999 cena amex")], llave)).resultados[0];
  assert.deepEqual([otro.estado, otro.motivo], ["negado", "id-reusado"]);
  assert.equal(h.ver().vigentes.length, 1);
});

test("reenviar tras una caída entre escribir y recordar: no anota otra vez, manda la línea a «Por revisar» como posible duplicado", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const { createHash } = await import("node:crypto");
  const sha = createHash("sha256").update("230 tacos amex").digest("hex");
  writeFileSync(rutasDeAtajo(h.config.dir, "pareja").recibidos, JSON.stringify({ formato: 1, ids: { [ID1]: { sha, en: h.ahora().toISOString(), respuesta: null } } }), { mode: 0o600 });
  const r = h.cuerpoDe(await h.enviar([L(ID1, "230 tacos amex")], llave)).resultados[0];
  assert.deepEqual([r.estado, r.motivos], ["por-revisar", ["posible-duplicado"]]);
  assert.equal(h.ver().vigentes.length, 0);
  assert.deepEqual(h.ver().porRevisar.map((x) => [x.texto, x.motivos]), [["230 tacos amex", ["posible-duplicado"]]]);
});

test("un lote vacío o de más de 50 líneas se niega sin escribir", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  for (const lineas of [[], undefined, "230 tacos amex", Array.from({ length: MAX_LINEAS_POR_LOTE + 1 }, (_, i) => L(`linea-${String(i).padStart(4, "0")}-xxxx`, "1 a amex"))]) {
    const r = await h.enviar(lineas, llave);
    assert.deepEqual([r.codigo, h.cuerpoDe(r).motivo], [400, "lote-invalido"]);
  }
  assert.equal(h.ver().vigentes.length + h.ver().porRevisar.length, 0);
  assert.ok(MAX_RECIBIDOS >= 2 * MAX_LINEAS_POR_LOTE);
});

test("revocar en «Aparatos» como un aparato: la llave deja de valer y no anota; caducan los dos relojes de la sesión", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const pantalla = String((await h.mac("GET", RUTAS.aparatos)).cuerpo);
  assert.match(pantalla, /Atajo «Gasto» · nodo-iphone/);
  const [{ id }] = h.llaves();
  assert.equal(h.cuerpoDe(await h.enviar([L(ID1, "10 café amex")], llave)).resultados[0].estado, "anotado");
  const rev = await h.mac("POST", RUTAS.aparatosRevocar, { persona: "pareja", id, tipo: "atajo" });
  assert.equal(rev.codigo, 200, String(rev.cuerpo));
  const r = await h.enviar([L(ID2, "20 café amex")], llave);
  assert.deepEqual([r.codigo, h.cuerpoDe(r).motivo], [403, "sesion-revocada"]);
  assert.equal(h.ver().vigentes.length, 1);
  assert.equal(h.llaves()[0].estado, "revocada");
  // Los relojes: 30 días sin uso y 90 absolutos, los del juez de sesión.
  const h2 = hogar(t);
  const l2 = await h2.emparejarAtajo();
  h2.avanzar(31 * 86400);
  assert.equal(h2.cuerpoDe(await h2.enviar([L(ID1, "10 café amex")], l2)).motivo, "sesion-caducada");
  const h3 = hogar(t);
  const l3 = await h3.emparejarAtajo();
  for (let i = 0; i < 4; i++) { h3.avanzar(25 * 86400); const ok = await h3.enviar([L(`linea-${i}000-uso-xx`, "1 a amex")], l3); assert.equal(ok.codigo, i < 3 ? 200 : 403, ok.cuerpo); }
  assert.equal(h3.llaves()[0].estado, "caducada");
});

test("otro nodo: otra IP, whois que cambia de nodo (revoca), whois mudo (no revoca) y whois de otra cuenta se niegan sin anotar", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const linea = [L(ID1, "10 café amex")];
  assert.equal(h.cuerpoDe(await h.enviar(linea, llave, { cabeceras: { "x-forwarded-for": "100.64.0.9" } })).motivo, "dispositivo-distinto");
  h.nodo(null);
  assert.equal(h.cuerpoDe(await h.enviar(linea, llave)).motivo, "nodo-desconocido");
  h.nodo({ id: "nodo-iphone", login: CUENTA_SINT });
  assert.equal(h.cuerpoDe(await h.enviar(linea, llave)).motivo, "nodo-desconocido");
  assert.equal(h.llaves()[0].estado, "viva", "un whois que no resuelve no revoca");
  h.nodo({ id: "otro-nodo", login: PAREJA });
  assert.equal(h.cuerpoDe(await h.enviar(linea, llave)).motivo, "nodo-cambio");
  assert.equal(h.llaves()[0].estado, "revocada");
  h.nodo({ id: "nodo-iphone", login: PAREJA });
  assert.equal(h.cuerpoDe(await h.enviar(linea, llave)).motivo, "sesion-revocada");
  assert.equal(h.ver().vigentes.length, 0);
});

test("rol de lectura: no empareja (ni desde la Mac ni desde el teléfono) y una llave viva deja de valer si la persona pasa a lectura", async (t) => {
  const h = hogar(t, { rol: "lectura" });
  const mac = await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" });
  assert.equal(mac.codigo, 409);
  assert.match(String(mac.cuerpo), /sólo puede mirar/);
  assert.ok(!/emparejar el atajo «Gasto» de Pareja/i.test(String((await h.mac("GET", RUTAS.aparatos)).cuerpo)), "el botón no se ofrece");
  const c = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: CODIGO });
  assert.deepEqual([c.codigo, h.cuerpoDe(c).motivo], [403, "rol-sin-permiso"]);
  // Con permiso de escritura se empareja; al degradar, la llave viva niega.
  guardarPersonas(h.config.dir, personas("escritura"));
  const llave = await h.emparejarAtajo();
  guardarPersonas(h.config.dir, personas("lectura"));
  const r = await h.enviar([L(ID1, "10 café amex")], llave);
  assert.deepEqual([r.codigo, h.cuerpoDe(r).motivo], [403, "rol-sin-permiso"]);
  assert.equal(h.ver().vigentes.length, 0);
});

test("la llave no abre otra ruta ni página: 403 y cero despacho; y la excepción de Origin es sólo de la ruta del atajo, con JSON y llave", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const antes = h.despachos();
  const con = { origin: `http://${NOMBRE_SINT}:8094` };
  for (const [metodo, ruta] of [["GET", "/tablero"], ["GET", "/"], ["GET", RUTAS.anotar], ["POST", RUTAS.anotarGuardar], ["POST", RUTAS.anotarLineaRetirar],
    ["POST", RUTAS.atajoEmparejar], ["POST", RUTAS.aparatosEmparejar], ["POST", RUTAS.aparatosRevocar], ["POST", "/entrar"], ["GET", "/aparatos"]]) {
    // Con el Origin propio la llave se niega por ruta; sin él, un POST fuera de las dos excepciones ya se negó por Origin. 403 en ambos.
    const r = await h.atajo(metodo, ruta, { lineas: [L(ID1, "10 café amex")] }, { llave, cabeceras: con });
    assert.deepEqual([r.codigo, h.cuerpoDe(r).motivo], [403, "llave-fuera-de-ruta"], `${metodo} ${ruta}`);
    const sin = await h.atajo(metodo, ruta, { lineas: [L(ID1, "10 café amex")] }, { llave });
    assert.equal(sin.codigo, 403, `${metodo} ${ruta} sin Origin`);
    assert.equal(h.cuerpoDe(sin).motivo, metodo === "POST" && ruta !== RUTAS.atajoEmparejar ? "origen-foraneo" : "llave-fuera-de-ruta", `${metodo} ${ruta} sin Origin`);
  }
  assert.equal(h.despachos(), antes, "ninguna ruta ajena llegó al despacho");
  assert.equal(h.ver().vigentes.length, 0);
  // Origin: sin llave no hay excepción; un Origin ajeno o nulo se niega aun con llave; como formulario tampoco pasa.
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.anotarLinea, { texto: "10 café amex" })).motivo, "origen-foraneo");
  for (const origin of ["https://ajeno.invalid", "null"]) {
    assert.equal(h.cuerpoDe(await h.enviar([L(ID1, "10 café amex")], llave, { cabeceras: { origin } })).motivo, "origen-foraneo", origin);
  }
  const comoFormulario = await h.atajo("POST", RUTAS.anotarLinea, { texto: "10 café amex" }, { llave, formato: "form" });
  assert.equal(h.cuerpoDe(comoFormulario).motivo, "origen-foraneo");
  const conOrigenComoFormulario = await h.atajo("POST", RUTAS.anotarLinea, { texto: "10 café amex" }, { llave, formato: "form", cabeceras: con });
  assert.deepEqual([conOrigenComoFormulario.codigo, h.cuerpoDe(conOrigenComoFormulario).motivo], [415, "formato-no-admitido"]);
  assert.equal(h.ver().vigentes.length, 0);
});

test("una llave mal formada, falsa o ausente se niega en JSON sin anotar", async (t) => {
  const h = hogar(t);
  await h.emparejarAtajo();
  const lote = { lineas: [L(ID1, "10 café amex")] };
  const mala = await h.atajo("POST", RUTAS.anotarLinea, lote, { cabeceras: { authorization: "Basic abc" } });
  assert.deepEqual([mala.codigo, h.cuerpoDe(mala).motivo], [403, "llave-invalida"]);
  const falsa = await h.enviar(lote.lineas, "x".repeat(43));
  assert.deepEqual([falsa.codigo, h.cuerpoDe(falsa).motivo], [403, "sin-sesion"]);
  const ausente = await h.atajo("POST", RUTAS.anotarLinea, lote);
  assert.equal(ausente.codigo, 403);
  assert.equal(h.cuerpoDe(ausente).estado, "negado");
  assert.equal(h.ver().vigentes.length, 0);
});

test("el cuerpo: JSON sólo en las dos rutas del atajo; en cualquier otra, o con un valor que no es objeto, se niega", () => {
  const ok = leerCuerpoHogar({ metodo: "POST", ruta: "/anotar/linea", tipo: "application/json; charset=utf-8", crudo: '{"lineas":[]}' });
  assert.deepEqual(ok, { ok: true, cuerpo: { lineas: [] }, formato: "json" });
  assert.equal(leerCuerpoHogar({ metodo: "POST", ruta: "/atajo/emparejar", tipo: "application/json", crudo: '{"codigo":"x"}' }).formato, "json");
  assert.deepEqual(leerCuerpoHogar({ metodo: "POST", ruta: "/anotar/guardar", tipo: "application/json", crudo: "{}" }), { ok: false, codigo: 415 });
  assert.deepEqual(leerCuerpoHogar({ metodo: "GET", ruta: "/anotar/linea", tipo: "application/json", crudo: "{}" }), { ok: false, codigo: 415 });
  for (const crudo of ["[1]", "3", "null", "{roto"]) assert.deepEqual(leerCuerpoHogar({ metodo: "POST", ruta: "/anotar/linea", tipo: "application/json", crudo }), { ok: false, codigo: 400 });
  assert.deepEqual(leerCuerpoHogar({ metodo: "POST", ruta: "/anotar/linea", tipo: "application/x-www-form-urlencoded", crudo: "texto=1+a+amex" }), { ok: true, cuerpo: { texto: "1 a amex" }, formato: "form" });
});

test("un fallo pasajero del acto se contesta «pendiente» (el atajo conserva la línea) y el reenvío la anota una sola vez", async (t) => {
  // El acto directo: por la puerta, una escritura ocupada ya se niega antes (409 sin respuestas por línea).
  const h = hogar(t);
  const rutas = h.config.rutas;
  let guardado = { formato: 1, ids: {} };
  const almacen = { leer: () => guardado, escribir: (v) => { guardado = v; } };
  const mandar = () => recibirLote({ rutas, almacen, lineas: [L(ID1, "230 tacos amex")], hoy: hoyLocal(), quien: "pareja:d-x", via: "hogar" });
  const candado = tomarCandados([rutaDeAnotaciones(rutas)], { quien: "otro", dispositivo: "mac", via: "app-local", acto: "x", entidad: "actividad" }, []);
  let ocupado;
  try { ocupado = mandar(); } finally { candado.liberar(); }
  assert.deepEqual(ocupado.resultados, [{ id: ID1, estado: "pendiente", motivo: "escritura-en-curso" }]);
  assert.deepEqual(guardado.ids, {});
  assert.equal(h.ver().vigentes.length, 0);
  assert.equal(mandar().resultados[0].estado, "anotada");
  assert.equal(mandar().resultados[0].estado, "anotada");
  assert.equal(h.ver().vigentes.length, 1);
  assert.equal(h.ver().porRevisar.length, 0);
});

test("una línea que esperó en el iPhone conserva el día en que se dictó; una fecha futura o mal formada se ignora y una de más de una semana va a «Por revisar»", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const hoy = hoyLocal(h.ahora());
  const hace = (n) => { const [a, m, d] = hoy.split("-").map(Number); return hoyLocal(new Date(a, m - 1, d - n)); };
  const r = h.cuerpoDe(await h.enviar([
    { ...L(ID1, "230 tacos amex"), capturada: hace(2) },
    { ...L(ID2, "40 café ayer amex"), capturada: hace(3) },
    { ...L(ID3, "15 agua amex"), capturada: "2999-01-01" },
    { ...L("linea-0004-dddddddd", "16 pan amex"), capturada: "ayer" },
    { ...L("linea-0005-eeeeeeee", "17 té amex"), capturada: hace(8) }], llave)).resultados;
  assert.deepEqual(r.map((x) => x.estado), ["anotado", "anotado", "anotado", "anotado", "por-revisar"]);
  assert.deepEqual(r[4].motivos, ["espero-en-el-iphone"]);
  const fechas = Object.fromEntries(h.ver().vigentes.map((x) => [x.concepto, x.fecha]));
  assert.deepEqual(fechas, { tacos: hace(2), "café": hace(4), agua: hoy, pan: hoy });
  assert.deepEqual(h.ver().porRevisar.map((x) => [x.texto, x.parcial.fecha, x.parcial.importe]), [["17 té amex", hace(8), "17.00"]]);
});

test("un texto con saltos de línea se niega (un renglón por línea y un id por renglón) y no escribe", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const [r] = h.cuerpoDe(await h.enviar([L(ID1, "230 tacos amex\n40 café amex")], llave)).resultados;
  assert.deepEqual([r.estado, r.motivo], ["negado", "varias-lineas"]);
  assert.equal(h.ver().vigentes.length + h.ver().porRevisar.length, 0);
});

test("un id que se llama como una propiedad del objeto («constructor») es un id como cualquier otro", async (t) => {
  const h = hogar(t);
  const llave = await h.emparejarAtajo();
  const [r] = h.cuerpoDe(await h.enviar([L("constructor", "230 tacos amex")], llave)).resultados;
  assert.deepEqual([r.id, r.estado], ["constructor", "anotado"]);
  assert.equal(h.ver().vigentes.length, 1);
});

test("una falla que pudo llegar DESPUÉS de escribir deja la marca «en curso», contesta «pendiente» y el reenvío va a «Por revisar» sin anotar dos veces", async (t) => {
  const h = hogar(t);
  const rutas = h.config.rutas;
  let guardado = { formato: 1, ids: {} };
  const almacen = { leer: () => guardado, escribir: (v) => { guardado = v; } };
  // La taxonomía se lee en cada lectura del registro: se vuelve ilegible justo después de que el acto anotó
  // (cuando el registro de anotaciones ya existe en disco), sin depender de cuántas lecturas hizo el acto.
  const roto = { ...rutas, get taxonomia() { return existsSync(rutaDeAnotaciones(rutas)) ? join(h.config.datos, "no-existe.json") : rutas.taxonomia; } };
  const lote = [L(ID1, "230 tacos amex")];
  const args = { almacen, lineas: lote, hoy: hoyLocal(), quien: "pareja:d-x", via: "hogar" };
  const [primera] = recibirLote({ rutas: roto, ...args }).resultados;
  assert.deepEqual([primera.estado, primera.motivo], ["pendiente", "anotaciones-ilegibles"]);
  assert.equal(h.ver().vigentes.length, 1, "la anotación sí se escribió");
  assert.equal(guardado.ids[ID1].respuesta, null, "la marca «en curso» se conserva");
  const [segunda] = recibirLote({ rutas, ...args }).resultados;
  assert.deepEqual([segunda.estado, segunda.motivos], ["por-revisar", ["posible-duplicado"]]);
  assert.equal(h.ver().vigentes.length, 1, "no se anotó dos veces");
  assert.deepEqual(h.ver().porRevisar.map((x) => x.texto), ["230 tacos amex"]);
});

// FIC-128 · atajo-desde-el-iphone: finco abierto en el iPhone ya emparejado abre el emparejamiento del atajo de ESE iPhone.
const enlaceDe = (html) => {
  const href = /href="(shortcuts:\/\/[^"]+)"/.exec(String(html))?.[1].replaceAll("&amp;", "&");
  assert.ok(href, "la página trae el enlace de Atajos");
  return href;
};

test("conectar desde el iPhone: el toque devuelve un enlace a «Gasto emparejar» que el mismo nodo canjea una vez, y la llave se ve y se revoca en «Aparatos»", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  const antes = await pagina("GET", RUTAS.anotar);
  assert.match(String(antes.cuerpo), /Conectar el atajo «Gasto»/);
  assert.ok(!String(antes.cuerpo).includes("shortcuts://"), "sin ventana abierta no hay enlace");
  const r = await pagina("POST", RUTAS.atajoConectar);
  assert.equal(r.codigo, 200, String(r.cuerpo));
  assert.match(String(r.cuerpo), /Pedir otro enlace/, "el panel del enlace deja pedir otro sin salir de la página");
  const enlace = enlaceDe(r.cuerpo);
  assert.ok(!/<script/i.test(String(r.cuerpo)), "el enlace funciona sin JavaScript");
  const [esquema, resto] = enlace.split("?");
  assert.equal(esquema, "shortcuts://run-shortcut");
  const q = new URLSearchParams(resto);
  assert.deepEqual([q.get("name"), q.get("input")], ["Gasto emparejar", "text"]);
  assert.ok(/^name=Gasto%20emparejar&input=text&text=http/.test(resto), "el nombre se escapa con %20 y el enlace es el último parámetro");
  const url = new URL(q.get("text"));
  assert.deepEqual([url.origin, url.pathname], [`http://${NOMBRE_SINT}:8094`, "/atajo/emparejar"]);
  const c = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: url.searchParams.get("codigo") });
  assert.equal(c.codigo, 200, c.cuerpo);
  assert.equal(h.cuerpoDe(c).estado, "emparejado");
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: url.searchParams.get("codigo") })).motivo, "sin-ventana", "un solo uso");
  const llave = h.llaves().find((x) => x.persona === "pareja");
  assert.deepEqual([h.llaves().length, llave.dispositivo, llave.estado], [1, "nodo-iphone", "viva"]);
  const aparatos = await h.mac("GET", RUTAS.aparatos);
  assert.ok(String(aparatos.cuerpo).includes(llave.id), "«Aparatos» lista la llave nueva");
  const revocada = await h.mac("POST", RUTAS.aparatosRevocar, { persona: "pareja", id: llave.id, tipo: "atajo" });
  assert.equal(revocada.codigo, 200);
  assert.equal(h.llaves().find((x) => x.id === llave.id).estado, "revocada");
});

test("conectar desde el iPhone: otro nodo con el código bueno recibe una negativa y el código se cierra para todos", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  const codigo = new URL(new URLSearchParams(enlaceDe((await pagina("POST", RUTAS.atajoConectar)).cuerpo).split("?")[1]).get("text")).searchParams.get("codigo");
  h.nodo({ id: "nodo-ajeno", login: PAREJA });
  const ajeno = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo });
  assert.deepEqual([ajeno.codigo, h.cuerpoDe(ajeno).motivo], [403, "otro-nodo"]);
  h.nodo({ id: "nodo-iphone", login: PAREJA });
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo })).motivo, "sin-ventana", "ni el nodo dueño la abre ya");
  assert.equal(h.llaves().length, 0);
});

test("conectar desde el iPhone: la ventana vence a los dos minutos, «Pedir otro enlace» da uno nuevo sin la Mac y ése canjea; un código errado cuenta como en el QR", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  const codigoDe = (r) => new URL(new URLSearchParams(enlaceDe(r.cuerpo).split("?")[1]).get("text")).searchParams.get("codigo");
  const primera = await pagina("POST", RUTAS.atajoConectar);
  const codigo = codigoDe(primera);
  assert.match(String(primera.cuerpo), new RegExp(`<form method="post" action="${RUTAS.atajoConectar}">(?:(?!</form>).)*Pedir otro enlace`, "s"), "el panel del enlace trae el formulario que pide otro");
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: "MALO" })).motivo, "codigo-incorrecto");
  h.avanzar(121);
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo })).motivo, "sin-ventana");
  assert.equal(h.llaves().length, 0);
  const otra = await pagina("POST", RUTAS.atajoConectar);
  assert.equal(otra.codigo, 200, String(otra.cuerpo));
  const nuevo = codigoDe(otra);
  assert.notEqual(nuevo, codigo, "es otro código");
  assert.equal(h.cuerpoDe(await h.atajo("POST", RUTAS.atajoEmparejar, { codigo })).motivo, "codigo-incorrecto", "el viejo ya no es el código de la ventana abierta");
  const c = await h.atajo("POST", RUTAS.atajoEmparejar, { codigo: nuevo });
  assert.equal(c.codigo, 200, c.cuerpo);
  assert.equal(h.llaves().length, 1);
});

test("conectar desde el iPhone: una persona en lectura no ve el botón y la ruta la niega sin abrir ventana", async (t) => {
  const h = hogar(t, { rol: "lectura" });
  const pagina = await h.navegar();
  const vista = await pagina("GET", RUTAS.anotar);
  assert.equal(vista.codigo, 200);
  assert.ok(!String(vista.cuerpo).includes("Conectar el atajo"), "sin botón");
  const r = await pagina("POST", RUTAS.atajoConectar);
  assert.equal(r.codigo, 403);
  assert.ok(!String(r.cuerpo).includes("shortcuts://"));
  assert.ok(!existsSync(rutasDeAtajo(h.config.dir, "pareja").ventana), "no se abrió ventana");
});

test("conectar desde el iPhone: exige la sesión del navegador y su Origin, y no es una excepción de Origin; en la Mac no hay botón ni ruta", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  assert.equal((await pagina("POST", RUTAS.atajoConectar, { conCookie: false })).motivo, "sin-sesion");
  assert.equal((await pagina("POST", RUTAS.atajoConectar, { origin: null })).motivo, "origen-foraneo");
  assert.equal((await pagina("POST", RUTAS.atajoConectar, { origin: "http://otro.invalid:8094" })).motivo, "origen-foraneo");
  assert.ok(!existsSync(rutasDeAtajo(h.config.dir, "pareja").ventana), "ninguna negativa abrió ventana");
  assert.ok(!(`POST ${RUTAS.atajoConectar}` in EXCEPCIONES_DE_ORIGEN));
  assert.equal(CLASES_POR_RUTA[`POST ${RUTAS.atajoConectar}`], "cotidiana");
  const mac = await h.mac("GET", RUTAS.anotar);
  assert.ok(!String(mac.cuerpo).includes("Conectar el atajo"), "la app de la Mac no ofrece el botón");
  const sinNodo = await h.mac("POST", RUTAS.atajoConectar);
  assert.equal(sinNodo.codigo, 409);
  assert.ok(!String(sinNodo.cuerpo).includes("shortcuts://"));
  assert.match(String(sinNodo.cuerpo), /usa «Aparatos»/, "la negativa se dibuja en «Anota un gasto» y dice qué hacer");
});

test("conectar desde el iPhone: el botón sigue en «Anota un gasto» después de anotar una línea (FIC-143 F1)", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  const r = await pagina("POST", RUTAS.anotarLinea, { cuerpo: { texto: "230 tacos amex" } });
  assert.equal(r.codigo, 200, String(r.cuerpo));
  assert.match(String(r.cuerpo), /Conectar el atajo «Gasto»/);
});

test("personas, roles, navegadores y revocar siguen siendo de la Mac: ninguna sesión del teléfono los alcanza", async (t) => {
  const h = hogar(t);
  const pagina = await h.navegar();
  for (const [m, ruta] of [["GET", RUTAS.aparatos], ["POST", RUTAS.aparatosEmparejar], ["POST", RUTAS.aparatosEmparejarAtajo], ["POST", RUTAS.aparatosRevocar]]) {
    assert.equal((await pagina(m, ruta, { cuerpo: { persona: "pareja" } })).codigo, 403, `${m} ${ruta}`);
    assert.equal(CLASES_POR_RUTA[`${m} ${ruta}`], "solo-mac");
  }
});
