// Stand-ins to rehearse the publication on Linux: a fake `finco.app` built from the repository tree (the same code that
// goes into the real package, `instalador-lista.mjs`) inside a «dmg» that is a tar, and the macOS programs the
// rehearsal calls (`hdiutil`, `ditto`, `codesign`, `lipo`) reduced to what that rehearsal asks of them.
// What it does NOT prove: the real signed dmg, Gatekeeper, or anything that only happens on a Mac.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, chmodSync, constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildManifest } from "../../scripts/lib/app-code-manifest.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));

// The previous version's reader asks for the package of the chip it runs on (`process.arch`), so a fake package named for another chip is never offered.
export const CHIP_DE_ESTA_MAQUINA = process.arch === "arm64" ? "arm64" : "x86_64";

const SUSTITUTOS = {
  codesign: "#!/bin/sh\nexit 0\n",
  ditto: '#!/bin/sh\ncp -R "$1" "$2"\n',
  lipo: `#!/bin/sh\necho ${CHIP_DE_ESTA_MAQUINA}\n`,
  // The fake app lives on PUERTO_APP. Its updater asks about the installed app's fixed port;
  // probe the rehearsal listener instead. The launcher already asks lsof about the correct port.
  lsof: `#!/bin/sh
if [ "$*" = '-nP -iTCP:8096 -sTCP:LISTEN -t' ]; then
  set -- -nP "-iTCP:\${PUERTO_APP:?}" -sTCP:LISTEN -t
fi
PATH=/usr/bin:/bin:/usr/sbin:/sbin exec lsof "$@"
`,
  hdiutil: `#!/bin/sh
case "$1" in
  attach) dmg="$2"; while [ $# -gt 0 ]; do [ "$1" = -mountpoint ] && mp="$2"; shift; done; tar -xf "$dmg" -C "$mp" ;;
  detach) : ;;
esac
`,
};

/** Folder with the stand-in Mac programs, ready to put at the front of PATH. */
export function sustitutosDeMac(dir) {
  mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(SUSTITUTOS)) { writeFileSync(join(dir, n), t); chmodSync(join(dir, n), 0o755); }
  return dir;
}

/**
 * Gives the stand-in programs the real package's Tailscale launcher (`instalador/tailscale.sh`, which tries absolute paths that HOME and PATH do
 * not move) and a recorder as the only Tailscale this Mac «has»: the returned `consultas()` is what «Tu registro» asked it. `FC_TAILSCALE_CANDIDATES`
 * must be set to `candidato` in the process that starts the rehearsal.
 */
export function tailscaleDeLaMacObservado(sustitutos, dir) {
  copyFileSync(join(RAIZ, "instalador/tailscale.sh"), join(sustitutos, "tailscale"));
  chmodSync(join(sustitutos, "tailscale"), 0o755);
  const candidato = join(dir, "tailscale-de-la-mac");
  writeFileSync(candidato, `#!/bin/sh\necho "$*" >> "$0.consultas"\nexit 127\n`, { mode: 0o755 });
  return { candidato, consultas: () => { try { return readFileSync(`${candidato}.consultas`, "utf8"); } catch { return ""; } } };
}

/** The statement readers the real package copies from Homebrew into its own `bin` (`ops/dev/empaquetar.sh`). */
const LECTORES = ["pdftotext", "pdftohtml", "pdftoppm", "pdfinfo", "tesseract"];

const ejecutable = (f) => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } };
const enElPath = (programa) => (process.env.PATH ?? "").split(delimiter).filter(Boolean).map((d) => join(d, programa)).find(ejecutable) ?? null;

/**
 * Builds `finco-<v>-<chip>.dmg` (+ `.sha256`) in `destino`. `ajustar(codigo)` lets a test touch the copied code
 * (drop a migration, add a broken one) to fabricate a version that does not start.
 * `tessdata`: a folder of tesseract language data to link into the package, for a journey that reads an image-only statement.
 * @returns {{sha:string}} the invented commit its manifest declares
 */
export function paqueteFalso({ version, destino, chip = CHIP_DE_ESTA_MAQUINA, sustitutos, ajustar = () => {}, tessdata = null }) {
  const t = mkdtempSync(join(tmpdir(), "paquete-falso-"));
  try {
    const res = join(t, "finco.app/Contents/Resources");
    for (const d of ["bin", "codigo", "programas", "tessdata"]) mkdirSync(join(res, d), { recursive: true });
    const lista = execFileSync(process.execPath, [join(RAIZ, "scripts/lib/instalador-lista.mjs")], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);
    writeFileSync(join(t, "lista"), `${lista.join("\n")}\n`);
    execFileSync("sh", ["-c", `tar -cf - -T "${join(t, "lista")}" | tar -xf - -C "${join(res, "codigo")}"`], { cwd: RAIZ });
    ajustar(join(res, "codigo"));
    symlinkSync(process.execPath, join(res, "bin/node"));
    // The package's PATH is its own `bin` and the system's folders (instalador/preparar.sh): Linux keeps these readers in
    // /usr/bin, a Mac keeps them in Homebrew, so without these links the package reads no statement on a Mac. A machine
    // without one builds a package without it: only the household journey reads statements.
    for (const p of LECTORES) { const f = enElPath(p); if (f) symlinkSync(f, join(res, "bin", p)); }
    if (tessdata) for (const f of readdirSync(tessdata)) symlinkSync(join(tessdata, f), join(res, "tessdata", f));
    for (const f of readdirSync(sustitutos)) copyFileSync(join(sustitutos, f), join(res, "bin", f));
    // The package's `git` does not exist on the household's Mac: it exits 128 as outside a repository.
    writeFileSync(join(res, "bin/git"), "#!/bin/sh\nexit 128\n"); chmodSync(join(res, "bin/git"), 0o755);
    const sha = createHash("sha1").update(version).digest("hex");
    writeFileSync(join(res, "version"), `${version}-${sha.slice(0, 7)}\n`);
    writeFileSync(join(res, "commit"), `${sha}\n`);
    const manifiesto = buildManifest({ codeDir: join(res, "codigo"), commit: sha, tag: version });
    writeFileSync(join(res, "code-manifest.json"), `${JSON.stringify(manifiesto, null, 1)}\n`);
    copyFileSync(join(RAIZ, "instalador/preparar.sh"), join(res, "preparar.sh"));
    // The package's fontconfig lists a Mac's font folders. Where those do not exist, pdftoppm draws a statement's text
    // as blank and the text-versus-page check would read every word as unseen; this machine's font folder stands in.
    writeFileSync(join(res, "fonts.conf"), readFileSync(join(RAIZ, "instalador/fonts.conf"), "utf8").replace("<dir>/Library/Fonts</dir>", "<dir>/Library/Fonts</dir>\n  <dir>/usr/share/fonts</dir>"));
    for (const p of ["servidor", "apagar", "ofertas", "cambiar", "reinstalar", "datos"]) {
      copyFileSync(join(RAIZ, `instalador/${p}.sh`), join(res, "programas", p)); chmodSync(join(res, "programas", p), 0o755);
    }
    mkdirSync(destino, { recursive: true });
    const nombre = `finco-${version.slice(1)}-${chip}.dmg`;
    execFileSync("tar", ["-cf", join(destino, nombre), "-C", t, "finco.app"]);
    const huella = createHash("sha256").update(readFileSync(join(destino, nombre))).digest("hex");
    writeFileSync(join(destino, `${nombre}.sha256`), `${huella}  ${nombre}\n`);
    return { sha };
  } finally { rmSync(t, { recursive: true, force: true }); }
}
