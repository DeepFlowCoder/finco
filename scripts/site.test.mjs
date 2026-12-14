// Issue #11: the public site must work under the Pages project path without scripts or third-party resources,
// and offer only the Mac installers and checksums that the selected release actually published.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../.github/pages/build.mjs";

const releases = "https://github.com/DeepFlowCoder/finco/releases";
const root = new URL("https://deepflowcoder.github.io/finco/");

function build(t, release) {
  const temp = mkdtempSync(join(tmpdir(), "finco-site-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const directory = join(temp, "finco");
  buildSite(directory, release);
  return directory;
}

function published(tag, ...names) {
  const assets = names.map(name => ({ name, state: "uploaded", browser_download_url: `${releases}/download/${tag}/${name}` }));
  return { tag_name: tag, draft: false, prerelease: false, assets };
}

function downloads(t, release) {
  const html = readFileSync(join(build(t, release), "download/index.html"), "utf8");
  return [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)]
    .filter(([, href]) => href.startsWith(releases))
    .map(([, href, label]) => [label, href]);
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

test("a release with both chips pairs each download with the right checksum", t => {
  const release = published("v1.6", "finco-1.6-x86_64.dmg", "finco-1.6-arm64.dmg.sha256",
    "finco-1.6-arm64.dmg", "finco-1.6-x86_64.dmg.sha256");
  assert.deepEqual(downloads(t, release), [
    ["Download for Apple silicon", release.assets[2].browser_download_url],
    ["Download for Intel", release.assets[0].browser_download_url],
    ["Apple silicon", release.assets[1].browser_download_url],
    ["Intel", release.assets[3].browser_download_url],
    ["Release notes", `${releases}/tag/v1.6`],
  ]);
});

test("a missing checksum or a link outside the release prevents publishing a broken main download", t => {
  const release = published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256");
  assert.throws(() => build(t, { ...release, assets: release.assets.slice(0, 1) }), /checksum/);
  release.assets[0].browser_download_url = `${releases}/latest`;
  assert.throws(() => build(t, release), /installer/);
});

test("both pages resolve their links and assets offline, including the dark images and local fonts", t => {
  const directory = build(t, published("v1.5", "finco-1.5-arm64.dmg", "finco-1.5-arm64.dmg.sha256"));
  function check(ref, from, outbound = false) {
    const url = new URL(ref, from);
    if (outbound && url.href.startsWith("https://github.com/DeepFlowCoder/finco/")) return;
    if (outbound && url.href === "https://github.com/DeepFlowCoder/finco") return;
    assert.ok(url.href.startsWith(root.href), `Unexpected resource: ${ref}`);
    const path = join(directory, url.pathname.slice(root.pathname.length), url.pathname.endsWith("/") ? "index.html" : "");
    assert.ok(statSync(path).isFile() && statSync(path).size > 0, ref);
    if (url.hash) assert.ok(readFileSync(path, "utf8").includes(`id="${url.hash.slice(1)}"`), ref);
  }
  for (const page of ["index.html", "download/index.html"]) {
    const html = readFileSync(join(directory, page), "utf8");
    const from = new URL(page, root);
    assert.doesNotMatch(html, /<script\b|\son\w+\s*=|javascript:|<iframe\b/i);
    for (const [tag] of html.matchAll(/<[a-z][^>]*>/gi)) {
      if (/^<img\b/i.test(tag)) assert.match(tag, /\balt="[^"]*"/i);
      for (const [, ref] of tag.matchAll(/\b(?:src|href|poster)="([^"]*)"/gi)) check(ref, from, /^<a\b/i.test(tag));
      for (const [, set] of tag.matchAll(/\bsrcset="([^"]+)"/gi)) {
        for (const candidate of set.split(",")) check(candidate.trim().split(/\s+/)[0], from);
      }
    }
  }
  const css = readFileSync(join(directory, "site.css"), "utf8");
  assert.doesNotMatch(css, /@import/i);
  for (const [, ref] of css.matchAll(/url\(["']?([^"')]+)["']?\)/gi)) check(ref, new URL("site.css", root));
  for (const font of ["spacegrotesk", "jetbrainsmono"]) check(`fonts/${font}-OFL.txt`, root);
});
