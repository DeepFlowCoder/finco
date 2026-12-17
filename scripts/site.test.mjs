// Issue #11: the public site must work under the Pages project path without scripts or third-party resources,
// and offer only the Mac installers and checksums that the selected release actually published.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite, previewSite } from "../.github/pages/build.mjs";

const releases = "https://github.com/DeepFlowCoder/finco/releases";
const root = new URL("https://deepflowcoder.github.io/finco/");

function destination(t) {
  const temp = mkdtempSync(join(tmpdir(), "finco-site-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  return join(temp, "finco");
}

function preview(t, release) {
  const directory = destination(t);
  previewSite(directory, release);
  return directory;
}

function published(tag, ...names) {
  const assets = names.map(name => ({ name, state: "uploaded", browser_download_url: `${releases}/download/${tag}/${name}` }));
  return { tag_name: tag, draft: false, prerelease: false, assets };
}

// Read complete attributes, not href-like strings inside a title or a data-href. The site has no raw script or style blocks.
function* elements(html) {
  const tags = /<!--[\s\S]*?-->|<([a-z][\w:-]*)((?:[^'"<>]|"[^"]*"|'[^']*')*)>/gi;
  const attrs = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  for (const match of html.matchAll(tags)) {
    if (!match[1]) continue;
    const attributes = new Map();
    for (const [, key, double, single, bare] of match[2].matchAll(attrs)) {
      attributes.set(key.toLowerCase(), double ?? single ?? bare ?? "");
    }
    const text = html.slice(match.index + match[0].length).split("<", 1)[0].trim();
    yield { tag: match[1].toLowerCase(), attributes, text };
  }
}

function downloadLinks(html) {
  return [...elements(html)].filter(({ tag, attributes }) => tag === "a" && attributes.get("href")?.startsWith(releases))
    .map(({ text, attributes }) => [text, attributes.get("href")]);
}

function downloads(t, release) {
  return downloadLinks(readFileSync(join(preview(t, release), "download/index.html"), "utf8"));
}

test("before the first release the download page points to GitHub, not a guessed dmg", t => {
  assert.deepEqual(downloads(t, null), [["See releases on GitHub", releases]]);
});

test("an Apple-only release does not borrow the Intel installer of another version", t => {
  const release = published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256",
    "finco-1.4-x86_64.dmg", "finco-1.4-x86_64.dmg.sha256");
  assert.deepEqual(downloads(t, release), [
    ["Download for Apple silicon", release.assets[0].browser_download_url],
    ["Apple silicon", release.assets[1].browser_download_url],
    ["Release notes", `${releases}/tag/v1.5`],
  ]);
});

test("an Intel installer in a release is never offered: the page says finco is for Apple silicon only", t => {
  const release = published("v1.6", "finco-1.6-x86_64.dmg", "finco-1.6-arm64.dmg.sha256",
    "finco-1.6-arm64.dmg", "finco-1.6-x86_64.dmg.sha256");
  assert.deepEqual(downloads(t, release), [
    ["Download for Apple silicon", release.assets[2].browser_download_url],
    ["Apple silicon", release.assets[1].browser_download_url],
    ["Release notes", `${releases}/tag/v1.6`],
  ]);
  const page = readFileSync(join(preview(t, release), "download/index.html"), "utf8");
  assert.match(page, /finco is for Macs with Apple silicon \(M1 or later\) only\. There is no installer for Intel Macs\./);
  assert.doesNotMatch(page, /Download for Intel/);
});

test("a missing checksum or a link outside the release prevents publishing a broken main download", async t => {
  const release = published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256");
  const noNetwork = () => assert.fail("Invalid metadata must never reach the network");
  await assert.rejects(buildSite(destination(t), { ...release, assets: release.assets.slice(0, 1) }, noNetwork), /checksum/);
  release.assets[0].browser_download_url = `${releases}/latest`;
  await assert.rejects(buildSite(destination(t), release, noNetwork), /installer/);
});

test("no release, an empty listing or a missing public file cannot produce a Pages artifact", async t => {
  const directory = destination(t);
  for (const empty of [null, [], published("v1.5")]) {
    await assert.rejects(buildSite(directory, empty, () => assert.fail("No targets to check")), /release|installer/);
    assert.equal(existsSync(directory), false);
  }
  const release = published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256");
  for (const asset of release.assets) {
    const request = url => new Response(null, { status: url === asset.browser_download_url ? 404 : 200 });
    await assert.rejects(buildSite(directory, release, request), /Download unavailable \(404\)/);
    assert.equal(existsSync(directory), false);
  }
});

test("the production build checks every rendered installer and checksum before writing the site", async t => {
  const directory = destination(t);
  const release = published("v1.6", "finco-1.6-arm64.dmg", "finco-1.6-arm64.dmg.sha256",
    "finco-1.6-x86_64.dmg", "finco-1.6-x86_64.dmg.sha256");
  const checked = [];
  await buildSite(directory, release, (url, options) => {
    assert.equal(existsSync(directory), false);
    assert.equal(options.method, "HEAD");
    checked.push(url);
    return new Response(null, { status: 200 });
  });
  const links = downloadLinks(readFileSync(join(directory, "download/index.html"), "utf8"));
  const apple = release.assets.slice(0, 2).map(a => a.browser_download_url).sort();
  assert.deepEqual(checked.sort(), apple);
  assert.deepEqual(links.map(([, url]) => url).filter(url => url.includes("/download/")).sort(), checked);
});

function checkResource(directory, ref, from, outbound = false) {
  const url = new URL(ref, from);
  if (outbound && url.href.startsWith("https://github.com/DeepFlowCoder/finco/")) return;
  if (outbound && url.href === "https://github.com/DeepFlowCoder/finco") return;
  assert.ok(url.href.startsWith(root.href), `Unexpected resource: ${ref}`);
  const path = join(directory, url.pathname.slice(root.pathname.length), url.pathname.endsWith("/") ? "index.html" : "");
  const file = statSync(path);
  assert.ok(file.isFile() && file.size > 0, ref);
  if (url.hash) assert.ok([...elements(readFileSync(path, "utf8"))].some(e => e.attributes.get("id") === url.hash.slice(1)), ref);
}

function checkPage(directory, page, html) {
  const from = new URL(page, root);
  assert.doesNotMatch(html, /<script\b|\son\w+\s*=|javascript:|<iframe\b/i);
  for (const { tag, attributes } of elements(html)) {
    if (tag === "img") assert.ok(attributes.has("alt"), "Missing alt attribute");
    for (const key of ["src", "href", "poster"]) {
      if (attributes.has(key)) checkResource(directory, attributes.get(key), from, tag === "a" && key === "href");
    }
    if (attributes.has("srcset")) {
      for (const candidate of attributes.get("srcset").split(",")) checkResource(directory, candidate.trim().split(/\s+/)[0], from);
    }
  }
}

test("offline checks see single-quoted and bare targets, not attribute text inside other values", t => {
  const directory = preview(t, null);
  const links = `<A data-href="${releases}/latest" title="a > b" HREF = '${releases}'>Releases</A>`;
  assert.deepEqual(downloadLinks(links), [["Releases", releases]]);
  for (const html of ["<img src='missing.png' alt=''>", "<source SRCSET = 'media/finco.png 1x, missing.png 2x'>",
    "<a HREF = missing.png>Broken link</a>", "<video poster = 'missing.png'></video>"]) {
    assert.throws(() => checkPage(directory, "index.html", html), /ENOENT.*missing\.png/);
  }
});

test("both pages resolve their links and assets offline, including the dark images and local fonts", t => {
  const directory = preview(t, published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256"));
  for (const page of ["index.html", "download/index.html"]) checkPage(directory, page, readFileSync(join(directory, page), "utf8"));
  const css = readFileSync(join(directory, "site.css"), "utf8");
  assert.doesNotMatch(css, /@import/i);
  for (const [, ref] of css.matchAll(/url\(["']?([^"')]+)["']?\)/gi)) checkResource(directory, ref, new URL("site.css", root));
  for (const font of ["spacegrotesk", "jetbrainsmono"]) checkResource(directory, `fonts/${font}-OFL.txt`, root);
});
