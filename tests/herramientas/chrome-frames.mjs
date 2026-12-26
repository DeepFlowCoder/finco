// chrome-frames — renders pages of the local app in headless Chrome frames, each of its own size, and resolves what a
// script added to each page reports about it.
//
// Each view is a frame in one headless Chrome, because headless Chrome makes no window narrower than 500 px; a frame
// opened at a fragment scrolls to it as a tab does.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The frames' reports, in the host page's <output>: once it closes in what Chrome dumps, the page is all there is to read.
const REPORT = /<output>(.*?)<\/output>/s;
const BOUND_MS = 120000;

/**
 * Runs Chrome until it has dumped the host page, then ends it: `{ stdout, stderr, status, signal, error, dumped,
 * outlived }`, where `outlived` says the bound ended a Chrome that had not dumped the page.
 *
 * The page is taken at the dump, not at Chrome's exit: on a Mac with every core busy the dump came within 1.5 s while
 * the shutdown after it took up to 37 s, and Chrome 159 on macOS ends a shutdown over 10 s with exit code 2
 * (chrome/browser/shutdown_watchdog_mac.cc), so neither its time nor its exit status says anything about the page.
 */
function dumpOf(chrome, args, env) {
  return new Promise((resolve) => {
    // A group of its own, so that one signal ends the browser and the processes it starts for the pages, the GPU and
    // the network; the network one writes to the profile in `dir`, which the caller removes next.
    const child = spawn(chrome, args, { detached: true, stdio: ["ignore", "pipe", "pipe"], env });
    let stdout = "", stderr = "", error = null, dumped = false, outlived = false;
    const end = () => {
      try { process.kill(-child.pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; } // ESRCH: the group already exited.
    };
    const bound = setTimeout(() => { outlived = true; end(); }, BOUND_MS);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
      if (!dumped && REPORT.test(stdout)) { dumped = true; end(); }
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", (e) => { error = e; });
    // After a failed start too, 'close' follows 'error'.
    child.on("close", (status, signal) => { clearTimeout(bound); resolve({ stdout, stderr, status, signal, error, dumped, outlived }); });
  });
}

/**
 * Opens each view (`{ view, html, width, height, fragment }`, the fragment optional) in a Chrome frame of its own size
 * and resolves, by view, what `script` posted from it: a <script> element added to the page, which posts one object
 * with `view: window.name` to its parent. `switches` are added to Chrome's own. Resolves null after skipping the test
 * outside CI when Chrome is not installed. `dir` is a temporary folder for the frames and Chrome's profile.
 */
export async function frameReports(t, dir, views, script, switches = []) {
  const frames = views.map(({ view, html, width, height, fragment }, i) => {
    const file = join(dir, `frame-${i}.html`);
    writeFileSync(file, html.replace("</body>", `${script}</body>`));
    return `<iframe name="${view}" width="${width}" height="${height}" style="display:block;border:0" src="${pathToFileURL(file).href}${fragment ? `#${fragment}` : ""}"></iframe>`;
  });
  const host = join(dir, "frames.html");
  // The report is percent-encoded so the dumped DOM carries it with no HTML escaping to undo.
  writeFileSync(host, `<!doctype html><meta charset="utf-8"><body style="margin:0">${frames.join("")}<output></output><script>const views = {};
addEventListener("message", (e) => { views[e.data.view] = e.data; document.querySelector("output").textContent = encodeURIComponent(JSON.stringify(views)); });</script></body>`);
  const chrome = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome";
  // The window holds every frame, so none is an off-screen frame Chrome may throttle. The virtual-time budget lets the
  // frames' messages arrive before Chrome dumps the DOM.
  const height = views.reduce((sum, v) => sum + v.height, 0) + 200;
  const run = await dumpOf(chrome, ["--headless", "--disable-gpu", "--hide-scrollbars", "--disable-background-networking", "--disable-extensions",
    "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${join(dir, "chrome-profile")}`, `--window-size=1000,${height}`, ...switches,
    "--virtual-time-budget=10000", "--dump-dom", pathToFileURL(host).href], { ...process.env, HOME: dir });
  if (run.error?.code === "ENOENT" && !process.env.CI) { t.skip("Chrome is not installed"); return null; }
  assert.ifError(run.error);
  if (!run.dumped) {
    const lastLines = run.stderr.trim().split("\n").slice(-5).join("\n");
    assert.fail(run.outlived
      ? `Chrome did not dump the pages within ${BOUND_MS / 1000} s, so it hung before the dump: its shutdown is never waited for.`
        + ` The last lines it wrote:\n${lastLines}`
      : `Chrome must render the pages: it ended with ${run.signal ?? `exit code ${run.status}`} before it dumped them.`
        + ` The last lines it wrote:\n${lastLines}`);
  }
  const report = REPORT.exec(run.stdout)[1];
  assert.ok(report, "the frames reported");
  return JSON.parse(decodeURIComponent(report));
}
