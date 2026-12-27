// tanda: rapida
// Tests de LA POLÍTICA DEL REFERENTE de las superficies con portero (recibo 0257).
//
// EL DEFECTO, MEDIDO EN CHROME: con `referrer-policy: no-referrer` (cabecera y `<meta>`), el POST de
// un `<form>` del MISMO origen sale con `Origin: null`, y el portero (`peticionEsLocal`) lo niega como
// foráneo. Así «Los Huecos» no podía cerrar un hueco (`POST /cerrar` → 403 `origen-foraneo`) y la
// puerta de «Pagos y deuda» no podía ni abrirse (`POST /codigo` → 403). La app local ya lo había
// curado (recibo 0256) con `same-origin`; esto lo vuelve UNA definición para las tres superficies.
//
// LO QUE ESTO NO PUEDE MEDIR: que el NAVEGADOR cambie el `Origin` según la política es un hecho del
// navegador, no de este repo. Eso lo mide EN VIVO `sh tests/herramientas/falsar-origen-null.sh`
// (Chrome de verdad, ledgers sintéticos). Acá se fija lo que el repo controla: que cada página y
// cada respuesta de esas tres superficies DIGAN `same-origin`, y que el guard NO se haya aflojado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { request } from "node:http";
import { entornoConLaunchctlDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";
import { archivosDelReceptor } from "../../tests/herramientas/fuente-receptor.mjs";

import { REFERENTE_DE_PORTERO, envolver } from "./pagina-local.mjs";
import { paginaCodigo, paginaNegada, paginaApagada as apagadaPagos } from "./pagos-app.mjs";
import { paginaApagada as apagadaApp, paginaRechazo } from "./app-local/pantallas/portada.mjs";
import { peticionEsLocal } from "./origen-local.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..");
const RECEPTOR = join(RAIZ, "scripts", "onboarding-formulario.mjs");
const META = /<meta name="referrer" content="same-origin">/;
// El código sin la prosa: las cabeceras NOMBRAN `no-referrer` para explicar por qué no está.
const codigoDe = (rel) => readFileSync(join(RAIZ, rel), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");

test("§REF-1 · la política es `same-origin`, escrita UNA vez en el fuente", () => {
  assert.equal(REFERENTE_DE_PORTERO, "same-origin");
  // Una definición: el literal vive en `pagina-local.mjs` y en ningún otro módulo de las superficies.
  for (const rel of [
    ...archivosDelReceptor().map(([rel]) => rel), "scripts/lib/app-local/pantallas/huecos.mjs", "scripts/lib/pagos-app.mjs",
    "scripts/lib/pagos-pantalla.mjs", "scripts/lib/app-local/pantallas/marco.mjs",
    ...readdirSync(join(RAIZ, "scripts", "lib", "app-local")).filter((f) => /^contrato.*\.mjs$/.test(f)).map((f) => `scripts/lib/app-local/${f}`),
  ]) assert.doesNotMatch(codigoDe(rel), /"same-origin"/, `${rel} escribe su propia copia de la política`);
  assert.equal((codigoDe("scripts/lib/pagina-local.mjs").match(/"same-origin"/g) || []).length, 1);
  // Y el default del esqueleto sigue siendo `no-referrer`: las páginas SIN portero no cambian.
  assert.match(envolver({ titulo: "t", encabezado: "e", cuerpo: "" }), /<meta name="referrer" content="no-referrer">/);
});

test("§REF-2 · toda página de las superficies con portero pasa la política al esqueleto (ninguna se queda atrás)", () => {
  for (const rel of [
    "scripts/lib/pagos-app.mjs", "scripts/lib/pagos-pantalla.mjs",
    "scripts/lib/app-local/pantallas/marco.mjs", "scripts/lib/formulario-nomina-paginas.mjs",
  ]) {
    const codigo = codigoDe(rel);
    // Cada llamada a `envolver({…})` hasta su cierre `})`, y cada una lleva el referente del portero.
    const llamadas = [...codigo.matchAll(/envolver\(\{[\s\S]*?\}\);/g)].map((m) => m[0]);
    assert.ok(llamadas.length > 0, `${rel}: no encontré ni una página — el instrumento no midió nada`);
    for (const l of llamadas) assert.match(l, /referente: REFERENTE_DE_PORTERO/, `${rel}: una página sin la política del portero:\n${l.slice(0, 120)}`);
  }
});

test("§REF-3 · las páginas que se pueden dibujar sin modelo llevan el `<meta>` `same-origin`", () => {
  // La de la puerta de pagos que lleva el formulario del CÓDIGO es la que estaba rota.
  const codigo = paginaCodigo();
  assert.match(codigo, /<form [^>]*method="post" action="\/codigo"/, "la página del código lleva su formulario (el instrumento mide lo que dice)");
  assert.match(codigo, META);
  for (const html of [paginaNegada("origen-foraneo", "g"), apagadaPagos("m"), apagadaApp(), paginaRechazo({ huecos: [] })]) {
    assert.match(html, META);
    assert.doesNotMatch(html, /content="no-referrer"/);
  }
});

test("§REF-4 · the receiver: every surface judges the Origin, so the policy is ONE and it is the porter's", () => {
  const c = codigoDe("scripts/onboarding-formulario.mjs");
  assert.match(c, /const POLITICA_DE_REFERENTE = REFERENTE_DE_PORTERO;/);
  // Every response header comes from that constant, not from a loose literal, in the receiver and its parts.
  for (const [rel] of archivosDelReceptor()) assert.doesNotMatch(codigoDe(rel), /"referrer-policy": "/, rel);
});

test("§REF-5 · EL GUARD NO SE AFLOJÓ: `Origin: null` sigue siendo foráneo, con o sin pistas de mismo origen", () => {
  const P = 8098;
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: "null" }, { puerto: P }).motivo, "origen-foraneo");
  // El juez no recibe `Sec-Fetch-Site` ni la cookie: no hay por dónde aceptarlo «si parece del mismo origen».
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: "null", "sec-fetch-site": "same-origin", cookie: "x=1" }, { puerto: P }).motivo, "origen-foraneo");
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: `http://127.0.0.1:${P}` }, { puerto: P }).ok, true);
});

