#!/usr/bin/env node
// ensayar — el ensayo de una versión ANTES de ofrecerla (FINC-49, STRATEGY.md «Local, and only approved versions»).
// En una Mac y sobre un hogar INVENTADO, con los paquetes de verdad:
//   1. instala la versión publicada anterior (su dmg) y abre el hogar con ella;
//   2. le siembra filas inventadas con el esquema de esa versión;
//   3. levanta en esta máquina el servidor que se hace pasar por la API de versiones y le ofrece la nueva
//      (FC_VERSIONES_FUENTE), y comprueba que el lector de la anterior la ofrece;
//   4. instala la nueva con el `cambiar` de la anterior, abre el hogar con la nueva y comprueba que corre ella
//      y que las filas siguen;
//   5. vuelve con el `cambiar volver` de la nueva, abre el hogar con la anterior y comprueba que corre ella
//      y que las filas siguen.
// Cada paso usa los programas del finco.app (servidor, ofertas, cambiar, apagar) como los lanza la ventana. Sale 0
// sólo si los cinco pasan. Nunca abre datos reales: la carpeta de uso es una carpeta temporal nueva.
//
// Uso: node ops/dev/publicacion/ensayar.mjs --version vX.Y --sha <commit> --nuevo <carpeta con el dmg y su .sha256>
//        --previo <carpeta con el dmg anterior y su .sha256> --previa vA.B --notas <archivo con las notas de la página>
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { servirVersiones } from "./servidor-versiones.mjs";
import { abrirHogar, enlaceDe } from "./abrir-hogar.mjs";
import { ETIQUETAS } from "./ensayo-hogar.mjs";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const falla = (paso, detalle = "") => { const e = new Error(`${paso}${detalle ? `: ${detalle}` : ""}`); e.paso = paso; throw e; };
const sinEnlaces = (t) => String(t).replace(/([?&]t=)[A-Za-z0-9_-]+/g, "$1…");

/** Lee un dmg y su `.sha256` y comprueba que son el uno del otro: lo que se ensaya son los bytes que se publican. */
function dmgComprobado(carpeta, version, chip) {
  const dmg = readdirSync(carpeta).find((f) => f === `finco-${version.slice(1)}-${chip}.dmg`);
  if (!dmg) falla("dmg-ausente", `${version} en la carpeta`);
  const suma = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/.exec(readFileSync(join(carpeta, `${dmg}.sha256`), "utf8").trim());
  if (!suma || suma[2] !== dmg) falla("huella-invalida", dmg);
  if (createHash("sha256").update(readFileSync(join(carpeta, dmg))).digest("hex") !== suma[1]) falla("huella-no-coincide", dmg);
  return { dmg: join(carpeta, dmg), huella: join(carpeta, `${dmg}.sha256`), nombre: dmg };
}

// Asíncrono a propósito: el servidor de versiones corre en ESTE proceso y debe seguir contestando mientras el
// programa del finco.app le pide la oferta o el paquete; un spawnSync lo congelaría.
function ejecutar(bin, args, { input, ...opciones } = {}) {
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

// `chip` es el de la Mac que ensaya: el lector de la versión anterior pide el paquete de SU chip.
export async function ensayar({ version, sha, nuevo, previo, previa, notas, chip = "arm64", decir = console.log }) {
  const raizTmp = mkdtempSync(join(tmpdir(), "finco-ensayo-"));
  const apps = join(raizTmp, "Aplicaciones"), hogar = join(raizTmp, "hogar");
  mkdirSync(apps); mkdirSync(hogar);
  const app = join(apps, "finco.app"), res = join(app, "Contents/Resources"), prog = (n) => join(res, "programas", n);
  const log = join(raizTmp, "finco.log");
  const env = { ...process.env, FINCO_CARPETA: hogar, FC_LOG: log, TMPDIR: raizTmp };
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
    if (!enlace) falla("hogar-no-abre", `${versionEsperada ?? "primer arranque"}: el servidor no dio enlace (${salio === null ? "sin respuesta" : `salió ${salio}`}) ${sinEnlaces(readFileSync(salida, "utf8")).split("\n").slice(-3).join(" | ")}`);
    // La ventana corre `ofertas` al abrir: es lo que escribe el registro de versión que la cabecera lee.
    await ejecutar(prog("ofertas"), [], { env });
    let visto;
    try { visto = await abrirHogar({ enlace, esperadas: sembrado ? esperadas : [] }); }
    catch (e) { falla("hogar-no-abre", `${versionEsperada ?? "primer arranque"}: ${e.message}`); }
    // El primer arranque de una instalación aún no tiene registro de versión que comparar: sólo se pide que el hogar abra.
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
    const servidorVersiones = await servirVersiones({
      version, sha, notas: readFileSync(notas, "utf8"),
      archivos: { [dNuevo.nombre]: dNuevo.dmg, [`${dNuevo.nombre}.sha256`]: dNuevo.huella },
    });
    try {
      const envOferta = { ...env, FC_VERSIONES_FUENTE: servidorVersiones.fuente };
      const oferta = JSON.parse((await ejecutar(prog("ofertas"), ["--consultar"], { env: envOferta })).split("\n").at(-1));
      if (oferta.estado !== "lista" || oferta.version !== version) falla("sin-oferta", `estado ${oferta.estado}, versión ${oferta.version ?? "ninguna"}`);

      decir(`4/5 ${previa} instala ${version}; abro el hogar con ella`);
      await ejecutar(prog("cambiar"), ["instalar", version], { env: envOferta });
      if (versionDelPaquete() !== version) falla("version-equivocada", "después de instalar el paquete no es la nueva");
      await encender(version, true);
      // Abrir el hogar sólo lee, y el código nuevo llega a la carpeta de uso al encender; la primera escritura de la versión nueva migra el libro: una migración que falla debe detener la publicación.
      try { await ejecutar(join(res, "bin/node"), [join(AQUI, "ensayo-hogar.mjs"), "--migrar"], { cwd: hogar, env: { ...env, PATH: `${join(res, "bin")}:${process.env.PATH}` } }); }
      catch (e) { falla("migracion-falla", sinEnlaces(e.message)); }
      await apagar();
    } finally { await servidorVersiones.cerrar(); }

    decir(`5/5 vuelvo a ${previa}; abro el hogar con ella`);
    // Dos sí: el segundo sólo se lee si la vuelta restaura datos (cada pregunta toma un renglón).
    await ejecutar(prog("cambiar"), ["volver"], { env, input: "sí\nsí\n" });
    if (versionDelPaquete() !== previa) falla("version-equivocada", "después de volver el paquete no es el anterior");
    await encender(previa, true);
    await apagar();
    decir(`ensayo: ${previa} → ${version} → ${previa} sobre un hogar inventado, y el hogar abrió con las tres`);
  } finally {
    for (const h of hijos) { try { h.kill("SIGTERM"); } catch { /* ya salió */ } }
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
