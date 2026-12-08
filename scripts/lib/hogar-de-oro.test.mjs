// T1: hoja independiente + esquema real → ModeloPagos → cifras del tablero, al centavo.
// Sólo fixtures SINTÉTICAS; todas las rutas de lectura se atan al temporal explícitamente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogarDeOro, HOY, TARJETAS, PRESTAMOS } from "../../tests/fixtures/hogar-de-oro/sembrar.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { simularPlanDeuda } from "./abono-deuda.mjs";
import { ordenPayoff } from "./tarjetas.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const hoja = JSON.parse(readFileSync(new URL("../../tests/fixtures/hogar-de-oro/hoja.json", import.meta.url), "utf8"));
const etiquetas = [...TARJETAS, ...PRESTAMOS].map((d) => d.etiqueta);
const mes = (i) => `${2026 + Math.floor((10 + i) / 12)}-${String((10 + i) % 12 + 1).padStart(2, "0")}`;
const suma = (xs) => xs.reduce((a, b) => a + b, 0);
function valor(c) {
  assert.ok(Number.isInteger(c?.centavos), "la cifra de oro no puede convertirse en hueco");
  return c.centavos;
}

/**
 * Cuenta ingenua INDEPENDIENTE: enteros BigInt, interés separado del saldo, tres columnas fijas.
 * No importa tasas, redondeo, orden ni helpers del motor. No genera ni reescribe la hoja.
 * Sus filas también se cotejan con la tabla congelada en hoja.json (derivación en hoja.md).
 */
function amortizacionALapiz(aDeuda, alternativa = false) {
  const saldos = [500003n, 300007n, 200000n];
  const filas = [], hitos = [null, null, null];
  for (let k = 0; k < 12; k++) {
    const intereses = [(saldos[0] * 3n + 50n) / 100n, (saldos[1] * 2n + 50n) / 100n];
    saldos[0] += intereses[0]; saldos[1] += intereses[1];
    const programado = alternativa ? 0n : saldos[2] < 20000n ? saldos[2] : 20000n;
    saldos[2] -= programado;
    // El abono constante excluye el programado, incluso en el último mes.
    let bolsa = BigInt(aDeuda) - (alternativa ? 0n : 20000n);
    const pagos = [0n, 0n, 0n];
    for (const i of alternativa ? [2, 0, 1] : [0, 1, 2]) {
      pagos[i] = bolsa < saldos[i] ? bolsa : saldos[i];
      bolsa -= pagos[i]; saldos[i] -= pagos[i];
    }
    filas.push([...intereses, programado, ...pagos, ...saldos].map(Number));
    saldos.forEach((s, i) => { if (s === 0n && hitos[i] === null) hitos[i] = mes(k); });
    if (saldos.every((s) => s === 0n)) return { filas, hitos };
  }
  assert.fail("la cuenta de lápiz debe terminar dentro del horizonte de la hoja");
}

for (const alternativa of [false, true]) {
  const clave = alternativa ? "alternativa" : "recomendado";
  test(`oro · amortización de tres deudas: ${clave}, cada mes y último pago parcial`, () => {
    const lapiz = amortizacionALapiz(305940, alternativa);
    assert.deepEqual(lapiz.filas, hoja.amortizacion_moderada[clave], "la hoja congelada también pasa por la cuenta independiente");
    const deudas = [
      { etiqueta: etiquetas[0], tipo: "tarjeta", saldoCentavos: 500003, tasaAnualPct: 36 },
      { etiqueta: etiquetas[1], tipo: "tarjeta", saldoCentavos: 300007, tasaAnualPct: 24 },
      { etiqueta: etiquetas[2], tipo: "prestamo", saldoCentavos: 200000, tasaAnualPct: 0, programadoCentavos: alternativa ? 0 : 20000 },
    ];
    const r = simularPlanDeuda({ deudas: (alternativa ? [2, 0, 1] : [0, 1, 2]).map((i) => deudas[i]), abonoMensualCentavos: alternativa ? 305940 : 285940, inicioMes: "2026-11" });
    assert.equal(r.ok, true);
    assert.deepEqual(r.calendario, lapiz.filas.map((f, i) => ({ mes: mes(i), abonoCentavos: suma(f.slice(3, 6)), saldoTotalCentavos: suma(f.slice(6)) })));
    assert.deepEqual(r.porDeuda, (alternativa ? [2, 0, 1] : [0, 1, 2]).map((i) => ({ etiqueta: etiquetas[i], tipo: deudas[i].tipo, saldadoMes: lapiz.hitos[i] })));
    assert.equal(r.interesTotalCentavos, suma(lapiz.filas.map((f) => f[0] + f[1])));
    assert.equal(r.programadoPagadoCentavos, suma(lapiz.filas.map((f) => f[2])));
    assert.equal(r.abonadoCentavos, suma(lapiz.filas.map((f) => suma(f.slice(3, 6)))));
    assert.equal(r.pagadoTotalCentavos, 1000010 + r.interesTotalCentavos);
    assert.equal(r.saldadoMes, "2027-02");
    assert.equal(r.meses, 4);
    assert.deepEqual(r.sinTasa, []);
  });
}

