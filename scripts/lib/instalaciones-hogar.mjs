// instalaciones-hogar — one finco installation per household on one Mac: the CLOSED table of household rows and the
// Mac-level list that says which row an installation folder owns.
//
// Why a table and not a computed offset: a name that two installations share (a door port, the app port, a cookie
// name, a launchd label, the window's log) makes the second installation fight the first. Cookies are not separated
// by port (RFC 6265 section 8.5), so two doors on one Mac name with different ports would log each other out.
//
// Row 1 keeps every name exactly as it was before this module: paired phones, the «Gasto» shortcut and the iPhone
// app contract name those literals. `instalaciones-hogar.test.mjs` types them. Nothing here opens a household.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tomarCandados } from "./candado-escritura.mjs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

const PREFIJO = "com.finanzas-control";
const SERVICIOS = Object.freeze(["hogar", "avisos", "cfo", "cfo-junta", "self-audit", "tablero"]);

const etiquetas = (marca) => Object.freeze(Object.fromEntries(SERVICIOS.map((s) => [s, `${PREFIJO}.${marca}${s}`])));

/**
 * The rows. Row 2 names nothing of row 1. `cookie` is the door's session cookie and `cookieApp` the local app's: both are
 * per row because a browser sends a cookie to every port of one host. `ventana` is the window's log file name; `nombreWeb` is what the phone's
 * web manifest and home-screen title say, so two households on one phone are told apart.
 */
export const FILAS_DE_HOGAR = Object.freeze([
  Object.freeze({ fila: 1, puertoHogar: 8094, puertoApp: 8096, cookie: "hogar_sesion", cookieApp: "sesion", etiquetas: etiquetas(""), ventana: "finco.log", nombreWeb: "finco" }),
  Object.freeze({ fila: 2, puertoHogar: 8194, puertoApp: 8196, cookie: "hogar_sesion_2", cookieApp: "sesion_2", etiquetas: etiquetas("2."), ventana: "finco-2.log", nombreWeb: "finco 2" }),
]);

export const FILA_POR_OMISION = FILAS_DE_HOGAR[0];
const MAXIMO_NOMBRE = 40;

/** What a household may be called in the list: what the person sees, so it is short and holds no control character. */
export const nombreDeHogarValido = (n) => typeof n === "string" && Boolean(n.trim()) && n.length <= MAXIMO_NOMBRE && !/[\u0000-\u001f]/.test(n);

export const filaNumero = (n) => FILAS_DE_HOGAR.find((f) => f.fila === n) ?? null;

const fallo = (motivo) => Object.assign(new Error(motivo), { motivo });

/**
 * Where the Mac-level list lives: outside every household folder, so no household owns it. `FC_LISTA_INSTALACIONES` is for
 * tests and packaging. Under `node --test` with no override there is NO list (null, read as empty): a test that injects a
 * synthetic root or HOME must never meet the real Mac's list, its names or its damage.
 */
export function rutaDeLaLista(env = process.env, casa = homedir()) {
  const e = env.FC_LISTA_INSTALACIONES;
  if (e) {
    if (!isAbsolute(e)) throw fallo("lista-ruta-relativa");
    return e;
  }
  if (env.NODE_TEST_CONTEXT) return null;
  return join(casa, "Library", "Application Support", "finco", "instalaciones.json");
}

// The root has its separator already: `/` + `/` would match nothing below it.
const dentroDe = (a, b) => a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);

/**
 * The physical place of a path, even when its last parts do not exist yet: the deepest existing ancestor goes through
 * realpath (links, macOS aliases such as /var and /private/var, folder case) and the rest is appended. `resolve` and string
 * equality alone call two aliases of one folder two households.
 */
function fisica(p) {
  const resto = [];
  let actual = resolve(p);
  for (;;) {
    try { return join(realpathSync.native(actual), ...resto.reverse()); } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw fallo("lista-ilegible");
      const arriba = dirname(actual);
      if (arriba === actual) return resolve(p);
      resto.push(basename(actual));
      actual = arriba;
    }
  }
}

