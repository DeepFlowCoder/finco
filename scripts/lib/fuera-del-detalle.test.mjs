// fuera-del-detalle — el cajón aparte: qué guarda, y sobre todo qué SE NIEGA a decidir.
//
// Todo lo numérico de acá es INVENTADO. Ni una cifra sale de un documento del capitán.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  capturaFueraDelDetalle,
  clasificarPorSeccion,
  CLASIFICACION_NO_ESTABLECIDA,
  CLASIFICACION_REGISTRO_DE_ACLARACION,
  CLASIFICACIONES,
  EVIDENCIA_SECCION_DE_ACLARACIONES,
  IMPORTE_AMBIGUO,
  IMPORTE_AUSENTE,
  IMPORTE_MONTO_AMBIGUO,
  IMPORTE_MONTO_AUSENTE,
  MOTIVO_FUERA_DEL_DETALLE,
  MOTIVO_SIN_CLASIFICAR,
  SECCIONES_CLASIFICABLES,
  VIA_COLUMNA_MONTO,
  VIA_IMPORTE_UNICO,
} from "./fuera-del-detalle.mjs";

const fila = (tokens, importes) => capturaFueraDelDetalle({ ref: "p6:7", pagina: 6, y0: 240, y1: 249, tokens, importes });

/** La sección tal como el lector del documento la entrega: título y nombres, ya normalizados. */
const ACLARACIONES = {
  titulo: "cargos no reconocidos",
  columnas: [
    { nombre: "fecha de operacion" }, { nombre: "fecha de recepcion del reporte" },
    { nombre: "descripcion del cargo" }, { nombre: "estatus" },
    { nombre: "folio del reporte" }, { nombre: "monto" },
  ],
};

test("§D1-1 — la fila se conserva COMO SE IMPRIMIÓ, con su procedencia", () => {
  const c = fila(["22-ENE-2026", "ACLARACION", "SINTETICA", "-", "30.00"], [3000]);
  assert.equal(c.texto, "22-ENE-2026 ACLARACION SINTETICA - 30.00", "el renglón entero, no una descripción parseada");
  assert.deepEqual({ ref: c.ref, pagina: c.pagina, y0: c.y0, y1: c.y1 }, { ref: "p6:7", pagina: 6, y0: 240, y1: 249 },
    "la coordenada es lo que permite volver a la fila; el texto puede estar mal leído, la posición no");
  assert.equal(c.motivo, MOTIVO_FUERA_DEL_DETALLE, "el MISMO motivo con el que viaja en `omitidas`, no un segundo nombre");
});

test("§D1-2 — NO CLASIFICA: la clasificación va nombrada, no ausente ni por default", () => {
  const c = fila(["22-ENE-2026", "ACLARACION", "-", "30.00"], [3000]);
  assert.equal(c.clasificacion, CLASIFICACION_NO_ESTABLECIDA);
  assert.equal(c.clasificacion_motivo, MOTIVO_SIN_CLASIFICAR);
  // El corazón del módulo: nada acá dice cargo ni abono, ni por el nombre de un campo.
  const claves = Object.keys(c).join(" ");
  assert.ok(!/cargo|abono|signo|monto_centavos/.test(claves), `ninguna clave clasifica: ${claves}`);
});

test("§D1-3 — el importe es MAGNITUD, nunca un número con signo", () => {
  // Un centavo NEGATIVO entrando (así lo devolvería el lector del detalle si le aplicara su
  // signo) tiene que salir en positivo: un número con signo es una clasificación escrita como
  // dato, y es exactamente lo que este módulo no hace.
  assert.equal(fila(["x", "30.00"], [-3000]).importe_centavos, 3000);
  assert.equal(fila(["x", "30.00"], [3000]).importe_centavos, 3000);
  assert.equal(fila(["x", "30.00"], [3000]).importe_motivo, null);
});

test("§D1-4 — con DOS importes NO elige: elegir cuál es 'el' importe exige el mapa que no hay", () => {
  const c = fila(["22-ENE-2026", "12.00", "ACLARACION", "30.00"], [1200, 3000]);
  assert.equal(c.importe_centavos, null, "fail-closed: no se adivina");
  assert.equal(c.importe_motivo, IMPORTE_AMBIGUO);
  assert.ok(c.texto.includes("12.00") && c.texto.includes("30.00"),
    "y no se pierde nada: los dos siguen en el texto de la fila");
});

test("§D1-5 — sin importe legible se NIEGA con su motivo, que no es el mismo que el de arriba", () => {
  const c = fila(["22-ENE-2026", "ACLARACION"], [null]);
  assert.equal(c.importe_centavos, null);
  assert.equal(c.importe_motivo, IMPORTE_AUSENTE);
  assert.notEqual(IMPORTE_AUSENTE, IMPORTE_AMBIGUO, "no se pudo leer ≠ hay varios: confundirlos es el error de siempre");
});

