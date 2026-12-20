// The explicit act that tells the phone gate which approved version a source checkout runs. A checkout has
// no package and no install: someone moves it to an approved tag by hand with git. This act only checks that
// move the way the gate judges it (annotated tag, HEAD on it, clean tree) and writes the record the gate reads.
// It never installs code and never relaxes the gate: `exigirVersionHogar` runs again on the written record, and
// a refusal puts the previous record back.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";
import { exigirAppCerrada, guardarEstado, leerEstadoVersion } from "./version-registro.mjs";
import { falloVersion } from "./version-restaurar.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";

const ESTADO = "version-instalada.json";

function gitDe(raiz, args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** Registra `version` como la que corre esta copia del código. `juzgar(datos)` es el juez del teléfono; debe lanzar si niega. */
export function registrarVersionDeCodigo({ raiz, version, juzgar, ahora = new Date() }) {
  if (!/^v\d+\.\d+(?:\.\d+)?$/.test(version ?? "")) throw falloVersion("version-tag-invalido");
  exigirAppCerrada(raiz);
  // The record belongs to the installation, not to the household unit: the phone gate reads `<code folder>/data` and
  // `hogar-retenido.mjs` keeps it in place. Writing it under `hogares/<id>/data` would announce success and leave the phone refused.
  const datos = join(raiz, "data");
  let tipo, head, etiquetado, sucio;
  try {
    tipo = gitDe(raiz, ["cat-file", "-t", `refs/tags/${version}`]);
    head = gitDe(raiz, ["rev-parse", "HEAD"]);
    etiquetado = gitDe(raiz, ["rev-parse", `refs/tags/${version}^{commit}`]);
    sucio = gitDe(raiz, ["status", "--porcelain", "--untracked-files=all"]);
  } catch { throw falloVersion("version-checkout-difiere"); }
  if (tipo !== "tag") throw falloVersion("version-tag-no-anotado");
  if (head !== etiquetado) throw falloVersion("version-checkout-difiere");
  if (sucio) throw falloVersion("version-arbol-sucio");

  crearCarpetaPrivada(datos);
  const candado = tomarCandados([join(datos, ESTADO)], autorDeEscritura({ acto: "version.registrar" }));
  const desarmar = liberarAlSalir(candado);
  try {
    const previo = leerEstadoVersion(datos);
    // A pending install or go-back belongs to the engine that will finish or undo it: never overwritten here.
    if (previo && previo.fase !== "instalada") throw falloVersion("version-recuperacion-pendiente");
    // A finished record (the git-era installer left one with `anterior` set) keeps its restore point and services.
    const nuevo = { formato: 1, fase: "instalada", actual: { version, commit: head }, anterior: previo?.anterior ?? null,
      servicios: previo?.servicios ?? [], instalada_en: ahora.toISOString() };
    guardarEstado(datos, nuevo);
    try { juzgar(datos); }
    catch (e) { guardarEstado(datos, previo); throw e; }
    return nuevo;
  } finally {
    desarmar();
    candado.liberar();
  }
}
