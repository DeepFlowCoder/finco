// `progresoDeHorizonte` (SPEC-finanzas§horizontes-H1, M2; D4 = a): el avance de una meta por el saldo
// de su cuenta en cascada, o por flujos como hoy; brecha, meses, aportación y un veredicto cerrado.
// PURO: etiquetas y montos INVENTADOS, sin ledger; ningún test lee data/.
//
// Correr: node --test scripts/lib/progreso-horizonte.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  progresoDeHorizonte, plazoDeMeta, VEREDICTOS_DE_HORIZONTE, MEDIDAS_DE_AVANCE, MOTIVOS_DE_HORIZONTE, RE_DEADLINE_HORIZONTE,
  resolverLibreDeDeudas, SUPUESTO_TRAS_DEUDA,
} from "./progreso-horizonte.mjs";
import { progresoDeMetas } from "./reconciliar.mjs";
import { RE_DEADLINE } from "./onboarding-mantenimiento.mjs";
import { ESTADOS_DE_CELDA, FUENTES_DE_CELDA } from "./pagos-contrato.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HOY = "2026-10-08";

const meta = (etiqueta, o = {}) => ({
  etiqueta, target_centavos: null, deadline: null, orden: null, depende_de: null, estado: "activa", cuenta: null, ...o,
});
const verif = (etiqueta, verificado_en, fuente = "estado-de-cuenta") => ({ entidad: "cuenta", etiqueta, campo: "saldo", fuente, verificado_en });
const correr = (p) => progresoDeHorizonte({ hoy: HOY, ...p });
const de = (lista, etq) => lista.find((x) => x.etiqueta === etq);

/** Las reglas de `Celda` que el validador del contrato exige (pagos-contrato.mjs), sobre cada cifra. */
function celdaValida(c, ruta) {
  assert.ok(ESTADOS_DE_CELDA.includes(c.estado), `${ruta}: estado ${c.estado}`);
  assert.ok(FUENTES_DE_CELDA.includes(c.fuente ?? null), `${ruta}: fuente ${c.fuente}`);
  assert.equal(c.estado === "sin-dato", c.centavos === null, `${ruta}: un hueco y un cero no comparten cara`);
  assert.ok(c.centavos === null || Number.isInteger(c.centavos), `${ruta}: centavos enteros`);
  if (c.estado === "sin-dato") assert.ok(c.motivo, `${ruta}: sin-dato sin motivo`);
  if (c.motivo != null) assert.ok(typeof c.glosa === "string" && c.glosa.trim(), `${ruta}: motivo ${c.motivo} sin glosa`);
  if (c.estado === "derivado") assert.ok(typeof c.supuesto === "string" && c.supuesto.trim(), `${ruta}: derivado sin supuesto`);
  for (const k of ["centavos", "estado", "fuente", "periodo", "vigente", "motivo", "glosa", "supuesto"]) assert.ok(k in c, `${ruta}: falta ${k}`);
}
function todoValido(lista) {
  for (const x of lista) {
    assert.ok(VEREDICTOS_DE_HORIZONTE.includes(x.veredicto), `${x.etiqueta}: veredicto ${x.veredicto} fuera del vocabulario`);
    assert.ok(MEDIDAS_DE_AVANCE.includes(x.medida));
    for (const k of ["objetivo", "avance", "brecha", "aportacion"]) celdaValida(x[k], `${x.etiqueta}.${k}`);
    // La cifra mensual existe SÓLO cuando el veredicto la pide.
    assert.equal(x.aportacion.estado !== "sin-dato", x.veredicto === "pide-aporte", `${x.etiqueta}: aportación vs veredicto`);
  }
  return lista;
}

// ── PURO ─────────────────────────────────────────────────────────────────────────────────────

