// Tests de vivienda-mensual — la vivienda como TOTAL por mes (recibo 0237). node:test, sin deps.
// Taxonomía REAL (trackeada, sin valores); filas SINTÉTICAS: ningún texto ni importe real. Los
// importes son de dígito repetido a propósito.
//
// Correr: node --test scripts/lib/vivienda-mensual.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  erroresDeViviendaMensual, declaracionDeVivienda, formaDeCandidata, resolverMes, resolverViviendaMensual,
  cubetaDeCercania, lineasDeMeses, mesPublico, TOLERANCIA_DEFAULT_CENTAVOS, MIN_RETIROS_DEFAULT, MAX_RETIROS_DEFAULT, TOPE_RETIROS,
  TEXTO_RETIRO_DEFAULT, TEXTO_TRANSFERENCIA_DEFAULT, CATEGORIA_VIVIENDA, CATEGORIA_RESTO, ESTADOS_DE_MES,
} from "./vivienda-mensual.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cuenta-sintetica";
const OTRA = "_cuentas/banco-sintetico/otra-sintetica";
const RET = "RETIRO SIN TARJETA SINTETICO";
const TRF = "PAGO TRANSFERENCIA SPEI SINTETICA";
const fila = (id, descripcion, monto_centavos, fecha, institucion = DEB) =>
  ({ id, descripcion, monto_centavos, fecha, institucion, lado: monto_centavos < 0 ? "cargo" : monto_centavos > 0 ? "abono" : null });
// Total sintético 9 000 pesos, tolerancia default (±50 pesos).
const v = declaracionDeVivienda({ total_centavos: 900000, instituciones: [DEB] });

// Un mes que CUADRA: dos tandas + el mantenimiento a 1 peso del total, y dos transferencias que no.
const mesResuelto = (m, base = 0) => [
  fila(base + 1, RET, -400000, `${m}-02`),
  fila(base + 2, RET, -400000, `${m}-03`),
  fila(base + 3, TRF, -99900, `${m}-10`),
  fila(base + 4, TRF, -22200, `${m}-11`),
  fila(base + 5, TRF, -333300, `${m}-20`),
];

test("§VIV-1 · la declaración: los defaults medidos, y una bien formada entra", () => {
  assert.equal(TOLERANCIA_DEFAULT_CENTAVOS, 5000, "±50 pesos: la tolerancia medida en el recibo 0237");
  assert.deepEqual([MIN_RETIROS_DEFAULT, MAX_RETIROS_DEFAULT, TOPE_RETIROS], [2, 3, 4]);
  assert.deepEqual([TEXTO_RETIRO_DEFAULT, TEXTO_TRANSFERENCIA_DEFAULT], ["sin tarjeta", "pago transf"]);
  assert.deepEqual([CATEGORIA_VIVIENDA, CATEGORIA_RESTO], ["gasto.vivienda", "gasto.efectivo"]);
  assert.deepEqual(erroresDeViviendaMensual(v, tax), []);
  assert.deepEqual(Object.keys(v).sort(), ["instituciones", "max_retiros", "min_retiros", "texto_retiro", "texto_transferencia", "tolerancia_centavos", "total_centavos"],
    "el archivo lleva TODO explícito: el validador no tiene defaults");
});

test("§VIV-2 · lo que no entra se rechaza NOMBRADO, y el error no repite el total", () => {
  const e = (x) => erroresDeViviendaMensual({ ...v, ...x }, tax);
  assert.ok(e({ total_centavos: 0 }).includes("total-invalido"));
  assert.ok(e({ total_centavos: 12.5 }).includes("total-invalido"));
  assert.ok(e({ tolerancia_centavos: -1 }).includes("tolerancia-invalida"));
  assert.ok(e({ tolerancia_centavos: undefined }).includes("tolerancia-invalida"), "sin tolerancia explícita no hay regla");
  assert.ok(e({ tolerancia_centavos: 900000 }).includes("tolerancia-mayor-que-el-total"));
  assert.ok(e({ instituciones: [] }).includes("instituciones-invalidas"));
  assert.ok(e({ texto_retiro: "ab" }).includes("texto-retiro-corto"));
  assert.ok(e({ texto_transferencia: "" }).includes("texto-transferencia-corto"));
  assert.ok(e({ texto_transferencia: "sin tarjeta en" }).includes("textos-se-solapan"), "una fila no puede ser retiro y transferencia a la vez");
  assert.ok(e({ min_retiros: 0 }).includes("retiros-fuera-de-rango"));
  assert.ok(e({ min_retiros: 3, max_retiros: 2 }).includes("retiros-fuera-de-rango"));
  assert.ok(e({ max_retiros: TOPE_RETIROS + 1 }).includes("retiros-fuera-de-rango"));
  assert.ok(e({ instituion: [DEB] }).includes("clave-desconocida:instituion"), "una clave mal tecleada no se ignora");
  assert.ok(e({ declarada_en: "ayer" }).includes("declarada_en-invalida"));
  const sinVivienda = { ...tax, categorias: tax.categorias.filter((c) => c.id !== CATEGORIA_VIVIENDA) };
  assert.ok(erroresDeViviendaMensual(v, sinVivienda).includes("categoria-vivienda-ausente"));
  const restoDeAbono = { ...tax, categorias: tax.categorias.map((c) => (c.id === CATEGORIA_RESTO ? { ...c, lado: "abono" } : c)) };
  assert.ok(erroresDeViviendaMensual(v, restoDeAbono).includes("categoria-resto-ausente"));
  assert.deepEqual(erroresDeViviendaMensual(null, tax), ["vivienda-no-objeto"]);
  assert.ok(!JSON.stringify(e({ min_retiros: 0, texto_retiro: "ab" })).includes("9000"), "un error filtró el total");
});

