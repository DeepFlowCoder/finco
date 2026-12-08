// Tests del DISCO del juez de sesión y de la puerta PERMANENTE de punta a punta
// (`lib/sesiones-disco.mjs` + `lib/pagos-app.mjs` con `ctx.juez`, SPEC-tablero§14-J-3; PR 1).
//
// Todo en un temporal propio (jamás `data/`), con el reloj y el `whois` inyectados: ni un proceso,
// ni un puerto, ni `tailscale`. El receptor real y el falsador EN VIVO son del PR 2. Cada guard
// tiene su sabotaje en `tests/herramientas/falsar-sesiones-telefono.sh`.
//
// Nombres, IPs y cuenta SINTÉTICOS.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  actualizarSesiones, borrarVentana, cookieDeTelefono, crearJuezPermanente, escribirSesiones, escribirVentana,
  leerSesiones, leerVentana, ErrorDeSesiones,
} from "./sesiones-disco.mjs";
import { abrirVentana, enrolar, revocar, hashDe, COOKIE_TELEFONO, VIDA_ABSOLUTA_DIAS } from "./sesiones-telefono.mjs";
import { manejarPagos, RUTAS_PAGOS, sortearCodigo } from "./pagos-app.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const T0 = Date.parse("2026-10-07T12:00:00.000Z");
const IP = "100.64.0.2";
const OTRA_IP = "100.64.0.9";
const NODO = { id: "nodo-telefono", nombre: "telefono-sint" };
// El MISMO teléfono tiene también una dirección IPv6 en la tailnet: otra IP, el mismo nodo.
const IP_V6 = "fd7a:115c:a1e0::2";
const quienEs = (ip) => (ip === IP || ip === IP_V6 ? NODO : ip === OTRA_IP ? { id: "nodo-otro", nombre: "otro-sint" } : null);

function temporal() {
  const dir = mkdtempSync(join(tmpdir(), "sesiones-telefono-"));
  return { dir, sesiones: join(dir, "tablero", "sesiones.json"), ventana: join(dir, "tablero", "enrolar"),
    limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}
const modo = (ruta) => statSync(ruta).mode & 0o777;

/** Un reloj que la prueba adelanta. */
function relojDe(ms = T0) {
  const r = { ms, ahora: () => new Date(r.ms) };
  return r;
}

// ─── 1 · el disco ─────────────────────────────────────────────────────────────────────────

test("§DISCO-1 · SÓLO EL HASH EN DISCO: la sesión se escribe 0600 en un directorio 0700, sin el token en claro", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  const token = "token-sintetico-que-no-debe-quedar-en-disco";
  const r = enrolar({ ventana: abrirVentana({ codigo: "ABCDEFGH", ahora: T0 }), tecleado: "ABCDEFGH", ip: IP, quienEs,
    sesiones: [], ahora: T0, token, id: "s1" });
  escribirSesiones(tmp.sesiones, r.sesiones);
  assert.equal(modo(tmp.sesiones), 0o600);
  assert.equal(modo(dirname(tmp.sesiones)), 0o700);
  const texto = readFileSync(tmp.sesiones, "utf8");
  assert.ok(!texto.includes(token), "el token en claro NO está en disco");
  assert.ok(texto.includes(hashDe(token)), "su sha256 sí");
  assert.deepEqual(leerSesiones(tmp.sesiones).sesiones, r.sesiones);
});

test("§DISCO-2 · ausente = ninguna sesión; ILEGIBLE lanza y no se sobrescribe", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  assert.deepEqual(leerSesiones(tmp.sesiones), { sesiones: [], sha: null });
  escribirSesiones(tmp.sesiones, []);
  writeFileSync(tmp.sesiones, "{ esto no es json", { mode: 0o600 });
  assert.throws(() => leerSesiones(tmp.sesiones), ErrorDeSesiones);
  assert.throws(() => actualizarSesiones(tmp.sesiones, () => ({ sesiones: [], cambio: true })), ErrorDeSesiones);
  assert.equal(readFileSync(tmp.sesiones, "utf8"), "{ esto no es json", "el archivo ilegible sigue intacto");
});

