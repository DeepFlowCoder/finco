// The encrypted household volume. Intent: FINC-71 part volumen-cifrado: (2) the recovery code is the passphrase, shown once
// and typed back before anything is made, never stored in clear; (3) open with a touch, refuse a mount point that is not an
// empty folder and say what is there, close by stopping finco's own processes and then detaching, never forcing; (6) the
// volume is made with `diskutil image` and attached with `hdiutil attach` (no auto-open). The chip and `diskutil` are stand-ins that record their calls; the real
// ones are measured on the Mac (ops/dev/volumen-aceptacion.mjs, volumen-mac.test.mjs). Every household here is invented.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { abrirSiHaceFalta, abrirVolumen, activarVolumen, cerrarVolumen, crearVolumen, recuperarVolumen } from "./volumen-hogar.mjs";
import { leerEstadoVolumen, rutasDelVolumen } from "./volumen-estado.mjs";
import { codigoNuevo, codigoParaMostrar } from "./volumen-codigo.mjs";

const AZAR = () => Buffer.from("0123456789abcdefghij");
const CODIGO = codigoNuevo(AZAR); // 20 fixed bytes, so the typed-back code in each test is known
let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-")); });
after(() => rmSync(base, { recursive: true, force: true }));

/** The chip, as far as these tests need it: it keeps a secret behind a blob file, and refuses the way the real helper names its refusals. */
function chipFalso() {
  const llamadas = [], wrapped = new Map();
  const ejecutar = (bin, args, { entrada }) => {
    llamadas.push({ args, entrada: entrada?.toString() });
    const [orden, blob, envuelto] = args;
    if (orden === "crear") { writeFileSync(blob, "BLOB", { mode: 0o600 }); return { estado: 0, salida: Buffer.alloc(0), errores: "" }; }
    if (orden === "envolver") { const handle = `wrapped-${wrapped.size}`; wrapped.set(handle, Buffer.from(entrada)); writeFileSync(envuelto, handle, { mode: 0o600 }); return { estado: 0, salida: Buffer.alloc(0), errores: "" }; }
    const falla = (error) => ({ estado: 10, salida: Buffer.alloc(0), errores: JSON.stringify({ ok: false, error }) + "\n" });
    if (args.includes("--sin-interaccion")) return falla("interaccion-no-permitida");
    if (readFileSync(blob, "utf8") === "INVALIDA") return falla("llave-no-abre");
    return { estado: 0, salida: Buffer.from(wrapped.get(readFileSync(envuelto, "utf8"))), errores: "" };
  };
  return { llamadas, opcionesLlave: { bin: "llave-falsa", ejecutar } };
}

/** `diskutil`, as far as these tests need it: it remembers the passphrase an image was made with and which mount points are attached. */
function diskutilFalso() {
  const llamadas = [], montados = new Set();
  let clave = null;
  const ejecutar = (programa, args, { entrada } = {}) => {
    llamadas.push({ programa, args, entrada: entrada?.toString() });
    if (args.includes("create")) { clave = entrada.toString(); mkdirSync(args.at(-1)); return { estado: 0, salida: "", errores: "" }; }
    if (args.includes("attach")) {
      if (entrada.toString() !== clave) return { estado: 0, salida: "", errores: "Error: Incorrect passphrase" };
      montados.add(args[args.indexOf("-mountpoint") + 1]);
      return { estado: 0, salida: "<plist/>", errores: "" };
    }
    if (args[0] === "eject") { montados.delete(args[1]); return { estado: 0, salida: "", errores: "" }; }
    return { estado: 1, salida: "", errores: "orden desconocida" };
  };
  return { llamadas, montados, ejecutar, montado: (raiz, punto) => montados.has(punto), identidad: (raiz, punto) => (montados.has(punto) ? "propia" : "ninguna") };
}

const instalacion = () => mkdtempSync(join(base, "inst-"));
const tecleando = (...respuestas) => () => respuestas.shift();