test("§VIV-3 · candidatas: sólo CARGOS de las carpetas declaradas, por texto sin distinguir mayúsculas", () => {
  assert.equal(formaDeCandidata(fila(1, RET, -400000, "2026-01-02"), v), "retiro");
  assert.equal(formaDeCandidata(fila(2, "retiro sin tarjeta sintetico", -400000, "2026-01-02"), v), "retiro");
  assert.equal(formaDeCandidata(fila(3, TRF, -99900, "2026-01-02"), v), "transferencia");
  assert.equal(formaDeCandidata(fila(4, TRF, 99900, "2026-01-02"), v), null, "un abono no paga la vivienda");
  assert.equal(formaDeCandidata(fila(5, RET, -400000, "2026-01-02", OTRA), v), null, "otra carpeta");
  assert.equal(formaDeCandidata(fila(6, "COMERCIO SINTETICO", -400000, "2026-01-02"), v), null);
  assert.equal(formaDeCandidata(fila(7, RET, -400000, null), v), null, "sin fecha no hay mes");
});

test("§VIV-4 · un mes que cuadra se RESUELVE: las dos tandas y la UNA transferencia que cabe", () => {
  const r = resolverViviendaMensual(mesResuelto("2026-01"), v);
  assert.equal(r.meses.length, 1);
  const [m] = r.meses;
  assert.equal(m.estado, "resuelto");
  assert.deepEqual(m.elegidas.sort(), [1, 2, 3]);
  assert.deepEqual(m.resto, []);
  assert.deepEqual(m.otras.sort(), [4, 5]);
  assert.equal(m.n_aciertos, 1);
  assert.deepEqual([r.resueltos, r.ambiguos, r.sinCombinacion], [1, 0, 0]);
});

test("§VIV-5 · NEGATIVA: un mes AMBIGUO no se clasifica — y se dice qué tienen en común las combinaciones", () => {
  // Dos transferencias caben en la tolerancia con las MISMAS tandas: elegir «la más cercana» sería adivinar.
  const amb = [fila(1, RET, -400000, "2026-02-02"), fila(2, RET, -400000, "2026-02-03"), fila(3, TRF, -100000, "2026-02-10"), fila(4, TRF, -101100, "2026-02-12")];
  const [m] = resolverViviendaMensual(amb, v).meses;
  assert.equal(m.estado, "ambiguo");
  assert.deepEqual(m.elegidas, [], "un mes ambiguo no elige NADA");
  assert.deepEqual(m.resto, []);
  assert.equal(m.n_aciertos, 2);
  assert.deepEqual(m.candidatas, [3, 4], "viajan sólo las transferencias que forman un acierto");
  assert.equal(m.solo_transferencia, true, "los retiros coinciden; difiere la transferencia");
  assert.equal(m.candidatas_transferencia, 2);
  // Dos retiros del MISMO importe con un tercero: tres pares distintos ⇒ ambiguo también en los retiros.
  const amb2 = [fila(1, RET, -400000, "2026-02-02"), fila(2, RET, -400000, "2026-02-03"), fila(3, RET, -400000, "2026-02-04"), fila(4, TRF, -100000, "2026-02-10")];
  const [m2] = resolverViviendaMensual(amb2, v).meses;
  assert.equal(m2.estado, "ambiguo");
  assert.equal(m2.solo_transferencia, false);
  // Con tolerancia CERO sólo cabe la exacta: el mismo mes se resuelve.
  assert.equal(resolverViviendaMensual(amb, { ...v, tolerancia_centavos: 0 }).meses[0].estado, "resuelto");
});

