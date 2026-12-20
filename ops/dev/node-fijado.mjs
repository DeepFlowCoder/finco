// The Node that finco.app carries is pinned in the repository (`ops/dev/node-fijado.json`: version and the SHA-256
// of each chip's tarball), so a version built tomorrow carries the same Node as one built today and a tarball the
// site serves differently fails the build. Before this, the hash came from the same site as the file (SHASUMS256.txt),
// which only caught a damaged download and not a changed one. Moving to another Node is a pull request that edits
// the pin; `node ops/dev/descargar-node.mjs --proponer 26.x.y` prints the lines to review from the site's list.
import { createHash } from "node:crypto";

const RE_VERSION = /^26\.\d+\.\d+$/;
const RE_SUMA = /^[0-9a-f]{64}$/;
const CHIPS = ["arm64", "x64"];

export function leerFijacion(texto) {
  let f;
  try { f = JSON.parse(texto); } catch { throw new Error("node-fijado-ilegible"); }
  if (!f || typeof f !== "object" || !RE_VERSION.test(f.version ?? "") ||
      !f.sha256 || CHIPS.some((c) => !RE_SUMA.test(f.sha256[c] ?? "")) || Object.keys(f.sha256).length !== CHIPS.length) throw new Error("node-fijado-invalido");
  return { version: f.version, sha256: f.sha256 };
}

export function comprobarTarball(fijacion, chip, bytes) {
  const esperada = fijacion.sha256[chip];
  if (!esperada) throw new Error("node-chip-desconocido");
  if (createHash("sha256").update(bytes).digest("hex") !== esperada) throw new Error("node-suma-no-coincide");
}

/** The two hashes of a version from the site's `SHASUMS256.txt`, as the lines of a pin to review. */
export function proponerFijacion(version, sumas) {
  if (!RE_VERSION.test(version)) throw new Error("node-fijado-invalido");
  const de = (chip) => sumas.split("\n").find((l) => l.endsWith(`  node-v${version}-darwin-${chip}.tar.gz`))?.split(" ")[0];
  return `${JSON.stringify({ version, sha256: { arm64: de("arm64"), x64: de("x64") } }, null, 2)}\n`;
}