function clausura(archivo) {
  const vistos = new Set();
  const nodo = new Set();
  const visitar = (f) => {
    if (vistos.has(f)) return;
    vistos.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gms)) {
      if (m[1].startsWith("node:")) nodo.add(m[1]);
      else if (m[1].startsWith(".")) visitar(resolve(dirname(f), m[1]));
    }
  };
  visitar(resolve(archivo));
  return { archivos: [...vistos].map((f) => f.split("/scripts/lib/")[1] ?? f), nodo: [...nodo] };
}

test("§HZ-0 PURO: ni `node:fs` ni `ledger.mjs` entran, ni directo ni transitivamente; sin reloj", () => {
  const c = clausura(join(HERE, "progreso-horizonte.mjs"));
  assert.ok(c.archivos.length > 3, "la clausura no se recorrió: el test sería vacuo");
  assert.equal(c.nodo.includes("node:fs"), false);
  assert.equal(c.archivos.some((a) => a === "ledger.mjs" || a.startsWith("ledger/")), false);
  const src = readFileSync(join(HERE, "progreso-horizonte.mjs"), "utf8").split("\n").filter((l) => !/^\s*(\*|\/\/)/.test(l)).join("\n");
  assert.equal(/new Date\(\s*\)|Date\.now\(/.test(src), false);
  assert.throws(() => progresoDeHorizonte({ metas: [] }), /hoy debe ser/);
});

test("§HZ-0b la regla del plazo es la MISMA que `RE_DEADLINE` (se repite por pureza; la igualdad se mide)", () => {
  assert.equal(RE_DEADLINE_HORIZONTE.source, RE_DEADLINE.source);
  assert.equal(RE_DEADLINE_HORIZONTE.flags, RE_DEADLINE.flags);
});

// ── H3: sin objetivo NADA acerca a nada (sabotaje `target ?? 0` ⇒ ROJO) ──────────────────────

test("§HZ-1 (H3) una meta SIN objetivo no se alcanza con NINGÚN saldo: sin-objetivo, sin avance, sin brecha ni %", () => {
  const r = todoValido(correr({
    metas: [meta("viaje-sintetico", { cuenta: "ahorro-sintetico", deadline: "2027-06" }), meta("fondo-sintetico", { deadline: "2027-06" })],
    cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 987654 }],
    verificaciones: [verif("ahorro-sintetico", "2026-10-01")],
    filas: [{ meta: "fondo-sintetico", monto_centavos: -5000 }],
  }));
  for (const etq of ["viaje-sintetico", "fondo-sintetico"]) {
    const x = de(r, etq);
    assert.equal(x.veredicto, "sin-objetivo", `${etq}: con \`target ?? 0\` cualquier avance la «alcanzaría»`);
    assert.equal(x.objetivo.estado, "sin-dato");
    assert.equal(x.avance.centavos, null);
    assert.equal(x.brecha.centavos, null);
    assert.equal(x.progreso_pct, null);
    assert.equal(x.avance.motivo, "meta-sin-objetivo");
  }
});

test("§HZ-1b un objetivo inválido se NOMBRA distinto de uno ausente", () => {
  const [x] = todoValido(correr({ metas: [meta("raro-sintetico", { target_centavos: -1 })] }));
  assert.equal(x.veredicto, "sin-objetivo");
  assert.equal(x.objetivo.motivo, "objetivo-invalido");
});

// ── D4 = a: el avance es el saldo de la cuenta, en cascada por orden ─────────────────────────

test("§HZ-2 una meta sola en su cuenta mide el saldo ENTERO, y la celda dice que está verificado", () => {
  const [x] = todoValido(correr({
    metas: [meta("colchon-sintetico", { cuenta: "ahorro-sintetico", target_centavos: 600000, deadline: "2027-03" })],
    cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 200000 }],
    verificaciones: [verif("ahorro-sintetico", "2026-09-30")],
  }));
  assert.equal(x.medida, "cuenta");
  assert.deepEqual([x.avance.centavos, x.avance.estado, x.avance.fuente, x.avance.vigente, x.avance.periodo], [200000, "medido", "estado-de-cuenta", true, "2026-09"]);
  assert.equal(x.brecha.centavos, 400000);
  assert.equal(x.progreso_pct, 33.33);
  assert.equal(x.meses_restantes, 6);           // oct, nov, dic, ene, feb, mar
  assert.equal(x.veredicto, "pide-aporte");
  assert.equal(x.aportacion.centavos, 66667);   // 400000 / 6 hacia arriba
  assert.equal(x.aportacion.estado, "derivado");
});

