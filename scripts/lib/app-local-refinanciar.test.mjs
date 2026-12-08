// Recibo 0402 — «Registrar un refinanciamiento», de punta a punta, sobre hogares SINTÉTICOS:
//   · la pantalla lista las tarjetas vivas, simula y guarda por los CLI hijos de siempre (el alta del
//     préstamo por la puerta de la ficha y una marca `marcar-pago --traspaso-de` por tarjeta);
//   · el préstamo nace como TU RESPUESTA (observaciones `usuario`/`declarado`, jamás un ✓ documental) y
//     su estado de cuenta lo confirma después por la puerta de I5;
//   · el plan dice la mudanza sin doble conteo: tarjetas abajo, préstamo arriba, lo disponible quieto;
//   · un token caduco no escribe nada; deshacer retira las marcas y el préstamo (queda historia);
//   · la pareja con escritura puede (es reversible: `cotidiana`), con lectura no; y el autor de cada
//     escritura es la sesión (FC_QUIEN), no el formulario.
// TODO ES SINTÉTICO: etiquetas, días, tasas y montos inventados; libro y store temporales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { manejar, pedidoDeRefinanciar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { refinanciar } from "./acciones/refinanciar.mjs";
import { fotoDelCambio } from "./refinanciamiento.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const HOY = "2026-11-19";
process.env.FC_RELOJ_FIJO = "2026-11-19T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = () => ({ ...process.env, NODE_NO_WARNINGS: "1" });

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
const M = (dir, args, entrada = "") => {
  const r = rutasDe(dir);
  return execFileSync("node", [MANT, ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", env: env(), input: entrada, stdio: ["pipe", "pipe", "pipe"] });
};
function leer(dir, sql) {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { return db.prepare(sql).all().map((x) => ({ ...x })); } finally { db.close(); }
}

/** Dos tarjetas con su deuda declarada. Cada prueba lleva su registro de invocaciones propio. */
const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "app-refi-"));
  const previo = process.env.FC_REGISTRO_ESCRITURA;
  process.env.FC_REGISTRO_ESCRITURA = join(dir, "invocaciones.log");
  try {
    M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
    // El saldo de cada tarjeta es el de su ÚLTIMO estado (corte de octubre), anterior al traspaso: un
    // saldo tecleado el día del traspaso o después ya lo traería (regla 2 de la resta) y no bajaría.
    for (const [etq, saldo] of [["Azul sint", "30000"], ["Verde sint", "15000"]]) {
      M(dir, ["set-tarjeta", "--etiqueta", etq, "--titular", "Uno", "--institucion", `${etq.split(" ")[0].toLowerCase()}-sint`,
        "--tasa", "45", "--corte", "19", "--pago", "10", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-19"], `${saldo}\n`);
    }
    await fn(dir);
  } finally {
    if (previo == null) delete process.env.FC_REGISTRO_ESCRITURA; else process.env.FC_REGISTRO_ESCRITURA = previo;
    rmSync(dir, { recursive: true, force: true });
  }
};
const app = (dir, extra = {}) => {
  const r = rutasDe(dir);
  const ctx = {
    rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy: HOY, apagar() {}, ...extra,
  };
  return (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx });
};
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const formDe = (html, action) => {
  const m = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find(([, a]) => a === action);
  assert.ok(m, `no hay formulario ${action}`);
  return Object.fromEntries([...m[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]));
};

const PEDIDO = {
  etiqueta: "Consolida sint", institucion: "banco-sint", monto: "50,000", tasa: "18", plazo: "36", dia_pago: "5", fecha: "2026-11-18",
  "tarjeta.0": "Azul sint", "monto.0": "30000", "tarjeta.1": "Verde sint", "monto.1": "15000",
};
const estado = (dir) => refinanciar.leer({ db: rutasDe(dir).db, store: rutasDe(dir).store, raiz: dir }, { hoy: HOY });
const foto = (dir) => fotoDelCambio(estado(dir).modelo, { prestamo: "Consolida sint", tarjetas: ["Azul sint", "Verde sint"] });

