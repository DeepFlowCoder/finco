// The two facts a signer and the verifier must agree on byte for byte: what is signed, and what names a key.
// The verifier (`firma-version.mjs`, shipped in the app) and the maintainer's signing tools (`ops/dev/firma/`) both import this file.
import { createHash } from "node:crypto";
import { falloVersion } from "./version-restaurar.mjs";

const RE_VERSION = /^v\d+\.\d+(?:\.\d+)?$/;
const RE_HUELLA = /^[a-f0-9]{64}$/;

/** The exact bytes a signer signs. Any change here invalidates every release signed before it. */
export function mensajeFirmado({ version, nombre, sha256 }) {
  if (!RE_VERSION.test(version ?? "") || !RE_HUELLA.test(sha256 ?? "") || !/^[\w.-]+$/.test(nombre ?? "")) throw falloVersion("version-firma-invalida");
  return Buffer.from(`finco-release-v1\n${version}\n${nombre}\n${sha256}\n`, "utf8");
}

/** The identity of a key: the SHA-256 of its public key in DER form. The file names it; the app recomputes it. */
export const idDeLlave = (spkiBase64) => createHash("sha256").update(Buffer.from(spkiBase64, "base64")).digest("hex");
