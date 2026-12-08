// Tests de LA PUERTA de «Pagos y deuda» (`lib/pagos-app.mjs`, SPEC-tablero§14-G; recibo 0255).
//
// Todo en memoria: la puerta no tiene socket, así que cada guard se mide sin abrir un puerto. La
// medición EN VIVO (el receptor de verdad, `ops/pagos.sh` y la tailnet) vive en
// `tests/herramientas/falsar-fuga-pagos.sh`; acá está lo que el CI vuelve a correr en cada PR.
//
// Nombres SINTÉTICOS: ni la máquina ni la cuenta del capitán aparecen en el repo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  manejarPagos, crearPuerta, sortearCodigo, codigoParaLeer, huellaDeFicha, leerCookie, paginaCodigo,
  RUTAS_PAGOS, ESPERA_PAGOS, TECHO_PAGOS, MAX_FALLOS, LARGO_CODIGO, ALFABETO_CODIGO, COOKIE_SESION,
  MOTIVOS_DE_PUERTA, CSP_PAGOS, CSS_PUERTA,
} from "./pagos-app.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { CSS_PAGOS } from "./pagos-pantalla.mjs";
import { auditarImports } from "./onboarding-privacy.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FUENTE = readFileSync(join(HERE, "pagos-app.mjs"), "utf8");
const P = 8097;
const TN = "maquina-sint.tail0000.ts.net";
const CAP = "capitan@ejemplo.invalid";
const CENTINELA = "98,765.43";   // el saldo inventado del fixture denso

const insumos = JSON.parse(readFileSync(join(HERE, "..", "..", "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
/** Toda celda con número pasa a valer el CENTINELA (el recurso de `pagos-pantalla.test.mjs`): si sale, se nota. */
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

/** Un contexto con la tailnet configurada; `lecturas` cuenta cuántas veces se leyó el modelo. */
function contexto(extra = {}) {
  const c = {
    puerto: P, nombresPermitidos: [{ esquema: "http", nombre: TN, puerto: P }], usuario: CAP, esquema: "http",
    montos: true, lecturas: 0,
    ...extra,
  };
  c.leerModelo = extra.leerModelo ?? (() => { c.lecturas += 1; return { ok: true, modelo: MODELO }; });
  return c;
}
const LOCAL = { host: `127.0.0.1:${P}` };
const TAILNET = { host: `${TN}:${P}`, "tailscale-user-login": CAP, "x-forwarded-for": "100.64.0.2" };

/** Teclea el código bueno y devuelve la cabecera `cookie` lista para mandar. */
function abrirSesion(puerta, ctx, cab = LOCAL) {
  const r = manejarPagos({ metodo: "POST", ruta: "/codigo", cabeceras: cab, cuerpo: { codigo: puerta.codigo }, puerta, ctx });
  assert.equal(r.codigo, 303, "el código bueno abre la sesión");
  return r.cabeceras["set-cookie"].split(";")[0];
}
const pedir = (puerta, ctx, { metodo = "GET", ruta = "/", consulta = {}, cab = LOCAL, cuerpo = null, cookie = null } = {}) =>
  manejarPagos({ metodo, ruta, consulta, cabeceras: cookie ? { ...cab, cookie } : cab, cuerpo, puerta, ctx });

// ─── 1 · el portero: a QUÉ nombre y desde QUÉ página ──────────────────────────────────────

test("§PUERTA-1 · un Host ajeno se NIEGA 403 sin leer el modelo y sin el centinela", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  for (const host of [`evil.example:${P}`, `127.0.0.1:9999`, `otra.tail0000.ts.net:${P}`, undefined]) {
    const r = pedir(puerta, ctx, { cab: { host }, cookie });
    assert.equal(r.codigo, 403, String(host));
    assert.ok(!r.cuerpo.includes(CENTINELA));
    assert.equal(r.vida, false, "un forastero no es señal de vida");
  }
  assert.equal(ctx.lecturas, 0, "el modelo no se leyó para nadie que no cruzó el portero");
});

test("§PUERTA-2 · un Origin foráneo no apaga: `POST /apagar` CON sesión y Origin ajeno ⇒ 403, sin apagar", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { metodo: "POST", ruta: "/apagar", cab: { ...LOCAL, origin: "https://evil.example" }, cookie });
  assert.equal(r.codigo, 403);
  assert.equal(r.motivo, "origen-foraneo");
  assert.equal(r.apagar, undefined, "la app sigue viva");
  // Control positivo: con el Origin PROPIO (el del teléfono, por la tailnet) sí apaga.
  const ok = pedir(puerta, ctx, { metodo: "POST", ruta: "/apagar", cab: { ...TAILNET, origin: `http://${TN}:${P}` }, cookie });
  assert.equal(ok.codigo, 200);
  assert.ok(ok.apagar);
});