// Sin declaración y con 50/50 explícito se prueban por separado: valor igual, procedencia distinta.
for (const porcentajes of [null, ...hoja.variantes.map((v) => v.porcentajes)]) {
  const esperado = hoja.variantes.find((v) => String(v.porcentajes) === String(porcentajes ?? [50, 50]));
  test(`oro · hogar completo: porcentajes ${porcentajes ?? "por defecto"}, tres niveles y ambos órdenes`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "hogar-de-oro-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = sembrarHogarDeOro({ dbPath: join(dir, "oro.sqlite"), raiz: RAIZ, porcentajes });
    const leer = (nivel) => leerTableroHogar({
      dbPath, raiz: dir, hoy: HOY, nivel, asesor: false, bitacora: join(dir, "asesor"),
      categorizacion: { taxonomyPath: join(RAIZ, "taxonomy.json"), localPath: join(dir, "local.json"), storePath: join(dir, "store.json") },
    });
    for (const n of esperado.niveles) {
      const leido = leer(n.nombre);
      assert.equal(leido.ok, true, leido.motivo);
      assert.ok(leido.tablero, leido.tablero_motivo);
      const { tablero: b, modelo: m } = leido;
      const p = m.plan.presupuesto;
      assert.equal(valor(b.hoy_.deuda.total), 1000010);
      assert.equal(valor(b.gasto.ingreso), 1000000);
      assert.equal(valor(p.necesario), esperado.necesario);
      assert.equal(valor(p.gasto_libre), esperado.libre);
      assert.equal(valor(p.apartados.total), 10000);
      assert.equal(valor(p.piso_caja.saldo), 40000);
      assert.equal(valor(p.colchon.previo), esperado.necesario / 2);
      assert.equal(valor(p.colchon.objetivo), esperado.necesario);
      assert.equal(valor(p.colchon.falta_previo), esperado.necesario / 2);
      assert.equal(p.motivo, null);
      assert.deepEqual(p.ventana, { n: 3, desde: "2026-07", hasta: "2026-09", a_medio_ingerir: [] });
      for (const mes of ["2026-07", "2026-08", "2026-09"]) {
        const gasto = b.gasto.meses.find((g) => g.mes === mes);
        assert.deepEqual([
          gasto.necesario_centavos, gasto.recortable_centavos, gasto.mixto_centavos,
          gasto.sin_categoria_centavos, gasto.deuda_centavos,
        ], [400000, 200100, 100000, 80000, 20000]);
      }
      const moderado = esperado.niveles[1];
      assert.equal(valor(m.plan.recomendacion.costo_alternativa.interes), moderado.alternativa[0] - moderado.recomendado[0]);
      assert.equal(m.plan.recomendacion.costo_alternativa.meses, 0);
      for (const [i, k] of ["pct_mixto_necesario", "pct_sincat_necesario"].entries()) {
        assert.equal(p.parametros[k].pct, esperado.porcentajes[i]);
        assert.equal(p.parametros[k].fuente, porcentajes ? "declarado" : "por-defecto");
      }
      const presupuesto = p.niveles.find((x) => x.nombre === n.nombre);
      assert.equal(valor(presupuesto.tope), n.tope);
      assert.equal(valor(presupuesto.tope_quincena), n.tope / 2);
      assert.deepEqual([valor(presupuesto.diario.minimo), valor(presupuesto.diario.maximo)], n.diario);
      assert.equal(valor(p.capacidad.a_deuda), esperado.niveles[1].abono, "la capacidad fijada conserva el nivel declarado/default");
      assert.equal(valor(b.hoy_.a_deuda.calculado), n.a_deuda);
      assert.equal(valor(b.hoy_.quincena.tope), n.tope / 2);
      assert.equal(valor(b.hoy_.quincena.gastado), esperado.gastado);
      assert.equal(valor(b.hoy_.diario.apartado), 5000);
      assert.deepEqual([
        valor(b.hoy_.diario.antes_de_caja), valor(b.hoy_.diario.disponible),
        valor(b.hoy_.diario.minimo), valor(b.hoy_.diario.maximo),
      ], n.quincena);
      assert.equal(b.hoy_.diario.manda_la_caja, n.quincena[0] > 40000);
      assert.equal(b.hoy_.seguimiento.desde, "2026-09-25");
      assert.equal(b.hoy_.seguimiento.hasta, "2026-10-09");
      assert.equal(b.hoy_.seguimiento.dias_restantes, 4);
      assert.equal(b.hoy_.seguimiento.provisional, true);
      assert.equal(b.hoy_.seguimiento.n_provisional, 3);
      assert.equal(valor(b.hoy_.libre.interes), n.recomendado[0]);
      assert.equal(b.hoy_.libre.meses, n.recomendado[1]);
      assert.equal(b.hoy_.libre.mes, mes(n.recomendado[1] - 1));

      const e = m.plan.escenarios.find((x) => x.nombre === n.nombre);
      assert.equal(e.motivo, null);
      assert.equal(e.por_lo_que_se_sabe, false, "las dos tarjetas tienen diferido medido en cero");
      for (const alternativa of [false, true]) {
        const orden = e.ordenes.find((o) => o.clave === (alternativa ? "prioritario-primero" : "recomendado"));
        const [interes, meses] = alternativa ? n.alternativa : n.recomendado;
        const lapiz = amortizacionALapiz(n.a_deuda, alternativa);
        assert.equal(suma(lapiz.filas.map((f) => f[0] + f[1])), interes, "el total de la hoja tiene una cuenta independiente");
        assert.equal(lapiz.filas.length, meses);
        assert.equal(valor(orden.abono), alternativa ? n.a_deuda : n.abono);
        assert.equal(valor(orden.interes), interes);
        assert.equal(orden.meses, meses);
        assert.equal(orden.libre_en, mes(meses - 1));
        assert.equal(orden.motivo, null);
        assert.deepEqual(orden.hitos, [...new Set(lapiz.hitos)].sort().map((mes) => ({
          mes, etiquetas: (alternativa ? [2, 0, 1] : [0, 1, 2]).filter((i) => lapiz.hitos[i] === mes).map((i) => etiquetas[i]),
        })));
        if (!alternativa) assert.deepEqual(orden.calendario.map((c) => [c.mes, valor(c.saldo_total)]), lapiz.filas.map((f, i) => [mes(i), suma(f.slice(6))]));
      }
    }
  });
}

test("oro · la tasa desconocida queda detrás de la tasa conocida y del préstamo sin interés", () => {
  for (const desconocida of [0, 1]) {
    const tarjetas = TARJETAS.map((t, i) => ({ ...t, tasa: i === desconocida ? null : t.tasa }));
    const r = ordenPayoff(tarjetas, PRESTAMOS.map((p) => ({ ...p, prioritaria: 0 })), "avalancha");
    assert.equal(r.ok, true);
    assert.deepEqual(r.filas.map((f) => f.etiqueta), [etiquetas[1 - desconocida], etiquetas[2], etiquetas[desconocida]]);
    assert.deepEqual(r.filas.map((f) => f.tasa), [desconocida === 0 ? 24 : 36, 0, null]);
  }
});
