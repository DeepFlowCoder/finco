// The package engine: installs the next finco.app, or goes back to the saved one, FROM the installed app
// with the .dmg (FIC-149, versions piece). It is the only version engine: the package has no git, so what
// changes is the whole finco.app.
//
// What it shares with the household: the record `data/version-instalada.json`, the restore point of the ledger and
// the write locks. The offer reader, which Novedades shows, reads the same record.
//
// RED: sólo `consultarOferta` y `instalarPaquete` la abren, y sólo cuando la persona presiona «Buscar
// versión nueva» o «Instalar». La fuente es el repo público fijo; no hay bandera ni archivo que la mueva.
// The only other thing reached is 127.0.0.1: the new version is rehearsed on a copy of the ledger and, once the package
// is swapped, opens the real household (`version-ensayo-previo.mjs`) BEFORE it counts as installed.
//
// DATOS: este módulo no escribe en `data/` más que el registro de versión y el punto de restauración
// (`crearPunto`), y sólo restaura el libro al VOLVER cuando la versión anterior no conoce sus migraciones.
import { accessSync, constants, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { rutaHogar } from "./hogar-unidad.mjs";
import { FILA_POR_OMISION, instalacionDe } from "./instalaciones-hogar.mjs";
import { dirRetenidaDeInstalacion, volumeWorkRoot, volumenActivo } from "./volumen-estado.mjs";
import { compararVersiones } from "./version.mjs";
import { notasParaPersonas } from "./novedades.mjs";
import { crearPunto, verificarPunto, ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { falloVersion, restaurarParaVersion } from "./version-restaurar.mjs";
import { cambiosDesde, exigirAppCerrada, guardarEstado, historial, leerEstadoVersion, marcaHistorial, migraciones } from "./version-registro.mjs";
import { conciliarRegistro, leerPaquete } from "./version-paquete-estado.mjs";
import { guardarOferta } from "./version-ofertas.mjs";
import { abrirHogarConPaquete, ensayarVersionNueva } from "./version-ensayo-previo.mjs";
import { exigirRotacionParaRecuperacion, leerLlaves, leerRevocadas, rotaLlaves, verificarFirma } from "./firma-version.mjs";

export const REPOSITORIO = "DeepFlowCoder/finco";
const RE_SHA = /^[a-f0-9]{40}$/;
const RE_HUELLA = /^[a-f0-9]{64}$/;
const RE_VERSION = /^v\d+\.\d+(?:\.\d+)?$/;
const MAX_DMG = 1024 ** 3;
const LIBRO = ARCHIVOS_RESTAURABLES[0];
const CARPETA = ".versiones";

/**
 * La fuente de versiones. El entorno puede mover la fuente SÓLO a un puerto de esta misma Mac
 * (`http://127.0.0.1:<puerto>`): es lo que permite probar la instalación de punta a punta sin publicar.
 */
export function fuenteDeVersiones(env = process.env) {
  const l = env.FC_VERSIONES_FUENTE;
  if (l && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(l)) return { api: `${l}/api`, descargas: `${l}/descargas` };
  return { api: `https://api.github.com/repos/${REPOSITORIO}`, descargas: `https://github.com/${REPOSITORIO}/releases/download` };
}

const chipDelPaquete = () => (process.arch === "arm64" ? "arm64" : "x86_64");

// The release source is public, so whoever can publish a release chooses the size of every body this module reads. The
// .sha256 and .sig files are a line and a small JSON; the list of releases carries the notes of 30 of them.
const MAX_TEXTO = 64 * 1024;
const MAX_JSON = 4 * 1024 * 1024;

/** Reads a body up to `tope` bytes and stops pulling from the stream the moment it passes: a length header is not trusted. */
async function leerCuerpo(r, tope) {
  const largo = Number(r.headers?.get?.("content-length"));
  if (Number.isFinite(largo) && largo > tope) { try { await r.body?.cancel(); } catch { /* the refusal is what counts */ } throw falloVersion("version-respuesta-excede-tope"); }
  if (!r.body) return "";
  const trozos = [];
  let bytes = 0;
  const lector = r.body.getReader();
  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      bytes += value.length;
      if (bytes > tope) throw falloVersion("version-respuesta-excede-tope");
      trozos.push(value);
    }
  } finally { try { await lector.cancel(); } catch { /* already closed */ } }
  return new TextDecoder("utf-8").decode(Buffer.concat(trozos));
}