// ─── 2 · la identidad: QUIÉN ──────────────────────────────────────────────────────────────

test("§PUERTA-3 · Host de la tailnet SIN identidad ⇒ 403 `identidad-ausente` (el rojo-antes-de-verde de §14-G)", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { cab: { host: `${TN}:${P}` }, cookie });
  assert.equal(r.codigo, 403);
  assert.equal(r.motivo, "identidad-ausente");
  assert.ok(!r.cuerpo.includes(CENTINELA));
  assert.equal(ctx.lecturas, 0);
});

test("§PUERTA-4 · Host de la tailnet con OTRA cuenta ⇒ 403 `identidad-ajena`, aunque traiga la cookie buena", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { cab: { ...TAILNET, "tailscale-user-login": "otra@ejemplo.invalid" }, cookie });
  assert.equal(r.motivo, "identidad-ajena");
  assert.equal(ctx.lecturas, 0);
});

test("§PUERTA-5 · Host local CON marcas del proxy ⇒ 403 `proxy-sin-nombre`", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  assert.equal(pedir(puerta, ctx, { cab: { ...LOCAL, "x-forwarded-for": "100.64.0.2" }, cookie }).motivo, "proxy-sin-nombre");
  assert.equal(pedir(puerta, ctx, { cab: { ...LOCAL, "tailscale-user-login": CAP }, cookie }).motivo, "proxy-sin-nombre");
});

test("§PUERTA-6 · sin la tailnet configurada, su nombre es un Host forjado como cualquier otro", () => {
  const puerta = crearPuerta(); const ctx = contexto({ nombresPermitidos: [], usuario: null });
  assert.equal(pedir(puerta, ctx, { cab: TAILNET }).motivo, "host-no-local");
});

