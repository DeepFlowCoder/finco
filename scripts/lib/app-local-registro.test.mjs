// Tests de «Tu registro» y la ficha en la app local (Altas PR 3, recibo 0312), sobre hogares SINTÉTICOS:
//   · las rutas: la lista es GET sin identidad; abrir, simular y guardar son POST con la identidad en
//     el CUERPO (ninguna etiqueta en una URL);
//   · simular NO escribe; el botón de guardar sólo existe tras simular y lleva su TOKEN;
//   · IDENTIDAD app↔terminal: un alta por la pantalla deja el libro y el store BYTE A BYTE como la CLI
//     tecleada a mano (`set-*` sin fuente + un `verificar marcar` por papel);
//   · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, y el hijo ni corre;
//   · «No se guardó»: cada error en SU dato (por celda) y la lista entera arriba;
//   · la vista no juzga, no trae nada de afuera, habla en «tú» y nombra para personas;
//   · el contrato de las dos páginas es FAIL-CLOSED y sus vocabularios son los del acto.
//
// TODO ES SINTÉTICO: un hogar armado por la CLI en un temporal; etiquetas e importes inventados.
import { accountRows, accountName, accountRow } from "../../tests/herramientas/account-rows.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { manejar, pedidoDeCuerpo } from "./app-local/app.mjs";
import { RUTAS, validarEstado, ENTIDADES_DE_FICHA, MODOS_DE_FICHA, ESTADOS_DE_ORIGEN, VERSION_APP } from "./app-local/contrato.mjs";
import { ENTIDADES_DE_REGISTRO, MODOS } from "./acciones/registro.mjs";
import { SIMBOLO_DE_ESTADO } from "./verificacion.mjs";
import { openLedger, insertEstado, upsertAsercion } from "./ledger.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const HOY = "2026-10-08";
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
function cli(script, dir, args, entrada = "") {
  const r = rutasDe(dir);
  const extra = script === MANT ? ["--db", r.db, "--store", r.store] : ["--db", r.db];
  return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
}
const M = (dir, args, entrada) => cli(MANT, dir, args, entrada);
const V = (dir, args) => cli(VERIF, dir, args);

function sembrar(dir) {
  M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  M(dir, ["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  M(dir, ["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  M(dir, ["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  M(dir, ["set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-"], "3000\n");
  V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "limite", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"]);
}
const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-registro-")));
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
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action, dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
  }));
}
/** The options of ONE select, so an option of a neighbouring control never satisfies a check. */
const pickerOptions = (html, name) => html.match(new RegExp(`<select[^>]*name="${name.replace(".", "\\.")}">([^]*?)</select>`))?.[1] ?? "";
const pickerOpening = (html, id) => html.match(new RegExp(`<select id="${id}"[^>]*>`))?.[0] ?? "";
const formDe = (html, action, pred = () => true) => {
  const f = formularios(html).find((x) => x.action === action && pred(x));
  assert.ok(f, `no hay formulario ${action}`);
  return f;
};

const ALTA = {
  entidad: "prestamo", modo: "alta", etiqueta: "Auto sint", interes: "cobra",
  "v.monto": "$96,000.00", "f.monto": "portal", "v.tasa": "18.5", "f.tasa": "contrato", "v.plazo": "36", "f.plazo": "contrato",
  "v.titular": "Dos", "v.dia-pago": "12", "fecha.contrato": "2025-03-14", "fecha.estado-de-cuenta": "",
};

test("0408: app bancaria en cada selector bancario; portal fechado hoy por el resolvedor", async () => {
  await conHogar(1, async (dir) => {
    const pedir = app(dir);
    for (const [entidad, etiqueta] of [["tarjeta", "Alfa sint"], ["prestamo", "Familiar sint"], ["cuenta", "Cheques sint"]]) {
      const ficha = pedir("POST", RUTAS.registroFicha, { entidad, modo: "editar", etiqueta });
      const selects = [...ficha.cuerpo.matchAll(/<select[^>]*name="f\.([^"]+)">([^]*?)<\/select>/g)];
      assert.equal(selects.length, 0, "PP8: una ficha sin cambios no pide fuentes");

    }
    const antes = huellas(dir);
    const pedido = { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "31000", "f.limite": "portal", "v.saldo": "9100", "f.saldo": "portal" };
    const vieja = pedir("POST", RUTAS.registroSimular, { ...pedido, "fecha.portal": "2026-10-01" });
    assert.doesNotMatch(vieja.cuerpo, /action="\/registro\/guardar"/);
    const sim = pedir("POST", RUTAS.registroSimular, pedido);
    assert.equal(sim.codigo, 200);
    assert.match(sim.cuerpo, /action="\/registro\/guardar"/);
    assert.deepEqual(huellas(dir), antes);
    const guardado = await pedir("POST", RUTAS.registroGuardar, formDe(sim.cuerpo, RUTAS.registroGuardar).ocultos);
    assert.equal(guardado.codigo, 200);
    const tablas = volcado(dir);
    const observacion = Object.values(tablas).flat().find((o) => o.campo === "limite" && o.fuente === "portal");
    assert.ok(observacion);
    assert.equal(observacion.efectivo_en, HOY);
    assert.equal(observacion.origen, "respuesta");
    const saldo = Object.values(tablas).flat().find((o) => o.campo === "saldo" && o.fuente === "portal");
    assert.equal(saldo.efectivo_en, HOY);
    assert.equal(saldo.origen, "respuesta");
  });
});

// ── las rutas y la lista ─────────────────────────────────────────────────────────────────────

