#!/usr/bin/env node
// comprobar-publicada — what is checked AFTER publishing, live, before the publication counts as good:
//   1. GitHub's public API lists the version as published (not a draft);
//   2. the reader of the PREVIOUS version (its own code, the previous tag in another folder) reads that API and is
//      offered the new one: it is what every installed finco does when someone presses «Buscar versión nueva»;
//   3. the download page is built with that version and every file it offers answers 200, and it says the package
//      is for Apple silicon only;
//   4. the dmg anyone downloads has the hash that was rehearsed and the one published beside it.
// Exits 0 only if all four hold; otherwise the publication stays red with the reason.
//
// Usage: node ops/dev/publicacion/comprobar-publicada.mjs --version vX.Y --previa vA.B --repo owner/repo
//        --raiz-previa <folder with the code of vA.B> --huella <sha256 of the dmg that was rehearsed>
// GITHUB_TOKEN (optional) raises the anonymous API limit, which shared machines exhaust.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { buildSite } from "../../../.github/pages/build.mjs";
import { leerLlaves, verificarFirma } from "../../../scripts/lib/firma-version.mjs";

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const falla = (paso, detalle = "") => { const e = new Error(`${paso}${detalle ? `: ${detalle}` : ""}`); e.paso = paso; throw e; };

export async function comprobarPublicada({ version, previa, repo, raizPrevia, huella, token, fetchFn = fetch, reintentos = 6, espera = 10000, decir = console.log, llaves = leerLlaves(), verificarPrevia }) {
  const api = `https://api.github.com/repos/${repo}`;
  // The token travels only to GitHub's API; public downloads are requested without it.
  const pedir = (url, o = {}) => fetchFn(url, token && url.startsWith("https://api.github.com/")
    ? { ...o, headers: { ...o.headers, authorization: `Bearer ${token}` } } : o);

  const lee = async (ruta) => { const r = await pedir(`${api}/${ruta}`, { headers: { accept: "application/vnd.github+json", "user-agent": "finco-publicacion" } }); if (!r.ok) falla("api-no-responde", `${ruta} ${r.status}`); return r.json(); };
  const release = await lee(`releases/tags/${version}`);
  if (release.tag_name !== version || release.draft || release.prerelease) falla("version-no-publicada", version);
  decir(`1/5 la API lista ${version} como publicada`);

  const { consultarOferta } = await import(pathToFileURL(join(raizPrevia, "scripts/lib/actualizar-paquete.mjs")).href);
  const commitPrevia = (await lee(`commits/${previa}`)).sha;
  const registro = { fase: "instalada", actual: { version: previa, commit: commitPrevia }, anterior: null };
  let oferta;
  // The API can take a few seconds to list a version that was just published.
  for (let i = 0; i < reintentos; i++) {
    // Left unset, the previous reader judges signatures with its own shipped keys, as an installed copy does.
    oferta = await consultarOferta({ registro, chip: "arm64", fetchFn: pedir, ...(verificarPrevia ? { verificar: verificarPrevia } : {}) });
    if (oferta.estado === "lista" && oferta.version === version) break;
    if (i < reintentos - 1) await dormir(espera);
  }
  if (oferta.estado !== "lista" || oferta.version !== version) falla("la-anterior-no-la-ofrece", `${previa} lee estado ${oferta.estado}, versión ${oferta.version ?? "ninguna"}`);
  decir(`2/5 el lector de ${previa} recibe la oferta de ${version}`);

  const temp = mkdtempSync(join(tmpdir(), "finco-publicada-"));
  try {
    const dist = join(temp, "sitio");
    try { await buildSite(dist, release, pedir); } catch (e) { falla("pagina-de-descargas", e.message); }
    const pagina = readFileSync(join(dist, "download/index.html"), "utf8");
    const dmg = `https://github.com/${repo}/releases/download/${version}/finco-${version.slice(1)}-arm64.dmg`;
    if (!pagina.includes(`href="${dmg}"`)) falla("pagina-de-descargas", "no ofrece el dmg de esta versión");
    if (!pagina.includes("only. There is no installer for Intel Macs.")) falla("pagina-de-descargas", "no dice que es sólo para Apple silicon");
    decir("3/5 la página de descargas ofrece el dmg y dice que es sólo para Apple silicon");

    const bytes = Buffer.from(await (await pedir(dmg)).arrayBuffer());
    const publicada = /^([0-9a-f]{64})\s/.exec(await (await pedir(`${dmg}.sha256`)).text())?.[1];
    const real = createHash("sha256").update(bytes).digest("hex");
    if (real !== huella || real !== publicada) falla("huella-distinta", "el dmg que baja la gente no es el que se ensayó");
    decir("4/5 el dmg público tiene la huella que se ensayó y la que se publicó");
    // What people download is judged the way an installed copy judges it: with the keys of THIS version's code.
    try { verificarFirma({ textoFirma: await (await pedir(`${dmg}.sig`)).text(), version, nombre: `finco-${version.slice(1)}-arm64.dmg`, sha256: real, llaves }); }
    catch (e) { falla("firma-publica", e.codigo ?? e.message); }
    decir("5/5 la firma pública del dmg la hizo una llave que la app trae");
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { version: { type: "string" }, previa: { type: "string" }, repo: { type: "string" }, "raiz-previa": { type: "string" }, huella: { type: "string" } }, strict: true });
  const RE_V = /^v\d+\.\d+(?:\.\d+)?$/;
  if (!RE_V.test(o.version ?? "") || !RE_V.test(o.previa ?? "") || !/^[\w.-]+\/[\w.-]+$/.test(o.repo ?? "") || !o["raiz-previa"] || !/^[0-9a-f]{64}$/.test(o.huella ?? "")) {
    console.error("uso: comprobar-publicada --version vX.Y --previa vA.B --repo dueño/repo --raiz-previa <carpeta> --huella <sha256>"); process.exit(2);
  }
  try { await comprobarPublicada({ version: o.version, previa: o.previa, repo: o.repo, raizPrevia: o["raiz-previa"], huella: o.huella, token: process.env.GITHUB_TOKEN }); }
  catch (e) { console.error(`publicada: FALLÓ (${e.paso ?? "error"}) ${e.message}`); process.exit(1); }
}
