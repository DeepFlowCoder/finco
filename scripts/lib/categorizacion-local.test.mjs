// Tests de categorizacion-local — las reglas del capitán (D2, recibo 0236). node:test, sin deps.
// Taxonomía REAL (trackeada, sin valores); filas SINTÉTICAS: ningún texto ni importe real.
//
// Correr: node --test scripts/lib/categorizacion-local.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  VERSION_LOCAL, RUTA_LOCAL, localVacio, erroresDeRegla, validarLocal, reglaCasa, aplicarReglasLocales,
  simularReglaLocal, ponerReglaLocal, quitarReglaLocal, motivoLocal, ponerViviendaLocal, quitarViviendaLocal,
} from "./categorizacion-local.mjs";
import { declaracionDeVivienda } from "./vivienda-mensual.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cuenta-sintetica";
const TAR = "banco-sintetico/tarjeta-sintetica";

const renta = { texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [111100, 222200] };
const fila = (id, descripcion, monto_centavos, institucion = DEB, fecha = "2026-01-10") =>
  ({ id, descripcion, monto_centavos, institucion, fecha, lado: monto_centavos < 0 ? "cargo" : monto_centavos > 0 ? "abono" : null });

test("§LOC-1 · una regla bien formada entra; el archivo vacío también", () => {
  assert.deepEqual(erroresDeRegla(renta, tax), []);
  assert.ok(validarLocal({ version: VERSION_LOCAL, reglas: [renta] }, tax).ok);
  assert.ok(validarLocal(localVacio(), tax).ok);
  assert.ok(RUTA_LOCAL.endsWith(join("data", "categorizacion-local.json")), "el archivo vive bajo data/ (gitignored)");
});

test("§LOC-2 · CADA REGLA DICE DÓNDE APLICA: sin lado o sin instituciones se rechaza", () => {
  assert.ok(erroresDeRegla({ ...renta, lado: undefined }, tax).includes("lado-invalido"));
  assert.ok(erroresDeRegla({ ...renta, instituciones: [] }, tax).includes("instituciones-invalidas"));
  assert.ok(erroresDeRegla({ ...renta, instituciones: undefined }, tax).includes("instituciones-invalidas"));
  assert.ok(erroresDeRegla({ ...renta, texto: "ab" }, tax).includes("texto-corto"), "dos letras casan dentro de cualquier palabra");
  assert.ok(erroresDeRegla({ ...renta, categoria: "gasto.no-existe" }, tax).includes("categoria-inexistente"));
  assert.ok(erroresDeRegla({ ...renta, categoria: "sin-categoria" }, tax).includes("categoria-inexistente"));
  assert.ok(erroresDeRegla({ ...renta, importes_centavos: [] }, tax).includes("importes-invalidos"));
  assert.ok(erroresDeRegla({ ...renta, importes_centavos: [-5] }, tax).includes("importes-invalidos"));
  assert.ok(erroresDeRegla({ ...renta, importes_centavos: [12.5] }, tax).includes("importes-invalidos"));
  assert.ok(erroresDeRegla({ ...renta, declarada_en: "ayer" }, tax).includes("declarada_en-invalida"));
});

test("§LOC-3 · una clave mal tecleada NO ensancha el alcance en silencio: se rechaza nombrada", () => {
  const { instituciones, ...sin } = renta;
  const e = erroresDeRegla({ ...sin, institucion: DEB }, tax);
  assert.ok(e.includes("clave-desconocida:institucion"));
  assert.ok(e.includes("instituciones-invalidas"));
  void instituciones;
});

test("§LOC-4 · EL CONTRATO DE LADO VALE ACÁ: un cargo jamás a ingreso, un abono jamás a gasto", () => {
  assert.ok(erroresDeRegla({ ...renta, categoria: "ingreso.extraordinario" }, tax).includes("lado-contradice-categoria"));
  assert.ok(erroresDeRegla({ ...renta, lado: "abono" }, tax).includes("lado-contradice-categoria"));
  assert.ok(erroresDeRegla({ ...renta, lado: "ambos" }, tax).includes("lado-contradice-categoria"), "más ancha que su categoría");
  // Más ESTRECHA que su categoría sí: un cargo hacia una mecánica de dos lados.
  assert.deepEqual(erroresDeRegla({ ...renta, categoria: "mecanica.traspaso-propio", lado: "cargo" }, tax), []);
  assert.deepEqual(erroresDeRegla({ ...renta, categoria: "mecanica.traspaso-propio", lado: "ambos" }, tax), []);
});

test("§LOC-4b · una categoría `solo_override` NO se alcanza con una regla: se marca fila por fila", () => {
  for (const id of tax.categorias.filter((c) => c.solo_override === true).map((c) => c.id)) {
    const c = tax.categorias.find((x) => x.id === id);
    assert.ok(erroresDeRegla({ ...renta, categoria: id, lado: c.lado }, tax).includes("categoria-solo-override"), id);
  }
  assert.ok(tax.categorias.some((c) => c.id === "gasto.boda" && c.solo_override === true), "defensa contra falso verde: gasto.boda es solo_override");
  // Control: la misma regla hacia un gasto con reglas propias sigue entrando.
  assert.deepEqual(erroresDeRegla({ ...renta, categoria: "gasto.efectivo" }, tax), []);
});

