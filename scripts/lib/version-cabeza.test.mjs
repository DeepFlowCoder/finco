// V4 · la app dice su versión (SPEC-app-local§version-en-la-cabeza, recibo 0395). Hogar sintético y
// registros de V3 inventados (el commit no apunta a nada): sin git, sin red, sin datos del capitán.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { MARCA_DE_VERSION, conVersionEnCabeza, controlDeActualizar, versionDeCabeza, pagina } from "./app-local/pantallas/marco.mjs";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { medirAdelanto } from "./version-adelanto.mjs";
import { buildManifest, MANIFEST_IN_FOLDER } from "./app-code-manifest.mjs";
import { versionDeManifiesto } from "./acciones/salud.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const REGISTRO = (extra = {}) => ({ formato: 1, fase: "instalada", actual: { version: "v1.0.2", commit: "a".repeat(40) }, anterior: null,
  servicios: [], instalada_en: "2026-11-20T18:00:00Z", ...extra });
const texto = (html) => html.replace(/<[^>]+>/g, "");
const CHIPS = (html) => html.match(/<a class="version"[^>]*>[\s\S]*?<\/a>/g) ?? [];

// Toda pantalla de la app que tiene barra, por GET (más la ficha, que se abre por POST).
const PANTALLAS = [
  ...[RUTAS.portada, RUTAS.tablero, RUTAS.gasto, RUTAS.presupuesto, RUTAS.escenario, RUTAS.registro, RUTAS.pagos,
    RUTAS.estados, RUTAS.historial, RUTAS.ordenarCompras, RUTAS.novedades, RUTAS.semana, RUTAS.grupos,
    RUTAS.etiquetas, RUTAS.propuestas, RUTAS.vivienda, RUTAS.reglas, RUTAS.aplicar, RUTAS.asesorPropuestas].map((ruta) => ({ metodo: "GET", ruta })),
  { metodo: "GET", ruta: RUTAS.anotar, consulta: { via: "csv" } },
  { metodo: "POST", ruta: RUTAS.registroFicha, cuerpo: { entidad: "tarjeta", etiqueta: "Alfa sint", modo: "editar" } },
];