test("§PUERTA-7 · EL ORDEN: Host → identidad → sesión. El modelo no se lee antes de los tres", () => {
  const i = (s) => FUENTE.indexOf(s);
  const fn = FUENTE.slice(i("export function manejarPagos"));
  const host = fn.indexOf("peticionEsLocal(");
  const ident = fn.indexOf("identidadDeServe(");
  const sesion = fn.indexOf("juez.sesion(");
  const modelo = fn.indexOf("leerModelo(mira)");
  assert.ok(host > 0 && host < ident && ident < sesion && sesion < modelo, "el orden de los guards cambió");
  // Y la CONDICIÓN existe, no sólo la llamada (lección del recibo 0172: un `if (false)` deja el
  // nombre escrito y el guard anulado).
  assert.match(fn, /if \(!origen\.ok\) return negar\(403,/);
  assert.match(fn, /if \(!quien\.ok\) return negar\(403,/);
  assert.match(fn, /if \(!conSesion\) \{/);
  // El juez por defecto es el de la puerta por minutos, con la MISMA comparación de siempre.
  assert.match(fn, /const juez = ctx\.juez \?\? juezDePuerta\(puerta\);/);
});

// ─── 3 · el código de un solo uso ─────────────────────────────────────────────────────────

test("§PUERTA-8 · SIN código la página no rinde NADA: 403, el formulario, cero bytes del centinela", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  for (const ruta of ["/", "/pagos", "/planear", `/ficha/${huellaDeFicha(MODELO.fichas[0])}`, "/cualquier-cosa"]) {
    const r = pedir(puerta, ctx, { ruta });
    assert.equal(r.codigo, 403, ruta);
    assert.equal(r.motivo, "sin-sesion");
    assert.match(r.cuerpo, /name="codigo"/, "el formulario del código, y nada más");
    assert.ok(!r.cuerpo.includes(CENTINELA) && !r.cuerpo.includes("$"), ruta);
    assert.equal(r.vida, false);
  }
  // Un POST sin sesión tampoco: ni siquiera apagar.
  assert.equal(pedir(puerta, ctx, { metodo: "POST", ruta: "/apagar" }).codigo, 403);
  assert.equal(ctx.lecturas, 0, "ni una lectura del modelo antes del código");
});

test("§PUERTA-9 · el código bueno abre la sesión: 303 a `/`, cookie HttpOnly + SameSite=Strict, y por POST", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const r = pedir(puerta, ctx, { metodo: "POST", ruta: "/codigo", cuerpo: { codigo: puerta.codigo } });
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, "/");
  const c = r.cabeceras["set-cookie"];
  assert.match(c, new RegExp(`^${COOKIE_SESION}=[A-Za-z0-9_-]{40,};`));
  assert.match(c, /; HttpOnly/);
  assert.match(c, /; SameSite=Strict/);
  assert.match(c, /; Path=\//);
  assert.doesNotMatch(c, /Max-Age|Expires/i, "la cookie muere con el navegador, y su valor con el proceso");
  assert.doesNotMatch(c, /Secure/, "por HTTP no se puede pedir `Secure`");
  // La cookie NO es el código: es un token nuevo, que sólo vive en la RAM de la puerta.
  assert.ok(!c.includes(puerta.codigo));
  assert.equal(r.vida, true);
});

test("§PUERTA-10 · por HTTPS la cookie lleva `Secure`", () => {
  const puerta = crearPuerta(); const ctx = contexto({ esquema: "https" });
  const r = pedir(puerta, ctx, { metodo: "POST", ruta: "/codigo", cuerpo: { codigo: puerta.codigo } });
  assert.match(r.cabeceras["set-cookie"], /; Secure$/);
});

test("§PUERTA-11 · el código se teclea como sea (minúsculas, espacios, guion): el formato no es el secreto", () => {
  const puerta = crearPuerta({ codigo: "ABCDEFGH" }); const ctx = contexto();
  const r = pedir(puerta, ctx, { metodo: "POST", ruta: "/codigo", cuerpo: { codigo: " abcd-efgh " } });
  assert.equal(r.codigo, 303);
});

test("§PUERTA-12 · DE UN SOLO USO: el mismo código, ya consumido, no abre una segunda sesión", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  abrirSesion(puerta, ctx);
  const otro = pedir(puerta, ctx, { metodo: "POST", ruta: "/codigo", cuerpo: { codigo: puerta.codigo } });
  assert.equal(otro.codigo, 403);
  assert.equal(otro.motivo, "codigo-incorrecto");
  assert.equal(otro.cabeceras, undefined, "ninguna cookie para el segundo dispositivo");
});

test("§PUERTA-13 · TRES fallos APAGAN la puerta; los dos primeros dicen cuántos quedan", () => {
  const puerta = crearPuerta({ codigo: "ABCDEFGH" }); const ctx = contexto();
  const mal = () => pedir(puerta, ctx, { metodo: "POST", ruta: "/codigo", cuerpo: { codigo: "ZZZZZZZZ" } });
  const r1 = mal();
  assert.equal(r1.codigo, 403); assert.equal(r1.apagar, undefined); assert.match(r1.cuerpo, /Quedan 2 intento/);
  const r2 = mal();
  assert.equal(r2.apagar, undefined); assert.match(r2.cuerpo, /Quedan 1 intento/);
  const r3 = mal();
  assert.equal(r3.motivo, "tres-fallos");
  assert.ok(r3.apagar, "el tercer fallo apaga");
  assert.equal(MAX_FALLOS, 3);
  // Un fallo no es señal de vida.
  assert.equal([r1, r2, r3].every((r) => r.vida === false), true);
});

