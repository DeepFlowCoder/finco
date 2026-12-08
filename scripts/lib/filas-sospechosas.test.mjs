// Tests de la acusación por cadena de saldo corrido — §DL. Fixtures SINTÉTICAS.
//   node --test scripts/lib/filas-sospechosas.test.mjs
//
// Toda cifra de este archivo es INVENTADA acá, redonda y en centavos. Ningún dato viene de un
// estado real, ni recortado.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acusarPorCadena, parseRef, compararRefs, lineasDeAcusacion, CONVENCIONES_CON_CADENA } from "./filas-sospechosas.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const DEB = PERFILES["santander-débito"];

/** Una cuenta que cierra: saldo 10000 → +5000 → −1200 → −2300 → +500. */
const SANA = [
  { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
  { ref: "p2:3", monto_centavos: -120000, saldo_centavos: 1380000 },
  { ref: "p2:4", monto_centavos: -230000, saldo_centavos: 1150000 },
  { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
];
// El BLOQUE del documento, que es lo que cierra los dos extremos de la cadena.
const EXTREMOS = { totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 } };

test("§DL-1 — una cadena que cierra NO acusa a nadie, y los dos extremos cierran", () => {
  const a = acusarPorCadena(SANA, { convencion: "activo", ...EXTREMOS });
  assert.equal(a.puede, true);
  assert.deepEqual(a.acusadas, []);
  assert.deepEqual(a.mudas, []);
  assert.equal(a.pasos.rotos, 0);
  assert.equal(a.pasos.n, 5, "3 pasos internos + los 2 de los extremos");
  assert.deepEqual(a.extremos, { arriba: "cierra", abajo: "cierra" });
});

test("§DL-2 — LA CLASE PELIGROSA: un MONTO mal leído, con el saldo intacto, queda acusado al renglón", () => {
  // La fila está entera —fecha, descripción, saldo— y sólo su monto es falso: cero huecos.
  // Es el defecto que no se ve, y la cadena es lo único que lo ve.
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: -280000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.acusadas, [{ ref: "p2:4", motivo: "monto-sospechoso" }]);
  assert.equal(a.pasos.rotos, 1, "UN solo paso roto: el que entra a la fila");
});

test("§DL-3 — DOS pasos rotos consecutivos acusan el SALDO, no el monto (nodo, no arista)", () => {
  // Si lo mal leído fuera el saldo de la fila, su monto estaría BIEN y mandarlo a un segundo
  // lector devolvería "los dos coinciden" mientras el mes sigue sin cuadrar. Son cosas
  // distintas y llevan nombres distintos.
  const filas = SANA.map((f) => (f.ref === "p2:3" ? { ...f, saldo_centavos: 1390000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.acusadas, [{ ref: "p2:3", motivo: "saldo-sospechoso" }]);
  assert.equal(a.pasos.rotos, 2);
  // Y el VECINO DE ABAJO queda LIMPIO: su paso entrante ya tiene dueño. Sin este descuento se
  // llevaba un `monto-sospechoso` ajeno, y el segundo lector volvería confirmando que su monto
  // está bien —porque lo está— mientras el mes sigue sin cuadrar.
  assert.ok(!a.acusadas.some((x) => x.ref === "p2:4"), "el vecino de un saldo malo no se acusa");
});

test("§DL-4 — una fila SIN saldo corrido es MUDA, jamás sospechosa", () => {
  // Es la corrección que el reporte del 2026-09-08 le hizo al del 2026-09-07: contarla como
  // daño dejaba un mes "no explicado del todo" y mandaba a buscar un defecto que no existía.
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, saldo_centavos: null } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.mudas, [{ ref: "p2:4", motivo: "sin-saldo-corrido" }]);
  assert.deepEqual(a.acusadas, [], "MUDA no es ACUSADA");
  assert.equal(a.pasos.n, 3, "la cadena se CORTA en la muda: no se la salta encadenando vecinos");
});

