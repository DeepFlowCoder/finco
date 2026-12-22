#!/usr/bin/env node
// recorrido-mac — the household journey (`tests/herramientas/recorrido-pasos.mjs`, the same steps the slow batch runs on
// Linux) run against the finco.app a person gets from the candidate's dmg, on a Mac, on an invented household. Each step
// uses the programs of finco.app as the window launches them (servidor, ofertas, datos, apagar), so the server, the bundled
// Node, pdftotext and tesseract that answer are the package's own.
//
//   0. the candidate's dmg is installed into an EMPTY usage folder (the first start of a new person);
//   1. the journey: the steps of part 1 plus one image-only statement that only OCR can read, with every outbound
//      connection refused and written down;
//   2. with `--con-ensayo` (the daily and the manual runs; a release already runs the `ensayo` job): the publication
//      rehearsal of `ensayar.mjs` — the previous version is offered the candidate, updates to it with seeded rows and goes
//      back, the rows checked on each side.
// Exit 0 only if every step passes. It never opens real data: every folder is new and temporary.
//
// With `--app <finco.app>` the candidate is already installed (a local build, or the stand-in of the tests): only step 1
// and its network check run.
//
// Screenshots: each page the journey reads is kept as HTML and photographed in Chrome, named by the step that read it, in
// `--capturas`. A missing Chrome costs the pictures, never the verdict.
//
// Usage: node ops/dev/publicacion/recorrido-mac.mjs --version vX.Y --nuevo <folder with the dmg and its .sha256> --capturas <folder>
//        [--con-ensayo --sha <commit> --previo <folder with the previous dmg> --previa vA.B --notas <file>]
//        | --app <finco.app> --capturas <folder>
import { spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { abrirHogar, enlaceDe } from "./abrir-hogar.mjs";
import { dmgComprobado, dormir, ejecutar, ensayar, falla, sinEnlaces } from "./ensayar.mjs";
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
 * @param {string} [o.app]       a finco.app already installed (skips the dmg and the rehearsal)
 * @param {string} [o.version] [o.nuevo]  the candidate and the folder of its dmg
 * @param {boolean} [o.conEnsayo]  also run the update and go-back rehearsal; then [o.sha] [o.previo] [o.previa] [o.notas] are `ensayar`'s
 * @param {string} o.capturas    folder for the screenshots
 */
export async function recorrerEnMac(t, { app: appDada, version, sha, nuevo, previo, previa, notas, conEnsayo = false, capturas, chip = "arm64", decir = console.log }) {
  {
    const raizTmp = mkdtempSync(join(tmpdir(), "finco-recorrido-"));
    const apps = join(raizTmp, "Aplicaciones");
    mkdirSync(apps); mkdirSync(capturas, { recursive: true });
    const app = appDada ? resolve(appDada) : join(apps, "finco.app");
    const res = join(app, "Contents/Resources");
    const prog = (n) => join(res, "programas", n);
    const nodoDelPaquete = join(res, "bin/node");
    const hijos = new Set();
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
        await etapa(`0 · el dmg de ${version} se instala en una carpeta vacía`, async () => {
          await instalarDmg(dmgComprobado(nuevo, version, chip).dmg, app, join(raizTmp, "montaje-0"));
          if (versionDelPaquete() !== version) falla("version-equivocada", `el dmg de ${version} trae ${versionDelPaquete()}`);
        });
      }
      A = await instalacion("hogar", { conGuardia: true });

      const abrir = async () => {
        const esLaPrimera = abiertas.length === 0;
        const inst = esLaPrimera ? A : await instalacion(`otra-${abiertas.length}`, { conGuardia: true });
        const hecha = await abrirParaElRecorrido(inst, { entrar: esLaPrimera });
        abiertas.push(hecha);
        return hecha;
      };
      await recorrerHogarNuevo(t, { abrir, conOcr: true, alPaso: (nombre) => { paso = nombre; decir(nombre); } });

      if (!appDada && conEnsayo) {
        for (const i of abiertas.splice(0)) await i.cerrarApp();
        // The previous version updates to the candidate and goes back with rows seeded in its own schema: one copy of that
        // rehearsal, the one the publication runs.
        await etapa(`2 · ${previa} se actualiza a ${version} y vuelve, con filas sembradas`, () => ensayar({ version, sha, nuevo, previo, previa, notas, chip, decir }));
      }
    } finally {
      for (const i of abiertas) { try { await i.cerrarApp(); } catch { /* already down */ } }
      for (const h of hijos) { try { h.kill("SIGTERM"); } catch { /* already exited */ } }
      for (const n of ["hogar", "vacia"]) spawnSync(prog("apagar"), [], { env: { ...process.env, FINCO_CARPETA: join(raizTmp, `uso-${n}`) }, stdio: "ignore" });
      await fotografiar(capturas, decir);
      rmSync(raizTmp, { recursive: true, force: true });
    }
  }
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { app: { type: "string" }, version: { type: "string" }, sha: { type: "string" }, nuevo: { type: "string" }, previo: { type: "string" }, previa: { type: "string" }, notas: { type: "string" }, "con-ensayo": { type: "boolean" }, capturas: { type: "string" }, chip: { type: "string" } }, strict: true });
  const RE_V = /^v\d+\.\d+(?:\.\d+)?$/;
  const ensayo = o["con-ensayo"] ? RE_V.test(o.previa ?? "") && /^[0-9a-f]{40}$/.test(o.sha ?? "") && o.previo && o.notas : true;
  const completo = o.app || (RE_V.test(o.version ?? "") && o.nuevo && ensayo);
  if (!completo || !o.capturas) {
    console.error("uso: recorrido-mac --capturas <carpeta> (--app <finco.app> | --version vX.Y --nuevo <carpeta> [--con-ensayo --sha <commit> --previo <carpeta> --previa vA.B --notas <archivo>])");
    process.exit(2);
  }
  test("recorrido en una Mac: el finco.app del dmg lleva un hogar nuevo de punta a punta", { timeout: 40 * 60 * 1000 },
    (t) => recorrerEnMac(t, { ...o, conEnsayo: o["con-ensayo"] ?? false, capturas: resolve(o.capturas), chip: o.chip ?? "arm64" }));
}
