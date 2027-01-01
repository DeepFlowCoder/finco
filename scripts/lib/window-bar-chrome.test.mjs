// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The Mac window's top bar at every width, in headless Chrome. The ask: «finco», the household's name, the version, its
// update control, the sections, «Ocultar montos» and «apagar la app» never draw on top of one another or past the
// window's edge at any width from 1440 px down to 320 px; the sections shrink, move or scroll instead. All synthetic: the
// board of the `tests/fixtures/tablero-hogar` home in a temp dir, as the window shows it, invented people, and an
// invented Mac-level list of households for the name.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { conHogar } from "../../tests/herramientas/board-household.mjs";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { inTheWindow } from "../../tests/herramientas/stop-below-the-bar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { conControlDeMontos, controlDeMontos } from "./app-local/montos-ocultos.mjs";
import { conHogarEnCabeza, controlDeActualizar, conVersionEnCabeza, pagina, versionDeCabeza } from "./app-local/pantallas/marco.mjs";
import { caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";

// The widths the ask names, the edges of the bar's media queries around them, and the narrowest window.
const WIDTHS = [1440, 1280, 1200, 1150, 1149, 1100, 1024, 1001, 1000, 950, 949, 900, 800, 761, 760, 600, 481, 480, 320];
// Above this width the window shows its sections in the bar; at it and below they leave it, as on the phone.
const SECTIONS_SHOWN_ABOVE = 760;

const INSTALLED = { estado: "instalada", version: "v1.12.3", desde: "2026-11-20" };
// The longest chip the bar draws: code edited after its version, with commits on top.
const EDITED = { estado: "adelantada", version: "v1.12.3", cambios: 12, sucio: true };
const CAPTAIN = { persona: "titular", nombre: "Capitán sintético", rol: "capitan" };
const PARTNER = { persona: "pareja", nombre: "Pareja sintética", rol: "escritura" };
// An invented household name long enough that the bar must cut it wherever the row runs short.
const LONG_NAME = "Casa de mis padres y mis hermanos";

const CHIP = /<a class="version"[^>]*>[\s\S]*?<\/a>/;
const CONTROL = /<a class="actualizar[^"]*"[^>]*>[\s\S]*?<\/a>/;
const withChip = (page, installed) => {
  assert.match(page, CHIP, "the page has the version chip");
  return page.replace(CHIP, versionDeCabeza(installed));
};
const withOffer = (page) => {
  assert.match(page, CONTROL, "the page has the update control");
  return page.replace(CONTROL, controlDeActualizar(INSTALLED, { estado: "lista", version: "v1.13" }));
};

// Every item a person reads or clicks in the bar, each section on its own. The hit test at each item's centre says
// whether something else draws over it.
const PROBE = `<script>addEventListener("load", () => {
  const bar = document.querySelector(".cabeza");
  const nav = bar.querySelector("nav");
  const pick = ".cabeza>a.marca,.cabeza>a.hogar-cabeza,.cabeza>a.version,.cabeza>a.actualizar,.cabeza a.destino,.cabeza form.montos button,.cabeza form[action='${RUTAS.apagar}'] button";
  const items = [...document.querySelectorAll(pick)].filter((e) => e.getClientRects().length).map((e) => {
    const r = e.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const label = e.querySelector(":scope>span") ?? e;
    return { text: e.textContent.trim() || e.title, section: e.matches("a.destino"), left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      reached: !!hit && e.contains(hit), whole: label.scrollWidth <= label.clientWidth + 0.5 };
  });
  // CSS px: the probe element's height is what the bar's sum --alto-cabeza resolves to.
  const sum = document.createElement("div");
  sum.style.height = "var(--alto-cabeza)";
  document.body.append(sum);
  parent.postMessage({ view: window.name, width: innerWidth, items, bar: bar.getBoundingClientRect().height, sum: sum.getBoundingClientRect().height,
    sections: nav.querySelectorAll("a.destino").length, navSpill: nav.scrollWidth - nav.clientWidth,
    pageSpill: document.documentElement.scrollWidth - document.documentElement.clientWidth }, "*");
});</script>`;

const dirs = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

/** Asserts the bar of `html`, as the window shows it, at every width of WIDTHS; a no-op after skipping without Chrome. */
async function assertTheBarFits(t, variant, html) {
  const dir = mkdtempSync(join(tmpdir(), "barra-ventana-"));
  dirs.push(dir);
  const views = WIDTHS.map((width) => ({ view: `${variant} at ${width} px`, html, width, height: 200 }));
  const seen = await frameReports(t, dir, views, PROBE);
  if (!seen) return;
  for (const { view, width } of views) {
    const s = seen[view];
    assert.ok(s, `${view}: the frame reported`);
    const shown = s.items.filter((i) => i.section).length;
    assert.equal(shown, width > SECTIONS_SHOWN_ABOVE ? s.sections : 0, `${view}: ${shown} of the ${s.sections} sections are shown`);
    for (let a = 0; a < s.items.length; a++) {
      for (let b = a + 1; b < s.items.length; b++) {
        const [p, q] = [s.items[a], s.items[b]];
        const across = Math.min(p.right, q.right) - Math.max(p.left, q.left), down = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        assert.ok(across <= 0.5 || down <= 0.5, `${view}: «${p.text}» and «${q.text}» overlap by ${across.toFixed(1)} px`);
      }
    }
    for (const i of s.items) {
      assert.ok(i.left >= -0.5 && i.right <= s.width + 0.5, `${view}: «${i.text}» stands from ${i.left} to ${i.right} px, past the window's edge`);
      assert.ok(i.reached, `${view}: something draws over «${i.text}»`);
      if (i.section || i.text === "apagar la app") assert.ok(i.whole, `${view}: «${i.text}» is cut short`);
    }
    assert.ok(s.pageSpill <= 0, `${view}: the page scrolls ${s.pageSpill} px sideways`);
    assert.ok(s.navSpill <= 0, `${view}: the sections spill ${s.navSpill} px past their box`);
    // What stops below the bar (a link's target) stops at --alto-cabeza, so the sum must be the bar's height.
    assert.ok(Math.abs(s.bar - s.sum) <= 1, `${view}: the bar stands ${s.bar} px and --alto-cabeza says ${s.sum} px`);
  }
}