test("§LOC-5 · UNA regla mala invalida el archivo entero, y el error NO repite el texto ni un importe", () => {
  const CENTINELA = "PERSONA CENTINELA ZZQ";
  const v = validarLocal({ version: 1, reglas: [renta, { ...renta, texto: CENTINELA, categoria: "ingreso.nomina", importes_centavos: [987654] }] }, tax);
  assert.equal(v.ok, false);
  assert.deepEqual(v.reglas, [], "no se categoriza a medias con media declaración");
  assert.deepEqual(v.errores, ["#2:lado-contradice-categoria"]);
  const s = JSON.stringify(v);
  assert.ok(!s.includes("CENTINELA") && !s.includes("987654"), "un error filtró el texto o el importe de la regla");
  assert.deepEqual(validarLocal({ version: 7, reglas: [] }, tax).errores, ["version-desconocida"]);
  assert.equal(validarLocal({ version: 1 }, tax).ok, false);
  assert.equal(validarLocal(null, tax).ok, false);
});

test("§LOC-6 · reglaCasa: texto, lado, institución e importes EXACTOS — los cuatro", () => {
  assert.equal(reglaCasa(renta, fila(1, "RETIRO SIN TARJETA EN ATM SINTETICO", -111100)), true);
  assert.equal(reglaCasa(renta, fila(2, "RETIRO SIN TARJETA EN ATM SINTETICO", -111101)), false, "otro importe: efectivo para gastar");
  assert.equal(reglaCasa(renta, fila(3, "RETIRO SIN TARJETA EN ATM SINTETICO", 111100)), false, "un abono no es la renta");
  assert.equal(reglaCasa(renta, fila(4, "RETIRO SIN TARJETA EN ATM SINTETICO", -111100, TAR)), false, "otra carpeta");
  assert.equal(reglaCasa(renta, fila(5, "OTRO TEXTO SINTETICO", -111100)), false);
  assert.equal(reglaCasa(renta, fila(6, "RETIRO SIN TARJETA SINTETICO", 0)), false, "un importe cero no es cargo ni abono");
  const sinImporte = { ...renta, importes_centavos: undefined };
  assert.equal(reglaCasa(sinImporte, fila(7, "retiro sin tarjeta sintetico", -5)), true, "sin importes casa por texto, sin distinguir mayúsculas");
});

test("§LOC-7 · aplicar: primer match por ORDEN del archivo gana; capturas por regla; marcador local:<n>", () => {
  const otra = { texto: "retiro", categoria: "gasto.efectivo", lado: "cargo", instituciones: [DEB] };
  const filas = [fila(1, "RETIRO SIN TARJETA SINTETICO", -111100), fila(2, "RETIRO SIN TARJETA SINTETICO", -999), fila(3, "COMERCIO SINTETICO", -5)];
  const r = aplicarReglasLocales(filas, [renta, otra], tax);
  assert.deepEqual(r.capturas, [1, 1]);
  assert.deepEqual(r.porId.get(1), { categoria: "gasto.vivienda", meta: null, regla: motivoLocal(1) });
  assert.equal(r.porId.get(2).categoria, "gasto.efectivo");
  assert.equal(r.porId.get(2).regla, "local:2");
  assert.equal(r.porId.has(3), false);
  // LEAK-SAFE: lo que sale son ids, categorías y marcadores.
  assert.ok(!JSON.stringify([...r.porId.values()]).includes("SINTETICO"));
});

test("§LOC-8 · simular: cuántas captura, a quién se las quita, cuántas por MES — detrás de las existentes", () => {
  const filas = [
    fila(1, "RETIRO SIN TARJETA SINTETICO", -111100, DEB, "2026-01-05"),
    fila(2, "RETIRO SIN TARJETA SINTETICO", -222200, DEB, "2026-01-20"),
    fila(3, "RETIRO SIN TARJETA SINTETICO", -111100, DEB, "2026-02-05"),
    fila(4, "RETIRO SIN TARJETA SINTETICO", -555, DEB, "2026-02-09"),
  ];
  const actuales = new Map([[1, "gasto.efectivo"], [2, "gasto.efectivo"], [3, "sin-categoria"], [4, "gasto.efectivo"]]);
  const s = simularReglaLocal(renta, [], filas, actuales);
  assert.equal(s.capturadas, 3);
  assert.deepEqual(s.roba, { "gasto.efectivo": 2, "sin-categoria": 1 });
  assert.deepEqual(s.porMes, { "2026-01": 2, "2026-02": 1 });
  // Una regla ya existente que casa la fila 1 se la queda: la nueva va DETRÁS.
  const previa = { ...renta, importes_centavos: [111100] };
  assert.equal(simularReglaLocal(renta, [previa], filas, actuales).capturadas, 1);
});

