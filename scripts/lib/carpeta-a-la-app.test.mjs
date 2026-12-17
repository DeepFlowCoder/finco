// Intención: «Un subcomando de desarrollo, sh ops/carpeta-de-uso.sh a-la-app, que copia data/, config/,
// output/ y _audit/ de la carpeta de uso a la carpeta de la app instalada (~/finco, FINCO_CARPETA). Mismas
// reglas que mudar: la app cerrada, los candados del hogar respetados, cantidad y tamaño comparados con lstat,
// sin enlaces y sin pisar datos que ya existan. Concilia data/version-instalada.json con la versión del paquete»
// (FIC-197, pieza mudar-a-la-app del plan FIC-194). Corre el CLI REAL sobre una carpeta de uso sintética y un
// finco.app con la forma y el código de lo que arma `ops/dev/empaquetar.sh` (sin Node, poppler ni la ventana,
// que el CI no necesita); FINCO_CARPETA y los candados viven en un temporal. Sin datos reales.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, lstatSync, utimesSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Raíz de candados PROPIA de este archivo: la real del capitán queda intocable y los hijos la heredan.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "a-la-app-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { openLedger, migrate } from "./ledger.mjs";
import { aLaApp, compararInventarios, mudarDatos, inventario, medirMetadatos } from "./carpeta-de-uso.mjs";
import { leerEstadoVersion, migraciones } from "./version-registro.mjs";
import { listarPuntos, verificarPunto } from "./restauracion-disco.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { leerPuntero, migrarHogar, raizHogar } from "./hogar-unidad.mjs";

const REPO = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const COMMIT_V15 = "b".repeat(40);
const MIGRACION_NUEVA = "9999_prueba_a_la_app.sql";

let base, desarrollo, paqueteBase, binCerrada, binAbierta;

/** Un finco.app como el de `empaquetar.sh`: el código de la lista blanca, version, commit y preparar.sh. */
function armarPaquete(dir, version, commit, { migracionNueva = false } = {}) {
  const res = join(dir, "Contents", "Resources");
  mkdirSync(join(res, "codigo"), { recursive: true });
  const lista = execFileSync("node", ["scripts/lib/instalador-lista.mjs"], { cwd: REPO, encoding: "utf8" }).split("\n").filter(Boolean);
  for (const f of lista) {
    mkdirSync(join(res, "codigo", f, ".."), { recursive: true });
    cpSync(join(REPO, f), join(res, "codigo", f));
  }
  if (migracionNueva) writeFileSync(join(res, "codigo", "db", "migrations", MIGRACION_NUEVA), "CREATE TABLE prueba_a_la_app (id INTEGER PRIMARY KEY);\n");
  writeFileSync(join(res, "version"), `${version}-${commit.slice(0, 7)}\n`);
  writeFileSync(join(res, "commit"), `${commit}\n`);
  cpSync(join(REPO, "instalador", "preparar.sh"), join(res, "preparar.sh"));
  cpSync(join(REPO, "instalador", "fonts.conf"), join(res, "fonts.conf"));
  return dir;
}

/** Sólo lo que `leerPaquete` lee, para las pruebas que no necesitan el código. */
function paqueteMinimo(dir, version, commit) {
  const res = join(dir, "Contents", "Resources");
  mkdirSync(res, { recursive: true });
  writeFileSync(join(res, "version"), `${version}-${commit.slice(0, 7)}\n`);
  if (commit) writeFileSync(join(res, "commit"), `${commit}\n`);
  return dir;
}

