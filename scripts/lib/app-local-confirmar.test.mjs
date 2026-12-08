// Tests del paso «Confirmar» de una cuenta en la app local (PP7, recibo 0418;
// SPEC-onboarding§puesta-a-punto), sobre hogares SINTÉTICOS:
//   · el paso se abre por POST con la identidad de la cuenta EN EL CUERPO (nunca en una URL);
//   · tarjetas de una pregunta: «Sí, es ese» o «Cambió», y la fuente por botones SÓLO al cambiar;
//   · «Sí» sobre un dato declarado NO fabrica un ✓ (re-declara con `declarado`, por el acto
//     `registro` — el MISMO token que la ficha con el mismo pedido);
//   · la diferencia se muestra lado a lado y se resuelve con los actos de I5 (C05/C06):
//     «usar el del estado» deja el valor del documento y su ✓; «mantener el mío» conserva la
//     respuesta, en revisión y sin ✓;
//   · simular NO escribe; un token que ya no corresponde es 409 sin escribir.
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
import { RUTAS } from "./app-local/contrato.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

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
  try {
    return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    // Una escritura que deja un dato en DIFERENCIA sale ≠ 0 y SÍ escribió la observación (I6).
    return e.stdout ?? "";
  }
}
const M = (dir, args, entrada) => cli(MANT, dir, args, entrada);
const V = (dir, args) => cli(VERIF, dir, args);