test("§HZ-3 CASCADA: dos metas en una cuenta se llenan por ORDEN (no por el orden de llegada); la última toma lo que sobra", () => {
  const cuentas = [{ etiqueta: "ahorro-sintetico", saldo_centavos: 300000 }];
  const a = meta("colchon-sintetico", { cuenta: "ahorro-sintetico", orden: 1, target_centavos: 100000, deadline: "2027-06" });
  const b = meta("viaje-sintetico", { cuenta: "Ahorro-Sintetico", orden: 2, target_centavos: 500000, deadline: "2027-06" });
  for (const metas of [[a, b], [b, a]]) {
    const r = todoValido(correr({ metas, cuentas, verificaciones: [verif("ahorro-sintetico", "2026-10-01")] }));
    assert.equal(de(r, "colchon-sintetico").avance.centavos, 100000, "la primera toma hasta su objetivo");
    assert.equal(de(r, "viaje-sintetico").avance.centavos, 200000, "la segunda, lo que queda");
    assert.equal(de(r, "colchon-sintetico").veredicto, "alcanzada");
    assert.equal(de(r, "viaje-sintetico").veredicto, "pide-aporte");
    for (const x of r) {
      assert.equal(x.avance.estado, "derivado");
      assert.match(x.avance.supuesto, /cascada por orden/);
      assert.equal(x.avance.vigente, true, "la cascada conserva la vigencia del saldo");
    }
  }
  // La suma de la cascada ES el saldo: nada se crea ni se pierde, ni cuando sobra.
  const r = correr({ metas: [a, b], cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 900000 }] });
  assert.equal(de(r, "colchon-sintetico").avance.centavos + de(r, "viaje-sintetico").avance.centavos, 900000);
  assert.equal(de(r, "viaje-sintetico").avance.centavos, 800000);
  assert.equal(de(r, "viaje-sintetico").veredicto, "alcanzada");
});

test("§HZ-3b la cascada es FAIL-CLOSED: sin orden no se reparte; una meta sin objetivo arriba deja sin medida a las de abajo", () => {
  const cuentas = [{ etiqueta: "ahorro-sintetico", saldo_centavos: 300000 }];
  const sinOrden = todoValido(correr({ cuentas, metas: [
    meta("a-sintetica", { cuenta: "ahorro-sintetico", orden: 1, target_centavos: 100000 }),
    meta("b-sintetica", { cuenta: "ahorro-sintetico", target_centavos: 100000 }),
  ] }));
  for (const x of sinOrden) { assert.equal(x.veredicto, "sin-medida"); assert.equal(x.avance.motivo, "cascada-sin-orden"); }

  const hueco = todoValido(correr({ cuentas, metas: [
    meta("a-sintetica", { cuenta: "ahorro-sintetico", orden: 1 }),
    meta("b-sintetica", { cuenta: "ahorro-sintetico", orden: 2, target_centavos: 100000 }),
  ] }));
  assert.equal(de(hueco, "a-sintetica").veredicto, "sin-objetivo");
  assert.equal(de(hueco, "b-sintetica").veredicto, "sin-medida");
  assert.equal(de(hueco, "b-sintetica").avance.motivo, "cascada-con-hueco-arriba");
});

