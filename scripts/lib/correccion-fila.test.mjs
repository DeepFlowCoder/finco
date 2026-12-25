// Tests del CARRIL DE CORRECCIÓN de una fila del detalle — §DL. Fixtures SINTÉTICAS.
//   node --test scripts/lib/correccion-fila.test.mjs
//
// Toda cifra de este archivo es INVENTADA acá, redonda y en centavos.
//
// La barra de este archivo es VER AL CARRIL NEGARSE. Una guarda que sólo se ha visto aceptar
// no es una guarda: cada puerta tiene su test de rechazo, con su motivo nombrado.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fuenteDelComando, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";
import {
  parseCorreccion, planDeCorreccion, entradaDeCorreccion, motivoDeHuella, MOTIVO_DE_HUELLA, glosaDeCorreccion,
  FUENTES_DE_CORRECCION, FUENTES_RECHAZADAS,
} from "./correccion-fila.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));

const FILAS = [
  { ref: "p2:2", monto_centavos: 500000 },
  { ref: "p2:3", monto_centavos: -120000 },
  { ref: "p2:4", monto_centavos: -280000 },  // la mal leída (el estado imprime 2,300.00)
  { ref: "p2:5", monto_centavos: 50000 },
];
const ACUSADAS = [{ ref: "p2:4", motivo: "monto-sospechoso" }];
const BASE = { filas: FILAS, acusadas: ACUSADAS, motivo: "el OCR leyó 8 donde el estado imprime 3", fuente: "estado-de-cuenta" };

test("§DL-40 — el camino feliz: la corrección se traduce a UNA propuesta, con el signo HEREDADO", () => {
  const p = planDeCorreccion({ ...BASE, correcciones: ["p2:4=2300.00"] });
  assert.equal(p.ok, true);
  assert.deepEqual(p.propuestas, [{ ref: "p2:4", centavos: -230000, por: "capitan" }]);
});

test("§DL-41 — NEGATIVA 1: una corrección SIN JUSTIFICACIÓN se rechaza", () => {
  for (const motivo of [undefined, null, "", "   "]) {
    const p = planDeCorreccion({ ...BASE, motivo, correcciones: ["p2:4=2300.00"] });
    assert.equal(p.ok, false);
    assert.equal(p.motivo, "motivo-obligatorio", `motivo=${JSON.stringify(motivo)}`);
  }
  assert.ok(glosaDeCorreccion("motivo-obligatorio"), "y el rechazo explica por qué");
});

test("§DL-42 — NEGATIVA 2: la PROCEDENCIA es obligatoria, y `declarado` se rechaza POR SU NOMBRE", () => {
  assert.equal(planDeCorreccion({ ...BASE, fuente: "", correcciones: ["p2:4=2300.00"] }).motivo, "fuente-obligatoria");
  // `declarado` registra pero NO verifica. Sobre el monto de una fila del detalle es
  // exactamente la mentira plausible que este carril existe para impedir.
  assert.equal(planDeCorreccion({ ...BASE, fuente: "declarado", correcciones: ["p2:4=2300.00"] }).motivo, "fuente-que-no-verifica");
  // Los papeles de la NÓMINA no pueden confirmar un movimiento bancario (SPEC-PL§E3 al revés).
  for (const f of ["recibo-nomina", "carta-oferta", "contrato"]) {
    assert.equal(planDeCorreccion({ ...BASE, fuente: f, correcciones: ["p2:4=2300.00"] }).motivo, "fuente-ajena-al-movimiento", f);
  }
  assert.equal(planDeCorreccion({ ...BASE, fuente: "el-portal", correcciones: ["p2:4=2300.00"] }).motivo, "fuente-desconocida");
  assert.deepEqual([...FUENTES_DE_CORRECCION], ["estado-de-cuenta"], "vocabulario CERRADO");
  assert.ok(Object.keys(FUENTES_RECHAZADAS).includes("declarado"));
});

test("§DL-43 — NEGATIVA 3: sin EVIDENCIA de que la fila esté rota, no se la toca", () => {
  const p = planDeCorreccion({ ...BASE, correcciones: ["p2:2=9999.00"] });
  assert.equal(p.motivo, "fila-no-acusada");
  assert.equal(p.ref, "p2:2");
});

test("§DL-44 — el importe se teclea SIN SIGNO: un `-` movería el movimiento de columna", () => {
  // La columna ya decidió si el dinero entra o sale; aceptar un signo dejaría cambiar un retiro
  // por un depósito tecleando un guion, y eso no lo miraría nadie.
  assert.equal(parseCorreccion("p2:4=-2300.00").motivo, "importe-con-signo");
  assert.equal(parseCorreccion("p2:4=+2300.00").motivo, "importe-con-signo");
  assert.equal(planDeCorreccion({ ...BASE, correcciones: ["p2:4=-2300.00"] }).motivo, "importe-con-signo");
});

test("§DL-45 — la forma se valida: `<ref>=<importe>`, con dos decimales y ref bien formada", () => {
  assert.equal(parseCorreccion("p2:4").motivo, "correccion-mal-formada");
  assert.equal(parseCorreccion("fila4=2300.00").motivo, "referencia-mal-formada");
  assert.equal(parseCorreccion("p2:4=dos mil").motivo, "importe-no-parseable");
  assert.equal(parseCorreccion("p2:4=2300").motivo, "importe-no-parseable", "dos decimales, como el documento");
  assert.equal(parseCorreccion("p2:4=0.00").motivo, "importe-no-positivo");
  assert.deepEqual(parseCorreccion("p2:4=2,300.00"), { ok: true, ref: "p2:4", magnitud: 230000 });
  // El separador es `=` y no `:` porque la referencia YA lleva `:`.
  assert.equal(parseCorreccion("p2:4=2300.00").ref, "p2:4");
});

