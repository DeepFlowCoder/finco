// servidor-versiones — se hace pasar por la API pública de versiones de GitHub, en esta misma máquina, para que el
// finco.app de la versión ANTERIOR reciba la oferta de la nueva ANTES de publicarla (`FC_VERSIONES_FUENTE`, que
// `actualizar-paquete.mjs` sólo acepta si apunta a http://127.0.0.1:<puerto>). Sirve exactamente lo que el lector pide:
//   GET /api/releases?per_page=30          → [la versión]
//   GET /api/releases/tags/<vX.Y>          → la versión
//   GET /api/commits/<vX.Y>                → { sha }
//   GET /descargas/<vX.Y>/<archivo>        → los bytes del archivo
// La versión se presenta como PUBLICADA (draft: false): es el único modo de que el lector la ofrezca, y por eso este
// servidor jamás sirve a nadie más que al ensayo.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Se sirve un ÁRBOL de archivos con `python3 -m http.server` en vez de abrir un listener en Node: el repo acota por
// prueba que un solo archivo toque la red (el receptor del formulario) y un ensayo no debe ensanchar esa superficie.
// `-u`: con tubería Python no suelta a tiempo el puerto que imprime. `/api/releases` es un directorio con `index.html` (el servidor lo entrega tras una redirección que fetch sigue).

/**
 * @param {{ version:string, sha:string, notas:string, archivos:Record<string,string> }} v  `archivos`: nombre → ruta en disco.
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
