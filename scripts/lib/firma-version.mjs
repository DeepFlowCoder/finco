// The signature of a release: what the installed app asks of a package BEFORE it installs it.
//
// A release carries `finco-<version>-<chip>.dmg.sig`, a JSON file with one ECDSA P-256 signature (the curve the Secure
// Enclave offers) made by a key whose private half is NOT where the release is published. The app trusts only the
// public keys in `llaves-firma.json` (shipped inside it): whoever can publish a release can attach any file, but cannot
// make a signature those keys accept. Verification is `node:crypto` only: no dependency, no network.
//
// What is signed is not the bytes alone but `mensajeFirmado`: the version and the file name travel inside it, so a
// genuine older package cannot be replayed as a newer version, nor a package of another chip as this one.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { falloVersion } from "./version-restaurar.mjs";

const RE_VERSION = /^v\d+\.\d+(?:\.\d+)?$/;
const RE_HUELLA = /^[a-f0-9]{64}$/;
const RE_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_FIRMA = 16 * 1024;
const PREFIJO_SPKI_P256 = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");
export const ARCHIVO_LLAVES = join(dirname(fileURLToPath(import.meta.url)), "llaves-firma.json");

/** The exact bytes a signer signs. Any change here invalidates every release signed before it. */
export function mensajeFirmado({ version, nombre, sha256 }) {
  if (!RE_VERSION.test(version ?? "") || !RE_HUELLA.test(sha256 ?? "") || !/^[\w.-]+$/.test(nombre ?? "")) throw falloVersion("version-firma-invalida");
  return Buffer.from(`finco-release-v1\n${version}\n${nombre}\n${sha256}\n`, "utf8");
}

/** The identity of a key: the SHA-256 of its public key in DER form. The file names it; the app recomputes it. */
export const idDeLlave = (spkiBase64) => createHash("sha256").update(Buffer.from(spkiBase64, "base64")).digest("hex");

function llavePublica(spki) {
  if (typeof spki !== "string" || !RE_BASE64.test(spki)) return null;
  const der = Buffer.from(spki, "base64");
  if (der.length !== 91 || !der.subarray(0, 26).equals(PREFIJO_SPKI_P256)) return null;
  try { return createPublicKey({ key: der, format: "der", type: "spki" }); } catch { return null; }
}

/** The keys this copy trusts. Each must be a P-256 public key whose `id` is its own digest; anything else is dropped. */
export function leerLlaves(ruta = ARCHIVO_LLAVES) {
  let t;
  try { t = JSON.parse(readFileSync(ruta, "utf8")); } catch { return []; }
  if (t?.formato !== 1 || !Array.isArray(t.llaves)) return [];
  return t.llaves.flatMap((l) => {
    const llave = llavePublica(l?.spki);
    return llave && l.id === idDeLlave(l.spki) && (l.papel === "enclave" || l.papel === "recuperacion") ? [{ id: l.id, papel: l.papel, llave }] : [];
  });
}

/** Parses the `.sig` file: `{ formato: 1, llave: <id>, firma: <base64 DER ECDSA> }`. */
export function leerFirma(texto) {
  if (typeof texto !== "string" || texto.length > MAX_FIRMA) throw falloVersion("version-firma-invalida");
  let t;
  try { t = JSON.parse(texto); } catch { throw falloVersion("version-firma-invalida"); }
  if (t?.formato !== 1 || !RE_HUELLA.test(t.llave ?? "") || typeof t.firma !== "string" || !RE_BASE64.test(t.firma)) throw falloVersion("version-firma-invalida");
  return { llave: t.llave, firma: Buffer.from(t.firma, "base64") };
}

/**
 * Throws `version-sin-llaves` when this copy knows no key (it cannot judge, so it installs nothing),
 * `version-firma-invalida` when the file is not a signature, `version-firma-desconocida` when it names a key this copy
 * does not trust and `version-firma-no-coincide` when the key is known but the signature does not match this package.
 * @returns {{ id:string, papel:string }} the key that signed
 */
export function verificarFirma({ textoFirma, version, nombre, sha256, llaves = leerLlaves() }) {
  if (llaves.length === 0) throw falloVersion("version-sin-llaves");
  const f = leerFirma(textoFirma);
  const mensaje = mensajeFirmado({ version, nombre, sha256 });
  const k = llaves.find((x) => x.id === f.llave);
  if (!k) throw falloVersion("version-firma-desconocida");
  let ok = false;
  try { ok = verify("sha256", mensaje, { key: k.llave, dsaEncoding: "der" }, f.firma); } catch { ok = false; }
  if (!ok) throw falloVersion("version-firma-no-coincide");
  return { id: k.id, papel: k.papel };
}

/** The text of the `.sig` file for a signature (DER bytes) made by the key `id`. Signers write this; `leerFirma` reads it. */
export const textoDeFirma = (id, firmaDer) => `${JSON.stringify({ formato: 1, llave: id, firma: Buffer.from(firmaDer).toString("base64") })}\n`;

/** A release is signable only when this copy of the code trusts BOTH keys: the one in the Secure Enclave and the recovery key. */
export function exigirLlavesDeLanzamiento(llaves = leerLlaves()) {
  for (const papel of ["enclave", "recuperacion"]) if (!llaves.some((l) => l.papel === papel)) throw falloVersion("version-sin-llaves");
}
