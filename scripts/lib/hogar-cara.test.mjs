// P3 · «Su cara» (SPEC-app-local§hogar H13). Personas inventadas, hogar sintético, sin red ni
// Tailscale: el manejador de --hogar con el despacho REAL de la app y un whois falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { notasParaPersonas, componerNovedades } from "./novedades.mjs";
import { novedades } from "./acciones/novedades.mjs";
import { manejar } from "./app-local/app.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { sembrarHogar } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PAREJA = "pareja@ejemplo.invalid";
const NOMBRE_PAREJA = "Pareja <sintética> & cía";
const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: NOMBRE_PAREJA, rol }];
const juez = (login, lista) => (m, r, c) => ({ ok: juzgarPermisoHogar({ login, metodo: m, ruta: r, cuerpo: c }, lista).ok, clase: claseDeRuta(m, r, c) });

// Las pantallas que se barren: todo GET de lectura con página, más abrir una ficha (la baja mixta).
const PANTALLAS = [
  ...[RUTAS.portada, RUTAS.tablero, RUTAS.gasto, RUTAS.presupuesto, RUTAS.escenario, RUTAS.registro, RUTAS.pagos,
    RUTAS.estados, RUTAS.historial, RUTAS.ordenarCompras, RUTAS.novedades, RUTAS.semana, RUTAS.grupos,
    RUTAS.etiquetas, RUTAS.propuestas, RUTAS.vivienda, RUTAS.reglas, RUTAS.aplicar, RUTAS.asesorPropuestas].map((ruta) => ({ metodo: "GET", ruta })),
  { metodo: "GET", ruta: RUTAS.anotar, consulta: { via: "csv" } },
  { metodo: "POST", ruta: RUTAS.registroFicha, cuerpo: { entidad: "tarjeta", etiqueta: "Alfa sint", modo: "editar" } },
];

async function hogar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-cara-"));
  t.after(() => { rmSync(raiz, { recursive: true, force: true }); assert.equal(existsSync(raiz), false); });
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT, bitacora: join(raiz, "asesor") });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ });
  const ahora = new Date("2026-10-06T18:00:00Z");
  let login = PAREJA;
  const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login }) });
  const cookies = {};
  const cabeceras = () => ({ host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": login,
    "x-forwarded-for": "100.64.0.2", cookie: cookies[login] });
  const pedir = (p) => manejador({ consulta: {}, cuerpo: {}, remoto: "127.0.0.1", ...p, cabeceras: cabeceras() });
  const como = async (quien, rol) => {
    guardarPersonas(config.dir, personas(rol));
    login = quien === "pareja" ? PAREJA : CUENTA_SINT;
    if (!cookies[login]) {
      abrirEnrolamiento(config.dir, quien, "CODIGO-SINT", ahora);
      const r = await pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINT" } });
      assert.equal(r.codigo, 303);
      cookies[login] = r.cabeceras["set-cookie"].split(";")[0];
    }
    return { login, lista: personas(rol) };
  };
  return { config, pedir, como, hoy: hoyLocal(ahora) };
}

