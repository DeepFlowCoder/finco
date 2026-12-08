// Tests de «fijar el nivel» desde el tablero de la app local (D-9 de la auditoría UX, recibo 0315),
// sobre el hogar SINTÉTICO del tablero:
//   · el tablero ya no manda a la terminal: ni «se fija en la Mac con…» ni un comando en el selector;
//   · el botón «Fijar … como mi nivel» sale sólo para uno de los tres niveles que no rige declarado;
//   · simular NO escribe; el botón de guardar sólo existe tras simular y lleva su TOKEN;
//   · IDENTIDAD app↔terminal: guardar por la pantalla deja el libro BYTE A BYTE como
//     `sh ops/presupuesto.sh declarar` con el mismo porcentaje, y el tablero vuelve ya en ese nivel;
//   · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito;
//   · el contrato de la página es FAIL-CLOSED y su vocabulario es el del acto.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, NIVELES_FIJABLES, VERSION_APP, CLASES_DE_HUECO } from "./app-local/contrato.mjs";
import { NIVELES_DE_AJUSTE } from "./presupuesto-modelo.mjs";
import { botonFijarNivel } from "./tablero-hogar-pantalla.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-nivel-")));
  try {
    await sembrarHogar(join(dirs[0], "l.sqlite"), { raiz: RAIZ, variante: "completo" });
    for (const d of dirs.slice(1)) copyFileSync(join(dirs[0], "l.sqlite"), join(d, "l.sqlite"));
    await fn(...dirs);
  } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};
const app = (dir, extra = {}) => {
  const ctx = {
    rutas: { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {}, ...extra,
  };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const sha = (dir) => createHash("sha256").update(readFileSync(join(dir, "l.sqlite"))).digest("hex");
const declararEnLaTerminal = (dir, pct) => execFileSync("bash", [join(RAIZ, "ops", "presupuesto.sh"), "declarar"], {
  cwd: RAIZ, encoding: "utf8", env: { ...env, FC_DB: join(dir, "l.sqlite"), FC_HOY: HOY }, input: `${pct}\n\n\n`, stdio: ["pipe", "pipe", "pipe"],
});

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const formularios = (html) => [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({ action, dentro }));
const formDe = (html, action) => {
  const f = formularios(html).find((x) => x.action === action);
  assert.ok(f, `no hay formulario ${action}`);
  return f;
};
const ocultos = (dentro) => Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]));
const texto = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const selector = (html) => html.slice(html.indexOf('data-seccion="nivel"'), html.indexOf("</details>", html.indexOf('data-seccion="nivel"')));

/** Mirar un nivel, tocar «Fijar» y simular, como lo haría el capitán. */
function simularDesdeElTablero(p, nombre) {
  const t = p("GET", RUTAS.tablero, {}, { nivel: nombre });
  assert.equal(t.codigo, 200, t.cuerpo);
  const f = formDe(t.cuerpo, RUTAS.nivelSimular);
  assert.deepEqual(ocultos(f.dentro), { nivel: nombre });
  assert.match(f.dentro, new RegExp(botonFijarNivel(nombre)));
  return p("POST", RUTAS.nivelSimular, ocultos(f.dentro));
}

test("el tablero ya no manda a la terminal a fijar el nivel", async () => {
  await conHogar(1, async (dir) => {
    const t = app(dir)("GET", RUTAS.tablero).cuerpo;
    assert.doesNotMatch(texto(t), /se fija en la Mac con|presupuesto\.sh declarar/);
    assert.doesNotMatch(selector(t), /<code>|sh ops\//);
    assert.match(texto(selector(t)), /el nivel por defecto: moderado \. Mirar otro aquí no lo cambia\./);
  });
});

test("el botón «Fijar» sale sólo para un nivel ratificado que no rige declarado; mirar no escribe", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    // Sin declaración, hasta el que rige por defecto se puede fijar (pasa a declarado).
    for (const n of NIVELES_FIJABLES) {
      const s = selector(p("GET", RUTAS.tablero, {}, { nivel: n }).cuerpo);
      assert.equal(formularios(s).length, 1, n);
      assert.match(s, new RegExp(`data-fijar="${n}"`));
    }
    assert.equal(sha(dir), antes, "mirar no escribe");
    declararEnLaTerminal(dir, 60);
    const ya = selector(p("GET", RUTAS.tablero).cuerpo);
    assert.equal(formularios(ya).length, 0, "el nivel declarado que se mira no ofrece fijarse otra vez");
    assert.match(texto(ya), /el nivel declarado: moderado/);
    assert.equal(formularios(selector(p("GET", RUTAS.tablero, {}, { nivel: "agresivo" }).cuerpo)).length, 1);
  });
});

