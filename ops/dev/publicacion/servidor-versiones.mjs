// servidor-versiones — stands in for GitHub's public versions API, on this same machine, so the PREVIOUS version's
// finco.app is offered the new one BEFORE it is published (`FC_VERSIONES_FUENTE`, which `actualizar-paquete.mjs`
// accepts only if it points to http://127.0.0.1:<port>). It serves exactly what the reader asks for:
//   GET /api/releases?per_page=30          → [the version]
//   GET /api/releases/tags/<vX.Y>          → the version
//   GET /api/commits/<vX.Y>                → { sha }
//   GET /descargas/<vX.Y>/<file>           → the bytes of the file
// The version is presented as PUBLISHED (draft: false): it is the only way the reader offers it, and that is why this
// server never serves anyone but the rehearsal.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// A TREE of files is served with `python3 -m http.server` instead of opening a Node listener: the repository pins by
// test that a single file touches the network (the form receiver), and a rehearsal must not widen that surface.
// `-u`: through a pipe Python does not flush the port it prints in time. `/api/releases` is a directory with an
// `index.html` (the server delivers it after a redirect that fetch follows).

/**
 * @param {{ version:string, sha:string, notas:string, archivos:Record<string,string> }} v  `archivos`: name → path on disk.
 * @returns {Promise<{ puerto:number, fuente:string, cerrar:()=>Promise<void> }>}
 */
export async function servirVersiones({ version, sha, notas, archivos }) {
  const raiz = mkdtempSync(join(tmpdir(), "versiones-"));
  const escribe = (ruta, cuerpo) => { mkdirSync(join(raiz, ruta, ".."), { recursive: true }); writeFileSync(join(raiz, ruta), JSON.stringify(cuerpo)); };
  const proceso = spawn("python3", ["-I", "-u", "-m", "http.server", "0", "--bind", "127.0.0.1", "--directory", raiz], { stdio: ["ignore", "pipe", "pipe"] });
  const puerto = await new Promise((ok, no) => {
    let visto = "";
    const alLeer = (d) => { visto += d; const m = /port (\d+)/.exec(visto); if (m) ok(Number(m[1])); };
    proceso.stdout.on("data", alLeer); proceso.stderr.on("data", alLeer);
    proceso.on("error", no);
    proceso.on("exit", (c) => no(new Error(`servidor-de-versiones-salio-${c}`)));
  });
  const base = `http://127.0.0.1:${puerto}`;
  const release = {
    tag_name: version, draft: false, prerelease: false, body: notas,
    assets: Object.keys(archivos).map((name) => ({ name, state: "uploaded", browser_download_url: `${base}/descargas/${version}/${name}` })),
  };
  escribe(`api/releases/index.html`, [release]);
  escribe(`api/releases/tags/${version}/index.html`, release);
  escribe(`api/commits/${version}/index.html`, { sha });
  mkdirSync(join(raiz, "descargas", version), { recursive: true });
  for (const [nombre, ruta] of Object.entries(archivos)) symlinkSync(resolve(ruta), join(raiz, "descargas", version, nombre));
  return {
    puerto, fuente: base,
    cerrar: () => new Promise((ok) => { proceso.removeAllListeners("exit"); proceso.once("exit", () => { rmSync(raiz, { recursive: true, force: true }); ok(); }); proceso.kill("SIGTERM"); }),
  };
}