test("§VIV-6 · NEGATIVA: un mes SIN combinación queda por declarar, con su motivo y la cercanía en cubetas", () => {
  const lejos = [fila(1, RET, -300000, "2026-03-02"), fila(2, RET, -300000, "2026-03-03"), fila(3, TRF, -100000, "2026-03-10")];
  const [m] = resolverViviendaMensual(lejos, v).meses;
  assert.equal(m.estado, "sin-combinacion");
  assert.equal(m.motivo, "fuera-de-tolerancia");
  assert.deepEqual(m.elegidas, []);
  assert.equal(m.cercania, ">500", "le faltan 2 000 pesos sintéticos: más de 500");
  const [s1] = resolverViviendaMensual([fila(1, RET, -400000, "2026-03-02"), fila(2, RET, -400000, "2026-03-03")], v).meses;
  assert.equal(s1.motivo, "sin-transferencias");
  const [s2] = resolverViviendaMensual([fila(1, RET, -400000, "2026-03-02"), fila(3, TRF, -500000, "2026-03-10")], v).meses;
  assert.equal(s2.motivo, "pocos-retiros", "UN retiro + una transferencia no es la forma declarada (mínimo 2)");
  const [s3] = resolverViviendaMensual([fila(3, TRF, -100000, "2026-03-10")], v).meses;
  assert.equal(s3.motivo, "sin-retiros");
  assert.deepEqual([cubetaDeCercania(5000), cubetaDeCercania(5001), cubetaDeCercania(20000), cubetaDeCercania(50000), cubetaDeCercania(50001)], ["≤50", "≤100", "≤200", "≤500", ">500"]);
});

test("§VIV-7 · NEGATIVA: el retiro EXTRA queda fuera (sigue siendo efectivo para gastar)", () => {
  const filas = [...mesResuelto("2026-04"), fila(6, RET, -111100, "2026-04-25")];
  const [m] = resolverViviendaMensual(filas, v).meses;
  assert.equal(m.estado, "resuelto");
  assert.deepEqual(m.elegidas.sort(), [1, 2, 3]);
  assert.deepEqual(m.resto, [6], "el retiro que no entra en la combinación es el resto");
});

test("§VIV-8 · NUNCA más de UNA transferencia, ni más retiros que el máximo", () => {
  // 2 tandas + DOS transferencias sumarían el total exacto: no es la forma declarada.
  const dos = [fila(1, RET, -400000, "2026-05-02"), fila(2, RET, -400000, "2026-05-03"), fila(3, TRF, -50000, "2026-05-10"), fila(4, TRF, -50000, "2026-05-11")];
  assert.equal(resolverViviendaMensual(dos, v).meses[0].estado, "sin-combinacion");
  // Cuatro retiros que sólo juntos cuadran: con el máximo default (3) no hay combinación; con 4, sí.
  const cuatro = [1, 2, 3, 4].map((i) => fila(i, RET, -200000, `2026-05-0${i}`)).concat([fila(5, TRF, -100000, "2026-05-10")]);
  assert.equal(resolverViviendaMensual(cuatro, v).meses[0].estado, "sin-combinacion");
  assert.equal(resolverViviendaMensual(cuatro, { ...v, max_retiros: 4 }).meses[0].estado, "resuelto");
  // UN retiro + la transferencia sumarían el total; con el mínimo declarado (2) no es la forma.
  const uno = [fila(1, RET, -800000, "2026-05-02"), fila(2, RET, -50000, "2026-05-03"), fila(3, TRF, -100000, "2026-05-10")];
  assert.equal(resolverViviendaMensual(uno, v).meses[0].estado, "sin-combinacion");
  assert.deepEqual(resolverViviendaMensual(uno, { ...v, min_retiros: 1 }).meses[0].elegidas.sort(), [1, 3]);
});

test("§VIV-9 · el borde de la tolerancia es INCLUSIVO, y el mes es el CALENDARIO", () => {
  const borde = (t) => [fila(1, RET, -400000, "2026-06-02"), fila(2, RET, -400000, "2026-06-03"), fila(3, TRF, -t, "2026-06-10")];
  assert.equal(resolverViviendaMensual(borde(95000), v).meses[0].estado, "resuelto", "a 50 pesos justos cabe");
  assert.equal(resolverViviendaMensual(borde(94999), v).meses[0].estado, "sin-combinacion", "a un centavo más, no");
  // Una tanda el último día del mes y la otra el primero del siguiente NO se suman entre sí.
  const cruza = [fila(1, RET, -400000, "2026-06-30"), fila(2, RET, -400000, "2026-07-01"), fila(3, TRF, -100000, "2026-07-02")];
  const r = resolverViviendaMensual(cruza, v);
  assert.deepEqual(r.meses.map((m) => [m.mes, m.estado]), [["2026-06", "sin-combinacion"], ["2026-07", "sin-combinacion"]]);
});