before(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "a-la-app-")));
  // La carpeta de desarrollo, de donde corre la herramienta: lleva el CLI y sus libs, y ningún dato.
  desarrollo = join(base, "desarrollo");
  for (const d of ["scripts", "ops"]) mkdirSync(join(desarrollo, d), { recursive: true });
  cpSync(join(REPO, "scripts"), join(desarrollo, "scripts"), { recursive: true, filter: (s) => !s.endsWith(".test.mjs") });
  cpSync(join(REPO, "ops", "carpeta-de-uso.sh"), join(desarrollo, "ops", "carpeta-de-uso.sh"));
  paqueteBase = armarPaquete(join(base, "paquete-v15", "finco.app"), "v1.5", COMMIT_V15, { migracionNueva: true });
  binCerrada = join(base, "bin-cerrada");
  binAbierta = join(base, "bin-abierta");
  mkdirSync(binCerrada); mkdirSync(binAbierta);
  // `lsof -iTCP:8096 -sTCP:LISTEN`: sin oyente sale 1; con la app abierta dice un pid.
  writeFileSync(join(binCerrada, "lsof"), "#!/bin/sh\nexit 1\n");
  writeFileSync(join(binAbierta, "lsof"), "#!/bin/sh\necho 4242\n");
  chmodSync(join(binCerrada, "lsof"), 0o755);
  chmodSync(join(binAbierta, "lsof"), 0o755);
  // Las pruebas que llaman a la lib de este proceso también preguntan a `lsof` por el 8096: aquí nada escucha.
  process.env.PATH = `${binCerrada}:${process.env.PATH}`;
});
after(() => rmSync(base, { recursive: true, force: true }));

const ESCRITO = {
  "data/estados_cuenta/cuenta-prueba/estado.txt": "estado sintético\n",
  "data/version-instalada.json": null, // lo escribe `carpetaDeUso`
  "config/preferencias.json": '{"tema":"claro"}\n',
  "output/reporte.txt": "reporte sintético, un poco más largo\n",
  "_audit/auditoria.log": "linea 1\nlinea 2\n",
};

const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=prueba", "-c", "user.email=prueba@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();
const commitDe = (dir) => git(dir, "rev-parse", "HEAD");

/**
 * Una carpeta de uso sintética con libro de v1.4 (todas las migraciones del código de v1.4). No lleva
 * código: la carpeta de uso real está fija en una versión que aún no tiene `a-la-app`.
 */
function carpetaDeUso(t, { registro = {} } = {}) {
  const dir = mkdtempSync(join(base, "uso-"));
  for (const [ruta, texto] of Object.entries(ESCRITO)) {
    if (texto === null) continue;
    mkdirSync(join(dir, ruta, ".."), { recursive: true });
    writeFileSync(join(dir, ruta), texto);
  }
  // Como la real: un clon fijo en su commit, con el hogar ignorado por git.
  writeFileSync(join(dir, ".gitignore"), "data/\nconfig/\noutput/\n_audit/\nbackups/\n");
  writeFileSync(join(dir, "perfiles.json"), '{"reglas":[]}\n');
  git(dir, "init", "-q");
  git(dir, "add", ".gitignore", "perfiles.json");
  git(dir, "commit", "-q", "-m", "version");
  mkdirSync(join(dir, "data", "base_datos"), { recursive: true });
  const db = openLedger(join(dir, "data", "base_datos", "ledger.sqlite"));
  migrate(db, join(REPO, "db", "migrations"));
  db.close();
  mkdirSync(join(dir, "backups"));
  writeFileSync(join(dir, "backups", "viejo.txt"), "no viaja\n");
  chmodSync(join(dir, "data"), 0o700);
  const e = { formato: 1, fase: "instalada", actual: { version: "v1.4", commit: commitDe(dir) }, anterior: null, servicios: [], instalada_en: "2026-12-08T20:00:00.000Z", ...registro };
  writeFileSync(join(dir, "data", "version-instalada.json"), `${JSON.stringify(e, null, 2)}\n`);
  return dir;
}

const nuevaCarpeta = () => join(mkdtempSync(join(base, "app-")), "finco");

function correr(uso, destino, { paquete = paqueteBase, bin = binCerrada } = {}) {
  return spawnSync("sh", [join(desarrollo, "ops", "carpeta-de-uso.sh"), "a-la-app", uso, "--paquete", paquete], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: join(base, "casa"), FINCO_CARPETA: destino, FC_CANDADOS_RAIZ: process.env.FC_CANDADOS_RAIZ },
    encoding: "utf8",
  });
}

const huella = (dir) => [...inventario(dir)].map(([k, v]) => `${k}:${v}`).sort();
const codigoDeError = (r) => /\[(carpeta-[a-z-]+)\]/.exec(r.stderr)?.[1];

