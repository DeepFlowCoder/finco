import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { novedades } from "./acciones/novedades.mjs";
import { conVersionEnCabeza } from "./app-local/pantallas/marco.mjs";
import { paginaNovedades } from "./app-local/pantallas/novedades.mjs";
import { guardarOferta } from "./version-ofertas.mjs";

function householdWithOffer(t, fase) {
  const root = mkdtempSync(join(tmpdir(), "finco-window-offer-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "data"), { mode: 0o700 });
  const actual = { version: "v1.4", commit: "a".repeat(40) }, date = "2026-12-01T10:00:00Z";
  const anterior = { version: "v1.3", commit: "b".repeat(40), punto: "20261201-000000", historial: null };
  writeFileSync(join(root, "data/version-instalada.json"), JSON.stringify({ formato: 1, fase, actual, anterior, servicios: [], instalada_en: date }), { mode: 0o600 });
  guardarOferta(root, { formato: 1, modo: "paquete", estado: "lista", actual, version: "v1.5", commit: "c".repeat(40),
    notas: readFileSync(new URL("../../releases/v1.5.md", import.meta.url), "utf8"), leida_en: date, puede_volver: true, omitidas: [] });
  return root;
}

// The server sends the same page to a browser and the Mac window. Only layout in a renderer
// can tell which links are actually available when WebKit applies its document marker.
function observeBothViews(t, root) {
  const model = novedades.ver({ raiz: root, codigo: root, conOferta: true });
  const page = conVersionEnCabeza(paginaNovedades({ novedades: model }), model.instalada, model.oferta);
  const observe = `<script>
    const read = () => ({
      links: [...document.querySelectorAll('a[href^="finco-ventana:"]')].filter(a => a.getClientRects().length).map(a => a.getAttribute('href')),
      text: document.body.innerText
    });
    const browser = read();
    document.documentElement.setAttribute('data-ventana', '1');
    const result = JSON.stringify([browser, read()]);
    document.body.replaceChildren(Object.assign(document.createElement('output'), { textContent: result }));
  </script>`;
  const filename = join(root, "view.html");
  writeFileSync(filename, page.replace("</body>", `${observe}</body>`));
  const chrome = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome";
  // The bound only turns a hung Chrome into a named failure; it is not a speed check. In the slow job the
  // first Chrome start on a fresh GitHub runner took 1 to 12 s, once over 30 s, and later starts about 1 s.
  // Two hung launches at this bound still end inside the slow job's 15-minute limit.
  // --test-type: Chrome on macOS ends a shutdown that takes over 10 s with exit code 2 («Teardown watchdog expired»,
  // chrome/browser/shutdown_watchdog_mac.cc in Chrome 159), after it has already dumped the DOM, and a loaded Mac takes
  // that long. The watchdog stands down for a test harness, which this is.
  const run = spawnSync(chrome, ["--headless", "--test-type", "--disable-gpu", "--disable-background-networking", "--disable-extensions",
    "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${join(root, "profile")}`, "--dump-dom", pathToFileURL(filename).href],
  { encoding: "utf8", timeout: 120000, env: { ...process.env, HOME: root } });
  if (run.error?.code === "ENOENT" && !process.env.CI) { t.skip("Chrome is not installed"); return null; }
  assert.ifError(run.error);
  assert.equal(run.status, 0, `Chrome must render the local fixture. The last lines it wrote:\n${run.stderr.trim().split("\n").slice(-5).join("\n")}`);
  const rendered = run.stdout.match(/<output>(.*?)<\/output>/s);
  assert.ok(rendered, "both document states were observed");
  return JSON.parse(rendered[1]);
}

test("the same installable offer shows its actions only in the Mac window, with or without git metadata", (t) => {
  const root = householdWithOffer(t, "instalada");
  for (const withGit of [false, true]) {
    if (withGit) mkdirSync(join(root, ".git"));
    const views = observeBothViews(t, root);
    if (!views) return;
    const [browser, window] = views;
    for (const view of views) assert.match(view.text, /v1\.5 está lista/);
    assert.deepEqual(browser.links, []);
    assert.deepEqual(window.links, ["finco-ventana:instalar?v=v1.5", "finco-ventana:instalar?v=v1.5", "finco-ventana:buscar", "finco-ventana:volver"]);
  }
});

test("a pending change offers recovery advice only where Volver is available", (t) => {
  const root = householdWithOffer(t, "instalando");
  const views = observeBothViews(t, root);
  if (!views) return;
  const [browser, window] = views;
  assert.match(browser.text, /La vuelta no está disponible en esta vista/);
  assert.doesNotMatch(browser.text, /Puedes volver a la versión anterior/);
  assert.deepEqual(browser.links, []);
  assert.match(window.text, /Puedes volver a la versión anterior/);
  assert.doesNotMatch(window.text, /La vuelta no está disponible en esta vista/);
  assert.ok(window.links.includes("finco-ventana:volver"));
});
