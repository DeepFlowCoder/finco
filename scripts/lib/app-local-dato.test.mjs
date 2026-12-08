// I5 (recibo 0400) — un dato del préstamo entre dos fuentes, de punta a punta, sobre hogares SINTÉTICOS:
//   · la pregunta y la lectura son UNA ruta: `set-prestamo` con su papel deja una observación y su ✓
//     sale de la resolución (sin un `verificar marcar` repetido);
//   · igual · conflicto · documento antiguo · fecha distinta, por la CLI y por la ficha;
//   · re-proyectar (otro `set-*`, sin tocar el dato) CONSERVA la selección y su ✓;
//   · una respuesta declarada nunca produce un ✓ documental;
//   · la ficha dice la diferencia, simula y guarda «usar el documento» / «mantener», y «pedir la
//     lectura» queda esperando en la lista única de pendientes; un acto caduco no escribe nada.
// TODO ES SINTÉTICO: etiquetas, días y tasas inventados; libro y store temporales.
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
import { RUTAS, validarEstado, ESTADOS_DE_DATO_APP, CANALES_DE_DATO_APP, ACTOS_DE_DATO_APP } from "./app-local/contrato.mjs";
import { ESTADOS_DE_DATO, CANALES } from "./dato-resolucion.mjs";
import { ACTOS_DE_DATO } from "./acciones/dato.mjs";
import { FUENTES_QUE_VERIFICAN, notaDeDocumento } from "./verificacion.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";
import { registro } from "./acciones/registro.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const HOY = "2026-11-19";
process.env.FC_RELOJ_FIJO = "2026-11-19T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };
const SHA = "b".repeat(64);

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
function cli(script, dir, args, entrada = "") {
  const r = rutasDe(dir);
  const extra = script === MANT ? ["--db", r.db, "--store", r.store] : ["--db", r.db];
  return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
}
const M = (dir, args, entrada) => cli(MANT, dir, args, entrada);
const V = (dir, args) => cli(VERIF, dir, args);
const J = (dir, args, entrada) => JSON.parse(M(dir, [...args, "--json"], entrada).trim().split("\n").at(-1));
/** I6: un papel que verifica y deja su dato en DIFERENCIA sale ≠ 0 (el hueco no se cerró) con su acuse. */
function Jdif(dir, args, entrada) {
  try { M(dir, [...args, "--json"], entrada); } catch (e) {
    assert.equal(e.status, 1, String(e.stderr));
    return JSON.parse(String(e.stdout).trim().split("\n").at(-1));
  }
  assert.fail("un papel que deja el dato en diferencia tiene que salir ≠ 0");
}
function leer(dir, sql) {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
const prestamo = (dir) => leer(dir, "SELECT tasa, plazo, dia_pago, pago_mensual_centavos FROM prestamo WHERE etiqueta = 'Olivo sint'")[0];
const marca = (dir, campo) => { const m = leer(dir, `SELECT fuente, verificado_en, nota FROM verificacion WHERE etiqueta = 'Olivo sint' AND campo = '${campo}'`)[0]; return m ? { ...m } : null; };

const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "app-dato-"));
  try {
    M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
    M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--titular", "Uno", "--monto", "-"], "50000\n");
    await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const app = (dir, extra = {}) => {
  const r = rutasDe(dir);
  const ctx = {
    rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy: HOY, apagar() {}, ...extra,
  };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const formularios = (html) => [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
  action, dentro, ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
}));
const formDe = (html, action, pred = () => true) => {
  const f = formularios(html).find((x) => x.action === action && pred(x));
  assert.ok(f, `no hay formulario ${action}`);
  return f;
};
const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => { const r = rutasDe(dir); return { db: sha(r.db), store: sha(r.store) }; };
/** La lista ÚNICA de pendientes (la misma de Salud, chips y puesta a punto) de este hogar. */
const pendientes = (dir) => registro.ver(registro.leer({ ...rutasDe(dir) }, { hoy: HOY })).pendientes.lista.map((p) => `${p.causa}|${p.alcance}`);
const ficha = (dir) => app(dir)("POST", RUTAS.registroFicha, { entidad: "prestamo", modo: "editar", etiqueta: "Olivo sint" });

