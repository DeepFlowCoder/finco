// Tests de proponer. Descripciones INVENTADAS, nunca las reales.
//
// Lo que se falsea acá son las cuatro creencias que hacen que la lista sirva:
//   1. Se rankea por DINERO, no por conteo. Si se cuela el conteo, la lista te manda a
//      escribir reglas para lo que más aparece en vez de para lo que más pesa — medido
//      en este ledger: `transporte` = 111 movimientos y 1.4% del dinero.
//   2. UNA REGLA NUEVA PUEDE ROBAR. `categorizar()` es primer-match-gana: un token corto
//      se lleva transacciones que hoy caen bien en otra categoría y la cobertura global
//      NI SE MUEVE. Es la falla que no se ve en ninguna métrica.
//   3. Un token que aparece UNA vez no es una regla, es un caso.
//   4. Los tokens redundantes se podan: "farmacia" y "farmacia del ahorro" con el mismo
//      alcance son la misma regla escrita dos veces.
// Correr: node --test scripts/lib/proponer.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarDescripcion, tokensCandidatos, proponer, simular, posicionRelativa, esCascara } from "./proponer.mjs";

const R = (descripcion, peso) => ({ descripcion, peso });
const C = (descripcion, categoria) => ({ descripcion, categoria });

test("normalizar baja, saca puntuación y CONSERVA acentos", () => {
  assert.equal(normalizarDescripcion("  CAFÉ-DEL*SUR  #123  "), "café del sur 123");
});

test("tokens: n-gramas, sin puros números, sin cortos", () => {
  const t = tokensCandidatos("TIENDA SUR 4471", { minLen: 4, maxPalabras: 2 });
  assert.ok(t.includes("tienda"));
  assert.ok(t.includes("tienda sur"));
  assert.ok(!t.includes("sur"), "un token de 3 letras es una máquina de falsos positivos");
  assert.ok(!t.includes("4471"), "una referencia numérica matchea una sola transacción");
});

test("ROJO→VERDE: rankea por dinero, no por conteo", () => {
  // "chico" aparece 4 veces por poco dinero; "grande" 2 veces por mucho.
  // Ordenado por conteo ganaría "chico" — y sería el consejo equivocado.
  const residuo = [
    R("tienda chico uno", 10), R("tienda chico dos", 10),
    R("tienda chico tres", 10), R("tienda chico cuatro", 10),
    R("mayorista grande uno", 400), R("mayorista grande dos", 400),
  ];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.equal(propuestas[0].token.includes("grande") || propuestas[0].token.includes("mayorista"), true,
    `encabezó '${propuestas[0].token}': se ordenó por conteo, no por peso`);
  assert.ok(propuestas[0].pct > 60);
});

test("ROJO→VERDE: un candidato que le ROBA a otra categoría queda marcado", () => {
  // "super" captura residuo, pero también matchea transacciones que hoy son despensa.
  // Aplicarla movería transacciones de categoría sin que la cobertura global cambie:
  // la métrica no se entera y el tablero miente distinto.
  const residuo = [R("super norte", 100), R("super poniente", 100)];
  const clasificadas = [
    C("super mercado centro", "gasto.despensa"),
    C("super mercado sur", "gasto.despensa"),
    C("cafe del parque", "gasto.restaurantes"),
  ];
  const { propuestas } = proponer({ residuo, clasificadas, minN: 2 });
  const p = propuestas.find((x) => x.token === "super");
  assert.ok(p, "no propuso el token");
  assert.equal(p.seguro, false, "un token que roba se presentó como seguro");
  assert.deepEqual(p.roba, [{ categoria: "gasto.despensa", n: 2 }]);
});

test("los seguros van PRIMERO aunque pesen menos", () => {
  // Un candidato goloso pero peligroso encabezando la lista se aplica sin leer.
  const residuo = [
    R("super norte", 1000), R("super poniente", 1000),
    R("panaderia luz", 10), R("panaderia sol", 10),
  ];
  const clasificadas = [C("super mercado centro", "gasto.despensa")];
  const { propuestas } = proponer({ residuo, clasificadas, minN: 2 });
  assert.equal(propuestas[0].seguro, true, `encabezó '${propuestas[0].token}', que roba`);
  assert.ok(propuestas[0].token.includes("panaderia"));
});

