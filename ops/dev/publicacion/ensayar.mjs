#!/usr/bin/env node
// ensayar — the rehearsal of a version BEFORE it is offered (FINC-49, STRATEGY.md «Local, and only approved versions»).
// On a Mac and on an INVENTED household, with the real packages:
//   1. installs the previously published version (its dmg) and opens the household with it;
//   2. seeds invented rows with the schema of that version;
//   3. starts on this machine the server that stands in for the versions API and offers it the new one
//      (FC_VERSIONES_FUENTE), and checks that the previous version's reader offers it;
//   4. installs the new one with the previous one's `cambiar`, opens the household with the new one and checks that it
//      runs and that the rows are still there;
//   5. goes back with the new one's `cambiar volver`, opens the household with the previous one and checks that it runs
//      and that the rows are still there;
//   6. only with `volverSinArranque`: installs the new one again, breaks its server so that it does not open, checks that
//      it does not, goes back with the server down and opens the household with the previous one with its rows.
//   with `sinFirmaAdmitida` and a new version without its `.sig`: if the previous package carries signing keys, steps 3-6 are
//      replaced by a check that it neither offers nor installs the unsigned version; without keys, steps 1-6 run as above.
// Each step uses the finco.app programs (servidor, ofertas, cambiar, apagar) as the window launches them. Exits 0
// only if all the steps that apply pass. It never opens real data: the usage folder is a new temporary folder.
//
// Usage: node ops/dev/publicacion/ensayar.mjs --version vX.Y --sha <commit> --nuevo <folder with the dmg and its .sha256>
//        --previo <folder with the previous dmg and its .sha256> --previa vA.B --notas <file with the page notes>
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { entornoDeEnsayo } from "../../../scripts/lib/entorno-de-ensayo.mjs";
import { servirVersiones } from "./servidor-versiones.mjs";
import { abrirHogar, enlaceDe } from "./abrir-hogar.mjs";
import { ETIQUETAS } from "./ensayo-hogar.mjs";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
export const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const falla = (paso, detalle = "") => { const e = new Error(`${paso}${detalle ? `: ${detalle}` : ""}`); e.paso = paso; throw e; };
export const sinEnlaces = (t) => String(t).replace(/([?&]t=)[A-Za-z0-9_-]+/g, "$1…");

/** Reads a dmg and its `.sha256` and checks they match: what is rehearsed are the bytes that get published. */
export function dmgComprobado(carpeta, version, chip) {
  const dmg = readdirSync(carpeta).find((f) => f === `finco-${version.slice(1)}-${chip}.dmg`);
  if (!dmg) falla("dmg-ausente", `${version} en la carpeta`);
  const suma = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/.exec(readFileSync(join(carpeta, `${dmg}.sha256`), "utf8").trim());
  if (!suma || suma[2] !== dmg) falla("huella-invalida", dmg);
  if (createHash("sha256").update(readFileSync(join(carpeta, dmg))).digest("hex") !== suma[1]) falla("huella-no-coincide", dmg);
  // The signature (`firma` job) travels with the rehearsed package: a previous version that demands one is offered the real file.
  const firma = existsSync(join(carpeta, `${dmg}.sig`)) ? join(carpeta, `${dmg}.sig`) : null;
  return { dmg: join(carpeta, dmg), huella: join(carpeta, `${dmg}.sha256`), firma, nombre: dmg };
}

// Asynchronous on purpose: the versions server runs in THIS process and must keep answering while the finco.app
// program asks it for the offer or the package; a spawnSync would freeze it.
export function ejecutar(bin, args, { input, ...opciones } = {}) {
  return new Promise((ok, no) => {
    const hijo = spawn(bin, args, { ...opciones, stdio: ["pipe", "pipe", "pipe"], timeout: 10 * 60 * 1000 });
    let salida = "", error = "";
    hijo.stdout.on("data", (d) => { salida += d; });
    hijo.stderr.on("data", (d) => { error += d; });
    hijo.on("error", (e) => no(Object.assign(new Error(`${bin.split("/").at(-1)}: ${e.code ?? "error"}`), { paso: `${bin.split("/").at(-1)}-fallo` })));
    hijo.on("close", (codigo) => {
      if (codigo === 0) return ok(salida.trim());
      no(Object.assign(new Error(`${bin.split("/").at(-1)}-fallo: ${sinEnlaces(`${error}${salida}`).trim().split("\n").slice(-4).join(" | ")}`), { paso: `${bin.split("/").at(-1)}-fallo` }));
    });
    hijo.stdin.end(input ?? "");
  });
}