// ─── SPEC-F2§D1 — EL SEGUNDO VALOR DEL VOCABULARIO (recibo 0136) ─────────────────────────────
//
// El recibo 0134 dejó `no-establecida` como único valor posible y escribió que darle un segundo
// valor tenía que ser un ACTO DELIBERADO. Éste es ese acto, y lo que lo autoriza no es una
// inferencia nuestra: es que el DOCUMENTO lo declara — el título de su tabla y los nombres de
// sus columnas. Sin esa declaración se sigue volviendo a `no-establecida`, que es el default
// fail-closed de todo lo demás.

test("§D1-6 — el documento DECLARA la sección, y el renglón se clasifica CON esa evidencia", () => {
  const c = capturaFueraDelDetalle({
    ref: "p6:7", pagina: 6, tokens: ["22-ENE-2026", "ACLARACION", "-", "30.00"],
    importes: [3000], seccion: ACLARACIONES, montos: [3000],
  });
  assert.equal(c.clasificacion, CLASIFICACION_REGISTRO_DE_ACLARACION);
  assert.equal(c.clasificacion_motivo, EVIDENCIA_SECCION_DE_ACLARACIONES,
    "el motivo NOMBRA la evidencia: de qué encabezado salió. `registro-de-aclaracion` a secas diría QUÉ y perdería CON QUÉ");
  assert.equal(c.motivo, MOTIVO_FUERA_DEL_DETALLE, "y el motivo de estar en el cajón no cambia: sigue siendo el de `omitidas`");
});

test("§D1-7 — el vocabulario sigue CERRADO, y todo valor declara si cuenta como movimiento", () => {
  assert.deepEqual(Object.keys(CLASIFICACIONES).sort(),
    [CLASIFICACION_NO_ESTABLECIDA, CLASIFICACION_REGISTRO_DE_ACLARACION].sort(),
    "dos valores, y la lista es la lista: un tercero se agrega acá o no existe");
  for (const [valor, decl] of Object.entries(CLASIFICACIONES)) {
    assert.equal(decl.cuenta_como_movimiento, false,
      `${valor}: el cajón NO alimenta sumas, y eso se DECLARA en la fila — no depende de que quien la lea sepa en qué tabla vive`);
  }
  // CRUCE: toda sección declarada apunta a un valor del vocabulario. Un typo acá metería un
  // valor nuevo en el ledger sin que nada se queje — el vocabulario abierto por la puerta de atrás.
  for (const s of SECCIONES_CLASIFICABLES) {
    assert.ok(Object.hasOwn(CLASIFICACIONES, s.clasificacion), `sección sin valor en el vocabulario: ${s.clasificacion}`);
    assert.equal(typeof s.evidencia, "string", "y toda sección nombra la evidencia con la que clasifica");
  }
});

test("§D1-8 — REIMPRESO ≠ REPETIDO: la fila declara que el banco la vuelve a imprimir", () => {
  // El mismo registro sale idéntico en tres cortes consecutivos mientras la aclaración se siga
  // divulgando. Un consumidor que lo sumara por estado contaría UN hecho tres veces; la fila le
  // da el dato para no hacerlo, en vez de dejárselo descubrir.
  assert.equal(CLASIFICACIONES[CLASIFICACION_REGISTRO_DE_ACLARACION].reimpreso_por_corte, true);
  assert.equal(CLASIFICACIONES[CLASIFICACION_NO_ESTABLECIDA].reimpreso_por_corte, null,
    "en lo no establecido NO se sabe: `null` es ausencia de dato, jamás un 'no'");
});

test("§D1-9 — FAIL-CLOSED: sin sección, con otro título, o sin las columnas, NO se clasifica", () => {
  const sinClasificar = { clasificacion: CLASIFICACION_NO_ESTABLECIDA, clasificacion_motivo: MOTIVO_SIN_CLASIFICAR };
  assert.deepEqual(clasificarPorSeccion(null), sinClasificar, "sin sección no se inventa una");
  assert.deepEqual(clasificarPorSeccion({ titulo: "detalle de movimientos", columnas: ACLARACIONES.columnas }),
    sinClasificar, "las columnas solas no bastan: el título dice de qué habla la tabla");
  assert.deepEqual(
    clasificarPorSeccion({ titulo: ACLARACIONES.titulo, columnas: [{ nombre: "monto" }] }),
    sinClasificar,
    "y el título solo tampoco: sin ESTATUS ni FOLIO esto podría ser cualquier tabla con montos",
  );
});

// ─── LA MAGNITUD SALE DE LA COLUMNA `MONTO`, y `ciego` no es `vacía` ─────────────────────────

