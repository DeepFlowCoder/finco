// Sustitutos para ensayar la publicación en Linux: un `finco.app` falso armado desde el árbol del repositorio (el mismo
// código que va al paquete real, `instalador-lista.mjs`) dentro de un «dmg» que es un tar, y los programas de macOS que
// el ensayo llama (`hdiutil`, `ditto`, `codesign`, `lipo`) reducidos a lo que ese ensayo les pide.
// Lo que NO prueba: el dmg firmado real, Gatekeeper, ni nada que sólo ocurra en una Mac.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildManifest } from "../../scripts/lib/app-code-manifest.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));

const SUSTITUTOS = {
  codesign: "#!/bin/sh\nexit 0\n",
  ditto: '#!/bin/sh\ncp -R "$1" "$2"\n',
  lipo: "#!/bin/sh\necho x86_64\n",
  hdiutil: `#!/bin/sh
case "$1" in
  attach) dmg="$2"; while [ $# -gt 0 ]; do [ "$1" = -mountpoint ] && mp="$2"; shift; done; tar -xf "$dmg" -C "$mp" ;;
  detach) : ;;
esac
`,
};

/** Carpeta con los programas de Mac sustitutos, lista para ponerse al frente del PATH. */
export function sustitutosDeMac(dir) {
  mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(SUSTITUTOS)) { writeFileSync(join(dir, n), t); chmodSync(join(dir, n), 0o755); }
  return dir;
}

/**
 * Arma `finco-<v>-<chip>.dmg` (+ `.sha256`) en `destino`. `ajustar(codigo)` deja tocar el código ya copiado
 * (quitar una migración, añadir una rota) para fabricar una versión que no arranca.
 * @returns {{sha:string}} el commit inventado que declara su manifiesto
 */
export function paqueteFalso({ version, destino, chip = "x86_64", sustitutos, ajustar = () => {} }) {
  const t = mkdtempSync(join(tmpdir(), "paquete-falso-"));
  try {
    const res = join(t, "finco.app/Contents/Resources");
    for (const d of ["bin", "codigo", "programas", "tessdata"]) mkdirSync(join(res, d), { recursive: true });
    const lista = execFileSync(process.execPath, [join(RAIZ, "scripts/lib/instalador-lista.mjs")], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);
    writeFileSync(join(t, "lista"), `${lista.join("\n")}\n`);
    execFileSync("sh", ["-c", `tar -cf - -T "${join(t, "lista")}" | tar -xf - -C "${join(res, "codigo")}"`], { cwd: RAIZ });
    ajustar(join(res, "codigo"));
    symlinkSync(process.execPath, join(res, "bin/node"));
    for (const f of readdirSync(sustitutos)) copyFileSync(join(sustitutos, f), join(res, "bin", f));
    // El `git` del paquete no existe en la Mac del hogar: sale 128 como fuera de un repositorio.
    writeFileSync(join(res, "bin/git"), "#!/bin/sh\nexit 128\n"); chmodSync(join(res, "bin/git"), 0o755);
    const sha = createHash("sha1").update(version).digest("hex");
    writeFileSync(join(res, "version"), `${version}-${sha.slice(0, 7)}\n`);
    writeFileSync(join(res, "commit"), `${sha}\n`);
    const manifiesto = buildManifest({ codeDir: join(res, "codigo"), commit: sha, tag: version });
    writeFileSync(join(res, "code-manifest.json"), `${JSON.stringify(manifiesto, null, 1)}\n`);
    copyFileSync(join(RAIZ, "instalador/preparar.sh"), join(res, "preparar.sh"));
    copyFileSync(join(RAIZ, "instalador/fonts.conf"), join(res, "fonts.conf"));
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