// `sinFirmaAdmitida` is only for the daily journey, whose candidate is built from main and cannot be signed (the key is not kept where
// the workflow runs): a previous version that demands signatures must then REFUSE it, and the update rehearsal is skipped. The release
// never sets it: a draft that reaches the rehearsal without its signature is a red `firma` job first.
// `chip` is that of the rehearsing Mac: the previous version's reader asks for the package of ITS chip.
// A signed previous package predates the rehearsal flag and asks the system's launchd on its own, whatever HOME says, so it is opened only
// on the throwaway Mac a hosted GitHub runner gives each run; `entornoDeLaMac` is a parameter so a test can state which Mac it stands on.
export function exigirMacTemporal(entornoDeLaMac = process.env) {
  if (entornoDeLaMac.GITHUB_ACTIONS !== "true" || entornoDeLaMac.RUNNER_ENVIRONMENT !== "github-hosted" || entornoDeLaMac.RUNNER_OS !== "macOS") {
    falla("ensayo-fuera-de-la-mac-temporal", "the previous package is rehearsed only on the throwaway Mac of a hosted GitHub runner (macOS), never on a person's Mac");
  }
}

export async function ensayar({ version, sha, nuevo, previo, previa, notas, chip = "arm64", volverSinArranque = false, sinFirmaAdmitida = false, decir = console.log, entornoDeLaMac = process.env }) {
  exigirMacTemporal(entornoDeLaMac);
  const raizTmp = mkdtempSync(join(tmpdir(), "finco-ensayo-"));
  const apps = join(raizTmp, "Aplicaciones"), hogar = join(raizTmp, "hogar");
  mkdirSync(apps); mkdirSync(hogar);
  const app = join(apps, "finco.app"), res = join(app, "Contents/Resources"), prog = (n) => join(res, "programas", n);
  const log = join(raizTmp, "finco.log");
  // A throwaway folder is no household of this Mac: it gets a list of its own (absent: row 1 on the rehearsal port), never the Mac's.
  // Its own HOME and the rehearsal flag keep the package's launchd and Tailscale calls off the Mac user's real services.
  const aislado = entornoDeEnsayo(raizTmp);
  const env = { ...process.env, FINCO_CARPETA: hogar, FC_LOG: log, TMPDIR: raizTmp, FC_LISTA_INSTALACIONES: join(raizTmp, "sin-lista", "instalaciones.json"), ...aislado };
  const hijos = new Set();
  let servidor = null;
  const esperadas = Object.values(ETIQUETAS).filter((e) => e !== ETIQUETAS.participante);

  async function encender(versionEsperada, sembrado) {
    const salida = join(raizTmp, `servidor-${Date.now()}.out`);
    const fd = openSync(salida, "w");
    const hijo = spawn(prog("servidor"), [], { env, stdio: ["ignore", fd, fd] });
    closeSync(fd);
    hijos.add(hijo);
    let salio = null;
    hijo.on("exit", (c) => { salio = c; });
    let enlace = null;
    for (let i = 0; i < 180 && !enlace && salio === null; i++) { await dormir(500); enlace = enlaceDe(readFileSync(salida, "utf8")); }
    if (!enlace) falla("hogar-no-abre", `${versionEsperada ?? "primer arranque"}: the server gave no link (${salio === null ? "no answer" : `exited ${salio}`}) ${sinEnlaces(readFileSync(salida, "utf8")).split("\n").slice(-3).join(" | ")}`);
    // The window runs `ofertas` on opening: it writes the version record the header reads.
    await ejecutar(prog("ofertas"), [], { env });
    let visto;
    try { visto = await abrirHogar({ enlace, esperadas: sembrado ? esperadas : [] }); }
    catch (e) { falla("hogar-no-abre", `${versionEsperada ?? "primer arranque"}: ${e.message}`); }
    // A first start has no version record to compare yet: it only asks that the household opens.
    if (versionEsperada !== null && visto.version !== versionEsperada) falla("version-equivocada", `corre ${visto.version}, debía correr ${versionEsperada}`);
    if (sembrado && visto.etiquetas.length !== esperadas.length) falla("hogar-sin-sus-filas", `${versionEsperada}: faltan ${esperadas.length - visto.etiquetas.length} de ${esperadas.length}`);
    servidor = hijo;
  }
  async function apagar() {
    await ejecutar(prog("apagar"), [], { env });
    for (let i = 0; i < 60 && servidor && servidor.exitCode === null && servidor.signalCode === null; i++) await dormir(500);
    servidor = null;
  }
  const versionDelPaquete = () => readFileSync(join(res, "version"), "utf8").trim().split("-")[0];

  try {
    const dNuevo = dmgComprobado(nuevo, version, chip), dPrevio = dmgComprobado(previo, previa, chip);
    decir(`1/5 instalo ${previa} (${dPrevio.nombre}) y abro el hogar inventado con ella`);
    const montaje = join(raizTmp, "montaje");
    mkdirSync(montaje);
    await ejecutar("hdiutil", ["attach", dPrevio.dmg, "-readonly", "-nobrowse", "-noverify", "-mountpoint", montaje]);
    try { await ejecutar("ditto", [join(montaje, "finco.app"), app]); } finally { spawnSync("hdiutil", ["detach", montaje, "-force"], { stdio: "ignore" }); }
    if (versionDelPaquete() !== previa) falla("version-equivocada", "el dmg anterior no es de la versión anterior");
    await encender(null, false);
    await apagar();
    decir("2/5 siembro filas inventadas con el esquema de esa versión");
    await ejecutar(join(res, "bin/node"), [join(AQUI, "ensayo-hogar.mjs")], { cwd: hogar, env: { ...env, PATH: `${join(res, "bin")}:${process.env.PATH}` } });
    await encender(previa, true);
    await apagar();

    decir(`3/5 ofrezco ${version} desde un servidor local y miro si ${previa} la ofrece`);
    // The versions server runs only while the previous version asks it for the offer and the package.
    const conOferta = async (fn) => {
      const servidorVersiones = await servirVersiones({
        version, sha, notas: readFileSync(notas, "utf8"),
        archivos: { [dNuevo.nombre]: dNuevo.dmg, [`${dNuevo.nombre}.sha256`]: dNuevo.huella, ...(dNuevo.firma ? { [`${dNuevo.nombre}.sig`]: dNuevo.firma } : {}) },
      });
      try { return await fn({ ...env, FC_VERSIONES_FUENTE: servidorVersiones.fuente }); } finally { await servidorVersiones.cerrar(); }
    };
    const ofrecerEInstalar = async (envOferta) => {
      const oferta = JSON.parse((await ejecutar(prog("ofertas"), ["--consultar"], { env: envOferta })).split("\n").at(-1));
      if (oferta.estado !== "lista" || oferta.version !== version) falla("sin-oferta", `estado ${oferta.estado}, versión ${oferta.version ?? "ninguna"}`);

      decir(`4/5 ${previa} instala ${version}; abro el hogar con ella`);
      await ejecutar(prog("cambiar"), ["instalar", version], { env: envOferta });
      if (versionDelPaquete() !== version) falla("version-equivocada", "después de instalar el paquete no es la nueva");
      await encender(version, true);
      // Opening the household only reads, and the new code reaches the usage folder on start; the new version's first write migrates the ledger: a migration that fails must stop the publication.
      try { await ejecutar(join(res, "bin/node"), [join(AQUI, "ensayo-hogar.mjs"), "--migrar"], { cwd: hogar, env: { ...env, PATH: `${join(res, "bin")}:${process.env.PATH}` } }); }
      catch (e) { falla("migracion-falla", sinEnlaces(e.message)); }
      await apagar();
    };
    // Decided from the previous package's own keys file, never from how it behaves: a keyed version that stopped refusing
    // unsigned packages must turn this red, and a version from before signatures has no file and runs the whole rehearsal.
    const archivoLlaves = join(res, "codigo/scripts/lib/llaves-firma.json");
    const previaConLlaves = existsSync(archivoLlaves) && (JSON.parse(readFileSync(archivoLlaves, "utf8")).llaves ?? []).length > 0;
    const soloRechazo = sinFirmaAdmitida && !dNuevo.firma && previaConLlaves;
    await conOferta(async (envOferta) => {
      if (!soloRechazo) return await ofrecerEInstalar(envOferta);
      const sola = JSON.parse((await ejecutar(prog("ofertas"), ["--consultar"], { env: envOferta })).split("\n").at(-1));
      if (sola.estado === "lista") falla("sin-firma-ofrecida", `${previa} ofrece ${version} sin firma`);
      let instalo = true;
      try { await ejecutar(prog("cambiar"), ["instalar", version], { env: envOferta }); } catch (e) { instalo = false; if (!/version-sin-firma/.test(e.message)) throw e; }
      if (instalo) falla("sin-firma-ofrecida", `${previa} instaló ${version} sin firma`);
      if (versionDelPaquete() !== previa) falla("version-equivocada", "al rechazar la versión sin firma el paquete cambió");
    });
    if (soloRechazo) {
      decir(`ensayo: ${previa} rechazó ${version} por no traer firma; el ensayo de actualizar y volver NO corrió (el de la publicación lo corre sobre el borrador firmado)`);
      return { modo: "rechazo-sin-firma" };
    }
    decir(`5/5 vuelvo a ${previa}; abro el hogar con ella`);
    // Two «sí»: the second is read only if going back restores data (each question takes one line).
    await ejecutar(prog("cambiar"), ["volver"], { env, input: "sí\nsí\n" });
    if (versionDelPaquete() !== previa) falla("version-equivocada", "después de volver el paquete no es el anterior");
    await encender(previa, true);
    await apagar();

    if (volverSinArranque) {
      decir(`6/6 ${previa} instala ${version} otra vez, ${version} ya no abre, y vuelvo a ${previa} con el servidor caído`);
      await conOferta(async (envOferta) => {
        await ejecutar(prog("ofertas"), ["--consultar"], { env: envOferta });
        await ejecutar(prog("cambiar"), ["instalar", version], { env: envOferta });
      });
      if (versionDelPaquete() !== version) falla("version-equivocada", "la segunda instalación no dejó la nueva");
      // Installed and then not opening: the version rehearsed on a copy before the swap cannot be this case, so the
      // installed package's own server is replaced by one that exits.
      const servidorReal = prog("servidor");
      writeFileSync(servidorReal, "#!/bin/sh\necho \"el servidor de la versión nueva no arranca\"\nexit 1\n");
      chmodSync(servidorReal, 0o755);
      const salida = join(raizTmp, "servidor-roto.out");
      const fd = openSync(salida, "w");
      const roto = spawnSync(servidorReal, [], { env, stdio: ["ignore", fd, fd], timeout: 60000 });
      closeSync(fd);
      if (roto.status === 0 || enlaceDe(readFileSync(salida, "utf8"))) falla("nueva-abre-aun-rota", `${version}: el servidor roto dio enlace`);
      await ejecutar(prog("cambiar"), ["volver"], { env, input: "sí\nsí\n" });
      if (versionDelPaquete() !== previa) falla("version-equivocada", "con la nueva sin abrir, volver no dejó el paquete anterior");
      await encender(previa, true);
      await apagar();
    }
    decir(`ensayo: ${previa} → ${version} → ${previa} sobre un hogar inventado, y el hogar abrió con las tres`);
    return { modo: "completo" };
  } finally {
    for (const h of hijos) { try { h.kill("SIGTERM"); } catch { /* already exited */ } }
    spawnSync(prog("apagar"), [], { env, stdio: "ignore" });
    rmSync(raizTmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { version: { type: "string" }, sha: { type: "string" }, nuevo: { type: "string" }, previo: { type: "string" }, previa: { type: "string" }, notas: { type: "string" }, chip: { type: "string" } }, strict: true });
  const RE_V = /^v\d+\.\d+(?:\.\d+)?$/;
  if (!RE_V.test(o.version ?? "") || !RE_V.test(o.previa ?? "") || !/^[0-9a-f]{40}$/.test(o.sha ?? "") || !o.nuevo || !o.previo || !o.notas) {
    console.error("uso: ensayar --version vX.Y --sha <commit> --nuevo <carpeta> --previo <carpeta> --previa vA.B --notas <archivo>"); process.exit(2);
  }
  try { await ensayar({ ...o, chip: o.chip ?? "arm64" }); } catch (e) { console.error(`ensayo: FALLÓ (${e.paso ?? "error"}) ${sinEnlaces(e.message)}`); process.exit(1); }
}
