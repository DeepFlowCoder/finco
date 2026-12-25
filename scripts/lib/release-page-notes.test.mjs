// The GitHub release page shows the notes a person reads, and installed finco still finds the version there.
// Intent: before the v1.7 tag, the page `release.yml` publishes drops the technical record and the receipt links,
// whose relative paths do not open from a release page. The front matter stays, because every finco already
// installed takes the version from the top of the release body and skips a version without it.
// SYNTHETIC: the network is a stand-in that serves one release; the notes are the tracked `releases/*.md`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { notasParaPersonas, releasePageNotes } from "./novedades.mjs";
import { leerCabeceraDeVersion } from "./version.mjs";
import { consultarOferta, fuenteDeVersiones } from "./actualizar-paquete.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const notesOf = (version) => readFileSync(join(RAIZ, "releases", `${version}.md`), "utf8");
const VERSIONS = readdirSync(join(RAIZ, "releases")).filter((f) => /^v[\d.]+\.md$/.test(f)).map((f) => f.slice(0, -3));

test("every tracked note loses its technical record and receipt links, and keeps its front matter and bullets", () => {
  assert.ok(VERSIONS.includes("v1.6"), "the English notes are among the tracked ones");
  for (const version of VERSIONS) {
    const notes = notesOf(version);
    const page = releasePageNotes(notes);
    assert.doesNotMatch(page, /^## (?:Technical record|Registro técnico)$/m, version);
    assert.doesNotMatch(page, /receipts\//, version);
    assert.deepEqual(leerCabeceraDeVersion(page), leerCabeceraDeVersion(notes), version);
    assert.deepEqual(notasParaPersonas(page), notasParaPersonas(notes), version);
  }
  const page = releasePageNotes(notesOf("v1.6"));
  assert.ok(page.startsWith("---\nversion: v1.6\n"));
  assert.match(page, /^- A full meeting started from the weekly page now respects the envelope limit shown on its button\.$/m);
  assert.ok(page.endsWith("\nUnder the hood: 0 changes you don't see.\n"));
});

test("notes the app could not read are refused, so the workflow publishes nothing", () => {
  const notes = notesOf("v1.6");
  assert.throws(() => releasePageNotes(notes.replace(/^---\n[\s\S]*?\n---\n/, "")), /notas-cabecera-invalida/);
  assert.throws(() => releasePageNotes(notes.replace("## What's new", "## Technical record\n\n## What's new")), /notas-por-dentro-ausente/);
});

test("installed finco offers a version whose release body is the page, with the same notes", async () => {
  const fuente = fuenteDeVersiones({});
  const notes = notesOf("v1.6");
  const dmg = "finco-1.6-arm64.dmg";
  // Part of what `release.yml` appends after the page: the install steps and the checksums.
  const body = `${releasePageNotes(notes)}\n## Install\n\nOpen the .dmg and drag finco to Applications.\n\n## SHA256 checksums\n\n\`\`\`\n${"0".repeat(64)}  ${dmg}\n\`\`\`\n`;
  const release = { tag_name: "v1.6", draft: false, prerelease: false, body,
    assets: [dmg, `${dmg}.sha256`, `${dmg}.sig`].map((name) => ({ name, browser_download_url: `${fuente.descargas}/v1.6/${name}` })) };
  const commit = "c".repeat(40);
  const fetchFn = async (url) => {
    if (url === `${fuente.api}/releases?per_page=30`) return new Response(JSON.stringify([release]));
    if (url === `${fuente.api}/commits/v1.6`) return new Response(JSON.stringify({ sha: commit }));
    if (url.endsWith(".sha256")) return new Response(`${"0".repeat(64)}  ${dmg}\n`);
    if (url.endsWith(".sig")) return new Response("{}");
    return new Response("", { status: 404 });
  };
  const registro = { fase: "instalada", actual: { version: "v1.5", commit: "a".repeat(40) }, anterior: null };
  const offer = await consultarOferta({ registro, chip: "arm64", fetchFn, fuente, verificar: () => ({}) });
  assert.equal(offer.estado, "lista");
  assert.equal(offer.version, "v1.6");
  assert.equal(offer.commit, commit);
  assert.deepEqual(offer.omitidas, []);
  assert.deepEqual(notasParaPersonas(offer.notas), notasParaPersonas(notes));
});
