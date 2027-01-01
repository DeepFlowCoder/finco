// comparar-paquete — what the maintainer's signer requires of a draft's package before it signs: that the code inside the
// dmg is the code of the commit this checkout sits on (FINC-70, hardening of `firmar-version.mjs`).
//
// The build attestation says which workflow made the dmg; this says what is in it. The package must name this commit and
// version, hold the code its own manifest describes, and every file of that manifest must be byte for byte the file `git archive`
// gives for the same path at HEAD, over exactly the files `instalador-lista.mjs` lists. The launchers and programs that
// empaquetar.sh copies verbatim from `instalador/` outside the code folder are compared the same way. The first path that
// differs refuses. Not compared: what is compiled or downloaded at build time (the Swift window, vision-ocr, Node, the Homebrew
// tools and libraries); the attestation and the ad hoc signature stand for those.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCode, MANIFEST_IN_PACKAGE, parseManifest } from "../../../scripts/lib/app-code-manifest.mjs";
import { listaDelPaquete } from "../../../scripts/lib/instalador-lista.mjs";
import { leerPaquete } from "../../../scripts/lib/version-paquete-estado.mjs";

// The manifest never vouches for this file (the person's learned reader rules: PERSON_OWNED in app-code-manifest.mjs);
// the package still carries it and the git side leaves it out.
const FUERA_DEL_MANIFIESTO = new Set(["perfiles.json"]);

// What empaquetar.sh copies verbatim from git outside the code folder: [path in git, path in finco.app].
export const COPIAS_FUERA_DEL_CODIGO = [
  ["instalador/preparar.sh", "Contents/Resources/preparar.sh"],
  ["instalador/fonts.conf", "Contents/Resources/fonts.conf"],
  ["instalador/git.sh", "Contents/Resources/bin/git"],
  ["instalador/tailscale.sh", "Contents/Resources/bin/tailscale"],
  ...["servidor", "apagar", "ofertas", "cambiar", "reinstalar", "datos", "hogar-nuevo", "hogares"].map((p) => [`instalador/${p}.sh`, `Contents/Resources/programas/${p}`]),
];

const rechazo = (motivo, ruta) => Object.assign(new Error(ruta ? `${motivo}: ${ruta}` : motivo), { motivo, ruta: ruta ?? null });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The package's files, as git gives them at `head`: one extracted copy of `git archive head` over the paths the installer lists. */
export function extraerDeGit(repo, head) {
  const git = (...a) => execFileSync("git", ["-C", repo, "--literal-pathspecs", ...a], { maxBuffer: 1024 ** 3 });
  const rutas = listaDelPaquete(git("ls-tree", "-r", "-z", "--name-only", head).toString("utf8").split("\0").filter(Boolean))
    .filter((r) => !FUERA_DEL_MANIFIESTO.has(r));
  const dir = mkdtempSync(join(tmpdir(), "firma-git-"));
  const tar = spawnSync("tar", ["-x", "-C", dir], { input: git("archive", "--format=tar", head, "--", ...rutas, ...COPIAS_FUERA_DEL_CODIGO.map(([g]) => g)), stdio: ["pipe", "ignore", "pipe"] });
  if (tar.status !== 0) { rmSync(dir, { recursive: true, force: true }); throw new Error("tar could not unpack git archive"); }
  return { dir, rutas, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Throws an error naming what differs (`motivo`, and `ruta` for the first differing path) unless `app` (a mounted finco.app)
 * is the build of `head` as `version`. The abbreviated commit in `Resources/version` is not compared: its length depends on the
 * clone that built the package.
 * @param {{app: string, head: string, version: string, git: {dir: string, rutas: string[]}}} o
 */
export function compararPaquete({ app, head, version, git }) {
  const res = join(app, "Contents/Resources");
  let paquete;
  try { paquete = leerPaquete(app); } catch { throw rechazo("identidad-ilegible"); }
  if (paquete.commit !== head) throw rechazo("commit-distinto");
  if (paquete.version !== version) throw rechazo("version-distinta");
  let texto;
  try { texto = readFileSync(join(res, MANIFEST_IN_PACKAGE), "utf8"); } catch { throw rechazo("manifiesto-ausente"); }
  const r = checkCode({ codeRoot: join(res, "codigo"), manifestText: texto, version, commit: head });
  if (!r.ok) throw rechazo(`manifiesto-no-sostiene-${r.reason}`);
  const manifiesto = parseManifest(texto);
  // A Mac's volume may hand back a name with its accents decomposed where git stores them composed: the same path, two spellings.
  // Two names with one composed spelling cannot be told apart once matched, so either side holding both refuses.
  const nfc = (r) => r.normalize("NFC");
  const porNombre = (rutas) => {
    const m = new Map();
    for (const r of rutas) {
      if (m.has(nfc(r))) throw rechazo("nombres-repetidos", nfc(r));
      m.set(nfc(r), r);
    }
    return m;
  };
  const esperadas = porNombre(git.rutas), traidas = porNombre(Object.keys(manifiesto.files));
  for (const ruta of [...new Set([...esperadas.keys(), ...traidas.keys()])].sort()) {
    if (!traidas.has(ruta)) throw rechazo("falta-en-el-paquete", ruta);
    if (!esperadas.has(ruta)) throw rechazo("sobra-en-el-paquete", ruta);
    if (sha256(readFileSync(join(git.dir, esperadas.get(ruta)))) !== manifiesto.files[traidas.get(ruta)]) throw rechazo("contenido-distinto", ruta);
  }
  for (const [deGit, enApp] of COPIAS_FUERA_DEL_CODIGO) {
    let traido;
    try { traido = readFileSync(join(app, enApp)); } catch { throw rechazo("falta-en-el-paquete", enApp); }
    if (sha256(traido) !== sha256(readFileSync(join(git.dir, deGit)))) throw rechazo("contenido-distinto", enApp);
  }
}