test("§HZ-3c una meta CERRADA sale del reparto: no le quita saldo a las demás", () => {
  const r = todoValido(correr({
    cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 300000 }],
    metas: [
      meta("vieja-sintetica", { cuenta: "ahorro-sintetico", orden: 1, target_centavos: 300000, estado: "cerrada" }),
      meta("nueva-sintetica", { cuenta: "ahorro-sintetico", orden: 2, target_centavos: 500000, deadline: "2027-06" }),
    ],
  }));
  assert.equal(de(r, "vieja-sintetica").veredicto, "no-activa");
  assert.equal(de(r, "vieja-sintetica").avance.motivo, "meta-cerrada");
  assert.equal(de(r, "nueva-sintetica").avance.centavos, 300000);
});

test("§HZ-4 SALDO CADUCADO: el número sigue, pero la celda DICE que es de entonces (35 días de `cuenta.saldo`)", () => {
  const metas = [meta("colchon-sintetico", { cuenta: "ahorro-sintetico", target_centavos: 600000, deadline: "2027-03" })];
  const cuentas = [{ etiqueta: "ahorro-sintetico", saldo_centavos: 200000 }];
  const [viejo] = todoValido(correr({ metas, cuentas, verificaciones: [verif("ahorro-sintetico", "2026-07-31")] }));
  assert.equal(viejo.avance.centavos, 200000);
  assert.equal(viejo.avance.vigente, false);
  assert.equal(viejo.avance.motivo, "saldo-de-cuenta-caducado");
  assert.equal(viejo.avance.periodo, "2026-07");
  assert.match(viejo.avance.glosa, /de entonces/);
  // En el borde: 35 días exactos todavía valen.
  const [borde] = correr({ metas, cuentas, verificaciones: [verif("ahorro-sintetico", "2026-09-03")] });
  assert.equal(borde.avance.vigente, true);
  // Una cascada hereda la caducidad.
  const r = todoValido(correr({ cuentas, verificaciones: [verif("ahorro-sintetico", "2026-07-31")], metas: [
    meta("a-sintetica", { cuenta: "ahorro-sintetico", orden: 1, target_centavos: 100000 }),
    meta("b-sintetica", { cuenta: "ahorro-sintetico", orden: 2, target_centavos: 100000 }),
  ] }));
  for (const x of r) { assert.equal(x.avance.vigente, false); assert.equal(x.avance.motivo, "saldo-de-cuenta-caducado"); }
});

test("§HZ-4b sin marca de documento el saldo es DECLARADO; sin saldo o sin cuenta, la meta queda sin medida", () => {
  const metas = [meta("colchon-sintetico", { cuenta: "ahorro-sintetico", target_centavos: 600000, deadline: "2027-03" })];
  const [tecleado] = todoValido(correr({ metas, cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 200000 }] }));
  assert.equal(tecleado.avance.estado, "declarado");
  const [dicho] = todoValido(correr({ metas, cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 200000 }], verificaciones: [verif("ahorro-sintetico", "2026-10-01", "declarado")] }));
  assert.equal(dicho.avance.estado, "declarado", "una marca `declarado` no verifica");
  const [vacia] = todoValido(correr({ metas, cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: null }] }));
  assert.deepEqual([vacia.veredicto, vacia.avance.motivo], ["sin-medida", "cuenta-sin-saldo"]);
  const [nadie] = todoValido(correr({ metas, cuentas: [] }));
  assert.deepEqual([nadie.veredicto, nadie.avance.motivo], ["sin-medida", "cuenta-inexistente"]);
});

// ── El tiempo: vencida, sin plazo, meses restantes ───────────────────────────────────────────

