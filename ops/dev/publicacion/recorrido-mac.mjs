#!/usr/bin/env node
// recorrido-mac — the household journey (`tests/herramientas/recorrido-pasos.mjs`, the same steps the slow batch runs on
// Linux) run against the INSTALLED finco.app of a candidate version, on a Mac, on an invented household, and followed by the
// update and the go-back of the publication rehearsal (`ensayar.mjs`) on that same household. Each step uses the programs
// of finco.app as the window launches them (servidor, ofertas, cambiar, datos, apagar), so the server, the bundled Node,
// pdftotext and tesseract that answer are the package's own.
//
//   0. the candidate's dmg is installed into an EMPTY usage folder and opens a household (the first start of a new person);
//   1. the previously published dmg is installed into another empty usage folder and opens (the first start of a person
//      who already has finco);
//   2. that previous version is offered the candidate from a local server and installs it (the update every installed
//      finco takes; the engine refuses to reinstall the SAME version, so the candidate can only arrive over an older one);
//   3. the journey: from that household, with the candidate's server, the steps of part 1 plus one image-only statement
//      that only OCR can read, with every outbound connection refused and written down;
//   4. the candidate goes back to the previous version and the household opens with it. Going back restores the data the household had when the update began, so what the
//      journey wrote after the update is not expected back: the step proves that the previous version opens the household.
// Exit 0 only if every step passes. It never opens real data: every folder is new and temporary.
//
// With `--app <finco.app>` the candidate is already installed (a local build, or the stand-in of the tests): only steps 3
// and its network check run, because there is no previous version to update from.
//
// Screenshots: each page the journey reads is kept as HTML and photographed in Chrome, named by the step that read it, in
// `--capturas`. A missing Chrome costs the pictures, never the verdict.
//
// Usage: node ops/dev/publicacion/recorrido-mac.mjs --version vX.Y --sha <commit> --nuevo <folder with the dmg and its .sha256>
//        --previo <folder with the previous dmg> --previa vA.B --notas <file> --capturas <folder>
//        | --app <finco.app> --capturas <folder>
import { spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { servirVersiones } from "./servidor-versiones.mjs";
import { abrirHogar, enlaceDe } from "./abrir-hogar.mjs";
import { dmgComprobado, dormir, ejecutar, falla, sinEnlaces } from "./ensayar.mjs";
import { cliente } from "../../../tests/herramientas/recorrido-hogar.mjs";
import { HOY, recorrerHogarNuevo } from "../../../tests/herramientas/recorrido-pasos.mjs";

const HERRAMIENTAS = fileURLToPath(new URL("../../../tests/herramientas/", import.meta.url));
const GUARDIA_DE_RED = join(HERRAMIENTAS, "sin-red.mjs");
const RELOJ_FIJO = join(HERRAMIENTAS, "reloj-fijo.mjs");
const CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const MAXIMO_DE_CAPTURAS = 60;

const puertoLibre = () => new Promise((ok, no) => {
  const s = createServer(); s.unref(); s.on("error", no);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
});

const eslug = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** Photographs the HTML pages the journey kept; returns how many pictures were made. */
async function fotografiar(carpeta, decir) {
  const html = join(carpeta, "html");
  if (!existsSync(html)) return 0;
  const chrome = CHROME.find((c) => existsSync(c));
  if (!chrome) { decir("capturas: no encontré Chrome; quedan las páginas en HTML"); return 0; }
  const perfil = mkdtempSync(join(tmpdir(), "recorrido-chrome-"));
  let hechas = 0;
  try {
    for (const f of readdirSync(html).filter((x) => x.endsWith(".html")).sort()) {
      const png = join(carpeta, f.replace(/\.html$/, ".png"));
      const r = spawnSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", `--user-data-dir=${perfil}`,
        "--window-size=1100,1800", `--screenshot=${png}`, pathToFileURL(join(html, f)).href], { stdio: "ignore", timeout: 60000 });
      if (r.status === 0 && existsSync(png)) hechas++;
    }
  } finally { rmSync(perfil, { recursive: true, force: true }); }
  decir(`capturas: ${hechas} imágenes en ${carpeta}`);
  return hechas;
}