test("copia data, config, output y _audit con la misma cantidad y tamaño, sin tocar el origen ni llevar backups", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  const antes = huella(uso);
  const r = correr(uso, destino);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(huella(uso), antes, "el origen queda igual");
  for (const n of ["data", "config", "output", "_audit"]) {
    const dif = compararInventarios(inventario(join(uso, n)), inventario(join(destino, n)));
    // El registro de versión es lo único que cambia de tamaño: lo reescribe la conciliación.
    assert.deepEqual(dif.filter((d) => d !== "tamaño distinto version-instalada.json"), [], n);
  }
  assert.equal(existsSync(join(destino, "backups")), false);
  assert.equal(readFileSync(join(destino, "config", "preferencias.json"), "utf8"), '{"tema":"claro"}\n');
  assert.equal(lstatSync(join(destino, "data")).mode & 0o777, 0o700, "el permiso privado de data/ viaja");
  assert.equal(lstatSync(destino).mode & 0o777, 0o700, "la carpeta nueva de la app es privada");
  assert.match(r.stdout, /No viajó: backups\. Se queda en la carpeta de uso/);
  const archivos = inventario(join(uso, "data")).size + 1 + 1 + 1; // + config, output, _audit: un archivo cada uno
  assert.match(r.stdout, new RegExp(`${archivos} archivos, \\d+ bytes`));
  assert.deepEqual(readdirSync(destino).sort(), ["_audit", "config", "data", "output"], "sin restos de preparación");
});

test("juzgar la carpeta de uso no reescribe su .git/index: el origen no se toca ni en su git", (t) => {
  const uso = carpetaDeUso(t);
  // Un archivo con la misma tinta y otra fecha obliga a `git status` a refrescar el índice, salvo que no lo deje.
  const ahora = new Date();
  utimesSync(join(uso, "perfiles.json"), ahora, new Date(ahora.getTime() + 3600_000));
  const indice = join(uso, ".git", "index");
  const viejo = new Date(ahora.getTime() - 86_400_000);
  utimesSync(indice, viejo, viejo);
  const antes = { bytes: readFileSync(indice), mtime: lstatSync(indice).mtimeMs };
  const r = correr(uso, nuevaCarpeta());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(indice), antes.bytes);
  assert.equal(lstatSync(indice).mtimeMs, antes.mtime);
});

test("el registro de versión del destino dice la versión y el commit del finco.app, y el origen conserva el suyo", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  const r = correr(uso, destino);
  assert.equal(r.status, 0, r.stderr);
  const e = leerEstadoVersion(join(destino, "data"));
  assert.equal(e.fase, "instalada");
  assert.deepEqual(e.actual, { version: "v1.5", commit: COMMIT_V15 });
  assert.equal(e.anterior, null);
  assert.equal(leerEstadoVersion(join(uso, "data")).actual.commit, commitDe(uso));
  assert.match(r.stdout, /pasó de v1\.4 a v1\.5/);
});

test("si el registro ya decía la versión del paquete no lo reescribe", (t) => {
  const uso = carpetaDeUso(t);
  const paquete = paqueteMinimo(join(base, "mismo-commit", "finco.app"), "v1.4", commitDe(uso));
  const destino = nuevaCarpeta();
  const r = correr(uso, destino, { paquete });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(destino, "data", "version-instalada.json"), "utf8"), readFileSync(join(uso, "data", "version-instalada.json"), "utf8"));
  assert.match(r.stdout, /ya decía v1\.4/);
});