test("§DL-5 — una fila PERDIDA en el tramo explica el paso roto, y NO acusa a la inocente que sigue", () => {
  // Las dos clases de defecto no se confunden: acusar el monto de la fila siguiente mandaría a
  // corregir un número que está bien.
  const filas = [
    SANA[0],
    { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
  ];
  const a = acusarPorCadena(filas, {
    convencion: "activo", totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 },
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
  });
  assert.deepEqual(a.acusadas, []);
  assert.equal(a.huecos.length, 1);
  assert.deepEqual(a.huecos[0], { entre: ["p2:2", "p2:5"], refs: ["p2:4"] });
});

test("§DL-6 — el extremo de ARRIBA lo cierra el bloque: sin él, la primera fila es un punto ciego DECLARADO", () => {
  const rota = [{ ...SANA[0], monto_centavos: 999999 }, ...SANA.slice(1)];
  const con = acusarPorCadena(rota, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(con.acusadas, [{ ref: "p2:2", motivo: "monto-sospechoso" }], "el saldo_inicial la alcanza");
  const sin = acusarPorCadena(rota, { convencion: "activo" });
  assert.deepEqual(sin.acusadas, [], "sin saldo_inicial NO se la puede acusar…");
  assert.equal(sin.extremos.arriba, "abierto-sin-saldo-inicial", "…y el punto ciego se DICE, no se calla");
});

test("§DL-7 — sin convención se NIEGA, y una tarjeta NO tiene cadena que auditar", () => {
  // Ninguna tarjeta de este repo imprime saldo por movimiento (amex, bbva, santander-crédito).
  // Decirlo por su nombre es el resultado correcto, no una carencia a rodear.
  assert.equal(acusarPorCadena(SANA, {}).motivo, "convencion-ausente");
  assert.equal(acusarPorCadena(SANA, { convencion: "deuda" }).motivo, "convencion-sin-cadena-de-saldo");
  assert.deepEqual([...CONVENCIONES_CON_CADENA], ["activo"], "lista CERRADA: se ensancha con evidencia, no de memoria");
});

test("§DL-8 — menos de dos filas con saldo: `cadena-insuficiente`, NO 'no hay sospechosas'", () => {
  const a = acusarPorCadena([SANA[0]], { convencion: "activo" });
  assert.equal(a.puede, false);
  assert.equal(a.motivo, "cadena-insuficiente");
  assert.deepEqual(a.acusadas, [], "y no se devuelve una lista vacía como si se hubiera mirado");
});

test("§DL-9 — refs: orden de DOCUMENTO, no lexicográfico (p2:10 va DESPUÉS de p2:9)", () => {
  assert.deepEqual(parseRef("p12:34"), { pagina: 12, fila: 34 });
  assert.equal(parseRef("nada"), null);
  assert.ok(compararRefs("p2:9", "p2:10") < 0, "9 antes que 10");
  assert.ok(compararRefs("p10:1", "p9:99") > 0, "la página manda");
});

test("§DL-10 — la salida es LEAK-SAFE: refs, motivos y conteos; ni un monto", () => {
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: -280000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  const texto = lineasDeAcusacion(a).join("\n");
  // los montos de la fixture, en todas las formas en que podrían escaparse
  for (const cifra of ["280000", "230000", "2800", "2300", "1150000", "11500"]) {
    assert.ok(!texto.includes(cifra), `se filtró ${cifra}: ${texto}`);
  }
  assert.match(texto, /ACUSADA p2:4 \[monto-sospechoso\]/);
});

test("§DL-11 — sobre el documento REAL del carril: el bueno no acusa, el mal leído acusa UNA fila", () => {
  const corre = (fixture) => {
    const pgs = parsePaginas(leer(fixture));
    const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: DEB });
    const t = extraerTotales(pgs, DEB);
    return {
      cuadre: verificarContraTotales(r.filas, t, 0),
      acusacion: acusarPorCadena(r.filas, { convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales: t }),
    };
  };
  const bueno = corre("estado-santander-debito-sintetico.xhtml");
  assert.equal(bueno.cuadre.direccion, "cuadra");
  assert.deepEqual(bueno.acusacion.acusadas, [], "control: un documento sano no acusa a nadie");

  const malo = corre("estado-santander-debito-mal-leido.xhtml");
  assert.equal(malo.cuadre.direccion, "falta", "el mes NO cuadra…");
  assert.equal(malo.acusacion.acusadas.length, 1, "…y la cadena dice EXACTAMENTE cuál fila lo explica");
  assert.equal(malo.acusacion.acusadas[0].motivo, "monto-sospechoso");
  assert.equal(malo.acusacion.mudas.length, 0, "cero huecos: por eso este defecto no se ve solo");
});

