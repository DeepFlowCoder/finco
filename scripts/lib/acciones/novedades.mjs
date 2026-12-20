// P3 · «Novedades»: el acto de sólo lectura (`ver`), el armado impuro UNA vez. Lee sólo el registro de V3 (`data/version-instalada.json`,
// el mismo validador de `version-registro.mjs`) y las notas trackeadas de `releases/` de ESTE código. Sin
// git, sin libro, sin red. Componer lo hace `novedades.mjs` (PURO).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { leerEstadoVersion } from "../version-registro.mjs";
import { hoyLocal } from "../fecha-local.mjs";
import { componerNovedades } from "../novedades.mjs";
import { leerOferta } from "../version-ofertas.mjs";

const RAIZ_CODIGO = fileURLToPath(new URL("../../../", import.meta.url));

/** `estado`: instalada · instalando (a medias) · sin-registro · ilegible. Jamás se adivina una versión. */
function instaladaDe(raizDatos, adelanto = null) {
  let e;
  try { e = leerEstadoVersion(raizDatos); } catch { return { estado: "ilegible" }; }
  if (!e) return { estado: "sin-registro" };
  const i = { estado: e.fase === "instalada" ? "instalada" : "a-medias", version: e.actual.version, desde: hoyLocal(new Date(e.instalada_en)) };
  // La medición es de ARRANQUE (`medirAdelanto`). Un registro que cambió o apareció después no se
  // comparó con el código que sigue corriendo: se dice «sin comparar», jamás «instalada». Sin medición
  // (pruebas, otros transportes) se dice lo de siempre.
  if (i.estado !== "instalada" || !adelanto) return i;
  if (adelanto.registrado !== e.actual.commit || adelanto.head === null) return { ...i, estado: "sin-comparar" };
  return adelanto.cambios === 0 && !adelanto.sucio ? i : { ...i, estado: "adelantada", cambios: adelanto.cambios, sucio: adelanto.sucio };
}

// `conOferta`: sólo la app local de la Mac; la puerta del hogar nunca ofrece instalar ni volver.
function ver({ raiz = RAIZ_CODIGO, codigo = RAIZ_CODIGO, adelanto = null, conOferta = false } = {}) {
  const dir = join(codigo, "releases");
  let archivos = [];
  try { archivos = readdirSync(dir).filter((f) => /^v\d+\.\d+(?:\.\d+)?\.md$/.test(f)); } catch { archivos = []; }
  const notas = archivos.map((f) => readFileSync(join(dir, f), "utf8"));
  const i = instaladaDe(join(raiz, "data"), adelanto);
  // Sólo una versión instalada y completa acota la lista; a medias o sin registro se dice y se muestra todo.
  // Con código adelantado la lista acaba en la versión registrada: lo de después no tiene notas.
  const n = componerNovedades({ instalada: ["instalada", "adelantada", "sin-comparar"].includes(i.estado) && i.version ? i : { ...i, version: null }, notas });
  return { ...(conOferta ? { ...n, oferta: leerOferta(raiz) } : n), ventana: buscable({ codigo }) };
}

/** V4 · lo que la cabeza de `--app` dice: SÓLO el registro de V3, sin leer notas (corre en cada página). */
function instalada({ raiz = RAIZ_CODIGO, adelanto = null } = {}) {
  return instaladaDe(join(raiz, "data"), adelanto);
}

/** La oferta guardada, leída sin red: `leerOferta` la descarta si ya no corresponde al registro. */
function oferta({ raiz = RAIZ_CODIGO } = {}) {
  return leerOferta(raiz);
}

/** Whether the running code folder is the installed app, the only one whose window answers finco-ventana links (search, install, go back). A copy with a .git folder is run from source and has no window. */
function buscable({ codigo = RAIZ_CODIGO } = {}) {
  return !existsSync(join(codigo, ".git"));
}

export const novedades = Object.freeze({ ver, instalada, oferta, buscable });