test("el libro de v1.4 mudado abre con el código de la app, deja su punto de restauración y migra", async (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  assert.equal(correr(uso, destino).status, 0);
  // El primer arranque de la app, real: copia el código del paquete a FINCO_CARPETA sin tocar data/.
  const datosAntes = huella(join(destino, "data"));
  const arranque = spawnSync("sh", ["-c", `PAQUETE='${paqueteBase}'; . '${join(paqueteBase, "Contents", "Resources", "preparar.sh")}'; preparar_uso`], {
    env: { PATH: "/usr/bin:/bin", HOME: join(base, "casa"), FINCO_CARPETA: destino }, encoding: "utf8",
  });
  assert.equal(arranque.status, 0, arranque.stderr);
  assert.ok(existsSync(join(destino, "scripts", "crear-libro.mjs")));
  assert.deepEqual(huella(join(destino, "data")).filter((h) => datosAntes.includes(h)), datosAntes, "el arranque no cambia lo mudado");
  const libro = join(destino, "data", "base_datos", "ledger.sqlite");
  assert.equal(migraciones(libro).includes(MIGRACION_NUEVA), false, "v1.4 no trae la migración nueva");
  const punto = spawnSync(process.execPath, [join(destino, "scripts", "restauracion.mjs"), "crear", "instalar"], { cwd: destino, encoding: "utf8" });
  assert.equal(punto.status, 0, punto.stderr);
  const db = openLedger(libro);
  try { migrate(db, join(destino, "db", "migrations")); } finally { db.close(); }
  assert.ok(migraciones(libro).includes(MIGRACION_NUEVA), "el libro migró a la versión de la app");
  const [p] = listarPuntos({ raizDatos: join(destino, "data") });
  assert.equal(p.ok, true);
  assert.equal(p.motivo, "instalar");
  verificarPunto({ raizDatos: join(destino, "data"), id: p.id });
  assert.equal(migraciones(join(destino, "data", "restauracion", p.id, "contenido", "base_datos", "ledger.sqlite")).includes(MIGRACION_NUEVA), false, "el punto guarda el libro de antes de migrar");
});

test("con la app local abierta se niega y no crea nada en el destino", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  const r = correr(uso, destino, { bin: binAbierta });
  assert.equal(r.status, 1);
  assert.equal(codigoDeError(r), "carpeta-app-abierta");
  assert.equal(existsSync(destino), false);
});

test("con otro escritor del hogar activo (candado tomado) se niega y no deja nada", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  const candado = tomarCandados([join(uso, "data", "base_datos", "ledger.sqlite")], autorDeEscritura({ acto: "prueba.escritor" }));
  try {
    const r = correr(uso, destino);
    assert.equal(r.status, 1);
    assert.equal(codigoDeError(r), "carpeta-escritura-en-curso");
    assert.equal(existsSync(destino), false);
  } finally { candado.liberar(); }
});

test("no pisa un libro ni nada que ya exista en la carpeta de la app", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  mkdirSync(join(destino, "data", "base_datos"), { recursive: true });
  writeFileSync(join(destino, "data", "base_datos", "ledger.sqlite"), "libro propio\n");
  const antes = huella(destino);
  const r = correr(uso, destino);
  assert.equal(r.status, 1);
  assert.equal(codigoDeError(r), "carpeta-con-datos");
  assert.deepEqual(huella(destino), antes);
  assert.equal(readdirSync(destino).filter((n) => n.startsWith(".finco-mudanza")).length, 0);
});

test("una carpeta de la app con data/ aunque sea vacía se juzga como en mudar: no se pisa", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  // Vacío del todo: rename(2) lo reemplazaría en silencio, así que sólo el chequeo previo lo guarda.
  mkdirSync(join(destino, "data"), { recursive: true });
  const r = correr(uso, destino);
  assert.equal(r.status, 1);
  assert.equal(codigoDeError(r), "carpeta-con-datos");
  assert.deepEqual(readdirSync(join(destino, "data")), []);
});

test("rechaza un enlace en el origen, y el destino queda sin nada", (t) => {
  const uso = carpetaDeUso(t);
  symlinkSync("/etc", join(uso, "config", "atajo"));
  const destino = nuevaCarpeta();
  const r = correr(uso, destino);
  assert.equal(r.status, 1);
  assert.equal(codigoDeError(r), "carpeta-enlace");
  assert.equal(existsSync(destino), false);
});

test("rechaza una carpeta de la app que es un enlace o que está dentro de la carpeta de uso", (t) => {
  const uso = carpetaDeUso(t);
  const real = mkdtempSync(join(base, "real-"));
  const enlace = join(mkdtempSync(join(base, "enl-")), "finco");
  symlinkSync(real, enlace);
  assert.equal(codigoDeError(correr(uso, enlace)), "carpeta-enlace");
  assert.deepEqual(readdirSync(real), []);
  const dentro = join(uso, "adentro");
  assert.equal(codigoDeError(correr(uso, dentro)), "carpeta-dentro-del-repo");
  assert.equal(existsSync(dentro), false);
  // La carpeta de la app que contiene a la de uso también es un sinsentido: copiaría el hogar dentro de sí mismo.
  assert.equal(codigoDeError(correr(uso, join(uso, ".."))), "carpeta-dentro-del-repo");
});

