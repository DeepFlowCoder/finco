// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The message box on «Tus tarjetas», rendered in headless Chrome at phone widths. Only a renderer sees whether the panel
// that opens above the clip can be reached, and whether «Enviar» lines up with the text field: the HTML is the same either
// way. All synthetic: the tests/fixtures/tablero-hogar home in a temp dir and an invented administrator.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { conHogar } from "../../tests/herramientas/board-household.mjs";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";

const ADMINISTRATOR = { login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" };
const administratorJudge = (m, r, c) => ({ ok: juzgarPermisoHogar({ login: CUENTA_SINT, metodo: m, ruta: r, cuerpo: c }, [ADMINISTRATOR]).ok, clase: claseDeRuta(m, r, c) });

// `click()` on the summary runs the activation a tap runs. Then, for each control of the panel: whether its whole box is
// inside the screen, and whether the point at its centre, where a finger lands, belongs to it rather than to what lies behind.
const openTheClip = `<script>addEventListener("load", () => {
  const details = document.querySelector(".tj-clip details");
  details.querySelector("summary").click();
  const reach = (selector) => {
    const e = document.querySelector(selector);
    const r = e.getBoundingClientRect();
    const onScreen = r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    const hit = onScreen ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return { onScreen, reached: !!hit && (hit === e || e.contains(hit)), hit: hit ? hit.tagName.toLowerCase() + (hit.className ? "." + String(hit.className).split(" ")[0] : "") : null };
  };
  parent.postMessage({ view: window.name, open: details.open,
    picker: reach(".tj-clip input[name=pdf]"), note: reach(".tj-clip input[name=nota]"), send: reach(".tj-clip button[type=submit]") }, "*");
});</script>`;

// Where the text field and «Enviar» start and end on the screen: one row of the box, so both edges are shared.
const measureTheRow = `<script>addEventListener("load", () => {
  const edges = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
  parent.postMessage({ view: window.name, field: edges(".tj-caja .tj-campo"), send: edges(".tj-caja .tj-enviar") }, "*");
});</script>`;

/** The «Tus tarjetas» page as the invented administrator's phone shows it. */
function administratorsPhonePage(app) {
  const page = app({ quien: "titular:d-1", via: "hogar", cfoVisit: {} })("GET", RUTAS.tarjetas).cuerpo;
  return caraDelHogar(page, { persona: { nombre: ADMINISTRATOR.nombre, rol: ADMINISTRATOR.rol }, clase: administratorJudge });
}

test("on the phone whoever administers taps the clip and reaches the PDF picker, the note and «Subir el PDF», at 390 and 320 px", async (t) => {
  await conHogar(async ({ dir, app }) => {
    const onTheirPhone = administratorsPhonePage(app);
    assert.match(onTheirPhone, /<form class="tj-clip"/, "the administrator's phone keeps the clip");
    const views = [{ view: "phone 390", html: onTheirPhone, width: 390, height: 844 }, { view: "phone 320", html: onTheirPhone, width: 320, height: 568 }];
    const reports = await frameReports(t, dir, views, openTheClip);
    if (!reports) return;
    for (const { view } of views) {
      const m = reports[view];
      assert.equal(m?.open, true, `${view}: the tap opens the clip`);
      for (const [control, name] of [["picker", "the PDF picker"], ["note", "the note"], ["send", "«Subir el PDF»"]]) {
        assert.ok(m[control].onScreen, `${view}: ${name} lies outside the screen`);
        assert.ok(m[control].reached, `${view}: a finger on ${name} lands on ${m[control].hit}`);
      }
    }
  });
});

test("on the phone «Enviar» lines up with the message box's text field, at 390 and 320 px", async (t) => {
  await conHogar(async ({ dir, app }) => {
    const onTheirPhone = administratorsPhonePage(app);
    const views = [{ view: "phone 390", html: onTheirPhone, width: 390, height: 844 }, { view: "phone 320", html: onTheirPhone, width: 320, height: 568 }];
    const reports = await frameReports(t, dir, views, measureTheRow);
    if (!reports) return;
    for (const { view } of views) {
      const { field, send } = reports[view];
      assert.ok(Math.abs(send.top - field.top) < 0.5, `${view}: «Enviar» starts ${send.top - field.top} px below the text field`);
      assert.ok(Math.abs(send.bottom - field.bottom) < 0.5, `${view}: «Enviar» ends ${send.bottom - field.bottom} px below the text field`);
    }
  });
});