test("§DL-46 — una fila PERDIDA entera se niega con SU motivo, no con `fila-inexistente`", () => {
  // Son cosas distintas y mandan a hacer cosas distintas: confundirlas manda a buscar en el
  // papel un renglón que sí está impreso.
  const p = planDeCorreccion({
    ...BASE, correcciones: ["p9:9=100.00"],
    omitidas: [{ fila: "p9:9", motivo: "importe-no-parseable" }],
  });
  assert.equal(p.motivo, "fila-perdida-fuera-de-alcance");
  assert.equal(planDeCorreccion({ ...BASE, correcciones: ["p9:9=100.00"] }).motivo, "fila-inexistente");
});

test("§DL-47 — la misma fila dos veces en el mismo comando se rechaza", () => {
  const p = planDeCorreccion({ ...BASE, correcciones: ["p2:4=2300.00", "p2:4=2400.00"] });
  assert.equal(p.motivo, "fila-repetida");
});

test("§DL-48 — VARIAS filas en un acto: es la forma correcta, no una comodidad", () => {
  // Un mes puede tener más de una fila mal leída (medido: uno con tres). Corregirlas de a una
  // nunca cuadraría, y el arbitraje es todo-o-nada sobre el conjunto.
  const filas = [...FILAS, { ref: "p2:6", monto_centavos: -700000 }];
  const acusadas = [...ACUSADAS, { ref: "p2:6", motivo: "monto-sospechoso" }];
  const p = planDeCorreccion({ ...BASE, filas, acusadas, correcciones: ["p2:4=2300.00", "p2:6=6500.00"] });
  assert.equal(p.ok, true);
  assert.deepEqual(p.propuestas.map((x) => x.centavos), [-230000, -650000]);
});

test("§DL-49 — la HUELLA es append-only, JSONL y NO lleva el importe", () => {
  // El monto vive donde viven todos los montos —el ledger— y con sha + fila se lo encuentra.
  // Escribirlo además en un log de texto lo sacaría de ahí para dejarlo suelto.
  const linea = entradaDeCorreccion({
    fecha: "2026-09-08T00:00:00.000Z", institucion: "_cuentas/x/y", periodo: "2026-01",
    sha: "abc123", perfil: "santander-débito", ref: "p2:4", acusacion: "monto-sospechoso",
    motivo: "el OCR leyó mal", fuente: "estado-de-cuenta", por: "capitan",
  });
  assert.ok(linea.endsWith("\n"), "append-only: una línea por corrección");
  const o = JSON.parse(linea);
  assert.deepEqual(Object.keys(o).sort(), [
    "acusacion", "cuadre", "decidido_por", "fecha", "fila", "fuente", "institucion", "motivo", "origen_sha256", "perfil", "periodo",
  ]);
  assert.equal(o.cuadre, "exacto", "la huella deja dicho que el resultado cuadró exacto");
  for (const cifra of ["2300", "230000", "2800"]) assert.ok(!linea.includes(cifra), `se filtró ${cifra}`);
});

test("§DL-50 — SINTAXIS: el carril no lee ni escribe la tolerancia del cuadre", () => {
  // Lo que NO se hace es la mitad que más importa: aflojar la tolerancia convertiría un defecto
  // localizado en un permiso general.
  const MOD = readFileSync(join(AQUI, "correccion-fila.mjs"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.ok(!/tolerancia/i.test(MOD));
  assert.ok(!/descuadre-explicable|veredictoIngesta/.test(MOD), "ni ensancha §B10");
});

test("§DL-51 — cada proponente firma la huella con SU evidencia, jamás con la del otro", () => {
  // La justificación es lo único que hace auditable después un monto que nadie tecleó. Un texto
  // compartido entre dos proponentes distintos sería una firma falsa: la doble lectura se apoya
  // en que DOS lectores discreparon, y la cadena de saldo en la aritmética del propio documento.
  assert.match(motivoDeHuella("doble-lectura"), /dos lectores/);
  assert.match(motivoDeHuella("cadena-de-saldo"), /saldo corrido/);
  assert.notEqual(motivoDeHuella("doble-lectura"), motivoDeHuella("cadena-de-saldo"));
  assert.equal(new Set(Object.values(MOTIVO_DE_HUELLA)).size, Object.keys(MOTIVO_DE_HUELLA).length,
    "dos proponentes no comparten motivo");
  // Y un proponente sin motivo declarado se NOMBRA: el campo nunca queda en null ni en blanco.
  const suelto = motivoDeHuella("proponente-nuevo");
  assert.match(suelto, /proponente-nuevo/);
  assert.ok(suelto.length > 0);
});

test("§DL-52 — SINTAXIS: el CLI toma el motivo de la huella del MAPA, no de un literal", () => {
  // Un literal en el CLI es la copia que se queda atrás: el día que entra un cuarto proponente,
  // firma con la evidencia del segundo lector y la huella miente sin que nadie lo note.
  const codigo = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.match(codigo(fuenteDelComando()), /motivo: s\.por === "capitan" \? args\.motivo : motivoDeHuella\(s\.por\)/);
  assert.ok(!/discrepancia entre dos lectores/.test(codigo(fuenteDeLaFamilia())), "el texto vive UNA vez, en el mapa");
});