test("§PUERTA-14 · una cookie que no es la de la sesión no abre nada", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  abrirSesion(puerta, ctx);
  for (const cookie of [`${COOKIE_SESION}=otro-token`, `${COOKIE_SESION}=`, "otra=1", `${COOKIE_SESION}=${puerta.codigo}`]) {
    assert.equal(pedir(puerta, ctx, { cookie }).motivo, "sin-sesion", cookie);
  }
  // Y antes del código ninguna cookie sirve: el token todavía no existe.
  const nueva = crearPuerta();
  assert.equal(pedir(nueva, contexto(), { cookie: `${COOKIE_SESION}=null` }).motivo, "sin-sesion");
});

test("§PUERTA-15 · el código: 8 caracteres de un alfabeto sin 0/O ni 1/I/L, y se lee partido en dos", () => {
  assert.equal(LARGO_CODIGO, 8);
  assert.doesNotMatch(ALFABETO_CODIGO, /[01OIL]/);
  for (let i = 0; i < 50; i++) assert.match(sortearCodigo(), new RegExp(`^[${ALFABETO_CODIGO}]{8}$`));
  assert.equal(sortearCodigo(() => 0), "AAAAAAAA", "el azar es inyectable sólo para el test");
  assert.equal(codigoParaLeer("ABCDEFGH"), "ABCD-EFGH");
  assert.notEqual(crearPuerta().codigo, crearPuerta().codigo);
});

test("§PUERTA-16 · las comparaciones son de tiempo constante (sha256 + timingSafeEqual)", () => {
  assert.match(FUENTE, /timingSafeEqual\(sha\(a\), sha\(b\)\)/);
  assert.doesNotMatch(FUENTE.replace(/^\s*\/\/.*$/gm, ""), /=== puerta\.codigo|puerta\.codigo ===|=== puerta\.token|puerta\.token ===/);
});

// ─── 4 · las rutas, con sesión ────────────────────────────────────────────────────────────

test("§PUERTA-17 · con sesión: la página entera, con cifras si la corrida tiene montos (control positivo)", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  for (const cab of [LOCAL, TAILNET]) {
    const r = pedir(puerta, ctx, { cab, cookie });
    assert.equal(r.codigo, 200);
    assert.ok(r.cuerpo.includes(CENTINELA), "con Host propio, identidad y código, la página trae el centinela");
    assert.equal(r.vida, true);
  }
});

test("§PUERTA-18 · sin `montos` en la corrida, el código abre la cara ENMASCARADA", () => {
  const puerta = crearPuerta(); const ctx = contexto({ montos: false });
  const cookie = abrirSesion(puerta, ctx);
  for (const ruta of ["/", "/planear", `/ficha/${huellaDeFicha(MODELO.fichas[0])}`]) {
    const r = pedir(puerta, ctx, { ruta, cookie });
    assert.equal(r.codigo, 200, ruta);
    assert.ok(!r.cuerpo.includes(CENTINELA) && !r.cuerpo.includes("$"), ruta);
    assert.match(r.cuerpo, /Montos OCULTOS/);
  }
});

test("§PUERTA-19 · `/ficha/<huella>`: la huella es la IDENTIDAD hasheada, jamás la etiqueta ni la posición", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const f = MODELO.fichas[MODELO.fichas.length - 1];
  const h = huellaDeFicha(f);
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.ok(!h.includes(f.etiqueta.toLowerCase()));
  const r = pedir(puerta, ctx, { ruta: `/ficha/${h}`, cookie });
  assert.equal(r.codigo, 200);
  assert.ok(r.cuerpo.includes(f.etiqueta.replace(/&/g, "&amp;")), "la ficha pedida es la que se dibuja");
  assert.equal((r.cuerpo.match(/data-ficha/g) || []).length, 1, "una ficha, sola");
  // La etiqueta en claro, la posición o una huella que no existe: 404 nombrado.
  for (const ruta of [`/ficha/${encodeURIComponent(f.etiqueta)}`, "/ficha/0", "/ficha/1", "/ficha/ffffffffffffffff"]) {
    const n = pedir(puerta, ctx, { ruta, cookie });
    assert.equal(n.codigo, 404, ruta);
    assert.equal(n.motivo, "ficha-inexistente");
  }
});

