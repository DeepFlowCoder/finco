// hogar-nuevo — «Crear otro hogar» on this Mac, in three steps that run in three places:
//
//   1. the app (`prepararHogarNuevo`, `pedirEnLaTerminal`): the new folder with its mark, its row on the Mac-level list, and
//      the Terminal opened on step 2. Nothing here needs a terminal, so a refusal comes back to the page.
//   2. the Terminal, with this household's code (`crearDesdeLaTerminal`): finco.app copied into the new folder, then that copy's
//      own program `hogar-nuevo` started on step 3.
//   3. the new household's own code (`terminarDentro`): its encrypted volume, its recovery code shown once on the terminal
//      and typed back, its household inside the volume, its kind, its administrator and, for a shared book, its people. The
//      mark goes last, so a household whose making stopped is finished by running step 2 again from «Tus hogares».
//
// Why the Terminal: the recovery code is shown and typed only on the person's own terminal (`volumen-terminal.mjs`), which
// the app's server does not have. Why the copy's own code runs step 3: the new household runs the version its package brings.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { instalacionesDeLaMac, registrarInstalacion, rutaDeLaLista } from "./instalaciones-hogar.mjs";
import { MARCA_HOGAR_NUEVO, PAQUETE_DEL_HOGAR, carpetaParaHogarNuevo, esPaqueteDeFinco, hogaresDeLaMac, tipoPorCrear, validarHogarNuevo } from "./hogares-mac.mjs";
import { crearCarpetaPrivada, escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { guardarPersona } from "./personas-disco.mjs";
import { ID_ADMINISTRADOR } from "./personas-hogar.mjs";
import { abrirVolumen, activarVolumen, crearVolumen, estadoDelVolumen } from "./volumen-hogar.mjs";
import { leerEstadoVolumen } from "./volumen-estado.mjs";
import { CARPETAS_DEL_HOGAR, cambiarPuntero, dirDeGeneracion, leerPuntero } from "./hogar-unidad.mjs";
import { aplicar, contextoDelHogar, iniciarLibro, leerLibro, simular } from "./libro-disco.mjs";
import { MAX_PERSONAS_LIBRO } from "./libro-juez.mjs";

const fallo = (motivo) => Object.assign(new Error(motivo), { motivo });
const PREFIJO_PEDIDO = "finco-hogar-nuevo-";
const ARCHIVO_PEDIDO = "pedido.json";
/** The administrator, at the Mac: the only one who adds the people of a shared book (`libro-juez.mjs`). */
const ADMINISTRA = Object.freeze({ persona: ID_ADMINISTRADOR, via: "mac" });
const MAX_PESO_EN_LA_MAC = 99;

/** `plazoMs: null` runs with no deadline. */
function ejecutarProceso(programa, args, { entrada, env, plazoMs = 600000, heredar = false } = {}) {
  const r = spawnSync(programa, args, { input: entrada, env, timeout: plazoMs ?? undefined, maxBuffer: 4 << 20, encoding: "utf8", stdio: heredar ? ["pipe", "inherit", "inherit"] : ["pipe", "pipe", "pipe"] });
  return { estado: r.status ?? 1, salida: r.stdout ?? "", errores: r.stderr ?? "" };
}

/** The administrator of the household at `raiz`, as its own list has them, or null when it has none or cannot be read. */
function titularDe(raiz) {
  try {
    const t = leerPersonas(join(raiz, "data", "hogar")).find((p) => p.persona === ID_ADMINISTRADOR);
    return t ? { login: t.login, nombre: t.nombre } : null;
  } catch { return null; }
}

/**
 * The people of a shared book as the form sent them: a name of up to 80 characters, a whole weight from 1 to 99 and which one
 * is the person creating it (`yo`, an index, or null). Throws a named reason; an empty list is refused, since a book shares
 * among its people.
 */
export function personasDelLibro(filas, yo) {
  const personas = filas.filter((p) => typeof p?.nombre === "string" && p.nombre.trim()).map((p, i) => ({ nombre: p.nombre.trim(), peso: p.peso, i }));
  if (!personas.length) throw fallo("libro-sin-personas");
  if (personas.length > MAX_PERSONAS_LIBRO) throw fallo("libro-demasiadas-personas");
  for (const p of personas) {
    if (p.nombre.length > 80 || /[\u0000-\u001f]/.test(p.nombre)) throw fallo("libro-nombre-invalido");
    if (!Number.isInteger(p.peso) || p.peso < 1 || p.peso > MAX_PESO_EN_LA_MAC) throw fallo("libro-peso-invalido");
  }
  if (yo !== null && !personas.some((p) => p.i === yo)) throw fallo("libro-yo-invalido");
  return personas.map(({ nombre, peso, i }) => ({ nombre, peso, yo: i === yo }));
}

/**
 * Step 1: the new household's folder (beside this one, private), its mark with the kind asked, and its row on the Mac-level
 * list. This household is listed first when it was not yet, under the name the person gave it. A failure removes the folder,
 * which holds only the mark by then. Returns `{fila, carpeta}`.
 */
export function prepararHogarNuevo({ raiz, nombre, tipo, nombreEste = null, ruta = rutaDeLaLista() }) {
  const estado = hogaresDeLaMac(raiz, { ruta });
  const motivo = validarHogarNuevo({ nombre, tipo, nombreEste }, estado);
  if (motivo) throw fallo(motivo);
  // A shared book links its creator to their account in the new household: without an administrator here there is none to copy.
  if (tipo === "libro" && !titularDe(raiz)) throw fallo("libro-sin-administrador");
  const carpeta = carpetaParaHogarNuevo(raiz, nombre);
  crearCarpetaPrivada(carpeta);
  try {
    escribirArchivoPrivado(join(carpeta, MARCA_HOGAR_NUEVO), JSON.stringify({ formato: 1, tipo }) + "\n");
    if (estado.sinNombre) registrarInstalacion(ruta, { carpeta: raiz, nombre: nombreEste.trim(), fila: estado.este });
    registrarInstalacion(ruta, { carpeta, nombre: nombre.trim(), fila: estado.libre });
  } catch (e) {
    rmSync(carpeta, { recursive: true, force: true });
    throw e;
  }
  return { fila: estado.libre, carpeta };
}

/** The finco.app this code runs from: the one around its node. Null when it runs from a checkout, which has no package to copy. */
export function paqueteEnUso(nodo = process.execPath) {
  const m = /^(.+\.app)\/Contents\/Resources\/bin\/node$/.exec(nodo);
  return m && esPaqueteDeFinco(m[1]) ? m[1] : null;
}

const enComillas = (t) => `'${String(t).replaceAll("'", `'\\''`)}'`;

/**
 * Step 1, second half: a private folder holding the request (row and, for a shared book, its people) and a `.command` that runs
 * step 2, opened in the Terminal. The request leaves this folder as soon as step 2 reads it.
 */
export function pedirEnLaTerminal({ raiz, fila, personas = [], paquete, nodo = process.execPath, ejecutar = ejecutarProceso, temporal = tmpdir() }) {
  if (!paquete) throw fallo("sin-paquete");
  const dir = mkdtempSync(join(temporal, PREFIJO_PEDIDO));
  try {
    const pedido = join(dir, ARCHIVO_PEDIDO);
    writeFileSync(pedido, JSON.stringify({ formato: 1, fila, personas }) + "\n", { mode: 0o600, flag: "wx" });
    const orden = join(dir, "crear-hogar.command");
    writeFileSync(orden, `#!/bin/sh\nexec ${enComillas(nodo)} ${enComillas(join(raiz, "scripts", "hogar-nuevo.mjs"))} crear --pedido ${enComillas(pedido)} --paquete ${enComillas(paquete)}\n`, { mode: 0o700, flag: "wx" });
    const r = ejecutar("open", ["-a", "Terminal", orden]);
    if (r.estado !== 0) throw fallo("terminal-no-abrio");
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Reads the request and removes it with its folder at once, whatever it says: it may name a book's people. */
function tomarPedido(ruta) {
  let texto;
  try { texto = readFileSync(ruta, "utf8"); } finally {
    if (basename(dirname(ruta)).startsWith(PREFIJO_PEDIDO)) rmSync(dirname(ruta), { recursive: true, force: true });
    else rmSync(ruta, { force: true });
  }
  let p;
  try { p = JSON.parse(texto); } catch { throw fallo("pedido-ilegible"); }
  if (p?.formato !== 1 || !Number.isInteger(p.fila) || !Array.isArray(p.personas)) throw fallo("pedido-ilegible");
  return p;
}

/**
 * Step 2, in the Terminal with this household's code: copies finco.app into the new household's folder (again when a copy left
 * there is not whole) and runs that copy's `hogar-nuevo` with what it needs on stdin. `decir` tells the person each step.
 * Returns the exit status of step 3.
 */
export function crearDesdeLaTerminal({ raiz, pedido, paquete, ruta = rutaDeLaLista(), ejecutar = ejecutarProceso, decir = () => {} }) {
  const p = tomarPedido(pedido);
  const e = instalacionesDeLaMac({ ruta }).find((x) => x.fila === p.fila);
  if (!e || !existsSync(join(e.carpeta, MARCA_HOGAR_NUEVO))) throw fallo("hogar-no-esta-por-crear");
  const tipo = tipoPorCrear(e.carpeta);
  if (!tipo) throw fallo("hogar-sin-tipo");
  if (!esPaqueteDeFinco(paquete)) throw fallo("sin-paquete");
  const destino = join(e.carpeta, PAQUETE_DEL_HOGAR);
  if (!esPaqueteDeFinco(destino)) {
    decir(`Copiando finco a la carpeta de «${e.nombre}»…`);
    rmSync(destino, { recursive: true, force: true });
    const r = ejecutar("ditto", [paquete, destino]);
    if (r.estado !== 0 || !esPaqueteDeFinco(destino)) { rmSync(destino, { recursive: true, force: true }); throw fallo("paquete-no-copiado"); }
  }
  decir(`Preparando «${e.nombre}»…`);
  const entrada = JSON.stringify({ formato: 1, titular: titularDe(raiz), personas: p.personas });
  const programa = join(destino, "Contents", "Resources", "programas", "hogar-nuevo");
  // No deadline: here the person reads, saves and types back their recovery code, and a kill would leave the shell that reads
  // it with echo off and the person with no word of what happened.
  return ejecutar(programa, [], { entrada, env: { ...process.env, FINCO_CARPETA: e.carpeta }, heredar: true, plazoMs: null }).estado;
}

/**
 * What step 3 reads on stdin: who administers (the list of people judges their login when they are saved) and, for a shared
 * book, its people, judged again here. Anything else is refused before a volume is made.
 */
function leerEntrada(texto, tipo) {
  let e;
  try { e = JSON.parse(texto); } catch { throw fallo("entrada-ilegible"); }
  if (e?.formato !== 1 || !Array.isArray(e.personas ?? [])) throw fallo("entrada-ilegible");
  const t = e.titular ?? null;
  if (t !== null && !(typeof t?.nombre === "string" && typeof t.login === "string")) throw fallo("entrada-ilegible");
  if (tipo !== "libro") return { titular: t, personas: [] };
  const yo = e.personas.findIndex((p) => p?.yo === true);
  return { titular: t, personas: personasDelLibro(e.personas, yo >= 0 ? yo : null) };
}

/**
 * Step 3, with the new household's own code: everything that needs the household itself. Each step looks first at what is
 * already there, so running it again finishes a making that stopped. `volumen` carries the volume's injections for tests
 * (`ejecutar`, `montado`, `identidad`, `opcionesLlave`) and the code's prompts (`mostrarCodigo`, `pedirCodigo`).
 */
export function terminarDentro({ raiz, entrada, volumen = {}, decir = () => {}, uuid = randomUUID }) {
  if (!existsSync(join(raiz, MARCA_HOGAR_NUEVO))) throw fallo("hogar-no-esta-por-crear");
  const tipo = tipoPorCrear(raiz);
  if (!tipo) throw fallo("hogar-sin-tipo");
  const { titular, personas } = leerEntrada(entrada, tipo);
  if (tipo === "libro" && !titular) throw fallo("libro-sin-administrador");
  const { mostrarCodigo, pedirCodigo, ...inyecciones } = volumen;
  if (!estadoDelVolumen(raiz).configurado) {
    decir("El hogar nuevo guarda sus datos cifrados. Su código de recuperación se muestra una sola vez:");
    crearVolumen({ raiz, mostrarCodigo, pedirCodigo, ...pick(inyecciones, ["ejecutar", "opcionesLlave", "azar", "tamano"]) });
  }
  abrirVolumen({ raiz, ...pick(inyecciones, ["ejecutar", "montado", "identidad", "opcionesLlave", "punto"]) });
  // The household goes inside the volume before the volume owns the installation: with the volume active and no pointer, every
  // reader refuses the household as incomplete.
  if (leerPuntero(raiz) === null) {
    const id = uuid();
    for (const c of CARPETAS_DEL_HOGAR) crearCarpetaPrivada(join(dirDeGeneracion(raiz, id), c));
    cambiarPuntero(raiz, id);
  }
  if (!leerEstadoVolumen(raiz)?.activo) activarVolumen(raiz);
  const dirHogar = join(raiz, "data", "hogar");
  if (titular && !leerPersonas(dirHogar).some((p) => p.persona === ID_ADMINISTRADOR)) guardarPersona(dirHogar, ID_ADMINISTRADOR, titular);
  if (tipo === "libro") iniciarElLibro(raiz, titular, personas);
  rmSync(join(raiz, MARCA_HOGAR_NUEVO), { force: true });
}

const pick = (o, claves) => Object.fromEntries(claves.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/**
 * The shared book: started once, and its people added through its own judge only while it has none, so running this again
 * after a stop never adds a person twice. The one the person marked as themselves is linked to their account here.
 */
function iniciarElLibro(raiz, titular, personas) {
  const ctx = contextoDelHogar(raiz);
  try { iniciarLibro(ctx, ADMINISTRA); } catch (e) { if (e?.motivo !== "hogar-ya-existe" && e?.message !== "hogar-ya-existe") throw e; }
  if (leerLibro(ctx, ADMINISTRA).personas.length) return;
  for (const p of personas) {
    const acto = { acto: "persona-anadir", nombre: p.nombre, peso: p.peso, ...(p.yo ? { persona_hogar: `${ID_ADMINISTRADOR}:${titular.login}` } : {}) };
    const s = simular(ctx, ADMINISTRA, acto);
    if (!s.ok) throw fallo(`libro-${s.motivo}`);
    const a = aplicar(ctx, ADMINISTRA, acto, s.token);
    if (!a.ok) throw fallo(`libro-${a.motivo}`);
  }
}
