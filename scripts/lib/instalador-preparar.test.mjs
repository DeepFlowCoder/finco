// Intención: «el paquete nunca se escribe (lección de HUNT-77)» y «copia el código a una carpeta de uso»,
// de FIC-149 (pieza instalador). Corre el `preparar.sh` REAL del instalador sobre un paquete con la forma
// del de verdad, en un temporal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, symlinkSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PREPARAR = fileURLToPath(new URL("../../instalador/preparar.sh", import.meta.url));
const FONTS = fileURLToPath(new URL("../../instalador/fonts.conf", import.meta.url));

function paquete(version, perfiles = '{"reglas":[]}') {
  const raiz = mkdtempSync(join(tmpdir(), "finco-paquete-"));
  const app = join(raiz, "finco.app");
  const res = join(app, "Contents", "Resources");
  const codigo = join(res, "codigo");
  for (const d of ["scripts", "db/migrations", "ops", "onboarding"]) mkdirSync(join(codigo, d), { recursive: true });
  writeFileSync(join(codigo, "scripts", "crear-libro.mjs"), `// código ${version}\n`);
  writeFileSync(join(codigo, "perfiles.json"), perfiles);
  writeFileSync(join(codigo, "taxonomy.json"), `{"v":"${version}"}`);
  writeFileSync(join(res, "version"), `${version}\n`);
  cpSync(FONTS, join(res, "fonts.conf"));
  return { raiz, app };
}

function huella(dir) {
  const out = [];
  const ver = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) ver(p); else out.push(`${p}:${statSync(p).size}:${statSync(p).mtimeMs}`);
    }
  };
  ver(dir);
  return out.sort();
}

function preparar(app, uso) {
  return spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${PREPARAR}'; preparar_uso`], {
    env: { PATH: "/usr/bin:/bin", HOME: uso, FINCO_CARPETA: uso }, encoding: "utf8",
  });
}

test("la primera vez copia el código a la carpeta de uso y el paquete (de sólo lectura) queda igual", () => {
  const { raiz, app } = paquete("v1.0-aaaaaaa");
  const uso = join(raiz, "uso");
  const antes = huella(app);
  for (const p of [join(app, "Contents", "Resources")]) chmodSync(p, 0o555);
  try {
    const r = preparar(app, uso);
    assert.equal(r.status, 0, r.stderr);
  } finally {
    chmodSync(join(app, "Contents", "Resources"), 0o755);
  }
  assert.deepEqual(huella(app), antes);
  assert.equal(readFileSync(join(uso, "scripts", "crear-libro.mjs"), "utf8"), "// código v1.0-aaaaaaa\n");
  assert.ok(existsSync(join(uso, "data", "estados_cuenta")), "la carpeta donde la persona deja sus estados");
  assert.equal(readFileSync(join(uso, ".finco-instalado"), "utf8").split("\n")[0], "v1.0-aaaaaaa");
  rmSync(raiz, { recursive: true, force: true });
});

test("un paquete que conoce las filas identifica la carpeta ANTES de crearla o reemplazar nada, y se niega si no puede", () => {
  const { raiz, app } = paquete("v1.0-aaaaaaa");
  const res = join(app, "Contents", "Resources");
  mkdirSync(join(res, "bin"));
  symlinkSync(process.execPath, join(res, "bin", "node"));
  writeFileSync(join(res, "codigo", "scripts", "instalacion.mjs"), 'console.error("fila-reservada"); process.exit(3);\n');
  const uso = join(raiz, "uso");
  const r = preparar(app, uso);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no pude saber a qué hogar de esta Mac pertenece/);
  assert.equal(existsSync(uso), false, "a folder that cannot be identified is not even created");
  writeFileSync(join(res, "codigo", "scripts", "instalacion.mjs"), 'console.log("finco.log");\n');
  const abre = spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${PREPARAR}'; preparar_uso && printf %s "$VENTANA"`], { env: { PATH: "/usr/bin:/bin", HOME: uso, FINCO_CARPETA: uso }, encoding: "utf8" });
  assert.equal(abre.status, 0, abre.stderr);
  assert.equal(abre.stdout, "finco.log", "the package's own answer names the window's log, so a folder without its own copy of the program still has one");
  rmSync(raiz, { recursive: true, force: true });
});

test("la misma versión no vuelve a copiar", () => {
  const { raiz, app } = paquete("v1.0-aaaaaaa");
  const uso = join(raiz, "uso");
  assert.equal(preparar(app, uso).status, 0);
  writeFileSync(join(uso, "scripts", "marca.txt"), "x");
  assert.equal(preparar(app, uso).status, 0);
  assert.ok(existsSync(join(uso, "scripts", "marca.txt")));
  rmSync(raiz, { recursive: true, force: true });
});

