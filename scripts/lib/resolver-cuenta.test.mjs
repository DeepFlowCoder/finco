// resolver-cuenta.test — fija la INTENCIÓN de F0.2/F0.4, no la redacción.
//
// F0.2: la identidad de cuenta se deriva en UN solo lugar, puro y fail-closed.
// F0.4: guard ejecutable contra la SEGUNDA copia del vocabulario. El bug del
//       `=== "amex"` apareció TRES veces porque la regla se copió en vez de importarse;
//       acá la identidad de la caja del hogar corre el mismo riesgo y se cierra antes.
//
// El bug que cierra, medido: `_cuentas/santander` tiene 14 archivos (7 CAPTACION + 7
// CUENTA CORRIENTE) y `cargar --estado` reporta 7. Diferencial corrido antes de escribir:
// los 14 archivos que matchean los discriminadores están TODOS en esa carpeta y no hay
// NINGUNO en las otras siete ⇒ la partición es 1:1 fuera de `_cuentas/santander`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolverCuenta, discriminadoresDeCuenta, SIN_CARPETA } from "./resolver-cuenta.mjs";
import { PATRONES_ARCHIVO, clasificar, rutaDeArchivo } from "./clasificar-estado.mjs";

// Nombres SINTÉTICOS con la forma del emisor. Ni un archivo real, ni una cifra.
const CAPTACION = "ESTADO DE CUENTA-CAPTACION TRADICIONAL-JULIO2026-000000.pdf";
const CORRIENTE = "ESTADO DE CUENTA-CUENTA CORRIENTE-JULIO2026-000000.pdf";
const TARJETA   = "ESTADO DE CUENTA-SANTANDER LIKEU-JULIO2026-000000.pdf";

// ─── F0.2 — la derivación ────────────────────────────────────────────────────────────────

test("F0.2 — las dos cuentas de la MISMA carpeta resuelven a etiquetas DISTINTAS (el bug)", () => {
  const a = resolverCuenta({ carpeta: "_cuentas/santander", archivo: CAPTACION });
  const b = resolverCuenta({ carpeta: "_cuentas/santander", archivo: CORRIENTE });
  assert.equal(a.via, "discriminado");
  assert.equal(b.via, "discriminado");
  assert.notEqual(a.cuenta, b.cuenta, "si colapsan, un ✓ vuelve a TAPAR al otro");
  assert.ok(a.cuenta.startsWith("_cuentas/santander/"), "la carpeta sigue siendo el prefijo");
  assert.ok(b.cuenta.startsWith("_cuentas/santander/"));
});

test("F0.2 — DERIVA del documento, no DECLARA la etiqueta del dueño", () => {
  const a = resolverCuenta({ carpeta: "_cuentas/santander", archivo: CAPTACION });
  const b = resolverCuenta({ carpeta: "_cuentas/santander", archivo: CORRIENTE });
  // El orden firmado es derivar → verificar → registrar → ETIQUETAR. Las etiquetas
  // humanas ("Universitaria", "Free") son declaraciones del dueño y las registra la capa
  // de lo declarado; atarlas acá es etiquetar antes de registrar.
  for (const r of [a, b]) {
    assert.doesNotMatch(r.cuenta, /universitaria|free/i,
      "una derivación no puede hornear la etiqueta que el dueño puede cambiar mañana");
  }
});

test("F0.2 — una TARJETA de la misma familia NO se discrimina: cae a la carpeta, como hoy", () => {
  const r = resolverCuenta({ carpeta: "santander/likeu", archivo: TARJETA });
  assert.equal(r.cuenta, "santander/likeu");
  assert.equal(r.via, "sin-discriminador");
  assert.equal(r.discriminador, null);
});

test("F0.2 — FAIL-CLOSED: sin discriminador devuelve la CARPETA, nunca inventa una subcuenta", () => {
  for (const carpeta of ["amex", "amex/Amex2", "bbva", "hsbc", "santander/Fiesta Rewards"]) {
    const r = resolverCuenta({ carpeta, archivo: "2026-07.pdf" });
    assert.equal(r.cuenta, carpeta, `${carpeta}: la cobertura no puede moverse sin evidencia`);
    assert.equal(r.via, "sin-discriminador");
  }
});

test("F0.2 — FAIL-CLOSED: un nombre que matchea DOS cuentas es `ambiguo`, no una elección", () => {
  const r = resolverCuenta({
    carpeta: "_cuentas/santander",
    archivo: "ESTADO DE CUENTA-CAPTACION TRADICIONAL Y CUENTA CORRIENTE-JULIO2026.pdf",
  });
  assert.equal(r.via, "ambiguo");
  assert.equal(r.cuenta, "_cuentas/santander", "adivinar mete el estado en la cuenta equivocada, en silencio");
  assert.equal(r.discriminador, null);
});

