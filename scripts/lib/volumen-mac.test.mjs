// The volume on a real Mac: a real encrypted sparse bundle made with `diskutil image`, attached with `hdiutil attach` and ejected, the chip
// replaced by a stand-in that keeps the passphrase behind a file (no touch is asked here; the chip is measured by hand in
// ops/dev/volumen-aceptacion.mjs). Intent: FINC-71 part volumen-cifrado, (3), (4) and (6). Skipped off macOS. The household
// is invented and lives in a temporary folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES, dirRetenida, hogarCerrado, raizHogar, rutaHogar } from "./hogar-unidad.mjs";
import { abrirVolumen, activarVolumen, cerrarVolumen, crearVolumen } from "./volumen-hogar.mjs";
import { estaMontado, imagenEnPunto, rutasDelVolumen } from "./volumen-estado.mjs";
import { codigoNuevo, codigoParaMostrar } from "./volumen-codigo.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { hogarContador } from "../../tests/herramientas/hogar-contador.mjs";
import { tomarHogar } from "./hogar-copia.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./datos-importar.mjs";

const enMac = process.platform === "darwin" && spawnSync("diskutil", ["image"], { encoding: "utf8" }).stderr !== undefined && !spawnSync("diskutil", ["image"]).error;
const ID = "11111111-2222-4333-8444-555555555555";
const CODIGO = codigoNuevo(() => Buffer.alloc(20, 0x5a));

/** The chip stand-in: keeps the secret in the wrapped file, refuses a non-interactive call like the real helper does. */
const secrets = new Map();
const chip = {
  bin: "llave-falsa",
  ejecutar: (bin, args, { entrada }) => {
    const [orden, blob, envuelto] = args;
    const ok = (salida = "") => ({ estado: 0, salida: Buffer.from(salida), errores: "" });
    if (orden === "crear") { writeFileSync(blob, "BLOB", { mode: 0o600 }); return ok(); }
    if (orden === "envolver") { secrets.set(blob, Buffer.from(entrada)); writeFileSync(envuelto, "opaque", { mode: 0o600 }); return ok(); }
    if (args.includes("--sin-interaccion")) return { estado: 10, salida: Buffer.alloc(0), errores: '{"error":"interaccion-no-permitida"}' };
    return ok(secrets.get(blob));
  },
};

let raiz;
before(() => { if (enMac) raiz = mkdtempSync(join(tmpdir(), "volumen-mac-")); });
after(() => {
  if (!raiz) return;
  if (estaMontado(raiz)) cerrarVolumen({ raiz });
  assert.equal(estaMontado(raiz), false, "never remove a mounted tree");
  rmSync(raiz, { recursive: true, force: true });
});

test("a real encrypted volume opens at an empty mount point, holds the household, closes, and is empty again", { skip: !enMac, timeout: 120000 }, () => {
  crearVolumen({ raiz, tamano: "64m", mostrarCodigo: () => {}, pedirCodigo: () => codigoParaMostrar(CODIGO), azar: () => Buffer.alloc(20, 0x5a), opcionesLlave: chip });
  const r = rutasDelVolumen(raiz);
  assert.equal(readFileSync(join(r.imagen, "token")).subarray(0, 8).toString(), "encrcdsa", "the bands are encrypted");
  activarVolumen(raiz);
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  assert.equal(hogarCerrado(raiz), true, "an active volume that is not mounted is the closed household");
  assert.throws(() => raizHogar(raiz), { codigo: "hogar-cerrado" });

  assert.throws(() => abrirVolumen({ raiz, sinInteraccion: true, opcionesLlave: chip }), { codigo: "llave-sin-interaccion" });
  assert.equal(estaMontado(raiz), false);

  abrirVolumen({ raiz, opcionesLlave: chip });
  assert.equal(estaMontado(raiz), true);
  assert.match(spawnSync("mount", { encoding: "utf8" }).stdout.split("\n").find((l) => l.includes(r.punto)) ?? "", /nobrowse/, "not browsable");
  for (const c of ["data", "config", "output"]) mkdirSync(join(r.punto, ID, c), { recursive: true });
  mkdirSync(join(r.punto, "_retenido", "restauracion"), { recursive: true });
  assert.equal(hogarCerrado(raiz), false);
  assert.equal(raizHogar(raiz), join(r.punto, ID));
  assert.equal(dirRetenida(join(r.punto, ID, "data"), "restauracion"), join(r.punto, "_retenido"));
  writeFileSync(join(r.punto, ID, "data", "nota.txt"), "hogar inventado");
  // Only retained household data is installation-wide; losing the pointer must not select an unencrypted household.
  const dentro = join(r.punto, "_retenido");
  assert.equal(rutaHogar("data/./asesor/bitacora.jsonl", raiz), join(dentro, "asesor", "bitacora.jsonl"));
  assert.equal(rutaHogar("data/Restauracion/p1", raiz), join(dentro, "restauracion", "p1"));
  assert.equal(rutaHogar("data/invocaciones-escritura.log", raiz), join(dentro, "invocaciones-escritura.log"));
  assert.equal(rutaHogar("config/asesor/clave", raiz), join(r.punto, ID, "config", "asesor", "clave"), "config/asesor is the household's, not the retained asesor");
  rmSync(join(raiz, ARCHIVO_PUNTERO));
  assert.throws(() => raizHogar(raiz), { codigo: "hogar-incompleto" });
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  assert.equal(abrirVolumen({ raiz, opcionesLlave: chip }).yaAbierto, true);

  const sosten = spawn("sleep", ["30"], { cwd: join(r.punto, ID, "data"), stdio: "ignore" });
  try {
    assert.throws(() => cerrarVolumen({ raiz, esperaMs: 0 }), (e) => e.codigo === "volumen-ocupado" && /sleep/.test(e.message));
    assert.equal(estaMontado(raiz), true, "a holder keeps the volume open: nothing is forced");
  } finally { sosten.kill(); }
  spawnSync("sleep", ["1"]);
  cerrarVolumen({ raiz });
  assert.equal(estaMontado(raiz), false);
  assert.deepEqual(readdirSync(r.punto), [], "the mount point is empty again");
  assert.equal(spawnSync("hdiutil", ["info"], { encoding: "utf8" }).stdout.includes(r.imagen), false, "the image is detached, not only unmounted");

  abrirVolumen({ raiz, opcionesLlave: chip });
  assert.equal(readFileSync(join(r.punto, ID, "data", "nota.txt"), "utf8"), "hogar inventado", "what was written survives a close and an open");
  cerrarVolumen({ raiz });
});