test("se niega con un registro a medias, con un paquete más viejo que lo registrado o con un paquete que no es de finco", (t) => {
  const medias = carpetaDeUso(t, { registro: { fase: "instalando" } });
  const d1 = nuevaCarpeta();
  assert.equal(codigoDeError(correr(medias, d1)), "carpeta-sin-version");
  assert.equal(existsSync(d1), false);

  const uso = carpetaDeUso(t, { registro: { actual: { version: "v1.6", commit: "c".repeat(40) } } });
  const d2 = nuevaCarpeta();
  assert.equal(codigoDeError(correr(uso, d2)), "carpeta-paquete-mas-viejo");
  assert.equal(existsSync(d2), false);

  const sinCommit = paqueteMinimo(join(base, "sin-commit", "finco.app"), "v1.5", "");
  const d3 = nuevaCarpeta();
  assert.equal(codigoDeError(correr(carpetaDeUso(t), d3, { paquete: sinCommit })), "carpeta-paquete-invalido");
  assert.equal(existsSync(d3), false);
});

test("se niega si la carpeta de uso no está exactamente en su versión: reglas aprendidas, ediciones, commits de más o sin git", (t) => {
  const casos = {
    "una edición de perfiles.json (lo que aprende «Confirmar un dato»)": (uso) => writeFileSync(join(uso, "perfiles.json"), '{"reglas":["aprendida"]}\n'),
    "un archivo nuevo sin guardar": (uso) => writeFileSync(join(uso, "notas.txt"), "x\n"),
    "un commit después de la versión": (uso) => { writeFileSync(join(uso, "otro.txt"), "x\n"); git(uso, "add", "otro.txt"); git(uso, "commit", "-q", "-m", "mas"); },
    "una carpeta sin git": (uso) => rmSync(join(uso, ".git"), { recursive: true }),
  };
  for (const [caso, cambiar] of Object.entries(casos)) {
    const uso = carpetaDeUso(t);
    cambiar(uso);
    const destino = nuevaCarpeta();
    const r = correr(uso, destino);
    assert.equal(r.status, 1, caso);
    assert.equal(codigoDeError(r), "carpeta-con-cambios", caso);
    assert.equal(existsSync(destino), false, caso);
  }
});

test("el destino aparece entero o no aparece: un fallo antes de publicar no deja nada y no toca un destino vacío que ya había", (t) => {
  const uso = carpetaDeUso(t);
  const antes = huella(uso);
  const paquete = paqueteMinimo(join(base, "mismo-commit-2", "finco.app"), "v1.4", commitDe(uso));
  const nuevo = nuevaCarpeta();
  assert.throws(() => aLaApp(uso, { destino: nuevo, paquete, antesDePublicar: () => { throw new Error("falla simulada"); } }), /falla simulada/);
  assert.equal(existsSync(nuevo), false);
  assert.deepEqual(readdirSync(join(nuevo, "..")), [], "ni la preparación queda");
  const vacio = nuevaCarpeta();
  mkdirSync(vacio, { mode: 0o755 });
  assert.throws(() => aLaApp(uso, { destino: vacio, paquete, antesDePublicar: () => { throw new Error("falla simulada"); } }), /falla simulada/);
  assert.deepEqual(readdirSync(vacio), [], "el destino vacío sigue ahí, sin borrar ni llenar");
  assert.deepEqual(huella(uso), antes);
  // Un destino vacío que ya existía se reemplaza por la carpeta privada completa.
  const r = aLaApp(uso, { destino: vacio, paquete });
  assert.equal(lstatSync(vacio).mode & 0o777, 0o700);
  assert.ok(r.archivos > 0);
});

