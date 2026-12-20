// arranque-vacio.test — finco arranca en una Mac SIN libro (FIC-149, parte arranque-vacio).
//
// Pedido del capitán: «quiero compartir la herramienta, pero sin mis datos». Una Mac nueva no tiene
// `data/base_datos/ledger.sqlite`; hoy `ops/app.sh abrir` salía con [sin-ledger]. Lo que se mide:
//   · `crear-libro` crea el libro vacío y migrado, anota su invocación y NO pisa uno existente;
//   · `libroSinMovimientos` distingue el libro recién creado de uno con movimientos;
//   · «Tu registro» da la bienvenida mientras no hay ninguna cosa, y la quita con la primera;
//   · `ops/app.sh abrir` en una copia sin libro lo crea y entra por «Tu registro»;
//   · the first import into that empty ledger takes one «sí»: `datos` says nothing of the person's is there to save.
//
// Todo es de descarte: el libro vive en un temporal y nada abre `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { abrirLedgerLectura, tablaExiste } from "./ledger.mjs";
import { libroSinMovimientos, destinoDeEntrada } from "./app-local/insumos.mjs";
import { paginaRegistro, sinNingunaCosa } from "./app-local/pantallas/registro.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";
import { sembrarLedger } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");
const crear = (d, ...extra) => spawnSync(process.execPath, ["scripts/crear-libro.mjs", ...extra], {
  cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(d, "registro.log") },
});