test("§HZ-5 VENCIDA: el plazo pasó sin llegar (mes completo o día); este mes todavía es 1 mes", () => {
  const cuentas = [{ etiqueta: "ahorro-sintetico", saldo_centavos: 100000 }];
  const con = (deadline) => correr({ cuentas, metas: [meta("m-sintetica", { cuenta: "ahorro-sintetico", target_centavos: 400000, deadline })] })[0];
  for (const d of ["2026-09", "2026-10-07", "2025-12-31"]) {
    const x = todoValido([con(d)])[0];
    assert.equal(x.veredicto, "vencida", d);
    assert.equal(x.meses_restantes, null);
    assert.equal(x.aportacion.motivo, "plazo-vencido");
  }
  const hoyMismo = con("2026-10-08");
  assert.deepEqual([hoyMismo.veredicto, hoyMismo.meses_restantes, hoyMismo.aportacion.centavos], ["pide-aporte", 1, 300000]);
  assert.deepEqual([con("2026-10").meses_restantes, con("2027-01").meses_restantes], [1, 4]);
  // Alcanzada gana a vencida: llegar tarde sigue siendo llegar.
  const llegó = correr({ cuentas: [{ etiqueta: "ahorro-sintetico", saldo_centavos: 500000 }], metas: [meta("m-sintetica", { cuenta: "ahorro-sintetico", target_centavos: 400000, deadline: "2026-01" })] })[0];
  assert.equal(llegó.veredicto, "alcanzada");
});

test("§HZ-5b sin plazo (o `indefinido`) no hay aportación: sería inventar una velocidad", () => {
  for (const deadline of [null, "", "indefinido", "INDEFINIDO", "no-es-fecha"]) {
    assert.deepEqual(plazoDeMeta(deadline, HOY), { estado: "sin-plazo" }, String(deadline));
    const [x] = todoValido(correr({ metas: [meta("m-sintetica", { target_centavos: 100000, deadline })] }));
    assert.equal(x.veredicto, "sin-plazo");
  }
});

// ── La cadena y el estado ────────────────────────────────────────────────────────────────────

test("§HZ-6 EN ESPERA: depende de una meta que no se alcanza; en cuanto se alcanza, pide aporte", () => {
  const cuentas = (saldo) => [{ etiqueta: "ahorro-sintetico", saldo_centavos: saldo }];
  const metas = [
    meta("colchon-sintetico", { cuenta: "ahorro-sintetico", orden: 1, target_centavos: 100000, deadline: "2027-06" }),
    meta("casa-sintetica", { orden: 2, depende_de: "Colchon-Sintetico", target_centavos: 900000, deadline: "2030-12" }),
  ];
  const antes = todoValido(correr({ metas, cuentas: cuentas(50000) }));
  assert.equal(de(antes, "casa-sintetica").veredicto, "en-espera");
  assert.equal(de(antes, "casa-sintetica").aportacion.motivo, "en-espera");
  const despues = todoValido(correr({ metas, cuentas: cuentas(100000) }));
  assert.equal(de(despues, "colchon-sintetico").veredicto, "alcanzada");
  assert.equal(de(despues, "casa-sintetica").veredicto, "pide-aporte");
});

test("§HZ-7 una meta PAUSADA o sin estado declarado no pide aporte (NULL no se lee como `activa`)", () => {
  for (const estado of ["pausada", null]) {
    const [x] = todoValido(correr({ metas: [meta("m-sintetica", { estado, target_centavos: 100000, deadline: "2027-06" })] }));
    assert.equal(x.veredicto, "no-activa", String(estado));
    assert.equal(x.aportacion.motivo, "meta-no-activa");
  }
});

// ── Una meta sin cuenta da lo MISMO que `progresoDeMetas` ────────────────────────────────────