test("una muerte en el instante de publicar deja el destino sin crear y sólo una preparación aparte", (t) => {
  const uso = carpetaDeUso(t);
  const paquete = paqueteMinimo(join(base, "mismo-commit-3", "finco.app"), "v1.4", commitDe(uso));
  const destino = nuevaCarpeta();
  const antes = huella(uso);
  const candados = mkdtempSync(join(base, "candados-hijo-"));
  const guion = `import { aLaApp } from ${JSON.stringify(join(REPO, "scripts/lib/carpeta-de-uso.mjs"))};
    aLaApp(${JSON.stringify(uso)}, { destino: ${JSON.stringify(destino)}, paquete: ${JSON.stringify(paquete)}, antesDePublicar: () => process.kill(process.pid, "SIGKILL") });`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", guion], { env: { PATH: process.env.PATH, FC_CANDADOS_RAIZ: candados }, encoding: "utf8" });
  assert.equal(r.signal, "SIGKILL");
  assert.equal(existsSync(destino), false);
  assert.deepEqual(readdirSync(join(destino, "..")).filter((n) => !n.startsWith(".finco-mudanza-")), []);
  assert.deepEqual(huella(uso), antes, "el origen no se toca");
});

test("otro escritor en la carpeta de la app (candado del destino) también la frena", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  const candado = tomarCandados([join(destino, "data", "base_datos", "ledger.sqlite")], autorDeEscritura({ acto: "prueba.escritor-destino" }));
  try {
    const r = correr(uso, destino);
    assert.equal(codigoDeError(r), "carpeta-escritura-en-curso");
    assert.equal(existsSync(destino), false);
  } finally { candado.liberar(); }
});

test("una carpeta de la app con sólo código (lo que el primer arranque reemplazaría) se niega y no se toca", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  mkdirSync(join(destino, "scripts"), { recursive: true });
  writeFileSync(join(destino, "scripts", "propio.mjs"), "// propio\n");
  const antes = huella(destino);
  const r = correr(uso, destino);
  assert.equal(codigoDeError(r), "carpeta-con-datos");
  assert.deepEqual(huella(destino), antes);
});

test("una carpeta de la app que cuelga de un enlace se niega aunque su padre exista", (t) => {
  const uso = carpetaDeUso(t);
  const real = mkdtempSync(join(base, "real-padre-"));
  const enlace = join(mkdtempSync(join(base, "enlace-padre-")), "atajo");
  symlinkSync(real, enlace);
  const r = correr(uso, join(enlace, "finco"));
  assert.equal(codigoDeError(r), "carpeta-enlace");
  assert.deepEqual(readdirSync(real), []);
});

test("el error de un enlace no imprime el nombre privado del archivo, ni lo hace un archivo que no es regular", (t) => {
  const uso = carpetaDeUso(t);
  symlinkSync("/etc", join(uso, "config", "cuenta-secreta-1234"));
  const r = correr(uso, nuevaCarpeta());
  assert.equal(codigoDeError(r), "carpeta-enlace");
  assert.doesNotMatch(r.stderr + r.stdout, /cuenta-secreta-1234/);
  const otro = carpetaDeUso(t);
  execFileSync("mkfifo", [join(otro, "output", "tuberia-secreta-5678")]);
  const q = correr(otro, nuevaCarpeta());
  assert.equal(codigoDeError(q), "carpeta-archivo-especial");
  assert.doesNotMatch(q.stderr + q.stdout, /tuberia-secreta-5678/);
});

test("el cotejo también ve permisos y fechas, no sólo tamaño", (t) => {
  const a = mkdtempSync(join(base, "meta-a-")), b = mkdtempSync(join(base, "meta-b-"));
  writeFileSync(join(a, "x.txt"), "igual");
  writeFileSync(join(b, "x.txt"), "igual");
  chmodSync(join(a, "x.txt"), 0o600);
  chmodSync(join(b, "x.txt"), 0o644);
  assert.deepEqual(compararInventarios(inventario(a), inventario(b)), [], "el tamaño solo no los distingue");
  assert.deepEqual(compararInventarios(inventario(a, medirMetadatos), inventario(b, medirMetadatos)), ["tamaño distinto x.txt"]);
});