test("simular no escribe y dibuja el antes → después con su TOKEN; el guardar sólo existe tras simular", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    assert.equal(formularios(p("GET", RUTAS.tablero).cuerpo).filter((f) => f.action === RUTAS.nivelGuardar).length, 0);
    const s = simularDesdeElTablero(p, "agresivo");
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.equal(sha(dir), antes, "simular no escribe");
    const panel = texto(s.cuerpo.slice(s.cuerpo.indexOf('data-nivel="simulado"'), s.cuerpo.indexOf('<div class="tablero">')));
    assert.match(panel, /Fijarías agresivo \(30 %\) como tu nivel, desde oct 2026/);
    assert.match(panel, /Tu nivel moderado \(60 %\) · por defecto agresivo \(30 %\) · declarado/);
    assert.match(panel, /Sobra al mes tras las mensualidades \$[\d,.]+ \$[\d,.]+/);
    assert.match(panel, /Libre de deudas [a-z]{3} \d{4} [a-z]{3} \d{4}/);
    const g = ocultos(formDe(s.cuerpo, RUTAS.nivelGuardar).dentro);
    assert.equal(g.nivel, "agresivo");
    assert.match(g.token, /^[0-9a-f]{64}$/);
    assert.match(selector(s.cuerpo), /href="\/tablero\?nivel=agresivo" aria-current="true"/, "la simulación se ve al nivel que se fijaría");
  });
});

test("IDENTIDAD: guardar por la pantalla deja el libro BYTE A BYTE como `sh ops/presupuesto.sh declarar`", async () => {
  for (const { nombre, pct } of NIVELES_DE_AJUSTE) {
    await conHogar(2, async (dirApp, dirMano) => {
      const p = app(dirApp);
      const s = simularDesdeElTablero(p, nombre);
      const r = await p("POST", RUTAS.nivelGuardar, ocultos(formDe(s.cuerpo, RUTAS.nivelGuardar).dentro));
      assert.equal(r.codigo, 200, r.cuerpo);
      assert.match(texto(r.cuerpo), new RegExp(`✓ Tu nivel ahora es ${nombre} \\(${pct} %\\), desde oct 2026`));
      assert.match(selector(r.cuerpo), new RegExp(`href="/tablero\\?nivel=${nombre}" aria-current="true"`), "vuelve al tablero, ya en ese nivel");
      assert.match(texto(selector(r.cuerpo)), new RegExp(`el nivel declarado: ${nombre}`));
      declararEnLaTerminal(dirMano, pct);
      assert.equal(sha(dirApp), sha(dirMano), `${nombre}: la app y la terminal`);
    });
  }
});

test("un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito", async () => {
  await conHogar(1, async (dir) => {
    let corrio = false;
    const p = app(dir, { ejecutar: async () => { corrio = true; return { codigo: 0, stdout: "DECLARADO —" }; } });
    const g = ocultos(formDe(simularDesdeElTablero(p, "agresivo").cuerpo, RUTAS.nivelGuardar).dentro);
    declararEnLaTerminal(dir, 100);
    const huella = sha(dir);
    const r = await p("POST", RUTAS.nivelGuardar, g);
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /data-hueco="simulacion-caducada"|simulacion-caducada/);
    assert.equal(corrio, false, "el hijo ni corre");
    assert.equal(sha(dir), huella);
  });
});

test("negativas: nivel desconocido, ya fijado, método y petición incompleta", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const raro = p("POST", RUTAS.nivelSimular, { nivel: "temerario" });
    assert.equal(raro.codigo, 200);
    assert.match(texto(raro.cuerpo), /✗ No se hizo nada .*conservador, moderado o agresivo/);
    assert.equal(formularios(raro.cuerpo).filter((f) => f.action === RUTAS.nivelGuardar).length, 0);
    declararEnLaTerminal(dir, 30);
    assert.match(texto(p("POST", RUTAS.nivelSimular, { nivel: "agresivo" }).cuerpo), /ese ya es tu nivel/);
    for (const ruta of [RUTAS.nivelSimular, RUTAS.nivelGuardar]) assert.equal(p("GET", ruta).codigo, 405, ruta);
    assert.equal(p("POST", RUTAS.nivelSimular, {}).codigo, 400);
    assert.equal((await p("POST", RUTAS.nivelGuardar, { nivel: "agresivo" })).codigo, 400, "sin token no se guarda");
  });
});

test("contrato: los niveles fijables son los ratificados, y una simulación sin forma no se dibuja", () => {
  assert.deepEqual([...NIVELES_FIJABLES], NIVELES_DE_AJUSTE.map((n) => n.nombre));
  for (const c of ["nivel-rechazado", "nivel-rechazo"]) assert.ok(CLASES_DE_HUECO.includes(c), c);
  const foto = { nivel: { nombre: "moderado", pct: 60, fuente: "por-defecto" }, a_deuda: { centavos: 1 }, libre_en: { mes: "2027-01" } };
  const pag = { version: VERSION_APP, pagina: "tablero", huecos: [], acuse: null, cuerpo: "<div></div>", nivel: { ok: true, token: "a".repeat(64), nivel: "agresivo", pct: 30, desde: "2026-10", antes: foto, despues: foto } };
  assert.deepEqual(validarEstado(pag), []);
  assert.ok(validarEstado({ ...pag, nivel: { ...pag.nivel, token: "x" } }).some((x) => /sin-token/.test(x)));
  assert.ok(validarEstado({ ...pag, nivel: { ...pag.nivel, nivel: "otro" } }).some((x) => /nivel-desconocido/.test(x)));
  assert.ok(validarEstado({ ...pag, nivel: { ...pag.nivel, antes: {} } }).some((x) => /sin-forma/.test(x)));
  assert.ok(validarEstado({ ...pag, nivel: { ok: false, huecos: [], errores: [] } }).some((x) => /rechazo-sin-errores/.test(x)));
});