test("§DISCO-3 · PERMISOS ABIERTOS: un archivo de sesiones que el grupo u otros pueden leer no se usa", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  escribirSesiones(tmp.sesiones, []);
  chmodSync(tmp.sesiones, 0o644);
  assert.throws(() => leerSesiones(tmp.sesiones), (e) => e instanceof ErrorDeSesiones && e.motivo === "permisos-abiertos");
});

test("§DISCO-4 · SIN SEGUIR ENLACES: un `sesiones.json` que es un enlace se niega al leer, y al escribir se reemplaza el enlace", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  const otro = join(tmp.dir, "otro.json");
  escribirSesiones(otro, []);
  escribirSesiones(tmp.sesiones, []);
  rmSync(tmp.sesiones);
  symlinkSync(otro, tmp.sesiones);
  assert.throws(() => leerSesiones(tmp.sesiones), (e) => e instanceof ErrorDeSesiones && e.motivo === "es-un-enlace");
  assert.throws(() => leerVentana(tmp.sesiones), (e) => e instanceof ErrorDeSesiones && e.motivo === "es-un-enlace");
  const antes = readFileSync(otro, "utf8");
  escribirVentana(tmp.sesiones, { x: 1 });
  assert.equal(readFileSync(otro, "utf8"), antes, "a donde apuntaba el enlace no se escribió");
});

test("§DISCO-5 · UNA ÚLTIMA VEZ JAMÁS PISA UNA REVOCACIÓN: si el archivo cambió mientras se decidía, se decide otra vez", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  const r = enrolar({ ventana: abrirVentana({ codigo: "ABCDEFGH", ahora: T0 }), tecleado: "ABCDEFGH", ip: IP, quienEs,
    sesiones: [], ahora: T0, token: "tk", id: "s1" });
  escribirSesiones(tmp.sesiones, r.sesiones);
  let vueltas = 0;
  actualizarSesiones(tmp.sesiones, (sesiones) => {
    vueltas += 1;
    // La primera vez, «la Mac» revoca en el medio (otro proceso escribiendo el mismo archivo).
    if (vueltas === 1) escribirSesiones(tmp.sesiones, revocar({ sesiones, cual: "s1", motivo: "revocar", ahora: T0 + 1 }).sesiones);
    return { sesiones: sesiones.map((s) => ({ ...s, ultima_vez: new Date(T0 + 2).toISOString() })), cambio: true };
  });
  assert.equal(vueltas, 2, "se volvió a decidir sobre lo nuevo");
  assert.equal(leerSesiones(tmp.sesiones).sesiones[0].revocada_motivo, "revocar", "la revocación sobrevivió");
});

test("§DISCO-6 · la ventana: 0600, ilegible = no hay ventana, y borrarla dos veces no falla", (t) => {
  const tmp = temporal(); t.after(tmp.limpiar);
  const v = abrirVentana({ codigo: "ABCDEFGH", ahora: T0 });
  escribirVentana(tmp.ventana, v);
  assert.equal(modo(tmp.ventana), 0o600);
  assert.ok(!readFileSync(tmp.ventana, "utf8").includes("ABCDEFGH"), "el código en claro no está en disco");
  assert.deepEqual(leerVentana(tmp.ventana), v);
  writeFileSync(tmp.ventana, "basura", { mode: 0o600 });
  assert.equal(leerVentana(tmp.ventana), null);
  borrarVentana(tmp.ventana);
  borrarVentana(tmp.ventana);
  assert.equal(existsSync(tmp.ventana), false);
});

