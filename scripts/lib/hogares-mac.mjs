// hogares-mac — the households of this Mac as «Tus hogares» shows them, where each one's own finco.app is, and what
// a household is called in the words a notification, the Touch ID prompt and the window's header use.
//
// It reads only the Mac-level list (`instalaciones-hogar.mjs`: folder, row and name) and whether a folder exists or is
// still being created (`MARCA_HOGAR_NUEVO`). It never opens a household: the list holds no household data, and nothing
// here adds any.
//
// Why each household created here has its own finco.app inside its folder: the window copies a package's code into its
// folder whenever the package's version differs from the folder's, so two households sharing one package could not keep
// different versions. A rehearsal that fails in one household, or «Volver» in one, would change the other's code.
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { FILAS_DE_HOGAR, esFalloDeLaLista, instalacionDe, instalacionesDeLaMac, nombreDeHogarValido, rutaDeLaLista } from "./instalaciones-hogar.mjs";

/** The file a household folder holds from its creation until its volume, its kind and its administrator are in place. */
export const MARCA_HOGAR_NUEVO = ".finco-hogar-nuevo";
/** The kinds «Crear otro hogar» offers, by the value its form sends: finances as today, or a shared book (`libro-disco.mjs`). */
const TIPOS_DE_HOGAR_NUEVO = Object.freeze(["hogar", "libro"]);
/** The identity `ops/dev/empaquetar.sh` writes in finco.app's Info.plist: only a package that says it is finco's is opened. */
const IDENTIDAD_DEL_PAQUETE = "local.finco.instalable";
export const PAQUETE_DEL_HOGAR = "finco.app";

const fallo = (motivo) => Object.assign(new Error(motivo), { motivo });

/** Where a household is in its making: listed and whole, still being created, or listed with no folder at all. */
function estadoDeCarpeta(carpeta) {
  let t;
  try { t = lstatSync(carpeta); } catch { return "sin-carpeta"; }
  if (!t.isDirectory()) return "sin-carpeta";
  return existsSync(join(carpeta, MARCA_HOGAR_NUEVO)) ? "sin-terminar" : "listo";
}

/** Whether «Crear otro hogar» is still making the household at `carpeta`: its mark stays until the household is whole. */
export const estaPorCrear = (carpeta) => estadoDeCarpeta(carpeta) === "sin-terminar";

/** The kind a household still being created was asked to be, from its mark; null when the mark is missing or says nothing known. */
export function tipoPorCrear(carpeta) {
  try {
    const m = JSON.parse(readFileSync(join(carpeta, MARCA_HOGAR_NUEVO), "utf8"));
    return TIPOS_DE_HOGAR_NUEVO.includes(m?.tipo) ? m.tipo : null;
  } catch { return null; }
}

/**
 * The households of this Mac. `este` is the row of the household at `raiz`; one that is not on the list yet (every household
 * made before the list) is row 1 with no name, and «Crear otro hogar» asks its name before it lists the new one.
 * `libre` is the row a new household would take, or null when every row is taken. A list that cannot be an authority gives
 * `{disponible:false, motivo}`: the page then says so instead of guessing.
 */
export function hogaresDeLaMac(raiz, { ruta = rutaDeLaLista() } = {}) {
  let lista, este;
  try { lista = instalacionesDeLaMac({ ruta }); este = instalacionDe(raiz, { ruta }); } catch (e) {
    if (esFalloDeLaLista(e)) return { disponible: false, motivo: e.motivo };
    throw e;
  }
  const hogares = lista.map((e) => {
    const estado = estadoDeCarpeta(e.carpeta);
    return { fila: e.fila, nombre: e.nombre, este: e.fila === este.fila, estado, ...(estado === "sin-terminar" ? { tipo: tipoPorCrear(e.carpeta) } : {}) };
  });
  if (!hogares.some((h) => h.este)) hogares.unshift({ fila: este.fila, nombre: null, este: true, estado: "listo" });
  hogares.sort((a, b) => a.fila - b.fila);
  const libre = FILAS_DE_HOGAR.find((f) => !hogares.some((h) => h.fila === f.fila))?.fila ?? null;
  return { disponible: true, este: este.fila, sinNombre: este.nombre === null, hogares, libre };
}

/** The name the list gives the household at `raiz`, or null (not listed yet, or the list cannot be read). */
export function nombreDelHogarEnLaMac(raiz, { ruta = rutaDeLaLista() } = {}) {
  try { return instalacionDe(raiz, { ruta }).nombre; } catch { return null; }
}

/**
 * A folder name for a new household beside the one at `raiz`: `finco-<name>` in plain letters, with a number when that name
 * is taken. Beside it, never inside: two installations that nest would share files, and the list refuses them.
 */