async function hogar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-version-cabeza-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "data"), { mode: 0o700 });
  const db = join(raiz, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
  const registro = (r) => writeFileSync(join(raiz, "data/version-instalada.json"), typeof r === "string" ? r : JSON.stringify(r), { mode: 0o600 });
  const ctx = { rutas: { db, local: join(raiz, "local.json"), store: join(raiz, "recl.json"), sesion: join(raiz, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"),
    historial: join(raiz, "historial.log") }, raiz, hoy: HOY, bitacora: join(raiz, "asesor"), apagar() {} };
  return { raiz, ctx, registro };
}

test("versionDeCabeza: el número y desde cuándo, o POR QUÉ no se sabe; siempre lleva a Novedades", () => {
  const instalada = versionDeCabeza({ estado: "instalada", version: "v1.0.2", desde: "2026-11-20" });
  assert.equal(instalada, `<a class="version" href="${RUTAS.novedades}" title="Novedades: qué versión tienes y qué trajo" data-version="instalada"><span>v1.0.2<span class="v-mas"> · instalada el 20 nov</span></span></a>`);
  const dichos = {
    "⊘ versión sin nombre": { estado: "instalada", version: null, desde: "2026-11-20" },
    "⊘ versión a medias": { estado: "a-medias", version: "v1.0.2", desde: "2026-11-20" },
    "⊘ versión ilegible": { estado: "ilegible" },
    "⊘ versión sin registro": { estado: "sin-registro" },
  };
  for (const [dicho, i] of Object.entries(dichos)) {
    const chip = versionDeCabeza(i);
    assert.equal(texto(chip), dicho, i.estado);
    assert.ok(chip.includes(`href="${RUTAS.novedades}"`));
    assert.ok(!/v1\.0\.2/.test(chip), "a medias no se presume la versión nueva");
  }
});

test("conVersionEnCabeza: la marca se vuelve el chip, o se quita sin rastro; sin marca, intacta", () => {
  const html = pagina({ titulo: "t", encabezado: "Una pantalla", cuerpo: "<p>x</p>" });
  assert.equal(html.split(MARCA_DE_VERSION).length, 2, "la barra lleva UNA marca");
  const sin = conVersionEnCabeza(html, null);
  assert.ok(!sin.includes(MARCA_DE_VERSION) && !sin.includes(`class="version"`));
  assert.equal(sin, html.replace(`${MARCA_DE_VERSION}\n`, ""));
  const con = conVersionEnCabeza(html, { estado: "instalada", version: "v1.0", desde: "2026-11-19" });
  // FINC-28: la versión va pegada a la marca, a la izquierda, y antes de las secciones.
  assert.match(con, /<div class="cabeza">\n<a class="marca"[^>]*>finco<\/a>\n<a class="version"[^>]*><span>v1\.0<span class="v-mas"> · instalada el 19 nov<\/span><\/span><\/a>\n<a class="actualizar buscar" href="finco-ventana:buscar"[^>]*><span>Buscar versión nueva<\/span><\/a>\n<nav/);
  const sinCabeza = pagina({ titulo: "t", encabezado: "Entrada", cuerpo: "", sinCabeza: true });
  assert.equal(conVersionEnCabeza(sinCabeza, { estado: "sin-registro" }), sinCabeza);
});

test("manejar: TODA pantalla de --app dice la versión instalada, una vez, y lleva a Novedades", async (t) => {
  const { ctx, registro } = await hogar(t);
  registro(REGISTRO());
  for (const p of PANTALLAS) {
    const r = await manejar({ ...p, consulta: {}, cuerpo: p.cuerpo ?? {}, ctx });
    assert.ok(r.cuerpo.includes(`<div class="cabeza">`), `${p.ruta}: sin barra (${r.codigo})`);
    const chips = CHIPS(r.cuerpo);
    assert.equal(chips.length, 1, `${p.ruta}: ${chips.length} chips`);
    assert.match(chips[0], /data-version="instalada"><span>v1\.0\.2<span class="v-mas"> · instalada el \d{1,2} nov<\/span><\/span><\/a>$/, p.ruta);
    assert.ok(!r.cuerpo.includes(MARCA_DE_VERSION), `${p.ruta}: la marca quedó`);
  }
  // La página a la que lleva dice la MISMA versión.
  const n = await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx });
  assert.match(n.cuerpo, /Tienes <b>v1\.0\.2<\/b>, instalada el \d{1,2} nov de 2026\./);
});

test("manejar: lo que no se sabe se dice (sin registro, ilegible, a medias) y jamás se adivina", async (t) => {
  const { ctx, registro } = await hogar(t);
  const chip = async () => CHIPS((await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx })).cuerpo);
  assert.deepEqual((await chip()).map((c) => /data-version="([^"]+)"/.exec(c)[1]), ["sin-registro"]);
  registro("{");
  assert.equal(texto((await chip())[0]), "⊘ versión ilegible");
  registro(REGISTRO({ fase: "instalando", anterior: { version: "v1.0.1", commit: "b".repeat(40), punto: "p" } }));
  assert.equal(texto((await chip())[0]), "⊘ versión a medias");
  registro(REGISTRO({ actual: { version: null, commit: "c".repeat(40) } }));
  assert.equal(texto((await chip())[0]), "⊘ versión sin nombre");
});