test("§REG-1 · GET /registro: lo que el tablero pide arriba, las tres listas, y TODA identidad viaja en el cuerpo de un POST", async () => {
  await conHogar(1, async (dir) => {
    const r = app(dir)("GET", RUTAS.registro);
    assert.equal(r.codigo, 200, r.cuerpo);
    for (const p of [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i]) assert.doesNotMatch(r.cuerpo.replace(ETIQUETAS_DE_APP, ""), p);
    for (const [, href] of r.cuerpo.matchAll(/href="([^"]*)"/g)) {
      if (href.startsWith(`${RUTAS.registro}?tablero=`)) assert.match(href, /^\/registro\?tablero=[A-Za-z0-9%()-]+#confirmar-un-dato$/, "el filtro del paso es un token del tablero, jamás un nombre");
      else if (href.startsWith(`${RUTAS.registro}?volumen=`)) assert.equal(href, "/registro?volumen=comprobar#tus-datos", "the volume check is one fixed token, never a name");
      else if (href.startsWith(`${RUTAS.registro}?`)) assert.match(href, /^\/registro\?de=(todo|los-dos|por-asignar|persona-\d+)$/, "el filtro de I2 es un token, jamás un nombre");
      else if (href.startsWith(`${RUTAS.estados}?`)) assert.match(href, /^\/estados\?cuenta=[0-9a-f]{64}&amp;de=(todo|los-dos|por-asignar|persona-\d+)$/, "PP5: clave opaca, sin etiqueta");
      else if (href.startsWith(`${RUTAS.anotar}?`)) assert.equal(href, "/anotar?via=csv");
      else assert.doesNotMatch(href, /\?|sint/, href);
    }
    // Continuing opens the account step by POST: the account label must not enter the URL.
    const fila = accountRow(r.cuerpo, "Familiar sint");
    assert.match(fila, /<form method="post" action="\/registro\/confirmar"><input type="hidden" name="entidad" value="prestamo"><input type="hidden" name="etiqueta" value="Familiar sint">/);
    assert.doesNotMatch(fila, /action="\/registro\/ficha"/);
    // FIC-17 pieza 2: ya no hay panel «lo que el tablero te pide» ni etiquetas de conteo: una cuenta lleva UN número.
    assert.doesNotMatch(r.cuerpo, /data-pide=|Lo que el tablero te pide|sin papel · \d+ vacío/);
    // Abrir y agregar por cada clase.
    for (const ent of ["prestamo", "tarjeta", "cuenta"]) formDe(r.cuerpo, RUTAS.registroFicha, (f) => f.ocultos.entidad === ent && f.ocultos.modo === "alta");
    formDe(r.cuerpo, RUTAS.registroFicha, (f) => f.ocultos.etiqueta === "Cheques sint" && !f.ocultos.campo);
    // El conteo de cada cosa (✓ el límite de Alfa lo confirma su estado).
    assert.match(r.cuerpo, /data-ficha="tarjeta\|Alfa sint"/);
    assert.match(r.cuerpo, /<span class="reg-estrella" title="va primero">★<\/span> Familiar sint/);
    assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.registroGuardar}"`), "la lista no guarda nada");
  });
});

test("§REG-2 · las rutas de la ficha son POST: por GET, 405; pedido incompleto, 400; una ficha que no está, 409 nombrado", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    for (const ruta of [RUTAS.registroFicha, RUTAS.registroSimular, RUTAS.registroGuardar]) assert.equal(p("GET", ruta).codigo, 405, ruta);
    assert.equal(p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar" }).codigo, 400);
    const no = p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Nadie sint" });
    assert.equal(no.codigo, 409);
    assert.match(no.cuerpo, /data-hueco="ficha-no-esta"/);
    assert.equal((await p("POST", RUTAS.registroGuardar, { entidad: "prestamo", modo: "alta" })).codigo, 400, "sin token no se guarda");
  });
});

test("§REG-3 · la ficha: cada dato con su ORIGEN, «de dónde» sólo con sus papeles y SIN preselección; el dato pedido arriba", async () => {
  await conHogar(1, async (dir) => {
    const r = app(dir)("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint" });
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /data-campo="limite">[\s\S]*?<span class="reg-ok">✓<\/span> estado de cuenta, <span title="1 de octubre de 2026">1 oct<\/span>/);
    assert.match(r.cuerpo, /data-campo="saldo">[\s\S]*?sin papel todavía/);
    assert.match(r.cuerpo, /data-campo="titular">[\s\S]*?tu palabra · no lleva papel/);
    assert.doesNotMatch(r.cuerpo, /name="f\./, "PP8: fuentes sólo después de cambiar");
    assert.doesNotMatch(r.cuerpo, /name="fecha\./, "sin papel seleccionado no pide fechas");
    assert.doesNotMatch(r.cuerpo, /Pendientes de esta ficha|class="reg-cifra">\d+ de \d+/);
    assert.match(r.cuerpo, /Ver todos los datos/);
    assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.registroGuardar}"`), "sin simular no hay botón de guardar");
    assert.match(r.cuerpo, /<div class="vacio"><b>Nada se guarda todavía\.<\/b>/);
    // Abierta desde «Completar»: el dato pedido arriba, en su caja, con el porqué.
    const c = app(dir)("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint", campo: "dia_pago" });
    assert.match(c.cuerpo, /<div class="reg-campo reg-pide"[^>]*data-campo="dia-pago"><span class="reg-pide-t">El tablero te lo pide · sin día, va «sin fecha»/);
    assert.doesNotMatch(c.cuerpo, /<span class="reg-cifra">\d+ de \d+<\/span>/);
  });
});

