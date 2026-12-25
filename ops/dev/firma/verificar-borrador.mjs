// verificar-borrador — the release workflow's gate before a version is rehearsed or published (FINC-70): the draft must carry a
// signature that an installed app would accept, made by a key this commit's code trusts, over the bytes that were built.
//
//   node ops/dev/firma/verificar-borrador.mjs --version vX.Y --dmg <file> --sig <file>
//
// It reads no secret and signs nothing: the signature is made on the maintainer's Mac (`firmar-version.mjs`). Without it the
// workflow stops here, red, and says what to run.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { leerLlaves, leerRevocadas, verificarFirma } from "../../../scripts/lib/firma-version.mjs";
import { exigirLlavesDeLanzamiento } from "./formato-dev.mjs";

export function verificarBorrador({ version, dmg, textoFirma, llaves, revocadas = leerRevocadas() }) {
  exigirLlavesDeLanzamiento(llaves);
  const sha256 = createHash("sha256").update(dmg).digest("hex");
  return verificarFirma({ textoFirma, version, nombre: `finco-${version.slice(1)}-arm64.dmg`, sha256, llaves, revocadas });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: o } = parseArgs({ options: { version: { type: "string" }, dmg: { type: "string" }, sig: { type: "string" } }, strict: true });
  if (!/^v\d+\.\d+(?:\.\d+)?$/.test(o.version ?? "") || !o.dmg || !o.sig) { console.error("uso: verificar-borrador --version vX.Y --dmg <archivo> --sig <archivo>"); process.exit(2); }
  const llaves = leerLlaves();
  try { exigirLlavesDeLanzamiento(llaves); } catch {
    console.error(`${o.version} no puede firmarse todavía: este commit no trae las dos llaves (Secure Enclave y recuperación) en scripts/lib/llaves-firma.json.\nHaz la ceremonia de llaves (node ops/dev/firma/ceremonia.mjs) y mezcla el archivo de llaves antes de publicar.`);
    process.exit(1);
  }
  let sig;
  try { sig = readFileSync(o.sig, "utf8"); } catch { sig = null; }
  if (sig === null) {
    console.error(`${o.version} no tiene firma. Firma el borrador en tu Mac con:\n  node ops/dev/firma/firmar-version.mjs ${o.version}\nEso adjunta la firma y reanuda este flujo.`);
    process.exit(1);
  }
  try { const k = verificarBorrador({ version: o.version, dmg: readFileSync(o.dmg), textoFirma: sig, llaves }); console.log(`firma válida de la llave ${k.papel} (${k.id.slice(0, 16)}…)`); }
  catch (e) { console.error(`la firma de ${o.version} no sirve: ${e.codigo ?? e.message}`); process.exit(1); }
}
