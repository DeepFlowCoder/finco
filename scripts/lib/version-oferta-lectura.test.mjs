// Novedades must use the package's recorded recovery state, not the last release check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardarOferta, leerOferta } from "./version-ofertas.mjs";
import { paginaNovedades } from "./app-local/pantallas/novedades.mjs";

const SHA_ACTUAL = "a".repeat(40);
const SHA_ANTERIOR = "b".repeat(40);

function hogar(t, registro) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-ofertas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "data"), { recursive: true });
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(registro));
  return raiz;
}
const instalada = { formato: 1, fase: "instalada", actual: { version: "v1.4", commit: SHA_ACTUAL }, anterior: null, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
const cortada = { formato: 1, fase: "instalando", actual: { version: "v1.5", commit: "c".repeat(40) },
  anterior: { version: "v1.4", commit: SHA_ACTUAL, punto: "20261201-000000" }, servicios: [], restaurar: false, instalada_en: "2026-12-01T00:00:00.000Z" };
const oferta = (extra) => ({ formato: 1, estado: "a-medias", leida_en: "2026-12-02T00:00:00.000Z", actual: { version: "v1.5", commit: "c".repeat(40) },
  puede_volver: true, omitidas: [], modo: "paquete", ...extra });

test("a cut install still offers Volver: the offer reader keeps puede_volver when a previous version is saved", (t) => {
  const raiz = hogar(t, cortada);
  guardarOferta(raiz, oferta({}));
  const leida = leerOferta(raiz);
  assert.equal(leida.puede_volver, true);
  const html = paginaNovedades({ novedades: { versiones: [], instalada: { estado: "a-medias", version: "v1.5", desde: "2026-12-01" }, oferta: leida } });
  assert.match(html, /href="finco-ventana:volver"/);
});

test("without a saved previous version the offer does not offer Volver, whatever the stored flag says", (t) => {
  const raiz = hogar(t, instalada);
  guardarOferta(raiz, oferta({ estado: "al-dia", puede_volver: true, actual: { version: "v1.4", commit: SHA_ACTUAL } }));
  assert.equal(leerOferta(raiz).puede_volver, false);
});

test("a stored flag that says no does not hide Volver when the record keeps a previous version", (t) => {
  const raiz = hogar(t, instalada0conAnterior());
  guardarOferta(raiz, oferta({ estado: "al-dia", puede_volver: false, actual: { version: "v1.4", commit: SHA_ACTUAL } }));
  assert.equal(leerOferta(raiz).puede_volver, true);
});

test("an «a medias» offer does not survive a finished install", (t) => {
  const raiz = hogar(t, instalada0conAnterior());
  guardarOferta(raiz, oferta({ estado: "a-medias", actual: { version: "v1.4", commit: SHA_ACTUAL } }));
  assert.equal(leerOferta(raiz), null);
});

function instalada0conAnterior() {
  return { ...instalada, anterior: { version: "v1.3", commit: SHA_ANTERIOR, punto: "20261130-000000", historial: null } };
}

test("an offer the retired git engine wrote, with the same version and commit, is not shown", (t) => {
  const raiz = hogar(t, instalada);
  const { modo: _sinModo, ...sinModo } = oferta({ estado: "al-dia", puede_volver: false, actual: { version: "v1.4", commit: SHA_ACTUAL } });
  guardarOferta(raiz, sinModo);
  assert.equal(leerOferta(raiz), null);
});

test("a pending install shows «a medias» even when the saved offer reads a version", (t) => {
  const raiz = hogar(t, cortada);
  guardarOferta(raiz, { formato: 1, estado: "lista", leida_en: "2026-12-02T00:00:00.000Z", actual: { version: "v1.5", commit: "c".repeat(40) },
    puede_volver: true, omitidas: [], modo: "paquete", version: "v1.6", commit: "d".repeat(40), notas: "x" });
  assert.equal(leerOferta(raiz).estado, "a-medias");
});

test("Novelties explains a skipped release using the package reader's reason", (t) => {
  const raiz = hogar(t, instalada);
  guardarOferta(raiz, oferta({ estado: "al-dia", actual: instalada.actual, omitidas: [{ version: "v1.5", motivo: "sin-paquete" }] }));
  const html = paginaNovedades({ novedades: { versiones: [], instalada, oferta: leerOferta(raiz) } });
  assert.match(html, /v1\.5 no se ofrece: falta el instalador para esta Mac o el archivo que permite comprobarlo/);
});

// Intent: «Novedades stops calling notes «aprobadas» and says the package is signed» and «flag a version that did not come
// through the engine» (FINC-212, part ofertas-firmadas, N2 and N5).
const notasOfrecidas = { version: "v1.5", nuevos: ["Algo nuevo"], arreglos: [], por_dentro: 1 };
const sinMarcas = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("an offered version says its package is signed and that the notes are not, and never calls them approved", () => {
  const html = paginaNovedades({ novedades: { versiones: [], ilegibles: 0, instalada: { estado: "instalada", version: "v1.4", desde: "2026-12-01" },
    oferta: { estado: "lista", version: "v1.5", notas: notasOfrecidas, omitidas: [], puede_volver: false } } });
  const texto = sinMarcas(html);
  assert.match(texto, /paquete firmado/);
  assert.match(texto, /La firma cubre el paquete, no las notas/);
  assert.doesNotMatch(texto, /aprobad/i);
});

test("a release ruled out by its signature says so in words", () => {
  const html = paginaNovedades({ novedades: { versiones: [], ilegibles: 0, instalada: { estado: "instalada", version: "v1.4", desde: "2026-12-01" },
    oferta: { estado: "al-dia", omitidas: [{ version: "v1.6", motivo: "firma-invalida" }], puede_volver: false } } });
  assert.match(sinMarcas(html), /v1\.6 no se ofrece: su firma no es la del autor de finco o no corresponde al paquete publicado/);
});

test("Novedades flags an installed version that was copied over the app, and says nothing for one the engine installed", async (t) => {
  const { novedades } = await import("./acciones/novedades.mjs");
  const marcada = hogar(t, { ...instalada, fuera_del_motor: true });
  const limpia = hogar(t, instalada);
  const dicha = (raiz) => sinMarcas(paginaNovedades({ novedades: novedades.ver({ raiz, codigo: raiz }) }));
  assert.match(dicha(marcada), /no llegó por «Buscar versión nueva»: se copió a mano sobre la app y finco no comprobó su firma/);
  assert.doesNotMatch(dicha(limpia), /no llegó por «Buscar versión nueva»/);
});
