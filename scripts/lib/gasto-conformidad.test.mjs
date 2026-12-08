import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { explorarGasto, construirAnalisisGasto } from "./gasto-modelo.mjs";
import { composicionPorMes } from "./presupuesto-modelo.mjs";
import { componerGastoTelefono } from "./gasto-telefono.mjs";
import { paginaGastoTelefono } from "./gasto-telefono-pantalla.mjs";
import { paginaGasto } from "./app-local/pantallas/gasto.mjs";
const tax = JSON.parse(readFileSync(new URL("../../taxonomy.json", import.meta.url)));
const hoy = "2026-11-11";
const fila = (fecha, monto = 100, institucion = "meridiano/azul", categoria = "gasto.restaurantes") => ({ fecha, monto_centavos: -monto, institucion, categoria, descripcion: "COMERCIOFICTICIO" });
const filas = [fila("2026-08-01"), fila("2026-09-01", 200), fila("2026-10-01", 300), fila("2026-10-02", 100, "_cuentas/meridiano/diaria"), fila("2026-11-01", 100), fila("2026-11-01", 200, "meridiano/verde", "gasto.compras")];
const explorar = (fs = filas, entrada = {}, extra = {}) => explorarGasto({ hoy, gasto: fs, porMes: composicionPorMes({ filas: fs, tax }).porMes, tax, entrada, ...extra });
const telefono = (entrada = {}) => componerGastoTelefono({ hoy, filas, tax, porMes: composicionPorMes({ filas, tax }).porMes, entrada });

test("G1: el mes calendario sigue seleccionado aunque todavía no tenga filas", () => {
 const x = explorar(filas.filter(f => f.fecha < "2026-11"));
 assert.equal(x.periodo.mes, "2026-11"); assert.equal(x.resumen.n, 0); assert.ok(x.opciones.meses.includes("2026-11"));
});
test("G2: teléfono responde a los mismos filtros GET sin transmitir comercios", () => {
 const m = telefono({ tipo: "rango", desde: "2026-08", hasta: "2026-10", institucion: "meridiano", categoria: "gasto.restaurantes" });
 assert.equal(m.explorar.resumen.total_centavos, 700);
 const html = paginaGastoTelefono(m, { montos: true });
 assert.match(html, /<details[^>]*>[\s\S]*Periodo y filtros/); assert.match(html, /method="get"/);
 assert.doesNotMatch(html, /COMERCIOFICTICIO|<script/);
});
test("G3: banco único agrupa tarjetas y débito con desglose de sus carpetas", () => {
 const x = explorar(filas, { tipo: "rango", desde: "2026-08", hasta: "2026-11", institucion: "meridiano" });
 assert.equal(x.bancos.length, 1); assert.equal(x.bancos[0].institucion, "meridiano");
 assert.equal(x.bancos[0].cuentas.length, 3); assert.equal(x.resumen.total_centavos, 1000);
});
test("G4: numerador y promedio comparten banco y categoría; parcial explícito", () => {
 const fs = [fila("2026-10-01", 100), fila("2026-10-01", 900, "otro/azul"), fila("2026-10-01", 800, "meridiano/azul", "gasto.compras"), fila("2026-11-01", 50)];
 const x = explorar(fs, { institucion: "meridiano", categoria: "gasto.restaurantes" });
 assert.equal(x.resumen.promedio_centavos, 100); assert.equal(x.resumen.parcial, true); assert.deepEqual(x.referencia.meses, ["2026-10"]);
});
test("G5: el modelo de evidencia conserva exactamente la ventana y filtros del hábito", () => {
 const fs = [];
 for (const m of ["2026-08", "2026-09", "2026-10"]) for (let d = 1; d <= 31; d++) {
  const f = `${m}-${String(d).padStart(2,"0")}`; if (new Date(f+"T00:00:00Z").toISOString().slice(0,10) !== f) continue;
  fs.push(fila(f, [1,2,3,15,16,17].includes(d) ? 900 : 100));
 }
 const x = explorar(fs, { institucion: "meridiano" }, { conComercio: true, ingresos: [{ periodicidad_pago: "quincenal", dia_pago: 1, dia_pago_2: 15 }] });
 assert.ok(x.habitos.length);
 for (const h of x.habitos) {
  assert.equal(h.evidencia.filtros.institucion, "meridiano");
  assert.deepEqual(h.evidencia.periodo, { tipo: "rango", desde: "2026-08", hasta: h.clase === "tendencia-tres-meses" ? "2026-10" : "2026-11" });
 }
 assert.ok(x.habitos.find(h => h.clase === "disparo-tras-pago").evidencia.comparacion);
});
test("G6: febrero ausente permanece null y no hay tres meses consecutivos", () => {
 const fs = [fila("2026-01-01", 100), fila("2026-03-01", 200), fila("2026-04-01", 300)];
 const x = explorar(fs);
 const i = x.tendencia.puntos.findIndex(p => p.id === "2026-02");
 assert.ok(i >= 0); assert.equal(x.tendencia.series[0].datos[i], null);
 assert.ok(!x.habitos.some(h => h.clase === "tendencia-tres-meses"));
});
test("G7: no observado y futuro son huecos; observado sin gasto filtrado es cero", () => {
 const x = explorar([fila("2026-11-01"), fila("2026-11-02", 100, "meridiano/azul", "gasto.compras")], { categoria: "gasto.restaurantes" });
 assert.equal(x.calor.celdas[0][0], 0); // lunes 2 observado en otra categoría
 assert.equal(x.calor.celdas[1][0], null); // martes 3 no observado
 assert.equal(x.calor.celdas[0][3], null); // futuro
 assert.equal(x.tendencia.puntos.at(-1).parcial, true);
});
test("G8 y controles: teléfono medible; modo activo y etiquetas humanas", () => {
 const phone = paginaGastoTelefono(telefono(), { montos: true });
 assert.match(phone, /data-gasto-telefono/);
 const g = construirAnalisisGasto({ hoy, filas, tax, explorarEntrada: { tipo: "mes" } });
 const html = paginaGasto({ hoy, gasto: g, glosas: {} });
 assert.doesNotMatch(html, /aria-label="(?:p|sem|de|a)"|selector «p»/);
 assert.doesNotMatch(html, /<select name="sem"|<select name="de"/);
});

