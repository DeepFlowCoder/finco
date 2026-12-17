#!/usr/bin/env node
// comprobar-publicada — lo que se mira DESPUÉS de publicar, en vivo, antes de dar la publicación por buena:
//   1. la API pública de GitHub lista la versión como publicada (no borrador);
//   2. el lector de la versión ANTERIOR (su propio código, la etiqueta anterior en otra carpeta) lee esa API y
//      recibe la oferta de la nueva: es lo que hará cada finco instalado cuando alguien presione «Buscar versión nueva»;
//   3. la página de descargas se arma con esa versión y cada archivo que ofrece responde 200, y dice que es sólo
//      para Apple silicon;
//   4. el dmg que baja cualquiera tiene la huella que se ensayó y la que se publicó junto a él.
// Sale 0 sólo si las cuatro cosas son ciertas; si no, la publicación queda en rojo con el motivo.
//
// Uso: node ops/dev/publicacion/comprobar-publicada.mjs --version vX.Y --previa vA.B --repo dueño/repo
//        --raiz-previa <carpeta con el código de vA.B> --huella <sha256 del dmg que se ensayó> [--dist <carpeta>]
// GITHUB_TOKEN (opcional) sube el límite de la API anónima, que las máquinas compartidas agotan.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { buildSite } from "../../../.github/pages/build.mjs";

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const falla = (paso, detalle = "") => { const e = new Error(`${paso}${detalle ? `: ${detalle}` : ""}`); e.paso = paso; throw e; };

export async function comprobarPublicada({ version, previa, repo, raizPrevia, huella, token, fetchFn = fetch, reintentos = 6, espera = 10000, decir = console.log }) {
  const api = `https://api.github.com/repos/${repo}`;
  // El token sólo viaja a la API de GitHub; las descargas públicas se piden sin él.
  const pedir = (url, o = {}) => fetchFn(url, token && url.startsWith("https://api.github.com/")
    ? { ...o, headers: { ...o.headers, authorization: `Bearer ${token}` } } : o);

  const lee = async (ruta) => { const r = await pedir(`${api}/${ruta}`, { headers: { accept: "application/vnd.github+json", "user-agent": "finco-publicacion" } }); if (!r.ok) falla("api-no-responde", `${ruta} ${r.status}`); return r.json(); };
  const release = await lee(`releases/tags/${version}`);
  if (release.tag_name !== version || release.draft || release.prerelease) falla("version-no-publicada", version);
  decir(`1/4 la API lista ${version} como publicada`);

  const { consultarOferta } = await import(pathToFileURL(join(raizPrevia, "scripts/lib/actualizar-paquete.mjs")).href);
  const commitPrevia = (await lee(`commits/${previa}`)).sha;
  const registro = { fase: "instalada", actual: { version: previa, commit: commitPrevia }, anterior: null };
  let oferta;
  // La API puede tardar unos segundos en mostrar la versión recién publicada en su lista.
  for (let i = 0; i < reintentos; i++) {
    oferta = await consultarOferta({ registro, chip: "arm64", fetchFn: pedir });
    if (oferta.estado === "lista" && oferta.version === version) break;
    if (i < reintentos - 1) await dormir(espera);
  }
  if (oferta.estado !== "lista" || oferta.version !== version) falla("la-anterior-no-la-ofrece", `${previa} lee estado ${oferta.estado}, versión ${oferta.version ?? "ninguna"}`);
  decir(`2/4 el lector de ${previa} recibe la oferta de ${version}`);

  const temp = mkdtempSync(join(tmpdir(), "finco-publicada-"));
  try {
    const dist = join(temp, "sitio");
    try { await buildSite(dist, release, pedir); } catch (e) { falla("pagina-de-descargas", e.message); }
    const pagina = readFileSync(join(dist, "download/index.html"), "utf8");
    const dmg = `https://github.com/${repo}/releases/download/${version}/finco-${version.slice(1)}-arm64.dmg`;
    if (!pagina.includes(`href="${dmg}"`)) falla("pagina-de-descargas", "no ofrece el dmg de esta versión");
    if (!pagina.includes("only. There is no installer for Intel Macs.")) falla("pagina-de-descargas", "no dice que es sólo para Apple silicon");
    decir("3/4 la página de descargas ofrece el dmg y dice que es sólo para Apple silicon");

    const bytes = Buffer.from(await (await pedir(dmg)).arrayBuffer());
    const publicada = /^([0-9a-f]{64})\s/.exec(await (await pedir(`${dmg}.sha256`)).text())?.[1];
    const real = createHash("sha256").update(bytes).digest("hex");
    if (real !== huella || real !== publicada) falla("huella-distinta", "el dmg que baja la gente no es el que se ensayó");
    decir("4/4 el dmg público tiene la huella que se ensayó y la que se publicó");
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
