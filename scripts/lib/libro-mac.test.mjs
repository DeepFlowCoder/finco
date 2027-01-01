// A shared book's household in finco's Mac window: it opens on the book's cards, its sheets and acts are the phone's own
// routes, simulated and saved by the book, and the finance pages a book does not have (the board, statements, accounts, the
// plan, the CFO) are neither offered in the bar nor reachable. Every household is invented, in a temp folder
// (tests/herramientas/libro-casa.mjs), and reached through the app's dispatch as the Mac window calls it; nothing here opens
// `data/` or a real statement.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { casa, casaConGasto } from "../../tests/herramientas/libro-casa.mjs";
import { desescapar } from "../../tests/herramientas/board-household.mjs";
import { manejar, RUTAS_HTTP_APP } from "./app-local/app.mjs";
import { RUTAS, RUTAS_RETIRADAS } from "./app-local/contrato.mjs";
import { leerLibro } from "./libro-disco.mjs";
import { leerPuntero } from "./hogar-unidad.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

/** The Mac window's dispatch for the household at `dir`, as the person chosen in «¿Quién eres?» (`<persona>:mac`). */
function ventana(dir, rutaLibro, persona = "titular") {
  const rutas = { db: rutaLibro, local: join(dir, "config/local.json"), store: join(dir, "data/reclasificaciones.json"), sesion: join(dir, "data/sesion.json"),
    etiquetas: join(dir, "data/etiquetas.json"), taxonomia: join(RAIZ, "taxonomy.json") };
  const ctx = { rutas, raiz: dir, hoy: "2026-12-15", ahora: new Date("2026-12-15T18:00:00Z"), apagar() { throw new Error("nothing here shuts the app down"); }, quien: `${persona}:mac` };
  return (metodo, direccion, cuerpo = {}) => {
    // As a browser asks: the fragment stays in the window, the query goes to the app.
    const [ruta, q = ""] = direccion.split("#")[0].split("?");
    return manejar({ metodo, ruta, consulta: Object.fromEntries(new URLSearchParams(q)), cuerpo, ctx });
  };
}

