// Tests de onboarding-proyeccion — SPEC-onboarding§proyeccion-derivada. Valores SINTÉTICOS.
// Correr: node --test scripts/lib/onboarding-proyeccion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSlotEntidad, proyectarEntidades, SLOTS_DEPRECADOS } from "./onboarding-proyeccion.mjs";

test("parseSlotEntidad: `entidad[etiqueta].campo` → partes; escalar → null", () => {
  assert.deepEqual(parseSlotEntidad("tarjeta[oro].saldo"), { entidad: "tarjeta", etiqueta: "oro", campo: "saldo" });
  assert.deepEqual(parseSlotEntidad("meta[fondo_em].deadline"), { entidad: "meta", etiqueta: "fondo_em", campo: "deadline" });
  assert.equal(parseSlotEntidad("ingreso.fijo"), null);
  assert.equal(parseSlotEntidad("perfil.dependientes"), null);
});

test("proyectarEntidades: agrupa por etiqueta y TIPA los montos a centavos", () => {
  const proy = proyectarEntidades({
    "tarjeta[oro].saldo": "15000.00", "tarjeta[oro].limite": "50000.00", "tarjeta[oro].corte": "5",
    "tarjeta[azul].saldo": "3000.00",
  });
  assert.equal(proy.tarjetas.length, 2);
  const oro = proy.tarjetas.find((t) => t.etiqueta === "oro");
  assert.equal(oro.saldo_centavos, 1500000);
  assert.equal(oro.corte, 5);
});

test("proyectarEntidades: cuenta / gasto_fijo / evento desde sus slots", () => {
  const proy = proyectarEntidades({
    "cuenta[bbva].institucion": "BBVA-sint",
    "gasto_fijo[renta].monto": "12000.00",
    "evento[boda].descripcion": "boda", "evento[boda].deadline": "2027-05-01",
  });
  assert.equal(proy.cuentas.length, 1);
  assert.equal(proy.cuentas[0].institucion, "BBVA-sint");
  assert.equal(proy.gastosFijos[0].monto_centavos, 1200000);
  assert.equal(proy.eventos[0].deadline, "2027-05-01");
});

test("proyectarEntidades: slots deprecados (tarjeta.* v1) se IGNORAN con conteo", () => {
  const proy = proyectarEntidades({
    "tarjeta.saldo": "x", "tarjeta.corte": "5", // v1 escalares → deprecados
    "tarjeta[oro].saldo": "1000.00", // v2 keyed → proyecta
  });
  assert.equal(proy.deprecadosIgnorados, 2);
  assert.equal(proy.tarjetas.length, 1);
});

test("RB1 · los 19 slots v1 (7 tarjeta.* + 12 forma-entidad) → deprecados=19, no_mapeados=0", () => {
  const v1 = {
    "tarjeta.saldo": "a", "tarjeta.limite": "b", "tarjeta.tasa": "c", "tarjeta.corte": "d",
    "tarjeta.pago": "e", "tarjeta.msi": "f", "tarjeta.titular": "g",
    "participante[]": "h", "participante.laboral": "i", "perfil.bancos[]": "j", "prestamo[]": "k",
    "estrategia.orden": "l", "gasto.fijo[]": "m", "presupuesto[]": "n", "gasto.recuperable[]": "o",
    "seguro[]": "p", "perfil.prestaciones[]": "q", "meta[]": "r", "proyecto[]": "s",
  };
  const proy = proyectarEntidades(v1);
  assert.equal(proy.deprecados.length, 19, `deprecados: ${JSON.stringify(proy.deprecados)}`);
  assert.equal(proy.noMapeados.length, 0, `no_mapeados debería ser 0: ${JSON.stringify(proy.noMapeados)}`);
});

test("RB2 · un slot genuinamente desconocido SIGUE dando no_mapeados (no se afloja la alarma)", () => {
  const proy = proyectarEntidades({ "participante[]": "x", "inventado.xyz": "y" });
  assert.equal(proy.deprecados.length, 1); // participante[] deprecado
  assert.deepEqual(proy.noMapeados, ["inventado.xyz"]); // desconocido sigue siendo ALARMA
});