test("crear-libro: crea el libro vacío y migrado, y anota la invocación sin argumentos", () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const db = join(d, "base", "l.sqlite");
    const r = crear(d, "--db", db);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(db));
    const lec = abrirLedgerLectura(db);
    try {
      assert.ok(tablaExiste(lec, "transaccion"));
      assert.equal(lec.prepare("SELECT COUNT(*) AS n FROM transaccion").get().n, 0);
      const migraciones = readdirSync(join(RAIZ, "db", "migrations")).filter((f) => f.endsWith(".sql")).length;
      assert.equal(lec.prepare("SELECT COUNT(*) AS n FROM _migraciones").get().n, migraciones);
    } finally { lec.close(); }
    const fila = JSON.parse(readFileSync(join(d, "registro.log"), "utf8").trim().split("\n").at(-1));
    assert.equal(fila.comando, "crear-libro");
    assert.equal(fila.exit, 0);
    assert.equal(fila.escrito, true);
    assert.ok(!JSON.stringify(fila).includes(d), "el registro anotó una ruta");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("crear-libro: con un libro ya puesto se NIEGA y su huella no cambia", async () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const db = join(d, "l.sqlite");
    await sembrarLedger("grupos", db, { raiz: RAIZ });
    const antes = sha(db);
    const r = crear(d, "--db", db);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\[libro-existente\]/);
    assert.equal(sha(db), antes);
    const fila = JSON.parse(readFileSync(join(d, "registro.log"), "utf8").trim().split("\n").at(-1));
    assert.equal(fila.exit, 1);
    assert.equal(fila.escrito, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("crear-libro: una bandera que no conoce se rechaza nombrándola y no crea nada", () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const db = join(d, "l.sqlite");
    const r = crear(d, "--bd", db);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--bd/);
    assert.match(r.stderr, /--db/);
    assert.equal(existsSync(db), false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("libroSinMovimientos: ausente no, recién creado sí, con movimientos no", async () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const nuevo = join(d, "nuevo.sqlite");
    assert.equal(libroSinMovimientos(nuevo), false);
    assert.equal(crear(d, "--db", nuevo).status, 0);
    assert.equal(libroSinMovimientos(nuevo), true);
    const lleno = join(d, "lleno.sqlite");
    await sembrarLedger("grupos", lleno, { raiz: RAIZ });
    assert.equal(libroSinMovimientos(lleno), false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("destinoDeEntrada: libro recién creado ⇒ Tu registro; con movimientos ⇒ el tablero de siempre; ruta ajena ⇒ tablero", async () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const vacio = join(d, "vacio.sqlite");
    assert.equal(crear(d, "--db", vacio).status, 0);
    const lleno = join(d, "lleno.sqlite");
    await sembrarLedger("grupos", lleno, { raiz: RAIZ });
    assert.equal(destinoDeEntrada("/tablero", vacio), "/registro");
    assert.equal(destinoDeEntrada("/tablero", lleno), "/tablero", "un libro con movimientos sigue igual");
    assert.equal(destinoDeEntrada("/", lleno), "/");
    assert.equal(destinoDeEntrada("/registro#confirmar-un-dato", vacio), "/registro#confirmar-un-dato");
    assert.equal(destinoDeEntrada("/inventada", lleno), "/tablero");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("crear-libro: si falla con el libro ya armado, no deja libro ni restos y el siguiente intento sí funciona", () => {
  const d = mkdtempSync(join(tmpdir(), "crear-libro-"));
  try {
    const carpeta = join(d, "base");
    mkdirSync(carpeta);
    const db = join(carpeta, "l.sqlite");
    // El renombrado final falla cuando el libro temporal ya existe y está migrado: es el punto donde el crear-libro
    // anterior (que escribía directo al nombre final) dejaba un libro que nadie querría recrear.
    const falla = join(d, "falla-al-renombrar.mjs");
    writeFileSync(falla, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const real = fs.renameSync; fs.renameSync = (de, a) => { if (String(a).endsWith(".sqlite")) throw new Error("falla simulada al renombrar"); return real(de, a); }; syncBuiltinESMExports();\n`);
    const r = spawnSync(process.execPath, ["--import", falla, "scripts/crear-libro.mjs", "--db", db], {
      cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(d, "registro.log") },
    });
    assert.notEqual(r.status, 0, "debió fallar");
    assert.match(r.stderr, /falla simulada/);
    assert.deepEqual(readdirSync(carpeta), [], "quedó un libro o un resto");
    assert.equal(crear(d, "--db", db).status, 0, "el reintento quedó bloqueado");
    assert.equal(libroSinMovimientos(db), true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

const estadoVacio = () => ({ fichas: { prestamo: [], tarjeta: [], cuenta: [] }, retiradas: { tarjeta: [], prestamo: [] } });

test("Tu registro: sin ninguna cosa abre con el inicio guiado y las tres altas; con una, el inicio se va", () => {
  const vacio = paginaRegistro(estadoVacio());
  assert.match(vacio, /Tu tablero se arma con tres cosas/);
  for (const alta of ["+ Agregar cuenta", "+ Agregar tarjeta", "+ Agregar préstamo"]) assert.ok(vacio.includes(alta), alta);
  const con = estadoVacio();
  con.fichas.cuenta.push({ etiqueta: "cuenta-sintetica", campos: [], conteo: { total: 0 } });
  assert.equal(sinNingunaCosa(con), false);
  assert.ok(!paginaRegistro(con).includes("Tu tablero se arma con tres cosas"));
  const retirada = estadoVacio();
  retirada.retiradas.tarjeta.push("tarjeta-sintetica");
  assert.equal(sinNingunaCosa(retirada), false);
});

function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = createServer();
    s.unref();
    s.on("error", rechazar);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolver(port)); });
  });
}
function pedir(puerto, ruta, cabeceras = {}) {
  return new Promise((resolver, rechazar) => {
    const req = request({ host: "127.0.0.1", port: puerto, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => resolver({ codigo: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos).toString("utf8") }));
    });
    req.on("error", rechazar);
    req.end();
  });
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, ms = 20000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return true; await esperar(100); }
  return false;
}

// Abre la app con `ops/app.sh abrir` sobre un libro (ausente, o el que `sembrar` arma) y devuelve a dónde manda `/entrar`.
async function abrirYEntrar(sembrar, { libroEnLaRaiz = false } = {}) {
  const d = mkdtempSync(join(tmpdir(), "arranque-vacio-"));
  const puerto = await puertoLibre();
  const captura = join(d, "enlace.txt");
  const abridor = join(d, "abrir.sh");
  writeFileSync(abridor, `#!/bin/sh\necho "$1" > "${captura}"\n`);
  chmodSync(abridor, 0o755);
  const tmp = join(d, "tmp");
  mkdirSync(tmp);
  // El libro vive bajo el TMPDIR de la corrida: el confinamiento sólo abre libros del árbol o del temporal.
  // With `libroEnLaRaiz` the ledger sits where the household keeps it, so the importer's own judge can read it.
  const db = libroEnLaRaiz ? join(tmp, LIBRO) : join(tmp, "base", "l.sqlite");
  if (sembrar) { mkdirSync(dirname(db), { recursive: true }); await sembrar(db); }
  const entorno = {
    ...process.env, TMPDIR: tmp, PUERTO_APP: String(puerto), FC_ABRIR: abridor, FC_DB: db,
    FC_SESIONES: join(d, "sesiones.jsonl"), FC_LOCAL: join(d, "local.json"), FC_STORE: join(d, "recl.json"),
    FC_SESION: join(d, "ses.json"), FC_RAIZ: libroEnLaRaiz ? tmp : d, FC_BITACORA: join(d, "asesor"), FC_REGISTRO_ESCRITURA: join(d, "registro.log"),
    FC_CANDADOS_RAIZ: join(d, "candados"), FC_HOGAR_RAIZ: tmp,
  };
  const hijo = spawn("bash", ["ops/app.sh", "abrir"], { cwd: RAIZ, env: entorno });
  let huellaDespues = null;
  let terminal = "";
  hijo.stdout.on("data", (t) => { terminal += t; });
  hijo.stderr.on("data", (t) => { terminal += t; });
  try {
    assert.ok(await hasta(() => existsSync(captura)), `no abrió el navegador:\n${terminal}`);
    assert.ok(existsSync(db), "no hay libro");
    const url = new URL(readFileSync(captura, "utf8").trim());
    const entrar = await pedir(puerto, `${url.pathname}${url.search}`);
    const cookie = String(entrar.cabeceras["set-cookie"]).split(";")[0];
    const registro = await pedir(puerto, "/registro", { cookie });
    return { codigo: entrar.codigo, destino: entrar.cabeceras.location, registro, huella: () => huellaDespues };
  } finally {
    spawnSync("bash", ["ops/app.sh", "cerrar"], { cwd: RAIZ, env: entorno });
    huellaDespues = existsSync(db) ? sha(db) : null;
    hijo.kill("SIGKILL");
    rmSync(d, { recursive: true, force: true });
  }
}

test("ops/app.sh abrir sin libro: lo crea vacío y entra por «Tu registro» con el inicio guiado", async () => {
  const r = await abrirYEntrar(null);
  assert.equal(r.codigo, 303);
  assert.equal(r.destino, "/registro");
  assert.equal(r.registro.codigo, 200);
  assert.match(r.registro.cuerpo, /Tu tablero se arma con tres cosas/);
});

test("ops/app.sh abrir sobre un libro con movimientos: no lo toca y /entrar sigue llevando al tablero", async () => {
  let huella;
  const r = await abrirYEntrar(async (db) => { await sembrarLedger("grupos", db, { raiz: RAIZ }); huella = sha(db); });
  assert.equal(r.codigo, 303);
  assert.equal(r.destino, "/tablero");
  assert.equal(r.huella(), huella, "abrir la app cambió el libro que ya tenía movimientos");
});

test("the first import into the ledger crear-libro made takes one «sí»: datos calls it empty and saves no .zip of it", async () => {
  const d = mkdtempSync(join(tmpdir(), "primera-importacion-"));
  try {
    const arbol = join(d, "arbol");
    for (const c of ["scripts", "db"]) cpSync(join(RAIZ, c), join(arbol, c), { recursive: true });
    // `lsof` says nobody listens on finco's port, so a finco running on this Mac cannot make the import refuse.
    mkdirSync(join(d, "shim"));
    writeFileSync(join(d, "shim", "lsof"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const env = { ...process.env, PATH: `${join(d, "shim")}:${process.env.PATH}`, FC_CANDADOS_RAIZ: join(d, "candados"), FC_REGISTRO_ESCRITURA: join(arbol, "data", "invocaciones-escritura.log") };
    const corre = (...a) => spawnSync(process.execPath, a, { cwd: arbol, env, encoding: "utf8" });
    const dicho = (r) => JSON.parse(r.stdout.trim().split("\n").at(-1));
    assert.equal(corre("scripts/crear-libro.mjs").status, 0);
    const origen = join(d, "origen");
    await sembrarLedger("grupos", join(origen, LIBRO), { raiz: RAIZ });
    const zip = join(d, "origen.zip");
    await exportarDatos({ raiz: origen, destino: zip });
    const visto = dicho(corre("scripts/datos.mjs", "inspeccionar", zip));
    assert.deepEqual(visto.resumen.enUso, { libro: true, archivos: 1, bytes: visto.resumen.enUso.bytes, vacio: true });
    const hecho = dicho(corre("scripts/datos.mjs", "importar", zip, visto.resumen.sello));
    assert.deepEqual([hecho.ok, hecho.antes], [true, null]);
    assert.equal(existsSync(join(arbol, "antes-de-importar")), false, "no .zip of an empty ledger");
    assert.equal(libroSinMovimientos(rutaHogar(LIBRO, arbol)), false, "the imported household is the one in use");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// FINC-44: a household with rows but no account, card or loan must not read «vacío» (the importer's judge says it is in use).
test("Tu registro: en uso pero sin cuentas, tarjetas ni préstamos dice «Aún no tienes…» y conserva las tres altas", () => {
  const e = { ...estadoVacio(), enUso: true };
  const html = paginaRegistro(e);
  assert.match(html, /Aún no tienes cuentas, tarjetas ni préstamos/);
  assert.ok(!html.includes("Tu registro está vacío"));
  for (const alta of ["+ Agregar cuenta", "+ Agregar tarjeta", "+ Agregar préstamo"]) assert.ok(html.includes(alta), alta);
});

test("FINC-44: over a ledger with a fixed expense but no account, card or loan «Tu registro» says «Aún no tienes…», with the three altas", async () => {
  const sembrar = (db) => {
    const corre = (...a) => spawnSync(process.execPath, a, { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(dirname(db), "registro.log") } });
    assert.equal(corre("scripts/crear-libro.mjs", "--db", db).status, 0);
    const r = corre("scripts/onboarding-mantenimiento.mjs", "set-gasto-fijo", "--etiqueta", "Renta prueba", "--monto", "8888.88", "--db", db, "--store", join(dirname(db), "sesiones.jsonl"));
    assert.equal(r.status, 0, r.stderr);
  };
  const r = await abrirYEntrar(sembrar, { libroEnLaRaiz: true });
  assert.equal(r.registro.codigo, 200);
  assert.match(r.registro.cuerpo, /Aún no tienes cuentas, tarjetas ni préstamos/);
  assert.ok(!r.registro.cuerpo.includes("Tu registro está vacío"));
  for (const alta of ["+ Agregar cuenta", "+ Agregar tarjeta", "+ Agregar préstamo"]) assert.ok(r.registro.cuerpo.includes(alta), alta);
});