test("manejar: sin raíz de datos o en --hogar (su cara ya lleva Novedades) la marca se quita sin chip", async (t) => {
  const { ctx, registro } = await hogar(t);
  registro(REGISTRO());
  // Sin raíz, sólo pantallas que leen SUS rutas (historial): nada cae a la raíz del código.
  const casos = [[{ ...ctx, raiz: undefined }, [RUTAS.historial]], [{ ...ctx, via: "hogar" }, [RUTAS.tablero, RUTAS.novedades]]];
  for (const [c, rutas] of casos) {
    for (const ruta of rutas) {
      const r = await manejar({ metodo: "GET", ruta, ctx: c });
      assert.equal(r.codigo, 200, ruta);
      assert.deepEqual(CHIPS(r.cuerpo), [], ruta);
      assert.ok(!r.cuerpo.includes(MARCA_DE_VERSION), ruta);
    }
  }
});

// ── Código sin versión (FIC-38, pieza version-verdad) ───────────────────────────────────────────
// El estado real que reproducen: registro en v1.0.4 y el código 38 commits más adelante.
const git = (cwd, ...a) => execFileSync("git", ["-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GIT_AUTHOR_NAME: "F", GIT_AUTHOR_EMAIL: "f@example.invalid", GIT_COMMITTER_NAME: "F", GIT_COMMITTER_EMAIL: "f@example.invalid" } }).trim();
function repoAdelantado(raiz, adelante) {
  git(raiz, "init", "-q", "-b", "main");
  // Como el repositorio real: el hogar (datos, libro, bitácora) lo guarda .gitignore y no cuenta como edición.
  writeFileSync(join(raiz, ".gitignore"), "data/\nl.sqlite*\n*.log\nasesor/\nsin-git/\n");
  git(raiz, "add", ".gitignore");
  git(raiz, "commit", "-q", "-m", "v1.0.4");
  const v104 = git(raiz, "rev-parse", "HEAD");
  for (let i = 0; i < adelante; i++) git(raiz, "commit", "-q", "--allow-empty", "-m", `c${i}`);
  return v104;
}

test("medirAdelanto: al día = 0, adelante = cuántos commits, historia ajena = sin número, ediciones = sucio, sin git = sin comparar", async (t) => {
  const { raiz, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 38);
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  assert.deepEqual(medirAdelanto({ codigo: raiz }), { registrado: v104, head: git(raiz, "rev-parse", "HEAD"), cambios: 38, sucio: false });
  git(raiz, "checkout", "-q", "--detach", v104);
  assert.deepEqual(medirAdelanto({ codigo: raiz }), { registrado: v104, head: v104, cambios: 0, sucio: false });
  writeFileSync(join(raiz, "editado.txt"), "una edición que no mueve HEAD");
  assert.equal(medirAdelanto({ codigo: raiz }).sucio, true, "editar un archivo no es la versión registrada");
  rmSync(join(raiz, "editado.txt"));
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: "d".repeat(40) } }));
  assert.equal(medirAdelanto({ codigo: raiz }).cambios, null, "un commit que esta historia no tiene no se cuenta");
  registro(REGISTRO({ fase: "instalando", actual: { version: "v1.0.4", commit: v104 }, anterior: { version: null, commit: "b".repeat(40), punto: "p" } }));
  assert.equal(medirAdelanto({ codigo: raiz }).registrado, null, "a medias no se compara");
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  rmSync(join(raiz, ".git"), { recursive: true });
  assert.equal(medirAdelanto({ codigo: raiz }).head, null);
});

test("medirAdelanto mide el código que ejecuta, y los datos son los de --raiz: un checkout ajeno no presta su versión", async (t) => {
  const { raiz, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 5);
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  const otro = mkdtempSync(join(tmpdir(), "fc-otro-codigo-"));
  t.after(() => rmSync(otro, { recursive: true, force: true }));
  git(otro, "init", "-q", "-b", "main");
  git(otro, "commit", "-q", "--allow-empty", "-m", "otro");
  const m = medirAdelanto({ codigo: otro, datos: raiz });
  assert.equal(m.head, git(otro, "rev-parse", "HEAD"));
  assert.equal(m.cambios, null, "el registro de los datos no está en la historia del código que corre");
});