test("§VIV-10 · los hechos del capitán RESTRINGEN: lo fijado tiene que estar, lo excluido no puede", () => {
  const amb = [fila(1, RET, -400000, "2026-07-02"), fila(2, RET, -400000, "2026-07-03"), fila(3, TRF, -100000, "2026-07-10"), fila(4, TRF, -101100, "2026-07-12")];
  // Marcar a mano cuál transferencia es la de vivienda resuelve el mes ambiguo con UN acto.
  const fij = resolverViviendaMensual(amb, v, { fijas: new Set([4]) }).meses[0];
  assert.equal(fij.estado, "resuelto");
  assert.deepEqual(fij.elegidas.sort(), [1, 2, 4]);
  assert.equal(fij.n_fijadas, 1);
  // Excluir una (tu regla o tu override dice que es otra cosa) también lo resuelve, por la otra.
  const exc = resolverViviendaMensual(amb, v, { excluidas: new Set([4]) }).meses[0];
  assert.equal(exc.estado, "resuelto");
  assert.deepEqual(exc.elegidas.sort(), [1, 2, 3]);
  // Dos transferencias fijadas: nunca más de una ⇒ no hay combinación, nombrado.
  const dos = resolverViviendaMensual(amb, v, { fijas: new Set([3, 4]) }).meses[0];
  assert.deepEqual([dos.estado, dos.motivo], ["sin-combinacion", "fijadas-incompatibles"]);
  // Una transferencia fijada que NO cuadra con nada: el mes no se fuerza.
  const mal = resolverViviendaMensual([...amb, fila(5, TRF, -22200, "2026-07-15")], v, { fijas: new Set([5]) }).meses[0];
  assert.deepEqual([mal.estado, mal.motivo], ["sin-combinacion", "fuera-de-tolerancia"]);
  // Un retiro fijado tiene que estar: el mes con un retiro extra fijado no cuadra.
  const extra = [...mesResuelto("2026-07", 10), fila(16, RET, -111100, "2026-07-25")];
  assert.equal(resolverViviendaMensual(extra, v, { fijas: new Set([16]) }).meses[0].estado, "sin-combinacion");
});

test("§VIV-11 · resolverMes directo: la forma pública de cada estado", () => {
  const filas = mesResuelto("2026-08");
  const r = resolverMes({ retiros: filas.filter((f) => f.descripcion === RET), transferencias: filas.filter((f) => f.descripcion === TRF), v });
  assert.equal(r.estado, "resuelto");
  assert.equal(r.n_combinaciones, 3, "un par de retiros × tres transferencias");
  for (const e of ESTADOS_DE_MES) assert.match(e, /^[a-z-]+$/);
});

test("§VIV-12 · LEAK-SAFE: los renglones por mes dicen estados y conteos — ni importes, ni ids, ni textos", () => {
  const filas = [
    ...mesResuelto("2026-01"),
    fila(11, RET, -400000, "2026-02-02"), fila(12, RET, -400000, "2026-02-03"), fila(13, TRF, -100000, "2026-02-10"), fila(14, TRF, -101100, "2026-02-12"),
    fila(21, RET, -300000, "2026-03-02"), fila(22, RET, -300000, "2026-03-03"), fila(23, TRF, -100000, "2026-03-10"),
    ...mesResuelto("2026-04", 30), fila(36, RET, -111100, "2026-04-25"),
  ];
  const r = resolverViviendaMensual(filas, v);
  const publico = r.meses.map(mesPublico);
  assert.ok(publico.every((m) => !("elegidas" in m) && !("resto" in m) && !("otras" in m) && !("candidatas" in m)), "un id viajó hacia afuera");
  const l = lineasDeMeses(publico);
  assert.equal(l.length, 4);
  assert.match(l[0], /^2026-01 {2}✓ resuelto {2}2 retiro\(s\) \+ 1 transferencia → vivienda$/);
  assert.match(l[1], /^2026-02 {2}\? AMBIGUO {2}2 combinaciones caben: los retiros son los mismos en todas; difieren en la transferencia \(2 candidatas\)$/);
  assert.match(l[2], /^2026-03 {2}· sin combinación {2}ninguna combinación cabe en la tolerancia — la más cercana queda a >500 pesos del total \(2 retiro\(s\), 1 transferencia\(s\)\)$/);
  assert.match(l[3], /1 retiro\(s\) siguen efectivo$/);
  const todo = l.join("\n");
  for (const prohibido of ["4000", "999", "111", "SINTETIC", "sin tarjeta", "pago transf"]) assert.ok(!todo.includes(prohibido), `un renglón filtró «${prohibido}»`);
});
