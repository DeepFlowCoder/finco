// tanda: lenta
// «Ocultar montos» of the Mac window's top bar. Intent: the captain's ask (FINC-48 part privacidad-visible) — one control in the
// top bar, held until turned off and never in an address — as narrowed by the captain's choice of the small step: the board is the
// phones' board without amounts, and every other page shows «Los montos están ocultos» with «Mostrar montos» and «Ir al tablero»;
// nothing is paid, corrected or searched while hidden. The Mac's mode never changes a phone.
// SYNTHETIC: the invented household of tests/fixtures/tablero-hogar in a temporary folder; nothing of data/ is read or written.
import { removePrivateLog } from "../../tests/herramientas/registro-de-escritura-propio.mjs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar, RUTAS_HTTP_APP } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { montosOcultos, fijarMontosOcultos } from "./acciones/montos.mjs";

after(removePrivateLog);

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// Every format the app prints an amount in: a dollar sign before a digit, thousands with commas, or cents.
const MONTO = /[$]\s?\d|\d{1,3}(?:,\d{3})+|\d\.\d{2}(?!\d)/;
// The scan reads what the person can read or follow: the markup, not the style sheet (`1.15`, `.8125rem`).
const legible = (html) => html.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, "");
const conMonto = (html) => MONTO.test(legible(html));
const acciones = (html) => [...legible(html).matchAll(/<form\b[^>]*\baction="([^"]+)"/g)].map((m) => m[1]);
const AVISO = /data-montos-ocultos/;