// FINC-25: la copia que instala finco.app no tiene git; su manifiesto prueba la versión como en la puerta del teléfono.
test("medirAdelanto sin git: el manifiesto del código prueba la versión registrada, y lo que difiere se dice sin adivinar", async (t) => {
  const { raiz, registro } = await hogar(t);
  const commit = "c".repeat(40);
  const codigo = mkdtempSync(join(tmpdir(), "fc-codigo-instalado-"));
  t.after(() => rmSync(codigo, { recursive: true, force: true }));
  mkdirSync(join(codigo, "scripts"));
  writeFileSync(join(codigo, "main.mjs"), "export {};\n");
  writeFileSync(join(codigo, "scripts/a.mjs"), "export const a = 1;\n");
  writeFileSync(join(codigo, MANIFEST_IN_FOLDER), JSON.stringify(buildManifest({ codeDir: codigo, commit, tag: "v1.6" })));
  registro(REGISTRO({ actual: { version: "v1.6", commit } }));
  assert.deepEqual(medirAdelanto({ codigo, datos: raiz }), { registrado: commit, head: commit, cambios: 0, sucio: false });
  writeFileSync(join(codigo, "scripts/a.mjs"), "export const a = 2;\n");
  assert.deepEqual(medirAdelanto({ codigo, datos: raiz }), { registrado: commit, head: commit, cambios: 0, sucio: true }, "un archivo cambiado no es la versión");
  writeFileSync(join(codigo, "scripts/a.mjs"), "export const a = 1;\n");
  registro(REGISTRO({ actual: { version: "v1.5", commit } }));
  const otra = medirAdelanto({ codigo, datos: raiz });
  assert.equal(otra.cambios, null, "otra etiqueta que la registrada no se cuenta");
  assert.notEqual(otra.head, null);
  writeFileSync(join(codigo, MANIFEST_IN_FOLDER), "{}");
  assert.equal(medirAdelanto({ codigo, datos: raiz }).head, null, "un manifiesto ilegible es sin comparar");
});

test("Código en uso sin git: etiqueta y revisión salen del manifiesto probado, y un archivo cambiado no da versión", async (t) => {
  const { raiz } = await hogar(t);
  const commit = "c0ffee1".padEnd(40, "0");
  writeFileSync(join(raiz, "main.mjs"), "export {};\n");
  writeFileSync(join(raiz, MANIFEST_IN_FOLDER), JSON.stringify(buildManifest({ codeDir: raiz, commit, tag: "v1.6" })));
  assert.deepEqual(versionDeManifiesto(raiz), { revision: "c0ffee1", etiqueta: "v1.6" });
  writeFileSync(join(raiz, "main.mjs"), "export const x = 1;\n");
  assert.equal(versionDeManifiesto(raiz), null);
});

test("manejar: con 38 cambios de más la cabecera y Novedades dicen código sin versión y cuántos; al día dicen vX", async (t) => {
  const { raiz, ctx, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 38);
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  const adelanto = medirAdelanto({ codigo: raiz });
  for (const p of PANTALLAS) {
    const r = await manejar({ ...p, consulta: {}, cuerpo: p.cuerpo ?? {}, ctx: { ...ctx, adelanto } });
    const chips = CHIPS(r.cuerpo);
    assert.equal(chips.length, 1, p.ruta);
    assert.match(chips[0], /data-version="adelantada"><span>⊘ \+38 sin versión<span class="v-mas"> · sobre v1\.0\.4<\/span><\/span><\/a>$/, p.ruta);
  }
  const n = await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx: { ...ctx, adelanto } });
  assert.match(texto(n.cuerpo), /Corre código sin versión\. Lleva 38 cambios después de v1\.0\.4, que el registro dice instalada el \d{1,2} nov de 2026: esos cambios no tienen notas ni punto de restauración\./);
  assert.ok(!n.cuerpo.includes("la que tienes"), "Novedades no dice «la que tienes» de una versión que no corre");
  git(raiz, "checkout", "-q", "--detach", v104);
  const alDia = await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx: { ...ctx, adelanto: medirAdelanto({ codigo: raiz }) } });
  assert.match(CHIPS(alDia.cuerpo)[0], /data-version="instalada"><span>v1\.0\.4<span class="v-mas"> · instalada el \d{1,2} nov<\/span><\/span><\/a>$/);
  const nAlDia = await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx: { ...ctx, adelanto: medirAdelanto({ codigo: raiz }) } });
  assert.ok(nAlDia.cuerpo.includes("la que tienes"));
});