/**
 * The problems of a list: a closed shape, a row that exists, one row and one folder per entry, and no folder inside
 * another (two installations that nest would share files). Returns the motivos; empty means valid.
 */
function validarLista(lista) {
  if (!Array.isArray(lista)) return ["lista-invalida"];
  const motivos = [];
  const vistas = new Set();
  const carpetas = [];
  for (const e of lista) {
    const claves = e && typeof e === "object" ? Object.keys(e).sort().join() : "";
    if (claves !== "carpeta,fila,nombre") { motivos.push("entrada-invalida"); continue; }
    if (typeof e.carpeta !== "string" || !isAbsolute(e.carpeta) || resolve(e.carpeta) !== e.carpeta || fisica(e.carpeta) !== e.carpeta) motivos.push("carpeta-invalida");
    if (!nombreDeHogarValido(e.nombre)) motivos.push("nombre-invalido");
    if (!filaNumero(e.fila)) motivos.push("fila-desconocida");
    else if (vistas.has(e.fila)) motivos.push("fila-repetida");
    vistas.add(e.fila);
    if (typeof e.carpeta === "string") carpetas.push(e.carpeta);
  }
  carpetas.forEach((c, i) => carpetas.forEach((d, j) => { if (i !== j && dentroDe(c, d)) motivos.push("carpeta-repetida-o-anidada"); }));
  return [...new Set(motivos)];
}

/**
 * The list's custody, checked before it is an authority: its folder is a real private folder of this user (a link or a
 * 0755 folder would let anyone swap the file), and the file lies physically outside every household folder it names.
 */
function exigirCustodia(ruta, lista) {
  const dir = lstatSync(dirname(ruta));
  if (!dir.isDirectory() || (dir.mode & 0o077) || (process.getuid && dir.uid !== process.getuid())) throw fallo("lista-insegura");
  const donde = fisica(ruta);
  if (lista.some((e) => dentroDe(donde, e.carpeta))) throw fallo("lista-dentro-de-un-hogar");
}

/** The list as saved; absent (or no list at all, null) is `[]`. A list that is damaged, a symbolic link, readable by others or misplaced is refused: blind is not row 1. */
function leerLista(ruta) {
  if (ruta === null) return [];
  let st;
  try { st = lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return []; throw fallo("lista-ilegible"); }
  if (!st.isFile() || (st.mode & 0o077)) throw fallo("lista-insegura");
  let lista;
  try { lista = JSON.parse(readFileSync(ruta, "utf8")); } catch { throw fallo("lista-ilegible"); }
  if (validarLista(lista).length) throw fallo("lista-invalida");
  exigirCustodia(ruta, lista);
  return lista;
}

/** The entries of the list, `{carpeta, fila, nombre}` each, refused as `leerLista` refuses. Names and rows only: no household data. */
export const instalacionesDeLaMac = ({ ruta = rutaDeLaLista() } = {}) => leerLista(ruta);

/** Saves the list as 0600 in a 0700 folder, through a temporary name, and reads it back. Holds names and rows only. */
function guardarLista(ruta, lista) {
  if (validarLista(lista).length) throw fallo("lista-invalida");
  mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 });
  exigirCustodia(ruta, lista);
  const temporal = `${ruta}.${process.pid}.nuevo`;
  try {
    writeFileSync(temporal, JSON.stringify(lista, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    chmodSync(temporal, 0o600);
    renameSync(temporal, ruta);
  } catch (e) { if (existsSync(temporal)) unlinkSync(temporal); throw fallo("lista-no-guardada"); }
  if (JSON.stringify(leerLista(ruta)) !== JSON.stringify(lista)) throw fallo("lista-no-verificada");
}

/**
 * One lock for the whole list, shared by every installation of the Mac: two registrations that read the same list would each
 * accept the same free row and the last rename would win while both reported success. It is the project's per-resource write lock
 * (`candado-escritura.mjs`), which never steals a lock by age: a sleeping Mac cannot make two writers take the same turn.
 */
function conCerrojo(ruta, accion) {
  mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 });
  const limite = Date.now() + 5000;
  let candado;
  for (;;) {
    try { candado = tomarCandados([ruta], "instalaciones-hogar"); break; } catch (e) {
      if (e.codigo !== "escritura-en-curso" || Date.now() > limite) throw fallo("lista-ocupada");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return accion(); } finally { candado.liberar(); }
}