test("F0.2 — acentos y mayúsculas no cambian la respuesta (el emisor escribe de las dos formas)", () => {
  const sinAcento = resolverCuenta({ carpeta: "_cuentas/santander", archivo: "estado-CAPTACION-julio.pdf" });
  const conAcento = resolverCuenta({ carpeta: "_cuentas/santander", archivo: "estado-captación-julio.pdf" });
  assert.equal(sinAcento.via, "discriminado");
  assert.equal(conAcento.via, "discriminado");
  assert.equal(sinAcento.cuenta, conAcento.cuenta);
});

test("F0.2 — entradas degeneradas: sin carpeta cae a la raíz, sin archivo no discrimina", () => {
  assert.equal(resolverCuenta({ carpeta: "", archivo: CAPTACION }).cuenta, `${SIN_CARPETA}/captacion`);
  assert.equal(resolverCuenta({ carpeta: "  ", archivo: "x.pdf" }).cuenta, SIN_CARPETA);
  assert.equal(resolverCuenta({ carpeta: "amex", archivo: "" }).via, "sin-archivo");
  assert.equal(resolverCuenta({ carpeta: "amex" }).cuenta, "amex");
  assert.equal(resolverCuenta().cuenta, SIN_CARPETA);
});

test("F0.2 — es PURA: no muta PATRONES_ARCHIVO ni su entrada", () => {
  const antes = JSON.parse(JSON.stringify(PATRONES_ARCHIVO.map((p) => ({ ...p, re: String(p.re) }))));
  const entrada = { carpeta: "_cuentas/santander", archivo: CAPTACION };
  resolverCuenta(entrada);
  assert.deepEqual(entrada, { carpeta: "_cuentas/santander", archivo: CAPTACION }, "la entrada quedó intacta");
  const despues = PATRONES_ARCHIVO.map((p) => ({ ...p, re: String(p.re) }));
  assert.deepEqual(despues, antes, "el vocabulario compartido quedó intacto");
});

test("F0.2 — hay AL MENOS dos discriminadores, y ninguno es null (defensa contra falso verde)", () => {
  const d = discriminadoresDeCuenta();
  assert.ok(d.length >= 2, `esperaba ≥2 discriminadores de cuenta, hay ${d.length}`);
  for (const p of d) {
    assert.ok(p.re instanceof RegExp, "un discriminador sin regex no discrimina nada");
    assert.equal(typeof p.cuenta, "string");
    assert.ok(p.cuenta.length > 0);
    assert.equal(p.tipo, "cuenta");
  }
  const etiquetas = d.map((p) => p.cuenta);
  assert.equal(new Set(etiquetas).size, etiquetas.length, "dos patrones con la MISMA etiqueta re-fusionan las cuentas");
});

// ─── la carpeta YA discriminada (desde que `rutaDeArchivo` conserva el discriminador) ────

test("ROJO — sobre su PROPIA carpeta NO se vuelve a concatenar el discriminador", () => {
  // `_cuentas/santander/captacion/captacion` sería una TERCERA cuenta inventada por
  // concatenación, y partiría en dos la cobertura de la misma cuenta: la mitad de los meses
  // bajo la carpeta y la otra mitad bajo el nombre doble.
  const r = resolverCuenta({ carpeta: "_cuentas/santander/captacion", archivo: CAPTACION });
  assert.equal(r.cuenta, "_cuentas/santander/captacion");
  assert.equal(r.via, "ya-en-su-carpeta");
  assert.equal(r.discriminador, "captacion");
});

test("la identidad es la MISMA se archive antes o después de separar las carpetas", () => {
  // Es la propiedad que vuelve la separación un movimiento de archivos y no una migración:
  // el mismo documento resuelve a la misma etiqueta de cuenta desde los dos lugares.
  const antes = resolverCuenta({ carpeta: "_cuentas/santander", archivo: CAPTACION });
  const despues = resolverCuenta({ carpeta: rutaDeArchivo(clasificar({ nombre: CAPTACION, texto: "" })), archivo: CAPTACION });
  assert.equal(antes.cuenta, despues.cuenta);
});

test("ROJO — FAIL-CLOSED: carpeta y nombre que se CONTRADICEN no eligen un lado", () => {
  // Un documento de captación puesto a mano en la carpeta de la otra cuenta. Elegir el
  // nombre lo contaría en una cuenta donde el archivo no está; elegir en silencio es el
  // fallo que este módulo existe para no cometer. Se devuelve la carpeta —dónde el archivo
  // está de verdad— y el hecho queda NOMBRADO.
  const r = resolverCuenta({ carpeta: "_cuentas/santander/corriente", archivo: CAPTACION });
  assert.equal(r.via, "contradiccion");
  assert.equal(r.cuenta, "_cuentas/santander/corriente");
  assert.equal(r.discriminador, null);
});

