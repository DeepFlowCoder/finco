// firmar-version — the maintainer signs a DRAFT release on their own Mac, once per release (FINC-70).
//
//   node ops/dev/firma/firmar-version.mjs vX.Y [--recuperacion]
//
// It downloads the draft's dmg, checks it is the one the workflow built (hash file and build attestation), asks the Secure
// Enclave key for a signature (Touch ID), checks that signature with the same code the installed app runs, and attaches
// `finco-<X.Y>-arm64.dmg.sig` to the draft. Then it asks the release workflow to carry on. With `--recuperacion` the
// recovery key signs instead: its PEM is read from the standard input (pipe it from the password manager), never from a file.
// The private key is never printed, written or sent anywhere: this script only ever sees a signature.
import { spawnSync, execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { leerLlaves, verificarFirma } from "../../../scripts/lib/firma-version.mjs";
import { idDeLlave, mensajeFirmado } from "../../../scripts/lib/firma-formato.mjs";
import { exigirLlavesDeLanzamiento, textoDeFirma } from "./formato-dev.mjs";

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
export function armarFirma({ version, nombre, sha256, firmador, idLlave, llaves = leerLlaves() }) {
  const texto = textoDeFirma(idLlave, firmador(mensajeFirmado({ version, nombre, sha256 })));
  verificarFirma({ textoFirma: texto, version, nombre, sha256, llaves });
  return texto;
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
  const nombre = `finco-${version.slice(1)}-arm64.dmg`;
  const tmp = mkdtempSync(join(tmpdir(), "firma-version-"));
  try {
    const bajar = (n) => { const a = borrador.assets.find((x) => x.name === n); if (!a) falla(`el borrador no trae ${n}`); const d = join(tmp, n); writeFileSync(d, execFileSync("gh", ["api", "-H", "Accept: application/octet-stream", `repos/${o.repo}/releases/assets/${a.id}`], { maxBuffer: 2 * 1024 ** 3 })); return d; };
    const dmg = bajar(nombre), huellaArchivo = bajar(`${nombre}.sha256`);
    const sha256 = createHash("sha256").update(readFileSync(dmg)).digest("hex");
    if (!readFileSync(huellaArchivo, "utf8").startsWith(sha256)) falla("el dmg del borrador no coincide con su .sha256");
    const att = spawnSync("gh", ["attestation", "verify", dmg, "--repo", o.repo, "--signer-workflow", `${o.repo}/.github/workflows/release.yml`, "--source-ref", "refs/heads/main", "--deny-self-hosted-runners"], { stdio: "inherit" });
    if (att.status !== 0) falla("el dmg no trae la atestación de construcción del flujo de publicación: no se firma");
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
    const corridas = JSON.parse(gh("run", "list", "--repo", o.repo, "--workflow", "release.yml", "--commit", head, "--limit", "5", "--json", "databaseId,conclusion,status"));
    const fallida = corridas.find((c) => c.status === "completed" && c.conclusion === "failure");
    if (fallida) { gh("run", "rerun", String(fallida.databaseId), "--failed", "--repo", o.repo); console.log("Pedí al flujo de publicación que continúe."); }
    else console.log("No hay una corrida fallida de este commit: si el flujo sigue esperando, vuelve a correr sus trabajos fallidos.");
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) principal();