test("§HZ-8 una meta SIN cuenta da lo mismo que `progresoDeMetas` (acumulado, brecha, %, movimientos)", () => {
  const metas = [
    meta("viaje-sintetico", { target_centavos: 300000, deadline: "2027-06" }),
    meta("fondo-sintetico", { target_centavos: 0 }),
    meta("devuelto-sintetico", { target_centavos: 100000 }),
    meta("vacio-sintetico", { target_centavos: 50000 }),
    meta("ignorado-sintetico"),
  ];
  const filas = [
    { meta: "viaje-sintetico", monto_centavos: -120000 },
    { meta: "viaje-sintetico", monto_centavos: -30000 },
    { meta: "viaje-sintetico", monto_centavos: 10000 },
    { meta: "devuelto-sintetico", monto_centavos: 25000 },
    { meta: "fondo-sintetico", monto_centavos: -1 },
    { meta: "otra-cosa", monto_centavos: -999 },
  ];
  const ref = progresoDeMetas(metas, filas);
  const r = todoValido(correr({ metas, filas }));
  for (const p of ref) {
    const x = de(r, p.etiqueta);
    assert.equal(x.medida, "flujos");
    assert.equal(x.n_movimientos, p.n_movimientos, p.etiqueta);
    assert.equal(x.objetivo.centavos, p.target_centavos, p.etiqueta);
    assert.equal(x.avance.centavos, p.acumulado_centavos, p.etiqueta);
    assert.equal(x.brecha.centavos, p.brecha_centavos, p.etiqueta);
    assert.equal(x.progreso_pct, p.progreso_pct, p.etiqueta);
    assert.equal(x.veredicto === "alcanzada", p.estado === "alcanzada", p.etiqueta);
    assert.equal(x.veredicto === "sin-objetivo", p.estado === "no-declarada", p.etiqueta);
  }
  assert.equal(de(r, "viaje-sintetico").aportacion.centavos, Math.ceil(160000 / 9));
});