test("sin FINCO_CARPETA usa ~/finco del HOME de quien corre, y una ruta relativa se niega", (t) => {
  const uso = carpetaDeUso(t);
  const casa = mkdtempSync(join(base, "casa-"));
  const cli = (env, ...args) => spawnSync("sh", [join(desarrollo, "ops", "carpeta-de-uso.sh"), "a-la-app", uso, "--paquete", paqueteBase, ...args], {
    env: { PATH: `${binCerrada}:${process.env.PATH}`, HOME: casa, FC_CANDADOS_RAIZ: process.env.FC_CANDADOS_RAIZ, ...env }, encoding: "utf8",
  });
  const rel = cli({ FINCO_CARPETA: "finco-relativo" });
  assert.equal(rel.status, 1);
  assert.equal(codigoDeError(rel), "carpeta-destino-relativo");
  const r = cli({});
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(realpathSync(casa), "finco", "data", "base_datos", "ledger.sqlite")));
});

test("la carpeta de uso debe existir; --paquete sólo vale con a-la-app y a-la-app pide la carpeta de uso", (t) => {
  const uso = carpetaDeUso(t);
  const destino = nuevaCarpeta();
  // Aun si el parser se rompiera, nada puede llegar al ~/finco real: HOME y FINCO_CARPETA son del temporal.
  const mal = (...args) => spawnSync("sh", [join(desarrollo, "ops", "carpeta-de-uso.sh"), ...args], {
    encoding: "utf8", env: { PATH: `${binCerrada}:${process.env.PATH}`, HOME: join(base, "casa"), FINCO_CARPETA: destino, FC_CANDADOS_RAIZ: process.env.FC_CANDADOS_RAIZ },
  });
  assert.equal(mal("comprobar", "--paquete", paqueteBase).status, 2);
  assert.equal(mal("a-la-app", "--paquete", paqueteBase).status, 2);
  const falta = mal("a-la-app", join(base, "no-existe"), "--paquete", paqueteBase);
  assert.equal(codigoDeError(falta), "carpeta-origen-invalido");
  assert.equal(existsSync(destino), false);
  assert.equal(mal("a-la-app", uso, uso).status, 2);
});

test("el cotejo de cantidad y tamaño nombra lo que falta, lo que sobra y lo que cambia de tamaño", () => {
  const origen = new Map([["a.txt", 3], ["b.txt", 5], ["c.txt", 7]]);
  const copia = new Map([["a.txt", 3], ["b.txt", 6], ["d.txt", 1]]);
  assert.deepEqual(compararInventarios(origen, copia), ["tamaño distinto b.txt", "falta c.txt", "sobra d.txt"]);
});

// A household that already lives in one generation travels whole: generations, pointer and the installation's own data.
test("un hogar en una sola unidad se copia entero y la copia abre completa con el mismo hogar", (t) => {
  const uso = carpetaDeUso(t);
  writeFileSync(join(uso, ".gitignore"), "data/\nconfig/\noutput/\n_audit/\nbackups/\nhogares/\nhogar-actual\n");
  git(uso, "commit", "-q", "-a", "-m", "ignora la unidad");
  const registro = JSON.parse(readFileSync(join(uso, "data", "version-instalada.json"), "utf8"));
  writeFileSync(join(uso, "data", "version-instalada.json"), JSON.stringify({ ...registro, actual: { ...registro.actual, commit: commitDe(uso) } }));
  assert.equal(migrarHogar(uso), true);
  const id = leerPuntero(uso);
  const destino = nuevaCarpeta();
  const r = correr(uso, destino);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(leerPuntero(destino), id, "the pointer travels with its generation");
  assert.equal(raizHogar(destino), join(realpathSync(destino), "hogares", id));
  assert.equal(existsSync(join(destino, "hogares", id, "data", "base_datos", "ledger.sqlite")), true);
  assert.equal(existsSync(join(destino, "data", "base_datos")), false, "no second ledger beside the generation");
  assert.deepEqual(readdirSync(destino).filter((n) => n.startsWith(".finco-mudanza")), []);
});

function usoEnUnidadConClon(t) {
  const uso = carpetaDeUso(t);
  writeFileSync(join(uso, ".gitignore"), "data/\nconfig/\noutput/\n_audit/\nbackups/\nhogares/\nhogar-actual\nhogar-migracion.json*\n");
  // The code at the destination's commit must know the layout, or the copy would open as a legacy household.
  mkdirSync(join(uso, "scripts", "lib"), { recursive: true });
  writeFileSync(join(uso, "scripts", "lib", "hogar-unidad.mjs"), "export {};\n");
  git(uso, "add", "scripts");
  git(uso, "commit", "-q", "-a", "-m", "ignora la unidad");
  const registro = JSON.parse(readFileSync(join(uso, "data", "version-instalada.json"), "utf8"));
  writeFileSync(join(uso, "data", "version-instalada.json"), JSON.stringify({ ...registro, actual: { ...registro.actual, commit: commitDe(uso) } }));
  assert.equal(migrarHogar(uso), true);
  const clon = join(mkdtempSync(join(base, "clon-")), "uso");
  git(base, "clone", "-q", uso, clon);
  return { uso, clon };
}