/** The window's bar: its sections' links and where «finco» leads. */
const barra = (html) => ({
  secciones: [...(/<nav aria-label="Secciones"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "").matchAll(/<a class="destino" href="([^"]+)"/g)].map((m) => m[1]),
  marca: /<a class="marca" href="([^"]+)"/.exec(html)?.[1],
});
const barraDelLibro = (html, pagina) => assert.deepEqual(barra(html), { secciones: [], marca: RUTAS.tarjetas }, `${pagina}: the bar offers finance sections`);
const botones = (html) => [...html.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({
  accion: m[1], texto: desescapar(/<button[^>]*>([^<]*)<\/button>/.exec(m[2])[1]),
  campos: Object.fromEntries([...m[2].matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((c) => [desescapar(c[1]), desescapar(c[2])])),
}));

test("the Mac window opens a shared book on its cards and sheets, and saves a card's button through the book's own simulation", async () => {
  const a = casaConGasto();
  const mac = ventana(a.dir, a.ctx.rutaLibro, "hermana");
  // `/entrar` sends the window to the board, as in every household; a book has none and lands on its cards.
  const entrada = await mac("GET", RUTAS.tablero);
  assert.equal(entrada.codigo, 303);
  assert.equal(entrada.cabeceras.location, RUTAS.tarjetas);
  const tarjetas = await mac("GET", `${RUTAS.tarjetas}?vista=lista`);
  assert.equal(tarjetas.codigo, 200);
  assert.match(tarjetas.cuerpo, /data-libro-hoja="tarjetas"/);
  barraDelLibro(tarjetas.cuerpo, "Tus tarjetas");
  // Beto reviews the expense Ana noted, from the Mac: the button carries the book's token and the book's judge saves it.
  const dudar = botones(tarjetas.cuerpo).find((b) => b.texto === "Poner en duda");
  assert.ok(dudar, "the card of Ana's expense offers «Poner en duda»");
  assert.equal(dudar.accion, RUTAS.libroActo);
  assert.match(dudar.campos.token, /^[0-9a-f]{64}$/);
  const guardado = await mac("POST", dudar.accion, dudar.campos);
  assert.equal(guardado.codigo, 303, guardado.cuerpo);
  assert.equal(leerLibro(a.ctx, { persona: "titular", via: "mac" }).gastos[0].estado, "en-duda");
  for (const hoja of [RUTAS.libroSaldos, RUTAS.libroResumen]) {
    const r = await mac("GET", hoja);
    assert.equal(r.codigo, 200, hoja);
    assert.match(r.cuerpo, /data-libro-hoja="(saldos|resumen)"/, hoja);
    barraDelLibro(r.cuerpo, hoja);
  }
});

test("in a shared book every finance page leads to the cards, every finance act is refused with nothing written, and the household's own pages wear the book's bar", async () => {
  const a = casaConGasto();
  const mac = ventana(a.dir, a.ctx.rutaLibro);
  const huella = () => createHash("sha256").update(readFileSync(a.ctx.rutaLibro)).digest("hex");
  const antes = huella();
  // The book's own routes, the household's own (people and phones, «Tus hogares», version notes, «Ocultar montos», the icons,
  // «Tus datos» on the page of «Tu registro») and shutting the app down are not finance: everything else the app answers is.
  const delLibroODelHogar = (ruta) => /^\/(libro|aparatos|atajo|hogares)(\/|$)/.test(ruta)
    || [RUTAS.tarjetas, RUTAS.tarjetasJs, RUTAS.novedades, RUTAS.montos, RUTAS.apagar, RUTAS.manifiesto, RUTAS.icono32, RUTAS.icono180, RUTAS.icono192, RUTAS.icono512].includes(ruta);
  const delCfo = [`GET ${RUTAS.cfo}`, `POST ${RUTAS.cfoModel}`, `POST ${RUTAS.semanaPreguntar}`, `POST ${RUTAS.tarjetasMensaje}`, `POST ${RUTAS.tarjetasPreparadoAbrir}`, `POST ${RUTAS.tarjetasPreparadoDescartar}`];
  const deFinanzas = RUTAS_HTTP_APP.filter((k) => !delLibroODelHogar(k.split(" ")[1]) && k !== `GET ${RUTAS.registro}`);
  assert.ok(deFinanzas.length > 100 && deFinanzas.includes(`GET ${RUTAS.tablero}`) && deFinanzas.includes(`POST ${RUTAS.estadosRecibirGuardar}`));
  for (const clave of deFinanzas) {
    const [metodo, ruta] = clave.split(" ");
    const r = await mac(metodo, ruta);
    if (metodo === "GET" && !delCfo.includes(clave)) {
      assert.equal(r.codigo, 303, clave);
      // A retired address goes first to the page that replaced it, as anywhere; that page leads on to the cards, or is «Tus datos».
      const siguiente = Object.hasOwn(RUTAS_RETIRADAS, ruta) ? await mac("GET", r.cabeceras.location) : r;
      if (r.cabeceras.location.split(/[?#]/)[0] === RUTAS.registro) assert.match(siguiente.cuerpo, /id="tus-datos"/, clave);
      else assert.equal(siguiente.cabeceras?.location, RUTAS.tarjetas, clave);
      continue;
    }
    assert.equal(r.codigo, 404, clave);
    assert.match(r.cuerpo, delCfo.includes(clave) ? /este hogar no usa CFO/ : /este hogar es un libro compartido: no lleva estados de cuenta, cuentas, plan ni CFO, y no se cambió nada/, clave);
    barraDelLibro(r.cuerpo, clave);
  }
  assert.equal(huella(), antes, "a finance act wrote to the book's ledger");
  for (const ruta of [RUTAS.hogares, RUTAS.aparatos, RUTAS.registro, "/no-hay-nada-aqui"]) barraDelLibro((await mac("GET", ruta)).cuerpo, ruta);
});

test("a shared book's «Tu registro» in the Mac window is «Tus datos» alone: export, import, the earlier copy and the volume check, no accounts", async () => {
  const a = casaConGasto({ unidad: true });
  // An import leaves the earlier household beside the one in force; a copy of it stands in for one here.
  cpSync(join(a.dir, "hogares", leerPuntero(a.dir)), join(a.dir, "hogares", "22222222-2222-4222-8222-222222222222"), { recursive: true });
  const mac = ventana(a.dir, a.ctx.rutaLibro);
  const r = await mac("GET", RUTAS.registro);
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  for (const enlace of ["finco-ventana:exportar", "finco-ventana:importar", "finco-ventana:borrarcopia", `${RUTAS.registro}?volumen=comprobar#tus-datos`]) {
    assert.ok(r.cuerpo.includes(`href="${enlace}"`), `«Tus datos» offers ${enlace}`);
  }
  assert.doesNotMatch(r.cuerpo, /id="reg-editor"|data-mantenimiento|Paquete para tu contador/, "a book has no accounts to register and no statements for the accountant");
  barraDelLibro(r.cuerpo, "Tu registro");
  const volumen = await mac("GET", `${RUTAS.registro}?volumen=comprobar`);
  assert.equal(volumen.codigo, 200);
  assert.match(volumen.cuerpo, /data-volumen="[a-z-]+"/, "the volume check measures a book too");
  assert.doesNotMatch((await ventana(a.dir, a.ctx.rutaLibro, "hermana")("GET", RUTAS.registro)).cuerpo, /data-borrar-copia/, "only who administers may delete the copy");
});

test("a household whose kind cannot be read refuses its finance pages instead of guessing, and keeps the household's own", async () => {
  const dir = casa();
  mkdirSync(join(dir, "config"), { recursive: true });
  writeFileSync(join(dir, "config/tipo-hogar.json"), "no es json");
  const mac = ventana(dir, join(dir, "data/base_datos/ledger.sqlite"));
  const tablero = await mac("GET", RUTAS.tablero);
  assert.equal(tablero.codigo, 500);
  assert.match(tablero.cuerpo, /no se pudo leer qué tipo de hogar es/);
  assert.notEqual((await mac("GET", RUTAS.hogares)).codigo, 500);
});
