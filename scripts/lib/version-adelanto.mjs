// V4+ · ¿el código que ARRANCÓ corre la versión que dice el registro? Se mide UNA vez, al arrancar la
// app, y el receptor sólo lee el resultado: ni git ni red dentro de una petición. Una app que arrancó
// con un commit y ve cambiar el repositorio o el registro debajo sigue diciendo lo que midió al
// arrancar (o que el registro nuevo no se comparó); reiniciarla remide.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkCode, MANIFEST_IN_FOLDER, parseManifest } from "./app-code-manifest.mjs";
import { leerEstadoVersion } from "./instalar-version.mjs";

const RE_SHA = /^[a-f0-9]{40}$/;

// GIT_OPTIONAL_LOCKS=0: `status` no reescribe `.git/index` (refrescar sus fechas); medir no toca la carpeta medida.
const ENTORNO_GIT = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };

function git(raiz, args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10000, env: ENTORNO_GIT }).trim();
}

// La carpeta que finco.app instala no tiene git: su manifiesto de código prueba lo mismo, archivo por
// archivo (como la puerta del teléfono). Etiqueta o commit distintos del registro = historia ajena
// (`head` es el del manifiesto, sin número de cambios); un archivo distinto = ediciones sin guardar.
function medirPorManifiesto(codigo, registrado, version) {
  let texto;
  try { texto = readFileSync(join(codigo, MANIFEST_IN_FOLDER), "utf8"); } catch { return { registrado, head: null, cambios: null, sucio: false }; }
  const m = parseManifest(texto);
  if (!m) return { registrado, head: null, cambios: null, sucio: false };
  const r = checkCode({ codeRoot: codigo, manifestText: texto, version, commit: registrado });
  if (r.ok) return { registrado, head: registrado, cambios: 0, sucio: false };
  if (r.reason === "version-differs" || r.reason === "commit-differs" || r.reason === "untagged-build") return { registrado, head: m.commit, cambios: null, sucio: false };
  return { registrado, head: registrado, cambios: 0, sucio: true };
}

/**
 * `{registrado, head, cambios, sucio}`. `codigo` es el checkout que EJECUTA (la ruta del módulo, jamás
 * una bandera); `datos` es la raíz del registro (`--raiz` puede moverla). `registrado` null = no había
 * un registro de una versión instalada y completa al arrancar: cualquier registro posterior no se
 * comparó. `head` null = git no se pudo consultar: «sin comparar», jamás «al día». `cambios` null con
 * head distinto = el commit registrado no está en esta historia: no se inventa cuántos son. `sucio` =
 * hay ediciones sin guardar: un archivo editado no mueve HEAD y no es la versión registrada.
 * El conteo usa el SHA capturado, no la referencia HEAD, que puede moverse entre dos llamadas.
 */
export function medirAdelanto({ codigo, datos = codigo }) {
  let e;
  try { e = leerEstadoVersion(`${datos}/data`); } catch { e = null; }
  if (!e || e.fase !== "instalada") return { registrado: null, head: null, cambios: null, sucio: false };
  const registrado = e.actual.commit;
  if (!existsSync(join(codigo, ".git")) && existsSync(join(codigo, MANIFEST_IN_FOLDER))) return medirPorManifiesto(codigo, registrado, e.actual.version);
  let head, sucio;
  try {
    head = git(codigo, ["rev-parse", "--verify", "HEAD^{commit}"]);
    sucio = git(codigo, ["status", "--porcelain", "--untracked-files=all"]) !== "";
  } catch { return { registrado, head: null, cambios: null, sucio: false }; }
  if (!RE_SHA.test(head)) return { registrado, head: null, cambios: null, sucio: false };
  if (head === registrado) return { registrado, head, cambios: 0, sucio };
  try {
    // El registrado debe ser antecesor: con una rama que lo ignora, «n» contaría una historia ajena.
    execFileSync("git", ["merge-base", "--is-ancestor", registrado, head], { cwd: codigo, stdio: "ignore", timeout: 10000, env: ENTORNO_GIT });
    const n = Number(git(codigo, ["rev-list", "--count", `${registrado}..${head}`]));
    if (!Number.isSafeInteger(n)) throw new Error("conteo");
    return { registrado, head, cambios: n, sucio };
  } catch { return { registrado, head, cambios: null, sucio }; }
}