test("G5: cada enlace de hábito alcanza su evidencia y muestra ambos lados de la comparación", () => {
 const fs = [];
 for (const m of ["2026-08", "2026-09", "2026-10"]) for(let d=1;d<=28;d++) fs.push(fila(`${m}-${String(d).padStart(2,"0")}`, [1,2,3,15,16,17].includes(d)?900:100));
 const g = construirAnalisisGasto({ hoy, filas: fs, tax, ingresos: [{ periodicidad_pago:"quincenal",dia_pago:1,dia_pago_2:15 }] });
 const html = paginaGasto({ hoy, gasto:g, glosas:{} });
 for (const [,ancla] of html.matchAll(/href="#(gas-evidencia-[^"]+)"/g)) assert.ok(html.includes(`id="${ancla}"`));
 assert.match(html, /Días 0 a 2 desde el pago/); assert.match(html, /Días 4 a 12 desde el pago/);
});

test("G6/G7: intervalos documentados distinguen cero observado de hueco sin inventar meses", async () => {
 const { intervalosDeEstados, observacionDelGasto } = await import("./gasto-observacion.mjs");
 const intervalos = intervalosDeEstados([
  { institucion:"meridiano/azul",periodo:"2026-08",ultima:"2026-08-31" },
  { institucion:"meridiano/azul",periodo:"2026-09",ultima:"2026-09-30" },
  { institucion:"meridiano/azul",periodo:"2026-11",ultima:"2026-11-10" },
 ]);
 assert.deepEqual(intervalos,[{ institucion:"meridiano/azul",desde:"2026-09-01",hasta:"2026-09-30" }]);
 const obs=observacionDelGasto({filas:[],instituciones:["meridiano/azul"],intervalos,hoy});
 assert.ok(obs.completo("2026-09"));assert.ok(!obs.observado("2026-10-01"));assert.ok(!obs.observado("2026-11-12"));
});

test("vacío de hábitos distingue historia insuficiente de reglas sin evidencia", () => {
 const h = paginaGastoTelefono(telefono(),{montos:true});
 assert.match(h,/Hay historia, pero no se encontró/);
 const corto=componerGastoTelefono({hoy,filas:[fila("2026-11-01")],tax,porMes:{"2026-11":{n:1}}});
 assert.match(paginaGastoTelefono(corto),/Faltan tres meses de historia/);
});