async function conHogar(fn) {
  const dir = mkdtempSync(join(tmpdir(), "ocultar-montos-"));
  try {
    await sembrarHogar(join(dir, "l.sqlite"), { raiz: RAIZ, variante: "completo" });
    const ctx = { rutas: { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), ocultarMontos: join(dir, "data", "ocultar-montos") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {} };
    const pedir = (metodo, ruta, { consulta = {}, cuerpo = {}, ctx: extra = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx: { ...ctx, ...extra } });
    await fn({ dir, ctx, pedir, fijar: (ocultar, volver = RUTAS.tablero) => pedir("POST", RUTAS.montos, { cuerpo: { ocultar, volver } }) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Every file of the household with its digest, except the mode's own marker: what «nothing was written» compares. */
function foto(dir) {
  const out = {};
  const visitar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) visitar(p);
      else if (e.name !== "ocultar-montos") out[relative(dir, p)] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  visitar(dir);
  return out;
}

const ICONOS = [RUTAS.manifiesto, RUTAS.icono32, RUTAS.icono180, RUTAS.icono192, RUTAS.icono512];

test("the board: with the mode off it prints amounts and offers «Ocultar montos»; on, it is the phones' board without amounts and says «Mostrar montos»", async () => {
  await conHogar(async ({ fijar, pedir }) => {
    const visible = await pedir("GET", RUTAS.tablero);
    assert.equal(visible.codigo, 200);
    assert.ok(conMonto(visible.cuerpo), "the visible board prints amounts, so the scan below can fail");
    assert.match(visible.cuerpo, /<form class="montos" method="post" action="\/montos"><input type="hidden" name="ocultar" value="1">[^]*?<span>Ocultar montos<\/span><\/button>/);
    const r = await fijar("1");
    assert.equal(r.codigo, 303);
    assert.equal(r.cabeceras.location, RUTAS.tablero);
    const oculto = await pedir("GET", RUTAS.tablero);
    assert.equal(oculto.codigo, 200, JSON.stringify(oculto.errores));
    assert.equal(conMonto(oculto.cuerpo), false, "the hidden board prints no amount");
    assert.match(oculto.cuerpo, /data-tablero="compacto"/, "the phones' board");
    assert.match(oculto.cuerpo, /·····/, "an amount's place shows the mask");
    assert.doesNotMatch(legible(oculto.cuerpo), /<figure class="grafica">|<svg\b[^>]*role="img"/, "no chart: its shape is a figure too");
    assert.deepEqual([...new Set(acciones(oculto.cuerpo))].sort(), [RUTAS.apagar, RUTAS.montos].sort(), "no form that would run while hidden");
    assert.match(oculto.cuerpo, /<input type="hidden" name="ocultar" value="0">[^]*?<button[^>]* data-oculto[^>]*>[^]*?<span>Mostrar montos<\/span><\/button>/);
  });
});

test("every other page of the window answers the notice while hidden, with «Mostrar montos» back to it and «Ir al tablero», and carries no amount", async () => {
  await conHogar(async ({ fijar, pedir }) => {
    assert.ok(conMonto((await pedir("GET", RUTAS.pagos)).cuerpo), "with the mode off a page prints amounts, so the scan below can fail");
    assert.doesNotMatch((await pedir("GET", RUTAS.pagos)).cuerpo, AVISO);
    await fijar("1");
    const paginas = RUTAS_HTTP_APP.filter((k) => k.startsWith("GET ")).map((k) => k.slice(4)).filter((r) => r !== RUTAS.tablero && !ICONOS.includes(r));
    assert.ok(paginas.includes(RUTAS.pagos) && paginas.includes(RUTAS.registro) && paginas.includes(RUTAS.recorte), "the list comes from the dispatcher's own table");
    for (const ruta of paginas) {
      const r = await pedir("GET", ruta, { consulta: { q: "1" } });
      if (r.codigo === 303) { // a retired address only points to its replacement, which answers the notice itself
        assert.match(r.cabeceras.location, /^\/[a-z]/, ruta);
        assert.equal(conMonto(r.cuerpo), false, ruta);
        continue;
      }
      assert.equal(r.codigo, 200, ruta);
      assert.match(r.tipo, /^text\/html/, `${ruta} answers a page, never its own content (a statement clip, a CSV)`);
      assert.match(r.cuerpo, AVISO, ruta);
      assert.match(r.cuerpo, /<h1>Los montos están ocultos<\/h1>/, ruta);
      assert.equal(conMonto(r.cuerpo), false, `${ruta} carries an amount`);
      const aviso = /<section[^>]*data-montos-ocultos>[^]*?<\/section>/.exec(r.cuerpo)[0];
      assert.ok(aviso.includes(`<input type="hidden" name="volver" value="${ruta}?q=1">`), `${ruta}: the notice's «Mostrar montos» returns to it with its query`);
      assert.match(aviso, /<button[^>]*>Mostrar montos<\/button>/, ruta);
      assert.match(aviso, new RegExp(`<a class="k-action" href="${RUTAS.tablero}">Ir al tablero</a>`), ruta);
    }
  });
});

test("a form sent while hidden is not carried out and writes nothing; the same payment saves once the amounts are shown", async () => {
  await conHogar(async ({ dir, fijar, pedir }) => {
    // Simulating writes nothing and gives the confirmation with its token, as the person would see it with the amounts shown.
    const pagos = (await pedir("GET", RUTAS.pagos)).cuerpo;
    const form = new RegExp(`<form[^>]*action="${RUTAS.pagosSimular}"[^>]*>([\\s\\S]*?)</form>`).exec(pagos)[1];
    const campos = (html) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
    const sim = await pedir("POST", RUTAS.pagosSimular, { cuerpo: { ...campos(form), tipo: /name="tipo" value="([^"]+)"/.exec(form)[1], fecha: HOY } });
    assert.equal(sim.codigo, 200);
    const guardar = campos(new RegExp(`<form[^>]*action="${RUTAS.pagosGuardar}"[^>]*>([\\s\\S]*?)</form>`).exec(sim.cuerpo)[1]);
    assert.ok(guardar.token, "the confirmation carries its token");
    const antes = foto(dir);
    await fijar("1");
    const r = await pedir("POST", RUTAS.pagosGuardar, { cuerpo: guardar });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, AVISO);
    assert.match(r.cuerpo, /No hice lo que pediste y no guardé nada/);
    assert.ok(/<section[^>]*data-montos-ocultos>[^]*?<\/section>/.exec(r.cuerpo)[0].includes(`<input type="hidden" name="volver" value="${RUTAS.tablero}">`));
    assert.deepEqual(foto(dir), antes, "nothing of the household changed");
    for (const clave of RUTAS_HTTP_APP.filter((k) => k.startsWith("POST ") && ![`POST ${RUTAS.montos}`, `POST ${RUTAS.apagar}`].includes(k))) {
      const x = await pedir("POST", clave.slice(5), { cuerpo: guardar });
      assert.equal(x.codigo, 409, clave);
      assert.match(x.cuerpo, AVISO, clave);
    }
    assert.deepEqual(foto(dir), antes, "no form of the window wrote while hidden");
    await fijar("0");
    const hecho = await pedir("POST", RUTAS.pagosGuardar, { cuerpo: guardar });
    assert.ok(hecho.codigo < 400, `the same payment saves with the amounts shown (${hecho.codigo})`);
    assert.notDeepEqual(foto(dir), antes, "the payment the hidden window refused is a real write");
  });
});

test("«apagar la app» and the app's icons still answer while hidden", async () => {
  await conHogar(async ({ fijar, pedir }) => {
    await fijar("1");
    for (const ruta of ICONOS) {
      const r = await pedir("GET", ruta);
      assert.equal(r.codigo, 200, ruta);
      assert.match(r.tipo, /^(image\/png|application\/manifest\+json)/, ruta);
    }
    let motivo = null;
    const r = await pedir("POST", RUTAS.apagar, { ctx: { apagar(m) { motivo = m; } } });
    assert.equal(r.codigo, 200);
    r.despues();
    assert.equal(motivo, "botón de la pantalla", "the shutdown ran");
  });
});

test("the mode holds across requests and a fresh Node process until turned off, lives in a private file and never rides an address", async () => {
  await conHogar(async ({ dir, ctx, fijar, pedir }) => {
    await fijar("1", `${RUTAS.pagos}?x=1`);
    const archivo = join(dir, "data", "ocultar-montos");
    assert.equal(statSync(archivo).mode & 0o777, 0o600);
    assert.equal(statSync(join(dir, "data")).mode & 0o777, 0o700);
    // A GET carrying a flag changes nothing, in either direction.
    await pedir("GET", RUTAS.tablero, { consulta: { ocultar: "0", montos: "1", ocultarMontos: "0" } });
    assert.ok(existsSync(archivo));
    const fresco = spawnSync(process.execPath, ["--input-type=module", "-e", `import { manejar } from './scripts/lib/app-local/app.mjs';
      const page = await manejar({ metodo: 'GET', ruta: '/tablero', ctx: JSON.parse(process.argv[1]) });
      process.exitCode = page.codigo === 200 && page.cuerpo.includes('<span>Mostrar montos</span>') ? 0 : 1;`, JSON.stringify(ctx)], { cwd: RAIZ });
    assert.equal(fresco.status, 0, "a new Node process over the same files starts hidden");
    for (const ruta of [RUTAS.tablero, RUTAS.pagos]) {
      const html = (await pedir("GET", ruta)).cuerpo;
      const destinos = [...html.matchAll(/(?:href|action)="([^"]*)"/g)].map((m) => m[1]);
      assert.ok(destinos.length > 0);
      for (const d of destinos) assert.doesNotMatch(d, /ocultar|montos=/i, `${ruta}: ${d}`);
    }
    const vuelta = await fijar("0", `${RUTAS.pagos}?x=1`);
    assert.equal(vuelta.cabeceras.location, `${RUTAS.pagos}?x=1`, "«Mostrar montos» opens the page where it was pressed");
    assert.equal(existsSync(archivo), false);
    assert.ok(conMonto((await pedir("GET", RUTAS.tablero)).cuerpo));
    assert.equal((await pedir("GET", RUTAS.montos)).codigo, 405, "the mode changes only by its form");
  });
});

test("the control sends the person back only to a page of this app, never to another site", async () => {
  await conHogar(async ({ fijar }) => {
    for (const volver of ["https://ejemplo.invalid/", "//ejemplo.invalid", "/no-existe", "/\\ejemplo.invalid"]) {
      assert.equal((await fijar("1", volver)).cabeceras.location, RUTAS.tablero, volver);
    }
    assert.equal((await fijar("quizá")).codigo, 400);
  });
});

test("a phone (via hogar) and a window with no place to keep the mode are outside it: no control, and their pages are unchanged", async () => {
  await conHogar(async ({ ctx, fijar, pedir }) => {
    const tel = { via: "hogar", quien: "titular" };
    const antes = await pedir("GET", RUTAS.tablero, { ctx: tel });
    const sinLugar = { rutas: { ...ctx.rutas, ocultarMontos: undefined } };
    const antesSinLugar = await pedir("GET", RUTAS.pagos, { ctx: sinLugar });
    await fijar("1");
    const despues = await pedir("GET", RUTAS.tablero, { ctx: tel });
    assert.equal(despues.cuerpo, antes.cuerpo, "the same phone page, byte for byte, with the Mac's mode on or off");
    assert.doesNotMatch(legible(despues.cuerpo), /Mostrar montos|Ocultar montos/);
    assert.equal((await pedir("POST", RUTAS.montos, { cuerpo: { ocultar: "0" }, ctx: tel })).codigo, 409, "a phone cannot change the Mac's mode");
    assert.ok(montosOcultos(ctx), "and it stayed hidden");
    const ventana = await pedir("GET", RUTAS.pagos, { ctx: sinLugar });
    assert.equal(ventana.cuerpo, antesSinLugar.cuerpo);
    assert.doesNotMatch(legible(ventana.cuerpo), /Mostrar montos|Ocultar montos/);
    assert.match((await pedir("POST", RUTAS.montos, { cuerpo: { ocultar: "1" }, ctx: sinLugar })).cuerpo, /no tiene dónde guardar/);
  });
});

test("the preference is kept without following links, and a place it cannot read counts as hidden, not as shown", () => {
  const dir = mkdtempSync(join(tmpdir(), "ocultar-montos-pref-"));
  try {
    const ruta = join(dir, "data", "ocultar-montos");
    const ctx = { rutas: { ocultarMontos: ruta } };
    assert.equal(montosOcultos(ctx), false, "no file: shown");
    assert.equal(fijarMontosOcultos(ctx, true), true);
    assert.equal(montosOcultos(ctx), true);
    writeFileSync(ruta, "marca previa\n");
    fijarMontosOcultos(ctx, true);
    assert.equal(readFileSync(ruta, "utf8"), "marca previa\n", "turning it on again leaves the marker that is there");
    assert.equal(fijarMontosOcultos(ctx, false), true);
    assert.equal(montosOcultos(ctx), false);
    // A link left at the path: the mode reads as on and turning it on never writes through the link.
    const ajeno = join(dir, "ajeno.txt");
    writeFileSync(ajeno, "no tocar");
    symlinkSync(ajeno, ruta);
    assert.equal(montosOcultos(ctx), true);
    fijarMontosOcultos(ctx, true);
    assert.equal(readFileSync(ajeno, "utf8"), "no tocar");
    fijarMontosOcultos(ctx, false);
    assert.equal(montosOcultos(ctx), false);
    assert.equal(readFileSync(ajeno, "utf8"), "no tocar", "turning it off removes the link, not its target");
    // The parent is a file, so the lookup fails with something other than «not there»: the amounts stay hidden and nothing is reported as saved.
    writeFileSync(join(dir, "archivo"), "x");
    const ilegible = { rutas: { ocultarMontos: join(dir, "archivo", "ocultar-montos") } };
    assert.equal(montosOcultos(ilegible), true);
    assert.equal(fijarMontosOcultos(ilegible, false), false);
    assert.equal(montosOcultos({ via: "hogar", rutas: { ocultarMontos: ruta } }), false, "a phone never reads the Mac's mode");
    assert.equal(fijarMontosOcultos({}, true), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
