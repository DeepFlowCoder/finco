// tanda: rapida
// Intención: FIC-173 pieza «prueba de fronteras» (aprobada por el capitán, «Iniciar el plan de las
// tres primeras») — las capas de scripts/ y las reglas R1–R7 de fronteras.mjs, con la lista de los
// 11 imports que hoy suben congelada para que sólo se achique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PERFILES } from "./pdf-estado.mjs";
import { CAPAS, CARPETA_BANCOS, SUBEN, bancosDe, capaDe, esProduccion, importsDe, juzgarFronteras } from "./fronteras.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PERFILES_BANCOS = `${CARPETA_BANCOS}perfiles.mjs`;

const mod = (ruta, texto = "") => ({ ruta, texto });
const juzgar = (archivos, extra = [], suben = []) =>
  juzgarFronteras(archivos, [...archivos.map((a) => a.ruta), ...extra], suben);

test("el extractor ve los imports reales y no los de comentarios, cadenas ni texto de plantillas", () => {
  const texto = [
    '#!/usr/bin/env node',
    '// import "./de-comentario.mjs";',
    '/* import { x } from "./de-bloque.mjs"; */',
    'import { a } from "./uno.mjs";',
    'import b, { c } from "node:fs";',
    'import "./efecto.mjs";',
    'export * from "./reexporta.mjs";',
    'export { d } from "./dos.mjs";',
    'export { e };',
    'const f = "import { z } from \'./de-cadena.mjs\'";',
    'const g = `import "./de-plantilla.mjs"; ${await import("./en-plantilla.mjs")}`;',
    'const h = /import "x"|\\/\\/ import "./de-regex.mjs"/.test(a / 2 / 3);',
    'const i = import.meta.url;',
    'const j = await import("./dinamico.mjs");',
    'const k = await import(ruta);',
  ].join("\n");
  assert.deepEqual(importsDe(texto).map((i) => [i.especificador, i.dinamico]), [
    ["./uno.mjs", false], ["node:fs", false], ["./efecto.mjs", false], ["./reexporta.mjs", false], ["./dos.mjs", false],
    ["./en-plantilla.mjs", true], ["./dinamico.mjs", true], [null, true],
  ]);
  assert.equal(importsDe('x\ny\nimport { a } from "./uno.mjs";')[0].linea, 3);
});

test("a static import reads only the names its module's code uses, never a comment, string, property or JSDoc type", () => {
  const texto = [
    'import def, { a, b as bb, c, d, e, "f-g" as fg } from "./uno.mjs";',
    'import * as ns from "./dos.mjs";',
    'import * as entero from "./tres.mjs";',
    'import * as soloComentario from "./cuatro.mjs";',
    'import "./efecto.mjs";',
    'export { h } from "./cinco.mjs";',
    '// c is named in this comment; soloComentario too',
    '/** @param {typeof d} x */',
    'const s = "e";',
    'const o = { y: 1 }; o.c; o?.d;',
    'console.log(def(a, ...bb), `${fg}`, ns.uno, ns?.dos, entero, ns.uno.tres);',
  ].join("\n");
  assert.deepEqual(importsDe(texto).map((i) => [i.especificador, i.leidos]), [
    ["./uno.mjs", ["default", "a", "b", "f-g"]],
    ["./dos.mjs", ["uno", "dos"]],
    ["./tres.mjs", ["*"]],
    ["./cuatro.mjs", []],
    ["./efecto.mjs", []],
    ["./cinco.mjs", undefined],
  ]);
});

test("el mapa de capas pone cada módulo donde SPEC-app-local§2 lo dice", () => {
  const caso = {
    "scripts/ledger-cli.mjs": "entrada",
    "scripts/señalar.mjs": "entrada",
    "scripts/lib/app-local/pantallas/registro.mjs": "pantalla",
    "scripts/lib/hogar-receptor.mjs": "pantalla",
    "scripts/lib/hogar-pantalla.mjs": "pantalla",
    "scripts/lib/rutas-hogar.mjs": "pantalla",
    "scripts/lib/acciones/cargar.mjs": "acciones",
    "scripts/lib/acciones/json-privado.mjs": "dominio",
    "scripts/lib/asesor/bitacora-disco.mjs": "dominio",
    "scripts/lib/ledger.mjs": "dominio",
    "scripts/lib/ledger.test.mjs": null,
    "scripts/lib/nueva/algo.mjs": null,
    "tests/herramientas/app-local-sintetica.mjs": null,
  };
  for (const [ruta, capa] of Object.entries(caso)) assert.equal(capaDe(ruta), capa, ruta);
  assert.deepEqual(CAPAS, ["entrada", "pantalla", "acciones", "dominio"]);
});