test("PP8: fuente sólo en el cambio y fecha sólo tras elegir un papel; simular conserva los bytes", async () => {
  await conHogar(1, async (dir) => {
    const pedir = app(dir), antes = huellas(dir);
    const pedido = { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "31000", "v.saldo": "9,000.00" };
    const cambio = pedir("POST", RUTAS.registroSimular, pedido);
    assert.match(cambio.cuerpo, /name="f\.limite"/);
    assert.doesNotMatch(cambio.cuerpo, /name="f\.saldo"|name="fecha\./);
    const portal = pedir("POST", RUTAS.registroSimular, { ...pedido, "f.limite": "portal" });
    assert.doesNotMatch(portal.cuerpo, /name="fecha\./);
    assert.match(portal.cuerpo, /<option value="portal" title="portal" selected>App o portal del banco<\/option>/);
    const papel = pedir("POST", RUTAS.registroSimular, { ...pedido, "f.limite": "estado-de-cuenta" });
    assert.match(papel.cuerpo, /name="fecha\.estado-de-cuenta"/);
    assert.doesNotMatch(papel.cuerpo, /name="fecha\.contrato"/);
    assert.deepEqual(huellas(dir), antes);
  });
});

// Intent: a new card asks «¿De dónde sacas estos datos?» once, above the figures.
test("ficha-fuente · a new card asks its source ONCE without choosing for you; each figure may override it", async () => {
  await conHogar(1, async (dir) => {
    const sendRequest = app(dir), before = huellas(dir);
    const blank = sendRequest("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "alta" });
    assert.match(blank.cuerpo, /<h2>¿De dónde sacas estos datos\?<\/h2>/);
    const sharedOptions = blank.cuerpo.match(/<select id="f-comun" class="reg-entrada" name="fuente_comun">([\s\S]*?)<\/select>/)[1];
    assert.deepEqual([...sharedOptions.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]),
      [["", "Elige"], ["estado-de-cuenta", "Del estado de cuenta"], ["portal", "De la app o el portal del banco"], ["declarado", "De memoria"]]);
    assert.doesNotMatch(sharedOptions, /selected/, "nothing preselected");
    assert.doesNotMatch(blank.cuerpo, /name="f\./, "nothing typed, no per-figure «De dónde»");
    assert.doesNotMatch(blank.cuerpo, /la eliges al continuar/, "the panel no longer promises a later source pick");
    assert.match(blank.cuerpo, /name="fecha\.estado-de-cuenta"/, "the statement date is available before the first Simular");

    const typed = { entidad: "tarjeta", modo: "alta", etiqueta: "Tarjeta Uno", "v.institucion": "bbva", "v.saldo": "8000", "v.limite": "30000", "v.pago-minimo": "400" };
    // No pick: blocked once, at the shared question; not six pickers and not six errors.
    const unanswered = sendRequest("POST", RUTAS.registroSimular, typed);
    assert.match(unanswered.cuerpo, /✗ No se guardó nada/);
    assert.equal((unanswered.cuerpo.match(/<li data-error="/g) ?? []).length, 1);
    assert.match(unanswered.cuerpo, /<li data-error="falta-fuente-comun">/);
    assert.match(unanswered.cuerpo, /data-campo="fuente-comun">[\s\S]*?<span class="reg-error" id="f-comun-err-0">✗ elige de dónde sacas estos datos/);
    assert.match(pickerOpening(unanswered.cuerpo, "f-comun"), /name="fuente_comun" aria-invalid="true" aria-describedby="f-comun-err-0"/);
    assert.doesNotMatch(unanswered.cuerpo, /name="f\.|fuente-obligatoria|cambiaste un dato que un papel confirma/);
    assert.doesNotMatch(unanswered.cuerpo, new RegExp(`action="${RUTAS.registroGuardar}"`));

    // An own source on every figure does not replace the shared answer: still blocked, before Simular accepts.
    const ownSources = sendRequest("POST", RUTAS.registroSimular, { ...typed, "f.saldo": "portal", "f.limite": "portal", "f.pago-minimo": "portal" });
    assert.match(ownSources.cuerpo, /<li data-error="falta-fuente-comun">/);
    assert.equal((ownSources.cuerpo.match(/<li data-error="/g) ?? []).length, 1, "one error even when own sources were already chosen");
    for (const figure of ["saldo", "limite", "pago-minimo"]) assert.match(pickerOptions(ownSources.cuerpo, `f.${figure}`), /<option value="portal" title="portal" selected>/, `own source of ${figure} stays drawn`);
    assert.doesNotMatch(ownSources.cuerpo, new RegExp(`action="${RUTAS.registroGuardar}"`));

    // With a pick the save button carries the ORIGINAL choice (the pick, no per-figure copies of it).
    const withPick = sendRequest("POST", RUTAS.registroSimular, { ...typed, fuente_comun: "portal" });
    const saveForm = formDe(withPick.cuerpo, RUTAS.registroGuardar);
    assert.equal(saveForm.ocultos.fuente_comun, "portal");
    assert.deepEqual(Object.keys(saveForm.ocultos).filter((k) => k.startsWith("f.")), []);
    assert.match(withPick.cuerpo, /<option value="portal" selected>De la app o el portal del banco<\/option>/);
    assert.match(withPick.cuerpo, /<option value="">Igual que arriba<\/option>/);
    assert.match(withPick.cuerpo, /Si lo cambias, vuelve a simular antes de dar de alta/);
    assert.match(withPick.cuerpo, /class="reg-seccion reg-fecha-condicional"/, "markup: the statement date control is served with its paper tag (whether a browser shows it is not observed here)");

    // A rejected save redraws the pick, and nothing inherited turned into an exception.
    const rejected = await sendRequest("POST", RUTAS.registroGuardar, { ...saveForm.ocultos, token: "no-es-el-token" });
    assert.match(rejected.cuerpo, /<option value="portal" selected>/);
    assert.doesNotMatch(rejected.cuerpo, /<option value="portal" title="portal" selected/, "no figure became an exception");

    // The person's path to an exception: the per-figure picker comes back in the simulation, the person changes it there
    // and simulates again with the form the app gave back.
    const simulationForm = formDe(withPick.cuerpo, RUTAS.registroSimular);
    assert.match(simulationForm.dentro, /<select id="f-limite"[^>]*name="f\.limite">/, "the picker exists before the exception is sent");
    const withException = sendRequest("POST", RUTAS.registroSimular, { ...simulationForm.ocultos, ...typed, fuente_comun: "portal", "f.limite": "estado-de-cuenta" });
    assert.match(withException.cuerpo, /<li data-error="fecha-de-papel-ausente">/);
    assert.doesNotMatch(withException.cuerpo, /data-error="falta-fuente-comun"/);
    assert.match(pickerOptions(withException.cuerpo, "f.limite"), /<option value="estado-de-cuenta" title="estado-de-cuenta" selected>/, "the exception survives the redraw");
    const withDate = sendRequest("POST", RUTAS.registroSimular, { ...typed, fuente_comun: "portal", "f.limite": "estado-de-cuenta", "fecha.estado-de-cuenta": "2026-01-31" });
    const hiddenFields = formDe(withDate.cuerpo, RUTAS.registroGuardar).ocultos;
    assert.deepEqual(Object.fromEntries(Object.entries(hiddenFields).filter(([k]) => k === "fuente_comun" || k.startsWith("f."))), { fuente_comun: "portal", "f.limite": "estado-de-cuenta" });
    const rejectedAgain = await sendRequest("POST", RUTAS.registroGuardar, { ...hiddenFields, token: "no-es-el-token" });
    assert.match(pickerOptions(rejectedAgain.cuerpo, "f.limite"), /<option value="estado-de-cuenta" title="estado-de-cuenta" selected>/, "a rejected save keeps the exception");
    assert.match(rejectedAgain.cuerpo, /<option value="portal" selected>/, "and the shared pick");

    // A shared pick the form does not offer (the CAT's «contrato») is no answer.
    const offeredContract = sendRequest("POST", RUTAS.registroSimular, { ...typed, fuente_comun: "contrato" });
    assert.match(offeredContract.cuerpo, /<li data-error="falta-fuente-comun">/);

    // The rule of which figure needs a paper is unchanged: «de memoria» does not confirm the rate, which asks in place.
    const rateResult = sendRequest("POST", RUTAS.registroSimular, { ...typed, interes: "cobra", "v.tasa": "40", fuente_comun: "declarado" });
    assert.match(rateResult.cuerpo, /data-campo="tasa">[\s\S]*?<span class="reg-error"[^>]*>✗ cambiaste un dato que un papel confirma/);
    assert.doesNotMatch(rateResult.cuerpo, /data-error="falta-fuente-comun"/);
    assert.doesNotMatch(rateResult.cuerpo.match(/data-campo="tasa">[\s\S]*?<\/select>/)[0], /Igual que arriba/, "the shared pick does not apply to the rate");

    // Scope: an edit and other entities keep their own «De dónde»; no shared question there.
    const edit = sendRequest("POST", RUTAS.registroSimular, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "50,000", fuente_comun: "portal" });
    assert.match(edit.cuerpo, /<li data-error="fuente-obligatoria">/);
    assert.doesNotMatch(sendRequest("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "alta" }).cuerpo, /name="fuente_comun"/);
    assert.deepEqual(huellas(dir), before, "simulating writes nothing");

    // The CAT's own source is the contract. The date control is served BEFORE the exception is chosen (a browser
    // reveals it by CSS, which this test does not render), the act requires it, and with it the card is saved.
    assert.match(blank.cuerpo, /<div class="reg-campo reg-fecha-condicional" data-papel="contrato">[\s\S]*?name="fecha\.contrato"/);
    // An inactive date must never block Simular: a new card's date controls carry no `max` (the act rejects a future date of the paper used).
    for (const document of ["estado-de-cuenta", "contrato"]) assert.doesNotMatch(blank.cuerpo.match(new RegExp(`<input[^>]*name="fecha\\.${document}"[^>]*>`))[0], /\bmax=/, document);
    const cat = { ...typed, "v.cat": "45", "v.cat-supuesto": "sin IVA", fuente_comun: "portal", "f.cat": "contrato" };
    assert.match(sendRequest("POST", RUTAS.registroSimular, cat).cuerpo, /<li data-error="fecha-de-papel-ausente">/);
    const catWithDate = sendRequest("POST", RUTAS.registroSimular, { ...cat, "fecha.contrato": "2025-03-14" });
    const saved = await sendRequest("POST", RUTAS.registroGuardar, formDe(catWithDate.cuerpo, RUTAS.registroGuardar).ocultos);
    assert.equal(saved.codigo, 200);
    assert.doesNotMatch(saved.cuerpo, /No se guardó nada/);
    assert.equal(volcado(dir).verificacion.find((v) => v.etiqueta === "Tarjeta Uno" && v.campo === "cat")?.fuente, "contrato");
    assert.match(String(volcado(dir).verificacion.find((v) => v.etiqueta === "Tarjeta Uno" && v.campo === "cat")?.verificado_en), /^2025-03-14/, "with the contract's own date");
  });
});

// ── simular y guardar ────────────────────────────────────────────────────────────────────────

test("§REG-4 · simular NO escribe: «Antes de guardar» con lo que cambia en el tablero, y el botón lleva su TOKEN y lo simulado", async () => {
  await conHogar(1, async (dir) => {
    const antes = huellas(dir);
    const r = app(dir)("POST", RUTAS.registroSimular, ALTA);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.deepEqual(huellas(dir), antes);
    assert.match(r.cuerpo, /<p class="reg-sim-t">Darías de alta Auto sint<\/p>/);
    assert.match(r.cuerpo, /<b>Saldo hoy<\/b><br>✓ app o portal del banco, 8 oct<\/span><span class="ad"><span class="desp">\$96,000<\/span>/);
    assert.match(r.cuerpo, /<b>Interés<\/b><br>✓ contrato, 14 mar<\/span>/);
    assert.match(r.cuerpo, /<b>Deuda total hoy<\/b>/);
    assert.match(r.cuerpo, /<p class="reg-ceja" id="reg-cifra-t">Deuda total hoy <span class="reg-tag calc">simulado<\/span><\/p>/);
    const g = formDe(r.cuerpo, RUTAS.registroGuardar);
    assert.match(g.ocultos.token, /^[0-9a-f]{64}$/);
    assert.equal(g.ocultos.etiqueta, "Auto sint");
    assert.equal(g.ocultos["f.tasa"], "contrato");
    assert.match(g.dentro, /<button type="submit">Dar de alta Auto sint<\/button>/);
    // Lo tecleado sigue en la ficha.
    assert.match(r.cuerpo, /name="etiqueta" value="Auto sint"/);
    assert.match(r.cuerpo, /<input type="radio" name="interes" value="cobra" checked>/);
  });
});

test("§REG-5 · IDENTIDAD: el alta por la pantalla deja el libro y el store BYTE A BYTE como la CLI tecleada a mano", async () => {
  await conHogar(2, async (pantalla, mano) => {
    const p = app(pantalla);
    const s = p("POST", RUTAS.registroSimular, ALTA);
    const g = formDe(s.cuerpo, RUTAS.registroGuardar);
    const r = await p("POST", RUTAS.registroGuardar, g.ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="acuse" role="status">✓ Diste de alta Auto sint\. Ya cuenta en tu tablero\.<\/div>/);
    assert.match(r.cuerpo, /<details class="reg-mas" open><summary>¿De dónde sale cada dato\?<\/summary>/, "tras guardar, papel por papel abierto");

    // I5 (recibo 0400): los datos que se resuelven entre fuentes entran en UN acto por papel
    // (`--fuente --fecha`), sin un `marcar` repetido; lo demás, como siempre.
    // El saldo restante también desde el recibo 0423: su papel (portal, de hoy) es su propio acto.
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--titular", "Dos"]);
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--monto", "-", "--fuente", "portal"], "$96,000.00\n");
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--plazo", "36", "--tasa", "18.5", "--fuente", "contrato", "--fecha", "2025-03-14"]);
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--dia-pago", "12"]);
    assert.deepEqual(volcado(pantalla), volcado(mano));
    assert.deepEqual(huellas(pantalla), huellas(mano), "el libro y el store, byte a byte");
  });
});

test("PP8: editar con revelado de fuente y fecha deja los mismos bytes que la terminal", async () => {
  await conHogar(2, async (pantalla, mano) => {
    const p = app(pantalla), antes = huellas(pantalla);
    const pedido = { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "31000" };
    const fuente = p("POST", RUTAS.registroSimular, pedido);
    assert.match(fuente.cuerpo, /name="f\.limite"/);
    const conFuente = { ...pedido, "f.limite": "estado-de-cuenta" };
    const fecha = p("POST", RUTAS.registroSimular, conFuente);
    assert.match(fecha.cuerpo, /name="fecha\.estado-de-cuenta"/);
    assert.deepEqual(huellas(pantalla), antes, "revelar fuente y fecha no escribe");
    const sim = p("POST", RUTAS.registroSimular, { ...conFuente, "fecha.estado-de-cuenta": HOY });
    const g = formDe(sim.cuerpo, RUTAS.registroGuardar);
    const r = await p("POST", RUTAS.registroGuardar, g.ocultos);
    assert.equal(r.codigo, 200);
    M(mano, ["set-tarjeta", "--etiqueta", "Alfa sint", "--limite", "-", "--fuente", "estado-de-cuenta", "--fecha", HOY], "31000\n");
    assert.deepEqual(volcado(pantalla), volcado(mano));
    assert.deepEqual(huellas(pantalla), huellas(mano));
  });
});

test("§REG-6 · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, el hijo ni corre; sin store de sesiones no se guarda", async () => {
  await conHogar(1, async (dir) => {
    const s = app(dir)("POST", RUTAS.registroSimular, ALTA);
    const g = formDe(s.cuerpo, RUTAS.registroGuardar);
    V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "tasa", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"]);
    const antes = huellas(dir);
    let corrio = false;
    const r = await app(dir, { ejecutar: async () => { corrio = true; return { codigo: 0, stdout: "" }; } })("POST", RUTAS.registroGuardar, g.ocultos);
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(corrio, false);
    assert.deepEqual(huellas(dir), antes);
    const sin = await app(dir, { rutas: { db: rutasDe(dir).db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") } })("POST", RUTAS.registroGuardar, g.ocultos);
    assert.equal(sin.codigo, 500);
    assert.match(sin.cuerpo, /data-hueco="registro-sin-store"/);
  });
});

test("§REG-7 · «No se guardó»: cada error en SU dato (por celda), la lista entera arriba, nada escrito y sin botón de guardar", async () => {
  await conHogar(1, async (dir) => {
    const antes = huellas(dir);
    const r = app(dir)("POST", RUTAS.registroSimular, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "50,000", "v.corte": "34", "f.corte": "estado-de-cuenta" });
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.deepEqual(huellas(dir), antes);
    assert.match(r.cuerpo, /<div class="reg-malo" role="alert" data-hueco="registro-rechazado"><p class="reg-malo-t">✗ No se guardó nada<\/p>/);
    assert.match(r.cuerpo, /<div class="reg-campo(?: reg-pide)? reg-con-error"[^>]*data-campo="limite">[\s\S]*?<span class="reg-error" id="v-limite-err-0">✗ cambiaste un dato que un papel confirma y no dijiste de dónde sale/);
    // WCAG 3.3.1: the control of that dato is invalid and described by its message (FINC-209 accessibility part).
    assert.match(r.cuerpo, /<input id="v-limite"[^>]*aria-invalid="true" aria-describedby="v-limite-err-0"/);
    assert.match(r.cuerpo, /<li data-error="fuente-obligatoria">/);
    assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.registroGuardar}"`));
    // Un valor sin forma va a SU dato (el corte), aunque el juicio de la CLI no lo nombre.
    const c = app(dir)("POST", RUTAS.registroSimular, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.corte": "34", "f.corte": "estado-de-cuenta", "fecha.estado-de-cuenta": "2026-10-01" });
    assert.match(c.cuerpo, /<div class="reg-campo(?: reg-pide)? reg-con-error"[^>]*data-campo="corte">[\s\S]*?<span class="reg-error" id="v-corte-err-0">✗ este valor no tiene la forma que el dato pide/);
  });
});

test("§REG-8 · un dato confirmado que cambias de memoria PIERDE su ✓, y se dice antes de guardar", async () => {
  await conHogar(1, async (dir) => {
    const r = app(dir)("POST", RUTAS.registroSimular, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "50,000", "f.limite": "declarado" });
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="reg-pierde" role="note" data-pierde="limite"><p class="reg-pierde-t">⚠ Límite pierde su ✓<\/p><p>Hoy lo confirma el estado de cuenta del 1 oct\./);
    assert.match(r.cuerpo, /<b>Límite<\/b><br>de memoria<\/span><span class="ad"><span class="antes">\$30,000<\/span><span class="fl">→<\/span><span class="desp">\$50,000<\/span>/);
    assert.match(formDe(r.cuerpo, RUTAS.registroGuardar).dentro, /<button type="submit">Guardar de memoria<\/button>/);
  });
});

test("§REG-9 · el formulario → el pedido: el interés en tres (cobra · 0 · no lo sé) y «va primero» sólo dice «no» si hoy iba primero", () => {
  const base = { entidad: "prestamo", modo: "editar", etiqueta: "X", "v.tasa": "12" };
  assert.equal(pedidoDeCuerpo({ ...base, interes: "cobra" }).valores.tasa, "12");
  assert.equal(pedidoDeCuerpo({ ...base, interes: "cero" }).valores.tasa, "0");
  assert.equal(pedidoDeCuerpo({ ...base, interes: "nose" }).valores.tasa, undefined, "no lo sé: no se escribe un cero por ti");
  assert.equal(pedidoDeCuerpo({ ...base, prioritaria_era: "si" }).valores.prioritaria, "no");
  assert.equal(pedidoDeCuerpo({ ...base, prioritaria_era: "no" }).valores.prioritaria, undefined);
  assert.equal(pedidoDeCuerpo({ ...base, prioritaria_era: "si", "v.prioritaria": "si" }).valores.prioritaria, "si");
  assert.deepEqual(pedidoDeCuerpo({ entidad: "tarjeta", modo: "alta", etiqueta: "T", "f.saldo": "estado-de-cuenta", "fecha.estado-de-cuenta": "2026-10-01" }),
    { entidad: "tarjeta", modo: "alta", etiqueta: "T", valores: {}, fuentes: { saldo: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-01" } });
});

// ── la vista y el contrato ───────────────────────────────────────────────────────────────────

test("§REG-10 · la vista habla en «tú», nombra para personas (ni banderas ni fuentes crudas a la vista) y todo marco enlaza «Tu registro»", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const paginas = [p("GET", RUTAS.registro), p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "alta" }), p("POST", RUTAS.registroSimular, ALTA),
      p("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint" })].map((r) => r.cuerpo);
    for (const html of paginas) {
      const texto = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "\n");
      assert.doesNotMatch(texto, /(?<!\p{L})(elegí|tocá|podés|tenés|sabés|dejalo|volvé|corregí)(?!\p{L})/u);
      assert.doesNotMatch(texto, /\b(estado-de-cuenta|pago-minimo|dia-pago|pago-mensual|cat-supuesto|mancomunada|declarado:)\b/);
    }
    assert.match(paginas[0], new RegExp(`<a class="destino" href="${RUTAS.registro}" aria-current="page"`), "la lista conserva y marca su destino");
    for (const html of [paginas[1], p("GET", RUTAS.tablero).cuerpo]) assert.match(html, new RegExp(`<a class="destino" href="${RUTAS.registro}"( aria-current="page")?><svg[\\s\\S]*?</svg><span>Tu registro</span></a>`));
  });
});

test("§REG-11 · el contrato de «registro» y «ficha» es FAIL-CLOSED, y sus vocabularios son los del acto", () => {
  assert.deepEqual([...ENTIDADES_DE_FICHA], [...ENTIDADES_DE_REGISTRO]);
  assert.deepEqual([...MODOS_DE_FICHA], [...MODOS]);
  assert.deepEqual([...ESTADOS_DE_ORIGEN].sort(), Object.keys(SIMBOLO_DE_ESTADO).sort());
  const campo = { bandera: "saldo", campo: "saldo", valor: 100, importe: true, verificable: true, fuentes: ["portal"], origen: null, pide: false };
  const conteo = { papel: 0, palabra: 0, sin_papel: 1, falta: 0, total: 1 };
  const ficha = { version: VERSION_APP, pagina: "ficha", huecos: [], entidad: "cuenta", modo: "editar", etiqueta: "C", campos: [campo], conteo, participantes: [], papeles: [], simulacion: null,
    baja: { baja: false, motivo: "entidad-sin-baja", glosa: "una cuenta no tiene baja" } };
  assert.deepEqual(validarEstado(ficha), []);
  // Altas PR 5: una ficha que se edita DICE sus bajas (o por qué no tiene): sin eso no se dibuja.
  assert.ok(validarEstado({ ...ficha, baja: undefined }).some((x) => /baja-sin-forma/.test(x)));
  assert.ok(validarEstado({ ...ficha, entidad: "seguro" }).some((x) => /entidad-desconocida/.test(x)));
  assert.ok(validarEstado({ ...ficha, campos: [{ ...campo, fuentes: [] }] }).some((x) => /verificable-sin-papeles/.test(x)));
  assert.ok(validarEstado({ ...ficha, campos: [{ ...campo, valor: 1.5 }] }).some((x) => /importe-no-entero/.test(x)));
  assert.ok(validarEstado({ ...ficha, conteo: { ...conteo, total: 9 } }).some((x) => /conteo-no-suma/.test(x)));
  assert.ok(validarEstado({ ...ficha, simulacion: { ok: true, token: "x" } }).some((x) => /sin-token/.test(x)));
  assert.ok(validarEstado({ ...ficha, simulacion: { ok: false, huecos: [], errores: [] } }).some((x) => /rechazo-sin-errores/.test(x)));
  const reg = { version: VERSION_APP, pagina: "registro", huecos: [], fichas: { tarjeta: [], prestamo: [], cuenta: [] }, resumen: conteo, pide: [], retiradas: { tarjeta: [], prestamo: [] } };
  assert.deepEqual(validarEstado(reg), []);
  assert.ok(validarEstado({ ...reg, fichas: { tarjeta: [] } }).some((x) => /prestamo-no-lista/.test(x)));
  assert.ok(validarEstado({ ...reg, pide: [{ entidad: "gasto_fijo", etiqueta: "x", campo: "monto" }] }).some((x) => /pide#0/.test(x)));
});

/** Lo que un navegador manda de un formulario: campos con su valor, lo marcado y lo elegido. */
function comoNavegador(dentro) {
  const c = {};
  for (const [, a] of dentro.matchAll(/<input ([^>]*)>/g)) {
    const nombre = a.match(/name="([^"]+)"/)?.[1];
    const tipo = a.match(/type="([^"]+)"/)?.[1];
    if (!nombre || ((tipo === "checkbox" || tipo === "radio") && !/ checked/.test(a))) continue;
    c[desescapar(nombre)] = desescapar(a.match(/value="([^"]*)"/)?.[1] ?? "");
  }
  for (const [, nombre, ops] of dentro.matchAll(/<select [^>]*name="([^"]+)">([\s\S]*?)<\/select>/g)) {
    c[desescapar(nombre)] = desescapar((ops.match(/<option value="([^"]*)"[^>]* selected/) ?? ops.match(/<option value="([^"]*)"/))[1]);
  }
  return c;
}

test("§REG-12 · la ficha PRELLENA cuenta como «no lo toqué»: simular sin cambiar nada no guarda nada, y cambiar UN dato es UN cambio", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    for (const [entidad, etiqueta] of [["prestamo", "Familiar sint"], ["tarjeta", "Alfa sint"], ["cuenta", "Cheques sint"]]) {
      const f = formDe(p("POST", RUTAS.registroFicha, { entidad, modo: "editar", etiqueta }).cuerpo, RUTAS.registroSimular);
      const igual = p("POST", RUTAS.registroSimular, comoNavegador(f.dentro));
      assert.match(igual.cuerpo, /<li data-error="sin-cambios">/, `${entidad}: lo prellenado viajó como un cambio`);
    }
    const f = formDe(p("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint" }).cuerpo, RUTAS.registroSimular);
    const uno = p("POST", RUTAS.registroSimular, { ...comoNavegador(f.dentro), "v.dia-pago": "12" });
    assert.match(uno.cuerpo, /<p class="reg-sim-t">Guardarías 1 cambio<\/p>/);
    assert.match(formDe(uno.cuerpo, RUTAS.registroGuardar).dentro, /<button type="submit">Guardar «Día de pago»<\/button>/);
  });
});

// ── I2 · la puesta a punto: una puerta, por persona (recibo 0385) ───────────────────────────────

test("§REG-13 · la puesta a punto: la siguiente acción arriba, el filtro por titular es un token GET y lo desconocido cae en «todo» y se dice", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    const todo = a("GET", RUTAS.registro);
    assert.equal(todo.codigo, 200, todo.cuerpo);
    assert.deepEqual(todo.cabeceras, { "x-finco-hogar": "finanzas" }, "filtering sets no cookie or header; the page only says its household kind");
    assert.match(todo.cuerpo, /<h2 id="pap-t">Poner al día<\/h2>/);
    // PP4: la cuenta que el tablero necesita hoy va primero; el corte pide su estado.
    const paso = todo.cuerpo.match(/<h3 id="pap-paso-t">Sigue<\/h3>[\s\S]*?<\/section>/)[0];
    assert.match(paso, /<span class="reg-glosa">Estados de cuenta<\/span>/);
    assert.match(paso, /href="\/estados\?cuenta=[0-9a-f]{64}&amp;de=todo"/);
    assert.doesNotMatch(paso, /action="\/registro\/ficha"/);
    // PP7: el paso «confirmar» tiene su propia pantalla (la identidad de la cuenta viaja en el cuerpo).
    const completar = formDe(todo.cuerpo, RUTAS.registroConfirmar, (f) => f.ocultos.etiqueta === "Familiar sint");
    assert.deepEqual(Object.keys(completar.ocultos).sort(), ["entidad", "etiqueta"]);
    // El día de pago del préstamo está en SU fila: el paso «confirmar» de su cuenta.
    assert.match(accountRow(todo.cuerpo, "Familiar sint"), /action="\/registro\/confirmar"/);
    // La clave de un pendiente no se acepta por la URL (sólo por el cuerpo de un POST).
    const pasoCnf = a("POST", RUTAS.registroConfirmar, completar.ocultos);
    assert.equal(pasoCnf.codigo, 200, pasoCnf.cuerpo);
    const clave = pasoCnf.cuerpo.match(/data-pendiente="(p-[0-9a-f]{64})"/)[1];
    // Las opciones: todo · Uno · Dos · de los dos · por asignar, con su conteo; nombres sólo en el texto.
    const opciones = [...todo.cuerpo.matchAll(/<nav class="k-selector" aria-label="De quién son las cosas por hacer">([\s\S]*?)<\/nav>/g)][0][1];
    assert.deepEqual([...opciones.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
      ["/registro?de=todo", "/registro?de=persona-1", "/registro?de=persona-2", "/registro?de=los-dos", "/registro?de=por-asignar"]);
    assert.match(opciones, /aria-current="page">Todo el hogar/);
    // Uno: sus cosas; la cuenta sin titular no; nada cambia de ficha ni de acto.
    const uno = a("GET", RUTAS.registro, {}, { de: "persona-1" });
    assert.match(uno.cuerpo, /href="\/registro\?de=persona-1" aria-current="page">Uno/);
    // PP4: el inicio se agrupa por cuenta; los datos del plan van en Del hogar.
    const cuentasDe = html => accountRows(html).map(accountName);
    assert.deepEqual(cuentasDe(uno.cuerpo), ["Familiar sint", "Alfa sint"]);
    assert.doesNotMatch(uno.cuerpo, /Por tarea|sin categoría/);
    const sin = a("GET", RUTAS.registro, {}, { de: "por-asignar" });
    assert.deepEqual(cuentasDe(sin.cuerpo), ["Cheques sint"]);
    const dos = a("GET", RUTAS.registro, {}, { de: "persona-2" });
    assert.deepEqual(cuentasDe(dos.cuerpo), [], "Dos no es titular de ninguna cuenta");
    assert.doesNotMatch(dos.cuerpo, /<p class="pap-lead">/);
    // Fuera de la puesta, la hoja es la misma: el filtro no esconde fichas ni botones de alta.
    const resto = (html) => html.slice(html.indexOf('<section class="reg-panel reg-resp"'));
    assert.equal(resto(dos.cuerpo), resto(todo.cuerpo));
    // Un filtro que no es opción (un nombre, una persona inventada) cae en todo y lo dice.
    for (const de of ["Uno", "persona-9", "titular", "<b>x</b>"]) {
      const r = a("GET", RUTAS.registro, {}, { de });
      assert.equal(r.codigo, 200);
      assert.match(r.cuerpo, /data-filtro="invalido"/);
      assert.match(r.cuerpo, /aria-current="page">Todo el hogar/);
      assert.doesNotMatch(r.cuerpo, /<b>x<\/b>/);
    }
    assert.doesNotMatch(a("GET", RUTAS.registro, {}, { pendiente: clave }).cuerpo, /data-foco=/);
    // FIC-48 pregunta 2: «Salud de tus datos» ya no es pantalla; su enlace sale y «Campos verificados» entra aquí.
    assert.doesNotMatch(todo.cuerpo, /href="\/salud"|Ver salud detallada/);
    assert.match(todo.cuerpo, /Campos verificados/);
  });
});