test("the code is shown once, typed back, and only then is anything created; the volume is an encrypted sparse bundle made by diskutil image with the code on stdin", () => {
  const raiz = instalacion(), chip = chipFalso(), disco = diskutilFalso();
  const mostrado = [];
  crearVolumen({ raiz, mostrarCodigo: (t) => mostrado.push(t), pedirCodigo: tecleando(codigoParaMostrar(CODIGO).toLowerCase()), ejecutar: disco.ejecutar, azar: AZAR, ...chip });
  assert.deepEqual(mostrado, [codigoParaMostrar(CODIGO)]);
  const crear = disco.llamadas.find((l) => l.args.includes("create"));
  assert.deepEqual(crear.args.slice(0, 7), ["image", "--stdinpassphrase", "create", "blank", "--encrypt", "--format", "UDSB"]);
  assert.equal(crear.entrada, CODIGO);
  assert.ok(!crear.args.some((a) => a.includes(CODIGO)), "the passphrase never rides in argv");
  assert.deepEqual(leerEstadoVolumen(raiz), { formato: 1, activo: false });
});

test("the code is never written to the installation in clear, and the key files are 0600 in a 0700 folder", () => {
  const raiz = instalacion(), chip = chipFalso(), disco = diskutilFalso();
  crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando(CODIGO), ejecutar: disco.ejecutar, azar: AZAR, ...chip });
  const r = rutasDelVolumen(raiz);
  for (const file of readdirSync(r.dir, { recursive: true })) {
    const path = join(r.dir, file);
    if (statSync(path).isFile()) assert.equal(readFileSync(path).includes(CODIGO), false, "the installation never persists a clear passphrase");
  }
  for (const f of [r.blob, r.envuelto, r.estado]) assert.equal(statSync(f).mode & 0o777, 0o600, f);
  assert.equal(statSync(r.dir).mode & 0o777, 0o700);
  assert.deepEqual(chip.llamadas.map((l) => l.args[0]), ["crear", "envolver"]);
  assert.equal(chip.llamadas[1].args.at(-1), "finco-hogar-v1");
});

test("a code typed back wrong three times creates nothing at all", () => {
  const raiz = instalacion(), chip = chipFalso(), disco = diskutilFalso();
  assert.throws(() => crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando("0000", "11", "x"), ejecutar: disco.ejecutar, azar: AZAR, ...chip }), { codigo: "volumen-codigo-distinto" });
  assert.equal(existsSync(join(raiz, "volumen")), false);
  assert.deepEqual(disco.llamadas, []);
  assert.deepEqual(chip.llamadas, []);
});

test("a failure after the code was confirmed removes what was made, so there is never a volume whose code nobody saw", () => {
  const raiz = instalacion(), disco = diskutilFalso();
  const chip = chipFalso();
  const roto = { ...chip.opcionesLlave, ejecutar: () => ({ estado: 5, salida: Buffer.alloc(0), errores: '{"error":"secure-enclave-no-disponible"}' }) };
  assert.throws(() => crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando(CODIGO), ejecutar: disco.ejecutar, azar: AZAR, opcionesLlave: roto }), { codigo: "llave-sin-chip" });
  assert.equal(existsSync(join(raiz, "volumen")), false);
});

test("a volume is not created over another", () => {
  const raiz = instalacion(), chip = chipFalso(), disco = diskutilFalso();
  crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando(CODIGO), ejecutar: disco.ejecutar, azar: AZAR, ...chip });
  assert.throws(() => crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando(CODIGO), ejecutar: disco.ejecutar, azar: AZAR, ...chip }), { codigo: "volumen-ya-existe" });
});

/** Opens the volume at `punto`; the stand-in disk records whether anything was attached there. */
function abrirEn(punto) {
  const { raiz, chip, disco } = conVolumen();
  const abrir = () => abrirVolumen({ raiz, punto, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip });
  return { abrir, disco, chip };
}