test("R1: un ciclo entre dos módulos de dominio es rojo y nombra a los dos", () => {
  const f = juzgar([
    mod("scripts/lib/ledger.mjs", 'import { m } from "./moneda.mjs";'),
    mod("scripts/lib/moneda.mjs", 'import { l } from "./ledger.mjs";'),
  ]);
  assert.deepEqual(f, ["R1 ciclo entre scripts/lib/ledger.mjs, scripts/lib/moneda.mjs"]);
});

test("R2: un import que sube de capa es rojo con archivo, línea y regla; bajar o quedarse no", () => {
  const archivos = [
    mod("scripts/lib/cfo-disco.mjs", '\nimport { ver } from "./acciones/reglas.mjs";'),
    mod("scripts/lib/acciones/reglas.mjs", 'import { openLedger } from "../ledger.mjs";'),
    mod("scripts/lib/ledger.mjs"),
    mod("scripts/onboarding-formulario.mjs", 'import { p } from "./lib/app-local/contrato.mjs";'),
    mod("scripts/lib/app-local/contrato.mjs", 'import { v } from "../acciones/reglas.mjs";'),
  ];
  assert.deepEqual(juzgar(archivos), [
    "R2 scripts/lib/cfo-disco.mjs:2: dominio importa scripts/lib/acciones/reglas.mjs (acciones) y sube de capa; no está en SUBEN",
  ]);
});

test("R2: un comando no importa a otro comando", () => {
  const f = juzgar([
    mod("scripts/hogar-siempre.mjs", 'import "./onboarding-formulario.mjs";'),
    mod("scripts/onboarding-formulario.mjs"),
  ]);
  assert.deepEqual(f, ["R2 scripts/hogar-siempre.mjs:1: un comando importa a otro (scripts/onboarding-formulario.mjs)"]);
});

test("R2: una entrada de SUBEN vale mientras el import exista, y vencida es rojo hasta quitarla", () => {
  const archivos = [
    mod("scripts/lib/cfo-disco.mjs", 'import { ver } from "./acciones/reglas.mjs";'),
    mod("scripts/lib/acciones/reglas.mjs"),
  ];
  const suben = [{ origen: "scripts/lib/cfo-disco.mjs", destino: "scripts/lib/acciones/reglas.mjs", motivo: "x" }];
  assert.deepEqual(juzgar(archivos, [], suben), []);
  assert.deepEqual(juzgar([mod("scripts/lib/cfo-disco.mjs"), archivos[1]], [], suben), [
    "R2 SUBEN «scripts/lib/cfo-disco.mjs → scripts/lib/acciones/reglas.mjs» ya no existe en el árbol: quítala de la lista",
  ]);
});

test("R3: producción no importa pruebas, tests/ ni prototipos/", () => {
  const f = juzgar(
    [mod("scripts/lib/ledger.mjs", [
      'import { t } from "./ledger.test.mjs";',
      'import { s } from "../../tests/herramientas/app-local-sintetica.mjs";',
      'import { p } from "../../prototipos/boceto.mjs";',
    ].join("\n"))],
    ["scripts/lib/ledger.test.mjs", "tests/herramientas/app-local-sintetica.mjs", "prototipos/boceto.mjs"],
  );
  const entra = "(pruebas, tests/ y prototipos/ no entran a producción)";
  assert.deepEqual(f, [
    `R3 scripts/lib/ledger.mjs:1: producción importa scripts/lib/ledger.test.mjs ${entra}`,
    `R3 scripts/lib/ledger.mjs:2: producción importa tests/herramientas/app-local-sintetica.mjs ${entra}`,
    `R3 scripts/lib/ledger.mjs:3: producción importa prototipos/boceto.mjs ${entra}`,
  ]);
});

test("R4: sólo node: y rutas relativas que existen; un paquete o una ruta fantasma es rojo", () => {
  const f = juzgar([mod("scripts/lib/ledger.mjs", [
    'import { DatabaseSync } from "node:sqlite";',
    'import express from "express";',
    'import { x } from "fs";',
    'import { y } from "./no-existe.mjs";',
  ].join("\n"))]);
  assert.deepEqual(f, [
    "R4 scripts/lib/ledger.mjs:2: importa «express», que no es node: ni una ruta relativa",
    "R4 scripts/lib/ledger.mjs:3: importa «fs», que no es node: ni una ruta relativa",
    "R4 scripts/lib/ledger.mjs:4: importa scripts/lib/no-existe.mjs, que no existe en lo rastreado",
  ]);
});

