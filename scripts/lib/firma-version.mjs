// The signature of a release: what the installed app asks of a package BEFORE it installs it.
//
// A release carries `finco-<version>-<chip>.dmg.sig`, a JSON file with one ECDSA P-256 signature (the curve the Secure
// Enclave offers) made by a key whose private half is NOT where the release is published. The app trusts only the
// public keys in `llaves-firma.json` (shipped inside it): whoever can publish a release can attach any file, but cannot
// make a signature those keys accept. Verification is `node:crypto` only: no dependency, no network.
//
// What is signed is not the bytes alone but `mensajeFirmado`: the version and the file name travel inside it, so a
// genuine older package cannot be replayed as a newer version, nor a package of another chip as this one.
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { falloVersion } from "./version-restaurar.mjs";
import { idDeLlave, mensajeFirmado } from "./firma-formato.mjs";

const RE_HUELLA = /^[a-f0-9]{64}$/;
const RE_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_FIRMA = 16 * 1024;
const PREFIJO_SPKI_P256 = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");
const ARCHIVO_LLAVES = join(dirname(fileURLToPath(import.meta.url)), "llaves-firma.json");

function llavePublica(spki) {
  if (typeof spki !== "string" || !RE_BASE64.test(spki)) return null;
  const der = Buffer.from(spki, "base64");
  if (der.length !== 91 || !der.subarray(0, 26).equals(PREFIJO_SPKI_P256)) return null;
  try { return createPublicKey({ key: der, format: "der", type: "spki" }); } catch { return null; }
}

const leerArchivo = (ruta) => { try { return JSON.parse(readFileSync(ruta, "utf8")); } catch { return null; } };

const idsRevocados = (t) => (Array.isArray(t?.revocadas) ? t.revocadas.filter((id) => typeof id === "string" && RE_HUELLA.test(id)) : []);

/**
 * The keys this copy trusts. Each must be a P-256 public key whose `id` is its own digest, and the file must not revoke it;
 * anything else is dropped, so a release gate or a check that reads the keys never counts a revoked one.
 */
export function leerLlaves(ruta = ARCHIVO_LLAVES) {
  const t = leerArchivo(ruta);
  if (t?.formato !== 1 || !Array.isArray(t.llaves)) return [];
  const revocadas = idsRevocados(t);
  return t.llaves.flatMap((l) => {
    const llave = llavePublica(l?.spki);
    return llave && !revocadas.includes(l.id) && l.id === idDeLlave(l.spki) && (l.papel === "enclave" || l.papel === "recuperacion") ? [{ id: l.id, papel: l.papel, llave }] : [];
  });
}

/**
 * The key ids the file withdraws, in its optional `revocadas` list. A copy that predates the list ignores the field and parses the
 * rest of the file as before, so adding it never invalidates an installed version.
 */
export function leerRevocadas(ruta = ARCHIVO_LLAVES) {
  const t = leerArchivo(ruta);
  return t?.formato === 1 ? [...new Set(idsRevocados(t))].sort() : [];
}

/**
 * Does the keys file at `rutaPaquete` change what `rutaInstalada` trusts: another set of keys or another list of revoked ids?
 * Only these two facts count, so reformatting the file is not a rotation.
 */
export function rotaLlaves(rutaInstalada, rutaPaquete) {
  const resumen = (r) => JSON.stringify([leerLlaves(r).map((k) => `${k.papel}:${k.id}`).sort(), leerRevocadas(r)]);
  return resumen(rutaInstalada) !== resumen(rutaPaquete);
}

/** The recovery key is the way out when the Secure Enclave key is lost: it may sign only a release that rotates the keys file. */
export function exigirRotacionParaRecuperacion({ papel, rota }) {
  if (papel === "recuperacion" && !rota) throw falloVersion("version-recuperacion-sin-rotacion");
}

/** Parses the `.sig` file: `{ formato: 1, llave: <id>, firma: <base64 DER ECDSA> }`. */
function leerFirma(texto) {
  if (typeof texto !== "string" || texto.length > MAX_FIRMA) throw falloVersion("version-firma-invalida");
  let t;
  try { t = JSON.parse(texto); } catch { throw falloVersion("version-firma-invalida"); }
  if (t?.formato !== 1 || !RE_HUELLA.test(t.llave ?? "") || typeof t.firma !== "string" || !RE_BASE64.test(t.firma)) throw falloVersion("version-firma-invalida");
  return { llave: t.llave, firma: Buffer.from(t.firma, "base64") };
}

/**
 * Throws `version-sin-llaves` when this copy knows no key (it cannot judge, so it installs nothing),
 * `version-firma-invalida` when the file is not a signature, `version-firma-revocada` when it names a key the keys file
 * withdrew (`revocadas`), `version-firma-desconocida` when it names a key this copy
 * does not trust and `version-firma-no-coincide` when the key is known but the signature does not match this package.
 * @returns {{ id:string, papel:string }} the key that signed
 */
export function verificarFirma({ textoFirma, version, nombre, sha256, llaves, revocadas = [] }) {
  if (llaves.length === 0) throw falloVersion("version-sin-llaves");
  const f = leerFirma(textoFirma);
  if (revocadas.includes(f.llave)) throw falloVersion("version-firma-revocada");
  const mensaje = mensajeFirmado({ version, nombre, sha256 });
  const k = llaves.find((x) => x.id === f.llave);
  if (!k) throw falloVersion("version-firma-desconocida");
  let ok = false;
  try { ok = verify("sha256", mensaje, { key: k.llave, dsaEncoding: "der" }, f.firma); } catch { ok = false; }
  if (!ok) throw falloVersion("version-firma-no-coincide");
  return { id: k.id, papel: k.papel };
}
