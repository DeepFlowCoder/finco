// aparatos.test — el emparejamiento por QR de punta a punta, con el hogar SINTÉTICO.
// Intención: «El QR lleva al formulario de entrada con el código ya puesto. Entrar sigue siendo un envío
// del formulario. El código sigue siendo de un solo uso y dos minutos» y «Revocar funciona por aparato»
// (FIC-38, pieza telefono-instalable). Los dos lados son los de verdad: la app de la Mac (`manejar`) y el
// receptor del hogar (`crearManejadorHogar`); sólo la puerta, la tailnet y el reloj son descartes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { crearQR } from "./qr.mjs";
import { RUTAS_DE_IDENTIDAD } from "./identidad-instalable.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { juzgarPagina, textoVisible } from "./lenguaje-claro.mjs";

const PAREJA = "pareja@ejemplo.invalid";
const PERSONAS = [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol: "lectura" }];
const CODIGO = "ABCDEFGH";

function hogar(t, { puerta = "encendida", tailnet = { nombre: NOMBRE_SINT, motivo: null }, host, instalar } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-aparatos-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  guardarPersonas(config.dir, PERSONAS);
  let ahora = new Date("2026-10-06T18:00:00Z");
  // `instalar` hace de `sh ops/hogar.sh instalar`: enciende la puerta y devuelve lo que el guion imprimiría.
  const llamadas = { instalar: 0 };
  const deps = { puerta: async () => ({ estado: puerta, programa: null, ...(puerta === "encendida" && host ? { host } : {}) }), nombreTailnet: async () => tailnet,
    ahora: () => ahora, sortear: () => CODIGO,
    instalar: async () => { llamadas.instalar++; const r = await (instalar ?? (async () => ({ codigo: 0, salida: "hogar: instalado\n", enciende: true })))(); if (r.enciende) puerta = "encendida"; return r; } };
  const mac = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx: { rutas: config.rutas, raiz, aparatos: deps } });
  const sinCookie = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const receptor = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora,
    quienEs: () => ({ id: "nodo-sint", login: PAREJA }) });
  const telefono = (metodo, ruta, { consulta, cuerpo, cabeceras = sinCookie } = {}) =>
    receptor({ metodo, ruta, consulta, cuerpo, remoto: "127.0.0.1", cabeceras });
  return { config, mac, telefono, sinCookie, llamadas, avanzar: (s) => { ahora = new Date(ahora.getTime() + s * 1000); } };
}

// Lee de vuelta el `<path>` del SVG (rectángulos `M x y h w v1 …`, con margen de 4) a una matriz de módulos.
function modulosDelSvg(html, n) {
  const m = Array.from({ length: n }, () => Array(n).fill(false));
  for (const [, x, y, w] of /aria-label="Código QR[^>]*>.*?<path d="([^"]*)"/s.exec(html)[1].matchAll(/M(\d+) (\d+)h(\d+)v1/g).map((r) => [r[0], +r[1] - 4, +r[2] - 4, +r[3]])) {
    for (let i = 0; i < w; i++) m[y][x + i] = true;
  }
  return m;
}
const pagina = async (r) => String((await r).cuerpo);

test("emparejar → QR → formulario con el código puesto → entrar → revocar, de punta a punta", async (t) => {
  const h = hogar(t);
  const abierta = await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  assert.equal(abierta.codigo, 200);
  const html = String(abierta.cuerpo);
  assert.ok(html.includes("ABCD-EFGH"), "el código tecleable se ve junto al QR");
  // La dirección esperada se escribe aparte y sus módulos se comparan con los que el SVG DIBUJA.
  const esperada = crearQR("http://" + NOMBRE_SINT + ":8094/entrar?codigo=abcdefgh").modulos;
  assert.deepEqual(modulosDelSvg(html, esperada.length), esperada, "el QR dibujado es el de esa dirección");

  // El teléfono abre la dirección del QR: ve el formulario con el código puesto, y NO entra por abrirla.
  const form = await h.telefono("GET", "/entrar", { consulta: { codigo: CODIGO.toLowerCase() } });
  assert.equal(form.codigo, 200);
  assert.ok(!form.cabeceras?.["set-cookie"], "un GET jamás abre sesión");
  assert.match(String(form.cuerpo), new RegExp(`name="codigo"[^>]*value="${CODIGO.toLowerCase()}"`));
  assert.equal(sesionesDeHogar(h.config.dir).length, 0);

  const entra = await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } });
  assert.equal(entra.codigo, 303);
  const cookie = entra.cabeceras["set-cookie"].split(";")[0];
  const conCookie = { ...h.sinCookie, cookie };
  assert.equal((await h.telefono("GET", RUTAS_DE_IDENTIDAD.manifiesto, { cabeceras: conCookie })).codigo, 200);

  // De un solo uso: el mismo código ya no abre otra sesión.
  const otra = await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } });
  assert.notEqual(otra.codigo, 303);

  const lista = await pagina(h.mac("GET", RUTAS.aparatos));
  assert.match(lista, /Pareja sintética/);
  assert.match(lista, /Activo/);
  const [{ id }] = sesionesDeHogar(h.config.dir, new Date("2026-10-06T18:00:00Z"));
  const revoca = await h.mac("POST", RUTAS.aparatosRevocar, { persona: "pareja", id });
  assert.equal(revoca.codigo, 200);
  assert.match(String(revoca.cuerpo), /Revocado/);
  assert.equal((await h.telefono("GET", RUTAS_DE_IDENTIDAD.manifiesto, { cabeceras: conCookie })).codigo, 403, "el aparato revocado ya no entra");
});