test("§PUERTA-20 · la página entera enlaza a `/planear` y a cada ficha por su huella", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { cookie });
  assert.match(r.cuerpo, /href="\/planear"/);
  for (const f of MODELO.fichas) assert.ok(r.cuerpo.includes(`href="/ficha/${huellaDeFicha(f)}"`), f.etiqueta);
});

test("§PUERTA-21 · SÓLO LECTURA: ningún método escribe, y lo que no es GET/POST se niega 405", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  for (const metodo of ["PUT", "DELETE", "PATCH"]) assert.equal(pedir(puerta, ctx, { metodo, cookie }).codigo, 405, metodo);
  assert.equal(pedir(puerta, ctx, { metodo: "POST", ruta: "/", cookie }).codigo, 404);
  // Por sintaxis: el módulo no importa nada que escriba, ni el ledger, ni el disco, ni la red.
  assert.deepEqual(auditarImports(FUENTE), { ok: true, violaciones: [] });
  const imports = [...FUENTE.matchAll(/^import [^;]*? from "([^"]+)";/gms)].map((m) => m[1]).sort();
  // `sesiones-telefono.mjs` es PURO (el juez); el disco del juez permanente llega por `ctx.juez`.
  // `gasto-telefono-pantalla.mjs` es la vista AGREGADA de «Tu gasto» (D-GASTO 2026-11-11): dibuja,
  // nunca escribe; su modelo llega por `ctx.leerGasto`, como el de pagos por `ctx.leerModelo`.
  assert.deepEqual(imports, ["./gasto-telefono-pantalla.mjs", "./origen-local.mjs", "./pagina-local.mjs", "./pagos-pantalla.mjs", "./sesiones-telefono.mjs", "./tablero-hogar-pantalla.mjs", "node:crypto"]);
});

test("§PUERTA-22 · un modelo ilegible no se dibuja «con lo que haya»: 500 nombrado, sin una cifra", () => {
  const puerta = crearPuerta(); const ctx = contexto({ leerModelo: () => ({ ok: false, motivo: "modelo-invalido" }) });
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { cookie });
  assert.equal(r.codigo, 500);
  assert.equal(r.motivo, "modelo-ilegible");
  assert.ok(!r.cuerpo.includes("$"));
});

test("§PUERTA-23 · el modelo se RELEE en cada petición con sesión (entre dos miradas pudo entrar un estado)", () => {
  const puerta = crearPuerta(); const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  pedir(puerta, ctx, { cookie }); pedir(puerta, ctx, { ruta: "/planear", cookie });
  assert.equal(ctx.lecturas, 2);
});

test("§PUERTA-23b · el `?nivel=` de «/» viaja a la lectura (mirar no escribe); las demás rutas no lo piden", () => {
  const puerta = crearPuerta();
  const vistos = [];
  const ctx = contexto({ leerModelo: (nivel = null) => { vistos.push(nivel); return { ok: true, modelo: MODELO }; } });
  const cookie = abrirSesion(puerta, ctx);
  pedir(puerta, ctx, { cookie, consulta: { nivel: "agresivo" } });
  pedir(puerta, ctx, { cookie });
  pedir(puerta, ctx, { cookie, ruta: "/pagos", consulta: { nivel: "agresivo" } });
  pedir(puerta, ctx, { cookie, ruta: "/planear", consulta: { nivel: "conservador" } });
  pedir(puerta, ctx, { cookie, consulta: { nivel: "" } });
  assert.deepEqual(vistos, ["agresivo", null, null, null, null]);
});