test("§DISCO-7 · la cookie del teléfono: HttpOnly, SameSite=Strict, Path=/, Max-Age = la vida absoluta; Secure sólo por HTTPS", () => {
  const c = cookieDeTelefono("tk");
  assert.equal(c, `${COOKIE_TELEFONO}=tk; Path=/; HttpOnly; SameSite=Strict; Max-Age=${VIDA_ABSOLUTA_DIAS * 86400}`);
  assert.match(cookieDeTelefono("tk", "https"), /; Secure$/);
});

// ─── 2 · la puerta PERMANENTE de punta a punta: `manejarPagos` con `ctx.juez` ──────────────

const P = 8095;
const TN = "maquina-sint.tail0000.ts.net";
const CAP = "capitan@ejemplo.invalid";
const CENTINELA = "98,765.43";
const insumos = JSON.parse(readFileSync(join(HERE, "..", "..", "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
function conCentinela(m) {
  const visitar = (x) => {
    if (Array.isArray(x)) { x.forEach(visitar); return; }
    if (x == null || typeof x !== "object") return;
    if ("supuesto" in x && "estado" in x && Number.isInteger(x.centavos)) { x.centavos = 9876543; return; }
    Object.values(x).forEach(visitar);
  };
  const c = structuredClone(m);
  visitar(c);
  return c;
}
const MODELO = conCentinela(construirModeloPagos(insumos, { hoy: insumos._hoy }));

/** La puerta permanente sobre un temporal: el juez, el reloj y cuántas veces se leyó el modelo. */
function puertaPermanente(t) {
  const tmp = temporal(); t.after(tmp.limpiar);
  const reloj = relojDe();
  const juez = crearJuezPermanente({ rutaSesiones: tmp.sesiones, rutaVentana: tmp.ventana, quienEs, reloj: reloj.ahora });
  const ctx = { puerto: P, nombresPermitidos: [{ esquema: "http", nombre: TN, puerto: P }], usuario: CAP, esquema: "http",
    montos: true, juez, lecturas: 0 };
  ctx.leerModelo = () => { ctx.lecturas += 1; return { ok: true, modelo: MODELO }; };
  const pedir = ({ metodo = "GET", ruta = "/", ip = IP, cookie = null, cuerpo = null, extra = {} } = {}) => manejarPagos({
    metodo, ruta, cuerpo, ctx,
    cabeceras: { host: `${TN}:${P}`, "tailscale-user-login": CAP, "x-forwarded-for": ip, ...(cookie ? { cookie } : {}), ...extra },
  });
  /** Lo que haría `ops/tablero.sh enrolar` (PR 2): sortea el código, deja la ventana y lo «imprime». */
  const abrir = () => { const codigo = sortearCodigo(); escribirVentana(tmp.ventana, abrirVentana({ codigo, ahora: reloj.ahora() })); return codigo; };
  const enrolarAqui = (ip = IP) => {
    const r = pedir({ metodo: "POST", ruta: RUTAS_PAGOS.codigo, ip, cuerpo: { codigo: abrir() } });
    assert.equal(r.codigo, 303, "el código bueno enrola");
    return r.cabeceras["set-cookie"].split(";")[0];
  };
  return { tmp, reloj, ctx, pedir, abrir, enrolarAqui };
}

test("§PERMANENTE-1 · SIN SESIÓN: 403, «no tiene sesión», cero bytes del modelo; el formulario SÓLO con ventana abierta", (t) => {
  const p = puertaPermanente(t);
  const sin = p.pedir();
  assert.equal(sin.codigo, 403);
  assert.equal(sin.motivo, "sin-sesion");
  assert.match(sin.cuerpo, /no tiene sesión/);
  assert.match(sin.cuerpo, /Pide el código en la Mac y recarga esta página/);
  assert.doesNotMatch(sin.cuerpo, /sh ops\//, "la página del teléfono no nombra comandos");
  assert.doesNotMatch(sin.cuerpo, /<form/, "sin ventana no hay formulario");
  p.abrir();
  const con = p.pedir();
  assert.match(con.cuerpo, /<form class="codigo" method="post" action="\/codigo">/);
  for (const r of [sin, con]) assert.ok(!r.cuerpo.includes(CENTINELA));
  assert.equal(p.ctx.lecturas, 0, "el modelo no se leyó");
});

test("§PERMANENTE-2 · ENROLAR: 303 + cookie HttpOnly/SameSite=Strict/Max-Age, la sesión en disco SÓLO como hash, la ventana consumida", (t) => {
  const p = puertaPermanente(t);
  const codigo = p.abrir();
  const r = p.pedir({ metodo: "POST", ruta: "/codigo", cuerpo: { codigo } });
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, "/");
  const c = r.cabeceras["set-cookie"];
  assert.match(c, /; HttpOnly; SameSite=Strict; Max-Age=7776000$/);
  const token = c.split(";")[0].split("=")[1];
  const disco = readFileSync(p.tmp.sesiones, "utf8");
  assert.ok(!disco.includes(token), "el token en claro sólo vive en el navegador");
  assert.ok(disco.includes(hashDe(token)));
  assert.equal(existsSync(p.tmp.ventana), false, "la ventana se consumió");
  // CONTROL POSITIVO: con la cookie, desde su IP, la página trae el centinela.
  const ok = p.pedir({ cookie: c.split(";")[0] });
  assert.equal(ok.codigo, 200);
  assert.ok(ok.cuerpo.includes(CENTINELA));
});

test("§PERMANENTE-3 · el MISMO código otra vez ⇒ 403 `sin-ventana` (un segundo dispositivo no entra con él)", (t) => {
  const p = puertaPermanente(t);
  const codigo = p.abrir();
  assert.equal(p.pedir({ metodo: "POST", ruta: "/codigo", cuerpo: { codigo } }).codigo, 303);
  const otra = p.pedir({ metodo: "POST", ruta: "/codigo", ip: OTRA_IP, cuerpo: { codigo } });
  assert.deepEqual([otra.codigo, otra.motivo], [403, "sin-ventana"]);
  assert.equal(leerSesiones(p.tmp.sesiones).sesiones.length, 1);
});

test("§PERMANENTE-4 · la MISMA cookie desde OTRA IP de la tailnet ⇒ 403 `dispositivo-distinto`, sin el centinela", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  const r = p.pedir({ cookie, ip: OTRA_IP });
  assert.deepEqual([r.codigo, r.motivo], [403, "dispositivo-distinto"]);
  assert.ok(!r.cuerpo.includes(CENTINELA));
  assert.ok(leerSesiones(p.tmp.sesiones).sesiones[0].revisar_en, "queda marcada para revisar");
  assert.equal(p.pedir({ cookie }).codigo, 200, "desde su IP sigue abriendo");
});

test("§PERMANENTE-5 · TRES FALLOS CIERRAN LA VENTANA y la puerta NO se apaga", (t) => {
  const p = puertaPermanente(t);
  p.abrir();
  const intento = () => p.pedir({ metodo: "POST", ruta: "/codigo", cuerpo: { codigo: "ZZZZZZZZ" } });
  const a = intento(); const b = intento(); const c = intento();
  assert.deepEqual([a.motivo, b.motivo, c.motivo], ["codigo-incorrecto", "codigo-incorrecto", "ventana-cerrada"]);
  assert.match(a.cuerpo, /Quedan 2 intento/);
  for (const r of [a, b, c]) {
    assert.equal(r.codigo, 403);
    assert.equal(r.apagar, undefined, "ningún fallo pide apagar la puerta");
    assert.equal(r.vida, false);
  }
  assert.equal(existsSync(p.tmp.ventana), false, "la ventana se borró");
  assert.equal(intento().motivo, "sin-ventana", "sin ventana, un cuarto intento ni cuenta");
});

test("§PERMANENTE-6 · REVOCAR desde la Mac surte efecto en la petición SIGUIENTE (cada petición relee el disco)", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  assert.equal(p.pedir({ cookie }).codigo, 200);
  actualizarSesiones(p.tmp.sesiones, (sesiones) => ({ ...revocar({ sesiones, cual: "todo", motivo: "revocar", ahora: T0 }), cambio: true }));
  const r = p.pedir({ cookie });
  assert.deepEqual([r.codigo, r.motivo], [403, "sesion-revocada"]);
  assert.ok(!r.cuerpo.includes(CENTINELA));
});

test("§PERMANENTE-7 · CADUCA: 30 días sin uso, o 90 desde el enrolamiento", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  p.reloj.ms += 29 * 86_400_000;
  assert.equal(p.pedir({ cookie }).codigo, 200, "a los 29 días sin uso todavía abre (y cuenta como uso)");
  p.reloj.ms += 30 * 86_400_000;
  assert.equal(p.pedir({ cookie }).motivo, "sesion-caducada");
});

