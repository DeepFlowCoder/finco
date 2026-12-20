import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";

const repository = "DeepFlowCoder/finco";
const releases = `https://github.com/${repository}/releases`;

function installers(release) {
  const { tag_name: tag, draft, prerelease, assets } = release ?? {};
  if (draft || prerelease || typeof tag !== "string" || !/^v\d+\.\d+(?:\.\d+)?$/.test(tag) || !Array.isArray(assets)) {
    throw new Error("Expected a stable finco release");
  }
  const version = tag.slice(1);
  // Only interpolate the validated version. Release titles, descriptions and arbitrary asset URLs are not HTML.
  function packageFor(chip) {
    const name = `finco-${version}-${chip}.dmg`;
    const url = `${releases}/download/${tag}/${name}`;
    const uploaded = suffix => assets.some(asset => asset.name === name + suffix &&
      asset.browser_download_url === url + suffix && asset.state === "uploaded");
    return uploaded("") && uploaded(".sha256") ? url : null;
  }
  // finco ships for Apple silicon only: Homebrew builds no Intel bottles, so an Intel installer is neither built nor
  // offered, and the page says so instead of leaving an Intel Mac to find out after downloading.
  const apple = packageFor("arm64");
  if (!apple) throw new Error("Missing Apple silicon installer or checksum");
  const html = `<h2>Latest release · ${version}</h2>
      <a class="button" href="${apple}">Download for Apple silicon</a>
      <p>finco is for Macs with Apple silicon (M1 or later) only. There is no installer for Intel Macs.</p>
      <p class="note">SHA-256 checksum: <a href="${apple}.sha256">Apple silicon</a> · <a href="${releases}/tag/${tag}">Release notes</a></p>`;
  return { html, files: [apple, `${apple}.sha256`] };
}

function writeSite(destination, links) {
  // Never reuse an artifact directory: a removed file must not survive the next deployment.
  mkdirSync(destination);
  cpSync(new URL("../../site/", import.meta.url), destination, { recursive: true });
  if (!links) return;
  const page = join(destination, "download/index.html");
  const html = readFileSync(page, "utf8");
  const slot = /<!-- release -->[\s\S]*?<!-- \/release -->/;
  if (!slot.test(html)) throw new Error("Missing release slot in the download page");
  writeFileSync(page, html.replace(slot, links.html));
}

export function previewSite(destination, release) {
  writeSite(destination, release === null ? null : installers(release));
}

export async function buildSite(destination, release, request = fetch) {
  const links = installers(release);
  for (const url of links.files) {
    const response = await request(url, { method: "HEAD", signal: AbortSignal.timeout(30000) });
    if (response.status !== 200) throw new Error(`Download unavailable (${response.status}): ${url}`);
  }
  writeSite(destination, links);
  return links.files;
}

if (import.meta.main) {
  const BANDERAS = new Set();
  const args = parseArgsCLI("build", process.argv.slice(2), new Set(), BANDERAS);
  if (args._.length) throw new Error("Usage: node .github/pages/build.mjs < release.json");
  const files = await buildSite("dist", JSON.parse(readFileSync(0, "utf8")));
  for (const url of files) console.log(`Verified HTTP 200: ${url}`);
}