test("desde Planear y una ficha, Tarjetas lleva a la lista en /pagos y Tablero vuelve a la portada", () => {
  const puerta = crearPuerta();
  const ctx = contexto();
  const cookie = abrirSesion(puerta, ctx);
  const lista = pedir(puerta, ctx, { cookie, ruta: "/pagos" });
  assert.match(lista.cuerpo, /id="fichas"/);
  for (const ruta of ["/planear", `/ficha/${huellaDeFicha(MODELO.fichas[0])}`]) {
    const r = pedir(puerta, ctx, { cookie, ruta });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /<a href="\/pagos#fichas">Tarjetas<\/a>/);
    assert.match(r.cuerpo, /<a href="\/">← Tablero<\/a>/);
    assert.doesNotMatch(r.cuerpo, /href="\/#fichas"/);
  }
});

// ─── 5 · lo que la puerta declara ─────────────────────────────────────────────────────────

test("§PUERTA-24 · el reloj del MODO: 10 min de inactividad, techo de 60", () => {
  assert.equal(ESPERA_PAGOS, 600);
  assert.equal(TECHO_PAGOS, 3600);
});

test("§PUERTA-25 · la CSP de la puerta: la de siempre, y además no se deja enmarcar", () => {
  for (const d of ["default-src 'none'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"]) {
    assert.ok(CSP_PAGOS.includes(d), d);
  }
});

