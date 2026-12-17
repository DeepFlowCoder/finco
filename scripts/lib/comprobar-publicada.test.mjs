// Intent: FINC-49: «tras publicar, el lector de la versión anterior lee la API en vivo y debe recibir la oferta de la
// nueva, y se verifica la página de descargas». Corre `comprobarPublicada` con el lector REAL de este repositorio
// (como `raizPrevia`) contra una API de GitHub inventada en memoria; cada fallo que debe atrapar se fabrica rompiendo una pieza.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { comprobarPublicada } from "../../ops/dev/publicacion/comprobar-publicada.mjs";
import { REPOSITORIO } from "./actualizar-paquete.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const DMG = Buffer.from("dmg inventado");
const HUELLA = createHash("sha256").update(DMG).digest("hex");
const NOTAS = `---
version: v1.9
desde: v1.8
hasta: ${"b".repeat(40)}
fecha: 2026-12-18
---

# v1.9 — 18 Dec 2026

## What's new

- Una novedad inventada.

## Fixes

- Un arreglo inventado.

Under the hood: 0 changes you don't see.
`;
const API = `https://api.github.com/repos/${REPOSITORIO}`;
const BAJADA = `https://github.com/${REPOSITORIO}/releases/download/v1.9`;

/** Una API de GitHub inventada: lo que hay publicado, y cómo romperla pieza por pieza. */
function mundo({ borrador = false, assets = ["finco-1.9-arm64.dmg", "finco-1.9-arm64.dmg.sha256"], bytes = DMG, notas = NOTAS, pagina200 = true } = {}) {
  const release = { tag_name: "v1.9", draft: borrador, prerelease: false, body: notas, assets: assets.map((name) => ({ name, state: "uploaded", browser_download_url: `${BAJADA}/${name}` })) };
  return async (url, opciones = {}) => {
    const r = (cuerpo, status = 200) => new Response(typeof cuerpo === "string" || Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo), { status });
    if (url === `${API}/releases/tags/v1.9`) return r(release);
    if (url === `${API}/releases?per_page=30`) return r([release]);
    if (url === `${API}/commits/v1.9`) return r({ sha: "c".repeat(40) });
    if (url === `${API}/commits/v1.8`) return r({ sha: "d".repeat(40) });
    if (url === `${BAJADA}/finco-1.9-arm64.dmg`) return opciones.method === "HEAD" ? r("", pagina200 ? 200 : 404) : r(bytes);
    if (url === `${BAJADA}/finco-1.9-arm64.dmg.sha256`) return opciones.method === "HEAD" ? r("", pagina200 ? 200 : 404) : r(`${HUELLA}  finco-1.9-arm64.dmg\n`);
    return r("", 404);
  };
}
const comprobar = (fetchFn, huella = HUELLA) => comprobarPublicada({ version: "v1.9", previa: "v1.8", repo: REPOSITORIO, raizPrevia: RAIZ, huella, fetchFn, reintentos: 1, espera: 0, decir: () => {} });

test("una versión publicada, ofrecida a su lector anterior, con página y huella correctas, pasa", async () => {
  await comprobar(mundo());
});

const rotas = {
  "sigue siendo borrador": [mundo({ borrador: true }), "version-no-publicada"],
  "no trae el dmg para el lector anterior": [mundo({ assets: ["finco-1.9-arm64.dmg.sha256"] }), "la-anterior-no-la-ofrece"],
  "trae notas que no son de esa versión": [mundo({ notas: NOTAS.replace("version: v1.9", "version: v1.7") }), "la-anterior-no-la-ofrece"],
  "no tiene el archivo que la página ofrece": [mundo({ pagina200: false }), "pagina-de-descargas"],
  "tiene otros bytes que los ensayados": [mundo({ bytes: Buffer.from("otro dmg") }), "huella-distinta"],
};
for (const [nombre, [mundoRoto, paso]] of Object.entries(rotas)) {
  test(`se rechaza una publicación que ${nombre}`, async () => {
    await assert.rejects(comprobar(mundoRoto), (e) => e.paso === paso);
  });
}

test("se rechaza una publicación cuya huella publicada no es la ensayada", async () => {
  await assert.rejects(comprobar(mundo(), "0".repeat(64)), (e) => e.paso === "huella-distinta");
});