/**
 * Adds an installation: its folder takes the row, which must be free. The folder is the identity, by its physical place; the
 * name is only what the person sees. Refuses a row or a folder already taken rather than moving it, because a moved row would
 * change the names that paired phones know.
 */
export function registrarInstalacion(ruta, { carpeta, nombre, fila }) {
  if (ruta === null) throw fallo("lista-no-disponible");
  if (typeof carpeta !== "string" || !isAbsolute(carpeta)) throw fallo("carpeta-invalida");
  conCerrojo(ruta, () => {
    const lista = leerLista(ruta);
    const nueva = [...lista, { carpeta: fisica(carpeta), nombre, fila }];
    const motivos = validarLista(nueva);
    if (motivos.length) throw fallo(motivos[0]);
    guardarLista(ruta, nueva);
  });
}

/**
 * The row an installation folder owns. No entry (or no list file) is row 1: every installation made before this module,
 * and every test, keeps today's names. A damaged list throws, because guessing row 1 for a second household would make
 * it take the first one's door. A folder with no entry does NOT get row 1 once the list gives row 1 to another folder:
 * that row is reserved, and taking its names would unload the other installation's services.
 */
export function instalacionDe(carpeta, { ruta = rutaDeLaLista() } = {}) {
  const real = fisica(carpeta);
  const lista = leerLista(ruta);
  const e = lista.find((x) => x.carpeta === real);
  if (e) return { ...filaNumero(e.fila), nombre: e.nombre };
  if (lista.some((x) => x.fila === FILA_POR_OMISION.fila)) throw fallo("fila-reservada");
  // The implicit row 1 meets the same physical separation as a registered one: it may not contain or lie inside a registered
  // installation, nor contain the list itself.
  if (lista.some((x) => dentroDe(real, x.carpeta) || dentroDe(x.carpeta, real))) throw fallo("carpeta-repetida-o-anidada");
  // A list that does not exist yet is no authority and may lie anywhere; one that exists, even empty, may not lie inside an installation.
  if (ruta && existsSync(ruta) && dentroDe(fisica(ruta), real)) throw fallo("lista-dentro-de-un-hogar");
  return { ...FILA_POR_OMISION, nombre: null };
}

/**
 * The folder the list gives to a row, or `null` when no entry holds it (row 1 of an old installation has none). It reads only the
 * Mac's list, never the household that folder holds, so a window can recognise another row's receiver by where its code runs.
 */
export function carpetaDeFila(fila, { ruta = rutaDeLaLista() } = {}) {
  return leerLista(ruta).find((x) => x.fila === fila)?.carpeta ?? null;
}

/** The web name of an installation: row 1's is «finco»; another row adds the household's own name so two icons are told apart. */
export const nombreWebDe = (inst) => (inst.fila === 1 || !inst.nombre ? inst.nombreWeb : `${inst.nombreWeb} · ${inst.nombre}`);

/** Whether an error says the list of installations cannot be an authority (damaged, loose, misplaced or reserved), so a caller shows «no disponible» instead of failing. */
export const esFalloDeLaLista = (e) => typeof e?.motivo === "string" && (e.motivo.startsWith("lista-") || e.motivo === "fila-reservada" || e.motivo === "carpeta-repetida-o-anidada");
