// firmar-version — the maintainer signs a DRAFT release on their own Mac, once per release (FINC-70).
//
//   node ops/dev/firma/firmar-version.mjs vX.Y [--recuperacion]
//
// It downloads the draft's dmg, checks it is the one the workflow built (hash file and build attestation), mounts it read-only
// and requires its code to be this checkout's (comparar-paquete.mjs), asks the Secure Enclave key for a signature (Touch ID), checks that signature with the same code the installed app runs, and attaches
// `finco-<X.Y>-arm64.dmg.sig` to the draft. Then it re-runs the failed jobs of the release run that made the draft, and exits 1
// when it re-runs nothing. With `--recuperacion` the recovery key signs instead, and only for a release whose keys file
// differs from the previous release's: its PEM is read from the standard input (pipe it from the password manager), never from a file.
// The private key is never printed, written or sent anywhere: this script only ever sees a signature.
import { spawnSync, execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { exigirRotacionParaRecuperacion, leerLlaves, leerRevocadas, rotaLlaves, verificarFirma } from "../../../scripts/lib/firma-version.mjs";
import { compararVersiones } from "../../../scripts/lib/version.mjs";
import { compararPaquete, extraerDeGit } from "./comparar-paquete.mjs";
import { idDeLlave, mensajeFirmado } from "../../../scripts/lib/firma-formato.mjs";
import { exigirLlavesDeLanzamiento, textoDeFirma } from "./formato-dev.mjs";
import { falloVersion } from "../../../scripts/lib/version-restaurar.mjs";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
export const CARPETA_FIRMA = join(homedir(), "Library/Application Support/finco-firma");
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8", maxBuffer: 1024 ** 3 }).trim();
const falla = (m) => { console.error(`firmar-version: ${m}`); process.exit(1); };

/** Signs `mensaje` with the Secure Enclave key (Touch ID) and returns the DER signature. */
export function firmarConEnclave(mensaje, { handle = join(CARPETA_FIRMA, "llave-enclave.handle"), firmante = join(CARPETA_FIRMA, "firmante") } = {}) {
  if (!existsSync(handle) || !existsSync(firmante)) falla("no hay llave en el Secure Enclave: corre primero la ceremonia (ops/dev/firma/ceremonia.mjs)");
  const tmp = mkdtempSync(join(tmpdir(), "firma-"));
  try {
    writeFileSync(join(tmp, "m"), mensaje, { mode: 0o600 });
    const r = spawnSync(firmante, ["firmar", handle, join(tmp, "m")], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    if (r.status !== 0) falla("el Secure Enclave no firmó (¿cancelaste Touch ID?)");
    return Buffer.from(r.stdout.trim(), "base64");
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

export function firmarConPem(mensaje, pem) {
  return sign("sha256", mensaje, { key: createPrivateKey(pem), dsaEncoding: "der" });
}

/** The file to attach: signs with the given signer, then proves it with the keys the app ships before returning it. */
export function armarFirma({ version, nombre, sha256, firmador, idLlave, llaves = leerLlaves(), revocadas = leerRevocadas() }) {
  const texto = textoDeFirma(idLlave, firmador(mensajeFirmado({ version, nombre, sha256 })));
  verificarFirma({ textoFirma: texto, version, nombre, sha256, llaves, revocadas });
  return texto;
}

/** The newest release tag older than `version`: the release whose keys file the installed copies were built with. */
export function etiquetaAnterior(etiquetas, version) {
  return etiquetas.filter((t) => /^v\d+\.\d+(?:\.\d+)?$/.test(t) && compararVersiones(t, version) < 0).sort(compararVersiones).at(-1) ?? null;
}

/**
 * Does the keys file at `head` differ from the one at the previous release tag? Throws when it does not and the recovery key
 * was asked for, before its private half is read.
 */
export function exigirRotacionDeLlaves({ repo, head, version, git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }) }) {
  const anterior = etiquetaAnterior(git("tag", "--list", "v*").split("\n").filter(Boolean), version);
  if (!anterior) throw falloVersion("version-recuperacion-sin-rotacion");
  const tmp = mkdtempSync(join(tmpdir(), "firma-llaves-"));
  try {
    const ruta = "scripts/lib/llaves-firma.json";
    writeFileSync(join(tmp, "anterior.json"), git("show", `${anterior}:${ruta}`));
    writeFileSync(join(tmp, "nueva.json"), git("show", `${head}:${ruta}`));
    exigirRotacionParaRecuperacion({ papel: "recuperacion", rota: rotaLlaves(join(tmp, "anterior.json"), join(tmp, "nueva.json")) });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Mounts the dmg read-only on `punto` and returns what detaches it. */
export function montarSoloLectura(dmg, punto) {
  execFileSync("hdiutil", ["attach", dmg, "-readonly", "-nobrowse", "-noverify", "-mountpoint", punto], { stdio: "ignore" });
  return () => { try { execFileSync("hdiutil", ["detach", punto, "-force"], { stdio: "ignore", timeout: 60000 }); } catch { /* already detached */ } };
}

/**
 * The release run that made the draft of `version` at `sha`, found by its title (`run-name` in release.yml): `release <sha>`
 * for the run the commit's suite started, `release vX.Y` for a manual repeat. Its head_sha cannot find it: such a run is filed
 * under main's tip when the suite finished, a later commit when something merged meanwhile (v1.9). Each run replaces the older
 * draft of its version, so the newest run with either title made the draft.
 */
export function corridaDelBorrador(corridas, { sha, version }) {
  const titulos = new Set([`release ${sha}`, `release ${version}`]);
  return corridas.filter((c) => titulos.has(c.displayTitle)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** Re-runs the failed jobs of the draft's release run and returns that run; throws, having re-run nothing, when it cannot. */
export function reanudarFlujo({ repo, sha, version, gh }) {
  const ultimas = 100;
  const corridas = JSON.parse(gh("run", "list", "--repo", repo, "--workflow", "release.yml", "--branch", "main", "--limit", String(ultimas), "--json", "databaseId,displayTitle,status,conclusion,createdAt,url"));
  const c = corridaDelBorrador(corridas, { sha, version });
  if (!c) throw new Error(`none of the last ${ultimas} release runs on main is titled «release ${sha}» or «release ${version}»: re-run the failed jobs of the run that created the draft`);
  const aMano = `gh run rerun ${c.databaseId} --failed --repo ${repo}`;
  if (c.status !== "completed") throw new Error(`release run ${c.databaseId} is still ${c.status}: if it ends red, run ${aMano}`);
  if (c.conclusion !== "failure") throw new Error(`release run ${c.databaseId} ended «${c.conclusion}», which this script does not resume: ${c.url}`);
  try { gh("run", "rerun", String(c.databaseId), "--failed", "--repo", repo); } catch (e) { throw new Error(`gh could not re-run release run ${c.databaseId} (${String(e.message).split("\n")[0]}): run ${aMano}`); }
  return c;
}

async function principal() {
  const { values: o, positionals } = parseArgs({ options: { recuperacion: { type: "boolean" }, repo: { type: "string", default: "DeepFlowCoder/finco" } }, allowPositionals: true, strict: true });
  const version = positionals[0];
  if (!/^v\d+\.\d+(?:\.\d+)?$/.test(version ?? "") || positionals.length !== 1) { console.error("uso: node ops/dev/firma/firmar-version.mjs vX.Y [--recuperacion]"); process.exit(2); }
  const llaves = leerLlaves();
  try { exigirLlavesDeLanzamiento(llaves); } catch { falla("este checkout no trae las dos llaves (Secure Enclave y recuperación) en scripts/lib/llaves-firma.json"); }
  const borradores = JSON.parse(gh("api", `repos/${o.repo}/releases`, "--paginate", "--slurp")).flat().filter((r) => r.draft && r.tag_name === version);
  if (borradores.length !== 1) falla(`debe haber exactamente un borrador de ${version} y hay ${borradores.length}`);
  const [borrador] = borradores;
  const head = execFileSync("git", ["-C", RAIZ, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (borrador.target_commitish !== head) falla(`el borrador sale de ${borrador.target_commitish.slice(0, 7)} y este checkout está en ${head.slice(0, 7)}: firma desde el commit de la versión`);
  if (o.recuperacion) {
    try { exigirRotacionDeLlaves({ repo: RAIZ, head, version }); }
    catch (e) { falla(`la llave de recuperación sólo firma una versión que rota scripts/lib/llaves-firma.json respecto de la versión anterior [${e.codigo ?? e.message}]`); }
  }
  const nombre = `finco-${version.slice(1)}-arm64.dmg`;
  const tmp = mkdtempSync(join(tmpdir(), "firma-version-"));
  try {
    const bajar = (n) => { const a = borrador.assets.find((x) => x.name === n); if (!a) falla(`el borrador no trae ${n}`); const d = join(tmp, n); writeFileSync(d, execFileSync("gh", ["api", "-H", "Accept: application/octet-stream", `repos/${o.repo}/releases/assets/${a.id}`], { maxBuffer: 2 * 1024 ** 3 })); return d; };
    const dmg = bajar(nombre), huellaArchivo = bajar(`${nombre}.sha256`);
    const sha256 = createHash("sha256").update(readFileSync(dmg)).digest("hex");
    if (!readFileSync(huellaArchivo, "utf8").startsWith(sha256)) falla("el dmg del borrador no coincide con su .sha256");
    const att = spawnSync("gh", ["attestation", "verify", dmg, "--repo", o.repo, "--signer-workflow", `${o.repo}/.github/workflows/release.yml`, "--source-ref", "refs/heads/main", "--deny-self-hosted-runners"], { stdio: "inherit" });
    if (att.status !== 0) falla("el dmg no trae la atestación de construcción del flujo de publicación: no se firma");
    const git = extraerDeGit(RAIZ, head);
    const punto = join(tmp, "montaje");
    mkdirSync(punto);
    let desmontar, motivo = null;
    try {
      desmontar = montarSoloLectura(dmg, punto);
      compararPaquete({ app: join(punto, "finco.app"), head, corto: execFileSync("git", ["-C", RAIZ, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(), version, git });
    } catch (e) { motivo = e.message; }
    finally { desmontar?.(); git.limpiar(); }
    if (motivo) falla(`el paquete del borrador no es el de este commit, no se firma [${motivo}]`);
    console.log(`Firmando ${nombre} (${sha256.slice(0, 12)}…) como ${version}`);
    let firmador, idLlave;
    if (o.recuperacion) {
      const pem = readFileSync(0, "utf8");
      let privada; try { privada = createPrivateKey(pem); } catch { falla("la entrada no es una llave privada PEM"); }
      const spki = createPublicKey(privada).export({ type: "spki", format: "der" }).toString("base64");
      idLlave = idDeLlave(spki);
      if (!llaves.some((l) => l.id === idLlave && l.papel === "recuperacion")) falla("esa llave no es la de recuperación que trae la app");
      firmador = (m) => firmarConPem(m, pem);
    } else {
      const u = llaves.find((l) => l.papel === "enclave");
      idLlave = u.id;
      firmador = (m) => firmarConEnclave(m);
    }
    const texto = armarFirma({ version, nombre, sha256, firmador, idLlave, llaves });
    const archivo = join(tmp, `${nombre}.sig`);
    writeFileSync(archivo, texto);
    for (const a of borrador.assets.filter((x) => x.name === `${nombre}.sig`)) gh("api", "-X", "DELETE", `repos/${o.repo}/releases/assets/${a.id}`);
    gh("api", "-X", "POST", "-H", "Content-Type: application/json", `https://uploads.github.com/repos/${o.repo}/releases/${borrador.id}/assets?name=${nombre}.sig`, "--input", archivo);
    console.log("Firma verificada con las llaves de la app y adjunta al borrador.");
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  let corrida;
  try { corrida = reanudarFlujo({ repo: o.repo, sha: head, version, gh }); } catch (e) { falla(`the signature is on the draft, but nothing was re-run: ${e.message}`); }
  console.log(`Re-running the failed jobs of release run ${corrida.databaseId}: ${corrida.url}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) principal();