// ─── §DL-b — LO QUE LA CADENA IMPLICA (la materia prima del TERCER LECTOR) ──────────────────

test("§DLb-1 — la cadena no sólo acusa: IMPLICA el importe, y lo dice CORROBORADO", () => {
  // El número ya se calculaba (es con lo que se acusa) y se tiraba. Ahora viaja.
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: -280000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.implicaciones, [{ ref: "p2:4", centavos: -230000, fundamento: "corroborado" }]);
  // y `acusadas` conserva su forma EXACTA: acusar y proponer siguen siendo dos actos.
  assert.deepEqual(a.acusadas, [{ ref: "p2:4", motivo: "monto-sospechoso" }]);
});

test("§DLb-2 — un SALDO acusado no implica nada: pedirle el monto a la cifra sospechosa es circular", () => {
  const filas = SANA.map((f) => (f.ref === "p2:3" ? { ...f, saldo_centavos: 1390000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.implicaciones, [{ ref: "p2:3", centavos: null, fundamento: "el-saldo-es-lo-acusado" }]);
});

test("§DLb-3 — sin el paso de ABAJO el saldo de la fila no está sostenido: se APARTA", () => {
  // La última fila con saldo, y el bloque sin `saldo_cierre`: la cadena la acusa (su paso
  // entrante está roto) pero su propio saldo se apoya en ese único paso, que es el roto. Ahí es
  // donde propondría basura con cara de autoridad.
  const filas = SANA.map((f) => (f.ref === "p2:5" ? { ...f, monto_centavos: 60000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: null } });
  assert.deepEqual(a.acusadas, [{ ref: "p2:5", motivo: "monto-sospechoso" }]);
  assert.deepEqual(a.implicaciones, [{ ref: "p2:5", centavos: null, fundamento: "saldo-de-la-fila-sin-corroborar" }]);
});

test("§DLb-4 — sin el paso de ARRIBA el saldo previo no está sostenido: se APARTA", () => {
  // La PRIMERA fila con saldo, sin `saldo_anterior` en el bloque, y su vecina de abajo rota: la
  // resta se haría desde un saldo que nadie corrobora.
  const filas = SANA.map((f) => (f.ref === "p2:3" ? { ...f, monto_centavos: -130000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", totales: { verificable: true, saldo_anterior: null, saldo_cierre: 1200000 } });
  assert.deepEqual(a.acusadas, [{ ref: "p2:3", motivo: "monto-sospechoso" }]);
  assert.deepEqual(a.implicaciones, [{ ref: "p2:3", centavos: null, fundamento: "saldo-previo-sin-corroborar" }]);
});

test("§DLb-5 — un salto de saldo CERO no es un importe: es 'acá no hubo movimiento'", () => {
  // Proponerlo no sería corregir un número, sería neutralizar una fila.
  const filas = [
    { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
    { ref: "p2:3", monto_centavos: -120000, saldo_centavos: 1500000 },
    { ref: "p2:4", monto_centavos: -230000, saldo_centavos: 1270000 },
  ];
  const a = acusarPorCadena(filas, { convencion: "activo", totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1270000 } });
  assert.deepEqual(a.implicaciones, [{ ref: "p2:3", centavos: null, fundamento: "implicado-cero" }]);
});

test("§DLb-6 — si el salto va en el sentido CONTRARIO, la afirmación es otra: la COLUMNA", () => {
  // "Este importe se leyó mal" y "esta fila está en la otra columna" no son lo mismo, y la
  // segunda se prueba con la POSICIÓN del importe, que esta cadena no mira. Misma frontera que
  // el rechazo `importe-con-signo` de `--corregir`.
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, saldo_centavos: 1610000 } : { ...f }));
  // 1380000 → 1610000 implica +230000, y la fila trae −230000: cambia de columna.
  filas[3] = { ref: "p2:5", monto_centavos: -410000, saldo_centavos: 1200000 };
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(a.acusadas, [{ ref: "p2:4", motivo: "monto-sospechoso" }]);
  assert.deepEqual(a.implicaciones, [{ ref: "p2:4", centavos: null, fundamento: "implicado-cambia-de-columna" }]);
});

test("§DLb-7 — `implicaciones` sólo trae el número cuando se puede usar; el TEXTO nunca lo trae", () => {
  const filas = SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: -280000 } : f));
  const a = acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS });
  for (const im of a.implicaciones) {
    assert.equal(im.fundamento === "corroborado", Number.isFinite(im.centavos),
      "un importe que nadie va a poder usar no se emite");
  }
  const texto = lineasDeAcusacion(a).join("\n");
  for (const cifra of ["230000", "2300", "-2300"]) assert.ok(!texto.includes(cifra), `se filtró ${cifra}`);
});