async function leerJson(fetchFn, url) {
  let r;
  try { r = await fetchFn(url, { headers: { accept: "application/vnd.github+json", "user-agent": "finco" }, signal: AbortSignal.timeout(30000) }); }
  catch { throw falloVersion("version-sin-conexion"); }
  if (!r.ok) throw falloVersion("version-sin-conexion");
  try { return JSON.parse(await leerCuerpo(r, MAX_JSON)); } catch (e) { throw e.codigo ? e : falloVersion("version-sin-conexion"); }
}

async function leerTexto(fetchFn, url) {
  try {
    const r = await fetchFn(url, { headers: { "user-agent": "finco" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("http");
    return await leerCuerpo(r, MAX_TEXTO);
  } catch (e) { throw e.codigo ? e : falloVersion("version-sin-conexion"); }
}

const nombreDmg = (version, chip) => `finco-${version.slice(1)}-${chip}.dmg`;

/** De una versión publicada saca lo instalable para este chip, o por qué no se ofrece. */
function ofertable(r, chip, fuente) {
  const version = r?.tag_name;
  if (!RE_VERSION.test(version ?? "") || r.draft || r.prerelease) return { motivo: "no-publicada" };
  const dmg = nombreDmg(version, chip);
  const baja = (nombre) => {
    const a = (r.assets ?? []).find((x) => x?.name === nombre);
    const url = `${fuente.descargas}/${version}/${nombre}`;
    return a && a.browser_download_url === url ? url : null;
  };
  const url = baja(dmg), urlHuella = baja(`${dmg}.sha256`);
  if (!url || !urlHuella) return { version, motivo: "sin-paquete" };
  // A version without its signature is never offered: the signature, not the release page, is what makes it ours.
  const urlFirma = baja(`${dmg}.sig`);
  if (!urlFirma) return { version, motivo: "sin-firma" };
  let notas;
  try { if (notasParaPersonas(r.body ?? "").version !== version) throw new Error("otra-version"); notas = r.body; } catch { return { version, motivo: "sin-notas" }; }
  return { version, url, urlHuella, urlFirma, nombre: dmg, notas };
}

/**
 * What the offer promises: that THIS package, with the hash its release publishes, carries a signature the keys this copy
 * trusts accept for this version and file name. It reads only the two small files; the dmg is not downloaded, and at install
 * the downloaded bytes must still equal the signed hash. A connection failure is not a verdict on the release, so it
 * propagates; every other failure is that release's own motivo and the search goes on to the lower ones.
 * @returns {Promise<null | string>} the motivo that rules the release out, or null when it holds
 */
async function motivoDeFirma(o, { fetchFn, verificar }) {
  try {
    const huella = leerHuella(await leerTexto(fetchFn, o.urlHuella), o.nombre);
    const textoFirma = await leerTexto(fetchFn, o.urlFirma);
    verificar({ textoFirma, version: o.version, nombre: o.nombre, sha256: huella });
    return null;
  } catch (e) {
    if (e.codigo === "version-sin-conexion") throw e;
    if (e.codigo === "version-sin-llaves") return "sin-llaves";
    return "firma-invalida";
  }
}

/**
 * Consulta GitHub (sólo se llama al presionar «Buscar versión nueva») y arma la oferta con la forma de
 * `version-ofertas.mjs`, más `modo: "paquete"` para que la ventana diga lo que de verdad pasará.
 */
export async function consultarOferta({ registro, chip = chipDelPaquete(), fetchFn = fetch, fuente = fuenteDeVersiones(), ahora = new Date(), verificar = SISTEMA.verificarFirma }) {
  const actual = { version: registro.actual.version, commit: registro.actual.commit };
  const base = { formato: 1, leida_en: ahora.toISOString(), actual, estado: "al-dia", omitidas: [], puede_volver: registro.anterior !== null, modo: "paquete" };
  if (registro.fase !== "instalada") return { ...base, estado: "a-medias" };
  let publicadas;
  try { publicadas = await leerJson(fetchFn, `${fuente.api}/releases?per_page=30`); } catch { return { ...base, estado: "no-leida" }; }
  if (!Array.isArray(publicadas)) return { ...base, estado: "no-leida" };
  const omitidas = [];
  const candidatas = publicadas.filter((r) => RE_VERSION.test(r?.tag_name ?? "")).sort((a, b) => compararVersiones(b.tag_name, a.tag_name));
  for (const r of candidatas) {
    if (compararVersiones(r.tag_name, actual.version) <= 0) break;
    const o = ofertable(r, chip, fuente);
    if (!o.url) { if (o.version) omitidas.push({ version: o.version, motivo: o.motivo }); continue; }
    let motivo;
    try { motivo = await motivoDeFirma(o, { fetchFn, verificar }); } catch { return { ...base, estado: "no-leida", omitidas }; }
    if (motivo) { omitidas.push({ version: o.version, motivo }); continue; }
    let commit;
    try { commit = (await leerJson(fetchFn, `${fuente.api}/commits/${o.version}`)).sha; } catch { return { ...base, estado: "no-leida", omitidas }; }
    if (!RE_SHA.test(commit ?? "")) { omitidas.push({ version: o.version, motivo: "sin-commit" }); continue; }
    return { ...base, estado: "lista", version: o.version, commit, notas: o.notas, omitidas };
  }
  return { ...base, omitidas };
}

/** Lo que dice `ofertas` sin abrir red: lo que la última consulta dejó, o que no se ha consultado. */
export function ofertaSinRed({ registro, guardada, ahora = new Date() }) {
  if (guardada) return guardada;
  return { formato: 1, leida_en: ahora.toISOString(), actual: { version: registro.actual.version, commit: registro.actual.commit }, estado: registro.fase === "instalada" ? "sin-consultar" : "a-medias",
    omitidas: [], puede_volver: registro.anterior !== null, modo: "paquete" };
}

export const resumenDeOferta = (o) => ({ estado: o.estado, version: o.version ?? null, actual: o.actual?.version ?? null, puede_volver: o.puede_volver, modo: "paquete" });

/** La huella publicada junto al dmg: `<sha256>  <nombre>`. Sólo vale si nombra ESE dmg. */
export function leerHuella(texto, nombre) {
  const m = /^([a-f0-9]{64})[ \t]+\*?(\S+)\s*$/.exec(String(texto).trim());
  if (!m || m[2] !== nombre) throw falloVersion("version-huella-invalida");
  return m[1];
}

async function bajar(fetchFn, url, destino) {
  let r;
  try { r = await fetchFn(url, { headers: { "user-agent": "finco" }, redirect: "follow" }); } catch { throw falloVersion("version-sin-conexion"); }
  if (!r.ok || !r.body) throw falloVersion("version-sin-conexion");
  const hash = createHash("sha256");
  let bytes = 0;
  const contar = async function* (fuente) {
    for await (const trozo of fuente) {
      bytes += trozo.length;
      if (bytes > MAX_DMG) throw falloVersion("version-paquete-invalido");
      hash.update(trozo);
      yield trozo;
    }
  };
  try { await pipeline(Readable.fromWeb(r.body), contar, createWriteStream(destino, { mode: 0o600, flags: "wx" })); }
  catch (e) { if (e.codigo) throw e; throw falloVersion("version-sin-conexion"); }
  return { sha256: hash.digest("hex"), bytes };
}

const correr = (bin, args, codigo) => {
  try { return execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }).trim(); }
  catch { throw falloVersion(codigo); } // Ni rutas privadas ni errores de las herramientas salen.
};

/** Lo que toca el sistema; las pruebas ponen sustitutos y el CLI usa éstos. */
export const SISTEMA = Object.freeze({
  fetchFn: (...a) => fetch(...a),
  descargar: bajar,
  montar(dmg, punto) {
    correr("hdiutil", ["attach", dmg, "-readonly", "-nobrowse", "-noverify", "-mountpoint", punto], "version-paquete-invalido");
    return () => { try { execFileSync("hdiutil", ["detach", punto, "-force"], { stdio: "ignore", timeout: 60000 }); } catch { /* ya estaba desmontado */ } };
  },
  copiar: (de, a) => correr("ditto", [de, a], "version-copia-fallo"),
  verificarFirma: (datos) => verificarFirma({ ...datos, llaves: leerLlaves(), revocadas: leerRevocadas() }),
  // Does the package's own keys file change what this copy trusts? The recovery key may sign only a release that does.
  rotaLlaves: (app) => rotaLlaves(undefined, join(app, "Contents/Resources/codigo/scripts/lib/llaves-firma.json")),
  firma: (app) => correr("codesign", ["--verify", "--strict", app], "version-paquete-invalido"),
  chips: (app) => correr("lipo", ["-archs", join(app, "Contents/MacOS/finco")], "version-paquete-invalido").split(/\s+/),
  // El Node que trae la app tiene que arrancar: una app que no abre ni su propio Node no se instala.
  probar: (app) => correr(join(app, "Contents/Resources/bin/node"), ["--version"], "version-paquete-invalido"),
  // The new version migrates a copy of the ledger and starts on it before the package is touched; after the swap it
  // must open the real household before the record says it is installed.
  ensayar: (opciones) => ensayarVersionNueva(opciones),
  abrir: (opciones) => abrirHogarConPaquete(opciones),
});

/** The copy target must start empty: whatever an earlier cut run left in `.finco-nuevo-<pid>` must not end up in the installed app. */
function vaciarDestino(ruta) {
  try { rmSync(ruta, { recursive: true, force: true }); } catch { /* the check below is the verdict */ }
  if (existsSync(ruta)) throw falloVersion("version-copia-fallo");
}

function exigirEscribible(paquete) {
  try { accessSync(dirname(paquete), constants.W_OK); } catch { throw falloVersion("version-sin-permiso"); }
  if (!existsSync(join(paquete, "Contents/Resources/version"))) throw falloVersion("version-paquete-invalido");
}

/** Swaps the finco.app at `paquete` for `nuevo` in two renames in the same folder; returns where the old app went. Each rename is atomic, the pair is not: a cut between them leaves the old app at `.finco-viejo-*` (see the cut cases in the test). */
function intercambiar(paquete, nuevo) {
  const viejo = join(dirname(paquete), `.finco-viejo-${process.pid}-${randomUUID().slice(0, 8)}`);
  renameSync(paquete, viejo);
  try { renameSync(nuevo, paquete); } catch (e) { renameSync(viejo, paquete); throw e; }
  return viejo;
}

// A cut can leave the matching copy under either name. Its contents, not its name, identify it.
function copiaGuardada(carpeta, objetivo) {
  for (const nombre of ["anterior-nuevo", "anterior"]) {
    const app = join(carpeta, nombre, "finco.app");
    try {
      const p = leerPaquete(app);
      if (p.commit === objetivo.commit && p.version === objetivo.version) return app;
    } catch { /* this copy is absent or unreadable: the other one may still match */ }
  }
  throw falloVersion("version-paquete-invalido");
}

export async function cambiarPaquete({ raiz, paquete, version, volver = false, confirmar = async () => false, decir = () => {}, sistema = SISTEMA, fuente = fuenteDeVersiones(), chip = chipDelPaquete() }) {
  exigirAppCerrada(raiz);
  exigirEscribible(paquete);
  // `datos` is the household's data/; the version record, its history and the restore points stay with the installation.
  const datos = rutaHogar("data", raiz), local = join(raiz, "data");
  const carpeta = join(raiz, CARPETA);
  const rutas = [...ARCHIVOS_RESTAURABLES, "estados_cuenta"].map((r) => join(datos, r)).concat([join(dirRetenidaDeInstalacion(raiz, "restauracion"), "restauracion"), join(local, "version-instalada.json")]);
  const candado = tomarCandados(rutas, autorDeEscritura({ acto: volver ? "version.volver" : "version.instalar" }));
  const desarmar = liberarAlSalir(candado);
  const entornoAnterior = process.env.FC_CANDADOS_ESCRITURA;
  process.env.FC_CANDADOS_ESCRITURA = JSON.stringify(candado.permisos);
  const trabajo = join(carpeta, `trabajo-${process.pid}`);
  const limpiezas = [];
  let original, pendiente, viejo = null, tocado = false, datosTocados = false;
  try {
    const yo = leerPaquete(paquete);
    const c = conciliarRegistro({ raiz, paquete });
    if (c.estado !== "listo") throw falloVersion("version-estado-invalido");
    original = c.registro;
    if (original.fase !== "instalada" && !volver) throw falloVersion("version-recuperacion-pendiente");
    mkdirSync(trabajo, { recursive: true, mode: 0o700 });
    limpiezas.push(() => rmSync(trabajo, { recursive: true, force: true }));
    let objetivo, nuevoApp, restaurar = false, anterior = null;

    // A package from before the rows would run this folder with row 1's ports, log and labels. Only a folder that is not row 1 needs
    // that check; a folder whose row cannot be read now is refused before anything is written, never taken for a compatible row.
    const exigirFilaCompatible = () => {
      let fila;
      try { fila = instalacionDe(raiz).fila; } catch { throw falloVersion("version-sin-formato-hogar"); }
      if (fila !== FILA_POR_OMISION.fila && !existsSync(join(nuevoApp, "Contents/Resources/codigo/scripts/instalacion.mjs"))) throw falloVersion("version-sin-formato-hogar");
    };

    if (volver) {
      objetivo = original.anterior;
      if (!objetivo) throw falloVersion("version-sin-anterior");
      // The copy to return to is the one whose version and commit the record names: `anterior-nuevo` while an
      // install is cut before its swap, `anterior` after it. Whichever step the cut reached, one of them matches.
      const guardadaApp = copiaGuardada(carpeta, objetivo);
      verificarPunto({ raizDatos: datos, id: objetivo.punto });
      const antes = migraciones(join(dirRetenidaDeInstalacion(raiz, "restauracion"), "restauracion", objetivo.punto, "contenido", LIBRO));
      // Un corte durante el reemplazo puede dejar momentáneamente sin libro: el diario obliga a restaurar.
      const ahora = original.fase !== "instalada" && original.restaurar === true ? [] : migraciones(join(datos, LIBRO));
      restaurar = original.restaurar === true || JSON.stringify(antes) !== JSON.stringify(ahora);
      const conocidas = new Set(readdirSync(join(guardadaApp, "Contents/Resources/codigo/db/migrations")));
      if ((restaurar ? antes : ahora).some((n) => !conocidas.has(n))) throw falloVersion("version-punto-incompatible");
      decir(restaurar ? `${cambiosDesde(local, objetivo.historial)}\nVolver restaura los datos anteriores; se pierden los cambios posteriores del libro, JSON y modelo. Comentarios, historial y sesiones de acceso se conservan.`
        : "Volver cambia el código y conserva los datos actuales: no hubo migraciones.");
      if (!await confirmar("¿Volver a la versión anterior? Escribe sí:")) throw falloVersion("version-cancelada");
      if (restaurar && !await confirmar("Segundo sí: ¿restaurar los datos anteriores? Escribe sí:")) throw falloVersion("version-cancelada");
      nuevoApp = join(dirname(paquete), `.finco-nuevo-${process.pid}`);
      limpiezas.push(() => rmSync(nuevoApp, { recursive: true, force: true }));
      vaciarDestino(nuevoApp);
      sistema.copiar(guardadaApp, nuevoApp);
    } else {
      if (!RE_VERSION.test(version ?? "")) throw falloVersion("version-tag-invalido");
      if (version === yo.version || compararVersiones(version, yo.version) < 0) throw falloVersion("version-ya-instalada");
      const r = await leerJson(sistema.fetchFn, `${fuente.api}/releases/tags/${version}`);
      const o = ofertable(r, chip, fuente);
      if (!o.url) throw falloVersion(o.motivo === "sin-firma" ? "version-sin-firma" : "version-sin-paquete");
      const commit = (await leerJson(sistema.fetchFn, `${fuente.api}/commits/${version}`)).sha;
      if (!RE_SHA.test(commit ?? "")) throw falloVersion("version-sin-paquete");
      const huella = leerHuella(await leerTexto(sistema.fetchFn, o.urlHuella), o.nombre);
      // The signature file is read before the package is downloaded: a release without a signature costs no download.
      const textoFirma = await leerTexto(sistema.fetchFn, o.urlFirma);
      decir(`Se descarga ${o.nombre} del repositorio público de finco y se comprueba su firma y su huella SHA256 (${huella.slice(0, 12)}…) antes de instalarla.`);
      const dmg = join(trabajo, o.nombre);
      const bajado = await sistema.descargar(sistema.fetchFn, o.url, dmg);
      if (bajado.sha256 !== huella) throw falloVersion("version-huella-no-coincide");
      // The hash above only says the download is the file the release names; the signature says the maintainer's key approved
      // exactly this file as exactly this version. Nothing is mounted or opened before it holds.
      const firmante = sistema.verificarFirma({ textoFirma, version, nombre: o.nombre, sha256: bajado.sha256 });
      const punto = join(trabajo, "montaje");
      mkdirSync(punto);
      limpiezas.push(sistema.montar(dmg, punto));
      const app = join(punto, "finco.app");
      const trae = leerPaquete(app);
      if (trae.version !== version || trae.commit !== commit) throw falloVersion("version-paquete-invalido");
      exigirRotacionParaRecuperacion({ papel: firmante.papel, rota: firmante.papel !== "recuperacion" || sistema.rotaLlaves(app) });
      sistema.firma(app);
      if (!sistema.chips(app).includes(chip)) throw falloVersion("version-paquete-invalido");
      nuevoApp = join(dirname(paquete), `.finco-nuevo-${process.pid}`);
      limpiezas.push(() => rmSync(nuevoApp, { recursive: true, force: true }));
      vaciarDestino(nuevoApp);
      sistema.copiar(app, nuevoApp);
      // Refused before the candidate runs: its rehearsal opens the household's register with the candidate's own code.
      exigirFilaCompatible();
      sistema.probar(nuevoApp);
      // Nothing of the household or the installed app has been touched yet: a failure here changes nothing.
      await sistema.ensayar({ app: nuevoApp, libro: join(datos, LIBRO), fetchFn: sistema.fetchFn, trabajo: volumeWorkRoot(raiz, tmpdir()) });
      objetivo = { version, commit };
    }

    if (volumenActivo(raiz) && !existsSync(join(nuevoApp, "Contents/Resources/codigo/scripts/volumen.mjs"))) throw falloVersion("version-sin-formato-hogar");
    // Code that predates the single-unit household would look for the ledger where it no longer is and start an empty one.
    if (existsSync(join(raiz, "hogar-actual")) && !existsSync(join(nuevoApp, "Contents/Resources/codigo/scripts/lib/hogar-unidad.mjs"))) throw falloVersion("version-sin-formato-hogar");

    exigirFilaCompatible();

    if (!volver) {
      // La referencia de vuelta: el punto de restauración del libro y una copia de ESTE finco.app.
      const puntoRestauracion = await crearPunto({ raizDatos: datos, motivo: "instalar" });
      const copia = join(carpeta, "anterior-nuevo");
      rmSync(copia, { recursive: true, force: true });
      mkdirSync(copia, { recursive: true, mode: 0o700 });
      sistema.copiar(paquete, join(copia, "finco.app"));
      limpiezas.push(() => rmSync(copia, { recursive: true, force: true }));
      // The mark travels with the saved copy: going back to a package nobody signature-checked must not read as a clean install.
      anterior = { version: yo.version, commit: yo.commit, punto: puntoRestauracion.id, historial: marcaHistorial(historial(local)), ...(original.fuera_del_motor === true ? { fuera_del_motor: true } : {}) };
    }
    pendiente = { formato: 1, fase: volver ? "volviendo" : "instalando", actual: { version: objetivo.version, commit: objetivo.commit },
      anterior: volver ? objetivo : anterior, servicios: [], restaurar, instalada_en: new Date().toISOString(),
      ...(volver && objetivo.fuera_del_motor === true ? { fuera_del_motor: true } : {}) };
    guardarEstado(local, pendiente);
    tocado = true;
    if (restaurar) {
      // Conserva también el estado que se abandona.
      if (original.fase === "instalada") {
        const rescate = await crearPunto({ raizDatos: datos, motivo: "manual", retener: Number.MAX_SAFE_INTEGER });
        pendiente.rescate = rescate.id;
        guardarEstado(local, pendiente);
      }
      datosTocados = true;
      restaurarParaVersion(datos, objetivo.punto);
    }
    viejo = intercambiar(paquete, nuevoApp);
    const quedo = leerPaquete(paquete);
    if (quedo.commit !== objetivo.commit) throw falloVersion("version-paquete-invalido");
    // A version counts as installed only after it opened the household; until then the previous one stays. Going back
    // skips this: it is the way out when a version does not open, so it cannot depend on one.
    if (!volver) await sistema.abrir({ app: paquete, carpeta: raiz, fetchFn: sistema.fetchFn, trabajo: volumeWorkRoot(raiz, tmpdir()) });
    if (!volver) {
      rmSync(join(carpeta, "anterior"), { recursive: true, force: true });
      renameSync(join(carpeta, "anterior-nuevo"), join(carpeta, "anterior"));
    }
    guardarEstado(local, { ...pendiente, fase: "instalada", anterior: volver ? null : anterior, restaurar: false });
    // Past the final record nothing is undone: a leftover copy is residue, never a failed install.
    tocado = false;
    decir(volver ? "Versión anterior recuperada y verificada." : "Versión instalada y verificada.");
    try {
      // The copies go only after the final record is written: a cut before that keeps a copy the record can still return to.
      if (volver) {
        rmSync(join(carpeta, "anterior"), { recursive: true, force: true });
        rmSync(join(carpeta, "anterior-nuevo"), { recursive: true, force: true });
      }
      rmSync(viejo, { recursive: true, force: true });
    } catch {}
  } catch (e) {
    if (tocado) await deshacer();
    throw e;
  } finally {
    for (const l of limpiezas.reverse()) { try { l(); } catch { /* sólo limpieza */ } }
    desarmar();
    if (entornoAnterior === undefined) delete process.env.FC_CANDADOS_ESCRITURA;
    else process.env.FC_CANDADOS_ESCRITURA = entornoAnterior;
    candado.liberar();
  }

  async function deshacer() {
    try {
      const habiaIntercambio = viejo !== null;
      if (viejo) { rmSync(paquete, { recursive: true, force: true }); renameSync(viejo, paquete); viejo = null; }
      if (!volver) {
        // After the swap the new code may have read the ledger while trying to open the household, but it never migrated it
        // (the rehearsal did that on a copy): restoring the point is a cheap safeguard, not a repair.
        if (datosTocados) restaurarParaVersion(datos, pendiente.anterior.punto);
        guardarEstado(local, original);
        // The failed open already copied the new code into the folder of use and marked it: the restored package copies its own
        // back, otherwise its `ofertas` waits for a marker it never sees. Best effort: the record is already the previous one.
        if (habiaIntercambio) { try { await sistema.abrir({ app: paquete, carpeta: raiz, fetchFn: sistema.fetchFn, trabajo: volumeWorkRoot(raiz, tmpdir()) }); } catch { /* the window's next start copies it */ } }
        return;
      }
      if (datosTocados) throw new Error("datos-restaurados");
      guardarEstado(local, original);
    } catch {
      // Tras restaurar datos no se vuelve sola al esquema nuevo: queda el diario y el punto para repetir `volver`.
      guardarEstado(local, { ...pendiente, fase: "recuperacion-pendiente", restaurar: !volver || pendiente.restaurar === true });
      throw falloVersion("version-recuperacion-pendiente");
    }
  }
}

/** `ofertas`: sin `consultar` no abre red. Deja la oferta en `data/` y dice el resumen. */
export async function ofertas({ raiz, paquete, consultar = false, sistema = SISTEMA, fuente = fuenteDeVersiones(), chip = chipDelPaquete(), ahora = new Date() }) {
  const c = conciliarRegistro({ raiz, paquete, ahora });
  if (c.estado !== "listo") return { estado: "sin-registro", version: null, actual: null, puede_volver: false, modo: "paquete" };
  let oferta;
  if (consultar) oferta = await consultarOferta({ registro: c.registro, chip, fetchFn: sistema.fetchFn, fuente, ahora, verificar: sistema.verificarFirma });
  else oferta = ofertaSinRed({ registro: c.registro, guardada: leerGuardada(raiz, c.registro), ahora });
  if (consultar || !oferta.guardadaYa) guardarOferta(raiz, oferta);
  return resumenDeOferta(oferta);
}

function leerGuardada(raiz, registro) {
  try {
    const t = JSON.parse(readFileSync(join(raiz, "data", "version-oferta.json"), "utf8"));
    if (t?.actual?.commit !== registro.actual.commit || t?.modo !== "paquete") return null;
    // «a medias» describes an install or a go-back in progress; once the record is final it no longer applies.
    if (t.estado === "a-medias" && registro.fase === "instalada") return null;
    // While an install or go-back is pending the record decides, whatever the saved offer says.
    if (registro.fase !== "instalada") return { ...t, estado: "a-medias", puede_volver: registro.anterior !== null, guardadaYa: true };
    return { ...t, puede_volver: registro.anterior !== null, guardadaYa: true };
  } catch { return null; }
}
