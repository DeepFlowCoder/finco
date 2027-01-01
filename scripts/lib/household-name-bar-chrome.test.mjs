// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The household's name in the Mac window's top bar, in headless Chrome. The ask: with the name beside «finco», the
// sections drop their icons below 1440 px so that the name reads whole in a 1280 or 1200 px window; a bar without the
// name keeps them. The window gives the name that room before the version and its control, so it reads whole at 1100
// and 600 px too. At 480 px and below the name keeps its place beside «finco» and the version joins its control on the
// second line (beside the version too, «apagar la app» ran 17 px past a 320 px window in the wide fallback font). That
// nothing overlaps or spills, the name included, is window-bar-chrome.test.mjs's to check. All synthetic: the
// `tests/fixtures/tablero-hogar` home in a temp dir, listed on an invented Mac-level list (`FC_LISTA_INSTALACIONES`)
// under an invented name.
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
import { versionDeCabeza } from "./app-local/pantallas/marco.mjs";
import { caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";

// The Mac's own folder, outside every household, as the list must be.
const MAC = mkdtempSync(join(tmpdir(), "nombre-en-la-barra-"));
after(() => rmSync(MAC, { recursive: true, force: true }));

// Two households of one family tell apart by the words after «Casa», the ones a cut name loses first.
const NAME = "Casa de mis padres";

const PROBE = `<script>addEventListener("load", () => {
  const name = document.querySelector(".cabeza a.hogar-cabeza");
  const sections = [...document.querySelectorAll(".cabeza a.destino")];
  parent.postMessage({ view: window.name, name: name && { text: name.textContent, whole: name.scrollWidth <= name.clientWidth },
    sections: sections.length, icons: sections.filter((a) => a.querySelector("svg")?.getClientRects().length).length }, "*");
});</script>`;

test("with the household's name in the bar the sections drop their icons below 1440 px and the name reads whole at 1280 and 1200 px", async (t) => {
  await conHogar(async ({ dir, app }) => {
    process.env.FC_LISTA_INSTALACIONES = join(MAC, "lista", "instalaciones.json");
    process.env.FC_CANDADOS_RAIZ = join(MAC, "candados");
    registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta: dir, nombre: NAME, fila: 1 });
    const named = app()("GET", RUTAS.tablero);
    const bare = app({ raiz: undefined })("GET", RUTAS.tablero);
    assert.equal(named.codigo, 200);
    assert.equal(bare.codigo, 200);
    const views = [
      { view: "1440 px", html: inTheWindow(named.cuerpo), width: 1440, height: 120 },
      { view: "1280 px", html: inTheWindow(named.cuerpo), width: 1280, height: 120 },
      { view: "1200 px", html: inTheWindow(named.cuerpo), width: 1200, height: 120 },
      { view: "1280 px without the name", html: inTheWindow(bare.cuerpo), width: 1280, height: 120 },
    ];
    const seen = await frameReports(t, dir, views, PROBE);
    if (!seen) return;
    for (const { view } of views) assert.ok(seen[view]?.sections > 0, `${view}: the bar has its sections`);
    assert.equal(seen["1440 px"].icons, seen["1440 px"].sections, "at 1440 px every section keeps its icon beside the name");
    for (const view of ["1280 px", "1200 px"]) {
      assert.equal(seen[view].icons, 0, `${view}: the sections drop their icons for the name`);
      assert.deepEqual(seen[view].name, { text: NAME, whole: true }, `${view}: the household's name reads whole`);
    }
    assert.equal(seen["1280 px without the name"].name, null, "a bar without the name has no name");
    assert.equal(seen["1280 px without the name"].icons, seen["1280 px without the name"].sections, "a bar without the name keeps every icon at 1280 px");
  });
});