test("una edición sin guardar sobre la versión registrada no es la versión: cabecera y Novedades lo dicen", async (t) => {
  const { raiz, ctx, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 0);
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  writeFileSync(join(raiz, "editado.txt"), "x");
  const c = { ...ctx, adelanto: medirAdelanto({ codigo: raiz }) };
  assert.equal(texto(CHIPS((await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx: c })).cuerpo)[0]), "⊘ editado sin versión · sobre v1.0.4");
  assert.match(texto((await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx: c })).cuerpo), /ediciones sin guardar sobre v1\.0\.4/);
});

test("el receptor no corre git: con git fuera del PATH y el repositorio movido tras el arranque, la cabecera sigue diciendo lo medido", async (t) => {
  const { raiz, ctx, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 3);
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  const adelanto = medirAdelanto({ codigo: raiz });
  git(raiz, "checkout", "-q", "--detach", v104);
  const path = process.env.PATH;
  process.env.PATH = join(raiz, "sin-git");
  t.after(() => { process.env.PATH = path; });
  const r = await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx: { ...ctx, adelanto } });
  process.env.PATH = path;
  assert.match(texto(CHIPS(r.cuerpo)[0]), /⊘ \+3 sin versión/);
});

test("un registro que cambió o apareció después del arranque NO se anuncia instalado: se dice sin comparar", async (t) => {
  const { raiz, ctx, registro } = await hogar(t);
  const v104 = repoAdelantado(raiz, 2);
  const chip = async (c) => texto(CHIPS((await manejar({ metodo: "GET", ruta: RUTAS.tablero, ctx: c })).cuerpo)[0]);
  const novedades = async (c) => texto((await manejar({ metodo: "GET", ruta: RUTAS.novedades, ctx: c })).cuerpo);
  // Arrancó sin registro; después aparece uno.
  const sinRegistro = medirAdelanto({ codigo: raiz });
  registro(REGISTRO({ actual: { version: "v1.0.5", commit: git(raiz, "rev-parse", "HEAD") } }));
  assert.equal(await chip({ ...ctx, adelanto: sinRegistro }), "⊘ versión sin comparar");
  assert.match(await novedades({ ...ctx, adelanto: sinRegistro }), /No se pudo comparar el código que corre con v1\.0\.5, el que dice el registro/);
  assert.ok(!(await novedades({ ...ctx, adelanto: sinRegistro })).includes("la que tienes"));
  // Arrancó con v1.0.4 y el registro pasó a v1.0.5.
  registro(REGISTRO({ actual: { version: "v1.0.4", commit: v104 } }));
  const adelanto = medirAdelanto({ codigo: raiz });
  registro(REGISTRO({ actual: { version: "v1.0.5", commit: git(raiz, "rev-parse", "HEAD") } }));
  assert.equal(await chip({ ...ctx, adelanto }), "⊘ versión sin comparar");
  // Sin medición (pruebas, otros transportes) se dice lo de siempre.
  assert.match(await chip(ctx), /^v1\.0\.5 · instalada el \d{1,2} nov$/);
  assert.equal(texto(versionDeCabeza({ estado: "adelantada", version: "v1.0.4", desde: "2026-11-20", cambios: null })), "⊘ código distinto del registro");
  assert.equal(texto(versionDeCabeza({ estado: "adelantada", version: null, desde: "2026-11-20", cambios: 3 })), "⊘ +3 sin versión · sobre un código sin etiqueta");
});

