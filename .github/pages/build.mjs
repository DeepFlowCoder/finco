import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";

const repository = "DeepFlowCoder/finco";
const releases = `https://github.com/${repository}/releases`;

function installers({ tag_name: tag, draft, prerelease, assets }) {
  if (draft || prerelease || typeof tag !== "string" || !/^v\d+\.\d+(?:\.\d+)?$/.test(tag)) {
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
  const apple = packageFor("arm64");
  const intel = packageFor("x86_64");
  if (!apple) throw new Error("Missing Apple silicon installer or checksum");
  return `<h2>Latest release · ${version}</h2>
      <a class="button" href="${apple}">Download for Apple silicon</a>
      ${intel ? `<a class="button secondary" href="${intel}">Download for Intel</a>` : "<p>This release is for Apple silicon (M1 or later) only.</p>"}
      <p class="note">SHA-256 checksums: <a href="${apple}.sha256">Apple silicon</a>${intel ? ` · <a href="${intel}.sha256">Intel</a>` : ""} · <a href="${releases}/tag/${tag}">Release notes</a></p>`;
}

export function buildSite(destination, release) {
  // Never reuse an artifact directory: a removed file must not survive the next deployment.
  mkdirSync(destination);
  cpSync(new URL("../../site/", import.meta.url), destination, { recursive: true });
  if (release === null) return;
  const page = join(destination, "download/index.html");
  const html = readFileSync(page, "utf8");
  const slot = /<!-- release -->[\s\S]*?<!-- \/release -->/;
  if (!slot.test(html)) throw new Error("Missing release slot in the download page");
  writeFileSync(page, html.replace(slot, installers(release)));
}

if (import.meta.main) {
  const BANDERAS = new Set();
  const args = parseArgsCLI("build", process.argv.slice(2), new Set(), BANDERAS);
  if (args._.length) throw new Error("Usage: node .github/pages/build.mjs");
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    signal: AbortSignal.timeout(30000),
  });
  // Before the first stable release GitHub returns 404. Keep the static Releases link, never guess a dmg.
  if (!response.ok && response.status !== 404) throw new Error(`GitHub releases: ${response.status}`);
  buildSite("dist", response.ok ? await response.json() : null);
}
