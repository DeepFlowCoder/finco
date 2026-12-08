// app-local-buscar.test — «Búscalo en tu estado de <mes>» (D4 del capitán 2026-12-01, recibo 0427).
//
// Se mide la PROMESA de D4 de punta a punta, por el MISMO camino que el capitán: el estado ya cargado se
// abre desde Poner al día, se elige el renglón del pago mínimo, se simula (sin escribir), se guarda (el
// lector aprende la regla de su banco y el dato queda con papel, fechado con su estado) y el estado del
// MES SIGUIENTE llena el mínimo solo al cargarse. Un banco donde el renglón no sirve de ancla dice por qué
// y ofrece «Lo veo en la app de mi banco».
//
// NADA REAL SE TOCA: libro, store, perfiles y estados viven en `mkdtemp` (estados BBVA SINTÉTICOS con un
// renglón «Pago mínimo» inventado); etiquetas y montos son inventados.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { openLedger, leerTarjetas, leerVerificaciones } from "./ledger.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, CAMPOS_DE_BUSCAR_APP, PASOS_DE_BUSCAR } from "./app-local/contrato.mjs";
import { CAMPOS_BUSCABLES } from "./acciones/buscar-en-estado.mjs";
import { CAMPOS_BUSCABLES_EN_ESTADO } from "./app-local/pantallas/registro.mjs";
import { correr } from "./verificar-receptor.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const INGESTA = join(RAIZ, "scripts", "ingesta-pdf.mjs");
const HOY = "2026-11-20";

// El reloj de ESTA prueba queda fijo (el patrón de `app-local-huecos.test.mjs`): los hijos lo heredan por
// NODE_OPTIONS y este proceso lo congela importando el preload.
const RELOJ = join(RAIZ, "tests", "herramientas", "reloj-fijo.mjs");
process.env.FC_RELOJ_FIJO = `${HOY}T17:00:00Z`;
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
await import(pathToFileURL(RELOJ).href);

let TMP, DB, STORE, ESTADOS, PERFILES;

/** Un estado BBVA sintético del mes `tok` (p. ej. NOV-2026) con renglones «Pago mínimo» inventados. */
const BBVA = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
function estadoBbva(tok, minimos) {
  const filas = minimos.map((m, i) => {
    const y = (420 + i * 14).toFixed(6), y1 = (429 + i * 14).toFixed(6);
    return `<word xMin="24.000000" yMin="${y}" xMax="50.000000" yMax="${y1}">Pago</word><word xMin="56.000000" yMin="${y}" xMax="100.000000" yMax="${y1}">mínimo</word><word xMin="400.000000" yMin="${y}" xMax="440.000000" yMax="${y1}">${m}</word>`;
  }).join("");
  return Buffer.from(pdfDeTexto(parseFixture(BBVA.replace(/ENE-2026/g, tok).replace(/(<\/page>)/, `${filas}$1`))));
}

const mantener = (...args) => execFileSync(process.execPath, [MANTENIMIENTO, ...args, "--db", DB, "--store", STORE], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
/** Carga un estado al libro por la ingesta de siempre, con el reloj del día dado. */
function ingerir(ruta, institucion, periodo, hoy = HOY, perfil = null) {
  const r = spawnSync(process.execPath, [INGESTA, "--file", ruta, "--institucion", institucion, "--periodo", periodo, "--db", DB, "--perfiles", PERFILES, ...(perfil ? ["--perfil", perfil] : [])],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_RELOJ_FIJO: `${hoy}T17:00:00Z` } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout;
}

const ctx = (extra = {}) => ({
  rutas: {
    db: DB, local: join(TMP, "local.json"), store: join(TMP, "recl.json"), sesion: join(TMP, "ses.json"),
    taxonomia: join(RAIZ, "taxonomy.json"), sesiones: STORE, estados: ESTADOS, perfiles: PERFILES,
  },
  hoy: HOY, apagar() {}, ...extra,
});
const pedir = (metodo, ruta, { consulta = {}, cuerpo = {}, ...extra } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx: ctx(extra) });

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#124;": "|" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|#124);/g, (m) => DESESC[m]);
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action, dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
  }));
}
const formDe = (html, action, pred = () => true) => {
  const f = formularios(html).find((x) => x.action === action && pred(x));
  assert.ok(f, `no hay formulario ${action}`);
  return f;
};
const enviar = (form, extra = {}, opts = {}) => pedir("POST", form.action, { cuerpo: { ...form.ocultos, ...extra }, ...opts });
/** El índice del renglón cuyo texto dice «Pago mínimo». */
const indiceDelMinimo = (html) => html.match(/<input type="radio" name="indice" value="(\d+)" required><span><b>[^<]+<\/b><span class="bus-ctx">Pago mínimo<\/span>/)?.[1];
const tarjeta = (etiqueta) => { const db = openLedger(DB); try { return leerTarjetas(db).find((t) => t.etiqueta === etiqueta) ?? null; } finally { db.close(); } };
const marca = (etiqueta, campo) => { const db = openLedger(DB); try { return leerVerificaciones(db).find((v) => v.etiqueta === etiqueta && v.campo === campo) ?? null; } finally { db.close(); } };
const perfiles = () => JSON.parse(readFileSync(PERFILES, "utf8"));