test("§PUERTA-26 · el formulario del código: por POST, nunca en la URL, y sin nada de afuera", () => {
  const h = paginaCodigo();
  assert.match(h, /<form class="codigo" method="post" action="\/codigo">/);
  assert.doesNotMatch(h, /method="get"/i);
  for (const p of [/<script/i, /<link/i, /\bsrc\s*=/i, /:\/\//, /url\(/i]) {
    assert.doesNotMatch(h, p);
    assert.doesNotMatch(CSS_PUERTA, p);
    assert.doesNotMatch(CSS_PAGOS, p);
  }
});

test("§PUERTA-27 · todo motivo de la puerta tiene glosa, y las rutas son las de §14-G (+ `/salir`, §14-J, + `/gasto`, D-GASTO, + `/pagos`, PR 6)", () => {
  for (const [k, v] of Object.entries(MOTIVOS_DE_PUERTA)) assert.ok(v.length > 10, k);
  assert.deepEqual({ ...RUTAS_PAGOS }, { inicio: "/", pagos: "/pagos", codigo: "/codigo", ficha: "/ficha/", planear: "/planear", gasto: "/gasto", salir: "/salir", apagar: "/apagar" });
  assert.equal(leerCookie(`a=1; ${COOKIE_SESION}=xyz; b=2`, COOKIE_SESION), "xyz");
  assert.equal(leerCookie(undefined, COOKIE_SESION), null);
});

// ─── 6 · el CABLEADO en el receptor (un CLI con un `createServer` dentro: se fija por SINTAXIS,
//         y los rechazos de arranque, EN VIVO — salen antes de escuchar) ─────────────────────

const RECEPTOR = readFileSync(join(HERE, "..", "onboarding-formulario.mjs"), "utf8");
const DESPACHO = RECEPTOR.slice(RECEPTOR.indexOf("function despacharPagos("), RECEPTOR.indexOf("// ═══ LA APP LOCAL: su portero"));

test("§RECEPTOR-1 · la puerta de pagos se despacha PRIMERO, antes de cualquier otra superficie", () => {
  const srv = RECEPTOR.slice(RECEPTOR.indexOf("const servidor = createServer("));
  // `MODO_PUERTA` = la de minutos o la permanente (§14-J): las dos despachan por la MISMA puerta.
  const pagos = srv.indexOf("if (MODO_PUERTA) {\n    despacharPagos(req, res, ruta);");
  assert.ok(pagos > 0 && pagos < srv.indexOf("if (MODO_APP_LOCAL) {"), "la rama de pagos tiene que ir antes que la de la app");
  assert.match(RECEPTOR, /const MODO_PUERTA = MODO_PAGOS \|\| MODO_TABLERO;/);
  assert.match(RECEPTOR, /manejarPagos\(\{/);
});

test("§RECEPTOR-2 · el reloj sólo se reinicia con SEÑAL DE VIDA (una petición con sesión)", () => {
  assert.ok(DESPACHO.length > 0);
  assert.equal((DESPACHO.match(/reiniciarReloj\(\)/g) || []).length, 1);
  assert.match(DESPACHO, /if \(r\.vida\) \{\s*\n\s*const cuando = reiniciarReloj\(\);/);
});

test("§RECEPTOR-3 · a la terminal no va ni una cabecera ni el cuerpo", () => {
  for (const l of DESPACHO.split("\n").filter((x) => /console\.(log|error)\(/.test(x))) {
    assert.doesNotMatch(l, /req\.headers|cabeceras|cuerpo|r\.cuerpo|codigo=/, l.trim());
  }
  assert.match(DESPACHO, /RUTAS_PAGOS\.ficha\}…/, "de una ficha sólo se dice que fue una ficha");
});

test("§RECEPTOR-4 · la CSP de la puerta viaja en TODA respuesta suya, y el apagado va DESPUÉS de responder", () => {
  assert.match(DESPACHO, /responder\(res, r\.codigo, r\.cuerpo, r\.tipo, \{ "content-security-policy": CSP_PAGOS, \.\.\.\(r\.cabeceras \|\| \{\}\) \}\);/);
  // La permanente (§14-J) no se apaga desde afuera aunque un juez lo pida: el guard va en la condición.
  assert.match(DESPACHO, /if \(r\.apagar && !MODO_TABLERO\) res\.on\("finish", \(\) => apagar\(/);
});

test("§RECEPTOR-5 · el modelo de pagos se cruza ANTES de escuchar, por el MISMO armado que `pagos.mjs`", () => {
  const gate = RECEPTOR.indexOf("if (MODO_PAGOS) {\n  const r = leerModeloDePagos();");
  assert.ok(gate > 0 && gate < RECEPTOR.indexOf("servidor.listen("));
  // El receptor lee por `leerTableroHogar`, que arma el modelo con el MISMO `leerModeloPagos` (y le
  // suma el tablero en la misma apertura del libro): dos superficies, un modelo.
  assert.match(RECEPTOR, /return leerTableroHogar\(\{/);
  assert.match(readFileSync(join(HERE, "tablero-hogar-disco.mjs"), "utf8"), /const leido = leerModeloPagos\(\{/);
  assert.match(readFileSync(join(HERE, "..", "pagos.mjs"), "utf8"), /const leido = leerModeloPagos\(\{/);
});

test("§RECEPTOR-6 · EN VIVO: los rechazos de arranque salen con exit 2, antes de abrir un puerto", () => {
  const correr = (...a) => spawnSync(process.execPath, [join(HERE, "..", "onboarding-formulario.mjs"), ...a], { encoding: "utf8" });
  const casos = [
    [["--pagos", "--html", "/tmp/x.html"], /pagos-a-archivo/],
    [["--pagos", "--huecos-app"], /superficie-retirada/],
    [["--pagos", "--tailnet-host", TN], /tailnet-a-medias/],
    [["--pagos", "--tailnet-usuario", CAP], /tailnet-a-medias/],
    [["--pagos", "--tailnet-host", "sin-punto", "--tailnet-usuario", CAP], /tailnet-mal-formada/],
    [["--pagos", "--espera", "601"], /--espera acepta segundos, de 30 a 600/],
    [["--etiqueta", "Sint", "--tailnet-host", TN], /bandera-de-pagos/],
  ];
  for (const [args, motivo] of casos) {
    const r = correr(...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, motivo, args.join(" "));
  }
});

test("§RECEPTOR-7 · los montos salen sólo si ESTA corrida se encendió con `--montos`, y el esquema es el MEDIDO", () => {
  assert.match(DESPACHO, /montos: args\.montos === true,/);
  assert.match(DESPACHO, /esquema: "http",/);
  assert.match(RECEPTOR, /const NOMBRES_TAILNET = TAILNET_HOST \? \[\{ esquema: "http", nombre: TAILNET_HOST, puerto \}\] : \[\];/);
});
