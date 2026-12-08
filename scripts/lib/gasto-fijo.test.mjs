// gasto-fijo.test — los sabotajes de SPEC-FINANZAS§2 (enmienda 2026-09-06).
//
// LA PREGUNTA QUE ESTOS TESTS PROTEGEN: si alguien registra su plan personal de retiro por el
// mismo carril que la manutención de un dependiente, ¿su ahorro desaparece del patrimonio?
// La respuesta tiene que ser NO, y tiene que seguir siendo NO cuando el campo no se declaró.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLASES_GASTO, CAMPOS_GASTO_FIJO, CAMPOS_EVENTO,
  validarGastoFijo, claseDeGastoFijo, efectoDeGastoFijo, notasDeGastosFijos,
} from "./gasto-fijo.mjs";
import { CLASES_FLUJO, campoDeBandera, banderaDeCampo } from "./perfil-laboral.mjs";

const CUENTAS = { cuentas: ["ahorro-inventado"] };

test("§2 · el vocabulario del gasto son EXACTAMENTE dos clases, y no se mezcla con el del ingreso", () => {
  assert.deepEqual([...CLASES_GASTO].sort(), ["gasto-real", "transferencia-interna"]);
  // La unión de dos vocabularios cerrados es un vocabulario abierto: `gasto-real` no puede ser
  // una prestación, y `entrada-real`/`reduce-vida`/`latente` no pueden ser un gasto fijo.
  assert.ok(!CLASES_FLUJO.has("gasto-real"), "una prestación no puede ser un gasto real");
  for (const c of ["entrada-real", "reduce-vida", "latente"]) {
    assert.ok(!CLASES_GASTO.has(c), `${c} describe una prestación del empleo, no un gasto fijo`);
  }
  // El valor COMPARTIDO es el que significa lo mismo en las dos: dinero que no se consume.
  assert.ok(CLASES_GASTO.has("transferencia-interna") && CLASES_FLUJO.has("transferencia-interna"));
});

test("§2 SABOTAJE · un gasto fijo que ACUMULA sin decir a dónde se RECHAZA", () => {
  // Acumular en ningún lado es el borrado silencioso con otro nombre: el dinero sale de la caja
  // y no aparece en ninguna cuenta.
  const v = validarGastoFijo({ clase_flujo: "transferencia-interna", cuenta_destino: null }, CUENTAS);
  assert.deepEqual(v.errores, ["cuenta-destino-requerida"]);
});

test("§2 SABOTAJE · acumular en una cuenta INVENTADA se rechaza (activo paralelo)", () => {
  const v = validarGastoFijo({ clase_flujo: "transferencia-interna", cuenta_destino: "cuenta-que-no-existe" }, CUENTAS);
  assert.deepEqual(v.errores, ["cuenta-destino-inexistente"]);
});

test("§2 SABOTAJE · un destino bajo `gasto-real` se rechaza (nadie lo leería)", () => {
  const v = validarGastoFijo({ clase_flujo: "gasto-real", cuenta_destino: "ahorro-inventado" }, CUENTAS);
  assert.deepEqual(v.errores, ["cuenta-destino-sin-transferencia"]);
  // Y sin clase declarada, el destino tampoco pasa: se nombra el campo que falta, no el que sobra.
  assert.deepEqual(validarGastoFijo({ cuenta_destino: "ahorro-inventado" }, CUENTAS).errores, ["cuenta-destino-sin-clase"]);
});

test("§2 · una clase fuera del vocabulario se rechaza, y no se juzga nada más con ella", () => {
  const v = validarGastoFijo({ clase_flujo: "entrada-real", cuenta_destino: "ahorro-inventado" }, CUENTAS);
  assert.deepEqual(v.errores, ["clase-gasto-invalida"], "una clase rota no puede arrastrar errores derivados");
});

test("§2 · el plan de retiro y la manutención pasan, cada uno con su forma", () => {
  assert.ok(validarGastoFijo({ clase_flujo: "transferencia-interna", cuenta_destino: "ahorro-inventado" }, CUENTAS).ok);
  assert.ok(validarGastoFijo({ clase_flujo: "gasto-real" }, CUENTAS).ok);
  // La clase NO es obligatoria en el modelo: las filas anteriores a la migración 0020 no la
  // tienen, y exigirla acá las volvería inescribibles.
  assert.ok(validarGastoFijo({ monto: 100 }, CUENTAS).ok);
});