test("SLOTS_DEPRECADOS contiene los 7 escalares tarjeta.* + los 12 forma-entidad v1 + los 3 del ingreso (22)", () => {
  assert.equal(SLOTS_DEPRECADOS.size, 22);
  for (const s of ["tarjeta.saldo", "participante[]", "meta[]", "proyecto[]", "estrategia.orden"]) assert.ok(SLOTS_DEPRECADOS.has(s));
  // SPEC-PL§E1 — el ingreso del hogar dejó de ser tres escalares del perfil: es la entidad
  // `ingreso`, keyed por participante. Dos lugares diciendo "cuánto entra" es doble conteo
  // en espera.
  for (const s of ["ingreso.fijo", "ingreso.variable", "ingreso.variable.cadencia"]) assert.ok(SLOTS_DEPRECADOS.has(s));
});

test("identidad: dos etiquetas que difieren SÓLO en mayúsculas NO son dos entidades — se fusionan (regresión Terreno/terreno)", () => {
  // El defecto de 2026-09-21: 'Terreno' y 'terreno' eran DOS eventos. Con el cotejo normalizado,
  // campos DISJUNTOS de las dos etiquetas son UNA entidad, no dos.
  const proy = proyectarEntidades({
    "evento[Terreno].descripcion": "compre terreno",
    "evento[terreno].deadline": "2030-01",
  });
  assert.equal(proy.eventos.length, 1, `eventos: ${JSON.stringify(proy.eventos)}`);
  assert.equal(proy.eventos[0].descripcion, "compre terreno");
  assert.equal(proy.eventos[0].deadline, "2030-01");
  assert.deepEqual(proy.conflictos, []);
});

test("identidad: mayúsculas distintas en el MISMO campo con valores DISTINTOS NO se resuelve a ojo — queda separado y NOMBRADO", () => {
  // Dos deadlines distintos para la misma etiqueta normalizada = colisión. Acá NO se adivina
  // cuál gana: las dos entidades se conservan y la colisión viaja en `conflictos` para el capitán.
  const proy = proyectarEntidades({
    "evento[Terreno].deadline": "2030-01",
    "evento[terreno].deadline": "2035-06",
  });
  assert.equal(proy.eventos.length, 2, "la colisión NO fusiona: se conservan las dos");
  assert.deepEqual(proy.conflictos, [
    { entidad: "evento", etiqueta: "terreno", campo: "deadline", etiquetas: ["Terreno", "terreno"] },
  ]);
});

test("identidad: espacios sobrantes tampoco separan entidades", () => {
  const proy = proyectarEntidades({
    "gasto_fijo[renta].monto": "12000.00",
    "gasto_fijo[  Renta ].monto": "12000.00", // mismo valor, distinta ortografía de espacios
  });
  assert.equal(proy.gastosFijos.length, 1);
  assert.deepEqual(proy.conflictos, []);
});

test("proyectarEntidades: perfil escalar mapea a columnas", () => {
  const proy = proyectarEntidades({ "perfil.dependientes": "2", "caja_chica.monto": "3000.00" });
  assert.equal(proy.perfil.dependientes, "2");
  assert.equal(proy.perfil.caja_chica, "3000.00");
});

test("SPEC-PL§E1 · el slot viejo del ingreso NO llena el perfil: cae en `deprecados` (con conteo), no en noMapeados", () => {
  const proy = proyectarEntidades({ "ingreso.fijo": "50000.00", "perfil.dependientes": "2" });
  assert.equal(proy.perfil.ingreso_fijo, undefined, "el slot retirado NO escribe la columna vieja");
  assert.ok(proy.deprecados.includes("ingreso.fijo"), `deprecados: ${JSON.stringify(proy.deprecados)}`);
  assert.ok(!proy.noMapeados.includes("ingreso.fijo"), "es un retiro esperado, no una ALARMA");
  assert.equal(proy.perfil.dependientes, "2", "el resto del perfil sigue entrando");
});