test("REFINANCIAR · simula, guarda y el plan dice la mudanza: tarjetas abajo, préstamo arriba, lo disponible quieto", async () => {
  await conHogar(async (dir) => {
    const ir = app(dir, { quien: "pareja:mac" });
    const antes = foto(dir);
    assert.equal(antes.deuda_tarjetas_centavos, 4500000);
    const ver = ir("GET", RUTAS.refinanciar);
    assert.equal(ver.codigo, 200, ver.errores?.join(", "));
    assert.match(ver.cuerpo, /data-tarjeta="Azul sint"/);
    assert.match(ver.cuerpo, /Registrar un refinanciamiento/);

    const sim = ir("POST", RUTAS.refinanciarSimular, PEDIDO);
    assert.equal(sim.codigo, 200, sim.errores?.join(", "));
    assert.match(sim.cuerpo, /De dónde sale cada cifra/);
    assert.match(sim.cuerpo, /se muda/);
    const guardar = formDe(sim.cuerpo, RUTAS.refinanciarGuardar);
    assert.match(guardar.token, /^[0-9a-f]{64}$/);
    assert.equal(leer(dir, "SELECT COUNT(*) AS n FROM prestamo")[0].n, 0, "simular no escribe");

    const r = await ir("POST", RUTAS.refinanciarGuardar, guardar);
    assert.equal(r.codigo, 200, r.errores?.join(", ") ?? r.cuerpo.slice(0, 400));
    assert.match(r.cuerpo, /Registraste Consolida sint: liquidó 2 tarjetas/);

    // El préstamo: su fila y sus datos como TU RESPUESTA (canal usuario, `declarado`), con su autor.
    const [p] = leer(dir, "SELECT monto_centavos, tasa, plazo, dia_pago, institucion FROM prestamo WHERE etiqueta = 'Consolida sint'");
    assert.deepEqual(p, { monto_centavos: 5000000, tasa: "18", plazo: "36", dia_pago: 5, institucion: "banco-sint" });
    const obs = leer(dir, "SELECT campo, canal, fuente, autor FROM observacion_dato WHERE etiqueta = 'Consolida sint' ORDER BY campo");
    assert.ok(obs.length >= 3);
    for (const o of obs) assert.deepEqual([o.canal, o.autor], ["usuario", "pareja:mac"], o.campo);
    const marcas = leer(dir, "SELECT fuente FROM verificacion WHERE etiqueta = 'Consolida sint'");
    assert.ok(marcas.length > 0 && marcas.every((m) => m.fuente === "declarado"), "una respuesta jamás deja un ✓ documental");

    // Las tarjetas: una marca por tarjeta, tipo otro, por traspaso del préstamo.
    const ph = leer(dir, "SELECT entidad, etiqueta, centavos, tipo, fecha, traspaso_de FROM pago_hecho ORDER BY etiqueta");
    assert.deepEqual(ph, [
      { entidad: "tarjeta", etiqueta: "Azul sint", centavos: 3000000, tipo: "otro", fecha: "2026-11-18", traspaso_de: "Consolida sint" },
      { entidad: "tarjeta", etiqueta: "Verde sint", centavos: 1500000, tipo: "otro", fecha: "2026-11-18", traspaso_de: "Consolida sint" },
    ]);

    // EL PLAN: tarjetas en cero, el préstamo entra, la total sube SÓLO lo que sobró del préstamo y lo
    // disponible del mes no se mueve (el traspaso no salió de la caja).
    const despues = foto(dir);
    assert.deepEqual(despues.tarjetas.map((t) => t.deuda_centavos), [0, 0]);
    assert.equal(despues.prestamo.deuda_centavos, 5000000);
    assert.equal(despues.deuda_total_centavos, antes.deuda_total_centavos + 5000000 - 4500000);
    assert.equal(despues.pagado_mes_centavos, antes.pagado_mes_centavos);
    assert.ok(Number.isInteger(despues.prestamo.mensualidad_centavos) && despues.prestamo.mensualidad_centavos > 0, "la mensualidad nueva sale del plan");
    assert.equal(despues.prestamo.proximo_vencimiento, "2026-12-05");

    // LA ATRIBUCIÓN: cada hijo escribió como la sesión de la pareja, por la app.
    const log = readFileSync(process.env.FC_REGISTRO_ESCRITURA, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const actos = log.filter((x) => x.via === "app-local" && x.escrito);
    assert.ok(actos.some((x) => x.comando === "onboarding-mantenimiento set-prestamo"));
    assert.equal(actos.filter((x) => x.comando === "onboarding-mantenimiento marcar-pago").length, 2);
    for (const x of actos) assert.deepEqual([x.quien, x.dispositivo], ["pareja", "mac"], x.comando);

    // La pantalla lista lo registrado, cada tarjeta con su estado, y ofrece deshacer.
    const otra = ir("GET", RUTAS.refinanciar);
    assert.match(otra.cuerpo, /data-refinanciamiento="Consolida sint"/);
    assert.match(otra.cuerpo, /ningún documento lo ha visto todavía/);
    // El tablero del hogar: mientras el préstamo sea sólo tu respuesta, «Deuda por cuenta» no rinde
    // cifras (la compuerta de siempre, fail-closed). Su estado de cuenta lo confirma por la puerta de
    // I5 y entonces el panel dice la mudanza.
    assert.match(ir("GET", RUTAS.tablero).cuerpo, /data-compuerta="no-confiable"[\s\S]{0,400}Consolida sint·monto/);
    M(dir, ["set-prestamo", "--etiqueta", "Consolida sint", "--monto", "-", "--tasa", "18", "--plazo", "36", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-18"], "50000\n");
    const tablero = ir("GET", RUTAS.tablero);
    assert.equal(tablero.codigo, 200);
    assert.match(tablero.cuerpo, /la pagó Consolida sint/);
    assert.match(tablero.cuerpo, /liquidó Azul sint, Verde sint: esa deuda se mudó al préstamo/);
  });
});

test("REFINANCIAR · el estado de cuenta del préstamo lo confirma por la puerta de I5 (sin otro editor)", async () => {
  await conHogar(async (dir) => {
    const ir = app(dir);
    const r = await ir("POST", RUTAS.refinanciarGuardar, formDe(ir("POST", RUTAS.refinanciarSimular, PEDIDO).cuerpo, RUTAS.refinanciarGuardar));
    assert.equal(r.codigo, 200);
    const acuse = JSON.parse(M(dir, ["set-prestamo", "--etiqueta", "Consolida sint", "--tasa", "18", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-18", "--json"]).trim().split("\n").at(-1));
    assert.equal(acuse.ok, true);
    assert.deepEqual(acuse.datos.find((d) => d.campo === "tasa")?.estado, "confirmada");
  });
});

test("REFINANCIAR · se niega TODO O NADA: más de lo prestado, sin acreedor, mensualidad sin contrato; y un token caduco no escribe", async () => {
  await conHogar(async (dir) => {
    const ir = app(dir);
    const no = ir("POST", RUTAS.refinanciarSimular, { ...PEDIDO, monto: "40000", institucion: "", pago_mensual: "1500" });
    assert.equal(no.codigo, 200);
    for (const cat of ["liquidado-excede-prestamo", "acreedor-requerido", "mensualidad-pide-contrato"]) assert.match(no.cuerpo, new RegExp(`data-error="${cat}"`));
    assert.doesNotMatch(no.cuerpo, new RegExp(`action="${RUTAS.refinanciarGuardar}"`));
    // Simulado, y el libro cambia antes de guardar (otra tarjeta sube su saldo): no se escribe nada.
    const guardar = formDe(ir("POST", RUTAS.refinanciarSimular, PEDIDO).cuerpo, RUTAS.refinanciarGuardar);
    M(dir, ["set-tarjeta", "--etiqueta", "Verde sint", "--tasa", "40", "--fuente", "declarado"]);
    const r = await ir("POST", RUTAS.refinanciarGuardar, guardar);
    assert.equal(r.codigo, 409);
    assert.equal(leer(dir, "SELECT COUNT(*) AS n FROM prestamo")[0].n, 0);
    assert.equal(leer(dir, "SELECT COUNT(*) AS n FROM pago_hecho")[0].n, 0);
  });
});

test("DESHACER · retira las marcas y el préstamo; nada se borra y el plan vuelve a como estaba", async () => {
  await conHogar(async (dir) => {
    const ir = app(dir);
    const antes = foto(dir);
    await ir("POST", RUTAS.refinanciarGuardar, formDe(ir("POST", RUTAS.refinanciarSimular, PEDIDO).cuerpo, RUTAS.refinanciarGuardar));
    const sim = ir("POST", RUTAS.refinanciarDeshacerSimular, { prestamo: "Consolida sint" });
    assert.equal(sim.codigo, 200, sim.errores?.join(", "));
    const r = await ir("POST", RUTAS.refinanciarDeshacerGuardar, formDe(sim.cuerpo, RUTAS.refinanciarDeshacerGuardar));
    assert.equal(r.codigo, 200, r.errores?.join(", ") ?? r.cuerpo.slice(0, 400));
    assert.match(r.cuerpo, /Deshiciste el refinanciamiento de Consolida sint/);
    assert.deepEqual(leer(dir, "SELECT retiro_motivo FROM pago_hecho").map((x) => x.retiro_motivo), ["error-de-captura", "error-de-captura"]);
    assert.equal(leer(dir, "SELECT COUNT(*) AS n FROM prestamo WHERE etiqueta = 'Consolida sint'")[0].n, 1, "el préstamo se retira, no se borra");
    const despues = foto(dir);
    assert.equal(despues.deuda_tarjetas_centavos, antes.deuda_tarjetas_centavos);
    assert.equal(despues.deuda_total_centavos, antes.deuda_total_centavos);
    assert.equal(despues.prestamo, null);
    const otra = ir("POST", RUTAS.refinanciarDeshacerSimular, { prestamo: "Consolida sint" });
    assert.match(otra.cuerpo, /data-error="nada-que-deshacer"/);
  });
});

test("LO SIMULADO ES LO ESCRITO: el antes/después de la pantalla es el modelo que queda tras guardar", async () => {
  await conHogar(async (dir) => {
    const plan = refinanciar.simular(estado(dir), pedidoDeRefinanciar(PEDIDO));
    assert.equal(plan.ok, true, JSON.stringify(plan.errores));
    const ir = app(dir);
    const r = await ir("POST", RUTAS.refinanciarGuardar, formDe(ir("POST", RUTAS.refinanciarSimular, PEDIDO).cuerpo, RUTAS.refinanciarGuardar));
    assert.equal(r.codigo, 200);
    const cuales = { prestamo: plan.etiqueta, tarjetas: plan.liquidaciones.map((l) => l.etiqueta) };
    assert.deepEqual(fotoDelCambio(estado(dir).modelo, cuales), plan.despues);
  });
});

test("LA PUERTA · `marcar-pago --traspaso-de` exige un préstamo VIVO y el tipo otro; guarda la etiqueta canónica", async () => {
  await conHogar(async (dir) => {
    const marcar = (extra, entrada = "100\n") => {
      try { return { codigo: 0, acuse: JSON.parse(M(dir, ["marcar-pago", "--entidad", "tarjeta", "--etiqueta", "Azul sint", "--fecha", "2026-11-18", "--json", ...extra], entrada).trim().split("\n").at(-1)) }; }
      catch (e) { return { codigo: e.status, acuse: JSON.parse(String(e.stdout).trim().split("\n").at(-1)) }; }
    };
    assert.deepEqual(marcar(["--tipo", "otro", "--traspaso-de", "Nadie"]).acuse.errores, ["traspaso-sin-prestamo"]);
    assert.deepEqual(marcar(["--tipo", "minimo", "--traspaso-de", "Nadie"]).acuse.errores, ["traspaso-no-aplica"]);
    M(dir, ["set-prestamo", "--etiqueta", "Consolida sint", "--monto", "-", "--fuente", "declarado"], "50000\n");
    const ok = marcar(["--tipo", "otro", "--traspaso-de", "consolida SINT"]);
    assert.equal(ok.codigo, 0);
    assert.equal(ok.acuse.traspaso_de, "Consolida sint");
    assert.deepEqual(leer(dir, "SELECT traspaso_de FROM pago_hecho"), [{ traspaso_de: "Consolida sint" }]);
  });
});

test("PERMISOS · ver es lectura; registrar y deshacer son cotidianos (reversibles): la pareja con escritura sí, con lectura no", () => {
  assert.equal(CLASES_POR_RUTA[`GET ${RUTAS.refinanciar}`], "lectura");
  for (const r of [RUTAS.refinanciarSimular, RUTAS.refinanciarGuardar, RUTAS.refinanciarDeshacerSimular, RUTAS.refinanciarDeshacerGuardar]) {
    assert.equal(CLASES_POR_RUTA[`POST ${r}`], "cotidiana", r);
  }
  const personas = (rol) => [
    { login: "capitan@example.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
    { login: "pareja@example.invalid", persona: "pareja", nombre: "Pareja sintética", rol },
  ];
  const pide = (rol) => juzgarPermisoHogar({ login: "pareja@example.invalid", metodo: "POST", ruta: RUTAS.refinanciarGuardar, cuerpo: {} }, personas(rol));
  assert.equal(pide("escritura").ok, true);
  assert.equal(pide("lectura").ok, false);
  assert.equal(juzgarPermisoHogar({ login: "pareja@example.invalid", metodo: "GET", ruta: RUTAS.refinanciar }, personas("lectura")).ok, true);
});