test("emparejar otra vez el MISMO navegador revoca su sesión vieja y «Aparatos» dice una fila por navegador", async (t) => {
  const h = hogar(t);
  const entrar = async (cabeceras) => {
    await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
    const r = await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() }, cabeceras });
    assert.equal(r.codigo, 303);
    return { ...h.sinCookie, cookie: r.cabeceras["set-cookie"].split(";")[0] };
  };
  const usa = async (cabeceras) => (await h.telefono("GET", RUTAS_DE_IDENTIDAD.manifiesto, { cabeceras })).codigo;
  const safari = await entrar(h.sinCookie);
  h.avanzar(600);
  const safariOtraVez = await entrar(safari);
  // Safari y la app de la pantalla de inicio del mismo iPhone guardan cookies aparte: la segunda entra sin la de Safari.
  const inicio = await entrar(h.sinCookie);
  assert.equal(await usa(safari), 403, "la cookie que el navegador cambió por la nueva ya no abre");
  assert.equal(await usa(safariOtraVez), 200);
  assert.equal(await usa(inicio), 200, "el otro navegador del mismo iPhone sigue dentro");
  assert.deepEqual(sesionesDeHogar(h.config.dir).map((s) => s.motivo), ["reemplazada", null, null]);
  const lista = await pagina(h.mac("GET", RUTAS.aparatos));
  assert.equal(lista.match(/<tr><td>Pareja sintética</g)?.length, 2, "una fila por navegador en uso, no una por emparejamiento");
  assert.doesNotMatch(lista, /Revocado/);

  // Un código errado con la cookie puesta no saca a nadie.
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  assert.notEqual((await h.telefono("POST", "/entrar", { cuerpo: { codigo: "malo" }, cabeceras: safariOtraVez })).codigo, 303);
  assert.equal(await usa(safariOtraVez), 200);
});

test("el código vence a los dos minutos y tres fallos cierran la ventana", async (t) => {
  const h = hogar(t);
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  h.avanzar(121);
  assert.notEqual((await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } })).codigo, 303);

  const g = hogar(t);
  await g.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  for (const mal of ["x1", "x2", "x3"]) assert.notEqual((await g.telefono("POST", "/entrar", { cuerpo: { codigo: mal } })).codigo, 303);
  assert.notEqual((await g.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } })).codigo, 303, "con la ventana cerrada ni el código bueno entra");
});

test("con la puerta apagada, «Aparatos» ofrece encenderla y los botones de emparejar ya no se deshabilitan", async (t) => {
  const h = hogar(t, { puerta: "apagada" });
  const html = await pagina(h.mac("GET", RUTAS.aparatos));
  assert.match(html, /Apagada/);
  assert.match(html, new RegExp(`action="${RUTAS.aparatosEncender}"[^>]*><button[^>]*>Encender la puerta</button>`));
  assert.doesNotMatch(html, /<button[^>]*disabled/, "con la puerta apagada ningún botón de emparejar queda muerto");
  assert.match(textoVisible(html), /Emparejar el atajo «Gasto» de Capitán sintético/);
  assert.equal(textoVisible(html).includes("sh ops/hogar.sh"), false, "el comando no sale fuera del bloque de mantenimiento");
  assert.deepEqual(juzgarPagina(html), []);
  assert.equal(h.llamadas.instalar, 0, "mirar la pantalla no enciende nada");
});