test("§PERMANENTE-8 · `/salir` revoca la sesión de ESTE teléfono y borra su cookie; `/apagar` ya no existe", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  const ap = p.pedir({ metodo: "POST", ruta: RUTAS_PAGOS.apagar, cookie });
  assert.deepEqual([ap.codigo, ap.apagar], [404, undefined], "la puerta permanente no se apaga desde afuera");
  // Y su pantalla no MUESTRA un botón que no puede cumplir (recibo 0298: el «apagar la app» es
  // de la Mac, no del teléfono).
  const inicio = p.pedir({ cookie });
  assert.equal(inicio.codigo, 200);
  assert.ok(!inicio.cuerpo.includes(`action="${RUTAS_PAGOS.apagar}"`), "el teléfono no dibuja el botón de apagar");
  const s = p.pedir({ metodo: "POST", ruta: RUTAS_PAGOS.salir, cookie });
  assert.equal(s.codigo, 200);
  assert.match(s.cabeceras["set-cookie"], new RegExp(`^${COOKIE_TELEFONO}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0$`));
  assert.equal(leerSesiones(p.tmp.sesiones).sesiones[0].revocada_motivo, "salir");
  assert.equal(p.pedir({ cookie }).motivo, "sesion-revocada");
  // Sin sesión, `/salir` no revoca nada (y lo dice).
  assert.equal(p.pedir({ metodo: "POST", ruta: RUTAS_PAGOS.salir }).motivo, "sin-sesion");
});