test("the mount point must be an empty folder: a file, a link and a folder with entries are refused and named; an empty or missing one mounts", () => {
  const dir = instalacion();
  const punto = join(dir, "hogares");
  const faltante = abrirEn(punto);
  faltante.abrir(); // missing: created, then mounted
  assert.equal(statSync(punto).mode & 0o777, 0o700);
  assert.equal(faltante.disco.montados.has(punto), true);
  const vacio = abrirEn(join(dir, "vacio"));
  mkdirSync(join(dir, "vacio"));
  vacio.abrir();
  assert.equal(vacio.disco.montados.has(join(dir, "vacio")), true);
  writeFileSync(join(punto, "ledger.sqlite"), "x");
  mkdirSync(join(punto, "11111111-2222-4333-8444-555555555555"));
  const ocupado = abrirEn(punto);
  assert.throws(() => ocupado.abrir(), (e) => e.codigo === "volumen-punto-ocupado" && /2 entradas/.test(e.message) && e.message.includes("ledger.sqlite"));
  assert.deepEqual(ocupado.chip.llamadas, [], "refused before the touch");
  assert.equal(ocupado.disco.montados.size, 0);
  const archivo = join(dir, "archivo"), enlace = join(dir, "enlace");
  writeFileSync(archivo, "x");
  symlinkSync(punto, enlace);
  assert.throws(() => abrirEn(archivo).abrir(), { codigo: "volumen-punto-ocupado" });
  assert.throws(() => abrirEn(enlace).abrir(), { codigo: "volumen-punto-ocupado" });
});

test("a long list of entries names the first five and counts the rest", () => {
  const punto = join(instalacion(), "hogares");
  mkdirSync(punto);
  for (let i = 0; i < 8; i++) writeFileSync(join(punto, `f${i}`), "x");
  assert.throws(() => abrirEn(punto).abrir(), (e) => /8 entradas/.test(e.message) && /3 más/.test(e.message));
});

/** An installation with a created volume and a fake disk, ready to open. */
function conVolumen() {
  const raiz = instalacion(), chip = chipFalso(), disco = diskutilFalso();
  crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: tecleando(CODIGO), ejecutar: disco.ejecutar, azar: AZAR, ...chip });
  disco.llamadas.length = 0;
  chip.llamadas.length = 0;
  return { raiz, chip, disco };
}

test("opening unwraps with a touch and attaches the image with the passphrase on stdin, not browsable, at the mount point", () => {
  const { raiz, chip, disco } = conVolumen();
  const r = abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip });
  assert.deepEqual(r, { yaAbierto: false });
  const attach = disco.llamadas[0];
  assert.deepEqual(attach.args, ["attach", "-plist", "-stdinpass", "-noautoopen", "-nobrowse", "-mountpoint", rutasDelVolumen(raiz).punto, rutasDelVolumen(raiz).imagen]);
  assert.equal(attach.entrada, CODIGO);
  assert.ok(!chip.llamadas[0].args.includes("--sin-interaccion"));
  assert.equal(abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }).yaAbierto, true);
});

test("a non-interactive open is refused at once, asks for no touch and mounts nothing", () => {
  const { raiz, chip, disco } = conVolumen();
  assert.throws(() => abrirVolumen({ raiz, sinInteraccion: true, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), { codigo: "llave-sin-interaccion" });
  assert.ok(chip.llamadas[0].args.includes("--sin-interaccion"));
  assert.deepEqual(disco.llamadas, []);
});

test("a mount point with something in it is refused before any touch and the file is left alone", () => {
  const { raiz, chip, disco } = conVolumen();
  const punto = rutasDelVolumen(raiz).punto;
  mkdirSync(punto);
  writeFileSync(join(punto, "ledger.sqlite"), "en claro");
  assert.throws(() => abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), (e) => e.codigo === "volumen-punto-ocupado" && e.message.includes("ledger.sqlite"));
  assert.deepEqual(chip.llamadas, []);
  assert.deepEqual(disco.llamadas, []);
  assert.equal(readFileSync(join(punto, "ledger.sqlite"), "utf8"), "en claro");
});