test("sin confirmar no corre nada: encender y emparejar con la puerta apagada piden la confirmación primero", async (t) => {
  for (const [ruta, cuerpo] of [[RUTAS.aparatosEncender, {}], [RUTAS.aparatosEmparejar, { persona: "pareja" }], [RUTAS.aparatosEmparejarAtajo, { persona: "titular" }]]) {
    const h = hogar(t, { puerta: "apagada" });
    const r = await h.mac("POST", ruta, cuerpo);
    assert.equal(r.codigo, 200, ruta);
    const html = String(r.cuerpo);
    assert.match(textoVisible(html), /¿Encender la puerta del hogar\?/, ruta);
    assert.match(html, /name="confirmar" value="1"/, ruta);
    assert.deepEqual(juzgarPagina(html), [], ruta);
    assert.equal(h.llamadas.instalar, 0, `${ruta}: sin confirmar no se llama a instalar`);
    assert.ok(!html.includes("ABCD-EFGH"), `${ruta}: sin confirmar no se abre ninguna ventana de código`);
    assert.equal(readdirSync(h.config.dir).some((f) => /enrol/i.test(f)), false, ruta);
  }
});

test("«Encender la puerta» confirmada corre instalar y la pantalla queda en «Encendida»", async (t) => {
  const h = hogar(t, { puerta: "apagada" });
  const r = await h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" });
  assert.equal(r.codigo, 200);
  assert.equal(h.llamadas.instalar, 1);
  assert.match(String(r.cuerpo), /Encendida: los teléfonos del hogar pueden entrar/);
  const otra = await h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" });
  assert.equal(h.llamadas.instalar, 1, "ya encendida no se vuelve a instalar");
  assert.equal(otra.codigo, 200);
});

test("dos «Encender la puerta» a la vez corren UN solo instalar: el segundo espera al primero", async (t) => {
  const h = hogar(t, { puerta: "apagada", instalar: async () => { await new Promise((r) => setTimeout(r, 60)); return { codigo: 0, salida: "hogar: instalado\n", enciende: true }; } });
  const [a, b, c] = await Promise.all([h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" }), h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" }),
    h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja", confirmar: "1" })]);
  assert.equal(h.llamadas.instalar, 1);
  for (const r of [a, b, c]) assert.equal(r.codigo, 200);
  assert.match(String(b.cuerpo), /Encendida/);
  assert.ok(String(c.cuerpo).includes("ABCD-EFGH"), "el emparejar que llegó en medio sigue al código");
});

test("emparejar con la puerta apagada y confirmado la enciende y sigue al código con su QR, para el aparato y para el atajo", async (t) => {
  for (const [ruta, persona, entrada] of [[RUTAS.aparatosEmparejar, "pareja", "/entrar"], [RUTAS.aparatosEmparejarAtajo, "titular", RUTAS.atajoEmparejar]]) {
    const h = hogar(t, { puerta: "apagada" });
    const r = await h.mac("POST", ruta, { persona, confirmar: "1" });
    assert.equal(r.codigo, 200, ruta);
    const html = String(r.cuerpo);
    assert.equal(h.llamadas.instalar, 1, ruta);
    assert.ok(html.includes("ABCD-EFGH"), ruta);
    const esperada = crearQR(`http://${NOMBRE_SINT}:8094${entrada}?codigo=abcdefgh`).modulos;
    assert.deepEqual(modulosDelSvg(html, esperada.length), esperada, `${ruta}: el QR es el de la dirección de la puerta`);
  }
});