test("§PERMANENTE-9 · el portero va PRIMERO: otra cuenta o sin identidad se niegan antes de mirar la sesión", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  assert.equal(p.pedir({ cookie, extra: { "tailscale-user-login": "otra@ejemplo.invalid" } }).motivo, "identidad-ajena");
  assert.equal(p.pedir({ cookie, extra: { "tailscale-user-login": "" } }).motivo, "identidad-ausente");
  // Una petición LOCAL no trae X-Forwarded-For: no usa la sesión (nodo-desconocido) — y si lo
  // trajera, el portero la niega antes (`proxy-sin-nombre`).
  const local = manejarPagos({ metodo: "GET", ruta: "/", ctx: p.ctx, cabeceras: { host: `127.0.0.1:${P}`, cookie } });
  assert.deepEqual([local.codigo, local.motivo], [403, "nodo-desconocido"]);
  assert.equal(p.ctx.lecturas, 0);
});

test("§PERMANENTE-10 · `nodo-desconocido` al enrolar: el código bueno desde una IP que whois no resuelve no consume la ventana", (t) => {
  const p = puertaPermanente(t);
  const codigo = p.abrir();
  const r = p.pedir({ metodo: "POST", ruta: "/codigo", ip: "100.64.0.77", cuerpo: { codigo } });
  assert.deepEqual([r.codigo, r.motivo], [403, "nodo-desconocido"]);
  assert.equal(leerVentana(p.tmp.ventana).fallos, 0, "ni consumida ni con un fallo más");
  assert.equal(p.pedir({ metodo: "POST", ruta: "/codigo", cuerpo: { codigo } }).codigo, 303, "desde el teléfono, el mismo código enrola");
});

