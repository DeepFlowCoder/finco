// Tests del CONSTRUCTOR PURO de «Pagos y deuda» (SPEC-tablero§14-B/C/E/F). La promesa que se
// falsea: el constructor COMPONE lo que ya existe (un solo juez) y DECIDE cada compuerta UNA vez;
// lo que no se puede saber sale `sin-dato` con su motivo, jamás un número inventado.
// Material SINTÉTICO (`tests/fixtures/pagos/`); ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { construirModeloPagos, cascadaDeSacrificio, glosaDeMotivo, MOTIVOS_DE_PAGOS } from "./pagos-modelo.mjs";
import { interesPlano } from "./pagos-interes.mjs";
import { validarModeloPagos, celda } from "./pagos-contrato.mjs";
import { planDeCortes, horizonteDeCortes } from "./cortes-de-pago.mjs";
import { compararOrdenes } from "./tarjetas.mjs";
import { snapshotDesdeLedger } from "./reconciliar.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pagos");
const insumos = (nombre) => JSON.parse(readFileSync(join(FIX, `insumos-${nombre}.json`), "utf8"));
const modelo = (i) => construirModeloPagos(i, { hoy: i._hoy });
const ficha = (m, etq) => m.fichas.find((f) => f.etiqueta === etq);
const valido = (m) => { const v = validarModeloPagos(m); assert.equal(v.ok, true, JSON.stringify(v.errores)); return m; };

// ── §14-B el constructor es PURO: ni `node:fs` ni `ledger.mjs`, tampoco por la puerta de atrás ──

/** Las importaciones TRANSITIVAS de un módulo (relativas, siguiendo `import … from`). */
function clausura(archivo) {
  const vistos = new Set();
  const nodo = new Set();
  const visitar = (f) => {
    if (vistos.has(f)) return;
    vistos.add(f);
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gms)) {
      if (m[1].startsWith("node:")) nodo.add(m[1]);
      else if (m[1].startsWith(".")) visitar(resolve(dirname(f), m[1]));
    }
  };
  visitar(resolve(archivo));
  return { archivos: [...vistos].map((f) => f.split("/scripts/lib/")[1] ?? f), nodo: [...nodo] };
}

test("§14-B el constructor NO importa `node:fs` ni `ledger.mjs` — ni directo ni TRANSITIVAMENTE", () => {
  const c = clausura(join(HERE, "pagos-modelo.mjs"));
  assert.ok(c.archivos.length > 5, "la clausura no se recorrió: el test sería vacuo");
  assert.equal(c.nodo.includes("node:fs"), false, `node:fs entra por la clausura de pagos-modelo`);
  assert.equal(c.archivos.some((a) => a === "ledger.mjs" || a.startsWith("ledger/")), false, "ledger.mjs entra por la clausura de pagos-modelo");
  assert.equal(c.archivos.includes("pagos-disco.mjs"), false, "el constructor no puede depender de su cáscara");
  for (const n of c.nodo) assert.ok(["node:zlib"].includes(n), `módulo de nodo inesperado en el constructor: ${n}`);
});

