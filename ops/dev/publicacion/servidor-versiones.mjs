// servidor-versiones — stands in for GitHub's public versions API, on this same machine, so the PREVIOUS version's
// finco.app is offered the new one BEFORE it is published (`FC_VERSIONES_FUENTE`, which `actualizar-paquete.mjs`
// accepts only if it points to http://127.0.0.1:<port>). It serves exactly what the reader asks for:
//   GET /api/releases?per_page=30          → [the version]
//   GET /api/releases/tags/<vX.Y>          → the version
//   GET /api/commits/<vX.Y>                → { sha }
//   GET /descargas/<vX.Y>/<file>           → the bytes of the file
// The version is presented as PUBLISHED (draft: false): it is the only way the reader offers it, and that is why this
// server never serves anyone but the rehearsal.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";

// A plain Node listener on 127.0.0.1, named as the rehearsal's own exemption (`ENSAYO_EXENTO` in
// scripts/lib/onboarding-privacy.mjs): the network-surface test asserts that list apart from the form receiver's, so
// no listener hides from it. An earlier version spawned `python3 -m http.server` to avoid the test; that left a
// listener the test could not see.

/**
 * @param {{ version:string, sha:string, notas:string, archivos:Record<string,string> }} v  `archivos`: name → path on disk.
 * @returns {Promise<{ puerto:number, fuente:string, cerrar:()=>Promise<void> }>}
 */
export async function servirVersiones({ version, sha, notas, archivos }) {
  let base = "";
  const release = () => ({
    tag_name: version, draft: false, prerelease: false, body: notas,
    assets: Object.keys(archivos).map((name) => ({ name, state: "uploaded", browser_download_url: `${base}/descargas/${version}/${name}` })),
  });
  const json = (res, cuerpo) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(cuerpo)); };
  const servidor = createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://127.0.0.1");
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    if (pathname === "/api/releases") return json(res, [release()]);
    if (pathname === `/api/releases/tags/${version}`) return json(res, release());
    if (pathname === `/api/commits/${version}`) return json(res, { sha });
    const m = new RegExp(`^/descargas/${version.replace(/\./g, "\\.")}/([^/]+)$`).exec(pathname);
    const ruta = m && Object.hasOwn(archivos, decodeURIComponent(m[1])) ? archivos[decodeURIComponent(m[1])] : null;
    if (!ruta) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": "application/octet-stream" });
    createReadStream(ruta).pipe(res);
  });
  await new Promise((ok, no) => { servidor.once("error", no); servidor.listen(0, "127.0.0.1", ok); });
  const puerto = servidor.address().port;
  base = `http://127.0.0.1:${puerto}`;
  return { puerto, fuente: base, cerrar: () => new Promise((ok) => { servidor.close(() => ok()); servidor.closeAllConnections(); }) };
}