test("§2 SABOTAJE · una fila SIN clase NUNCA se lee como `gasto-real` (jamás un default)", () => {
  // Éste es el test central. Un default acá afirmaría "este dinero se consume" sobre una fila
  // que no lo dijo — y aplicado a un plan de retiro, borra el ahorro de alguien.
  const c = claseDeGastoFijo({ etiqueta: "renta", monto_centavos: 100 });
  assert.equal(c.ok, false);
  assert.equal(c.motivo, "clase-no-declarada");
  assert.equal(c.clase, undefined, "no se devuelve una clase que la fila no declaró");
  assert.equal(c.consume, undefined, "tampoco se decide si consume");
});

test("§2 · una transferencia sin destino tampoco se da por buena al LEER", () => {
  // El guard se evalúa al escribir, pero una fila vieja o tocada a mano puede llegar así.
  const c = claseDeGastoFijo({ etiqueta: "ppr", clase_flujo: "transferencia-interna" });
  assert.deepEqual([c.ok, c.motivo], [false, "cuenta-destino-ausente"]);
});

test("§2 · el EFECTO se dice siempre, y dice que el ahorro NO se consume", () => {
  const ppr = efectoDeGastoFijo({ etiqueta: "ppr", clase_flujo: "transferencia-interna", cuenta_destino: "ahorro-inventado" });
  assert.equal(ppr.consume, false);
  assert.equal(ppr.compromete, true, "sale de la cuenta igual: la caja del mes lo siente");
  assert.match(ppr.nota, /NO se consume/);
  assert.match(ppr.nota, /ahorro-inventado/, "la nota dice A DÓNDE va, o el destino sería invisible");

  const manutencion = efectoDeGastoFijo({ etiqueta: "manutencion", clase_flujo: "gasto-real" });
  assert.equal(manutencion.consume, true);
  assert.match(manutencion.nota, /se consume/);

  // Y la negativa TAMBIÉN se imprime: un hueco que nadie imprime es un hueco que nadie cierra.
  const sinClase = efectoDeGastoFijo({ etiqueta: "renta" });
  assert.equal(sinClase.consume, null);
  assert.match(sinClase.nota, /NO declara si el dinero se consume o se ahorra/);
  assert.match(sinClase.nota, /--clase-flujo/, "la nota nombra la tecla que cierra el hueco");
});

test("§2 · toda fila trae su nota: ninguna se calla", () => {
  const notas = notasDeGastosFijos([
    { etiqueta: "a", clase_flujo: "gasto-real" },
    { etiqueta: "b" },
    { etiqueta: "c", clase_flujo: "transferencia-interna", cuenta_destino: "ahorro-inventado" },
  ]);
  assert.equal(notas.length, 3);
  for (const n of notas) assert.match(n, /^gasto fijo /);
});

test("FUGA §2 · nada de lo que sale de este módulo lleva un monto", () => {
  const INVENTADO = 5555555;
  const filas = [
    { etiqueta: "ppr", monto_centavos: INVENTADO, clase_flujo: "transferencia-interna", cuenta_destino: "ahorro-inventado" },
    { etiqueta: "renta", monto_centavos: INVENTADO },
  ];
  const salida = [
    ...notasDeGastosFijos(filas),
    JSON.stringify(filas.map(efectoDeGastoFijo)),
    JSON.stringify(validarGastoFijo({ monto: INVENTADO, clase_flujo: "gasto-real" }, CUENTAS)),
    JSON.stringify(filas.map(claseDeGastoFijo)),
  ].join("\n");
  assert.ok(!salida.includes(String(INVENTADO)), "un monto se escapó por una salida leak-safe");
  assert.ok(!salida.includes("55555"), "un monto se escapó, aunque fuera recortado");
});

test("§2 · bandera↔campo va y vuelve para las DOS tablas nuevas (o el slot se corrompe)", () => {
  // Un slot no puede llevar guiones: si `--cuenta-destino` llegara sin traducir, `campoDeSlot`
  // leería el campo `destino`, lo guardaría SIN validador y nadie lo volvería a leer.
  for (const tabla of [CAMPOS_GASTO_FIJO, CAMPOS_EVENTO]) {
    for (const [campo, def] of Object.entries(tabla)) {
      assert.equal(banderaDeCampo(campo), def.bandera, `${campo} no emite su bandera`);
      assert.equal(campoDeBandera(def.bandera), campo, `--${def.bandera} no vuelve a ${campo}`);
      assert.ok(/^[a-z0-9_]+$/.test(campo), `${campo}: un slot no admite guiones`);
    }
  }
});
