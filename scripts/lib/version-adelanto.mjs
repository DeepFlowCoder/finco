// V4+ · ¿el código que ARRANCÓ corre la versión que dice el registro? Se mide UNA vez, al arrancar la
// app, y el receptor sólo lee el resultado: ni git ni red dentro de una petición. Una app que arrancó
// con un commit y ve cambiar el repositorio o el registro debajo sigue diciendo lo que midió al
// arrancar (o que el registro nuevo no se comparó); reiniciarla remide.
import { execFileSync } from "node:child_process";
import { leerEstadoVersion } from "./instalar-version.mjs";

const RE_SHA = /^[a-f0-9]{40}$/;

// GIT_OPTIONAL_LOCKS=0: `status` no reescribe `.git/index` (refrescar sus fechas); medir no toca la carpeta medida.
const ENTORNO_GIT = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };

function git(raiz, args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10000, env: ENTORNO_GIT }).trim();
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