test("con la puerta encendida el nombre de la Mac sale de su receptor: hay QR aunque Tailscale no conteste, y no se pide reinstalar el icono", async (t) => {
  const h = hogar(t, { host: NOMBRE_SINT, tailnet: { nombre: null, motivo: "sin-programa" } });
  for (const [ruta, persona] of [[RUTAS.aparatosEmparejar, "pareja"], [RUTAS.aparatosEmparejarAtajo, "titular"]]) {
    const html = await pagina(h.mac("POST", ruta, { persona }));
    assert.match(html, /aria-label="Código QR/, ruta);
    assert.doesNotMatch(textoVisible(html, { conMantenimiento: true }), /instalar-icono|reinstalar|volver a instalar el icono/, ruta);
  }
});

test("«Copiar enlace» del atajo lleva la MISMA dirección del QR, sin JavaScript, y la deja escrita", async (t) => {
  const h = hogar(t, { host: NOMBRE_SINT });
  const html = await pagina(h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "titular" }));
  const direccion = `http://${NOMBRE_SINT}:8094${RUTAS.atajoEmparejar}?codigo=abcdefgh`;
  const href = /<a class="ap-copiar" href="(finco-ventana:copiar\?u=[^"]+)">Copiar enlace<\/a>/.exec(html)?.[1];
  assert.ok(href, "hay un «Copiar enlace»");
  assert.equal(new URL(href).searchParams.get("u"), direccion);
  assert.ok(html.includes(`<code>${direccion}</code>`), "en un navegador la dirección queda escrita para copiarla a mano");
  assert.doesNotMatch(html, /<script|onclick/i);
  const navegador = await pagina(h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" }));
  assert.doesNotMatch(navegador, /Copiar enlace/, "el enlace del atajo no sale en el emparejamiento de un navegador");
});

test("Tailscale caído: encender no corre instalar y dice qué hacer; cada negativa de instalar sale en palabras", async (t) => {
  const caido = hogar(t, { puerta: "apagada", tailnet: { nombre: null, motivo: "sin-nombre" } });
  const r = await caido.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" });
  assert.equal(r.codigo, 409);
  assert.match(textoVisible(String(r.cuerpo)), /Tailscale no está conectado en esta Mac: ábrelo y conéctalo/);
  assert.equal(caido.llamadas.instalar, 0);
  const emparejando = await caido.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja", confirmar: "1" });
  assert.equal(caido.llamadas.instalar, 0);
  assert.equal(emparejando.codigo, 409);

  for (const [salida, dice] of [
    ["hogar: el puerto 8094 lo ocupa Dropbox (proceso 41); no se instala ni se cierra por ti\n", /otro programa ocupa el puerto de la puerta.*\(Dropbox\)/],
    ["hogar: la versión instalada no está aprobada o esta carpeta cambió; no se instala\n", /no es una versión aprobada de finco/],
    ["hogar: Serve ya tiene una regla ajena a finco (u otro puerto o con Funnel); no se pisa y no se instala\n", /Tailscale ya publica otra cosa en ese puerto \(o con Funnel\): finco no la pisa/],
    ["hogar: no arrancó; revisa el registro\n", /la puerta no arrancó/],
  ]) {
    const h = hogar(t, { puerta: "apagada", instalar: async () => ({ codigo: 1, salida }) });
    const x = await h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" });
    assert.equal(x.codigo, 409, salida);
    assert.match(textoVisible(String(x.cuerpo)), dice, salida);
    assert.deepEqual(juzgarPagina(String(x.cuerpo)), [], salida);
    assert.match(textoVisible(String(x.cuerpo)), /Apagada/, "la puerta sigue apagada y la pantalla lo dice");
  }
});

