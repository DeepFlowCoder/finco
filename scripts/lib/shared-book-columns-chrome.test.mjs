// tanda: lenta
// It opens Chrome through tests/herramientas/chrome-frames.mjs, which scripts/lib/tandas.mjs cannot see in this text.
// The people of a new shared book in «Crear otro hogar», in headless Chrome. The bug it keeps fixed: the titles «Nombre»
// and «Peso» show once above the rows, and «Peso» sat about one «Soy yo» to the right of the weight fields because the
// title row has no «Soy yo». Each title starts where its fields start, at the window's default width, in the 481–760 px
// layout and at a phone's width. All synthetic: an invented Mac in a temp dir, one household with invented people.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameReports } from "../../tests/herramientas/chrome-frames.mjs";
import { inTheWindow } from "../../tests/herramientas/stop-below-the-bar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";

const MAC = mkdtempSync(join(tmpdir(), "columnas-del-libro-"));
after(() => rmSync(MAC, { recursive: true, force: true }));
process.env.FC_CANDADOS_RAIZ = join(MAC, "candados");
process.env.FC_LISTA_INSTALACIONES = join(MAC, "lista", "instalaciones.json");

// The form waits folded and shows the book's people only with «Libro compartido» chosen, as the person leaves it.
const PROBE = `<script>addEventListener("load", () => {
  document.querySelector("#crear").open = true;
  document.querySelector("input[name=tipo][value=libro]").checked = true;
  const left = (el) => el.getBoundingClientRect().left;
  const [name, weight] = document.querySelectorAll(".hm-columnas span");
  parent.postMessage({ view: window.name, titles: [name.textContent, weight.textContent],
    name: left(name) - left(document.querySelector("[name=persona_1_nombre]")),
    weight: left(weight) - left(document.querySelector("[name=persona_1_peso]")) }, "*");
});</script>`;

test("a shared book's titles «Nombre» and «Peso» start where the name and weight fields start", async (t) => {
  const raiz = join(MAC, "casa-propia");
  mkdirSync(join(raiz, "data", "hogar"), { recursive: true, mode: 0o700 });
  guardarPersonas(join(raiz, "data", "hogar"), [{ login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  const page = await manejar({ metodo: "GET", ruta: RUTAS.hogares, cuerpo: {}, consulta: {},
    ctx: { rutas: { db: join(MAC, "sin-libro", "ledger.sqlite") }, raiz, bitacora: join(MAC, "asesor"), apagar() {}, hogarNuevo: { paquete: "/Applications/finco.app", pedir() {} } } });
  assert.equal(page.codigo, 200, page.cuerpo.slice(0, 300));
  const views = [1280, 600, 375].map((width) => ({ view: `${width} px`, html: inTheWindow(page.cuerpo), width, height: 900 }));
  const seen = await frameReports(t, MAC, views, PROBE);
  if (!seen) return;
  for (const { view } of views) {
    assert.deepEqual(seen[view]?.titles, ["Nombre", "Peso"], `${view}: the titles are there`);
    assert.ok(Math.abs(seen[view].name) < 1, `${view}: «Nombre» starts ${seen[view].name} px from the name fields`);
    assert.ok(Math.abs(seen[view].weight) < 1, `${view}: «Peso» starts ${seen[view].weight} px from the weight fields`);
  }
});
