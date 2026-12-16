// Orquestación V3. El proceso y sus imports sobreviven al checkout; las comprobaciones
// se ejecutan en procesos nuevos, con el código de la versión que se está probando.
import { readFileSync, renameSync, unlinkSync, readdirSync, realpathSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { abrirLedgerLectura } from "./ledger.mjs";
import { crearPunto, verificarPunto, ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { partesDeVersion } from "./version.mjs";
import { horaLocal } from "./fecha-local.mjs";
import { shaDeTexto } from "./acciones/json-privado.mjs";
import { archivoSeguro, escribirVerificado, restaurarParaVersion, falloVersion } from "./version-restaurar.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const ESTADO = "version-instalada.json";
const LIBRO = ARCHIVOS_RESTAURABLES[0];
const SERVICIOS = Object.freeze(["tablero", "avisos", "hogar"]);
const RE_SHA = /^[a-f0-9]{40}$/;

function ejecutar(raiz, bin, args, codigo, extra = {}) {
  try {
    return execFileSync(bin, args, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      timeout: 15 * 60 * 1000, maxBuffer: 32 * 1024 * 1024, ...extra }).trim();
  } catch { throw falloVersion(codigo); } // Ni rutas privadas ni errores del lector salen.
}
const git = (raiz, args) => ejecutar(raiz, "git", args, "version-git-fallo");
const cabeza = (raiz) => git(raiz, ["rev-parse", "--verify", "HEAD^{commit}"]);
function checkout(raiz, commit) {
  git(raiz, ["checkout", "--detach", commit]);
  if (cabeza(raiz) !== commit) throw falloVersion("version-checkout-no-verificado");
}
function exigirLimpio(raiz) {
  if (realpathSync(git(raiz, ["rev-parse", "--show-toplevel"])) !== realpathSync(raiz)) throw falloVersion("version-arbol-distinto");
  if (git(raiz, ["status", "--porcelain", "--untracked-files=all"])) throw falloVersion("version-arbol-sucio");
  if (git(raiz, ["rev-parse", "--is-shallow-repository"]) !== "false") throw falloVersion("version-historia-incompleta");
}
function tag(raiz, version) {
  partesDeVersion(version);
  const ref = `refs/tags/${version}`;
  if (git(raiz, ["cat-file", "-t", ref]) !== "tag") throw falloVersion("version-tag-no-anotado");
  const commit = git(raiz, ["rev-parse", "--verify", `${ref}^{commit}`]);
  if (!RE_SHA.test(commit)) throw falloVersion("version-tag-invalido");
  // Un tag sin herramientas de vuelta no es instalable.
  git(raiz, ["cat-file", "-e", `${commit}:ops/version.sh`]);
  git(raiz, ["cat-file", "-e", `${commit}:releases/${version}.md`]);
  return { version, commit };
}
export function leerEstadoVersion(raizDatos) {
  const s = archivoSeguro(raizDatos, ESTADO);
  if (!s) return null;
  if (!s.isFile()) throw falloVersion("version-estado-invalido");
  let e;
  try { e = JSON.parse(readFileSync(join(raizDatos, ESTADO), "utf8")); }
  catch { throw falloVersion("version-estado-invalido"); }
  const valida = (v) => v && RE_SHA.test(v.commit) && (v.version === null || /^v\d+\.\d+(?:\.\d+)?$/.test(v.version));
  if (e.formato !== 1 || !["instalada", "instalando", "volviendo", "recuperacion-pendiente"].includes(e.fase)
    || !valida(e.actual) || (e.anterior !== null && (!valida(e.anterior) || typeof e.anterior.punto !== "string"))
    || !Array.isArray(e.servicios) || e.servicios.some((s) => !SERVICIOS.includes(s))
    || !Number.isFinite(Date.parse(e.instalada_en))) throw falloVersion("version-estado-invalido");
  return e;
}
export function guardarEstado(raizDatos, estado) {
  archivoSeguro(raizDatos, ESTADO);
  if (estado === null) {
    if (archivoSeguro(raizDatos, ESTADO)) unlinkSync(join(raizDatos, ESTADO));
    if (archivoSeguro(raizDatos, ESTADO)) throw falloVersion("version-estado-no-verificado");
    return;
  }
  const texto = `${JSON.stringify(estado, null, 2)}\n`;
  const temporal = join(raizDatos, `.version-${randomUUID()}`);
  escribirVerificado(temporal, texto);
  renameSync(temporal, join(raizDatos, ESTADO));
  if (readFileSync(join(raizDatos, ESTADO), "utf8") !== texto) throw falloVersion("version-estado-no-verificado");
  leerEstadoVersion(raizDatos);
}
export function migraciones(ruta) {
  const db = abrirLedgerLectura(ruta);
  try { return db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre); }
  finally { db.close(); }
}
export function historial(raizDatos) {
  const r = "invocaciones-escritura.log";
  if (!archivoSeguro(raizDatos, r)) return Buffer.alloc(0);
  return readFileSync(join(raizDatos, r));
}
export const marcaHistorial = (bytes) => ({ bytes: bytes.length, sha256: shaDeTexto(bytes) });
export function cambiosDesde(raizDatos, marca) {
  let bytes;
  try { bytes = historial(raizDatos); }
  catch { return "El historial no se puede leer; no se puede contar lo que se perdería."; }
  if (!Number.isSafeInteger(marca?.bytes) || marca.bytes < 0 || marca.bytes > bytes.length
    || shaDeTexto(bytes.subarray(0, marca.bytes)) !== marca.sha256) return "El historial no permite contar los cambios desde la instalación.";
  let tuyos = 0, otros = 0, sinAutor = 0;
  for (const linea of bytes.subarray(marca.bytes).toString("utf8").split("\n").filter(Boolean)) {
    let r;
    try { r = JSON.parse(linea); } catch { return "El historial está incompleto; no se puede contar lo que se perdería."; }
    if (r.escrito === true) {
      if (r.quien === "titular") tuyos++;
      else if (r.quien) otros++;
      else sinAutor++;
    } else if (!Object.hasOwn(r, "escrito")) return "El historial antiguo no permite contar los cambios que se perderían.";
  }
  return `Desde la instalación hubo ${tuyos + otros + sinAutor} cambios registrados: ${tuyos} tuyos, ${otros} de otra persona y ${sinAutor} sin autor.`;
}
function dominio() { return `gui/${process.getuid()}`; }
function destinoServicio(s) { return `${dominio()}/com.finanzas-control.${s}`; }
function plistServicio(s) { return join(process.env.FC_LAUNCHAGENTS ?? join(process.env.HOME, "Library/LaunchAgents"), `com.finanzas-control.${s}.plist`); }
function cargado(raiz, s) {
  try { return execFileSync("launchctl", ["print", destinoServicio(s)], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 }); }
  catch (e) { if (e.code === "ENOENT") throw falloVersion("version-launchctl-ausente"); if (e.status === 113) return null; throw falloVersion("version-launchctl-fallo"); }
}
function serviciosDelArbol(raiz) {
  return SERVICIOS.filter((s) => {
    const salida = cargado(raiz, s);
    if (salida === null) return false;
    // El plist instalado, no una plantilla del repo, fija el checkout servido.
    let texto;
    try { texto = readFileSync(plistServicio(s), "utf8"); } catch { throw falloVersion("version-servicio-no-verificable"); }
    const xmlRaiz = raiz.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    if (!texto.includes(`${xmlRaiz}/scripts/`)) throw falloVersion("version-servicio-de-otro-arbol");
    return true;
  });
}
function reiniciar(raiz, servicios) {
  for (const s of servicios) {
    ejecutar(raiz, "launchctl", ["kickstart", "-k", destinoServicio(s)], "version-reinicio-fallo");
    if (cargado(raiz, s) === null) throw falloVersion("version-reinicio-no-verificado");
  }
}
function detener(raiz, servicios) {
  for (const s of servicios) {
    if (cargado(raiz, s) !== null) ejecutar(raiz, "launchctl", ["bootout", destinoServicio(s)], "version-detencion-fallo");
    if (cargado(raiz, s) !== null) throw falloVersion("version-detencion-no-verificada");
  }
}
function levantar(raiz, servicios) {
  for (const s of servicios) {
    if (cargado(raiz, s) === null) ejecutar(raiz, "launchctl", ["bootstrap", dominio(), plistServicio(s)], "version-reinicio-fallo");
    if (cargado(raiz, s) === null) throw falloVersion("version-reinicio-no-verificado");
  }
}
export function exigirAppCerrada(raiz) {
  try {
    const pids = execFileSync("lsof", ["-nP", "-iTCP:8096", "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloVersion("version-cierra-app-local");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1) throw falloVersion("version-app-no-verificable");
  }
}
function comprobar(raiz, version) {
  // Una invocación desde node:test no debe convertir --test en una ejecución
  // recursiva omitida por el runner. Se prueba realmente la versión candidata.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const node = (args, codigo) => ejecutar(raiz, process.execPath, args, codigo, { env });
  if (version) node(["scripts/version.mjs", "auditar", version], "version-notas-rojas");
  const lista = node(["scripts/tandas.mjs", "rapidas"], "version-tanda-no-consultable").split(/\s+/).filter(Boolean);
  if (!lista.length || lista.some((r) => !/^scripts\/[a-zA-Z0-9/_-]+\.test\.mjs$/.test(r))) throw falloVersion("version-tanda-invalida");
  node(["--test", ...lista], "version-pruebas-rojas");
  node(["scripts/regresion-estados.mjs"], "version-lectores-rojos");
  node(["scripts/self-audit.mjs", "--no-reexec"], "version-auditoria-roja");
  // Comprueba el esquema contra el código que AHORA está en disco, no contra
  // los imports del proceso que arrancó antes del checkout.
  const conocidas = new Set(readdirSync(join(raiz, "db/migrations")).filter((f) => f.endsWith(".sql")));
  if (migraciones(rutaHogar(join("data", LIBRO), raiz)).some((n) => !conocidas.has(n))) throw falloVersion("version-esquema-incompatible");
}

export function estadoVersion(raiz) {
  raiz = realpathSync(raiz);
  const e = leerEstadoVersion(join(raiz, "data"));
  const commit = cabeza(raiz);
  if (!e) return { texto: "Sin versión instalada por esta herramienta.", ok: true };
  const coincide = commit === e.actual.commit;
  return { texto: `${e.actual.version ?? "código anterior sin etiqueta"} · ${e.fase} · instalada ${horaLocal(e.instalada_en)}\n${coincide ? "El checkout coincide." : "ALERTA: el checkout difiere del registro."}\n${e.anterior ? "Hay una versión anterior: sh ops/version.sh volver" : "Sin versión anterior guardada."}`, ok: coincide && e.fase === "instalada" };
}

export async function cambiarVersion(raiz, { version, volver = false, confirmar = async () => false, decir = () => {} }) {
  raiz = realpathSync(raiz);
  exigirLimpio(raiz);
  exigirAppCerrada(raiz);
  // `datos` is the household's data/; the installed-version record, its history and the restore points stay with the installation.
  const datos = rutaHogar("data", raiz), local = join(raiz, "data");
  const rutas = [...ARCHIVOS_RESTAURABLES, "estados_cuenta"].map((r) => join(datos, r)).concat(["restauracion", ESTADO].map((r) => join(local, r)));
  const candado = tomarCandados(rutas, autorDeEscritura({ acto: volver ? "version.volver" : "version.instalar" }));
  // Toda salida libera: el finally cubre las excepciones; esto cubre un process.exit
  // directo de cualquier helper y SIGINT/SIGTERM. Sólo SIGKILL deja huérfano (a propósito).
  const desarmar = liberarAlSalir(candado);
  const entornoAnterior = process.env.FC_CANDADOS_ESCRITURA;
  process.env.FC_CANDADOS_ESCRITURA = JSON.stringify(candado.permisos);
  let original, pendiente, origen, tocado = false, serviciosTocados = false, datosTocados = false;
  try {
    original = leerEstadoVersion(local);
    origen = { commit: cabeza(raiz), version: original?.actual.version ?? null };
    if (original && original.fase !== "instalada" && !volver) throw falloVersion("version-recuperacion-pendiente");
    if (original?.fase === "instalada" && origen.commit !== original.actual.commit) throw falloVersion("version-checkout-difiere");
    const objetivo = volver ? original?.anterior : tag(raiz, version);
    if (!objetivo) throw falloVersion("version-sin-anterior");
    if (objetivo.commit === origen.commit && original?.fase === "instalada") throw falloVersion("version-ya-instalada");
    if (objetivo.version && tag(raiz, objetivo.version).commit !== objetivo.commit) throw falloVersion("version-tag-movido");
    // Code that predates the single-unit household would look for the ledger where it no longer is and start an empty one.
    if (existsSync(join(raiz, "hogar-actual"))) {
      try { git(raiz, ["cat-file", "-e", `${objetivo.commit}:scripts/lib/hogar-unidad.mjs`]); } catch { throw falloVersion("version-sin-formato-hogar"); }
    }
    let restaurar = false;
    if (volver) {
      verificarPunto({ raizDatos: datos, id: objetivo.punto });
      const antes = migraciones(join(local, "restauracion", objetivo.punto, "contenido", LIBRO));
      // Un corte durante el reemplazo puede dejar momentáneamente sin libro.
      // El diario obliga a restaurar; no exige leer ese archivo incompleto.
      const ahora = original.fase !== "instalada" && original.restaurar === true ? [] : migraciones(join(datos, LIBRO));
      restaurar = original.restaurar === true || JSON.stringify(antes) !== JSON.stringify(ahora);
      const conocidas = new Set(git(raiz, ["ls-tree", "--name-only", `${objetivo.commit}:db/migrations`]).split("\n"));
      if ((restaurar ? antes : ahora).some((n) => !conocidas.has(n))) throw falloVersion("version-punto-incompatible");
      decir(restaurar ? `${cambiosDesde(local, objetivo.historial)}\nVolver restaura los datos anteriores; se pierden los cambios posteriores del libro, JSON y modelo. Comentarios, historial y sesiones de acceso se conservan.`
        : "Volver cambia el código y conserva los datos actuales: no hubo migraciones.");
      if (!await confirmar("¿Volver a la versión anterior? Escribe sí:")) throw falloVersion("version-cancelada");
      if (restaurar && !await confirmar("Segundo sí: ¿restaurar los datos anteriores? Escribe sí:")) throw falloVersion("version-cancelada");
    }
    const servicios = original?.fase !== "instalada" && volver ? original.servicios : serviciosDelArbol(raiz);
    // La referencia de vuelta queda fijada al SHA, nunca a una rama móvil.
    let anterior = null;
    if (!volver) {
      const punto = await crearPunto({ raizDatos: datos, motivo: "instalar" });
      anterior = { ...origen, punto: punto.id, historial: marcaHistorial(historial(local)) };
    }
    pendiente = { formato: 1, fase: volver ? "volviendo" : "instalando", actual: { version: objetivo.version, commit: objetivo.commit },
      anterior: volver ? objetivo : anterior, servicios, restaurar, instalada_en: new Date().toISOString() };
    guardarEstado(local, pendiente);
    tocado = true;
    if (restaurar) {
      // Conserva también el estado que se abandona. No lo poda al crear éste.
      // Al retomar un reemplazo interrumpido ya no hay un conjunto vivo completo.
      if (original.fase === "instalada") {
        const rescate = await crearPunto({ raizDatos: datos, motivo: "manual", retener: Number.MAX_SAFE_INTEGER });
        pendiente.rescate = rescate.id;
        guardarEstado(local, pendiente);
      }
      serviciosTocados = true;
      detener(raiz, servicios);
      datosTocados = true;
      restaurarParaVersion(datos, objetivo.punto);
    }
    checkout(raiz, objetivo.commit);
    comprobar(raiz, objetivo.version);
    serviciosTocados = true;
    if (restaurar) levantar(raiz, servicios);
    else reiniciar(raiz, servicios);
    guardarEstado(local, { ...pendiente, fase: "instalada", anterior: volver ? null : anterior, restaurar: false });
    decir(volver ? "Versión anterior recuperada y verificada." : "Versión instalada y verificada.");
  } catch (e) {
    if (tocado) {
      if (!volver) {
        try {
          // La validación está bajo candado: nada legítimo pudo escribir desde
          // el punto. Se recuperan también los datos si el código nuevo los tocó.
          guardarEstado(local, { ...pendiente, fase: "recuperacion-pendiente", restaurar: true });
          detener(raiz, pendiente.servicios);
          restaurarParaVersion(datos, pendiente.anterior.punto);
          checkout(raiz, origen.commit);
          levantar(raiz, pendiente.servicios);
          guardarEstado(local, original);
        } catch {
          guardarEstado(local, { ...pendiente, fase: "recuperacion-pendiente", restaurar: true });
          throw falloVersion("version-recuperacion-pendiente");
        }
        throw e;
      }
      if (datosTocados) {
        // Tras restaurar datos no se vuelve automáticamente al esquema nuevo.
        // Se conserva el diario y el punto para repetir `volver` con otro sí.
        guardarEstado(local, { ...pendiente, fase: "recuperacion-pendiente" });
        throw falloVersion("version-recuperacion-pendiente");
      }
      try {
        checkout(raiz, origen.commit);
        if (serviciosTocados) reiniciar(raiz, pendiente.servicios);
        guardarEstado(local, original);
      } catch {
        guardarEstado(local, { ...pendiente, fase: "recuperacion-pendiente" });
        throw falloVersion("version-recuperacion-pendiente");
      }
    }
    throw e;
  } finally {
    desarmar();
    if (entornoAnterior === undefined) delete process.env.FC_CANDADOS_ESCRITURA;
    else process.env.FC_CANDADOS_ESCRITURA = entornoAnterior;
    candado.liberar();
  }
}
