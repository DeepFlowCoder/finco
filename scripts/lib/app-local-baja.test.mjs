// Tests de «Dar de baja» desde la ficha en la app local (Altas PR 5, recibo 0314), sobre hogares SINTÉTICOS:
//   · la ficha OFRECE lo que existe y DICE lo que no: una tarjeta se retira y se quita; un préstamo se
//     retira y NO ofrece quitar; una cuenta no tiene baja (ni un control);
//   · simular NO escribe; el botón de guardar sólo existe tras simular y lleva su TOKEN;
//   · IDENTIDAD app↔terminal: retirar, reactivar y quitar por la pantalla dejan el libro y el store
//     BYTE A BYTE como `retirar` · `reactivar` · `quitar-tarjeta --confirmar` tecleados;
//   · quitar BORRA filas: su único botón ES el segundo «sí», y sin él no se escribe nada;
//   · reactivar desde «Retiradas» devuelve el libro de antes y vuelve a su ficha;
//   · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, y el hijo ni corre;
//   · el contrato de la página es FAIL-CLOSED y su vocabulario es el del acto.
//
// TODO ES SINTÉTICO: un hogar armado por la CLI en un temporal; etiquetas e importes inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, ACCIONES_DE_BAJA_APP, VERSION_APP } from "./app-local/contrato.mjs";
import { ACCIONES_DE_BAJA, MOTIVO_DE_RETIRO } from "./acciones/baja.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const HOY = "2026-10-08";
// La siembra va una hora ANTES que el reloj de los hijos: quitar no fecha su baja antes del store.
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };
const envSiembra = { ...env, FC_RELOJ_FIJO: "2026-10-08T16:00:00Z" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
function cli(script, dir, args, { entrada = "", siembra = false, store = script === MANT } = {}) {
  const r = rutasDe(dir);
  const extra = store ? ["--db", r.db, "--store", r.store] : ["--db", r.db];
  return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env: siembra ? envSiembra : env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
}
const S = (dir, args, entrada) => cli(MANT, dir, args, { entrada, siembra: true });

function sembrar(dir) {
  S(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  S(dir, ["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  S(dir, ["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  S(dir, ["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  S(dir, ["set-prestamo", "--etiqueta", "Nomina sint", "--tasa", "14", "--plazo", "30", "--titular", "Dos", "--monto", "-"], "24000\n");
  S(dir, ["set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-"], "3000\n");
  cli(VERIF, dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "limite", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"], { siembra: true });
}
const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-baja-")));
  try { for (const d of dirs) sembrar(d); await fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};

const app = (dir, extra = {}) => {
  const r = rutasDe(dir);
  const ctx = {
    rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy: HOY, apagar() {}, ...extra,
  };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => { const r = rutasDe(dir); return { db: sha(r.db), store: sha(r.store) }; };
function volcado(dir) {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => t.name);
    return Object.fromEntries(tablas.map((t) => [t, db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()]));
  } finally { db.close(); }
}

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({ action, dentro }));
}
const formDe = (html, action, pred = () => true) => {
  const f = formularios(html).find((x) => x.action === action && pred(x));
  assert.ok(f, `no hay formulario ${action}`);
  return f;
};
/** Lo que un navegador manda de un formulario: sus campos, el radio marcado y el botón que se tocó. */
function comoNavegador(dentro) {
  const c = {};
  for (const [, a] of dentro.matchAll(/<input ([^>]*)>/g)) {
    const nombre = a.match(/name="([^"]+)"/)?.[1];
    const tipo = a.match(/type="([^"]+)"/)?.[1];
    if (!nombre || ((tipo === "checkbox" || tipo === "radio") && !/ checked/.test(a))) continue;
    c[desescapar(nombre)] = desescapar(a.match(/value="([^"]*)"/)?.[1] ?? "");
  }
  const boton = dentro.match(/<button [^>]*name="([^"]+)" value="([^"]*)"/);
  if (boton) c[boton[1]] = boton[2];
  return c;
}
/** Abrir la ficha, elegir una baja en «¿Ya no la tienes?» y simularla, como lo haría el capitán. */
function simularDesdeLaFicha(p, entidad, etiqueta, accion) {
  const ficha = p("POST", RUTAS.registroFicha, { entidad, modo: "editar", etiqueta });
  assert.equal(ficha.codigo, 200, ficha.cuerpo);
  const f = formDe(ficha.cuerpo, RUTAS.registroBajaSimular);
  return p("POST", RUTAS.registroBajaSimular, { ...comoNavegador(f.dentro), accion });
}

// ── lo que la ficha ofrece y lo que DICE ─────────────────────────────────────────────────────

test("§BAJA-1 · la ficha de una TARJETA ofrece retirar (elegido) y quitar; la de un PRÉSTAMO no ofrece quitar; una CUENTA no tiene baja", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const t = p("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint" }).cuerpo;
    assert.match(t, /<details class="reg-mas" data-baja="activa"><summary>¿Ya no la tienes\?<\/summary>/);
    const ft = formDe(t, RUTAS.registroBajaSimular);
    assert.match(ft.dentro, /<input type="radio" name="accion" value="retirar" checked><span><b>La cancelé en el banco<\/b>/);
    assert.match(ft.dentro, /<input type="radio" name="accion" value="quitar"><span><b>La di de alta por error<\/b>/);
    assert.deepEqual(comoNavegador(ft.dentro), { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "retirar" }, "la identidad, en el cuerpo");

    const pr = p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint" }).cuerpo;
    const fp = formDe(pr, RUTAS.registroBajaSimular);
    assert.match(fp.dentro, /value="retirar" checked><span><b>Ya lo terminé de pagar<\/b>/);
    assert.doesNotMatch(pr, /value="quitar"/, "la ficha de un préstamo no ofrece quitar: no existe quitar-prestamo");
    assert.match(fp.dentro, /<p class="reg-glosa" data-sin="quitar">Quitar del registro sólo existe para una tarjeta: un préstamo que ya no tienes se retira\.<\/p>/);

    const c = p("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint" }).cuerpo;
    assert.match(c, /data-baja="sin-baja"><summary>¿Ya no la tienes\?<\/summary><div class="reg-mas-cuerpo"><p class="reg-glosa">Una cuenta no tiene baja: no hay forma de retirarla ni de quitarla de tu registro\.<\/p>/);
    assert.doesNotMatch(c, new RegExp(`action="${RUTAS.registroBajaSimular}"`), "una cuenta no tiene ni un control de baja");
    // Un alta no tiene nada que dar de baja.
    assert.doesNotMatch(p("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "alta" }).cuerpo, /data-baja=/);
  });
});