test("una carpeta cuyo último segmento NO es un discriminador conocido sigue concatenando", () => {
  // El reconocimiento es contra el VOCABULARIO, no contra "tiene tres segmentos": una
  // subcarpeta cualquiera no puede hacerse pasar por una cuenta ya separada.
  const r = resolverCuenta({ carpeta: "_cuentas/santander/2026", archivo: CAPTACION });
  assert.equal(r.via, "discriminado");
  assert.equal(r.cuenta, "_cuentas/santander/2026/captacion");
});

// ─── F0.4 — el guard contra la segunda copia ─────────────────────────────────────────────

/** Quita comentarios y cadenas para que la PROSA que documenta el bug no cuente como el bug. */
function stripComentarios(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

function fuentesDelSistema() {
  const libDir = dirname(fileURLToPath(import.meta.url));
  const scriptsDir = join(libDir, "..");
  const esFuente = (f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs");
  return [
    ...readdirSync(scriptsDir).filter(esFuente).map((f) => [`scripts/${f}`, join(scriptsDir, f)]),
    ...readdirSync(libDir).filter(esFuente).map((f) => [`scripts/lib/${f}`, join(libDir, f)]),
    ...["pdf-estado", "ledger", "ingesta-pdf"].flatMap((d) => readdirSync(join(libDir, d)).filter(esFuente).map((f) => [`scripts/lib/${d}/${f}`, join(libDir, d, f)])),
  ];
}

test("F0.4 — el VOCABULARIO de cuentas vive sólo en clasificar-estado.mjs (no hay segunda copia)", () => {
  // El vocabulario del emisor es un dato del banco, no una regla de cada consumidor. Una
  // segunda copia es exactamente cómo volvió el bug del perfil tres veces: la primera copia
  // se arregla, la segunda queda vieja, y la divergencia es silenciosa.
  const patron = /captacion|captación|cuenta\s*\\?s\*\s*corriente|cuenta\s+corriente/i;
  const permitidos = new Set(["scripts/lib/clasificar-estado.mjs"]);
  const fuentes = fuentesDelSistema();
  const ofensores = fuentes
    .filter(([nombre]) => !permitidos.has(nombre))
    .filter(([, ruta]) => patron.test(stripComentarios(readFileSync(ruta, "utf8"))))
    .map(([nombre]) => nombre);

  assert.ok(fuentes.length >= 50, `defensa contra falso verde: esperaba ≥50 fuentes, escaneé ${fuentes.length}`);
  assert.deepEqual(ofensores, [],
    `estos archivos copiaron el vocabulario de cuentas en vez de importar PATRONES_ARCHIVO: ${ofensores.join(", ")}`);
});

test("F0.4 — TODO consumidor de mapaDeCobertura deriva con resolverCuenta (no sólo cargar.mjs)", () => {
  // Guard POSITIVO, y por CLASE en vez de por caso. La primera versión de este test
  // nombraba `cargar.mjs`, y por eso NO vio que `checklist.mjs` tenía la segunda copia:
  // los dos alimentan `mapaDeCobertura` sobre el MISMO disco y reportaban números
  // distintos (54/40 contra 47/33). Un guard que nombra un archivo protege ese archivo y
  // nada más — la lección de la 12ª, repetida acá y ahora cerrada donde corresponde.
  // Un CONSUMIDOR la llama; el DEFINIDOR la declara. Se distinguen por FORMA (se tacha la
  // declaración antes de buscar la llamada), no excluyendo un nombre de archivo: excluir
  // por nombre es justo el defecto que este test vino a cerrar.
  const sinDeclaracion = (c) => c.replace(/export\s+function\s+mapaDeCobertura\s*\(/g, "\u00abdeclaracion\u00bb(");
  const consumidores = fuentesDelSistema()
    .map(([nombre, ruta]) => [nombre, sinDeclaracion(stripComentarios(readFileSync(ruta, "utf8")))])
    .filter(([, codigo]) => /mapaDeCobertura\s*\(/.test(codigo));

  assert.ok(consumidores.length >= 2,
    `defensa contra falso verde: esperaba \u22652 consumidores de mapaDeCobertura, hallé ${consumidores.length}`);

  const sinDerivar = consumidores.filter(([, c]) => !/resolverCuenta/.test(c)).map(([n]) => n);
  const aMano = consumidores.filter(([, c]) => /cuenta:\s*relative\(/.test(c)).map(([n]) => n);

  assert.deepEqual(sinDerivar, [],
    `alimentan la cobertura SIN la única derivación: ${sinDerivar.join(", ")}`);
  assert.deepEqual(aMano, [],
    `volvieron a derivar la cuenta por carpeta a mano (re-fusiona las dos Santander): ${aMano.join(", ")}`);
});