test("una versión nueva cambia el código pero no toca data/, config/ ni lo que la persona le enseñó a perfiles.json", () => {
  const v1 = paquete("v1.0-aaaaaaa", '{"reglas":["de fábrica"]}');
  const uso = join(v1.raiz, "uso");
  assert.equal(preparar(v1.app, uso).status, 0);
  mkdirSync(join(uso, "config"), { recursive: true });
  writeFileSync(join(uso, "data", "libro.txt"), "datos de la persona");
  writeFileSync(join(uso, "config", "yo.json"), "{}");
  writeFileSync(join(uso, "perfiles.json"), '{"reglas":["enseñada por la persona"]}');

  const v2 = paquete("v1.1-bbbbbbb", '{"reglas":["de fábrica 2"]}');
  assert.equal(preparar(v2.app, uso).status, 0);
  assert.equal(readFileSync(join(uso, "scripts", "crear-libro.mjs"), "utf8"), "// código v1.1-bbbbbbb\n");
  assert.equal(readFileSync(join(uso, "taxonomy.json"), "utf8"), '{"v":"v1.1-bbbbbbb"}');
  assert.equal(readFileSync(join(uso, "data", "libro.txt"), "utf8"), "datos de la persona");
  assert.equal(readFileSync(join(uso, "config", "yo.json"), "utf8"), "{}");
  assert.equal(readFileSync(join(uso, "perfiles.json"), "utf8"), '{"reglas":["enseñada por la persona"]}');

  // Si la persona no lo tocó, el de la versión nueva sí reemplaza al viejo.
  const uso2 = join(v1.raiz, "uso2");
  assert.equal(preparar(v1.app, uso2).status, 0);
  assert.equal(preparar(v2.app, uso2).status, 0);
  assert.equal(readFileSync(join(uso2, "perfiles.json"), "utf8"), '{"reglas":["de fábrica 2"]}');
  rmSync(v1.raiz, { recursive: true, force: true });
  rmSync(v2.raiz, { recursive: true, force: true });
});

test("un paquete incompleto se niega diciendo qué falta y no deja carpeta a medias", () => {
  const { raiz, app } = paquete("v1.0-aaaaaaa");
  rmSync(join(app, "Contents", "Resources", "codigo"), { recursive: true });
  const uso = join(raiz, "uso");
  const r = preparar(app, uso);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /incompleto/);
  assert.ok(!existsSync(join(uso, "scripts")));
  rmSync(raiz, { recursive: true, force: true });
});

// Intent: FINC-379, part hogar-nuevo-en-tu-mac: each household made by «Crear otro hogar» carries its own finco.app inside its
// folder, so each one keeps the version it installed; a package opens only its own household, and a household still being made
// is not opened until its making finishes.
const correr = (app, orden, env) => spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${PREPARAR}'; ${orden}`], { env: { PATH: "/usr/bin:/bin", ...env }, encoding: "utf8" });

test("a household's own finco.app opens the folder it sits in, and refuses any other", () => {
  const { raiz, app } = paquete("v1.1-bbbbbbb");
  writeFileSync(join(raiz, ".finco-instalado"), "v1.0-aaaaaaa\n\n");
  const casa = join(raiz, "casa");
  const r = correr(app, "preparar_uso", { HOME: casa });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(raiz, "scripts", "crear-libro.mjs"), "utf8"), "// código v1.1-bbbbbbb\n");
  assert.ok(existsSync(join(raiz, "finco.app", "Contents", "Resources", "version")), "the household's own package stays where it is");
  assert.equal(existsSync(join(casa, "finco")), false, "~/finco is not where it goes");
  const otra = join(raiz, "otra");
  const ajena = correr(app, "preparar_uso", { HOME: casa, FINCO_CARPETA: otra });
  assert.notEqual(ajena.status, 0);
  assert.match(ajena.stderr, /no abre otra carpeta/);
  assert.equal(existsSync(otra), false);
  rmSync(raiz, { recursive: true, force: true });
});

test("the package in the applications folder never opens a household that carries its own finco.app", () => {
  const { raiz, app } = paquete("v1.1-bbbbbbb");
  const padres = join(raiz, "padres");
  mkdirSync(join(padres, "finco.app"), { recursive: true });
  const r = preparar(app, padres);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /se abre con su propio finco\.app/);
  assert.deepEqual(readdirSync(padres), ["finco.app"], "nothing is copied over that household's version");
  rmSync(raiz, { recursive: true, force: true });
});

test("a household still being made is not opened, and its own package still brings it its code", () => {
  const { raiz, app } = paquete("v1.1-bbbbbbb");
  writeFileSync(join(raiz, ".finco-hogar-nuevo"), '{"formato":1,"tipo":"hogar"}\n');
  const abrir = correr(app, "preparar_uso", { HOME: join(raiz, "casa") });
  assert.notEqual(abrir.status, 0);
  assert.match(abrir.stderr, /todavía se está creando/);
  assert.equal(existsSync(join(raiz, "scripts")), false);
  const codigo = correr(app, "copiar_codigo", { HOME: join(raiz, "casa") });
  assert.equal(codigo.status, 0, codigo.stderr);
  assert.equal(readFileSync(join(raiz, "scripts", "crear-libro.mjs"), "utf8"), "// código v1.1-bbbbbbb\n");
  assert.equal(existsSync(join(raiz, "data")), false, "bringing the code opens nothing: the household is made inside its volume");
  rmSync(raiz, { recursive: true, force: true });
});