const formas = (html) => [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => f);
const accion = (f) => /^<form(?: class="[^"]*")? method="(post|get)" action="([^"]+)"(?: enctype="multipart\/form-data")?>/.exec(f);
const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
const radios = (f) => [...f.matchAll(/<input\b[^>]*type="radio" name="([^"]*)" value="([^"]*)"/g)].map((m) => ({ [m[1]]: m[2] }));
const enlaces = (html) => [...html.matchAll(/<a\b[^>]*\shref="(\/[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&").split(/[?#]/)[0]);

test("H13: cada pantalla se compone con quien mira y lo visible ES lo que el servidor permite", async (t) => {
  const h = await hogar(t);
  for (const [quien, rol] of [["pareja", "lectura"], ["pareja", "escritura"], ["titular", "escritura"]]) {
    const { login, lista } = await h.como(quien, rol);
    const permite = juez(login, lista);
    for (const [metodo, ruta] of [['GET', RUTAS.cfo], ['POST', RUTAS.cfoModel]]) {
      assert.equal((await h.pedir({ metodo, ruta })).codigo, 403, `the household entrance never serves ${ruta}`);
    }
    // FC-Entry 115: the ask route is for whoever administers; the read and write roles of the same door are refused.
    if (quien === "pareja") assert.equal((await h.pedir({ metodo: 'POST', ruta: RUTAS.semanaPreguntar })).codigo, 403, `${rol} never asks the CFO`);
    for (const p of PANTALLAS) {
      const r = await h.pedir(p);
      assert.equal(r.codigo, 200, `${quien}/${rol} ${p.ruta}`);
      const html = r.cuerpo;
      // La cabeza común y la cara: identidad escapada, novedades y salir (H13).
      assert.match(html, /<div class="cabeza">/);
      const nombre = quien === "pareja" ? "Pareja &lt;sintética&gt; &amp; cía" : "Capitán sintético";
      assert.ok(html.includes(`Estás como: <b>${nombre}</b>`), `${p.ruta}: sin identidad`);
      assert.ok(!html.includes(NOMBRE_PAREJA), "el nombre jamás va sin escapar");
      assert.ok(!html.includes(PAREJA) && !html.includes(CUENTA_SINT), "ningún login en la página");
      assert.match(html, /<a href="\/novedades">Novedades<\/a>/);
      assert.match(html, /<form method="post" action="\/salir"><button class="otra" type="submit">Salir<\/button><\/form>/);
      // Visible ⇒ permitido: cada formulario (con cada opción de radio) y cada enlace propio.
      for (const f of formas(html)) {
        const m = accion(f);
        assert.ok(m, `${p.ruta}: formulario sin la forma exacta`);
        const variantes = radios(f).length ? radios(f) : [{}];
        for (const v of variantes) assert.ok(permite(m[1].toUpperCase(), m[2], { ...ocultos(f), ...v }).ok, `${quien}/${rol} ${p.ruta}: se ve ${m[2]}`);
      }
      for (const href of enlaces(html)) assert.ok(permite("GET", href, {}).ok, `${quien}/${rol} ${p.ruta}: enlace ${href}`);
      if (quien === "pareja") assert.ok(!html.includes(`action="${RUTAS.apagar}"`), "la pareja no ve apagar");
      if (rol === "lectura") {
        assert.match(html, /<p class="cara-aviso" role="note">Estás en modo lectura/);
        assert.ok(!formas(html).some((f) => /\/(simular|guardar|aplicar)"/.test(accion(f)[2]) && accion(f)[2] !== "/salir"), `${p.ruta}: lectura ve un acto`);
      }
    }
  }
});

test("H13: lo permitido se conserva; la baja mixta quita sólo «quitar» y el capitán ve apagar", async (t) => {
  const h = await hogar(t);
  await h.como("pareja", "escritura");
  const ficha = (await h.pedir(PANTALLAS.at(-1))).cuerpo;
  assert.match(ficha, /name="accion" value="retirar"/);
  assert.doesNotMatch(ficha, /value="quitar"/);
  assert.match(ficha, /<p class="cara-aviso" role="note">Aquí no aparecen los botones de lo que sólo hace el capitán/);
  // PP8: el editor avanzado ya no repite la lista de pendientes, en ninguna cara.
  const fichaApp = (await manejar({ ...PANTALLAS.at(-1), consulta: {}, ctx: { rutas: h.config.rutas, raiz: h.config.raiz } })).cuerpo;
  for (const html of [ficha, fichaApp]) {
    assert.doesNotMatch(html, /Pendientes de esta ficha|data-tarea=/);
    assert.match(html, /Ver todos los datos/);
  }
  // 0399: el responsable sólo se dice cuando hay uno asignado (I1 lo deja vacío).
  assert.doesNotMatch(ficha, /Responsable por asignar/);
  const pagos = (await h.pedir({ metodo: "GET", ruta: RUTAS.pagos })).cuerpo;
  assert.ok(pagos.includes(`action="${RUTAS.pagosSimular}"`), "la pareja con escritura marca «ya lo pagué»");
  await h.como("titular", "escritura");
  const tablero = (await h.pedir({ metodo: "GET", ruta: RUTAS.tablero })).cuerpo;
  assert.ok(tablero.includes(`action="${RUTAS.apagar}"`), "el capitán conserva apagar");
  assert.ok(tablero.includes(`action="${RUTAS.nivelSimular}"`), "el capitán fija el nivel");
  // Mismo número de formularios que la app, salvo lo que su rol no permite (aquí: nada de la Mac en el tablero).
  const app = (await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx: { rutas: h.config.rutas, raiz: h.config.raiz, hoy: h.hoy } })).cuerpo;
  assert.equal(formas(tablero).length, formas(app).length + 1, "la cara sólo suma «Salir»");
  // Las rutas de la Mac nunca aparecen, ni para el capitán por esta puerta.
  const bandeja = (await h.pedir({ metodo: "GET", ruta: RUTAS.estados })).cuerpo;
  assert.ok(!bandeja.includes(`action="${RUTAS.bandejaCargarSimular}"`) && !bandeja.includes(`href="${RUTAS.corregir}`));
});

test("los atajos del día en el tablero siguen al rol: quien sólo lee no ve «Ya lo pagué» ni «Anotar gasto», pero sí «Tu semana» (plan: «según el rol»)", async (t) => {
  const h = await hogar(t);
  const atajos = async () => {
    const html = (await h.pedir({ metodo: "GET", ruta: RUTAS.tablero })).cuerpo;
    return [...html.slice(html.indexOf('<nav class="k-atajos"'), html.indexOf("</nav>", html.indexOf('<nav class="k-atajos"'))).matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]);
  };
  await h.como("pareja", "lectura");
  assert.deepEqual(await atajos(), ["Tu semana"]);
  await h.como("pareja", "escritura");
  assert.deepEqual(await atajos(), ["Ya lo pagué", "Anotar gasto", "Tu semana"], "la pareja no manda estados (FC-Entry 047 D2)");
  await h.como("titular", "escritura");
  assert.deepEqual(await atajos(), ["Ya lo pagué", "Anotar gasto", "Mandar estado", "Tu semana"], "FIC-83: sólo el capitán, junto a «Anotar gasto»");
});

test("caraDelHogar: sin cabeza intacta, forma desconocida fuera (fail-closed) y radio elegido válido", () => {
  const permite = juez(PAREJA, personas("escritura"));
  const persona = { nombre: "P", rol: "escritura" };
  assert.equal(caraDelHogar("CENTINELA", { persona, clase: permite }), "CENTINELA");
  const html = `<body>\n<div class="cabeza">\n<a class="marca" href="/">finco</a>\n</div>\n<main>\n`
    + `<form action="/pagos/simular" method="post"><button>x</button></form>`
    + `<form method="post" action="/registro/baja/simular"><input type="hidden" name="entidad" value="tarjeta"><label class="marcar"><input type="radio" name="accion" value="quitar" checked><span>q</span></label><label class="marcar"><input type="radio" name="accion" value="retirar"><span>r</span></label></form>`
    + `<a href="/corregir?x=1">corregir</a>\n</main>`;
  const r = caraDelHogar(html, { persona, clase: permite });
  assert.doesNotMatch(r, /action="\/pagos\/simular"/);
  assert.doesNotMatch(r, /value="quitar"/);
  assert.match(r, /value="retirar" checked>/);
  assert.doesNotMatch(r, /corregir/);
  assert.match(r, /Estás como: <b>P<\/b>/);
  assert.match(r, /lo que sólo hace el capitán ni de lo que se hace en la Mac ni de lo que esta puerta no permite/);
});

test("Novedades: notas para personas, sólo hasta la instalada, y lo que no se sabe se dice", async (t) => {
  const v10 = readFileSync(join(RAIZ, "releases/v1.0.md"), "utf8"), v101 = readFileSync(join(RAIZ, "releases/v1.0.1.md"), "utf8");
  const n = notasParaPersonas(v101);
  assert.equal(n.version, "v1.0.1");
  assert.deepEqual(n.nuevos, []);
  assert.ok(n.arreglos.length && n.arreglos.every((x) => !/receipts|\[\d{4}\]/.test(x)), "sin enlaces a recibos");
  const v15 = "---\nversion: v1.5\ndesde: v1.4\nhasta: e18dae85f30ff36c86199c07d47b629947ae3d21\nfecha: 2026-12-13\n---\n\n"
    + "# v1.5 — 13 Dec 2026\n\n## What's new\n\n- The installer now ships the licenses. ([0490](../receipts/0490-installer-ships-licenses.md))\n\n"
    + "## Fixes\n\nNo fixes declared.\n\nUnder the hood: 2 changes you don't see.\n\n## Technical record\n\nRange: v1.4 → e18dae85f30ff36c86199c07d47b629947ae3d21.\n";
  const en = notasParaPersonas(v15);
  assert.deepEqual([en.nuevos, en.arreglos, en.por_dentro], [["The installer now ships the licenses."], [], 2]);
  const c = componerNovedades({ instalada: { estado: "instalada", version: "v1.0", desde: "2026-11-19" }, notas: [v101, v10, "basura"] });
  assert.deepEqual(c.versiones.map((v) => v.version), ["v1.0"]);
  assert.equal(c.ilegibles, 1);
  const raiz = mkdtempSync(join(tmpdir(), "fc-novedades-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  assert.equal(novedades.ver({ raiz }).instalada.estado, "sin-registro");
  mkdirSync(join(raiz, "data"), { mode: 0o700 });
  writeFileSync(join(raiz, "data/version-instalada.json"), "{", { mode: 0o600 });
  assert.equal(novedades.ver({ raiz }).instalada.estado, "ilegible");
  writeFileSync(join(raiz, "data/version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v1.0", commit: "a".repeat(40) },
    anterior: null, servicios: [], instalada_en: "2026-11-20T02:00:00Z" }), { mode: 0o600 });
  const l = novedades.ver({ raiz });
  assert.equal(l.instalada.version, "v1.0");
  assert.equal(l.versiones[0].version, "v1.0");
  const r = await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx: { rutas: {}, raiz } });
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Tienes <b>v1\.0<\/b>, instalada el \d+ nov de 2026\./);
  assert.ok(!r.cuerpo.includes("v1.0.1 ·"), "lo no instalado no es novedad");
});
