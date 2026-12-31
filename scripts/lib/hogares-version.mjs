// hogares-version — after «Actualizar a vX» installs into this household, the same version goes into each other household of
// this Mac in turn, each through its own finco.app's `cambiar` (instalador/cambiar.sh): its own rehearsal, its own restore
// point and its own saved copy to go back to. One household's failure stops nothing in the next, and «Volver» stays each
// household's own, since each package keeps its own previous copy.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { otrosHogares } from "./hogares-mac.mjs";

/** The longest one household's install may take: a download, its checks, a rehearsal on a copy of its ledger and the swap. */
const PLAZO_POR_HOGAR_MS = 30 * 60 * 1000;
const RE_CODIGO = /^version: \[([a-z-]+)\]/m;

function ejecutarCambiar(programa, args, { carpeta }) {
  const r = spawnSync(programa, args, {
    cwd: carpeta, env: { ...process.env, FINCO_CARPETA: carpeta }, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8",
    timeout: PLAZO_POR_HOGAR_MS, maxBuffer: 4 << 20,
  });
  return { estado: r.status ?? 1, salida: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
}

/**
 * Installs `version` into every other household of the Mac, one after the other, and gives one result per household:
 * `{nombre, ok, codigo}`, where `codigo` is the package engine's failure category (`version-…`) or a reason of this Mac's
 * own (`hogar-sin-terminar`, `hogar-sin-paquete`). The output of `cambiar` is never passed on: it may name household paths.
 */
export function instalarEnLosDemas({ raiz, version, ejecutar = ejecutarCambiar, opciones = {} }) {
  return otrosHogares(raiz, opciones).map((h) => {
    if (!h.listo) return { nombre: h.nombre, ok: false, codigo: "hogar-sin-terminar" };
    if (!h.paquete) return { nombre: h.nombre, ok: false, codigo: "hogar-sin-paquete" };
    const r = ejecutar(join(h.paquete, "Contents", "Resources", "programas", "cambiar"), ["instalar", version], { carpeta: h.carpeta });
    if (r.estado === 0) return { nombre: h.nombre, ok: true, codigo: null };
    return { nombre: h.nombre, ok: false, codigo: RE_CODIGO.exec(r.salida)?.[1] ?? "version-fallo" };
  });
}