test("§PERMANENTE-11 · con sesión, la página trae «Salir de este teléfono» (POST /salir); la puerta por minutos NO lo dibuja (PR 2)", (t) => {
  const p = puertaPermanente(t);
  const cookie = p.enrolarAqui();
  const ok = p.pedir({ cookie });
  assert.equal(ok.codigo, 200);
  assert.match(ok.cuerpo, /<form class="salir" method="post" action="\/salir"><button type="submit">Salir de este teléfono<\/button><\/form>/);
  const sale = p.pedir({ metodo: "POST", ruta: RUTAS_PAGOS.salir, cookie });
  assert.equal(sale.codigo, 200);
  assert.equal(p.pedir({ cookie }).motivo, "sesion-revocada", "el botón revoca en el servidor");
  // La de minutos (sin `ctx.juez`) sigue con su página de siempre: sin botón de salir.
  const puerta = { codigo: "ABCDEFGH", consumido: false, fallos: 0, token: null };
  const ctx = { ...p.ctx, juez: undefined };
  const entra = manejarPagos({ metodo: "POST", ruta: "/codigo", puerta, ctx, cuerpo: { codigo: "ABCDEFGH" }, cabeceras: { host: `127.0.0.1:${P}` } });
  const min = manejarPagos({ metodo: "GET", ruta: "/", puerta, ctx, cabeceras: { host: `127.0.0.1:${P}`, cookie: entra.cabeceras["set-cookie"].split(";")[0] } });
  assert.equal(min.codigo, 200);
  assert.doesNotMatch(min.cuerpo, /action="\/salir"/);
});

test("§PERMANENTE-12 · RE-ENROLAR desde el MISMO navegador revoca la sesión de su cookie (`reemplazada`); otro navegador y otro nodo siguen adentro", (t) => {
  const p = puertaPermanente(t);
  const vieja = p.enrolarAqui();
  const otroNavegador = p.enrolarAqui();   // Safari y la app de la pantalla de inicio guardan cookies aparte
  const deOtroNodo = p.enrolarAqui(OTRA_IP);
  // Una cookie que abre no re-enrola (`/codigo` con sesión es un 303); ésta, desde la otra IP del teléfono, no abre.
  assert.equal(p.pedir({ cookie: vieja, ip: IP_V6 }).motivo, "dispositivo-distinto");
  const teclear = (codigo, cookie, ip = IP_V6) => p.pedir({ metodo: "POST", ruta: RUTAS_PAGOS.codigo, ip, cookie, cuerpo: { codigo } });
  const motivos = () => leerSesiones(p.tmp.sesiones).sesiones.map((s) => s.revocada_motivo);
  p.abrir();
  assert.equal(teclear("ZZZZZZZZ", vieja).motivo, "codigo-incorrecto");
  assert.deepEqual(motivos(), [null, null, null], "un código errado no revoca nada");
  const r = teclear(p.abrir(), vieja);
  assert.equal(r.codigo, 303);
  const nueva = r.cabeceras["set-cookie"].split(";")[0];
  assert.deepEqual(motivos(), ["reemplazada", null, null, null]);
  assert.equal(p.pedir({ cookie: vieja }).motivo, "sesion-revocada", "la cookie vieja ya no abre ni desde su IP");
  assert.equal(p.pedir({ cookie: nueva, ip: IP_V6 }).codigo, 200);
  assert.equal(p.pedir({ cookie: otroNavegador }).codigo, 200, "el otro navegador del mismo teléfono sigue adentro");
  // La cookie de OTRO nodo no se revoca al enrolar desde este teléfono.
  assert.equal(teclear(p.abrir(), deOtroNodo, IP).codigo, 303);
  assert.equal(p.pedir({ cookie: deOtroNodo, ip: OTRA_IP }).codigo, 200);
});