/** The board as the window serves it: with «Ocultar montos», unless the Mac has no place to keep the mode. */
const board = (app, dir, rutas, { montos = true } = {}) => {
  const r = app(montos ? { rutas: { ...rutas, ocultarMontos: join(dir, "ocultar-montos") } } : {})("GET", RUTAS.tablero);
  assert.equal(r.codigo, 200);
  assert.equal(r.cuerpo.includes('<form class="montos"'), montos, `the bar ${montos ? "has" : "has no"} «Ocultar montos»`);
  return r.cuerpo;
};

test("the window's bar never overlaps or spills, with «Buscar versión nueva» and either version chip", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    const page = board(app, dir, rutas);
    assert.match(page, /<a class="actualizar buscar"[^>]*><span>Buscar versión nueva<\/span><\/a>/, "the bar offers «Buscar versión nueva»");
    await assertTheBarFits(t, "installed version", inTheWindow(withChip(page, INSTALLED)));
    await assertTheBarFits(t, "edited code", inTheWindow(withChip(page, EDITED)));
  });
});

test("the window's bar never overlaps or spills with «Actualizar a v1.13»", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    await assertTheBarFits(t, "offer", inTheWindow(withOffer(withChip(board(app, dir, rutas), INSTALLED))));
  });
});

test("the window's bar never overlaps or spills without «Ocultar montos»", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    await assertTheBarFits(t, "no «Ocultar montos»", inTheWindow(withChip(board(app, dir, rutas, { montos: false }), INSTALLED)));
  });
});

test("the window's bar never overlaps or spills after «¿Quién eres?», for the captain and the partner", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    const page = withChip(board(app, dir, rutas), INSTALLED);
    await assertTheBarFits(t, "the captain", inTheWindow(caraEnLaMac(page, CAPTAIN)));
    await assertTheBarFits(t, "the partner", inTheWindow(caraEnLaMac(page, PARTNER)));
  });
});

test("a bar with no sections, a shared book's, never overlaps or spills with the household's name", async (t) => {
  const page = pagina({ titulo: "Tus tarjetas", encabezado: "Tus tarjetas", cuerpo: "<p>Sin tarjetas.</p>", soloTarjetas: true });
  // The window names every household, a shared book too, as the dispatch composes it (conHogarEnCabeza).
  const drawn = conHogarEnCabeza(conControlDeMontos(conVersionEnCabeza(page, INSTALLED), controlDeMontos({ oculto: false, volver: RUTAS.tarjetas, enBarra: true })), LONG_NAME);
  assert.doesNotMatch(drawn, /class="destino"/, "the bar has no sections");
  assert.match(drawn, /<a class="hogar-cabeza"/, "the bar names the household");
  await assertTheBarFits(t, "a shared book", inTheWindow(drawn));
});

test("the window's bar never overlaps or spills with the household's name, with or without «Ocultar montos» and after «¿Quién eres?»", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    const mac = mkdtempSync(join(tmpdir(), "barra-ventana-mac-"));
    dirs.push(mac);
    process.env.FC_LISTA_INSTALACIONES = join(mac, "lista", "instalaciones.json");
    process.env.FC_CANDADOS_RAIZ = join(mac, "candados");
    try {
      registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta: dir, nombre: LONG_NAME, fila: 1 });
      const page = board(app, dir, rutas);
      assert.match(page, /<a class="hogar-cabeza"/, "the bar names the household");
      await assertTheBarFits(t, "the name with edited code", inTheWindow(withChip(page, EDITED)));
      await assertTheBarFits(t, "the name without «Ocultar montos»", inTheWindow(withChip(board(app, dir, rutas, { montos: false }), INSTALLED)));
      await assertTheBarFits(t, "the name and the captain", inTheWindow(caraEnLaMac(withChip(page, INSTALLED), CAPTAIN)));
      await assertTheBarFits(t, "the name, edited code and the captain", inTheWindow(caraEnLaMac(withChip(page, EDITED), CAPTAIN)));
    } finally {
      delete process.env.FC_LISTA_INSTALACIONES;
      delete process.env.FC_CANDADOS_RAIZ;
    }
  });
});