// ── EN VIVO: el receptor de verdad, sobre ledgers SINTÉTICOS en un temporal y un puerto de descarte ──

function pedir(puerto, { metodo = "GET", ruta = "/", cabeceras = {}, cuerpo = null } = {}) {
  return new Promise((ok, mal) => {
    const r = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto: Buffer.concat(trozos).toString("utf8") }));
    });
    r.on("error", mal);
    if (cuerpo !== null) r.write(cuerpo);
    r.end();
  });
}

async function encender(args, listo, env = {}) {
  const puerto = await puertoDeDescarte();
  const hijo = spawn(process.execPath, [RECEPTOR, ...args, "--puerto", String(puerto)], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let salida = "";
  hijo.stdout.on("data", (t) => { salida += t; });
  hijo.stderr.on("data", (t) => { salida += t; });
  const arrancó = await new Promise((ok) => {
    const fin = setTimeout(() => ok(false), 15000);
    const mirar = () => { if (listo.test(salida)) { clearTimeout(fin); ok(true); } };
    hijo.stdout.on("data", mirar);
    hijo.on("exit", () => { clearTimeout(fin); ok(false); });
  });
  if (arrancó) return { hijo, puerto, salida: () => salida };
  hijo.kill("SIGKILL");
  throw new Error(`el receptor no encendió en el puerto ${puerto}: ${salida}`);
}

test("§REF-6 · EN VIVO el paso «Confirmar un dato» de Tu registro (recibos 0319 y FIC-100): cabecera y `<meta>` `same-origin`; `POST /huecos/simular` con `Origin: null` sigue en 403 y con el suyo pasa el portero", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ref-huecos-"));
  const db = join(tmp, "ledger.sqlite"), store = join(tmp, "sesiones.jsonl"), entrada = join(tmp, "e", "entrada");
  let h;
  try {
    const s = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-prestamo", "--etiqueta", "presta-sint", "--monto", "77777.77", "--db", db, "--store", store], { encoding: "utf8" });
    assert.equal(s.status, 0, s.stderr);
    mkdirSync(dirname(entrada), { mode: 0o700 });
    h = await encender(["--app", "--entrada", entrada, "--db", db, "--store", store, "--local", join(tmp, "local.json"),
      "--reclasificaciones", join(tmp, "recl.json"), "--sesion", join(tmp, "ses.json"), "--estados", join(tmp, "estados")], /ENCENDIDO/, entornoConLaunchctlDeUtileria(tmp));
    for (let i = 0; i < 50 && !existsSync(entrada); i++) await new Promise((ok) => setTimeout(ok, 100));
    const t = readFileSync(entrada, "utf8").trim();
    const e = await pedir(h.puerto, { ruta: `/entrar?t=${t}&ruta=/tablero` });
    const cookie = String(e.cabeceras["set-cookie"] ?? "").split(";")[0];
    assert.match(cookie, /=/, "la entrada deja la cookie de sesión");
    const pagina = await pedir(h.puerto, { ruta: "/registro", cabeceras: { cookie } });
    assert.equal(pagina.codigo, 200);
    assert.equal(pagina.cabeceras["referrer-policy"], "same-origin");
    assert.match(pagina.texto, META);
    assert.match(pagina.texto, /<form[^>]*method="post" action="\/huecos\/simular">/, "la página lleva su formulario");
    const forma = { "content-type": "application/x-www-form-urlencoded", cookie };
    const cuerpo = "entidad=prestamo&etiqueta=presta-sint&campo=tasa&via=teclear&valor=12&fuente=contrato&tablero=";
    const nulo = await pedir(h.puerto, { metodo: "POST", ruta: "/huecos/simular", cabeceras: { ...forma, origin: "null" }, cuerpo });
    assert.equal(nulo.codigo, 403);
    assert.doesNotMatch(nulo.texto, /77777/, "la negativa no lleva un monto");
    const ajeno = await pedir(h.puerto, { metodo: "POST", ruta: "/huecos/simular", cabeceras: { ...forma, origin: "https://evil.example" }, cuerpo });
    assert.equal(ajeno.codigo, 403);
    const propio = await pedir(h.puerto, { metodo: "POST", ruta: "/huecos/simular", cabeceras: { ...forma, origin: `http://127.0.0.1:${h.puerto}` }, cuerpo });
    assert.equal(propio.codigo, 200, "con su propio Origin el portero deja pasar y la app simula");
  } finally {
    h?.hijo.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("§REF-7 · EN VIVO la puerta de pagos: la página del código dice `same-origin`; `POST /codigo` con `Origin: null` sigue en 403 y con el suyo ABRE", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ref-pagos-"));
  const db = join(tmp, "ledger.sqlite");
  let h;
  try {
    const { openLedger, migrate } = await import("./ledger.mjs");
    const l = openLedger(db);
    migrate(l, join(RAIZ, "db", "migrations"));
    l.prepare("INSERT INTO participante (nombre, sesion_id) VALUES ('Uno','s1')").run();
    l.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, tasa, corte, pago, institucion, sesion_id) VALUES ('Azul',1,100,'10',19,10,'bbva','s1')").run();
    l.close();
    h = await encender(["--pagos", "--db", db, "--raiz", join(tmp, "raiz")], /CÓDIGO DE SESIÓN:/);
    const codigo = (/CÓDIGO DE SESIÓN:\s+([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(h.salida()) || [])[1];
    assert.ok(codigo, "el receptor no imprimió el código");
    const sinSesion = await pedir(h.puerto);
    assert.equal(sinSesion.codigo, 403, "antes del código la puerta no rinde nada");
    assert.equal(sinSesion.cabeceras["referrer-policy"], "same-origin");
    assert.match(sinSesion.texto, /<form [^>]*method="post" action="\/codigo"/);
    assert.match(sinSesion.texto, META);
    const forma = { "content-type": "application/x-www-form-urlencoded" };
    const cuerpo = `codigo=${codigo}`;
    const nulo = await pedir(h.puerto, { metodo: "POST", ruta: "/codigo", cabeceras: { ...forma, origin: "null" }, cuerpo });
    assert.equal(nulo.codigo, 403);
    assert.match(nulo.texto, /origen-foraneo/);
    const ajeno = await pedir(h.puerto, { metodo: "POST", ruta: "/codigo", cabeceras: { ...forma, origin: "https://evil.example" }, cuerpo });
    assert.equal(ajeno.codigo, 403);
    // El código no se gastó con las dos negativas del portero: con su propio Origin, ABRE.
    const propio = await pedir(h.puerto, { metodo: "POST", ruta: "/codigo", cabeceras: { ...forma, origin: `http://127.0.0.1:${h.puerto}` }, cuerpo });
    assert.equal(propio.codigo, 303);
    assert.match(String(propio.cabeceras["set-cookie"] || ""), /pagos_sesion=/);
    assert.equal(propio.cabeceras["referrer-policy"], "same-origin");
  } finally {
    h?.hijo.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  }
});