test("§D1-10 — con columna MONTO declarada, la magnitud sale de ahí y lo DICE", () => {
  const c = capturaFueraDelDetalle({
    ref: "p6:7", pagina: 6, tokens: ["22-ENE-2026", "12.00", "ACLARACION", "-", "30.00"],
    importes: [1200, 3000], seccion: ACLARACIONES, montos: [3000],
  });
  assert.equal(c.importe_centavos, 3000, "el de la columna, no el único ni el último");
  assert.equal(c.importe_via, VIA_COLUMNA_MONTO);
  assert.equal(c.importe_motivo, null);
  // Y ES LA VUELTA ENTERA DE §D1-4: con el mapa de columnas delante, DOS importes en la fila ya
  // no obligan a negarse. Lo que negaba no era la cantidad de importes: era no saber cuál mirar.
  assert.equal(fila(["22-ENE-2026", "12.00", "ACLARACION", "30.00"], [1200, 3000]).importe_centavos, null);
});

test("§D1-11 — la magnitud sigue siendo MAGNITUD aunque venga de la columna", () => {
  const c = capturaFueraDelDetalle({ ref: "p6:7", pagina: 6, tokens: ["x"], importes: [-3000], seccion: ACLARACIONES, montos: [-3000] });
  assert.equal(c.importe_centavos, 3000, "un número con signo es una clasificación escrita como dato");
});

test("§D1-12 — `montos: null` (no hay columna) NO es `montos: []` (la hay y está vacía)", () => {
  const base = { ref: "p6:7", pagina: 6, tokens: ["22-ENE-2026", "30.00"], importes: [3000] };
  // CIEGO: nadie declaró columnas ⇒ se cae a la regla vieja, más débil, y se NOMBRA cuál fue.
  const ciego = capturaFueraDelDetalle({ ...base, montos: null });
  assert.equal(ciego.importe_centavos, 3000);
  assert.equal(ciego.importe_via, VIA_IMPORTE_UNICO);
  // VACÍA: la columna existe y bajo ella no cae nada ⇒ se NIEGA. No se cae a la regla vieja
  // teniendo la respuesta delante: el banco dijo dónde está el monto, y ahí no hay ninguno.
  const vacia = capturaFueraDelDetalle({ ...base, seccion: ACLARACIONES, montos: [] });
  assert.equal(vacia.importe_centavos, null);
  assert.equal(vacia.importe_motivo, IMPORTE_MONTO_AUSENTE);
  assert.equal(vacia.importe_via, null, "sin magnitud no hay procedencia que declarar");
  assert.notEqual(VIA_COLUMNA_MONTO, VIA_IMPORTE_UNICO, "y las dos procedencias no son la misma: una es el banco diciéndolo, la otra es que no había más remedio");
});

test("§D1-13 — los DOS pares de motivos son DISTINTOS: confundirlos es el error de siempre", () => {
  const dos = capturaFueraDelDetalle({
    ref: "p6:7", pagina: 6, tokens: ["a"], importes: [1200, 3000], seccion: ACLARACIONES, montos: [1200, 3000],
  });
  assert.equal(dos.importe_centavos, null, "bajo MONTO no puede haber dos: no se elige");
  assert.equal(dos.importe_motivo, IMPORTE_MONTO_AMBIGUO);
  // "varios en la fila, sin mapa" y "varios bajo la columna" son dos hechos distintos, y el
  // segundo es mucho peor (el mapa estaba y aun así no alcanzó). Un solo nombre los taparía.
  assert.notEqual(IMPORTE_MONTO_AMBIGUO, IMPORTE_AMBIGUO);
  assert.notEqual(IMPORTE_MONTO_AUSENTE, IMPORTE_AUSENTE);
});

test("§D1-14 — ESTE MÓDULO NO VE UNA COORDENADA, y eso se mide por sintaxis", () => {
  // La frontera entera del recibo 0136: quien JUZGA no mide `x` ni `y`. La geometría vive del
  // otro lado (`columnasDeEncabezado`, `pdf-estado.mjs`), que la deriva del documento en cada
  // corrida. Si esta afirmación dejara de valer, acá aparecería una coordenada — y de ahí a
  // escribir "el monto está en x=539" hay un paso, que es el defecto que esto existe para evitar.
  const fuente = readFileSync(fileURLToPath(new URL("./fuera-del-detalle.mjs", import.meta.url)), "utf8");
  const codigo = fuente.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.ok(!/\bw\.x2?\b|\bx2\s*[:=]|\bcol\.x\b/.test(codigo), "ni una coordenada en el juez");
  assert.ok(!/\b\d{3,}\b/.test(codigo), "y ningún número de tres cifras: una `x` escrita sería la medición de hoy disfrazada de regla");
});