test("el constructor NO lee el reloj: `hoy` entra como argumento, y sin él se niega", () => {
  // The constructor is pagos-modelo.mjs and the pagos-modelo-* parts it imports.
  const propios = clausura(join(HERE, "pagos-modelo.mjs")).archivos.filter((a) => /^pagos-modelo[-.]/.test(a));
  assert.ok(propios.length >= 3, `the constructor's parts were not found: ${propios}`);
  const src = propios.map((a) => readFileSync(join(HERE, a), "utf8")).join("\n").split("\n").filter((l) => !/^\s*(\*|\/\/)/.test(l)).join("\n");
  assert.equal(/new Date\(\s*\)|Date\.now\(/.test(src), false);
  assert.throws(() => construirModeloPagos(insumos("denso"), {}), /hoy debe ser/);
});

// ── capa 1: el veredicto es `planDeCortes` (el MISMO juez de calendario-pagos --cortes) ─────

test("§14 identidad: los meses del veredicto son `planDeCortes` con los diferidos que los DOCUMENTOS dicen", () => {
  const i = insumos("denso");
  const m = valido(modelo(i));
  // Lo que el calendario calcularía a mano: el diferido de la última aserción de cada carpeta.
  const ref = planDeCortes({
    tarjetas: i.tarjetas, prestamos: i.prestamos, hoy: i._hoy, hasta: horizonteDeCortes(i._hoy),
    diferidoPorEtiqueta: {
      "Tarjeta Azul": { centavos: 300000, fuente: "estado-de-cuenta" },
      "Tarjeta Roja": { centavos: 50000, fuente: "estado-de-cuenta" },
      "Tarjeta Gris": { centavos: 0, fuente: "estado-de-cuenta" },
    },
    disponiblePorMes: i.declaraciones.disponible_por_mes,
  });
  assert.deepEqual(
    m.veredicto.meses.map((x) => ({ mes: x.mes, cabe: x.cabe, motivo: x.motivo, fechas: x.cortes.map((c) => `${c.fecha}|${c.etiqueta}|${c.monto.centavos}`) })),
    ref.ventanas.map((v) => ({ mes: v.mes, cabe: v.cabe, motivo: v.motivo, fechas: v.cortes.map((c) => `${c.fecha}|${c.etiqueta}|${c.pago_centavos}`) })),
  );
  assert.equal(m.veredicto.cabe, true);
  assert.equal(m.veredicto.exigido.centavos, ref.ventanas[0].exigido_centavos);
  assert.equal(m.veredicto.holgura.centavos, ref.ventanas[0].holgura_centavos);
});

test("§calendario-pagos regla 4: lo que no tiene fecha sale NOMBRADO y ningún `cabe` sale liso", () => {
  const m = modelo(insumos("denso"));
  assert.equal(m.veredicto.alcance_completo, false);
  assert.deepEqual(m.veredicto.sin_fecha.map((d) => `${d.entidad}|${d.motivo}`).sort(), ["prestamo|prestamo-sin-dia-de-pago", "prestamo|prestamo-sin-dia-de-pago"]);
  for (const d of m.veredicto.sin_fecha) assert.ok(d.glosa, "un motivo sin glosa enseña a ignorar la línea");
});

test("la CASCADA reparte lo disponible en el orden aprobado, y la aritmética cierra a mano", () => {
  const i = insumos("denso");
  const m = modelo(i);
  const paso = (p) => m.veredicto.cascada.find((x) => x.paso === p);
  assert.deepEqual(m.veredicto.cascada.map((x) => x.paso), ["pagado", "reclamar", "necesario", "mensualidades", "minimos", "avalancha", "en-minimo"]);
  const disp = i.declaraciones.disponible_por_mes["2026-10"];
  // reclamar NO cuenta como dinero (el paso existe aunque hoy no tenga renglones: §reembolsos)
  const conReclamo = cascadaDeSacrificio({ disponible: celda({ centavos: disp, estado: "declarado", fuente: "declarado" }),
    reclamar: [{ entidad: "reembolsos", etiqueta: "x", fecha: null, monto: celda({ centavos: 5000, estado: "declarado", fuente: "declarado" }) }] });
  assert.equal(conReclamo.find((x) => x.paso === "reclamar").items[0].queda.centavos, disp);
  // Los fijos (Renta, Plan de retiro) NO salen otra vez: lo disponible declarado ya los descontó.
  const tras = disp - (46100 + 20300 + 12000);
  assert.equal(paso("minimos").items.at(-1).queda.centavos, tras);
  // avalancha: en el orden de `ordenPayoff` (Roja 52% → Azul 45.5% → Gris 38%), hasta «para no generar intereses» − mínimo
  assert.deepEqual(paso("avalancha").items.map((x) => x.etiqueta), ["Tarjeta Roja", "Tarjeta Azul", "Tarjeta Gris"]);
  assert.deepEqual(paso("avalancha").items.map((x) => x.monto.centavos), [405000 - 20300, 1542300 - 46100, 238900 - 12000]);
  assert.equal(paso("avalancha").items.at(-1).queda.centavos, tras - (405000 - 20300) - (1542300 - 46100) - (238900 - 12000));
  for (const it of paso("avalancha").items) assert.equal(it.monto.estado, "derivado");
});

test("la CASCADA resta cada gasto fijo UNA vez: lo disponible ya lo descontó (identidad disponible + fijos + lo demás = ingreso)", () => {
  // Hogar SINTÉTICO: el ingreso, los fijos y lo demás (vida) se fijan acá; lo disponible declarado
  // es lo que queda de ellos, como lo define `disponible-mes` («ya descontados fijos y vida»).
  const i = insumos("denso");
  const mes = i._hoy.slice(0, 7);
  const ingreso = 10000000;
  const lo_demas = 3750000;
  const fijos = i.gastos_fijos.reduce((a, g) => a + g.monto_centavos, 0);
  const disponible = ingreso - fijos - lo_demas;
  i.declaraciones.disponible_por_mes[mes] = disponible;
  const m = valido(modelo(i));
  const paso = (p) => m.veredicto.cascada.find((x) => x.paso === p);
  assert.ok(paso("necesario").items.length > 0, "sin fijos en la cascada la prueba sería vacua");
  // Lo necesario se NOMBRA (es lo que se paga primero) pero no vuelve a salir de lo disponible.
  for (const it of paso("necesario").items) assert.equal(it.queda.centavos, disponible);
  // Lo que la cascada reparte a deuda + lo que le queda = lo disponible; con los fijos y lo demás, el ingreso.
  const aDeuda = ["pagado", "mensualidades", "minimos", "avalancha", "en-minimo"]
    .flatMap((p) => paso(p).items).reduce((a, it) => a + it.monto.centavos, 0);
  const ultimo = m.veredicto.cascada.flatMap((p) => p.items).at(-1);
  assert.equal(aDeuda + ultimo.queda.centavos, disponible);
  assert.equal(aDeuda + ultimo.queda.centavos + fijos + lo_demas, ingreso, "al centavo: cada fijo se resta UNA vez");
  // Y la cascada cierra donde el veredicto: con todo cubierto, lo que le queda ES la holgura de `planDeCortes`.
  assert.equal(m.veredicto.cabe, true);
  assert.equal(ultimo.queda.centavos, m.veredicto.holgura.centavos);
});

test("cascadaDeSacrificio: un gasto fijo sin monto NO deja ciega la cascada (no sale de lo disponible)", () => {
  const n = (c) => celda({ centavos: c, estado: "declarado", fuente: "declarado" });
  const pasos = cascadaDeSacrificio({
    disponible: n(10000),
    necesarios: [{ entidad: "gasto_fijo", etiqueta: "Renta", fecha: null, monto: celda({ estado: "sin-dato", motivo: "saldo-sin-numero-en-el-modelo", glosa: "x" }) }],
    tarjetas: [{ etiqueta: "A", fecha: "2026-10-01", minimo: n(100), objetivo: n(900) }],
  });
  assert.equal(pasos.find((p) => p.paso === "necesario").items[0].queda.centavos, 10000);
  assert.equal(pasos.find((p) => p.paso === "avalancha").items[0].queda.centavos, 10000 - 900);
});

test("cascadaDeSacrificio: sin disponible, nada de lo de abajo tiene número (y lo dice)", () => {
  const sd = celda({ estado: "sin-dato", motivo: "sin-disponible-declarado", glosa: "x" });
  const pasos = cascadaDeSacrificio({
    disponible: sd,
    necesarios: [{ entidad: "gasto_fijo", etiqueta: "Renta", fecha: null, monto: celda({ centavos: 1000, estado: "declarado", fuente: "modelo" }) }],
    tarjetas: [{ etiqueta: "T", fecha: "2026-10-10", minimo: celda({ centavos: 10, estado: "declarado" }), objetivo: celda({ centavos: 500, estado: "derivado", supuesto: "s" }) }],
  });
  const todas = pasos.flatMap((p) => p.items);
  for (const it of todas) assert.equal(it.queda.centavos, null);
  assert.equal(pasos.find((p) => p.paso === "necesario").items[0].queda.motivo, "sin-disponible-declarado");
});

test("cascadaDeSacrificio: un hueco ARRIBA deja ciego todo lo de abajo (no se suma sobre un hueco)", () => {
  const n = (c) => celda({ centavos: c, estado: "declarado", fuente: "declarado" });
  const pasos = cascadaDeSacrificio({
    disponible: n(10000),
    tarjetas: [
      { etiqueta: "A", fecha: "2026-10-01", minimo: celda({ estado: "sin-dato", motivo: "minimo-no-declarado", glosa: "x" }), objetivo: n(500) },
      { etiqueta: "B", fecha: "2026-10-02", minimo: n(10), objetivo: n(300) },
    ],
  });
  const min = pasos.find((p) => p.paso === "minimos").items;
  assert.equal(min[0].queda.motivo, "cascada-con-hueco-arriba");
  assert.equal(min[1].queda.centavos, null, "B viene DESPUÉS del hueco: su queda no se puede decir");
  const av = pasos.find((p) => p.paso === "avalancha").items;
  assert.equal(av[0].monto.motivo, "minimo-no-declarado");
  assert.equal(av[1].monto.centavos, null);
});

test("cascadaDeSacrificio: si las mensualidades se comen lo disponible, la avalancha queda en cero y las tarjetas en mínimo", () => {
  const n = (c) => celda({ centavos: c, estado: "declarado", fuente: "declarado" });
  const pasos = cascadaDeSacrificio({
    disponible: n(1000),
    mensualidades: [{ entidad: "prestamo", etiqueta: "Coche", fecha: "2026-10-05", monto: n(5000) }],
    tarjetas: [{ etiqueta: "A", fecha: "2026-10-01", minimo: n(100), objetivo: n(900) }],
  });
  assert.deepEqual(pasos.find((p) => p.paso === "avalancha").items, []);
  const enMin = pasos.find((p) => p.paso === "en-minimo").items;
  assert.equal(enMin.length, 1);
  assert.equal(enMin[0].monto.centavos, 0);
  assert.equal(enMin[0].queda.centavos, 1000 - 5000 - 100, "lo que falta se ve: queda NEGATIVO, no se acota en cero");
});

// ── capa 3: los tres números (D9) salen de la ASERCIÓN, normalizados por `cierreEs` ───────

test("§14-F bbva (`total`): la deuda total ES el cierre; «para no generar intereses» = cierre − a meses", () => {
  const m = modelo(insumos("denso"));
  const f = ficha(m, "Tarjeta Azul");
  assert.equal(f.tres_numeros.total.centavos, 1842300);
  assert.equal(f.tres_numeros.pngi.centavos, 1842300 - 300000);
  assert.equal(f.diferido.centavos, 300000);
  for (const k of ["total", "pngi"]) {
    assert.equal(f.tres_numeros[k].estado, "medido");
    assert.equal(f.tres_numeros[k].fuente, "estado-de-cuenta");
    assert.equal(f.tres_numeros[k].periodo, "2026-09");
  }
  assert.equal(f.concuerda, true, "la deuda del modelo (D9: la total) es la que declara el estado");
});

test("§14 criterio 3: un diferido CIEGO deja `sin-dato` el número que lo necesita — la total en `pngi`, PNGI en `total`", () => {
  const m = valido(modelo(insumos("diferido-ciego")));
  const verde = ficha(m, "Tarjeta Verde"); // amex: cierra en «pago para no generar intereses»
  assert.equal(verde.tres_numeros.pngi.centavos, 912000);
  assert.deepEqual([verde.tres_numeros.total.centavos, verde.tres_numeros.total.motivo], [null, "diferido-no-medido"]);
  const azul = ficha(m, "Tarjeta Azul"); // bbva: cierra en la deuda total, y su último estado no imprimió el a meses
  assert.equal(azul.tres_numeros.total.centavos, 1842300);
  assert.deepEqual([azul.tres_numeros.pngi.centavos, azul.tres_numeros.pngi.motivo], [null, "diferido-no-medido"]);
  // Y en ninguno de los dos se cae a «± 0»: el diferido no medido NO es cero.
  assert.equal(verde.diferido.centavos, null);
  assert.equal(azul.diferido.centavos, null);
});

test("§14-F sin `pago_minimo` en el modelo (D3), el mínimo es `sin-dato` (`minimo-no-declarado`) — jamás estimado", () => {
  const m = modelo(insumos("diferido-ciego"));
  for (const f of m.fichas) assert.equal(f.tres_numeros.minimo.motivo, "minimo-no-declarado");
});

test("veredicto con diferidos ciegos: `exigido-incompleto`, y la cota «al menos esto» sólo con lo medido", () => {
  const m = modelo(insumos("diferido-ciego"));
  assert.equal(m.veredicto.cabe, null);
  assert.equal(m.veredicto.motivo, "exigido-incompleto");
  assert.equal(m.veredicto.exigido.centavos, null);
  assert.equal(m.veredicto.exigido_parcial.centavos, 238900, "sólo Gris tiene su diferido medido");
  assert.match(m.veredicto.exigido_parcial.supuesto, /AL MENOS/);
  assert.equal(m.veredicto.n_ciegos, 2);
});

test("la deuda del MODELO y la del ESTADO se dicen lado a lado, y si difieren `concuerda` lo dice", () => {
  const i = insumos("denso");
  i.tarjetas[0].saldo_centavos += 100; // el capitán tecleó otra cosa
  const m = modelo(i);
  const f = ficha(m, "Tarjeta Azul");
  assert.equal(f.concuerda, false);
  assert.equal(f.tres_numeros.total.centavos, 1842300, "la ficha sigue mostrando lo que el ESTADO declara");
  assert.equal(m.veredicto.meses[0].cortes.find((c) => c.etiqueta === "Tarjeta Azul").monto.centavos, 1842400 - 300000,
    "el veredicto suma la deuda del MODELO menos el diferido (regla 1), igual que calendario-pagos");
});

test("la TENDENCIA es una serie por periodo: sus puntos viejos NO se rotulan «caducados» (sólo el de hoy lleva vigencia)", () => {
  const f = ficha(modelo(insumos("denso")), "Tarjeta Azul");
  assert.deepEqual(f.tendencia.periodos, ["2026-07", "2026-08", "2026-09"]);
  for (const c of f.tendencia.cierres) assert.deepEqual([c.estado, c.vigente, c.motivo], ["medido", null, null]);
  assert.equal(f.tendencia.delta.centavos, 1842300 - 1790500);
});

test("una aserción vieja sale con `vigente:false` y su motivo; un estado RETIRADO no es una medición", () => {
  const i = insumos("denso");
  const m = modelo(i);
  assert.equal(ficha(m, "Tarjeta Azul").tres_numeros.total.vigente, true);
  const viejo = construirModeloPagos(i, { hoy: "2026-11-20" });
  const t = ficha(viejo, "Tarjeta Azul").tres_numeros.total;
  assert.deepEqual([t.vigente, t.motivo], [false, "asercion-caducada"]);
  assert.ok(t.glosa);
  i.shas_vigentes = i.shas_vigentes.filter((s) => !s.startsWith("sha-sint-gris"));
  const sinGris = modelo(i);
  assert.equal(ficha(sinGris, "Tarjeta Gris").tres_numeros.total.motivo, "sin-asercion");
});

test("§14-F una institución AMBIGUA produce `institucion-ambigua`, NO un número — aunque exista la aserción de esa carpeta", () => {
  const i = insumos("diferido-ciego");
  // Dos tarjetas declaran `amex`, y HAY una aserción `amex`: antes, las dos recibían su número.
  i.tarjetas.push({ ...i.tarjetas[0], etiqueta: "Tarjeta Verde 2", saldo_centavos: 120000 });
  const m = valido(modelo(i));
  for (const etq of ["Tarjeta Verde", "Tarjeta Verde 2"]) {
    const f = ficha(m, etq);
    assert.deepEqual(f.union, { ok: false, motivo: "institucion-ambigua", periodo: null }, etq);
    for (const k of ["pngi", "total"]) assert.deepEqual([f.tres_numeros[k].centavos, f.tres_numeros[k].motivo], [null, "institucion-ambigua"], `${etq}.${k}`);
    assert.equal(f.diferido.motivo, "institucion-ambigua");
    assert.equal(f.tendencia.delta.motivo, "institucion-ambigua");
    assert.equal(f.costo.interes.motivo, "institucion-ambigua");
  }
});

// ── gemelos de etiqueta: la identidad es entidad|etiqueta (recibo 0180) ─────────────────────

test("GEMELOS: la tarjeta «Coche» no toma prestada la marca de tasa del préstamo «Coche»", () => {
  const m = valido(modelo(insumos("gemelos")));
  const f = ficha(m, "Coche");
  assert.equal(f.compuerta.estado, "no-confiable");
  assert.deepEqual(f.compuerta.faltan.map((x) => `${x.entidad}|${x.etiqueta}|${x.campo}`), ["tarjeta|Coche|tasa"]);
  const p = m.prestamos.find((x) => x.etiqueta === "Coche");
  assert.equal(p.compuerta.estado, "confiable", "el préstamo «Coche» tiene SUS marcas, y no le falta nada");
  assert.equal(p.compuerta.faltan.length, 0);
});

test("GEMELOS: cada fila tiene SU posición en la avalancha (tarjeta y préstamo «Santander» no colisionan)", () => {
  const i = insumos("gemelos");
  const m = modelo(i);
  const av = compararOrdenes(i.tarjetas, i.prestamos).filas;
  const esperado = (tipo, etq) => av.find((f) => f.tipo === tipo && f.etiqueta === etq).pos_avalancha;
  assert.equal(ficha(m, "Santander").posicion_avalancha, esperado("tarjeta", "Santander"));
  assert.equal(m.prestamos.find((p) => p.etiqueta === "Santander").posicion_avalancha, esperado("prestamo", "Santander"));
  assert.notEqual(ficha(m, "Santander").posicion_avalancha, m.prestamos.find((p) => p.etiqueta === "Santander").posicion_avalancha);
});

test("GEMELOS: la agenda y los necesarios nombran su ENTIDAD, y el monto de cada uno es el suyo", () => {
  const m = modelo(insumos("gemelos"));
  const coches = m.agenda.eventos.filter((e) => e.etiqueta === "Coche").map((e) => `${e.clase}|${e.entidad}`).sort();
  assert.deepEqual(coches, ["evento|evento", "limite|tarjeta"]);
  assert.deepEqual(m.necesarios.map((n) => `${n.entidad}|${n.etiqueta}|${n.monto.centavos}`), ["gasto_fijo|Coche|250000"]);
  assert.equal(m.prestamos.find((p) => p.etiqueta === "Coche").total.centavos, 8940000);
  assert.equal(ficha(m, "Coche").tres_numeros.total.centavos, 1842300);
});

// ── capa 2: la agenda ─────────────────────────────────────────────────────────────────────

test("agenda: dos límites el mismo día se señalan ENCIMADOS, y un monto de una ficha CERRADA no se rinde", () => {
  const m = modelo(insumos("diferido-ciego"));
  assert.deepEqual(m.agenda.encimados, [{ fecha: "2026-10-10", n: 2 }]);
  const verde = m.agenda.eventos.find((e) => e.etiqueta === "Tarjeta Verde" && e.clase === "limite");
  assert.equal(ficha(m, "Tarjeta Verde").compuerta.estado, "no-confiable");
  assert.deepEqual([verde.monto.centavos, verde.monto.motivo], [null, "compuerta-cerrada"]);
  assert.equal(m.agenda.proximo, "2026-10-10");
});

test("agenda: ordena por FECHA (un hecho del calendario), y un gasto fijo sin día sale nombrado", () => {
  const m = modelo(insumos("denso"));
  const fechas = m.agenda.eventos.map((e) => e.fecha);
  assert.deepEqual(fechas, [...fechas].sort());
  assert.ok(m.agenda.sin_fecha.some((d) => d.entidad === "gasto_fijo" && d.motivo === "gasto-fijo-sin-dia"));
});

// ── capa 4: el plan ───────────────────────────────────────────────────────────────────────

test("plan: el orden es el de `compararOrdenes` (el MISMO de estrategia-deuda), con los saldos como Celda", () => {
  const i = insumos("denso");
  const m = modelo(i);
  const ref = compararOrdenes(i.tarjetas, i.prestamos);
  assert.deepEqual(m.plan.orden.filas.map((f) => `${f.pos_avalancha}|${f.entidad}|${f.etiqueta}`), ref.filas.map((f) => `${f.pos_avalancha}|${f.tipo}|${f.etiqueta}`));
  assert.equal(m.plan.orden.filas[0].prioritaria, true, "la deuda MARCADA va primera");
  for (const f of m.plan.orden.filas) assert.ok(["medido", "declarado"].includes(f.saldo.estado));
});

test("plan: sin abono declarado y sin plan que lo calcule NO hay línea de tiempo, y se dice la razón DEL PLAN", () => {
  const m = modelo(insumos("gemelos"));
  // Sin gasto medido el plan no puede calcular lo que sobra: el hueco lleva SU motivo, no un genérico.
  assert.deepEqual([m.plan.horizonte.calendario.length, m.plan.horizonte.libre_en, m.plan.horizonte.motivo], [0, null, "gasto-no-medido"]);
  assert.equal(m.plan.horizonte.supuestos[0].valor.motivo, "gasto-no-medido");
  assert.equal(m.plan.horizonte.supuestos[0].origen, null);
});

test("plan: con el abono declarado, la línea de tiempo lleva su SUPUESTO en cada celda", () => {
  const m = modelo(insumos("denso"));
  const h = m.plan.horizonte;
  assert.equal(h.supuestos[0].valor.estado, "declarado");
  assert.ok(h.calendario.length > 0 && h.libre_en);
  for (const c of h.calendario) assert.ok(c.saldo_total.supuesto);
  assert.equal(h.calendario.at(-1).saldo_total.centavos, 0);
});

// ── la compuerta de tres estados (recibo 0169): un conjunto vacío NO es verde ───────────────

test("SIN tarjetas: las compuertas dicen `sin-datos` (no `confiable`) y SIN el comando del plan (puerta falsa)", () => {
  const m = valido(construirModeloPagos({ prestamos: insumos("denso").prestamos }, { hoy: "2026-10-06" }));
  assert.deepEqual(m.fichas, []);
  for (const k of [m.veredicto.compuerta, m.agenda.compuerta]) {
    assert.equal(k.estado, "sin-datos");
    assert.equal(k.n_evaluados, 0);
    assert.deepEqual(k.precondicion, { tipo: "ninguna", texto: null }, "el plan de huecos no tiene ni un hueco de una entidad sin filas");
  }
  // Y uno NO confiable sí lleva la puerta que existe.
  const g = modelo(insumos("gemelos"));
  assert.deepEqual(ficha(g, "Coche").compuerta.precondicion, { tipo: "comando", texto: "node scripts/verificar.mjs listar --plan" });
  assert.match(ficha(g, "Coche").compuerta.desglose, /nunca verificado/, "el desglose es `rastroDeFaltantes`, la misma redacción de «Los Huecos»");
});

// ── el glosario ───────────────────────────────────────────────────────────────────────────

test("todo motivo nacido acá tiene glosa", () => {
  for (const k of Object.keys(MOTIVOS_DE_PAGOS)) assert.ok(glosaDeMotivo(k), k);
  assert.equal(glosaDeMotivo("motivo-inventado"), null, "un motivo desconocido no se glosa: el validador lo rechaza");
});

// ── «Recuperable · Por cobrar» mientras §reembolsos no existe: `sin-entidad`, jamás un agregado ──
// El snapshot suma como recuperable lo que YA ENTRÓ (`ingreso.reembolso`, lado abono); leerlo como
// «lo que falta que te devuelvan» lo mostraba con el signo al revés (hoja de ruta del asesor, §4).

test("reembolsos: sin la entidad de §reembolsos el modelo dice `sin-entidad` y la cascada no pide «reclamar»", () => {
  // Las filas inventadas de la reproducción: un gasto médico pendiente y un reembolso ya cobrado.
  const filas = [
    { id: 1, fecha: "2026-09-10", monto_centavos: -120000, categoria: "gasto.salud", meta: "salud" },
    { id: 2, fecha: "2026-09-20", monto_centavos: 80000, categoria: "ingreso.reembolso", meta: "recuperable" },
  ];
  const snap = snapshotDesdeLedger(filas);
  assert.equal(snap.recuperable_centavos, 80000, "el snapshot suma lo YA cobrado (lo fija reconciliar.test)");
  const i = insumos("denso");
  i.recuperable = { n: 1, centavos: -snap.recuperable_centavos || 0 };
  const m = valido(modelo(i));
  assert.equal(m.reembolsos.estado, "sin-entidad");
  assert.equal(m.reembolsos.recuperable.estado, "sin-dato");
  assert.equal(m.reembolsos.recuperable.motivo, "sin-entidad");
  assert.equal(m.reembolsos.recuperable.centavos, null, "ni el −80000 ni ningún otro número");
  assert.equal(m.reembolsos.n, null);
  const reclamar = m.veredicto.cascada.find((p) => p.paso === "reclamar");
  assert.deepEqual(reclamar.items, [], "«reclamar» no nombra un agregado que mide otra cosa");
});

// ── Interest per «Ya lo pagué» button (FINC-106 idea 1): ONE month, 16 % IVA, a floor ─────

test("interest per button: the minimum's is `quedarse_en_minimo` plus 16 % IVA, and paying all that avoids interest costs 0", () => {
  const m = valido(modelo(insumos("denso")));
  // By hand: (amount to avoid interest − minimum) × rate ÷ 12, to the centavo, then × 1.16.
  // Azul: (1,542,300 − 46,100) × 45.5 % ÷ 12 = 56,731 → 65,808 · Roja: 16,670 → 19,337 · Gris: 7,185 → 8,335.
  for (const [etq, sinIva, conIva] of [["Tarjeta Azul", 56731, 65808], ["Tarjeta Roja", 16670, 19337], ["Tarjeta Gris", 7185, 8335]]) {
    const f = ficha(m, etq);
    assert.equal(f.costo.quedarse_en_minimo.centavos, sinIva, `${etq}: the figure that already existed does not change`);
    assert.equal(f.costo.por_pago.minimo.centavos, conIva, etq);
    assert.equal(f.costo.por_pago.minimo.estado, "derivado");
    assert.match(f.costo.por_pago.minimo.supuesto, /piso/);
    assert.match(f.costo.por_pago.minimo.supuesto, /16 % de IVA/);
    assert.equal(f.costo.por_pago.pngi.centavos, 0, `${etq}: paying all that avoids interest generates none`);
  }
});

test("interest per button: a missing rate, minimum or amount to avoid interest is a gap with its reason, never a zero", () => {
  const sinTasa = insumos("denso");
  sinTasa.tarjetas[0].tasa = null;
  const a = ficha(valido(modelo(sinTasa)), "Tarjeta Azul");
  assert.deepEqual([a.costo.por_pago.minimo.centavos, a.costo.por_pago.minimo.estado, a.costo.por_pago.minimo.motivo], [null, "sin-dato", "sin-tasa"]);
  assert.equal(a.costo.por_pago.pngi.centavos, 0, "paying all that avoids interest costs 0 even without a rate");

  const m = valido(modelo(insumos("diferido-ciego")));
  const azul = ficha(m, "Tarjeta Azul"); // bbva without the deferred line: no amount to avoid interest
  for (const tipo of ["minimo", "pngi"]) {
    assert.deepEqual([azul.costo.por_pago[tipo].centavos, azul.costo.por_pago[tipo].motivo], [null, "diferido-no-medido"], tipo);
  }
  const verde = ficha(m, "Tarjeta Verde"); // amex: no declared minimum
  assert.deepEqual([verde.costo.por_pago.minimo.centavos, verde.costo.por_pago.minimo.motivo], [null, "minimo-no-declarado"]);
  assert.equal(verde.costo.por_pago.pngi.centavos, 0);
});

test("interest of a typed amount: the same account over what is left after the payment, with IVA, and a gap when something is missing", () => {
  const pngi = { centavos: 1542300, estado: "medido", fuente: "estado-de-cuenta", periodo: "2026-09", motivo: null };
  // (1,542,300 − 100,000) × 45.5 % ÷ 12 = 54,687 → × 1.16 = 63,437.
  assert.equal(interesPlano({ pngi, tasa: 45.5, pago: 100000 }).centavos, 63437);
  assert.equal(interesPlano({ pngi, tasa: 45.5, pago: 5000000 }).centavos, 0, "overpaying gives no negative interest");
  const sinTasa = interesPlano({ pngi, tasa: null, pago: 100000 });
  assert.deepEqual([sinTasa.centavos, sinTasa.motivo], [null, "sin-tasa"]);
  const ciego = interesPlano({ pngi: { centavos: null, estado: "sin-dato", motivo: "diferido-no-medido" }, tasa: 45.5, pago: 100000 });
  assert.deepEqual([ciego.centavos, ciego.motivo], [null, "diferido-no-medido"]);
});

test("interest per button: a credit balance never turns into interest (a payment below zero pays nothing)", () => {
  const pngi = { centavos: 1542300, estado: "medido", fuente: "estado-de-cuenta", periodo: "2026-09", motivo: null };
  // 1,542,300 × 45.5 % ÷ 12 = 58,478.875 → 58,479, × 1.16 = 67,836: the same as paying nothing.
  assert.equal(interesPlano({ pngi, tasa: 45.5, pago: -50000 }).centavos, 67836);
  // The model hands over what is left to pay floored at 0 and the card's negative amount as the payment.
  const nada = { centavos: 0, estado: "derivado", fuente: "modelo", periodo: "2026-09", motivo: null };
  assert.equal(interesPlano({ pngi: nada, tasa: 45.5, pago: -50000 }).centavos, 0);
});
