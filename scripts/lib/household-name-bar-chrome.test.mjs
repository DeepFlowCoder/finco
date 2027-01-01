// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The household's name in the Mac window's top bar, in headless Chrome. The ask: with the name beside «finco», the
// sections drop their icons below 1440 px so that the name reads whole in a 1280 or 1200 px window; a bar without the
// name keeps them. All synthetic: the `tests/fixtures/tablero-hogar` home in a temp dir, listed on an invented Mac-level
// list (`FC_LISTA_INSTALACIONES`) under an invented name.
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
