// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// A lone expense's card in «Ratos libres», rendered in headless Chrome at phone widths. Only a renderer sees how far apart
// the household's two marks sit: the HTML is the same either way. All synthetic: the tests/fixtures/tablero-hogar home in
// a temp dir, with two of its three identical rows confirmed so the third is a card of its own with both marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { conHogar } from "../../tests/herramientas/board-household.mjs";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerInsumos } from "./app-local/insumos.mjs";
import { reclasificar, filtrosDeCola } from "./acciones/reclasificar.mjs";

// Where the two mark buttons start and end on the screen, and the gap their row declares between its items.
const measureTheMarks = `<script>addEventListener("load", () => {
  const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  const row = document.querySelector(".tj-marcas");
  const [first, second] = [...row.querySelectorAll("button")].map(box);
  const style = getComputedStyle(row);
  parent.postMessage({ view: window.name, first, second, columnGap: parseFloat(style.columnGap), rowGap: parseFloat(style.rowGap) }, "*");
});</script>`;

test("a lone expense's «Para mis padres» and «Lo hizo mi hermano» sit one gap apart: side by side at 390 px, and at 320 px", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    const est = reclasificar.ver(leerInsumos(rutas, { hoy: HOY }).insumos, filtrosDeCola("pendientes"));
    const plan = reclasificar.simular(est, est.cola.slice(0, 2).map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
    assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
    const page = app({ rutas: { ...rutas, etiquetas: join(dir, "etiquetas.json") }, quien: "titular:mac" })("GET", RUTAS.tarjetas, {}, { c: "ratos" }).cuerpo;
    assert.match(page, />Para mis padres<\/button>[\s\S]*>Lo hizo mi hermano<\/button>/, "the card carries both marks");
    const views = [{ view: "phone 390", html: page, width: 390, height: 844 }, { view: "phone 320", html: page, width: 320, height: 568 }];
    const reports = await frameReports(t, dir, views, measureTheMarks);
    if (!reports) return;
    for (const { view } of views) {
      const { first, second, columnGap, rowGap } = reports[view];
      const oneRow = Math.abs(second.top - first.top) < 0.5;
      if (view === "phone 390") assert.ok(oneRow, `${view}: «Lo hizo mi hermano» starts ${second.top - first.top} px below «Para mis padres»`);
      const [apart, gap] = oneRow ? [second.left - first.right, columnGap] : [second.top - first.bottom, rowGap];
      assert.ok(Math.abs(apart - gap) < 0.5, `${view}: the marks stand ${apart} px apart, not the row's ${gap} px gap`);
    }
  });
});