export function carpetaParaHogarNuevo(raiz, nombre) {
  const base = dirname(realpathSync.native(resolve(raiz)));
  const simple = nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
  const raizNombre = `finco-${simple || "hogar"}`;
  for (let n = 1; n < 100; n++) {
    const c = join(base, n === 1 ? raizNombre : `${raizNombre}-${n}`);
    if (!existsSync(c)) return c;
  }
  throw fallo("hogar-sin-carpeta-libre");
}

/** What «Crear otro hogar» asks, checked before anything is made: a name the list accepts, a kind, and a row left on this Mac. */
export function validarHogarNuevo({ nombre, tipo, nombreEste = null }, estado) {
  if (!estado?.disponible) return "lista-no-disponible";
  if (!nombreDeHogarValido(nombre)) return "nombre-invalido";
  if (!TIPOS_DE_HOGAR_NUEVO.includes(tipo)) return "tipo-invalido";
  if (estado.sinNombre && !nombreDeHogarValido(nombreEste)) return "nombre-de-este-invalido";
  const nombres = [...estado.hogares.map((h) => h.nombre).filter(Boolean), ...(estado.sinNombre ? [nombreEste] : [])].map((n) => n.trim().toLowerCase());
  if (nombres.includes(nombre.trim().toLowerCase())) return "nombre-repetido";
  if (estado.libre === null) return "sin-fila-libre";
  return null;
}

/** Whether the package at `paquete` is finco's: a bundle whose Info.plist names finco's identity and that holds its window. */
export function esPaqueteDeFinco(paquete) {
  try {
    const plist = readFileSync(join(paquete, "Contents", "Info.plist"), "utf8");
    const id = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1];
    return id === IDENTIDAD_DEL_PAQUETE && existsSync(join(paquete, "Contents", "MacOS", "finco"));
  } catch { return false; }
}

/**
 * The finco.app that opens a household folder: the household's own (`<carpeta>/finco.app`), or, for a household made before
 * this (row 1 has none of its own), the one in the applications folders, as `ops/agentes-comun.sh` looks for it. Null when
 * there is none.
 */
function paqueteDelHogar(carpeta, { aplicaciones = process.env.FINCO_APLICACIONES, casa = process.env.HOME } = {}) {
  const propio = join(carpeta, PAQUETE_DEL_HOGAR);
  if (existsSync(propio)) return esPaqueteDeFinco(propio) ? propio : null;
  const carpetas = (aplicaciones ?? `${casa ?? "/nonexistent"}/Applications:/Applications`).split(":").filter(Boolean);
  return carpetas.map((c) => join(c, PAQUETE_DEL_HOGAR)).find(esPaqueteDeFinco) ?? null;
}

/**
 * Where the window goes to open the household of row `fila`: its folder and the program that opens it. Only a listed household
 * that is whole opens; a half-made one is finished from «Tus hogares» first.
 */
export function destinoDeFila(fila, { ruta = rutaDeLaLista(), aplicaciones, casa } = {}) {
  const e = instalacionesDeLaMac({ ruta }).find((x) => x.fila === fila);
  if (!e) throw fallo("hogar-desconocido");
  const estado = estadoDeCarpeta(e.carpeta);
  if (estado !== "listo") throw fallo(estado === "sin-terminar" ? "hogar-sin-terminar" : "hogar-sin-carpeta");
  const paquete = paqueteDelHogar(e.carpeta, { aplicaciones, casa });
  if (!paquete) throw fallo("hogar-sin-paquete");
  return { carpeta: e.carpeta, nombre: e.nombre, app: join(paquete, "Contents", "MacOS", "finco") };
}

/** The other households a version is installed into after this one, each with its folder and package; this one is left out. */
export function otrosHogares(raiz, opciones = {}) {
  const estado = hogaresDeLaMac(raiz, opciones);
  if (!estado.disponible) return [];
  return instalacionesDeLaMac(opciones).filter((e) => e.fila !== estado.este).map((e) => {
    const listo = estadoDeCarpeta(e.carpeta) === "listo";
    return { fila: e.fila, nombre: e.nombre, carpeta: e.carpeta, paquete: listo ? paqueteDelHogar(e.carpeta, opciones) : null, listo };
  });
}

/** The title a notification of this household carries: «finco» alone while the Mac has one household, «finco · <name>» once it is listed. */
export const tituloDeAviso = (raiz, opciones) => { const n = nombreDelHogarEnLaMac(raiz, opciones); return n ? `finco · ${n}` : "finco"; };

/**
 * What the Touch ID prompt says it opens once the household has a name; undefined leaves today's words (`volumen-llave.mjs`).
 * macOS puts it after «quiere», so it reads as a verb phrase.
 */
export const razonDeApertura = (raiz, opciones) => { const n = nombreDelHogarEnLaMac(raiz, opciones); return n ? `abrir el hogar «${n}» de finco` : undefined; };