test("R5: un import dinámico no literal falla cerrado; sólo el arnés exento puede tenerlo", () => {
  const texto = "const m = await import(ruta);";
  assert.deepEqual(juzgar([mod("scripts/lib/ledger.mjs", texto)]), [
    "R5 scripts/lib/ledger.mjs:1: import dinámico no literal en producción (no se puede juzgar a dónde va)",
  ]);
  assert.deepEqual(juzgar([mod("scripts/lib/onboarding-privacy.mjs", texto)]), []);
});

test("R6: una carpeta nueva bajo scripts/lib, o bajo scripts/, es rojo hasta entrar al mapa", () => {
  const f = juzgar([
    mod("scripts/lib/bancos/hsbc.mjs"),
    mod("scripts/herramientas/medir.mjs"),
  ]);
  assert.deepEqual(f, [
    "R6 scripts/herramientas/medir.mjs: ninguna capa del mapa lo nombra (carpeta nueva bajo scripts/: agrégala a CARPETAS)",
    "R6 scripts/lib/bancos/: la carpeta no está en el mapa de capas",
  ]);
});

test("el árbol versionado cumple R1–R6 y SUBEN es la lista congelada de los 11 imports que hoy suben", () => {
  const rutas = execFileSync("git", ["ls-files", "-z"], { cwd: RAIZ, encoding: "utf8" }).split("\0").filter(Boolean);
  const archivos = rutas.filter(esProduccion).map((ruta) => ({ ruta, texto: readFileSync(join(RAIZ, ruta), "utf8") }));
  assert.deepEqual(juzgarFronteras(archivos, rutas), []);
  assert.ok(SUBEN.length <= 11, "la lista congelada partió de 11 y sólo se achica");
  for (const s of SUBEN) assert.ok(s.motivo.length > 10, `${s.origen} → ${s.destino} sin motivo`);
});

test("R7: un banco de pdf-estado/ que importa a otro banco es rojo; sus piezas comunes y su -pie no", () => {
  const perfiles = mod(PERFILES_BANCOS, ["bbva", "santander-debito", "santander-credito"].map((b) => `import { a } from "./${b}.mjs";`).join("\n"));
  const pieza = (nombre, texto = "") => mod(`${CARPETA_BANCOS}${nombre}.mjs`, texto);
  const archivos = [
    perfiles,
    pieza("bbva", 'import { x } from "./santander-debito.mjs";\nimport { p } from "./fechas.mjs";'),
    pieza("santander-debito"),
    pieza("santander-credito", 'import { p } from "./santander-credito-pie.mjs";\nimport { f } from "./fechas.mjs";'),
    pieza("santander-credito-pie", 'import { f } from "./fechas.mjs";\nimport { d } from "./santander-debito.mjs";'),
    pieza("fechas"),
  ];
  assert.deepEqual(juzgar(archivos), [
    `R7 ${CARPETA_BANCOS}bbva.mjs:1: el banco bbva importa al banco santander-debito (${CARPETA_BANCOS}santander-debito.mjs)`,
    `R7 ${CARPETA_BANCOS}santander-credito-pie.mjs:2: el banco santander-credito importa al banco santander-debito (${CARPETA_BANCOS}santander-debito.mjs)`,
  ]);
});

test("R7: una carpeta de bancos sin perfiles.mjs es rojo, porque no hay de dónde sacar la lista", () => {
  assert.deepEqual(juzgar([mod(`${CARPETA_BANCOS}bbva.mjs`)]), [
    `R7 ${CARPETA_BANCOS}: hay bancos y no está ${PERFILES_BANCOS} (de ahí sale la lista de bancos)`,
  ]);
});

test("perfiles.mjs importa un banco por cada clave de PERFILES, y cada uno tiene su archivo", () => {
  const bancos = bancosDe(readFileSync(join(RAIZ, PERFILES_BANCOS), "utf8"));
  assert.equal(bancos.length, Object.keys(PERFILES).length);
  const archivos = readdirSync(join(RAIZ, CARPETA_BANCOS)).map((f) => f.replace(/\.mjs$/, ""));
  for (const b of bancos) assert.ok(archivos.includes(b), `${b}.mjs existe`);
});