test("G7: una fila con fecha futura no se cuenta en resumen ni tendencia", () => {
 const x=explorar([fila("2026-11-01",100),fila("2026-11-29",900)]);
 assert.equal(x.resumen.total_centavos,100);
 assert.equal(x.tendencia.series[0].datos.at(-1),100);
 assert.ok(x.opciones.semanas.every(s => s.id <= hoy));
});

test("G5: cada comparación diaria lleva SUS días observados (pagos 1 y 15; ago–oct completos)", () => {
 const fs = [];
 for (const m of ["2026-08", "2026-09", "2026-10"]) for (let d = 1; d <= 31; d++) {
  const f = `${m}-${String(d).padStart(2,"0")}`; if (new Date(f+"T00:00:00Z").toISOString().slice(0,10) !== f) continue;
  fs.push(fila(f, [1,2,3,15,16,17].includes(d) ? 900 : 100));
 }
 const x = explorar(fs, {}, { ingresos: [{ periodicidad_pago: "quincenal", dia_pago: 1, dia_pago_2: 15 }] });
 const disparo = x.habitos.find(h => h.clase === "disparo-tras-pago");
 assert.ok(disparo);
 assert.deepEqual(disparo.evidencia.comparacion.map(f => f.dias), [18, 54]);
 const diaCaro = x.habitos.find(h => h.clase === "dia-caro");
 if (diaCaro) assert.ok(diaCaro.evidencia.filas.every(f => Number.isInteger(f.dias) && f.dias >= 1));
 const html = paginaGasto({ hoy, gasto: construirAnalisisGasto({ hoy, filas: fs, tax, ingresos: [{ periodicidad_pago: "quincenal", dia_pago: 1, dia_pago_2: 15 }] }), glosas: {} });
 assert.match(html, /18 días observados/); assert.match(html, /54 días observados/);
});

test("G5/refund: una concentración con reembolso neto omite el resto negativo y no cuenta un comercio neto negativo", () => {
 const compra = (fecha, descripcion, monto) => ({ fecha, descripcion, monto_centavos: -monto, categoria: "gasto.restaurantes", institucion: "meridiano/azul" });
 const fs = [compra("2026-08-05","TIENDAALFA",50000), compra("2026-09-05","TIENDAALFA",50000), compra("2026-10-05","TIENDAALFA",50000), compra("2026-10-06","REEMBOLSOBETA",-30000)];
 const x = explorar(fs, {}, { conComercio: true });
 const conc = x.habitos.find(h => h.clase === "concentracion-comercio");
 assert.ok(conc, "el comercio que concentra la categoría sigue siendo hábito");
 assert.deepEqual(conc.evidencia.filas, [{ comercio: "tiendaalfa", centavos: 150000 }]);
 assert.ok(conc.evidencia.filas.every(f => f.centavos >= 0));
 const neto = [compra("2026-08-05","TIENDAALFA",10000), compra("2026-09-05","TIENDAALFA",10000), compra("2026-10-05","TIENDAALFA",10000), compra("2026-10-06","REEMBOLSOBETA",-40000)];
 assert.ok(!explorar(neto, {}, { conComercio: true }).habitos.some(h => h.clase === "concentracion-comercio"), "un comercio con saldo neto ≤ 0 no concentra nada");
});