test("§REG-14 · el paso «confirmar» escribe por el MISMO acto que la ficha: MISMOS bytes y el pendiente resuelto sale del paso", async () => {
  await conHogar(2, async (dir, testigo) => {
    const a = app(dir);
    const reg = a("GET", RUTAS.registro, {}, { de: "persona-1" });
    // PP7: el paso «confirmar» de la cuenta se abre por POST (la identidad, en el cuerpo) y conserva el filtro.
    const abrir = formDe(reg.cuerpo, RUTAS.registroConfirmar, (f) => f.ocultos.etiqueta === "Familiar sint");
    assert.equal(abrir.ocultos.de, "persona-1");
    const paso = a("POST", RUTAS.registroConfirmar, abrir.ocultos);
    assert.equal(paso.codigo, 200, paso.cuerpo);
    assert.match(paso.cuerpo, /data-tarjeta="vacia" data-campo="dia_pago"/);
    assert.match(paso.cuerpo, /<a class="k-volver" href="\/registro\?de=persona-1">← Poner al día<\/a>/);
    // «Cambió»: valor nuevo (sin fuente — el día de pago no lleva papel). Simular no escribe.
    const pedido = { entidad: "prestamo", etiqueta: "Familiar sint", bandera: "dia-pago", respuesta: "cambio", "v.dia-pago": "12", de: "persona-1" };
    const sim = a("POST", RUTAS.registroConfirmarSimular, pedido);
    assert.equal(sim.codigo, 200, sim.cuerpo);
    const g = formDe(sim.cuerpo, RUTAS.registroConfirmarGuardar);
    // El token NO depende de la puerta: el MISMO pedido por la ficha da el MISMO token.
    const t = app(testigo);
    const simT = t("POST", RUTAS.registroSimular, { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint", campo: "dia_pago", "v.dia-pago": "12" });
    const gT = formDe(simT.cuerpo, RUTAS.registroGuardar);
    assert.equal(g.ocultos.token, gT.ocultos.token);
    const r = await a("POST", RUTAS.registroConfirmarGuardar, g.ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /<div class="acuse" role="status">✓/, "se queda en el paso, con su acuse");
    assert.match(r.cuerpo, /Te faltan \d+ por contestar/);
    assert.doesNotMatch(r.cuerpo, /data-tarjeta="vacia" data-campo="dia_pago"/, "el pendiente resuelto ya no está en el paso");
    // Detrás está el MISMO acto: el libro y el store quedan como por la ficha.
    assert.equal((await t("POST", RUTAS.registroGuardar, gT.ocultos)).codigo, 200);
    assert.deepEqual(volcado(dir), volcado(testigo));
    assert.deepEqual(huellas(dir), huellas(testigo));
  });
});

// 0421 · P1 + P2: «nunca documentada» dice CUÁL estado traer (mes del corte de su ficha; sin corte, la
// cota del cierre de mes con la duda dicha) y lo dice igual en cada pantalla; el préstamo no ofrece la
// bandeja de estados: dice que se registra su documento. Sin ningún estado en disco (raíz vacía).
test("0421 · la cuenta sin ningún estado nombra el que hay que traer, igual en el paso, «Lo que debes», Confirmar y Estados", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["set-prestamo", "--etiqueta", "Auto sint", "--institucion", "prestamo-sint", "--titular", "Dos", "--monto", "-"], "50000\n");
    // El árbol de estados existe y está vacío: la cobertura se LEE y ninguna cuenta tiene un estado.
    mkdirSync(join(dir, "data", "estados_cuenta"), { recursive: true });
    const a = app(dir);
    const reg = a("GET", RUTAS.registro, {}, { de: "todo" });
    assert.equal(reg.codigo, 200, reg.cuerpo.slice(0, 400));
    const html = desescapar(reg.cuerpo);
    // Tarjeta con corte el 5: hoy (8 oct) el estado de oct ya se publicó (corte + 2 días).
    assert.match(html, /Falta su primer estado de cuenta: trae el de oct 2026 \(cortó el 5 oct\)/);
    // Cuenta sin día de corte: la cota del cierre de mes, y la duda dicha.
    assert.match(html, /Falta su primer estado de cuenta: trae el más reciente \(sep 2026, o oct 2026 si ya te llegó\)/);
    assert.doesNotMatch(html, /falta el primer estado|Ningún estado de cuenta todavía|Datos del corte: hace falta el estado de cuenta · /);
    // La tarjeta ya no dice «por incorporar», dice su primer estado (arriba, en su cuenta).
    assert.doesNotMatch(html, /por incorporar/);
    // El préstamo: su documento se registra (contrato o estado), por la bandeja de DOCUMENTOS.
    // El préstamo cuenta su documento dentro de «Confirmar»; el detalle lo dice la pantalla de ese paso (abajo).
    const abrir = formDe(reg.cuerpo, RUTAS.registroConfirmar, (f) => f.ocultos.etiqueta === "Auto sint");
    const cnf = a("POST", RUTAS.registroConfirmar, abrir.ocultos);
    assert.equal(cnf.codigo, 200, cnf.cuerpo.slice(0, 400));
    assert.match(cnf.cuerpo, /Ningún documento de este préstamo todavía: registra su contrato o un estado del préstamo, en la Mac/);
    assert.match(cnf.cuerpo, /href="\/registro#mantenimiento"/, "el paso que no tiene pantalla apunta al final de Tu registro, sin comando");
    assert.doesNotMatch(cnf.cuerpo, /sh ops\//);
    assert.doesNotMatch(cnf.cuerpo, /Abrir la bandeja|href="\/estados#bandeja"/);
    // Estados de la tarjeta: el mes, su corte y por qué ése.
    const enlaces = [...reg.cuerpo.matchAll(/href="(\/estados\?cuenta=[^"]+)"/g)].map((m) => new URL(desescapar(m[1]), "http://local"));
    const paginas = (await Promise.all(enlaces.map((u) => a("GET", RUTAS.estados, {}, Object.fromEntries(u.searchParams))))).map((r) => desescapar(r.cuerpo));
    const tarjeta = paginas.find((p) => p.includes("Estados de cuenta · Alfa sint"));
    assert.ok(tarjeta, "el paso de la tarjeta abre su pantalla de estados");
    assert.match(tarjeta, /<b>Trae el estado de oct 2026<\/b> \(cortó el 5 oct\)/);
    assert.match(tarjeta, /Todavía no hay ningún estado de cuenta de Alfa sint\. Ése es el más reciente que tu banco ya publicó: con él empieza su historial/);
    assert.doesNotMatch(tarjeta, /Falta el primer estado de cuenta\./);
    assert.match(tarjeta, /← Volver a Poner al día/);
    const cuenta = paginas.find((p) => p.includes("Estados de cuenta · Cheques sint"));
    assert.ok(cuenta, "y la cuenta, la suya");
    assert.match(cuenta, /<b>Trae tu estado más reciente<\/b>: debería ser el de sep 2026; si ya te llegó el de oct 2026, mejor ése/);
    assert.match(cuenta, /Sin su día de corte no se sabe la fecha exacta/);
  });
});

