// ceremonia — the maintainer's key ceremony, on their own Mac (FINC-70). Nobody else runs it: the private halves never reach an
// agent, a log, a pull request or GitHub.
//
//   node ops/dev/firma/ceremonia.mjs enclave        makes the signing key INSIDE the Secure Enclave (Touch ID) and records its public half
//   node ops/dev/firma/ceremonia.mjs recuperacion   makes the recovery key, shows its private half ONLY on this terminal, records its public half
//   node ops/dev/firma/ceremonia.mjs revocar <id>   adds a key id to the file's revoked list (the app then refuses signatures by that key)
//   node ops/dev/firma/ceremonia.mjs comprobar      signs a test message with the Secure Enclave key (Touch ID) and verifies it like the app does
//
// «Records» means it adds the public key to scripts/lib/llaves-firma.json in this checkout; the maintainer commits that file in a
// pull request (public keys are not secret). The recovery key's private half goes from the terminal straight into the password
// manager and nowhere else: this script never writes it to a file or to the standard output, and it erases it from the screen
// and the terminal's scrollback once the maintainer confirms the copy.
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { leerLlaves } from "../../../scripts/lib/firma-version.mjs";
import { idDeLlave, mensajeFirmado } from "../../../scripts/lib/firma-formato.mjs";
import { ARCHIVO_LLAVES } from "./formato-dev.mjs";
import { mostrarYBorrar } from "./pantalla-efimera.mjs";
import { CARPETA_FIRMA, firmarConEnclave } from "./firmar-version.mjs";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const falla = (m) => { console.error(`ceremonia: ${m}`); process.exit(1); };
const HANDLE = join(CARPETA_FIRMA, "llave-enclave.handle");
const FIRMANTE = join(CARPETA_FIRMA, "firmante");

/** The keys file as it stands, or a refusal when it already holds a key of this role (a replacement is a deliberate, reviewed edit). Runs before any key is made. */
export function exigirSinLlave(papel, ruta = ARCHIVO_LLAVES) {
  const t = existsSync(ruta) ? JSON.parse(readFileSync(ruta, "utf8")) : { formato: 1, llaves: [] };
  if (t.llaves.some((l) => l.papel === papel && !(t.revocadas ?? []).includes(l.id))) throw new Error(`ya hay una llave de ${papel} en ${ruta}`);
  return t;
}

/** Adds one public key to the file, once per role. */
export function registrarLlave(spki, papel, ruta = ARCHIVO_LLAVES) {
  const t = exigirSinLlave(papel, ruta);
  t.llaves.push({ id: idDeLlave(spki), papel, spki });
  writeFileSync(ruta, `${JSON.stringify(t, null, 2)}\n`);
}

/** Adds `id` to the file's revoked list, once. */
export function registrarRevocacion(id, ruta = ARCHIVO_LLAVES) {
  if (!/^[a-f0-9]{64}$/.test(id ?? "")) throw new Error("el id de una llave son 64 caracteres hexadecimales");
  const t = JSON.parse(readFileSync(ruta, "utf8"));
  const llave = t.llaves.find((l) => l.id === id);
  if (!llave) throw new Error(`el archivo de llaves no tiene ninguna llave con el id ${id.slice(0, 16)}…`);
  if ((t.revocadas ?? []).includes(id)) throw new Error(`la llave ${id.slice(0, 16)}… ya está revocada`);
  t.revocadas = [...(t.revocadas ?? []), id].sort();
  writeFileSync(ruta, `${JSON.stringify(t, null, 2)}\n`);
  return llave.papel;
}

function enclave() {
  try { exigirSinLlave("enclave"); } catch (e) { falla(e.message); }
  if (existsSync(HANDLE)) falla(`ya existe ${HANDLE}: no se sobrescribe una llave`);
  if (spawnSync("uname", ["-s"], { encoding: "utf8" }).stdout.trim() !== "Darwin") falla("esto sólo corre en un Mac");
  mkdirSync(CARPETA_FIRMA, { recursive: true, mode: 0o700 });
  chmodSync(CARPETA_FIRMA, 0o700);
  execFileSync("swiftc", ["-O", join(RAIZ, "ops/dev/firma/firmante.swift"), "-o", FIRMANTE], { stdio: "inherit" });
  execFileSync("codesign", ["--force", "-s", "-", FIRMANTE], { stdio: "inherit" });
  const spki = execFileSync(FIRMANTE, ["crear", HANDLE], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  registrarLlave(spki, "enclave");
  console.log(`Llave del Secure Enclave creada. Clave pública registrada (id ${idDeLlave(spki).slice(0, 16)}…). Falta: corre «comprobar» y haz el PR del archivo de llaves.`);
}

function recuperacion() {
  // Before a key exists: a second run must refuse without showing a private key no app would trust.
  try { exigirSinLlave("recuperacion"); } catch (e) { falla(e.message); }
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  // The terminal itself, never stdout (a pipe, a log or an agent's capture cannot hold it), and off its scrollback once copied.
  const r = mostrarYBorrar(`\nLLAVE PRIVADA DE RECUPERACIÓN. Cópiala AHORA a tu gestor de contraseñas; no se guarda en ningún otro lado.\n\n${pem}`,
    "Cuando la tengas en tu gestor, pulsa Enter: se borrará de la pantalla y del historial de la terminal.");
  if (!r.ok) falla("no hay terminal: la llave de recuperación sólo se muestra en una terminal");
  registrarLlave(publicKey.export({ type: "spki", format: "der" }).toString("base64"), "recuperacion");
  console.log("Clave pública de recuperación registrada. La llave privada ya no está en pantalla: confirma en tu gestor que quedó guardada.");
}

function comprobar() {
  const k = leerLlaves().find((l) => l.papel === "enclave");
  if (!k) falla("no hay llave de enclave registrada en este checkout");
  const mensaje = mensajeFirmado({ version: "v0.0", nombre: "finco-0.0-arm64.dmg", sha256: "0".repeat(64) });
  const firma = firmarConEnclave(mensaje, { handle: HANDLE, firmante: FIRMANTE });
  const ok = verify("sha256", mensaje, { key: k.llave, dsaEncoding: "der" }, firma);
  if (!ok) falla("la firma del Secure Enclave NO verifica con la llave registrada");
  console.log("La firma del Secure Enclave verifica con la llave que trae la app.");
}

const comando = process.argv[2];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (comando === "enclave") enclave();
  else if (comando === "recuperacion") recuperacion();
  else if (comando === "revocar") {
    if (process.argv.length !== 4) { console.error("uso: node ops/dev/firma/ceremonia.mjs revocar <id> (un solo id)"); process.exit(2); }
    try { console.log(`Llave de ${registrarRevocacion(process.argv[3])} revocada en el archivo de llaves. Crea la nueva con «enclave» o «recuperacion», según su papel, y haz el PR.`); } catch (e) { falla(e.message); }
  }
  else if (comando === "comprobar") comprobar();
  else { console.error("uso: node ops/dev/firma/ceremonia.mjs enclave | recuperacion | revocar <id> | comprobar"); process.exit(2); }
}