const diario = (institucion, desde, hasta) => {
 const out = [];
 for (let t = Date.parse(desde + "T00:00:00Z"); t <= Date.parse(hasta + "T00:00:00Z"); t += 86400000) out.push({ institucion, fecha: new Date(t).toISOString().slice(0, 10), monto_centavos: -100, categoria: "gasto.restaurantes", descripcion: "COMERCIOFICTICIO" });
 return out;
};
test("G7: una cuenta sin fechas posteriores deja esos días sin observar", async () => {
 const { observacionDelGasto } = await import("./gasto-observacion.mjs");
 const filas = [...diario("a/cerrada", "2025-06-01", "2025-12-31"), ...diario("b/activa", "2025-06-01", "2026-11-10")];
 const obs = observacionDelGasto({ filas, instituciones: ["a/cerrada", "b/activa"], hoy });
 assert.equal(obs.observado("2026-03-05"), false);
 assert.equal(obs.completo("2026-03"), false);
 assert.equal(obs.observado("2026-11-11"), false, "hoy carece de evidencia");
});
test("G7: una cuenta sin fechas anteriores deja esos días sin observar", async () => {
 const { observacionDelGasto } = await import("./gasto-observacion.mjs");
 const filas = [...diario("b/antigua", "2025-06-01", "2026-11-10"), ...diario("a/nueva", "2026-06-01", "2026-11-10")];
 const obs = observacionDelGasto({ filas, instituciones: ["a/nueva", "b/antigua"], hoy });
 assert.equal(obs.observado("2026-03-05"), false);
 assert.equal(obs.completo("2026-03"), false);
 assert.equal(obs.observado("2026-07-05"), true, "después de abrir, la nueva debe tener su día");
});
test("G7: ninguna institución activa en una fecha ⇒ no observado, jamás un cero inventado", async () => {
 const { observacionDelGasto } = await import("./gasto-observacion.mjs");
 const filas = diario("a/unica", "2026-01-01", "2026-01-10");
 const obs = observacionDelGasto({ filas, instituciones: ["a/unica"], hoy });
 assert.equal(obs.observado("2026-01-05"), true);
 assert.equal(obs.observado("2026-05-05"), false, "fuera del tramo documentado: nadie la cubre");
 assert.equal(obs.completo("2026-05"), false);
});
test("G7: un día interior al tramo de la cuenta nueva, sin movimiento ni intervalo, NO está observado", async () => {
 const { observacionDelGasto } = await import("./gasto-observacion.mjs");
 const filas = [...diario("b/activa", "2026-01-01", "2026-11-10"), ...diario("a/nueva", "2026-06-01", "2026-11-10").filter(f => f.fecha !== "2026-06-04")];
 const obs = observacionDelGasto({ filas, instituciones: ["a/nueva", "b/activa"], hoy });
 assert.equal(obs.observado("2026-06-04"), false, "dentro del tramo de la nueva: hueco, no cero");
 assert.equal(obs.observado("2026-06-05"), true);
 const documentado = observacionDelGasto({ filas, instituciones: ["a/nueva", "b/activa"], intervalos: [{ institucion: "a/nueva", desde: "2026-06-04", hasta: "2026-06-04" }], hoy });
 assert.equal(documentado.observado("2026-06-04"), true, "un intervalo documentado sí lo cubre");
});
test("G7: explorarGasto con los intervalos del disco: un hueco documentado no deja el mes parcial; sin él, sí", () => {
 const filas = [...diario("b/activa", "2026-01-01", "2026-11-10"), ...diario("a/nueva", "2026-06-01", "2026-11-10").filter(f => f.fecha !== "2026-06-04")];
 const sin = explorar(filas);
 const con = explorar(filas, {}, { observacion: { intervalos: [{ institucion: "a/nueva", desde: "2026-06-04", hasta: "2026-06-04" }] } });
 const parcial = (x, mes) => x.tendencia.puntos.find(p => p.id === mes).parcial;
 assert.equal(parcial(sin, "2026-06"), true, "el hueco sin documentar deja junio parcial");
 assert.equal(parcial(con, "2026-06"), false, "el intervalo documentado lo cubre");
 assert.equal(parcial(con, "2026-03"), true, "sin evidencia de la nueva, marzo sigue parcial");
});


test("G6: una cuenta sin cargar impide declarar crecimiento consecutivo", () => {
 const fs = [...diario("a/azul", "2026-08-01", "2026-08-31"),
  ...diario("b/verde", "2026-08-01", "2026-10-31").map(f => ({ ...f, monto_centavos: -Number(f.fecha.slice(5, 7)) * 100 }))];
 const x = explorar(fs, { tipo: "mes", mes: "2026-10" });
 assert.equal(x.resumen.parcial, true);
 assert.equal(x.tendencia.puntos.find(p => p.id === "2026-10").parcial, true);
 assert.ok(!x.habitos.some(h => h.clase === "tendencia-tres-meses"));
 assert.ok(x.calor.celdas.flat().every(c => c === null));
});

test("G4: el banco nuevo no divide su referencia entre meses ajenos", () => {
 const fs = [fila("2026-08-01", 100, "a/azul"), fila("2026-09-01", 100, "a/azul"), fila("2026-10-01", 100, "a/azul"), fila("2026-10-02", 300, "b/verde")];
 for (const entrada of [{}, { tipo: "semana", semana: "2026-09-28" }, { tipo: "rango", desde: "2026-09", hasta: "2026-10" }]) {
  const x = explorar(fs, { ...entrada, institucion: "b" });
  const phone = componerGastoTelefono({ hoy, filas: fs, tax, porMes: composicionPorMes({ filas: fs, tax }).porMes, entrada: { ...entrada, institucion: "b" } });
  assert.equal(phone.explorar.resumen.promedio_centavos, x.resumen.promedio_centavos);
  assert.deepEqual(x.referencia.meses, ["2026-10"]);
  assert.deepEqual(x.referencia.parciales, ["2026-10"]);
  const esperado = entrada.tipo === "semana" ? Math.round(300 * 7 / 31) : entrada.tipo === "rango" ? 600 : 300;
  assert.equal(x.resumen.promedio_centavos, esperado);
  for (const c of x.categorias) assert.equal(c.promedio_centavos, esperado);
 }
});