test("§BAJA-2 · simular NO escribe: «Antes de guardar» con lo que cambia en el tablero, y el botón lleva su TOKEN", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = huellas(dir);
    const r = simularDesdeLaFicha(p, "prestamo", "Nomina sint", "retirar");
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.deepEqual(huellas(dir), antes);
    assert.match(r.cuerpo, /<p class="reg-sim-t">Retirarías Nomina sint<\/p>/);
    assert.match(r.cuerpo, /<b>Préstamos que cuentan<\/b><\/span><span class="ad"><span class="antes">2<\/span><span class="fl">→<\/span><span class="desp">1<\/span>/);
    assert.match(r.cuerpo, /<b>Deuda total hoy<\/b>/);
    assert.match(r.cuerpo, /<b>Lugar en el orden de pago<\/b><\/span><span class="ad"><span class="antes">\d\.º de \d<\/span><span class="fl">→<\/span><span class="desp">— fuera del orden<\/span>/);
    const g = formDe(r.cuerpo, RUTAS.registroBajaGuardar);
    const c = comoNavegador(g.dentro);
    assert.match(c.token, /^[0-9a-f]{64}$/);
    assert.deepEqual({ ...c, token: "t" }, { entidad: "prestamo", etiqueta: "Nomina sint", accion: "retirar", token: "t" });
    assert.match(g.dentro, /<button type="submit">Retirar Nomina sint<\/button>/);
    // Sin simular no hay botón de guardar en la ficha.
    assert.doesNotMatch(p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint" }).cuerpo, new RegExp(`action="${RUTAS.registroBajaGuardar}"`));
    // Ni una bandera de la terminal ni una identidad en una URL.
    assert.doesNotMatch(r.cuerpo.replace(/<style>[\s\S]*?<\/style>/g, ""), /--[a-z]/);
    for (const [, href] of r.cuerpo.matchAll(/href="([^"]*)"/g)) {
      assert.doesNotMatch(href, /\?|sint/, href);
    }
  });
});

// ── identidad app ↔ terminal ─────────────────────────────────────────────────────────────────

