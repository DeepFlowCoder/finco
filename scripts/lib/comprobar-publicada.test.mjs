// Intent: FINC-49: «after publishing, the previous version's reader reads the live API and must be offered the new
// one, and the download page is verified». It runs `comprobarPublicada` with this repository's REAL reader
// (as `raizPrevia`) against a GitHub API invented in memory; each failure it must catch is made by breaking one piece.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { fileURLToPath } from "node:url";
import { comprobarPublicada } from "../../ops/dev/publicacion/comprobar-publicada.mjs";
import { REPOSITORIO } from "./actualizar-paquete.mjs";
import { leerLlaves, verificarFirma } from "./firma-version.mjs";
import { idDeLlave, mensajeFirmado } from "./firma-formato.mjs";
import { textoDeFirma } from "../../ops/dev/firma/formato-dev.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
// A real P-256 key the "app" trusts; `firma` is what the maintainer's Mac attached to the draft.
const par = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const spki = par.publicKey.export({ type: "spki", format: "der" }).toString("base64");
const carpeta = mkdtempSync(join(tmpdir(), "publicada-llaves-"));
writeFileSync(join(carpeta, "k.json"), JSON.stringify({ formato: 1, llaves: [{ id: idDeLlave(spki), papel: "enclave", spki }] }));
const LLAVES = leerLlaves(join(carpeta, "k.json"));
rmSync(carpeta, { recursive: true });
const firmaDe = (sha256) => textoDeFirma(idDeLlave(spki), sign("sha256", mensajeFirmado({ version: "v1.9", nombre: "finco-1.9-arm64.dmg", sha256 }), { key: par.privateKey, dsaEncoding: "der" }));
const API = `https://api.github.com/repos/${REPOSITORIO}`;
const BAJADA = `https://github.com/${REPOSITORIO}/releases/download/v1.9`;

/** An invented GitHub API: what is published, and how to break it piece by piece. */
function mundo({ borrador = false, assets = ["finco-1.9-arm64.dmg", "finco-1.9-arm64.dmg.sha256", "finco-1.9-arm64.dmg.sig"], bytes = DMG, firma = firmaDe(HUELLA), notas = NOTAS, pagina200 = true } = {}) {
  const release = { tag_name: "v1.9", draft: borrador, prerelease: false, body: notas, assets: assets.map((name) => ({ name, state: "uploaded", browser_download_url: `${BAJADA}/${name}` })) };
  return async (url, opciones = {}) => {
    const r = (cuerpo, status = 200) => new Response(typeof cuerpo === "string" || Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo), { status });
    if (url === `${API}/releases/tags/v1.9`) return r(release);
    if (url === `${API}/releases?per_page=30`) return r([release]);
    if (url === `${API}/commits/v1.9`) return r({ sha: "c".repeat(40) });
    if (url === `${API}/commits/v1.8`) return r({ sha: "d".repeat(40) });
    if (url === `${BAJADA}/finco-1.9-arm64.dmg`) return opciones.method === "HEAD" ? r("", pagina200 ? 200 : 404) : r(bytes);
    if (url === `${BAJADA}/finco-1.9-arm64.dmg.sha256`) return opciones.method === "HEAD" ? r("", pagina200 ? 200 : 404) : r(`${HUELLA}  finco-1.9-arm64.dmg\n`);
    if (url === `${BAJADA}/finco-1.9-arm64.dmg.sig`) return r(firma);
    return r("", 404);
  };
}
const comprobar = (fetchFn, huella = HUELLA) => comprobarPublicada({ version: "v1.9", previa: "v1.8", repo: REPOSITORIO, raizPrevia: RAIZ, huella, fetchFn, llaves: LLAVES, verificarPrevia: (d) => verificarFirma({ ...d, llaves: LLAVES }), reintentos: 1, espera: 0, decir: () => {} });

test("a published version, offered to its previous reader, with a correct page and hash, passes", async () => {
  await comprobar(mundo());
});

const rotas = {
  "is still a draft": [mundo({ borrador: true }), "version-no-publicada"],
  "has no dmg for the previous reader": [mundo({ assets: ["finco-1.9-arm64.dmg.sha256"] }), "la-anterior-no-la-ofrece"],
  "carries notes that are not of that version": [mundo({ notas: NOTAS.replace("version: v1.9", "version: v1.7") }), "la-anterior-no-la-ofrece"],
  "lacks the file the page offers": [mundo({ pagina200: false }), "pagina-de-descargas"],
  "carries a signature over other bytes": [mundo({ firma: firmaDe("1".repeat(64)) }), "la-anterior-no-la-ofrece"],
  "has other bytes than the rehearsed ones": [mundo({ bytes: Buffer.from("otro dmg") }), "huella-distinta"],
};
for (const [nombre, [mundoRoto, paso]] of Object.entries(rotas)) {
  test(`a publication that ${nombre} is rejected`, async () => {
    await assert.rejects(comprobar(mundoRoto), (e) => e.paso === paso);
  });
}

test("a publication whose published hash is not the rehearsed one is rejected", async () => {
  await assert.rejects(comprobar(mundo(), "0".repeat(64)), (e) => e.paso === "huella-distinta");
});

// A previous version released before the offer checked signatures accepts any .sig; the public signature is then judged only here.
test("a publication whose signature covers other bytes is rejected at the public signature step when the previous reader accepts every signature", async () => {
  const aceptaTodo = () => ({});
  await assert.rejects(comprobarPublicada({ version: "v1.9", previa: "v1.8", repo: REPOSITORIO, raizPrevia: RAIZ, huella: HUELLA, fetchFn: mundo({ firma: firmaDe("1".repeat(64)) }),
    llaves: LLAVES, verificarPrevia: aceptaTodo, reintentos: 1, espera: 0, decir: () => {} }), (e) => e.paso === "firma-publica");
});