test("G6/G7: ingresos y transferencias también exigen cobertura de su cuenta", () => {
 const gasto = diario("b/verde", "2026-08-01", "2026-10-31").map(f => ({ ...f, monto_centavos: -Number(f.fecha.slice(5, 7)) * 100 }));
 for (const categoria of ["ingreso.nomina", "transferencia.propia"]) {
  const filas = [...gasto, { ...fila("2026-08-01", 100, "a/azul", categoria), monto_centavos: 100 }];
  const x = explorar(gasto, { mes: "2026-10" }, { observacion: { filas } });
  assert.equal(x.resumen.parcial, true);
  assert.equal(x.tendencia.puntos.find(p => p.id === "2026-10").parcial, true);
  assert.ok(!x.habitos.some(h => h.clase === "tendencia-tres-meses"));
  assert.ok(x.calor.celdas.flat().every(c => c === null));
  assert.ok(x.opciones.instituciones.includes("a"));
 }
});

test("G4/G7: banco observado sin gastos ofrece cero documentado, no ausencia", () => {
 const fs = [fila("2026-10-01", 300, "b/verde")];
 const observacion = { filas: fs, intervalos: [{ institucion: "a/azul", desde: "2026-09-01", hasta: "2026-10-31" }] };
 const x = explorar(fs, { institucion: "a", mes: "2026-10" }, { observacion });
 assert.ok(x.opciones.instituciones.includes("a"));
 assert.deepEqual(x.referencia.meses, ["2026-09", "2026-10"]);
 assert.deepEqual(x.referencia.parciales, []);
 assert.equal(x.resumen.promedio_centavos, 0);
 assert.equal(x.resumen.total_centavos, 0);
 assert.equal(x.resumen.parcial, false);
 assert.equal(x.calor.celdas[0][0], 0);
 assert.equal(x.calor.estados[0][0], "observado");
 assert.equal(x.bancos[0].cuentas[0].institucion, "a/azul");
 const semana = explorar(fs, { institucion: "a", tipo: "semana", semana: "2026-10-05" }, { observacion });
 assert.equal(semana.periodo.semana, "2026-10-05");
 assert.equal(semana.resumen.parcial, false);
});

test("G7: calor de agosto–octubre declara dos lunes observados de tres", () => {
 const fs = [fila("2026-08-03"), fila("2026-10-05")];
 const observacion = { intervalos: [
  { institucion: "meridiano/azul", desde: "2026-08-01", hasta: "2026-08-31" },
  { institucion: "meridiano/azul", desde: "2026-10-01", hasta: "2026-10-31" },
 ] };
 const entrada = { tipo: "rango", desde: "2026-08", hasta: "2026-10" };
 const x = explorar(fs, entrada, { observacion });
 assert.equal(x.calor.celdas[0][0], 100);
 assert.equal(x.calor.estados[0][0], "parcial");
 assert.equal(x.calor.dias_observados[0][0], 2);
 assert.equal(x.calor.dias_periodo[0][0], 3);
 const g = construirAnalisisGasto({ hoy, filas: fs, tax, explorarEntrada: entrada, observacion });
 const phone = componerGastoTelefono({ hoy, filas: fs, tax, porMes: composicionPorMes({ filas: fs, tax }).porMes, entrada, observacion });
 for (const html of [paginaGasto({ hoy, gasto: g, glosas: {} }), paginaGastoTelefono(phone, { montos: true })]) {
  assert.match(html, /Parcial · 2\/3 días observados/);
 }
});