test("in the window the name takes the room before the version and «Buscar versión nueva»: whole at 1100 and 600 px, with and without «Estás como»", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    // A list of its own: each test lists its own household folder on row 1.
    process.env.FC_LISTA_INSTALACIONES = join(MAC, "lista-prioridad", "instalaciones.json");
    process.env.FC_CANDADOS_RAIZ = join(MAC, "candados");
    registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta: dir, nombre: NAME, fila: 1 });
    const board = app({ rutas: { ...rutas, ocultarMontos: join(dir, "ocultar-montos") } })("GET", RUTAS.tablero);
    assert.equal(board.codigo, 200);
    const page = board.cuerpo.replace(/<a class="version"[^>]*>[\s\S]*?<\/a>/, versionDeCabeza({ estado: "instalada", version: "v1.12.3", desde: "2026-11-20" }));
    assert.match(page, /<a class="actualizar buscar"[^>]*><span>Buscar versión nueva<\/span><\/a>/, "the bar offers «Buscar versión nueva»");
    const face = caraEnLaMac(page, { persona: "titular", nombre: "Capitán sintético", rol: "capitan" });
    const views = [
      { view: "1100 px", html: inTheWindow(page), width: 1100, height: 120 },
      { view: "1100 px with «Estás como»", html: inTheWindow(face), width: 1100, height: 160 },
      { view: "600 px", html: inTheWindow(page), width: 600, height: 120 },
      { view: "600 px with «Estás como»", html: inTheWindow(face), width: 600, height: 160 },
    ];
    const seen = await frameReports(t, dir, views, PROBE);
    if (!seen) return;
    for (const { view } of views) assert.deepEqual(seen[view]?.name, { text: NAME, whole: true }, `${view}: the household's name reads whole`);
  });
});

const NARROW = `<script>addEventListener("load", () => {
  const box = (selector) => { const e = document.querySelector(selector); const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, whole: e.scrollWidth <= e.clientWidth + 0.5 }; };
  parent.postMessage({ view: window.name, brand: box(".cabeza>a.marca"), name: box(".cabeza>a.hogar-cabeza"),
    version: box(".cabeza>a.version"), control: box(".cabeza>a.actualizar"), off: box(".cabeza form[action='${RUTAS.apagar}'] button") }, "*");
});</script>`;

test("at 480 and 320 px the name stays beside «finco» and «apagar la app», and the version joins its control on the second line", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    // A list of its own: the test above lists another household folder on row 1.
    process.env.FC_LISTA_INSTALACIONES = join(MAC, "lista-estrecha", "instalaciones.json");
    process.env.FC_CANDADOS_RAIZ = join(MAC, "candados");
    registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta: dir, nombre: NAME, fila: 1 });
    const board = app({ rutas: { ...rutas, ocultarMontos: join(dir, "ocultar-montos") } })("GET", RUTAS.tablero);
    assert.equal(board.codigo, 200);
    assert.match(board.cuerpo, /<form class="montos"/, "the bar has «Ocultar montos», the item that made the first line too long");
    const page = board.cuerpo.replace(/<a class="version"[^>]*>[\s\S]*?<\/a>/, versionDeCabeza({ estado: "instalada", version: "v1.12.3", desde: "2026-11-20" }));
    const views = [480, 320].map((width) => ({ view: `${width} px`, html: inTheWindow(page), width, height: 200 }));
    const seen = await frameReports(t, dir, views, NARROW);
    if (!seen) return;
    for (const { view } of views) {
      const s = seen[view];
      assert.ok(s, `${view}: the frame reported`);
      assert.deepEqual([s.name.top, s.off.top], [s.brand.top, s.brand.top], `${view}: the name and «apagar la app» share the first line with «finco»`);
      assert.ok(s.version.top >= s.brand.bottom, `${view}: the version is on the second line`);
      assert.ok(s.control.top >= s.version.top && s.control.bottom <= s.version.bottom && s.control.left >= s.version.right, `${view}: the control stands beside the version`);
    }
    assert.ok(seen["480 px"].name.whole, "at 480 px the name reads whole");
  });
});
