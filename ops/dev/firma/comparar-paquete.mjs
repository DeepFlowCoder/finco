// comparar-paquete — what the maintainer's signer requires of a draft's package before it signs: that the code inside the
// dmg is the code of the commit this checkout sits on (FINC-70, hardening of `firmar-version.mjs`).
//
// The build attestation says which workflow made the dmg; this says what is in it. The package must name this commit and
// version, hold the code its own manifest describes, and every file of that manifest must be byte for byte the file `git archive`
// gives for the same path at HEAD, over exactly the files `instalador-lista.mjs` lists. The first path that differs refuses.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCode, MANIFEST_IN_PACKAGE, parseManifest } from "../../../scripts/lib/app-code-manifest.mjs";
import { listaDelPaquete } from "../../../scripts/lib/instalador-lista.mjs";

// The manifest never vouches for this file (the person's learned reader rules); the package still carries it.
const FUERA_DEL_MANIFIESTO = new Set(["perfiles.json"]);

const rechazo = (motivo, ruta) => Object.assign(new Error(ruta ? `${motivo}: ${ruta}` : motivo), { motivo, ruta: ruta ?? null });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const leer = (ruta) => { try { return readFileSync(ruta, "utf8").trim(); } catch { return null; } };

/** The package's files, as git gives them at `head`: one extracted copy of `git archive head` over the paths the installer lists. */
export function extraerDeGit(repo, head) {
  const git = (...a) => execFileSync("git", ["-C", repo, "--literal-pathspecs", ...a], { maxBuffer: 1024 ** 3 });
  const rutas = listaDelPaquete(git("ls-tree", "-r", "-z", "--name-only", head).toString("utf8").split("\0").filter(Boolean))
    .filter((r) => !FUERA_DEL_MANIFIESTO.has(r));
  const dir = mkdtempSync(join(tmpdir(), "firma-git-"));
  const tar = spawnSync("tar", ["-x", "-C", dir], { input: git("archive", "--format=tar", head, "--", ...rutas), stdio: ["pipe", "ignore", "pipe"] });
  if (tar.status !== 0) { rmSync(dir, { recursive: true, force: true }); throw new Error("tar could not unpack git archive"); }
  return { dir, rutas, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Throws an error naming what differs (`motivo`, and `ruta` for the first differing path) unless `app` (a mounted finco.app)
 * is the build of `head` as `version`. `corto` is `git rev-parse --short head`, as empaquetar.sh wrote it into `Resources/version`.
 * @param {{app: string, head: string, corto: string, version: string, git: {dir: string, rutas: string[]}}} o
 */
export function compararPaquete({ app, head, corto, version, git }) {
  const res = join(app, "Contents/Resources");
  if (leer(join(res, "commit")) !== head) throw rechazo("commit-distinto");
  if (leer(join(res, "version")) !== `${version}-${corto}`) throw rechazo("version-distinta");
  let texto;
  try { texto = readFileSync(join(res, MANIFEST_IN_PACKAGE), "utf8"); } catch { throw rechazo("manifiesto-ausente"); }
  const r = checkCode({ codeRoot: join(res, "codigo"), manifestText: texto, version, commit: head });
  if (!r.ok) throw rechazo(`manifiesto-no-sostiene-${r.reason}`);
  const manifiesto = parseManifest(texto);
  const esperadas = new Set(git.rutas), traidas = new Set(Object.keys(manifiesto.files));
  for (const ruta of [...new Set([...esperadas, ...traidas])].sort()) {
    if (!traidas.has(ruta)) throw rechazo("falta-en-el-paquete", ruta);
    if (!esperadas.has(ruta)) throw rechazo("sobra-en-el-paquete", ruta);
    if (sha256(readFileSync(join(git.dir, ruta))) !== manifiesto.files[ruta]) throw rechazo("contenido-distinto", ruta);
  }
}