test("§DATO-1 · igual: tu respuesta y el contrato coinciden ⇒ una salida con el ✓ DEL PAPEL, sin sello aparte", async () => {
  await conHogar(async (dir) => {
    assert.deepEqual(J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "12.50"]).datos, [{ campo: "tasa", estado: "declarada" }]);
    assert.equal(marca(dir, "tasa"), null, "una respuesta sin papel no lleva marca");
    const a = J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "12.5", "--fuente", "contrato", "--fecha", "2026-11-03", "--nota", notaDeDocumento(SHA)]);
    assert.deepEqual(a.datos, [{ campo: "tasa", estado: "confirmada" }]);
    assert.deepEqual(marca(dir, "tasa"), { fuente: "contrato", verificado_en: "2026-11-03", nota: notaDeDocumento(SHA) });
    // Sólo la tasa: desde el recibo 0423 el saldo restante del préstamo también se observa (lo siembra el alta).
    const obs = leer(dir, "SELECT canal, fuente, efectivo_en, evidencia, origen, autor FROM observacion_dato WHERE campo = 'tasa' ORDER BY id");
    assert.deepEqual(obs.map((o) => [o.canal, o.origen]), [["usuario", "respuesta"], ["documento", "lectura"]]);
    assert.equal(obs[1].evidencia, SHA);
    assert.equal(obs[1].autor, "titular:mac", "el autor sale de la sesión (FC_QUIEN), jamás del formulario");
  });
});

test("§DATO-2 · conflicto: el contrato dice otro día ⇒ la selección NO cambia, se pide elegir y re-proyectar la CONSERVA", async () => {
  await conHogar(async (dir) => {
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--dia-pago", "18"]);
    assert.deepEqual(J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--dia-pago", "20", "--fuente", "contrato", "--fecha", "2026-11-03"]).datos, [{ campo: "dia_pago", estado: "diferencia" }]);
    assert.equal(prestamo(dir).dia_pago, 18, "el documento no pisa tu respuesta sin avisar");
    // Otra escritura re-proyecta TODO el modelo desde el store: el dato sigue saliendo de su resolución.
    M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--monto", "-"], "49000\n");
    assert.equal(prestamo(dir).dia_pago, 18);
    // La puerta lateral no puede saltarse la resolución.
    assert.throws(() => M(dir, ["slot-set", "--slot", "prestamo[Olivo sint].dia_pago", "--valor", "3"]), /campo-solo-por-set/);
    // La ficha lo dice y ofrece los dos actos; la lista única lo cuenta.
    const f = ficha(dir);
    assert.equal(f.codigo, 200, f.cuerpo);
    assert.match(f.cuerpo, /<section class="reg-panel dato-dif"[^>]*data-diferencia="dia-pago">[\s\S]*?Antes de usar este dato/);
    assert.match(f.cuerpo, /Tu respuesta · 19 nov<\/p><p class="dato-v">el 18<\/p>[\s\S]*?Contrato · 3 nov<\/p><p class="dato-v">el 20<\/p>/);
    const usar = formDe(f.cuerpo, RUTAS.registroDatoSimular, (x) => x.ocultos.acto === "usar-documento");
    formDe(f.cuerpo, RUTAS.registroDatoSimular, (x) => x.ocultos.acto === "mantener-respuesta");
    assert.ok(pendientes(dir).includes("diferencia-de-fuentes|dia_pago"), "la diferencia está en la lista única");
    // Simular no escribe; guardar con el token usa el documento y re-proyecta.
    const antes = huellas(dir);
    const s = app(dir)("POST", RUTAS.registroDatoSimular, usar.ocultos);
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.deepEqual(huellas(dir), antes);
    assert.match(s.cuerpo, /Usarías el contrato del 3 nov[\s\S]*?<span class="antes">el 18<\/span><span class="fl">→<\/span><span class="desp">el 20<\/span>/);
    const g = formDe(s.cuerpo, RUTAS.registroDatoGuardar);
    const r = await app(dir)("POST", RUTAS.registroDatoGuardar, g.ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.match(r.cuerpo, /✓ Día de pago de Olivo sint ahora es el del documento/);
    assert.equal(prestamo(dir).dia_pago, 20);
    assert.equal(marca(dir, "dia_pago"), null, "el día de pago leído no se certifica");
    M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--monto", "-"], "48000\n");
    assert.equal(prestamo(dir).dia_pago, 20, "re-proyectar conserva la selección");
    assert.equal(leer(dir, "SELECT acto, autor FROM resolucion_dato")[0].acto, "usar-documento");
    // Ese mismo botón, ya resuelto, es un acto caduco: 409 y nada escrito.
    const despues = huellas(dir);
    const caduco = await app(dir)("POST", RUTAS.registroDatoGuardar, g.ocultos);
    assert.equal(caduco.codigo, 409);
    assert.match(caduco.cuerpo, /data-hueco="resolucion-caducada"/);
    assert.deepEqual(huellas(dir), despues);
  });
});

test("§DATO-3 · mantener tu respuesta: sigue tuya, SIN ✓ y a la vista; un papel posterior que coincide la cierra", async () => {
  await conHogar(async (dir) => {
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "10", "--fuente", "declarado"]);
    assert.equal(marca(dir, "tasa").fuente, "declarado");
    const dif = Jdif(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "11", "--fuente", "contrato", "--fecha", "2026-06-01"]);
    assert.deepEqual([dif.escrito, dif.motivo, dif.errores, dif.datos], [true, "marca-no-escrita", ["documento-discrepa"], [{ campo: "tasa", estado: "diferencia" }]]);
    assert.equal(marca(dir, "tasa"), null, "una diferencia cierra la confianza del dato");
    const f = ficha(dir);
    const mantener = formDe(f.cuerpo, RUTAS.registroDatoSimular, (x) => x.ocultos.acto === "mantener-respuesta");
    const s = app(dir)("POST", RUTAS.registroDatoSimular, mantener.ocultos);
    const r = await app(dir)("POST", RUTAS.registroDatoGuardar, formDe(s.cuerpo, RUTAS.registroDatoGuardar).ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.equal(prestamo(dir).tasa, "10");
    assert.equal(marca(dir, "tasa").fuente, "declarado", "mantener no da ✓: sigue declarada");
    assert.match(ficha(dir).cuerpo, /data-dato="en-revision">[\s\S]*?tu respuesta, en revisión/);
    assert.doesNotMatch(ficha(dir).cuerpo, /data-diferencia=/, "ya contestada, no se vuelve a preguntar");
    // Reingerir el MISMO papel no reabre la diferencia; uno posterior que coincide la cierra (C07).
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "11", "--fuente", "contrato", "--fecha", "2026-06-01"]);
    assert.doesNotMatch(ficha(dir).cuerpo, /data-diferencia=/);
    assert.deepEqual(J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--tasa", "10", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-31"]).datos, [{ campo: "tasa", estado: "confirmada" }]);
    assert.deepEqual(marca(dir, "tasa"), { fuente: "estado-de-cuenta", verificado_en: "2026-10-31", nota: null });
  });
});

