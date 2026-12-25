// tanda: lenta
// It opens Chrome through tests/herramientas/stop-below-the-bar.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// «Por decidir» in headless Chrome: «Ya lo pagué» stops /pagos below the fixed top bar, and the phone keeps that bar's
// identity line on one row. They live apart from por-decidir.test.mjs so that its tests, which start no process, run
// in the fast batch on every pull request; these run in the slow one. All synthetic: the `tests/fixtures/tablero-hogar`
// home in a temp dir and invented people.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { conHogar, desescapar, tarjetas } from "../../tests/herramientas/board-household.mjs";
import { arrivals, assertStopsBelowTheBar, onThePartnersPhone } from "../../tests/herramientas/stop-below-the-bar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { openLedger } from "./ledger.mjs";

// The ask: «Ya lo pagué» opens /pagos with the debt's name visible below the fixed top bar, on the Mac and on the phone,
// and in a Mac window narrowed to about 320 px, where the bar's first row takes two lines.
const enlaceYaLoPague = (tablero) => desescapar(tarjetas(tablero).map((f) => /href="([^"]+)" data-guarda="[^"]+">Ya lo pagué<\/a>/.exec(f)?.[1]).find(Boolean) ?? "");

test("«Ya lo pagué» stops /pagos with the debt's name visible below the fixed bar, in the Mac window and on the phone", async (t) => {
  await conHogar(async ({ dir, rutas, app }) => {
    // Both loans already marked as paid this month: «Los pagos que marcaste» then makes the page long enough for the
    // browser to bring the first row to the top edge of the Mac window.
    const db = openLedger(rutas.db);
    try {
      for (const [etiqueta, centavos] of [["Familiar sint", 50000], ["Nomina sint", 95276]]) {
        db.prepare("INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, declarado_en) VALUES (?,?,?,?,?,?)").run("prestamo", etiqueta, HOY, centavos, "previsto", HOY);
      }
    } finally { db.close(); }
    const p = app();
    const [ruta, ancla] = enlaceYaLoPague(p("GET", RUTAS.tablero).cuerpo).split("#");
    assert.equal(ruta, RUTAS.pagos);
    await assertStopsBelowTheBar(t, { dir, page: p("GET", RUTAS.pagos).cuerpo, fragment: ancla, nameSelector: "b" });
  });
});

// The ask: on a 390 px phone «Estás como: Pareja sintética · Novedades · Salir» fits one line of the top bar, as
// marco.mjs promises. On the narrowest phone (320 px) «Salir» stays beside «Novedades» too, and the name takes a
// second line inside the row instead. It renders through tests/herramientas/stop-below-the-bar.mjs: only a renderer
// sees where a line wraps.
const DOS_RENGLONES = 94; // px: the brand row and the identity row (44 px each), the 4 px gap and two 1 px borders.
test("on the phone «Estás como: Pareja sintética · Novedades · Salir» keeps one line, so the top bar keeps two rows", async (t) => {
  await conHogar(async ({ dir, app }) => {
    const p = app();
    const [, ancla] = enlaceYaLoPague(p("GET", RUTAS.tablero).cuerpo).split("#");
    const telefono = onThePartnersPhone(p("GET", RUTAS.pagos).cuerpo);
    const vistas = [{ view: "phone 390", html: telefono, width: 390, height: 844 }, { view: "phone 320", html: telefono, width: 320, height: 568 }];
    const llegaron = await arrivals(t, dir, ancla, vistas, "b");
    if (!llegaron) return;
    for (const { view: vista } of vistas) {
      const m = llegaron[vista];
      assert.deepEqual(m.identity.map((x) => x.text), ["Estás como: Pareja sintética", "Novedades", "Salir"], `${vista}: the identity line`);
      const [nombre, novedades, salir] = m.identity;
      assert.ok(Math.abs(salir.center - novedades.center) < 1, `${vista}: «Salir» sits at ${salir.center} px and «Novedades» at ${novedades.center} px`);
      assert.ok(Math.abs(nombre.center - novedades.center) < 1, `${vista}: the name sits at ${nombre.center} px and «Novedades» at ${novedades.center} px`);
      assert.equal(m.bar, DOS_RENGLONES, `${vista}: the top bar ends at ${m.bar} px`);
    }
    assert.equal(llegaron["phone 390"].whoLines, 1, "at 390 px «Pareja sintética» takes one line");
  });
});
