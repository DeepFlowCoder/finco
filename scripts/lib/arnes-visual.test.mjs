// arnes-visual.test — the page rules, judged over the HTML of the synthetic pages rendered in process (no
// browser, no child process). Intent: the FINC-48 part 1 request, "rules over the exported HTML in the fast tanda,
// with a closed list that only shrinks": one h1 per page, one filled button, a marked destination,
// no raw date, snake_case id or internal reference in the visible text, chart text in the type scale.
// The full export (about 250 pages) is judged by tests/herramientas/arnes-visual.mjs and, in the slow tanda,
// by lenguaje-claro.test.mjs; this file runs the three first-run and household pages the fast gate can afford.
//
// Fixture: a synthetic household, the same fixtures the exporters use (tests/fixtures/tablero-hogar).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { checkPage, compareWithClosedList, CLOSED_LIST_PAGES, countH1, countFilledButtons, barWithoutDestination, sizesOffScale, colorFaults, countLiteralColors, CLOSED_LIST_COLORS } from "../../tests/herramientas/arnes-reglas.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Renderiza, en proceso, las páginas que la puerta rápida puede pagar; sus nombres son los del exportador. */
async function syntheticPages() {
  const dir = mkdtempSync(join(tmpdir(), "arnes-visual-"));
  try {
    const de = async (variante, rutas) => {
      const db = join(dir, `${variante}.sqlite`);
      await sembrarHogar(db, { raiz: RAIZ, variante });
      const ctx = {
        rutas: { db, local: join(dir, `${variante}-local.json`), store: join(dir, `${variante}-recl.json`), sesion: join(dir, `${variante}-ses.json`), taxonomia: join(RAIZ, "taxonomy.json"), aplicado: join(dir, `${variante}-aplicado.json`), etiquetas: join(dir, `${variante}-etiquetas.json`) },
        raiz: dir, bitacora: join(dir, `${variante}-asesor`), hoy: HOY, apagar() {},
      };
      return rutas.map(([nombre, ruta]) => [nombre, manejar({ metodo: "GET", ruta, consulta: {}, ctx }).cuerpo]);
    };
    const vacio = await de("vacio", [["primer-uso-registro.html", RUTAS.registro], ["app-vacio.html", RUTAS.tablero]]);
    const completo = await de("completo", [["app-completo.html", RUTAS.tablero]]);
    return new Map([...vacio, ...completo]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("every first-run and full-household page meets the rules, except what its closed-list entry names (checked both ways)", async () => {
  const pages = await syntheticPages();
  for (const [nombre, html] of pages) {
    const { uncovered, stale } = compareWithClosedList(nombre, checkPage(html), CLOSED_LIST_PAGES);
    assert.deepEqual(uncovered, [], `${nombre}: a broken rule outside the closed list`);
    assert.deepEqual(stale, [], `${nombre}: the closed list still names it, but the rule passes now; remove it`);
  }
});

test("«Tu registro» with an empty ledger shows its welcome and one title", async () => {
  const html = (await syntheticPages()).get("primer-uso-registro.html");
  assert.equal(countH1(html), 1);
  assert.match(html, /data-inicio="registro"/);
});

test("a page with two h1 titles breaks the title rule", () => {
  const html = "<main><h1>Tu gasto</h1><p>Mayo</p><h1>Tu semana</h1></main>";
  assert.equal(countH1(html), 2);
  assert.ok(checkPage(html).some((h) => h.rule === "h1-unico"));
});

test("two filled buttons on one page break the main-action rule", () => {
  const html = '<main><h1>Ya lo pagué</h1><button class="k-boton is-filled" type="submit">Pagué el total</button><button class="k-boton is-filled" type="submit">El mínimo</button></main>';
  assert.equal(countFilledButtons(html), 2);
  assert.ok(checkPage(html).some((h) => h.rule === "boton-lleno-unico"));
});

test("a top bar with no marked destination breaks the orientation rule; with one marked it passes", () => {
  const sinMarca = '<div class="cabeza"><nav class="tabbar" aria-label="Secciones"><a href="/tablero">Tablero</a><a href="/gasto">Tu gasto</a></nav></div>';
  const conMarca = '<div class="cabeza"><nav class="tabbar" aria-label="Secciones"><a href="/tablero" aria-current="page">Tablero</a><a href="/gasto">Tu gasto</a></nav></div>';
  assert.equal(barWithoutDestination(sinMarca), true);
  assert.equal(barWithoutDestination(conMarca), false);
  assert.ok(checkPage(sinMarca).some((h) => h.rule === "destino-marcado"));
});

test("a refused history request keeps the household identity without selecting a destination", () => {
  const refusal = manejar({ metodo: "GET", ruta: RUTAS.historial, consulta: { pagina: "0" }, ctx: {} });
  assert.equal(refusal.codigo, 400);
  const html = caraEnLaMac(refusal.cuerpo, { nombre: "Alma", rol: "capitan" });
  assert.ok(html.includes("Estás como: <b>Alma</b>"), "the shared header must still show who is using the app");
  assert.equal((html.match(/<a\b[^>]*\saria-current="page"/g) ?? []).length, 0);
  assert.equal(barWithoutDestination(html), false, "a refusal belongs to none of the four destinations");
});

test("a raw date in visible text breaks the rule; a file name that carries one does not", () => {
  assert.deepEqual(juzgarPagina("<p>Cargada el 2026-04-16 01:30.</p>").map((h) => h.id), ["fecha-cruda"]);
  assert.deepEqual(juzgarPagina("<p>Renómbralo con el mes (por ejemplo, 2026-03.pdf).</p>").map((h) => h.id), []);
});

test("a snake_case id and an internal reference in the text break the rule", () => {
  assert.deepEqual(juzgarPagina("<p>Clase de gasto: gasto_fijo</p>").map((h) => h.id), ["clave-snake"]);
  assert.deepEqual(juzgarPagina("<p>Lo que falta: FIC-48.</p>").map((h) => h.id), ["referencia-interna"]);
});

test("a chart text size outside the scale breaks the rule; scale tokens pass", () => {
  assert.deepEqual(sizesOffScale("<style>svg text{font-size:14.5px}</style>"), ["14.5px"]);
  assert.deepEqual(sizesOffScale("<style>svg text{font-size:var(--t-xs)}</style>"), []);
  assert.deepEqual(sizesOffScale('<svg><text font-size="16">x</text></svg>'), ["16"]);
});

test("the closed list only shrinks: a new break is red, and so is an entry that no longer breaks", () => {
  assert.deepEqual(compareWithClosedList("p.html", [{ rule: "fecha-cruda" }], {}).uncovered, ["fecha-cruda"]);
  assert.deepEqual(compareWithClosedList("p.html", [], { "p.html": ["fecha-cruda"] }).stale, ["fecha-cruda"]);
  assert.deepEqual(compareWithClosedList("p.html", [{ rule: "fecha-cruda" }], { "p.html": ["fecha-cruda"] }), { uncovered: [], stale: [] });
});

// Intent: FINC-47's finding, sent to this harness: zero literal colours outside the shared base (pagina-local.mjs),
// with a closed list that only shrinks. Fixture: the real production code under scripts/ (no synthetic data here).
function productionCode(dir = join(RAIZ, "scripts")) {
  return readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))
    .map((f) => ({ path: join("scripts", f).split("\\").join("/"), text: readFileSync(join(dir, f), "utf8") }));
}

test("no production code under scripts/ has a literal colour outside the shared base, except what its list names", () => {
  assert.deepEqual(colorFaults(productionCode()), []);
});

test("a literal colour outside the base breaks the rule; an HTML entity such as &#124; is not a colour", () => {
  assert.equal(countLiteralColors(".x{color:#8a2b1f;background:rgb(1,2,3)}"), 2);
  assert.equal(countLiteralColors("<p>a &#124; b &#110;</p>"), 0);
  assert.deepEqual(colorFaults([{ path: "scripts/lib/nuevo.mjs", text: "const c = '#8a2b1f';" }], {}), ["scripts/lib/nuevo.mjs has 1 literal colours and its ceiling is 0: use the tokens of scripts/lib/pagina-local.mjs"]);
});

test("the colour list only shrinks: a file that dropped must lower its entry, and a file that no longer exists leaves the list", () => {
  assert.deepEqual(colorFaults([{ path: "scripts/lib/x.mjs", text: "" }], { "scripts/lib/x.mjs": 2 }), ["scripts/lib/x.mjs dropped to 0 literal colours (ceiling 2): lower its entry in CLOSED_LIST_COLORS"]);
  assert.deepEqual(colorFaults([], { "scripts/lib/gone.mjs": 1 }), ["scripts/lib/gone.mjs is in CLOSED_LIST_COLORS but no longer exists: remove it"]);
  assert.equal(CLOSED_LIST_COLORS["scripts/lib/pagina-local.mjs"], undefined, "the shared base is not listed: it is the source");
});

test("the empty-ledger board is one guided start: the panel, a dashed line per section, one filled button, no $0 and no chart", async () => {
  const html = (await syntheticPages()).get("app-vacio.html");
  assert.match(html, /Tu tablero se arma con tres cosas/);
  assert.equal(countFilledButtons(html), 1);
  assert.equal((html.match(/data-bloque-pendiente=/g) ?? []).length, 4);
  assert.doesNotMatch(html, /\$\s?0(?![\d,.])/);
  assert.doesNotMatch(html, /<svg(?![^>]*aria-hidden="true")/, "only the decorative icons of the bars are drawn, no chart");
});