before(() => {
  TMP = mkdtempSync(join(tmpdir(), "app-buscar-"));
  DB = join(TMP, "ledger.sqlite");
  STORE = join(TMP, "sesiones.jsonl");
  ESTADOS = join(TMP, "estados");
  PERFILES = join(TMP, "perfiles.json");
  writeFileSync(PERFILES, '{"version":1,"emisores":{}}');
  // «Azul sint»: carpeta plana `bbva`, corte el 12. «Verde sint»: su subcarpeta, con un estado que imprime
  // DOS renglones «Pago mínimo» (ninguno deja anclar la regla de forma única).
  mantener("set-tarjeta", "--etiqueta", "Azul sint", "--saldo", "100.00", "--institucion", "bbva", "--corte", "12");
  mantener("set-tarjeta", "--etiqueta", "Verde sint", "--saldo", "100.00", "--institucion", "bbva/Verde sint", "--corte", "12");
  mkdirSync(join(ESTADOS, "bbva", "Verde sint"), { recursive: true });
  writeFileSync(join(ESTADOS, "bbva", "2026-11-azul.pdf"), estadoBbva("NOV-2026", ["$85.00"]));
  writeFileSync(join(ESTADOS, "bbva", "Verde sint", "2026-11-verde.pdf"), estadoBbva("NOV-2026", ["$40.00", "$45.00"]));
  // Un PDF de la carpeta que NO está cargado: jamás se ofrece (el que se abre es el CARGADO).
  writeFileSync(join(ESTADOS, "bbva", "2026-12-sin-cargar.pdf"), estadoBbva("DIC-2026", ["$99.00"]));
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test("§BUS-0 · los vocabularios se cruzan: acto, contrato y pantalla buscan lo mismo; las rutas tienen la clase de Huecos", () => {
  assert.deepEqual([...CAMPOS_BUSCABLES], [...CAMPOS_DE_BUSCAR_APP]);
  assert.deepEqual([...CAMPOS_BUSCABLES], [...CAMPOS_BUSCABLES_EN_ESTADO]);
  assert.deepEqual([...PASOS_DE_BUSCAR], ["renglones", "sin-renglones", "simulacion"]);
  assert.equal(claseDeRuta("POST", RUTAS.registroBuscar), claseDeRuta("POST", RUTAS.huecosCandidatos));
  assert.equal(claseDeRuta("POST", RUTAS.registroBuscarGuardar), claseDeRuta("POST", RUTAS.huecosGuardar));
});

test("§BUS-1 · sin regla, la ingesta lo DICE y no inventa el mínimo (la vista de P4 se mide en `inicio-por-cuenta.test.mjs`)", () => {
  const out = ingerir(join(ESTADOS, "bbva", "2026-11-azul.pdf"), "bbva", "2026-11");
  assert.match(out, /lectura del pago mínimo: NO \[perfil-sin-regla\] \(Azul sint\) — el lector todavía no sabe dónde imprime este banco el pago mínimo/);
  assert.doesNotMatch(out, /85\.00/, "la ingesta no imprime el mínimo");
  assert.equal(tarjeta("Azul sint").pago_minimo_centavos ?? null, null);
});

test("§BUS-2 · abrir lee los renglones del estado CARGADO (no del PDF sin cargar) y no escribe nada", async () => {
  const antes = readFileSync(PERFILES, "utf8");
  const r = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Azul sint", campo: "pago_minimo" } });
  assert.equal(r.codigo, 200, r.cuerpo);
  assert.match(r.cuerpo, /Búscalo en tu estado de nov 2026/);
  assert.match(r.cuerpo, /2026-11-azul\.pdf · ya cargado/);
  assert.ok(indiceDelMinimo(r.cuerpo), "el renglón del pago mínimo está entre los que se ofrecen");
  assert.doesNotMatch(r.cuerpo, /\$99\.00/, "el PDF sin cargar no se abre");
  assert.match(r.cuerpo, /Lo veo en la app de mi banco/);
  assert.equal(readFileSync(PERFILES, "utf8"), antes);
});

test("§BUS-3 · elegir, simular (sin escribir) y guardar: el lector aprende la regla de su banco y el mínimo queda con papel, fechado con su corte", async () => {
  const abierto = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Azul sint", campo: "pago_minimo" } });
  const sim = await enviar(formDe(abierto.cuerpo, RUTAS.registroBuscarSimular), { indice: indiceDelMinimo(abierto.cuerpo) });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  assert.match(sim.cuerpo, /Revisa antes de guardar/);
  assert.match(sim.cuerpo, /el renglón que elegiste \(<b>\$85\.00<\/b>\)/);
  assert.match(sim.cuerpo, /los meses siguientes se llenan solos/);
  assert.deepEqual(perfiles().emisores, {}, "simular no aprende nada");
  assert.equal(tarjeta("Azul sint").pago_minimo_centavos ?? null, null, "simular no escribe");
  const guardado = await enviar(formDe(sim.cuerpo, RUTAS.registroBuscarGuardar));
  assert.equal(guardado.codigo, 200, guardado.cuerpo);
  assert.match(guardado.cuerpo, /✓ Pago mínimo de Azul sint: leído de tu estado de nov 2026\. El lector ya sabe dónde lo imprime tu banco/);
  assert.deepEqual(perfiles().emisores.bbva.reglas.map((x) => [x.campo, x.ancla, x.tipo]), [["pago_minimo", "pago minimo", "IMPORTE"]]);
  assert.equal(tarjeta("Azul sint").pago_minimo_centavos, 8500, "el valor que se VIO es el que quedó");
  assert.deepEqual([marca("Azul sint", "pago_minimo")?.fuente, marca("Azul sint", "pago_minimo")?.verificado_en], ["estado-de-cuenta", "2026-11-12"],
    "con papel, fechado con el corte de su estado (no con hoy)");
  assert.doesNotMatch(guardado.cuerpo, /Falta el pago mínimo/, "Poner al día ya no lo pide");
});

test("§BUS-4 · el estado del MES SIGUIENTE llena el mínimo solo al cargarse (la promesa de D4)", () => {
  const ruta = join(ESTADOS, "bbva", "2026-12-azul.pdf");
  writeFileSync(ruta, estadoBbva("DIC-2026", ["$90.00"]));
  const out = ingerir(ruta, "bbva", "2026-12", "2026-12-20");
  assert.match(out, /lectura del pago mínimo: Azul sint\.pago_minimo ← estado 2026-12 \(regla aprendida, fuente=estado-de-cuenta, fechada con el estado, no con hoy\) → del documento/);
  assert.doesNotMatch(out, /90\.00/, "leak-safe: la ingesta no imprime el mínimo");
  assert.equal(tarjeta("Azul sint").pago_minimo_centavos, 9000);
  assert.deepEqual([marca("Azul sint", "pago_minimo")?.fuente, marca("Azul sint", "pago_minimo")?.verificado_en], ["estado-de-cuenta", "2026-12-12"]);
});

test("§BUS-5 · un banco donde el renglón no deja anclar la regla: se dice ANTES de guardar, no se escribe nada y queda «Lo veo en la app de mi banco»", async () => {
  // La subcarpeta no nombra un lector (`claveDePerfil` lee el 2.º segmento): el perfil se dice explícito.
  ingerir(join(ESTADOS, "bbva", "Verde sint", "2026-11-verde.pdf"), "bbva/Verde sint", "2026-11", HOY, "bbva");
  const reglas = JSON.stringify(perfiles());
  const abierto = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Verde sint", campo: "pago_minimo" } });
  assert.equal(abierto.codigo, 200, abierto.cuerpo);
  const i = indiceDelMinimo(abierto.cuerpo);
  const sim = await enviar(formDe(abierto.cuerpo, RUTAS.registroBuscarSimular), { indice: i });
  assert.equal(sim.codigo, 409, sim.cuerpo);
  assert.match(sim.cuerpo, /ese renglón no sirve para aprender dónde imprime tu banco el pago mínimo/);
  assert.match(sim.cuerpo, /ancla-ambigua/, "dice la categoría del rechazo, no el renglón");
  assert.ok(formularios(sim.cuerpo).some((x) => x.action === RUTAS.registroFicha && x.ocultos.etiqueta === "Verde sint" && x.ocultos.campo === "pago_minimo" && /Lo veo en la app de mi banco/.test(x.dentro)));
  assert.ok(!formularios(sim.cuerpo).some((x) => x.action === RUTAS.registroBuscarGuardar), "sin ancla no hay botón de guardar");
  assert.equal(JSON.stringify(perfiles()), reglas, "no se aprendió nada");
  assert.equal(tarjeta("Verde sint").pago_minimo_centavos ?? null, null, "no se escribió nada");
});

test("§BUS-6 · guardar exige el token de lo simulado; el documento que cambia o un dato ya cerrado se niegan nombrados", async () => {
  // Un dato que ya no está por verificar (Azul quedó con papel en §BUS-3/4) vuelve a Poner al día.
  const cerrado = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Azul sint", campo: "pago_minimo" } });
  assert.equal(cerrado.codigo, 409);
  assert.match(cerrado.cuerpo, /ese dato ya no está por verificar/);
  // Otro campo no se busca desde aquí.
  const otro = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Verde sint", campo: "tasa" } });
  assert.equal(otro.codigo, 400);
  assert.match(otro.cuerpo, /sólo el pago mínimo/);
  // Un token que no es el de lo simulado no escribe. (El ancla se re-prueba por un hijo que acepta: lo
  // que se mide acá es la comparación del token.)
  const acepta = async (args, opts) => (args.includes("--dry-run") ? { ok: true, salida: "", stdout: "", stderr: "", codigo: 0 } : correr(args, opts));
  const abierto = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Verde sint", campo: "pago_minimo" } });
  const sim = await enviar(formDe(abierto.cuerpo, RUTAS.registroBuscarSimular), { indice: indiceDelMinimo(abierto.cuerpo) }, { ejecutar: acepta });
  assert.equal(sim.codigo, 200, sim.cuerpo);
  const g = formDe(sim.cuerpo, RUTAS.registroBuscarGuardar);
  const malo = await enviar(g, { token: "0".repeat(64) }, { ejecutar: acepta });
  assert.equal(malo.codigo, 409);
  assert.match(malo.cuerpo, /simulaci/);
  assert.equal(tarjeta("Verde sint").pago_minimo_centavos ?? null, null);
  // La huella de otro documento: `documento-cambio`, nada escrito.
  const cambiada = await enviar(formDe(abierto.cuerpo, RUTAS.registroBuscarSimular), { indice: indiceDelMinimo(abierto.cuerpo), huella: "f".repeat(64) }, { ejecutar: acepta });
  assert.match(cambiada.cuerpo, /el documento cambió desde que elegiste/);
});

test("§BUS-7 · cada pantalla cumple su contrato y habla en tú, sin ids de campo", async () => {
  const abierto = await pedir("POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Verde sint", campo: "pago_minimo" } });
  const leido = abierto.cuerpo.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "\n");
  assert.doesNotMatch(leido, /pago_minimo|vos |tenés|podés/);
  assert.deepEqual(validarEstado({ version: 1, pagina: "buscar", entidad: "tarjeta", etiqueta: "X", campo: "pago_minimo", paso: "simulacion", mes: "2026-11", simulacion: { token: "a".repeat(64), indice: 1, huella: "b".repeat(64) }, huecos: [], acuse: null })
    .filter((x) => x.startsWith("buscar")), []);
  assert.ok(validarEstado({ version: 1, pagina: "buscar", entidad: "tarjeta", etiqueta: "X", campo: "tasa", paso: "renglones", mes: "2026-11", renglones: { huella: "z", lista: [] }, huecos: [], acuse: null })
    .some((x) => x.startsWith("buscar:campo-desconocido")));
});