/**
 * @param {import("node:test").TestContext} t
 * @param {object} o
 * @param {string} [o.app]       a finco.app already installed (skips the dmgs and the update)
 * @param {string} [o.version] [o.sha] [o.nuevo] [o.previo] [o.previa] [o.notas]  the candidate and the previous version, as in `ensayar`
 * @param {string} o.capturas    folder for the screenshots
 */
export async function recorrerEnMac(t, { app: appDada, version, sha, nuevo, previo, previa, notas, capturas, chip = "arm64", decir = console.log }) {
  {
    const raizTmp = mkdtempSync(join(tmpdir(), "finco-recorrido-"));
    const apps = join(raizTmp, "Aplicaciones");
    mkdirSync(apps); mkdirSync(capturas, { recursive: true });
    const app = appDada ? resolve(appDada) : join(apps, "finco.app");
    const res = join(app, "Contents/Resources");
    const prog = (n) => join(res, "programas", n);
    // The entry link of a started household lets a person in; «Tu registro» is the first screen they meet.
    async function entrarYVerElRegistro(inst, quien) {
      const web = cliente(inst.puerto);
      const url = new URL(inst.enlace);
      if ((await web.get(`${url.pathname}${url.search}`)).codigo !== 303) falla("hogar-no-abre", `${quien} no dejó entrar al hogar`);
      let pantalla = await web.get("/registro");
      if (pantalla.codigo === 303 && /^\/quien/.test(pantalla.cabeceras.location ?? "")) pantalla = await web.get(pantalla.cabeceras.location);
      if (pantalla.codigo !== 200) falla("hogar-no-abre", `${quien} contestó ${pantalla.codigo} al abrir el hogar`);
    }
    const nodoDelPaquete = join(res, "bin/node");
    const hijos = new Set();
    let servidorVersiones = null;
    let paso = "inicio", ordenCaptura = 0;

    // One install = one usage folder with its own port, its own network log and its own entry folder.
    async function instalacion(nombre, { conGuardia }) {
      const uso = join(raizTmp, `uso-${nombre}`);
      const puerto = await puertoLibre();
      const registroRed = join(raizTmp, `red-${nombre}.log`);
      const env = {
        ...process.env, FINCO_CARPETA: uso, FC_LOG: join(raizTmp, `finco-${nombre}.log`), TMPDIR: raizTmp, PUERTO_APP: String(puerto),
        FC_CANDADOS_RAIZ: join(raizTmp, `candados-${nombre}`), FC_REGISTRO_ESCRITURA: join(raizTmp, `escritura-${nombre}.log`), TZ: "America/Mexico_City",
      };
      if (conGuardia) {
        env.FC_RELOJ_FIJO = HOY;
        env.FC_SIN_RED_REGISTRO = registroRed;
        env.NODE_OPTIONS = [process.env.NODE_OPTIONS ?? "", `--import ${pathToFileURL(RELOJ_FIJO).href}`, `--import ${pathToFileURL(GUARDIA_DE_RED).href}`].join(" ").trim();
      }
      return { nombre, uso, puerto, env, registroRed, hijo: null };
    }

    /**
     * Starts the household the way the window does; the server stays up until `apagar`. The entry link it leaves in
     * `inst.enlace` is single use: whoever enters with it spends it. `programas` is the folder of the package to start
     * (the one the journey uses unless a stage tries another copy).
     */
    async function encender(inst, { version: esperada = null, programas = prog("") } = {}) {
      const salida = join(raizTmp, `servidor-${inst.nombre}-${Date.now()}.out`);
      const fd = openSync(salida, "w");
      const hijo = spawn(join(programas, "servidor"), [], { env: inst.env, stdio: ["ignore", fd, fd] });
      closeSync(fd);
      hijos.add(hijo);
      let salio = null;
      hijo.on("exit", (c) => { salio = c; });
      let enlace = null;
      for (let i = 0; i < 180 && !enlace && salio === null; i++) { await dormir(500); enlace = enlaceDe(readFileSync(salida, "utf8")); }
      if (!enlace) falla("hogar-no-abre", `${inst.nombre}: the server gave no link (${salio === null ? "no answer" : `exited ${salio}`}) ${sinEnlaces(readFileSync(salida, "utf8")).split("\n").slice(-3).join(" | ")}`);
      // The window runs `ofertas` on opening: it writes the version record the header reads.
      await ejecutar(join(programas, "ofertas"), [], { env: envReal(inst) });
      inst.hijo = hijo;
      inst.enlace = enlace;
      // The header says «sin comparar» until the household has data, so the version that served is read from the mark
      // `preparar.sh` leaves in the usage folder when it copies a package's code there.
      if (esperada !== null) {
        const sirvio = readFileSync(join(inst.uso, ".finco-instalado"), "utf8").split("\n")[0].split("-")[0];
        if (sirvio !== esperada) falla("version-equivocada", `sirve ${sirvio}, debía servir ${esperada}`);
      }
    }
    async function apagar(inst, programas = prog("")) {
      await ejecutar(join(programas, "apagar"), [], { env: inst.env });
      for (let i = 0; i < 60 && inst.hijo && inst.hijo.exitCode === null && inst.hijo.signalCode === null; i++) await dormir(500);
      inst.hijo = null;
    }
    // The update and the go-back run on the real clock: the fixed one of the journey would make the offer's notes «from the future».
    const envReal = (inst, extra = {}) => { const { FC_RELOJ_FIJO, NODE_OPTIONS, ...resto } = inst.env; return { ...resto, ...extra }; };
    const versionDelPaquete = () => readFileSync(join(res, "version"), "utf8").trim().split("-")[0];
    const instalarDmg = async (dmg, destino, montaje) => {
      mkdirSync(montaje, { recursive: true });
      await ejecutar("hdiutil", ["attach", dmg, "-readonly", "-nobrowse", "-noverify", "-mountpoint", montaje]);
      try { await ejecutar("ditto", [join(montaje, "finco.app"), destino]); } finally { spawnSync("hdiutil", ["detach", montaje, "-force"], { stdio: "ignore" }); }
    };
    const etapa = async (nombre, fn) => {
      let ok = false;
      await t.test(nombre, async () => { paso = nombre; decir(nombre); await fn(); ok = true; });
      if (!ok) throw new Error(`la etapa «${nombre}» falló`);
    };

    // The journey's client keeps every page it reads, named by the step that read it.
    const guardarPagina = (ruta, cuerpo) => {
      if (ordenCaptura >= MAXIMO_DE_CAPTURAS) return;
      const dir = join(capturas, "html");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${String(++ordenCaptura).padStart(2, "0")}-${eslug(paso)}-${eslug(ruta) || "inicio"}.html`), cuerpo);
    };
    async function abrirParaElRecorrido(inst, { entrar }) {
      await encender(inst);
      const nodoHogar = (script, ...args) => {
        // «Tus datos» runs through the package's own `datos` program, as the window launches it.
        if (script === "scripts/datos.mjs") return spawnSync(prog("datos"), args, { cwd: inst.uso, env: inst.env, encoding: "utf8" });
        return spawnSync(nodoDelPaquete, [script, ...args], { cwd: inst.uso, env: inst.env, encoding: "utf8" });
      };
      const ruta = spawnSync(nodoDelPaquete, ["scripts/hogar-unidad.mjs", "ruta", "data/base_datos/ledger.sqlite"], { cwd: inst.uso, env: inst.env, encoding: "utf8" });
      if (ruta.status !== 0) falla("hogar-sin-libro", sinEnlaces(ruta.stderr));
      const libro = ruta.stdout.trim().startsWith("/") ? ruta.stdout.trim() : join(inst.uso, ruta.stdout.trim());
      let web = null;
      if (entrar) {
        web = cliente(inst.puerto);
        const get = web.get;
        // Every page a person would see, whichever way it was asked for: a read, a form sent or a statement uploaded.
        for (const verbo of ["get", "post", "subir"]) {
          const original = web[verbo];
          web[verbo] = async (r, ...resto) => { const x = await original(r, ...resto); if (x.codigo === 200 && /text\/html/.test(x.cabeceras["content-type"] ?? "")) guardarPagina(r, x.cuerpo); return x; };
        }
        const url = new URL(inst.enlace);
        const entrada = await get(`${url.pathname}${url.search}`);
        if (entrada.codigo !== 303) falla("entrada-negada", `/entrar contestó ${entrada.codigo}`);
      } else await apagar(inst);
      return {
        dir: raizTmp, arbol: inst.uso, datos: join(inst.uso, "data"), libro, puerto: inst.puerto, web, nodo: nodoHogar,
        intentosDeRed: () => (existsSync(inst.registroRed) ? readFileSync(inst.registroRed, "utf8").trim().split("\n").filter(Boolean) : []),
        // The package runs with the PATH its `preparar.sh` sets (itself and the system only): the advisor's program is not reachable from it.
        llamadasAlAsesor: () => {
          const r = spawnSync("sh", ["-c", `PAQUETE="${app}"; . "$PAQUETE/Contents/Resources/preparar.sh"; command -v claude || true`], { env: { ...inst.env, FINCO_CARPETA: join(raizTmp, "sin-hogar") }, encoding: "utf8" });
          return r.stdout.trim() ? [r.stdout.trim()] : [];
        },
        cerrarApp: () => apagar(inst),
      };
    }

    const abiertas = [];
    let A = null;
    try {
      if (!appDada) {
        const dNuevo = dmgComprobado(nuevo, version, chip), dPrevio = dmgComprobado(previo, previa, chip);
        await etapa(`0 · el dmg de ${version} se instala en una carpeta vacía y abre un hogar`, async () => {
          const aparte = join(raizTmp, "Aplicaciones-vacia");
          mkdirSync(aparte);
          const copia = join(aparte, "finco.app");
          await instalarDmg(dNuevo.dmg, copia, join(raizTmp, "montaje-0"));
          const programas = join(copia, "Contents/Resources/programas");
          const vacia = await instalacion("vacia", { conGuardia: false });
          await encender(vacia, { programas });
          await abrirHogar({ enlace: vacia.enlace }).catch((e) => falla("hogar-no-abre", e.message));
          // A first start has no version record to compare yet (the header says «sin comparar»): the package says which version it is.
          const delPaquete = readFileSync(join(copia, "Contents/Resources/version"), "utf8").trim().split("-")[0];
          if (delPaquete !== version) falla("version-equivocada", `el dmg de ${version} trae ${delPaquete}`);
          await apagar(vacia, programas);
          rmSync(copia, { recursive: true, force: true });
        });
        await etapa(`1 · ${previa} se instala y abre su hogar vacío`, async () => {
          await instalarDmg(dPrevio.dmg, app, join(raizTmp, "montaje-1"));
          if (versionDelPaquete() !== previa) falla("version-equivocada", "el dmg anterior no es de la versión anterior");
          A = await instalacion("hogar", { conGuardia: true });
          await encender(A, { version: previa });
          await entrarYVerElRegistro(A, previa);
          await apagar(A);
        });
        await etapa(`2 · ${previa} instala ${version} desde un servidor local`, async () => {
          servidorVersiones = await servirVersiones({
            version, sha, notas: readFileSync(notas, "utf8"),
            archivos: { [dNuevo.nombre]: dNuevo.dmg, [`${dNuevo.nombre}.sha256`]: dNuevo.huella },
          });
          const envOferta = envReal(A, { FC_VERSIONES_FUENTE: servidorVersiones.fuente });
          const oferta = JSON.parse((await ejecutar(prog("ofertas"), ["--consultar"], { env: envOferta })).split("\n").at(-1));
          if (oferta.estado !== "lista" || oferta.version !== version) falla("sin-oferta", `estado ${oferta.estado}, versión ${oferta.version ?? "ninguna"}, omitidas ${JSON.stringify(oferta.omitidas)}`);
          await ejecutar(prog("cambiar"), ["instalar", version], { env: envOferta });
          if (versionDelPaquete() !== version) falla("version-equivocada", "después de instalar el paquete no es el nuevo");
          await servidorVersiones.cerrar(); servidorVersiones = null;
        });
      } else A = await instalacion("hogar", { conGuardia: true });

      const abrir = async () => {
        const esLaPrimera = abiertas.length === 0;
        const inst = esLaPrimera ? A : await instalacion(`otra-${abiertas.length}`, { conGuardia: true });
        const hecha = await abrirParaElRecorrido(inst, { entrar: esLaPrimera });
        abiertas.push(hecha);
        return hecha;
      };
      await recorrerHogarNuevo(t, { abrir, conOcr: true, alPaso: (nombre) => { paso = nombre; decir(nombre); } });

      if (!appDada) {
        await etapa(`9 · vuelvo a ${previa} y el hogar del recorrido abre con ella`, async () => {
          await apagar(A);
          // Two «sí»: the second is read only if going back restores data (each question takes one line).
          await ejecutar(prog("cambiar"), ["volver"], { env: envReal(A), input: "sí\nsí\n" });
          if (versionDelPaquete() !== previa) falla("version-equivocada", "después de volver el paquete no es el anterior");
          await encender(A, { version: previa });
          // The second person the journey enrolled is still on the household: the door then asks «¿Quién eres?» before «Tu registro».
          await entrarYVerElRegistro(A, previa);
          await apagar(A);
        });
      }
    } finally {
      for (const i of abiertas) { try { await i.cerrarApp(); } catch { /* already down */ } }
      if (servidorVersiones) await servidorVersiones.cerrar();
      for (const h of hijos) { try { h.kill("SIGTERM"); } catch { /* already exited */ } }
      for (const n of ["hogar", "vacia"]) spawnSync(prog("apagar"), [], { env: { ...process.env, FINCO_CARPETA: join(raizTmp, `uso-${n}`) }, stdio: "ignore" });
      await fotografiar(capturas, decir);
      rmSync(raizTmp, { recursive: true, force: true });
    }
  }
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { app: { type: "string" }, version: { type: "string" }, sha: { type: "string" }, nuevo: { type: "string" }, previo: { type: "string" }, previa: { type: "string" }, notas: { type: "string" }, capturas: { type: "string" }, chip: { type: "string" } }, strict: true });
  const RE_V = /^v\d+\.\d+(?:\.\d+)?$/;
  const completo = o.app || (RE_V.test(o.version ?? "") && RE_V.test(o.previa ?? "") && /^[0-9a-f]{40}$/.test(o.sha ?? "") && o.nuevo && o.previo && o.notas);
  if (!completo || !o.capturas) {
    console.error("uso: recorrido-mac --capturas <carpeta> (--app <finco.app> | --version vX.Y --sha <commit> --nuevo <carpeta> --previo <carpeta> --previa vA.B --notas <archivo>)");
    process.exit(2);
  }
  test("recorrido en una Mac: el finco.app instalado lleva un hogar nuevo de punta a punta, y la actualización y la vuelta lo respetan", { timeout: 40 * 60 * 1000 },
    (t) => recorrerEnMac(t, { ...o, capturas: resolve(o.capturas), chip: o.chip ?? "arm64" }));
}