test("§DATO-4 · documento antiguo y fecha distinta: decide la FECHA DEL HECHO, jamás el orden de carga", async () => {
  await conHogar(async (dir) => {
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "48", "--fuente", "contrato", "--fecha", "2026-05-01"]);
    // Un contrato más viejo, cargado después: queda como historia (C09).
    assert.deepEqual(J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "36", "--fuente", "contrato", "--fecha", "2025-01-01"]).datos, [{ campo: "plazo", estado: "documento" }]);
    assert.equal(prestamo(dir).plazo, "48");
    assert.equal(marca(dir, "plazo").verificado_en, "2026-05-01");
    // Atestiguar con un papel viejo por la terminal tampoco lo mueve (es una observación más).
    assert.match(V(dir, ["marcar", "--entidad", "prestamo", "--etiqueta", "Olivo sint", "--campo", "plazo", "--fuente", "estado-de-cuenta", "--fecha", "2025-06-01"]), /ATESTIGUADO/);
    assert.equal(marca(dir, "plazo").verificado_en, "2026-05-01");
    // Un documento de fecha POSTERIOR sin ajuste activo avanza (C10), sin abrir una pregunta falsa.
    assert.deepEqual(J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "60", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-31"]).datos, [{ campo: "plazo", estado: "documento" }]);
    assert.equal(prestamo(dir).plazo, "60");
    assert.deepEqual(marca(dir, "plazo"), { fuente: "estado-de-cuenta", verificado_en: "2026-10-31", nota: null });
    // Quitar a mano un ✓ que es salida de su resolución no se permite (lo reviviría la re-proyección).
    assert.match(V(dir, ["desmarcar", "--entidad", "prestamo", "--etiqueta", "Olivo sint", "--campo", "plazo"]), /se resuelve entre fuentes/);
    assert.ok(marca(dir, "plazo"));
    // Una fecha de papel sólo para estado o contrato, y nunca futura.
    assert.throws(() => M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "60", "--fuente", "portal", "--fecha", "2026-10-31"]), /fecha-no-aplica/);
    assert.throws(() => M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "60", "--fuente", "contrato", "--fecha", "2027-01-01"]), /fecha-de-papel-futura/);
  });
});

test("§DATO-5 · lo de antes entra con su procedencia real; una respuesta declarada NUNCA produce un ✓ documental", async () => {
  await conHogar(async (dir) => {
    // Un valor y su marca de papel ANTERIORES a I5 (puerta vieja: set sin fuente + marcar de contrato).
    M(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "36"]);
    const sesion = leer(dir, "SELECT COUNT(*) n FROM observacion_dato WHERE campo = 'plazo'")[0].n;
    assert.equal(sesion, 1);
    // Respondes otra cosa de memoria: es un AJUSTE sobre el papel vigente, sin ✓.
    for (const [valor, fuente] of [["24", "declarado"], ["30", null]]) {
      const args = ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", valor, ...(fuente ? ["--fuente", fuente] : [])];
      J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "36", "--fuente", "contrato", "--fecha", "2026-01-15"]);
      assert.deepEqual(J(dir, args).datos, [{ campo: "plazo", estado: "ajuste" }]);
      const m = marca(dir, "plazo");
      assert.ok(m == null || !FUENTES_QUE_VERIFICAN.has(m.fuente), "tu palabra no verifica");
      assert.match(ficha(dir).cuerpo, /data-dato="ajuste">[\s\S]*?ajustado por ti<\/span> por revisar con documento/);
    }
  });
});