// 0426 · D3 = b (historia opcional de 6 meses) y P8 (ingreso que falta, diferido a meses). Todo inventado.
test("0426 · Poner al día: la historia es opcional tras el último estado, el diferido lo da el estado y falta tu ingreso", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["set-tarjeta", "--etiqueta", "Beta sint", "--institucion", "banco-beta", "--corte", "5", "--titular", "Dos"]);
    // Alfa (bbva, corte 5): hoy 8 oct su último exigible es oct 2026, y está CARGADO con su diferido medido.
    const pdf = "documento sintético alfa oct";
    mkdirSync(join(dir, "data", "estados_cuenta", "bbva"), { recursive: true });
    writeFileSync(join(dir, "data", "estados_cuenta", "bbva", "2026-10.pdf"), pdf);
    const db = openLedger(rutasDe(dir).db);
    try {
      const huella = createHash("sha256").update(pdf).digest("hex");
      insertEstado(db, { institucion: "bbva", periodo: "2026-10", archivo: "2026-10.pdf", origen_sha256: huella, formato: "pdf", ingerido_en: "2026-10-07T12:00:00Z" });
      upsertAsercion(db, { institucion: "bbva", periodo: "2026-10", convencion: "deuda", fuente: "documento", saldo_anterior_centavos: 0,
        saldo_cierre_centavos: 900000, saldo_a_meses_centavos: 100000, origen_sha256: huella, creada_en: "2026-10-07T12:00:00Z" });
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM estado_cuenta").get().n, 1);
    } finally { db.close(); }
    const reg = app(dir)("GET", RUTAS.registro, {}, { de: "todo" });
    assert.equal(reg.codigo, 200, reg.cuerpo.slice(0, 400));
    const html = desescapar(reg.cuerpo);
    const cuenta = name => accountRow(html, name);
    const alfa = cuenta("Alfa sint"), beta = cuenta("Beta sint");
    // FIC-17 pieza 2: con el último estado cargado, Alfa lo tiene hecho; la historia es la TIRA de seis meses,
    // sin ser por hacer: los meses anteriores son enlaces a traerlos y el último lleva borde.
    assert.match(alfa, /data-mes="2026-10" data-estado="cargado"/);
    assert.match(alfa, /class="pap-mes obligatorio" data-mes="2026-10"/);
    // Antes de su primer estado la cuenta no tiene registro: la tira queda en blanco, sin fabricar faltantes.
    for (const m of ["2026-05", "2026-09"]) assert.match(alfa, new RegExp(`data-mes="${m}" data-estado="vacio"><span title="[^"]*: sin registro de este mes"`));
    assert.doesNotMatch(alfa, /Por bajar del portal/, "la historia nunca se vuelve un estado por traer");
    // Beta no tiene ningún estado: su último es el obligatorio, y la tira lo pide.
    assert.match(beta, /class="pap-mes obligatorio" data-mes="2026-10" data-estado="falta"/);
    // P8: sólo la tarjeta que aún no tiene su diferido lo dice; el chip del tablero lleva a la primera.
    assert.doesNotMatch(alfa, /data-diferido/, "el diferido medido ya no ocupa una fila");
    assert.match(beta, /data-diferido="espera-estado" id="pap-diferido"/);
    assert.match(beta, /Llega con su estado de cuenta: nadie te lo pregunta/);
    assert.equal((html.match(/id="pap-diferido"/g) ?? []).length, 1);
    assert.doesNotMatch(cuenta("Cheques sint"), /Diferido a meses/, "una cuenta de débito no tiene diferido");
    // P8: sin ningún ingreso, «Del hogar» lo pide y dice dónde se agrega.
    const hogar = /<section class="reg-panel" aria-labelledby="pap-hogar-t">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    assert.match(hogar, /Falta tu ingreso/);
    assert.match(hogar, /sin él no salen «A deudas al mes» ni «Libre de deudas»/);
    assert.match(hogar, /href="\/registro\/ingreso">Agregar ingreso<\/a>/, "el ingreso se agrega en la app, ya no en la terminal");
  });
});