// FINC-28 · el control de actualizar junto a la versión. Ofertas inventadas; sin red ni git.
const INSTALADA = { estado: "instalada", version: "v1.5", desde: "2026-11-19" };
const LISTA = (version) => ({ estado: "lista", version, leida_en: "2026-12-01T10:00:00Z", puede_volver: false, omitidas: [] });

test("controlDeActualizar: una oferta más nueva sobre una versión verificada dice «Actualizar a vX» y pide ESA versión", () => {
  const c = controlDeActualizar(INSTALADA, LISTA("v1.6"));
  assert.match(c, /^<a class="actualizar" href="finco-ventana:instalar\?v=v1\.6"/);
  assert.equal(texto(c), "Actualizar a v1.6");
  assert.match(c, /<svg viewBox="0 0 16 16" width="14" height="14"/, "flecha de 14 px");
});

test("controlDeActualizar: a copy run from source (no window) draws no control, not even for a real offer", () => {
  assert.equal(controlDeActualizar(INSTALADA, null, { buscar: false }), "");
  assert.equal(controlDeActualizar(INSTALADA, LISTA("v1.6"), { buscar: false }), "");
});

test("controlDeActualizar: sin oferta apta se ofrece la búsqueda, nunca «al día» ni una versión sin verificar", () => {
  const BUSCAR = /^<a class="actualizar buscar" href="finco-ventana:buscar"/;
  for (const oferta of [null, { ...LISTA("v1.6"), estado: "al-dia" }, { ...LISTA("v1.6"), estado: "no-leida" },
    LISTA("v1.5"), LISTA("v1.4")]) assert.match(controlDeActualizar(INSTALADA, oferta), BUSCAR, JSON.stringify(oferta));
  for (const i of [{ estado: "adelantada", version: "v1.5", cambios: 2 }, { estado: "sin-comparar", version: "v1.5" }, { estado: "a-medias" }]) {
    const c = controlDeActualizar(i, LISTA("v1.6"));
    assert.match(c, BUSCAR, i.estado);
    assert.ok(!/instalar|Actualizar a/.test(c), `${i.estado}: no ofrece instalar`);
  }
});

test("manejar: la oferta guardada se lee SIN red y sólo si corresponde al registro; la puerta del hogar no lleva control", async (t) => {
  const { ctx: ctxDeHogar, registro, raiz } = await hogar(t);
  // The test runs from a checkout with a .git folder, so the window capability is granted explicitly here.
  const ctx = { ...ctxDeHogar, ventana: true };
  registro(REGISTRO());
  const oferta = (extra = {}) => writeFileSync(join(raiz, "data/version-oferta.json"), JSON.stringify({ formato: 1, modo: "paquete", leida_en: "2026-12-01T10:00:00Z",
    actual: { version: "v1.0.2", commit: "a".repeat(40) }, estado: "lista", version: "v1.1", commit: "b".repeat(40), puede_volver: false, omitidas: [],
    notas: "---\nversion: v1.1\ndesde: v1.0.2\nhasta: " + "b".repeat(40) + "\nfecha: 2026-12-01\n---\n\n# v1.1 — 1 Dec 2026\n\n## What's new\n\n- Something new.\n\n## Fixes\n\n- One fix.\n\nUnder the hood: 1 change you don't see.\n", ...extra }), { mode: 0o600 });
  const pedir = (c) => manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta: {}, cuerpo: {}, ctx: c });
  oferta();
  assert.match((await pedir(ctx)).cuerpo, /<a class="actualizar" href="finco-ventana:instalar\?v=v1\.1"/);
  oferta({ actual: { version: "v1.0.2", commit: "c".repeat(40) } });
  const vieja = (await pedir(ctx)).cuerpo;
  assert.ok(!vieja.includes("Actualizar a") && vieja.includes("finco-ventana:buscar"), "una oferta de otro commit no se muestra");
  oferta();
  assert.ok(!(await pedir({ ...ctx, via: "hogar" })).cuerpo.includes("finco-ventana"));
});