test("§BAJA-3 · IDENTIDAD: retirar por la pantalla ≡ `retirar` tecleado; vuelve a Tu registro con su acuse y la cosa en «Retiradas»", async () => {
  await conHogar(2, async (pantalla, mano) => {
    const p = app(pantalla);
    const g = formDe(simularDesdeLaFicha(p, "tarjeta", "Alfa sint", "retirar").cuerpo, RUTAS.registroBajaGuardar);
    const r = await p("POST", RUTAS.registroBajaGuardar, comoNavegador(g.dentro));
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="acuse" role="status">✓ Retiraste Alfa sint: ya no cuenta en tu tablero\./);
    assert.match(r.cuerpo, /data-retirada="tarjeta\|Alfa sint"/);

    cli(MANT, mano, ["retirar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--motivo", MOTIVO_DE_RETIRO.tarjeta], { store: false });
    assert.deepEqual(volcado(pantalla), volcado(mano));
    assert.deepEqual(huellas(pantalla), huellas(mano), "el libro y el store, byte a byte");
  });
});

test("§BAJA-4 · reactivar desde «Retiradas»: simula, guarda ≡ `reactivar` tecleado, vuelve a su ficha y el libro es el de antes", async () => {
  await conHogar(2, async (pantalla, mano) => {
    const original = volcado(pantalla);
    for (const d of [pantalla, mano]) cli(MANT, d, ["retirar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });
    const p = app(pantalla);
    const lista = p("GET", RUTAS.registro).cuerpo;
    const f = formDe(lista, RUTAS.registroBajaSimular, (x) => /Nomina sint/.test(x.dentro));
    assert.deepEqual(comoNavegador(f.dentro), { entidad: "prestamo", etiqueta: "Nomina sint", accion: "reactivar" });
    const s = p("POST", RUTAS.registroBajaSimular, comoNavegador(f.dentro));
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.match(s.cuerpo, /<p class="k-ceja">Préstamo · retirada<\/p>/);
    assert.match(s.cuerpo, /<p class="reg-sim-t">Reactivarías Nomina sint<\/p>/);
    assert.match(s.cuerpo, /<b>Préstamos que cuentan<\/b><\/span><span class="ad"><span class="antes">1<\/span><span class="fl">→<\/span><span class="desp">2<\/span>/);
    const r = await p("POST", RUTAS.registroBajaGuardar, comoNavegador(formDe(s.cuerpo, RUTAS.registroBajaGuardar).dentro));
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="acuse" role="status">✓ Reactivaste Nomina sint: vuelve a contar en tu tablero\.<\/div>/);
    assert.match(r.cuerpo, /<h1>Ver todos los datos · Nomina sint<\/h1>/, "vuelve a su ficha");

    cli(MANT, mano, ["reactivar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });
    assert.deepEqual(volcado(pantalla), volcado(mano));
    assert.deepEqual(huellas(pantalla), huellas(mano));
    assert.deepEqual(volcado(pantalla), original, "reactivar devuelve lo retirado: el libro, fila por fila, como estaba");
  });
});

test("§BAJA-5 · QUITAR borra filas: dice qué borra, su único botón ES el segundo «sí»; sin él, nada; con él ≡ `quitar-tarjeta --confirmar`", async () => {
  await conHogar(2, async (pantalla, mano) => {
    const p = app(pantalla);
    const s = simularDesdeLaFicha(p, "tarjeta", "Alfa sint", "quitar");
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.match(s.cuerpo, /<p class="reg-sim-t">Quitarías Alfa sint de tu registro<\/p>/);
    assert.match(s.cuerpo, /<div class="reg-pierde" role="note" data-hueco="quitar-borra"><p class="reg-pierde-t">⚠ Esto borra filas<\/p>/);
    assert.match(s.cuerpo, /<li>Sus marcas de papel: Límite\.<\/li>/);
    const g = formDe(s.cuerpo, RUTAS.registroBajaGuardar);
    assert.match(g.dentro, /<button type="submit" name="segundo_si" value="1">Sí, quitar Alfa sint y borrar sus filas<\/button>/);

    // Sin el segundo «sí» (un POST que no viene del botón): nada se escribe y se dice por qué.
    const h0 = huellas(pantalla);
    const { segundo_si: _, ...sinSi } = comoNavegador(g.dentro);
    const no = await p("POST", RUTAS.registroBajaGuardar, sinSi);
    assert.equal(no.codigo, 400);
    assert.match(no.cuerpo, /data-hueco="quitar-borra"/);
    assert.deepEqual(huellas(pantalla), h0);

    const r = await p("POST", RUTAS.registroBajaGuardar, comoNavegador(g.dentro));
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="acuse" role="status">✓ Quitaste Alfa sint de tu registro\.<\/div>/);
    cli(MANT, mano, ["quitar-tarjeta", "--etiqueta", "Alfa sint", "--confirmar"]);
    assert.deepEqual(volcado(pantalla), volcado(mano));
    assert.deepEqual(huellas(pantalla), huellas(mano), "el libro y el store, byte a byte");
  });
});

// ── caducidad y negativas ────────────────────────────────────────────────────────────────────

test("§BAJA-6 · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, y el hijo ni corre", async () => {
  await conHogar(1, async (dir) => {
    let corrio = false;
    const p = app(dir, { ejecutar: async () => { corrio = true; return { codigo: 0, stdout: "" }; } });
    const g = comoNavegador(formDe(simularDesdeLaFicha(p, "tarjeta", "Alfa sint", "retirar").cuerpo, RUTAS.registroBajaGuardar).dentro);
    cli(MANT, dir, ["retirar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });
    const r = await p("POST", RUTAS.registroBajaGuardar, g);
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(corrio, false);
  });
});

test("§BAJA-7 · lo que no existe se niega por su nombre: quitar un préstamo, la baja de una cuenta, una ficha que no está; por GET, 405", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const h0 = huellas(dir);
    const qp = p("POST", RUTAS.registroBajaSimular, { entidad: "prestamo", etiqueta: "Familiar sint", accion: "quitar" });
    assert.match(qp.cuerpo, /<li data-error="quitar-solo-tarjeta">quitar del registro sólo existe para una tarjeta/);
    assert.doesNotMatch(qp.cuerpo, new RegExp(`action="${RUTAS.registroBajaGuardar}"`));
    const cu = p("POST", RUTAS.registroBajaSimular, { entidad: "cuenta", etiqueta: "Cheques sint", accion: "retirar" });
    assert.match(cu.cuerpo, /<li data-error="entidad-sin-baja">/);
    const no = p("POST", RUTAS.registroBajaSimular, { entidad: "tarjeta", etiqueta: "Nadie sint", accion: "retirar" });
    assert.equal(no.codigo, 409);
    assert.match(no.cuerpo, /data-hueco="ficha-no-esta"/);
    for (const ruta of [RUTAS.registroBajaSimular, RUTAS.registroBajaGuardar]) assert.equal(p("GET", ruta).codigo, 405, ruta);
    assert.equal(p("POST", RUTAS.registroBajaSimular, { entidad: "tarjeta", etiqueta: "Alfa sint" }).codigo, 400);
    assert.equal((await p("POST", RUTAS.registroBajaGuardar, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "retirar" })).codigo, 400, "sin token no se guarda");
    assert.deepEqual(huellas(dir), h0);
  });
});