test("§DATO-6 · pedir que se lea de un documento: queda esperando (de la Mac) en la lista única, sin duplicarse; un papel la cumple", async () => {
  await conHogar(async (dir) => {
    const f = ficha(dir);
    assert.match(f.cuerpo, /¿No lo sabes\? Búscalo en un documento/);
    const pedir = formDe(f.cuerpo, RUTAS.registroDatoSimular, (x) => x.ocultos.acto === "solicitar" && x.ocultos.bandera === "dia-pago");
    const antes = huellas(dir);
    const s = app(dir)("POST", RUTAS.registroDatoSimular, pedir.ocultos);
    assert.deepEqual(huellas(dir), antes, "simular no escribe");
    assert.match(s.cuerpo, /Pedirías que se lea de un documento[\s\S]*?Quién lo lee[\s\S]*?en la Mac/);
    const r = await app(dir)("POST", RUTAS.registroDatoGuardar, formDe(s.cuerpo, RUTAS.registroDatoGuardar).ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.equal(leer(dir, "SELECT COUNT(*) n FROM solicitud_dato")[0].n, 1);
    assert.ok(pendientes(dir).includes("esperando-documento|dia_pago"), "la solicitud espera en la lista única");
    const otra = app(dir)("POST", RUTAS.registroDatoSimular, pedir.ocultos);
    assert.match(otra.cuerpo, /data-hueco="solicitud-ya-pedida"/);
    assert.equal(J(dir, ["solicitar-dato", "--etiqueta", "Olivo sint", "--campo", "dia_pago"]).ya_pedida, true);
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--dia-pago", "20", "--fuente", "contrato", "--fecha", "2026-11-03"]);
    assert.ok(!pendientes(dir).includes("esperando-documento|dia_pago"), "el papel la cumple: se deriva, no se actualiza");
  });
});

test("§DATO-7 · la ficha en una sola escritura por papel, el contrato fail-closed y los vocabularios cruzados", async () => {
  await conHogar(async (dir) => {
    J(dir, ["set-prestamo", "--etiqueta", "Olivo sint", "--plazo", "48", "--fuente", "contrato", "--fecha", "2026-05-01"]);
    // Un contrato más viejo tecleado en la ficha: la simulación lo dice y el plazo NO cambia (C09).
    const s = app(dir)("POST", RUTAS.registroSimular, { entidad: "prestamo", modo: "editar", etiqueta: "Olivo sint", "v.plazo": "36", "f.plazo": "contrato", "fecha.contrato": "2025-01-01" });
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.match(s.cuerpo, /<b>Mensualidades que faltan<\/b>[\s\S]*?48 · igual/);
    assert.match(s.cuerpo, /data-dato-sim="plazo">Mensualidades que faltan: ese papel es más viejo que el que ya rige/);
    // Guardarlo escribe UN `set-prestamo` con su papel y su fecha, sin `marcar` aparte; el plazo sigue.
    const r = await app(dir)("POST", RUTAS.registroGuardar, formDe(s.cuerpo, RUTAS.registroGuardar).ocultos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.equal(prestamo(dir).plazo, "48");
    assert.equal(marca(dir, "plazo").verificado_en, "2026-05-01");
    assert.equal(leer(dir, "SELECT COUNT(*) n FROM observacion_dato WHERE campo = 'plazo'")[0].n, 2);
    assert.deepEqual(ESTADOS_DE_DATO_APP, ESTADOS_DE_DATO);
    assert.deepEqual(CANALES_DE_DATO_APP, CANALES);
    assert.deepEqual(ACTOS_DE_DATO_APP, ACTOS_DE_DATO);
    for (const r of [RUTAS.registroDatoSimular, RUTAS.registroDatoGuardar]) assert.equal(CLASES_POR_RUTA[`POST ${r}`], "cotidiana");
    const roto = validarEstado({ pagina: "ficha", entidad: "prestamo", modo: "editar", etiqueta: "x", campos: [{ bandera: "tasa", verificable: true, importe: false, pide: false, fuentes: ["contrato"], dato: { estado: "diferencia", seleccion: { id: 1, canal: "usuario" }, contra: null } }] });
    assert.ok(roto.errores?.some?.((x) => /diferencia-sin-par/.test(x)) || JSON.stringify(roto).includes("diferencia-sin-par"));
  });
});