test("mudar copia un hogar en unidad con su puntero y la copia abre completa", (t) => {
  const { uso, clon } = usoEnUnidadConClon(t);
  const antes = huella(uso);
  mudarDatos(uso, clon);
  assert.equal(leerPuntero(clon), leerPuntero(uso));
  assert.equal(raizHogar(clon), join(realpathSync(clon), "hogares", leerPuntero(uso)));
  assert.deepEqual(huella(uso), antes, "the source is not touched");
});

test("mudar no pisa un puntero que el destino ya tiene, aunque las carpetas a copiar estén libres", (t) => {
  const { uso, clon } = usoEnUnidadConClon(t);
  writeFileSync(join(clon, "hogar-actual"), "11111111-2222-4333-8444-555555555555\n");
  assert.throws(() => mudarDatos(uso, clon), (e) => e.codigo === "carpeta-con-datos");
  assert.equal(readFileSync(join(clon, "hogar-actual"), "utf8"), "11111111-2222-4333-8444-555555555555\n");
  assert.equal(existsSync(join(clon, "hogares")), false);
});

test("mudar does not hide legacy folders of the destination: an existing config/ is refused even if the source has none", (t) => {
  const { uso, clon } = usoEnUnidadConClon(t);
  mkdirSync(join(clon, "config"));
  writeFileSync(join(clon, "config", "mio.json"), "{}\n");
  assert.throws(() => mudarDatos(uso, clon), (e) => e.codigo === "carpeta-con-datos" && /config/.test(e.message));
  assert.equal(existsSync(join(clon, "hogar-actual")), false, "no pointer over a legacy folder");
  assert.equal(readFileSync(join(clon, "config", "mio.json"), "utf8"), "{}\n");
});

test("mudar and a-la-app refuse a destination whose code does not understand the unit household", (t) => {
  const { uso, clon } = usoEnUnidadConClon(t);
  git(clon, "rm", "-q", "scripts/lib/hogar-unidad.mjs");
  assert.throws(() => mudarDatos(uso, clon), (e) => e.codigo === "carpeta-sin-formato-hogar");
  assert.equal(existsSync(join(clon, "hogares")), false);
  const viejo = paqueteMinimo(join(base, "paquete-sin-unidad", "finco.app"), "v1.5", COMMIT_V15);
  writeFileSync(join(viejo, "Contents", "Resources", "commit"), `${COMMIT_V15}\n`);
  const destino = nuevaCarpeta();
  const r = correr(uso, destino, { paquete: viejo });
  assert.equal(codigoDeError(r), "carpeta-sin-formato-hogar", r.stderr);
  assert.equal(existsSync(destino), false);
});

test("a cut between two published names leaves the pointer without its generation, which the app refuses instead of opening as legacy", (t) => {
  const { uso, clon } = usoEnUnidadConClon(t);
  const modulo = JSON.stringify(new URL("./carpeta-de-uso.mjs", import.meta.url).href);
  const env = { ...process.env, FC_CANDADOS_RAIZ: mkdtempSync(join(base, "candados-")) };
  delete env.NODE_TEST_CONTEXT;
  const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", `import { mudarDatos } from ${modulo}; mudarDatos(process.argv[1], process.argv[2], { alPublicar: () => process.kill(process.pid, "SIGKILL") });`, uso, clon], { env, encoding: "utf8" });
  assert.equal(hijo.signal, "SIGKILL");
  assert.equal(existsSync(join(clon, "hogar-actual")), true, "the pointer was published first");
  assert.equal(existsSync(join(clon, "data")), false);
  assert.throws(() => raizHogar(clon), (e) => e.codigo === "hogar-incompleto");
});