test("§BAJA-8 · el contrato de «baja» es FAIL-CLOSED y su vocabulario es el del acto", () => {
  assert.deepEqual([...ACCIONES_DE_BAJA_APP], [...ACCIONES_DE_BAJA]);
  const opciones = { baja: true, retirada: false, etiqueta: "T", retirar: { ok: true }, quitar: { ok: false, motivo: "tiene-documentos-ligados", glosa: "ya tiene estados de cuenta" } };
  const pag = { version: VERSION_APP, pagina: "baja", huecos: [], entidad: "tarjeta", etiqueta: "T", accion: "retirar", opciones, campos: null, simulacion: null };
  assert.deepEqual(validarEstado(pag), []);
  assert.ok(validarEstado({ ...pag, accion: "borrar" }).some((x) => /accion-desconocida/.test(x)));
  assert.ok(validarEstado({ ...pag, opciones: { ...opciones, quitar: { ok: false } } }).some((x) => /baja-quitar-sin-glosa/.test(x)));
  assert.ok(validarEstado({ ...pag, simulacion: { ok: true, token: "x", huecos: [] } }).some((x) => /sin-token/.test(x)));
  assert.ok(validarEstado({ ...pag, simulacion: { ok: false, huecos: [], errores: [] } }).some((x) => /rechazo-sin-errores/.test(x)));
});