test("a chip key that no longer opens (a fingerprint changed) says to use the code, and opening with it wraps a new chip key", () => {
  const { raiz, chip, disco } = conVolumen();
  const r = rutasDelVolumen(raiz);
  writeFileSync(r.blob, "INVALIDA");
  assert.throws(() => abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), (e) => e.codigo === "llave-invalida" && /código de recuperación/.test(e.message));
  recuperarVolumen({ raiz, pedirCodigo: () => codigoParaMostrar(CODIGO), ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip });
  assert.equal(readFileSync(r.blob, "utf8"), "BLOB");
  assert.equal(disco.montados.has(r.punto), true);
  cerrarVolumen({ raiz, ...disco, tenedores: () => [] });
  assert.deepEqual(abrirVolumen({ raiz, ...disco, ...chip }), { yaAbierto: false });
  assert.deepEqual(readdirSync(r.dir).sort(), ["codigo.envuelto", "estado.json", "hogar.sparsebundle", "llave.blob"]);
});

test("recovery with a wrong code, or one of the wrong shape, changes neither key file", () => {
  const { raiz, chip, disco } = conVolumen();
  const r = rutasDelVolumen(raiz);
  writeFileSync(r.blob, "INVALIDA");
  const mala = codigoNuevo(() => Buffer.from("jihgfedcba9876543210"));
  assert.throws(() => recuperarVolumen({ raiz, pedirCodigo: () => mala, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), { codigo: "volumen-codigo-incorrecto" });
  assert.throws(() => recuperarVolumen({ raiz, pedirCodigo: () => "1234", ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), { codigo: "volumen-codigo-invalido" });
  assert.equal(readFileSync(r.blob, "utf8"), "INVALIDA");
  assert.deepEqual(chip.llamadas, []);
});

test("activating the volume flips the switch that routes the household into it", () => {
  const { raiz } = conVolumen();
  assert.equal(leerEstadoVolumen(raiz).activo, false);
  activarVolumen(raiz);
  assert.deepEqual(leerEstadoVolumen(raiz), { formato: 1, activo: true });
  assert.throws(() => activarVolumen(instalacion()), { codigo: "volumen-no-configurado" });
});

// ---- close -------------------------------------------------------------------------------------------------------

const FINCO = (raiz) => ({ executable: "/opt/node/bin/node", comando: `/opt/node/bin/node ${raiz}/scripts/onboarding-formulario.mjs --app`, cwd: raiz });

test("closing stops finco's own processes, waits for them, then ejects; it never forces", () => {
  const { raiz, disco } = conVolumen();
  const punto = rutasDelVolumen(raiz).punto;
  disco.montados.add(punto);
  let vivos = [{ pid: 4001, comando: "node" }, { pid: 4002, comando: "node" }];
  const terminados = [];
  const r = cerrarVolumen({
    raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, esperar: () => {},
    tenedores: () => vivos, leerProceso: () => FINCO(raiz),
    terminar: (pid) => { terminados.push(pid); vivos = vivos.filter((t) => t.pid !== pid); },
  });
  assert.deepEqual(terminados, [4001, 4002]);
  assert.deepEqual(r, { yaCerrado: false });
  assert.deepEqual(disco.llamadas.map((l) => l.args), [["eject", punto]]);
  assert.equal(disco.montados.has(punto), false);
});

test("a program that is not finco's and holds the volume stops the close, is named, and nothing is ejected or forced", () => {
  const { raiz, disco } = conVolumen();
  disco.montados.add(rutasDelVolumen(raiz).punto);
  assert.throws(() => cerrarVolumen({
    raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, esperar: () => {},
    tenedores: () => [{ pid: 4100, comando: "Preview" }], leerProceso: () => ({ comando: "/Applications/Preview.app/Contents/MacOS/Preview", cwd: "/" }), terminar: () => assert.fail("a foreign program is never signalled"),
  }), (e) => e.codigo === "volumen-ocupado" && /Preview/.test(e.message) && /No fuerzo/.test(e.message));
  assert.deepEqual(disco.llamadas, []);
});

test("a finco process that does not end within the wait keeps the volume open", () => {
  const { raiz, disco } = conVolumen();
  disco.montados.add(rutasDelVolumen(raiz).punto);
  assert.throws(() => cerrarVolumen({
    raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, esperar: () => {}, esperaMs: 1000,
    tenedores: () => [{ pid: 4200, comando: "node" }], leerProceso: () => FINCO(raiz), terminar: () => {},
  }), { codigo: "volumen-ocupado" });
  assert.deepEqual(disco.llamadas, []);
});

test("an eject that diskutil refuses is retried, then reported with who refused; closing a closed volume is a no-op", () => {
  const { raiz } = conVolumen();
  const punto = rutasDelVolumen(raiz).punto;
  const llamadas = [];
  const ejecutar = (p, args) => { llamadas.push(args); return { estado: 1, salida: "", errores: "Unmount was dissented by PID 77 (/bin/zsh)" }; };
  assert.throws(() => cerrarVolumen({ raiz, ejecutar, montado: () => true, identidad: () => "propia", esperar: () => {}, tenedores: () => [], leerProceso: FINCO }), (e) => e.codigo === "volumen-ocupado" && /zsh/.test(e.message));
  assert.equal(llamadas.length, 3);
  assert.ok(llamadas.every((a) => a.join(" ") === `eject ${punto}`), "never `force`");
  assert.deepEqual(cerrarVolumen({ raiz, ejecutar, montado: () => false, identidad: () => "ninguna" }), { yaCerrado: true });
});

/** Closes a volume held by one process and says whether close stopped it: stopping means finco judged it its own. */
function cierreDetiene({ comando, cwd }) {
  const { raiz, disco } = conVolumen();
  disco.montados.add(rutasDelVolumen(raiz).punto);
  let vivos = [{ pid: 4300, comando: "node" }], detenido = false;
  try {
    cerrarVolumen({
      raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, esperar: () => {}, esperaMs: 0,
      tenedores: () => vivos, leerProceso: () => ({ executable: "/x/node", comando: comando.replaceAll("RAIZ", raiz), cwd: cwd.replaceAll("RAIZ", raiz) }),
      terminar: () => { detenido = true; vivos = []; },
    });
  } catch (e) { assert.equal(e.codigo, "volumen-ocupado"); }
  return detenido;
}

test("close stops a process when node runs one of this installation's scripts, by absolute path or from its folder, and no other", () => {
  assert.equal(cierreDetiene({ comando: "/x/node RAIZ/scripts/cfo.mjs correr", cwd: "/" }), true);
  assert.equal(cierreDetiene({ comando: "/x/node scripts/onboarding-formulario.mjs --app", cwd: "RAIZ" }), true);
  assert.equal(cierreDetiene({ comando: "/x/node scripts/onboarding-formulario.mjs --app", cwd: "/srv/otro" }), false);
  assert.equal(cierreDetiene({ comando: "/usr/bin/python3 server.py", cwd: "RAIZ" }), false);
  // Intent: FINC-123 «titular-del-proceso»: the installation's path inside another program's arguments is not finco.
  assert.equal(cierreDetiene({ comando: "/usr/bin/vim RAIZ/scripts/cfo.mjs", cwd: "/" }), false);
  assert.equal(cierreDetiene({ comando: "/usr/bin/grep node RAIZ/scripts/cfo.mjs", cwd: "/" }), false);
  assert.equal(cierreDetiene({ comando: "/x/node --no-warnings RAIZ/scripts/cfo.mjs correr", cwd: "/" }), true);
});

test("another disk at the mount point is never opened, recovered into or ejected as the household's", () => {
  // Intent: FINC-123 «identidad-de-imagen»: a different device number proves a disk, not which disk.
  const { raiz, disco, chip } = conVolumen();
  disco.montados.add(rutasDelVolumen(raiz).punto);
  const ajena = () => "ajena";
  assert.throws(() => abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: ajena, ...chip }), { codigo: "volumen-punto-ajeno" });
  assert.throws(() => cerrarVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: ajena, esperar: () => {} }), { codigo: "volumen-punto-ajeno" });
  assert.throws(() => recuperarVolumen({ raiz, ...disco, ...chip, identidad: ajena, pedirCodigo: () => assert.fail("no recovery prompt") }), { codigo: "volumen-punto-ajeno" });
  assert.equal(disco.llamadas.some(({ args }) => args[0] === "eject"), false, "a foreign disk is never ejected");
});