test("§LOC-9 · poner agrega al FINAL sin reordenar; quitar por número; ninguno muta el que recibe", () => {
  const a = ponerReglaLocal(localVacio(), renta);
  const b = ponerReglaLocal(a, { ...renta, texto: "pago transf" });
  assert.deepEqual(b.reglas.map((r) => r.texto), ["sin tarjeta", "pago transf"]);
  assert.equal(a.reglas.length, 1, "poner mutó el original");
  assert.deepEqual(quitarReglaLocal(b, 1).reglas.map((r) => r.texto), ["pago transf"]);
  assert.equal(quitarReglaLocal(b, 9).reglas.length, 2);
  assert.equal(b.version, VERSION_LOCAL);
});

test("§LOC-10 · la PLANTILLA trackeada es válida contra la taxonomía real y es SINTÉTICA", () => {
  const p = JSON.parse(readFileSync(join(ROOT, "docs", "categorizacion-local.ejemplo.json"), "utf8"));
  const v = validarLocal(p, tax);
  assert.ok(v.ok, `la plantilla no valida: ${v.errores.join(", ")}`);
  for (const r of p.reglas) {
    assert.ok(r.instituciones.every((i) => /sintetic/.test(i)), "una carpeta de la plantilla parece real");
    assert.ok(/sintetic/.test(r.texto) || ["sin tarjeta", "pago transf"].includes(r.texto),
      "el texto de una regla de ejemplo es una forma del banco o dice que es sintético — nunca un nombre");
    for (const n of r.importes_centavos || []) assert.match(String(n), /^(\d)\1+00$/, "importe de ejemplo con forma de dígito repetido");
  }
  assert.ok(v.vivienda, "la plantilla trae la regla del total mensual");
  assert.ok(p.vivienda_mensual.instituciones.every((i) => /sintetic/.test(i)));
  assert.match(String(p.vivienda_mensual.total_centavos), /^(\d)\1+00$/, "total de ejemplo con forma de dígito repetido");
  // Las cuatro formas que el capitán tiene que declarar están ahí (renta, mantenimiento, arrendadora, cuenta propia).
  assert.deepEqual(p.reglas.map((r) => r.categoria), ["gasto.vivienda", "gasto.vivienda", "gasto.vivienda", "mecanica.traspaso-propio"]);
});

test("§LOC-11 · el archivo puede llevar la regla del TOTAL MENSUAL; mala, invalida el archivo entero con `vivienda:<motivo>`", () => {
  const viv = declaracionDeVivienda({ total_centavos: 999900, instituciones: [DEB] });
  const ok = validarLocal({ version: 1, reglas: [renta], vivienda_mensual: viv }, tax);
  assert.ok(ok.ok, ok.errores.join(", "));
  assert.deepEqual(ok.vivienda, viv);
  assert.equal(validarLocal({ version: 1, reglas: [] }, tax).vivienda, null, "sin declarar es null, no un objeto vacío");
  const mala = validarLocal({ version: 1, reglas: [renta], vivienda_mensual: { ...viv, tolerancia_centavos: -1 } }, tax);
  assert.equal(mala.ok, false);
  assert.deepEqual(mala.errores, ["vivienda:tolerancia-invalida"]);
  assert.deepEqual([mala.reglas, mala.vivienda], [[], null], "no se categoriza a medias");
  assert.ok(!JSON.stringify(mala).includes("9999"), "un error filtró el total");
});

test("§LOC-12 · una clave de ARCHIVO mal tecleada no apaga en silencio la regla mensual; `_` es comentario", () => {
  const viv = declaracionDeVivienda({ total_centavos: 999900, instituciones: [DEB] });
  assert.deepEqual(validarLocal({ version: 1, reglas: [], vivienda_mensaul: viv }, tax).errores, ["clave-desconocida:vivienda_mensaul"]);
  assert.ok(validarLocal({ version: 1, reglas: [], _nota: "comentario" }, tax).ok);
});

test("§LOC-13 · poner REEMPLAZA (hay una sola regla mensual) y quitar la saca; ninguno muta ni toca las reglas por fila", () => {
  const v1 = declaracionDeVivienda({ total_centavos: 999900, instituciones: [DEB] });
  const v2 = { ...v1, tolerancia_centavos: 0 };
  const a = ponerViviendaLocal(ponerReglaLocal(localVacio(), renta), v1);
  const b = ponerViviendaLocal(a, v2);
  assert.equal(b.vivienda_mensual.tolerancia_centavos, 0);
  assert.equal(a.vivienda_mensual.tolerancia_centavos, v1.tolerancia_centavos, "poner mutó el original");
  assert.deepEqual(b.reglas, [renta]);
  const c = quitarViviendaLocal(b);
  assert.equal("vivienda_mensual" in c, false);
  assert.deepEqual(c.reglas, [renta]);
  assert.ok(validarLocal(c, tax).ok);
});