/** El hogar del paso: una tarjeta con límite DECLARADO y una tasa en DIFERENCIA (respuesta ≠ papel). */
function sembrar(dir, { conDiferencia = true } = {}) {
  M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  M(dir, ["set-tarjeta", "--etiqueta", "Azul sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Azul sint", "--campo", "limite", "--fuente", "declarado", "--fecha", "2026-08-01"]);
  if (conDiferencia) M(dir, ["set-tarjeta", "--etiqueta", "Azul sint", "--tasa", "50", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01", "--json"]);
}
const conHogar = async (n, fn, opciones) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-confirmar-")));
  try { for (const d of dirs) sembrar(d, opciones); await fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};

const app = (dir, extra = {}) => {
  const r = rutasDe(dir);
  const ctx = {
    rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy: HOY, apagar() {}, ...extra,
  };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const abrirPaso = (a, extra = {}) => a("POST", RUTAS.registroConfirmar, { entidad: "tarjeta", etiqueta: "Azul sint", ...extra });
const lectura = (dir, sql) => {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
};
const marcaDe = (dir, campo) => lectura(dir, `SELECT fuente, verificado_en FROM verificacion WHERE entidad = 'tarjeta' AND campo = '${campo}'`)[0] ?? null;
// Las filas del libro son objetos de prototipo nulo: se comparan por campos, nunca por deepEqual.
const igualMarca = (m, fuente, fecha) => Boolean(m) && m.fuente === fuente && m.verificado_en === fecha;
const tokenDe = (html, ruta) => {
  const form = html.match(new RegExp(`<form method="post" action="${ruta.replaceAll("/", "\\/")}">[\\s\\S]*?<\\/form>`))?.[0] ?? null;
  return form?.match(/name="token" value="([0-9a-f]{64})"/)?.[1] ?? null;
};

test("§CNF-1 · el paso se abre por POST con la cuenta en el cuerpo: una tarjeta por dato, la fuente sólo al cambiar", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    const r = await abrirPaso(a);
    assert.equal(r.codigo, 200, r.cuerpo);
    // La diferencia de la tasa absorbe su «por confirmar»: una sola tarjeta por dato.
    const tarjetas = [...r.cuerpo.matchAll(/data-tarjeta="(\w+)" data-campo="(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(tarjetas, ["valor:corte", "valor:pago", "diferencia:tasa", "vacia:cat", "valor:limite"]);
    // P5 (recibo 0425): el límite ya está contestado (tu palabra): baja a «Contestado · espera papel», con el
    // papel que lo confirmaría; la cabeza cuenta lo que falta contestar y lo que espera papel.
    assert.match(r.cuerpo, /Te faltan 4 por contestar · 1 espera papel/, "el número es el de las tarjetas, no el de las claves (la diferencia absorbe la suya)");
    const grupo = r.cuerpo.match(/data-grupo="espera-papel">[\s\S]*?(?=id="cnf-deuda-hoy"|<\/main>)/)?.[0] ?? "";
    assert.match(grupo, /Contestado · espera papel/);
    assert.match(grupo, /data-tarjeta="valor" data-campo="limite"[^>]*data-espera-papel/);
    assert.match(grupo, /Lo confirma tu estado de cuenta o la app de tu banco; mientras, cuenta como contestado/, "un límite lo confirma cualquier estado: sin mes");
    // «Sí, es ese» sólo en el límite (declarado, admisible y sin papel); el resto, «Cambió» directo.
    const limite = r.cuerpo.match(/data-tarjeta="valor" data-campo="limite"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(limite, />Sí, es ese</);
    assert.match(limite, />Cambió</);
    // La fuente se pregunta SÓLO al cambiar: antes del «Cambió» no está; dentro, sí.
    assert.doesNotMatch(limite.split(">Cambió</")[0], /¿De dónde lo sacaste\?/);
    assert.match(limite.split(">Cambió</")[1] ?? "", /¿De dónde lo sacaste\?/);
    const corte = r.cuerpo.match(/data-tarjeta="valor" data-campo="corte"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.doesNotMatch(corte, />Sí, es ese</, "corte no admite declarado: no hay «Sí» de memoria");
    // La diferencia, lado a lado, con los dos actos de I5 y las dos observaciones.
    const tasa = r.cuerpo.match(/data-tarjeta="diferencia"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(tasa, /Estado de cuenta · 1 oct/);
    assert.match(tasa, /Tu respuesta/);
    assert.match(tasa, /Usar el del estado de cuenta/);
    assert.match(tasa, /Mantener el mío/);
    assert.equal([...tasa.matchAll(/name="observacion"/g)].length, 2);
    // La cuenta que no está no abre una puerta falsa; sin identidad, 400.
    assert.equal((await a("POST", RUTAS.registroConfirmar, { entidad: "tarjeta", etiqueta: "No existe sint" })).codigo, 409);
    assert.equal((await a("POST", RUTAS.registroConfirmar, { entidad: "tarjeta" })).codigo, 400);
  });
});

test("§CNF-2 · «Sí, es ese» sobre un dato declarado NO fabrica un ✓: queda tu palabra de hoy", async () => {
  await conHogar(2, async (dir, testigo) => {
    const a = app(dir);
    const pedido = { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "limite", respuesta: "si", "v.limite": "30,000", "f.limite": "declarado" };
    const sim = await a("POST", RUTAS.registroConfirmarSimular, pedido);
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.match(sim.cuerpo, /Confirmarías Límite como tu palabra de hoy/);
    assert.match(sim.cuerpo, /no gana ✓ — eso lo da un papel/);
    // El MISMO pedido por la ficha da el MISMO token: es el mismo acto, no uno nuevo.
    const simT = app(testigo)("POST", RUTAS.registroSimular, { entidad: "tarjeta", modo: "editar", etiqueta: "Azul sint", "v.limite": "30,000", "f.limite": "declarado" });
    assert.equal(tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar), tokenDe(simT.cuerpo, RUTAS.registroGuardar));
    const g = await a("POST", RUTAS.registroConfirmarGuardar, { ...pedido, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar) });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(g.cuerpo, /Anotado: Límite de Azul sint quedó como tu palabra de hoy y ya cuenta como contestado — sin ✓: eso lo da un papel, tu estado de cuenta o la app de tu banco/);
    // La marca es `declarado` (no verifica) y el valor no cambió: ningún ✓ fabricado.
    assert.ok(igualMarca(marcaDe(dir, "limite"), "declarado", HOY), "la marca es declarado, no un papel");
    assert.equal(lectura(dir, "SELECT limite_centavos FROM tarjeta")[0].limite_centavos, 3000000, "el valor no cambió");
    // Y la tarjeta sigue en el paso: lo declarado no se verifica solo (jueces intactos).
    const re = await abrirPaso(a);
    assert.match(re.cuerpo, /data-tarjeta="valor" data-campo="limite"/);
    assert.match(re.cuerpo, /Tu palabra, 8 oct · ningún papel lo ha confirmado/);
  });
});

test("§CNF-3 · «Cambió»: la fuente por botones, la fecha sólo del papel; un papel que coincide CIERRA y uno que no ABRE la diferencia", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    // Un valor NUEVO sin fuente: el acto lo niega en su lugar (la guarda de la ficha, no una nueva).
    const sinFuente = await a("POST", RUTAS.registroConfirmarSimular, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "corte", respuesta: "cambio", "v.corte": "6" });
    assert.equal(sinFuente.codigo, 200);
    assert.match(sinFuente.cuerpo, /elige el papel \(o «lo sé de memoria»\)/);
    // Un papel pide SU fecha.
    const sinFecha = await a("POST", RUTAS.registroConfirmarSimular, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "corte", respuesta: "cambio", "v.corte": "5", "f.corte": "estado-de-cuenta" });
    assert.match(sinFecha.cuerpo, /falta la fecha del papel/);
    // El papel que dice LO MISMO confirma (C03): ✓ del papel, y la tarjeta sale del paso.
    const pedido = { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "corte", respuesta: "cambio", "v.corte": "5", "f.corte": "estado-de-cuenta", "fecha.estado-de-cuenta": "2026-10-01" };
    const sim = await a("POST", RUTAS.registroConfirmarSimular, pedido);
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.match(sim.cuerpo, /✓ estado de cuenta, 1 oct/);
    assert.match(sim.cuerpo, /coincide con lo que ya estaba; queda una sola cifra/);
    const g = await a("POST", RUTAS.registroConfirmarGuardar, { ...pedido, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar) });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.ok(igualMarca(marcaDe(dir, "corte"), "estado-de-cuenta", "2026-10-01"), "el papel verifica con SU fecha");
    const re = await abrirPaso(a);
    assert.doesNotMatch(re.cuerpo, /data-campo="corte"/, "el papel vigente cierra el pendiente");
    // El papel que dice OTRA COSA no pisa tu respuesta: abre la diferencia (C08) y el paso la muestra.
    const otro = { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "pago", respuesta: "cambio", "v.pago": "27", "f.pago": "estado-de-cuenta", "fecha.estado-de-cuenta": "2026-10-01" };
    const sim2 = await a("POST", RUTAS.registroConfirmarSimular, otro);
    assert.equal(sim2.codigo, 200, sim2.cuerpo);
    assert.match(sim2.cuerpo, /el documento dice otra cosa que lo que se usa; no se cambia sin que elijas/);
    const g2 = await a("POST", RUTAS.registroConfirmarGuardar, { ...otro, token: tokenDe(sim2.cuerpo, RUTAS.registroConfirmarGuardar) });
    assert.equal(g2.codigo, 200, g2.cuerpo);
    assert.equal(lectura(dir, "SELECT pago FROM tarjeta")[0].pago, 9, "tu respuesta no se pisó");
    const re2 = await abrirPaso(a);
    assert.match(re2.cuerpo, /data-tarjeta="diferencia" data-campo="pago"/, "la diferencia vuelve al paso, lado a lado");
  });
});