test("a mount point with a file in it is refused on the real filesystem and the file is not hidden", { skip: !enMac }, () => {
  const punto = join(raiz, "otro-punto");
  mkdirSync(punto);
  writeFileSync(join(punto, "en-claro.txt"), "x");
  assert.throws(() => abrirVolumen({ raiz, punto, opcionesLlave: chip }), (e) => e.codigo === "volumen-punto-ocupado" && e.message.includes("en-claro.txt"));
  assert.equal(existsSync(join(punto, "en-claro.txt")), true);
});

test("a disk that is not this installation's image at the mount point is foreign: neither used nor ejected", { skip: !enMac, timeout: 120000 }, () => {
  // Intent: FINC-123 «identidad-de-imagen»: a different st_dev proves a disk is mounted, not whose it is.
  const r = rutasDelVolumen(raiz);
  const ajeno = join(raiz, "ajeno.dmg");
  assert.equal(spawnSync("hdiutil", ["create", "-size", "8m", "-fs", "APFS", "-volname", "AJENO", ajeno], { encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("hdiutil", ["attach", "-nobrowse", "-mountpoint", r.punto, ajeno], { encoding: "utf8" }).status, 0);
  try {
    assert.equal(estaMontado(raiz), true);
    assert.equal(imagenEnPunto(raiz), "ajena");
    assert.throws(() => cerrarVolumen({ raiz }), (e) => /volumen/.test(e.codigo ?? ""));
    assert.equal(estaMontado(raiz), true, "a foreign disk is left mounted");
  } finally { spawnSync("hdiutil", ["detach", r.punto, "-force"]); }
  assert.equal(estaMontado(raiz), false);
});

test("an import over a household in use saves the .zip of what it replaces inside the volume, never next to the installation", { skip: !enMac, timeout: 180000 }, async () => {
  // Intent: FINC-212 threat model: `antes-de-importar/` held a full household .zip outside the encrypted volume.
  const candados = mkdtempSync(join(tmpdir(), "volumen-candados-"));
  process.env.FC_CANDADOS_RAIZ = candados;
  // The import asks for 64 MiB of room on the disk it writes to, so this volume is larger than the shared one.
  const raiz = mkdtempSync(join(tmpdir(), "volumen-importar-"));
  const r = rutasDelVolumen(raiz);
  const ledger = (casa) => { mkdirSync(join(casa, "data"), { recursive: true }); const db = openLedger(join(casa, LIBRO)); migrate(db, MIGRACIONES_DEL_CODIGO); db.close(); };
  try {
    const origen = mkdtempSync(join(tmpdir(), "volumen-origen-"));
    ledger(origen);
    writeFileSync(join(origen, "data", "presupuesto.json"), '{"de":"origen"}');
    const zip = join(origen, "origen.zip");
    await exportarDatos({ raiz: origen, destino: zip, ahora: new Date("2026-12-15T18:00:00Z") });

    crearVolumen({ raiz, tamano: "256m", mostrarCodigo: () => {}, pedirCodigo: () => codigoParaMostrar(CODIGO), azar: () => Buffer.alloc(20, 0x5a), opcionesLlave: chip });
    activarVolumen(raiz);
    writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
    abrirVolumen({ raiz, opcionesLlave: chip });
    for (const c of ["data", "config", "output"]) mkdirSync(join(r.punto, ID, c), { recursive: true });
    const casa = raizHogar(raiz);
    ledger(casa);
    writeFileSync(join(casa, "data", "presupuesto.json"), '{"de":"vivo"}');
    await importarDatos({ origen: zip, raiz, ahora: new Date("2026-12-15T18:00:00Z"), comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz }).sello });

    assert.equal(existsSync(join(raiz, "antes-de-importar")), false, "nothing is saved in the clear next to the installation");
    assert.deepEqual(readdirSync(raiz).filter((f) => f.startsWith(".finco-")), [], "no scratch folder outside the volume");
    assert.equal(readdirSync(join(r.punto, "antes-de-importar")).filter((f) => f.endsWith(".zip")).length, 1, "the saved .zip is inside the volume");
    assert.equal(readFileSync(join(raizHogar(raiz), "data", "presupuesto.json"), "utf8"), '{"de":"origen"}');
    rmSync(origen, { recursive: true, force: true });
  } finally {
    delete process.env.FC_CANDADOS_RAIZ;
    rmSync(candados, { recursive: true, force: true });
    if (estaMontado(raiz)) cerrarVolumen({ raiz });
    assert.equal(estaMontado(raiz), false, "never remove a mounted tree");
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("the household lock covers the restore points where they live once the volume is active: inside the volume", { skip: !enMac, timeout: 120000 }, () => {
  // Intent: FINC-71 part volumen-cifrado, (4): dirRetenidaDeInstalacion is the one place that says where a retained entry is.
  const candados = mkdtempSync(join(tmpdir(), "volumen-candados-"));
  process.env.FC_CANDADOS_RAIZ = candados;
  const r = rutasDelVolumen(raiz);
  try {
    abrirVolumen({ raiz, opcionesLlave: chip });
    const { candado, desarmar } = tomarHogar([raiz], "prueba.volumen");
    try {
      const otro = (ruta) => tomarCandados([ruta], { acto: "otro" }, [], { sinVerificarHogar: true });
      assert.throws(() => otro(join(r.punto, "_retenido", "restauracion")), { codigo: "escritura-en-curso" }, "the restore points in the volume are locked");
      const libre = otro(join(raiz, "data", "restauracion"));
      libre.liberar?.();
    } finally { desarmar(); candado.liberar?.(); }
  } finally {
    delete process.env.FC_CANDADOS_RAIZ;
    rmSync(candados, { recursive: true, force: true });
    if (estaMontado(raiz)) cerrarVolumen({ raiz });
  }
});

test("the accountant's package builds its working copy of the ledger inside the volume, not in the system's temporary folder", { skip: !enMac, timeout: 120000 }, () => {
  // Intent: FINC-71 part volumen-cifrado, (4): no copy of the ledger in clear while the household lives in the volume (review FINC-210).
  const candados = mkdtempSync(join(tmpdir(), "volumen-candados-"));
  const destino = mkdtempSync(join(tmpdir(), "volumen-contador-"));
  process.env.FC_CANDADOS_RAIZ = candados;
  const r = rutasDelVolumen(raiz);
  try {
    abrirVolumen({ raiz, opcionesLlave: chip });
    hogarContador({ en: raizHogar(raiz) });
    // A child process, as the window runs it: a finished process holds nothing open in the volume.
    const guion = `import { armarPaqueteContador } from ${JSON.stringify(new URL("./paquete-contador-disco.mjs", import.meta.url).href)};
      armarPaqueteContador({ raiz: process.argv[1], destino: process.argv[2], anio: "2025", persona: "Ana", autorizada: null, sincroniza: () => null, antesDeRelear: (zip) => console.log(zip) });`;
    const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", guion, raiz, join(destino, "finco-contador-2025.zip")], { encoding: "utf8", env: process.env });
    assert.equal(hijo.status, 0, hijo.stderr);
    const trabajo = hijo.stdout.trim();
    assert.ok(trabajo?.startsWith(realpathSync(r.punto) + "/finco-contador-"), `the working folder is in the volume, was ${trabajo}`);
    assert.deepEqual(readdirSync(r.punto).filter((f) => f.startsWith("finco-contador-")), [], "and it is gone afterwards");
  } finally {
    delete process.env.FC_CANDADOS_RAIZ;
    rmSync(candados, { recursive: true, force: true });
    rmSync(destino, { recursive: true, force: true });
    if (estaMontado(raiz)) cerrarVolumen({ raiz });
  }
});