test("un token que aparece una sola vez no es una regla", () => {
  const residuo = [R("unico irrepetible", 999), R("otro distinto", 1), R("otro diferente", 1)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.ok(!propuestas.some((p) => p.token.includes("unico")));
  assert.ok(propuestas.some((p) => p.token === "otro"));
});

test("poda los redundantes: se queda el más corto con el mismo alcance", () => {
  const residuo = [R("farmacia guadalupe uno", 50), R("farmacia guadalupe dos", 50)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  const tokens = propuestas.map((p) => p.token);
  assert.ok(tokens.includes("farmacia"));
  assert.ok(!tokens.includes("farmacia guadalupe"),
    "propuso dos veces la misma regla, una más larga que la otra");
});

test("los porcentajes son del RESIDUO y esta lib nunca ve un peso", () => {
  const residuo = [R("alfa uno", 250), R("alfa dos", 250), R("beta uno", 500)];
  const { propuestas, pesoResiduo } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.equal(pesoResiduo, 1000);
  assert.equal(propuestas.find((p) => p.token === "alfa").pct, 50);
});

test("residuo vacío no divide por cero", () => {
  const { propuestas, cubiertoPct } = proponer({ residuo: [], clasificadas: [] });
  assert.deepEqual(propuestas, []);
  assert.equal(cubiertoPct, 0);
});

test("simular: probar un token propio antes de escribirlo", () => {
  const residuo = [R("gasolinera ruta", 100), R("gasolinera centro", 100)];
  const clasificadas = [C("gasolinera vieja", "gasto.combustible")];
  const s = simular("GASOLINERA", { residuo, clasificadas });
  assert.equal(s.n, 2);
  assert.equal(s.pct, 100);
  assert.deepEqual(s.roba, [{ categoria: "gasto.combustible", n: 1 }]);
});

// --- Específico vs. seguro -------------------------------------------------
// La primera versión ofrecía "de cv" y "coah" marcados como SEGUROS. Lo eran: no
// chocaban con nada ya clasificado. Pero no eran buenas reglas — y confundir las dos
// cosas bajo una palabra fue un defecto de diseño, no un detalle de presentación.

test("ROJO→VERDE: un token que aparece TARDE no es específico (es la ciudad)", () => {
  // Descriptores con forma real: comercio primero, avenida y ciudad al final.
  const residuo = [
    R("petro7 estacion garza sada monterrey", 100),
    R("panaderia luz garza sada monterrey", 100),
    R("taller uno garza sada monterrey", 100),
  ];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  const garza = propuestas.find((p) => p.token === "garza");
  assert.ok(garza, "no propuso el token de la avenida");
  assert.equal(garza.seguro, true, "no roba: eso sigue siendo cierto");
  assert.equal(garza.especifico, false, "se presentó como buena regla una avenida");
  assert.equal(garza.fracInicio, 0, "la avenida nunca encabeza el descriptor");
  assert.equal(garza.bueno, false);
});

test("una forma legal nunca es específica, aunque salga primero", () => {
  const residuo = [R("sa de cv comercio uno", 10), R("sa de cv comercio dos", 10)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  const p = propuestas.find((x) => x.token === "sa de" || x.token === "de cv" || x.token === "sa de cv");
  if (p) assert.equal(p.especifico, false, `"${p.token}" pasó como regla específica`);
});

test("las BUENAS encabezan aunque una ubicación pese más", () => {
  // La ubicación pesa 50x y aparece en las cuatro, pero NUNCA encabeza. El comercio
  // pesa poco y encabeza siempre. Si el orden se decidiera sólo por peso, arriba
  // quedaría una avenida — y se aplicaría sin leer.
  const residuo = [
    R("petro7 sur garza sada monterrey", 10),
    R("petro7 norte garza sada monterrey", 10),
    R("alfa uno garza sada monterrey", 500),
    R("beta dos garza sada monterrey", 500),
  ];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.equal(propuestas[0].bueno, true, `encabezó "${propuestas[0].token}", que no es una buena regla`);
  assert.ok(propuestas[0].token.includes("petro7"));
});

test("la cobertura prometida cuenta sólo las BUENAS", () => {
  // Prometer cobertura con tokens de ciudad sería prometer un trabajo que no vas a hacer.
  const residuo = [
    R("petro7 uno garza sada monterrey", 10),
    R("petro7 dos garza sada monterrey", 10),
    R("otro a garza sada monterrey", 980),
  ];
  const { cubiertoPct } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.ok(cubiertoPct < 50, `prometió ${cubiertoPct.toFixed(1)}% contando la avenida como regla`);
});

test("posicionRelativa: 0 la primera palabra, 1 la última", () => {
  assert.equal(posicionRelativa("alfa beta gama", "alfa"), 0);
  assert.equal(posicionRelativa("alfa beta gama", "gama"), 1);
  assert.equal(posicionRelativa("unica", "unica"), 0);
  assert.equal(posicionRelativa("alfa beta", "zzz"), null);
});

// --- P2: los tres arreglos previos a la sesión de grupos (2026-10-06) -------------------------
// Medidos sobre una copia del ledger del capitán; acá con descripciones INVENTADAS.

test("§P2-1 · una variante OCR de SPEI no es una palabra nueva: ningún token la lleva", () => {
  const residuo = [
    R("PAGO TRANSFERENCIA SPEl CENTINELA", 100), R("PAGO TRANSFERENCIA SPE| CENTINELA", 100),
    R("PAGO TRANSFERENCIA SPEI CENTINELA", 100),
  ];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.ok(propuestas.length > 0);
  assert.ok(!propuestas.some((p) => /\bspel\b|\bspe\b/.test(p.token)), `propuso ${propuestas.map((p) => p.token)}`);
  assert.ok(propuestas.some((p) => p.token === "centinela" && p.n === 3), "las tres son la misma contraparte");
});

test("§P2-2 · el `de <mes>` de amex se quita: el comercio ENCABEZA y el prefijo no sale propuesto como regla", () => {
  const residuo = [R("de marzo ZORVEX MONTERREY", 100), R("de abril ZORVEX NORTE", 100), R("de mayo ZORVEX SUR", 100)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  const z = propuestas.find((p) => p.token === "zorvex");
  assert.equal(z.fracInicio, 1);
  assert.equal(z.bueno, true, "con el prefijo delante el comercio salía como «probablemente ubicación»");
  assert.ok(!propuestas.some((p) => /marzo|abril|mayo/.test(p.token)), "el resto de una fecha salió propuesto como regla");
});

test("§P2-3 · la CÁSCARA de una transferencia (sólo formato del banco) no es una regla, por mucho que pese", () => {
  const residuo = [R("PAGO TRANSFERENCIA SPEI HORA 10 11 12", 1000), R("PAGO TRANSFERENCIA SPEl HORA 09 08 07", 1000), R("ZORVEX UNO", 1), R("ZORVEX DOS", 1)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.ok(propuestas.every((p) => !esCascara(p.token)), `propuso la cáscara: ${propuestas.filter((p) => esCascara(p.token)).map((p) => p.token)}`);
  assert.ok(!propuestas.some((p) => p.token.includes("transferencia")));
  assert.ok(propuestas.some((p) => p.token === "zorvex"));
  assert.equal(esCascara("pago transferencia spei"), true);
  assert.equal(esCascara("sa de cv"), true);
  assert.equal(esCascara("pago zorvex"), false);
});

test("§P2-5 · la pasarela de pago es cáscara: no se propone como regla, y el comercio detrás sí", () => {
  const residuo = [R("PAYPAL *ZORVEX UNO", 1000), R("PAYPAL *ZORVEX DOS", 1000), R("PAYPAL *QUIMBA UNO", 900)];
  const { propuestas } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.ok(propuestas.every((p) => !esCascara(p.token)), "propuso la cáscara");
  assert.ok(!propuestas.some((p) => p.token === "paypal"), "la pasarela no se propone");
  assert.ok(propuestas.some((p) => p.token === "zorvex"));
  assert.equal(esCascara("paypal"), true);
  assert.equal(esCascara("mercadopago"), true);
  assert.equal(esCascara("paypal zorvex"), false, "la pasarela con el comercio detrás NO es cáscara");
});

test("§P2-4 · la cobertura prometida es la UNIÓN de lo que capturan las buenas: dos tokens sobre las mismas filas no cuentan dos veces", () => {
  // `zorvex` y `quimba` encabezan la mitad de sus apariciones (las dos son buenas) y capturan LAS
  // MISMAS dos filas. Sumadas prometían el 100%; la unión es la mitad del residuo.
  const residuo = [R("ZORVEX QUIMBA UNO", 100), R("QUIMBA ZORVEX DOS", 100), R("LUNARIA", 200)];
  const { propuestas, cubiertoPct } = proponer({ residuo, clasificadas: [], minN: 2 });
  assert.deepEqual(propuestas.filter((p) => p.bueno).map((p) => p.token).sort(), ["quimba", "zorvex"]);
  assert.equal(cubiertoPct, 50);
});