test("resúmenes distinguen cero observado de vacío sin cobertura en ambas superficies", () => {
 const fs = [fila("2026-09-15", -100, "meridiano/azul", "ingreso.transferencia")];
 for (const completo of [true, false]) {
  const observacion = { intervalos: completo ? [{ institucion: "meridiano/azul", desde: "2026-09-01", hasta: "2026-09-30" }] : [] };
  const entrada = { tipo: "mes", mes: "2026-09", institucion: "meridiano" };
  const porMes = composicionPorMes({ filas: fs, tax }).porMes;
  const g = construirAnalisisGasto({ hoy, filas: fs, tax, porMes, explorarEntrada: entrada, observacion });
  const phone = componerGastoTelefono({ hoy, filas: fs, tax, porMes, entrada, observacion });
  assert.equal(g.explorar.resumen.n, 0);
  assert.equal(g.explorar.resumen.parcial, !completo);
  const paginas = [paginaGasto({ hoy, gasto: g, glosas: {} }), paginaGastoTelefono(phone, { montos: true }), paginaGastoTelefono(phone)];
  for (const [i, html] of paginas.entries()) {
   const resumen = html.match(/<section[^>]*data-bloque="resumen"[^>]*>([\s\S]*?)<\/section>/)?.[1];
   assert.ok(resumen, "la sección pública del resumen debe existir");
   if (completo) {
    assert.match(resumen, /Sin gastos en el periodo observado completo/);
    assert.match(resumen, i === 2 ? /<div[^>]*>·····<\/div>/ : /<div[^>]*>\$0(?:\.00)?<\/div>/);
    // La tarjeta de respuesta de la Mac incluye ahora el costo del banco, con su propia
    // cobertura. Ese hueco no cambia el cero observado del gasto del periodo (fila 9a).
    assert.doesNotMatch(resumen, /⊘ sin movimientos|sin observación completa para afirmar un cero/);
   } else {
    assert.match(resumen, /⊘ sin movimientos/);
    assert.match(resumen, /sin observación completa para afirmar un cero/);
   }
  }
 }
});

test("semana exige días y observación completa: vacío, hueco, cero y gasto", () => {
 const ingreso = fila("2026-09-15", -100, "meridiano/azul", "ingreso.transferencia");
 const completo = [{ institucion: "meridiano/azul", desde: "2026-09-14", hasta: "2026-09-20" }];
 const casos = [
  { nombre: "sin evidencia", fs: [], banco: "meridiano", intervalos: [], semana: null, parcial: true, n: 0, total: 0 },
  { nombre: "banco sin evidencia", fs: [ingreso], banco: "otro", intervalos: completo, semana: null, parcial: true, n: 0, total: 0 },
  { nombre: "semana con días sin observar", fs: [ingreso], banco: "meridiano", intervalos: [], semana: "2026-09-14", parcial: true, n: 0, total: 0 },
  { nombre: "cero observado", fs: [ingreso], banco: "meridiano", intervalos: completo, semana: "2026-09-14", parcial: false, n: 0, total: 0 },
  { nombre: "gasto observado", fs: [fila("2026-09-15", 100)], banco: "meridiano", intervalos: completo, semana: "2026-09-14", parcial: false, n: 1, total: 100 },
 ];
 for (const c of casos) {
  const entrada = { tipo: "semana", institucion: c.banco };
  const observacion = { intervalos: c.intervalos };
  const porMes = composicionPorMes({ filas: c.fs, tax }).porMes;
  const g = construirAnalisisGasto({ hoy, filas: c.fs, tax, porMes, explorarEntrada: entrada, observacion });
  const phone = componerGastoTelefono({ hoy, filas: c.fs, tax, porMes, entrada, observacion });
  for (const x of [g.explorar, phone.explorar]) {
   assert.deepEqual(x.periodo, { tipo: "semana", semana: c.semana }, c.nombre);
   assert.equal(x.resumen.parcial, c.parcial, c.nombre);
   assert.equal(x.resumen.n, c.n, c.nombre);
   assert.equal(x.resumen.total_centavos, c.total, c.nombre);
  }
  for (const html of [paginaGasto({ hoy, gasto: g, glosas: {} }), paginaGastoTelefono(phone, { montos: true })]) {
   const resumen = html.match(/<section[^>]*data-bloque="resumen"[^>]*>([\s\S]*?)<\/section>/)?.[1];
   assert.ok(resumen, c.nombre);
   if (c.parcial) {
    assert.match(resumen, /⊘ sin movimientos/, c.nombre);
    assert.doesNotMatch(resumen, /Periodo observado completo/, c.nombre);
   } else {
    assert.match(resumen, /Periodo observado completo/, c.nombre);
    assert.doesNotMatch(resumen, /⊘ sin movimientos/, c.nombre);
   }
  }
 }
});
