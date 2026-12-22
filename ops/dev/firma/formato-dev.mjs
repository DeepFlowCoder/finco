// What only the maintainer's tools need: the text of a `.sig` file and the rule that a release needs both keys.
import { fileURLToPath } from "node:url";
import { falloVersion } from "../../../scripts/lib/version-restaurar.mjs";
import { leerLlaves } from "../../../scripts/lib/firma-version.mjs";

/** The text of the `.sig` file for a signature (DER bytes) made by the key `id`. `leerFirma` in the app reads it. */
export const textoDeFirma = (id, firmaDer) => `${JSON.stringify({ formato: 1, llave: id, firma: Buffer.from(firmaDer).toString("base64") })}\n`;

/** A release is signable only when this copy of the code trusts BOTH keys: the one in the Secure Enclave and the recovery key. */
export function exigirLlavesDeLanzamiento(llaves = leerLlaves()) {
  for (const papel of ["enclave", "recuperacion"]) if (!llaves.some((l) => l.papel === papel)) throw falloVersion("version-sin-llaves");
}

/** The keys file the ceremony edits. */
export const ARCHIVO_LLAVES = fileURLToPath(new URL("../../../scripts/lib/llaves-firma.json", import.meta.url));