test("a file that lands in the mount point while the touch is pending stops the mount", () => {
  // Intent: FINC-123 «punto-despues-del-toque»: the folder is checked again when the volume is about to mount.
  const { raiz, disco, chip } = conVolumen();
  const llave = { ...chip, opcionesLlave: { ...chip.opcionesLlave, ejecutar: (bin, args, o) => { writeFileSync(join(rutasDelVolumen(raiz).punto, "llegó-durante-el-toque"), "x"); return chip.opcionesLlave.ejecutar(bin, args, o); } } };
  assert.throws(() => abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...llave }), (e) => e.codigo === "volumen-punto-ocupado" && e.message.includes("llegó-durante-el-toque"));
  assert.equal(disco.montados.size, 0);
});

test("a window opened while a close holds the lock waits for the eject and then asks for the touch, instead of trusting the mount that is going", async () => {
  const { raiz, chip, disco } = conVolumen();
  activarVolumen(raiz);
  const marca = join(raiz, "montado");
  writeFileSync(marca, "");
  // Under `node --test` each process gets its own lock folder; the closer is another process and must share this one.
  const raizAntes = process.env.FC_CANDADOS_RAIZ;
  process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(base, "candados-"));
  const montado = (_r, punto) => existsSync(marca) || disco.montados.has(punto);
  const identidad = (r, punto) => (montado(r, punto) ? "propia" : "ninguna");
  // The closer: takes the same lock, "ejects" (removes the mark) after a pause, releases.
  const cierre = spawn(process.execPath, ["--input-type=module", "-e", `
    import { conCerrojo } from ${JSON.stringify(new URL("./volumen-estado.mjs", import.meta.url).href)};
    import { rmSync } from "node:fs";
    conCerrojo(${JSON.stringify(raiz)}, "operacion", () => {
      console.log("held");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
      rmSync(${JSON.stringify(marca)});
    });`], { stdio: ["ignore", "pipe", "inherit"] });
  const [linea] = await once(cierre.stdout, "data");
  assert.equal(String(linea).trim(), "held");
  let r;
  try { r = abrirSiHaceFalta({ raiz, ejecutar: disco.ejecutar, montado, identidad, ...chip }); }
  finally { if (raizAntes === undefined) delete process.env.FC_CANDADOS_RAIZ; else process.env.FC_CANDADOS_RAIZ = raizAntes; }
  assert.deepEqual(r, { yaAbierto: false });
  assert.deepEqual(chip.llamadas.map((l) => l.args[0]), ["desenvolver"], "the touch was asked for");
  assert.equal(disco.montados.has(rutasDelVolumen(raiz).punto), true);
  await once(cierre, "exit");
});

test("the launcher's open does nothing when the volume does not own the household yet, and does not touch the chip", () => {
  const { raiz, chip, disco } = conVolumen();
  assert.deepEqual(abrirSiHaceFalta({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip }), { sinVolumen: true });
  assert.deepEqual(chip.llamadas, []);
  assert.deepEqual(abrirSiHaceFalta({ raiz: instalacion(), ...chip }), { sinVolumen: true });
});