test("§DL-12 — extraerMovimientos entrega el LOCALIZADOR de cada fila (ref + banda)", () => {
  // Sin él, la única forma de emparejar dos lecturas sería por el TEXTO de la fila — y el texto
  // es justo lo que puede haberse leído mal.
  const pgs = parsePaginas(leer("estado-santander-debito-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: DEB });
  for (const f of r.filas) {
    assert.match(f.ref, /^p\d+:\d+$/);
    assert.equal(typeof f.pagina, "number");
    assert.ok(Number.isFinite(f.y0) && Number.isFinite(f.y1) && f.y0 <= f.y1, `banda usable en ${f.ref}`);
  }
  assert.deepEqual(r.filas.map((f) => f.ref), ["p2:2", "p2:3", "p2:4", "p2:5"]);
});

// ─── §DL-R — LA FILA PERDIDA COMO NODO DE LA CADENA ──────────────────────────────────────────
// Lo que sigue prueba la CADENA. Lo que se hace con lo que ella implica —unirlo con la mitad de
// fila que sí se leyó— vive en `fila-reconstruida.test.mjs`, que es otro acto y otro archivo.

/** La misma cuenta SANA, pero la tercera fila se perdió: sólo sobrevivió su saldo corrido. */
const PERDIDA = { ref: "p2:4", saldo_centavos: 1150000 };
const SIN_LA_TERCERA = SANA.filter((f) => f.ref !== "p2:4");

test("§DLR-c1 — una perdida CON saldo parte el hueco en dos pasos, y la cadena implica su importe", () => {
  // Antes de esto el paso p2:3→p2:5 era un `hueco` ciego: se sabía que faltaba algo y nada más.
  const a = acusarPorCadena(SIN_LA_TERCERA, {
    convencion: "activo", ...EXTREMOS,
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas: [PERDIDA],
  });
  assert.deepEqual(a.acusadas, [], "ninguna fila leída está mal: no se acusa a la inocente");
  assert.deepEqual(a.huecos, [], "ya no es un hueco ciego: es un nodo con su paso");
  assert.deepEqual(a.reconstrucciones, [{ ref: "p2:4", centavos: -230000, fundamento: "corroborado" }]);
  assert.equal(a.pasos.rotos, 0, "una INCÓGNITA no es un paso roto: no hay nada que contradiga");
});

test("§DLR-c2 — SIN pasar `perdidas` el comportamiento es EXACTAMENTE el de antes", () => {
  // La firma nueva es OPCIONAL, y eso se mide: un llamador viejo no cambia de resultado.
  const a = acusarPorCadena(SIN_LA_TERCERA, {
    convencion: "activo", ...EXTREMOS,
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
  });
  assert.equal(a.huecos.length, 1, "sigue siendo un hueco");
  assert.deepEqual(a.reconstrucciones, [], "y la cadena no se pronuncia");
});

test("§DLR-c3 — un paso que abarca DOS perdidas no se reparte: dos desconocidos, una ecuación", () => {
  // La de abajo (`p2:4`) conservó su saldo y es un nodo; la de arriba (`p2:3`) no, así que sigue
  // suelta DENTRO del paso que entra al nodo. Ese paso se come los DOS importes: decir cuánto
  // vale uno sería elegir la partición en silencio.
  const a = acusarPorCadena([SANA[0], SANA[3]], {
    convencion: "activo", ...EXTREMOS,
    omitidas: [
      { fila: "p2:3", motivo: "importe-no-parseable" }, // sin saldo ⇒ suelta
      { fila: "p2:4", motivo: "importe-no-parseable" }, // con saldo ⇒ nodo
    ],
    perdidas: [PERDIDA],
  });
  assert.deepEqual(a.reconstrucciones, [{ ref: "p2:4", centavos: null, fundamento: "hueco-con-varias-perdidas" }]);
  // Y la SUELTA no desaparece del reporte por haberse vuelto el paso una incógnita: se nombra.
  assert.deepEqual(a.huecos, [{ entre: ["p2:2", "p2:4"], refs: ["p2:3"] }]);
});

test("§DLR-c4 — dos perdidas SEGUIDAS: el saldo del medio no lo sostiene nadie, y ninguna se implica", () => {
  // Es la negativa que no necesita una regla nueva: sale del permiso del tercer lector, que un
  // paso INCÓGNITA no confirma ningún saldo.
  const filas = [SANA[0], SANA[3]];
  const a = acusarPorCadena(filas, {
    convencion: "activo", ...EXTREMOS,
    omitidas: [{ fila: "p2:3", motivo: "importe-no-parseable" }, { fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas: [{ ref: "p2:3", saldo_centavos: 1380000 }, { ref: "p2:4", saldo_centavos: 1150000 }],
  });
  assert.deepEqual(a.reconstrucciones.map((x) => [x.ref, x.centavos, x.fundamento]), [
    ["p2:3", null, "saldo-de-la-fila-sin-corroborar"],
    ["p2:4", null, "saldo-previo-sin-corroborar"],
  ]);
});

test("§DLR-c5 — una INCÓGNITA no sostiene un saldo, y por eso tampoco propone el TERCER LECTOR", () => {
  // La otra mitad de la misma regla: si la fila de abajo de una acusada es una perdida, el
  // saldo de la acusada queda con un solo apoyo y la cadena se aparta. Sin este descuento se
  // propondría un importe apoyado en nada.
  const filas = [
    SANA[0],
    { ref: "p2:3", monto_centavos: -170000, saldo_centavos: 1380000 }, // mal leída
    SANA[3],
  ];
  const a = acusarPorCadena(filas, {
    convencion: "activo", ...EXTREMOS,
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas: [PERDIDA],
  });
  assert.deepEqual(a.acusadas, [{ ref: "p2:3", motivo: "monto-sospechoso" }], "se la acusa igual…");
  assert.deepEqual(a.implicaciones, [{ ref: "p2:3", centavos: null, fundamento: "saldo-de-la-fila-sin-corroborar" }],
    "…pero NO se le propone un importe: abajo hay una incógnita, no una confirmación");
});

test("§DLR-c6 — una perdida cuya ref YA está entre las filas leídas no se mete dos veces", () => {
  // El mismo renglón no puede estar leído y descartado a la vez; insertarlo partiría un paso en
  // falso y la cadena empezaría a acusar vecinos sanos.
  const a = acusarPorCadena(SANA, {
    convencion: "activo", ...EXTREMOS,
    perdidas: [{ ref: "p2:4", saldo_centavos: 1150000 }],
  });
  assert.deepEqual(a.acusadas, []);
  assert.deepEqual(a.reconstrucciones, []);
  assert.equal(a.pasos.n, 5, "la cadena queda como si la perdida no existiera");
});

test("§DLR-c7 — la salida sigue siendo LEAK-SAFE con las perdidas adentro", () => {
  const a = acusarPorCadena(SIN_LA_TERCERA, {
    convencion: "activo", ...EXTREMOS,
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas: [PERDIDA],
  });
  const texto = lineasDeAcusacion(a).join("\n");
  assert.ok(texto.includes("PERDIDA p2:4"), "la fila queda nombrada al renglón");
  for (const cifra of ["230000", "2300", "1150000", "11500"]) {
    assert.ok(!texto.includes(cifra), `se filtró ${cifra}`);
  }
});