test("§HZ-9 los motivos son un vocabulario CERRADO con glosa; el veredicto también", () => {
  for (const [k, g] of Object.entries(MOTIVOS_DE_HORIZONTE)) {
    assert.match(k, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(g.trim());
  }
  assert.equal(new Set(VEREDICTOS_DE_HORIZONTE).size, VEREDICTOS_DE_HORIZONTE.length);
});

// ── M5 · `libre-de-deudas` (D7 = a): el mes de inicio es el mes libre del nivel; la fecha, el abono que se libera ──

/** Un camino de UN nivel, a mano: lo que el tablero lee de `hoy_.libre` y `hoy_.a_deuda.calculado`. */
const camino = (libre_en, abono, o = {}) => ({
  nivel: "moderado-sint", hay_deuda: true, libre_en, motivo: null,
  abono: { centavos: abono, estado: abono == null ? "sin-dato" : "derivado", fuente: "modelo", motivo: abono == null ? "gasto-no-medido" : null },
  ...o,
});
const resolver = (metas, cam) => resolverLibreDeDeudas(todoValido(correr({ metas })), { hoy: HOY, camino: cam });
const tdDe = (lista, etq) => de(lista, etq).tras_deuda;

test("§HZ-10 SIN el camino, una meta que espera quedar libre de deudas ESPERA (jamás se coteja contra una meta con ese nombre)", () => {
  const metas = [meta("depto-sintetico", { target_centavos: 900000, depende_de: "libre-de-deudas", orden: 1 })];
  const [x] = todoValido(correr({ metas }));
  assert.deepEqual([x.veredicto, x.aportacion.motivo], ["en-espera", "espera-libre-de-deudas"]);
  // Una meta (sembrada antes de la reserva) que se llama así y ya está «alcanzada» NO suelta a nadie.
  const con = todoValido(correr({ metas: [...metas, meta("Libre-De-Deudas", { target_centavos: 0, orden: 2 })] }));
  assert.equal(de(con, "Libre-De-Deudas").veredicto, "alcanzada");
  assert.equal(de(con, "depto-sintetico").veredicto, "en-espera", "el valor reservado no es una meta");
  // …y quien mira el camino lo dice AMBIGUO, sin fecha.
  const r = resolverLibreDeDeudas(con, { hoy: HOY, camino: camino("2027-03", 100000) });
  assert.deepEqual([tdDe(r, "depto-sintetico").motivo, tdDe(r, "depto-sintetico").fecha_estimada], ["libre-de-deudas-ambiguo", null]);
  // Sin camino (otra superficie): un hueco nombrado, no una fecha.
  const sin = resolverLibreDeDeudas(todoValido(correr({ metas })), { hoy: HOY, camino: null });
  assert.equal(tdDe(sin, "depto-sintetico").motivo, "libre-de-deudas-sin-camino");
});

test("§HZ-11 el MES DE INICIO es el libre_en del camino y la fecha sale del ABONO QUE SE LIBERA; otro nivel (otro mes libre, otro abono) MUEVE la fecha", () => {
  const metas = [meta("depto-sintetico", { target_centavos: 900000, depende_de: "Libre-de-Deudas", orden: 1, deadline: "2027-12" })];
  const r = resolver(metas, camino("2027-03", 300000));
  const x = de(r, "depto-sintetico");
  // 9,000 ÷ 3,000 = 3 meses desde ABRIL (en marzo el abono todavía termina la deuda): llega en junio.
  assert.deepEqual([x.veredicto, x.tras_deuda.inicio, x.tras_deuda.fecha_estimada, x.tras_deuda.despues_del_plazo], ["en-espera", "2027-03", "2027-06", false]);
  assert.equal(x.tras_deuda.supuesto, SUPUESTO_TRAS_DEUDA);
  assert.equal(x.tras_deuda.nivel, "moderado-sint");
  assert.equal(x.aportacion.estado, "sin-dato", "esperar no pide aporte: la fecha es una estimación, no un plazo");
  // Otro nivel: menos abono ⇒ más meses; otro mes libre ⇒ otro inicio. Un centavo de más ⇒ un mes más.
  assert.equal(tdDe(resolver(metas, camino("2027-03", 200000)), "depto-sintetico").fecha_estimada, "2027-08");
  assert.equal(tdDe(resolver(metas, camino("2027-03", 299999)), "depto-sintetico").fecha_estimada, "2027-07");
  const otro = tdDe(resolver(metas, camino("2027-11", 300000)), "depto-sintetico");
  assert.deepEqual([otro.inicio, otro.fecha_estimada, otro.despues_del_plazo], ["2027-11", "2028-02", true]);
});

test("§HZ-12 CASCADA del abono liberado por ORDEN: la segunda sigue con lo que sobra; la que espera a otra de la cadena empieza cuando ésa llega", () => {
  const metas = [
    meta("viaje-sintetico", { target_centavos: 250000, depende_de: "libre-de-deudas", orden: 2 }),
    meta("depto-sintetico", { target_centavos: 500000, depende_de: "libre-de-deudas", orden: 1 }),
    meta("auto-sintetico", { target_centavos: 100000, depende_de: "viaje-sintetico", orden: 3 }),
    meta("pausa-sintetica", { target_centavos: 100000, depende_de: "libre-de-deudas", orden: 4, estado: "pausada" }),
    meta("suelta-sintetica", { target_centavos: 100000, orden: 5, deadline: "2027-06" }),
  ];
  const r = resolver(metas, camino("2027-01", 200000));
  // depto: 5,000 ÷ 2,000 → 3 meses (feb–abr). viaje: 7,500 acumulado → 4 (may). auto: 8,500 → 5 (jun).
  assert.deepEqual(["depto-sintetico", "viaje-sintetico", "auto-sintetico"].map((e) => [tdDe(r, e).inicio, tdDe(r, e).fecha_estimada]),
    [["2027-01", "2027-04"], ["2027-01", "2027-05"], ["2027-05", "2027-06"]]);
  assert.equal(de(r, "auto-sintetico").veredicto, "en-espera", "espera a viaje, que todavía no se alcanza");
  assert.equal(tdDe(r, "pausa-sintetica"), null, "una pausada no recibe el abono");
  assert.equal(tdDe(r, "suelta-sintetica"), null, "una que no espera la deuda no se toca");
  assert.equal(de(r, "suelta-sintetica").veredicto, "pide-aporte");
});

test("§HZ-13 FAIL-CLOSED: sin mes libre, sin abono, sin orden, contra la dependencia, o con un hueco arriba ⇒ un motivo y CERO fechas inventadas", () => {
  const una = [meta("depto-sintetico", { target_centavos: 500000, depende_de: "libre-de-deudas", orden: 1 })];
  const sinMes = tdDe(resolver(una, camino(null, 200000, { motivo: "no-se-salda-en-el-horizonte" })), "depto-sintetico");
  assert.deepEqual([sinMes.motivo, sinMes.inicio, sinMes.fecha_estimada, sinMes.motivo_del_plan], ["sin-mes-libre", null, null, "no-se-salda-en-el-horizonte"]);
  for (const abono of [null, 0, -5]) {
    const t = tdDe(resolver(una, camino("2027-01", abono)), "depto-sintetico");
    assert.deepEqual([t.motivo, t.inicio, t.fecha_estimada], ["sin-abono-liberado", "2027-01", null], String(abono));
  }
  const dos = (o1, o2) => [
    meta("depto-sintetico", { target_centavos: 500000, depende_de: "libre-de-deudas", orden: o1 }),
    meta("viaje-sintetico", { target_centavos: 100000, depende_de: "libre-de-deudas", orden: o2 }),
  ];
  assert.deepEqual(resolver(dos(1, null), camino("2027-01", 200000)).map((x) => x.tras_deuda.motivo), ["cola-sin-orden", "cola-sin-orden"]);
  // auto (orden 1) espera a viaje (orden 2): la cascada no se puede recorrer.
  const contra = resolver([
    meta("viaje-sintetico", { target_centavos: 100000, depende_de: "libre-de-deudas", orden: 2 }),
    meta("auto-sintetico", { target_centavos: 100000, depende_de: "viaje-sintetico", orden: 1 }),
  ], camino("2027-01", 200000));
  assert.deepEqual([tdDe(contra, "auto-sintetico").motivo, tdDe(contra, "viaje-sintetico").motivo], ["cola-contra-dependencia", "cola-con-hueco-arriba"]);
  // Sin objetivo arriba: la de abajo no hereda su parte.
  const hueco = resolver([
    meta("casa-sintetica", { depende_de: "libre-de-deudas", orden: 1 }),
    meta("viaje-sintetico", { target_centavos: 100000, depende_de: "libre-de-deudas", orden: 2 }),
  ], camino("2027-01", 200000));
  assert.deepEqual([tdDe(hueco, "casa-sintetica").motivo, tdDe(hueco, "viaje-sintetico").motivo, tdDe(hueco, "viaje-sintetico").fecha_estimada],
    ["meta-sin-objetivo", "cola-con-hueco-arriba", null]);
  for (const x of [...contra, ...hueco]) assert.ok(MOTIVOS_DE_HORIZONTE[x.tras_deuda.motivo], x.tras_deuda.motivo);
});

test("§HZ-14 la deuda YA NO ESTÁ: la dependencia se cumplió, la meta se juzga como cualquier otra y el abono cuenta desde este mes", () => {
  const metas = [
    meta("depto-sintetico", { target_centavos: 600000, depende_de: "libre-de-deudas", orden: 1, deadline: "2027-03" }),
    meta("viaje-sintetico", { target_centavos: 100000, depende_de: "libre-de-deudas", orden: 2 }),
  ];
  for (const cam of [camino(null, 200000, { hay_deuda: false }), camino("2026-08", 200000)]) {
    const r = resolver(metas, cam);
    const d = de(r, "depto-sintetico");
    // oct 2026 … mar 2027 = 6 meses ⇒ 1,000 al mes: la MISMA regla de aportación de M2.
    assert.deepEqual([d.veredicto, d.aportacion.centavos, d.tras_deuda.ya_libre, d.tras_deuda.fecha_estimada], ["pide-aporte", 100000, true, "2026-12"]);
    assert.deepEqual([de(r, "viaje-sintetico").veredicto, tdDe(r, "viaje-sintetico").fecha_estimada], ["sin-plazo", "2027-01"]);
  }
});