test("without a QR the screen says why: without Tailscale's program, check it is installed (the icon step only for a development icon, folded); without the name, check Tailscale", async (t) => {
  const sinPrograma = hogar(t, { tailnet: { nombre: null, motivo: "sin-programa" } });
  for (const ruta of [RUTAS.aparatosEmparejar, RUTAS.aparatosEmparejarAtajo]) {
    const html = await pagina(sinPrograma.mac("POST", ruta, { persona: "titular" }));
    assert.ok(html.includes("ABCD-EFGH"), `${ruta}: el código tecleable sigue a la vista`);
    assert.doesNotMatch(html, /aria-label="Código QR/, ruta);
    assert.match(textoVisible(html), /finco no encuentra el programa de Tailscale, así que no hay código QR\. Revisa que Tailscale siga instalado en esta Mac\./, ruta);
    assert.doesNotMatch(textoVisible(html), /icono|instalar-icono/, `${ruta}: FIC-228, the .dmg app has no icon to reinstall`);
    assert.doesNotMatch(textoVisible(html, { conMantenimiento: true }), /instalar-icono/, `${ruta}: the icon command is retired with the folder of use`);
    assert.deepEqual(juzgarPagina(html), [], ruta);
  }
  const sinNombre = hogar(t, { tailnet: { nombre: null, motivo: "sin-nombre" } });
  for (const ruta of [RUTAS.aparatosEmparejar, RUTAS.aparatosEmparejarAtajo]) {
    const html = await pagina(sinNombre.mac("POST", ruta, { persona: "titular" }));
    assert.match(textoVisible(html), /No encontré el nombre de esta Mac en Tailscale, así que no hay código QR\. Revisa que Tailscale esté abierto y conectado\./, ruta);
    assert.ok(!textoVisible(html, { conMantenimiento: true }).includes("instalar-icono"), `${ruta}: reinstalar el icono no arregla un nombre que Tailscale no da`);
    assert.deepEqual(juzgarPagina(html), [], ruta);
  }
});

// FIC-228: on the app installed from the .dmg the notice asked to reinstall an icon that installation does not have.
test("FIC-228: turning the door on without Tailscale's program says to install Tailscale, runs nothing, and names no icon", async (t) => {
  const h = hogar(t, { puerta: "apagada", tailnet: { nombre: null, motivo: "sin-programa" } });
  const r = await h.mac("POST", RUTAS.aparatosEncender, { confirmar: "1" });
  assert.equal(r.codigo, 409);
  const html = String(r.cuerpo);
  assert.match(textoVisible(html), /finco no encuentra el programa de Tailscale en esta Mac: instálalo desde tailscale\.com, ábrelo y conéctalo/);
  assert.doesNotMatch(textoVisible(html, { conMantenimiento: true }), /icono/);
  assert.equal(h.llamadas.instalar, 0);
  assert.deepEqual(juzgarPagina(html), []);
});

test("el teléfono no alcanza «Aparatos» ni su emparejamiento, ni sin sesión ni con ella", async (t) => {
  const h = hogar(t);
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  const entra = await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } });
  const conCookie = { ...h.sinCookie, cookie: entra.cabeceras["set-cookie"].split(";")[0] };
  for (const [m, ruta] of [["GET", RUTAS.aparatos], ["POST", RUTAS.aparatosEmparejar], ["POST", RUTAS.aparatosEncender], ["POST", RUTAS.aparatosRevocar]]) {
    assert.equal((await h.telefono(m, ruta, { cabeceras: conCookie, cuerpo: { persona: "pareja" } })).codigo, 403, `${m} ${ruta}`);
  }
});

test("la identidad se sirve del mismo origen: etiquetas en la cabeza, manifiesto e iconos PNG", async (t) => {
  const h = hogar(t);
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  const entra = await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } });
  const cabeceras = { ...h.sinCookie, cookie: entra.cabeceras["set-cookie"].split(";")[0] };
  const m = await h.telefono("GET", RUTAS_DE_IDENTIDAD.manifiesto, { cabeceras });
  const man = JSON.parse(m.cuerpo);
  assert.equal(man.display, "standalone");
  assert.equal(man.start_url, RUTAS.tarjetas, "the installed app opens on «Tus tarjetas»");
  for (const i of man.icons) {
    const r = await h.telefono("GET", i.src, { cabeceras });
    assert.equal(r.codigo, 200, i.src);
    assert.deepEqual([...Buffer.from(r.cuerpo).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${i.src} es PNG`);
  }
  const tablero = String((await h.telefono("GET", RUTAS.tablero, { cabeceras })).cuerpo);
  const cabeza = tablero.slice(0, tablero.indexOf("</head>"));
  assert.match(cabeza, /viewport-fit=cover/);
  assert.match(cabeza, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(cabeza, /<link rel="apple-touch-icon" href="\/icono-180\.png"/);
  assert.match(cabeza, /name="theme-color"[^>]*prefers-color-scheme: dark/);
});

test("las páginas del teléfono no nombran comandos de terminal", async (t) => {
  const h = hogar(t);
  const r = await h.telefono("GET", "/entrar");
  assert.equal(r.codigo, 200);
  assert.doesNotMatch(String(r.cuerpo), /ops\/hogar|\bsh |terminal|<code>/i);
});

test("si la ventana no se puede abrir por otro motivo, la pantalla lo dice con su propio mensaje", async (t) => {
  const h = hogar(t);
  // La carpeta de la persona abierta a su grupo hace que `abrirEnrolamiento` lance `hogar-directorio-inseguro`:
  // un error CON motivo que la pantalla no nombra, y debe decirse como «ventana-no-abierta».
  const dirPersona = join(h.config.dir, "pareja");
  mkdirSync(dirPersona, { recursive: true });
  chmodSync(dirPersona, 0o750);
  const r = await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  assert.equal(r.codigo, 409);
  assert.match(String(r.cuerpo), /no se pudo abrir la ventana/i);
});