test("§CNF-4 · la diferencia lado a lado: usar el del estado (C05/C06) deja el documento y su ✓", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    const r0 = await abrirPaso(a);
    const tasa = r0.cuerpo.match(/data-tarjeta="diferencia"[\s\S]*?<\/section>/)?.[0] ?? "";
    const docId = tasa.match(/acto" value="usar-documento"[^]*?observacion" value="(\d+)"/)?.[1];
    assert.ok(docId, "el acto nombra la observación del documento");
    const sim = await a("POST", RUTAS.registroConfirmarDatoSimular, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "tasa", acto: "usar-documento", observacion: docId });
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.match(sim.cuerpo, /Usarías el del estado de cuenta/);
    const g = await a("POST", RUTAS.registroConfirmarDatoGuardar, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "tasa", acto: "usar-documento", observacion: docId, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarDatoGuardar) });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(g.cuerpo, /ahora es el del documento/);
    assert.equal(lectura(dir, "SELECT tasa FROM tarjeta")[0].tasa, "50", "el dato es el del documento");
    assert.ok(igualMarca(marcaDe(dir, "tasa"), "estado-de-cuenta", "2026-10-01"), "el ✓ es del papel");
    const re = await abrirPaso(a);
    assert.doesNotMatch(re.cuerpo, /data-tarjeta="diferencia"/, "la elección cierra la tarjeta de la diferencia");
  });
});

test("§CNF-5 · mantener el mío (C06): tu respuesta sigue, en revisión y sin ✓", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    const r0 = await abrirPaso(a);
    const tasa = r0.cuerpo.match(/data-tarjeta="diferencia"[\s\S]*?<\/section>/)?.[0] ?? "";
    const respId = tasa.match(/acto" value="mantener-respuesta"[^]*?observacion" value="(\d+)"/)?.[1];
    assert.ok(respId);
    const sim = await a("POST", RUTAS.registroConfirmarDatoSimular, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "tasa", acto: "mantener-respuesta", observacion: respId });
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.match(sim.cuerpo, /Mantendrías tu respuesta, en revisión/);
    const g = await a("POST", RUTAS.registroConfirmarDatoGuardar, { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "tasa", acto: "mantener-respuesta", observacion: respId, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarDatoGuardar) });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(g.cuerpo, /sigue con tu respuesta, en revisión/);
    assert.equal(lectura(dir, "SELECT tasa FROM tarjeta")[0].tasa, "48", "el valor usado sigue siendo tu respuesta");
    assert.ok(!marcaDe(dir, "tasa") || marcaDe(dir, "tasa").fuente === "declarado", "sin ✓ de papel");
    assert.equal(lectura(dir, "SELECT acto FROM resolucion_dato")[0]?.acto, "mantener-respuesta");
    const re = await abrirPaso(a);
    assert.doesNotMatch(re.cuerpo, /data-tarjeta="diferencia"/);
  });
});

test("§CNF-6 · un token que ya no corresponde es 409 y no escribe nada", async () => {
  await conHogar(1, async (dir) => {
    const a = app(dir);
    const pedido = { entidad: "tarjeta", etiqueta: "Azul sint", bandera: "limite", respuesta: "si", "v.limite": "30,000", "f.limite": "declarado" };
    const sim = await a("POST", RUTAS.registroConfirmarSimular, pedido);
    const token = tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar);
    // Otro acto escribe en medio: lo que se vio ya no es lo que hay.
    M(dir, ["set-tarjeta", "--etiqueta", "Azul sint", "--corte", "6"]);
    const g = await a("POST", RUTAS.registroConfirmarGuardar, { ...pedido, token });
    assert.equal(g.codigo, 409, g.cuerpo);
    assert.match(g.cuerpo, /simulacion-caducada|cambiaron/);
    assert.ok(igualMarca(marcaDe(dir, "limite"), "declarado", "2026-08-01"), "nada se escribió");
  });
});
