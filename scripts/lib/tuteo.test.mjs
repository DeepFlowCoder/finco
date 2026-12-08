// tuteo.test — una sola voz, la de México (D-3, recibo 0316): ni la app, ni el teléfono, ni la
// terminal le hablan de vos al capitán. Control positivo primero: el detector ATRAPA el voseo y
// DEJA PASAR el tú; luego el barrido de todo lo que puede mostrarse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { esVoseo, formasDeVoseo, literalesDeJs, textoDeSh, voseoEnFuente } from "./tuteo.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("§TU-1 · control positivo: el detector atrapa cada familia del voseo", () => {
  const voseo = [
    "tenés", "podés", "querés", "marcás", "elegís", "debés", "sabés", // presente
    "marcá", "mirá", "usá", "revisá", "agregá", "entrá", "borrá", "declará", // imperativo en -á
    "corré", "volvé", "elegí", "escribí", "abrí", "repetí", "pedí", "decí", // imperativo en -é/-í
    "cerrala", "dejalo", "borralo", "revisalo", "fijate", "corrélo", "mirálo", "Tecleálo", // enclíticos
    "vos", "VOS", "Marcá", "PODÉS",
  ];
  for (const w of voseo) assert.ok(esVoseo(w), `no atrapó «${w}»`);
  assert.deepEqual(formasDeVoseo("Elegí la categoría y corrélo solo; si tenés dudas, mirá arriba."), ["Elegí", "corrélo", "tenés", "mirá"]);
  // Un `á` escapado se juzga por lo que dibuja.
  assert.deepEqual(formasDeVoseo("revis\\u00e1 el campo"), ["revisá"]);
});

test("§TU-2 · el tú y lo que no es verbo pasan", () => {
  const tu = [
    "tienes", "puedes", "quieres", "marcas", "eliges", "estás", "podrás", "verás", "sabrás", "querrás",
    "marca", "mira", "usa", "revisa", "corre", "vuelve", "elige", "escribe", "ciérrala", "déjalo", "córrelo", "míralo",
    "más", "además", "jamás", "después", "través", "interés", "país", "está", "será", "podrá", "tendrá", "acá", "allá",
    "qué", "sí", "así", "aquí", "ahí", "pagué", "terminé", "cuáles", "ti", "tú", "arnés",
  ];
  for (const w of tu) assert.ok(!esVoseo(w), `marcó «${w}» como voseo`);
  assert.deepEqual(formasDeVoseo("Hoy puedes gastar; si ya lo pagué, márcalo y vuelve a intentarlo."), []);
});

test("§TU-3 · se juzga lo que se MUESTRA: cadenas y plantillas sí, comentarios y regex no", () => {
  const src = [
    "// corré esto: un comentario no se juzga",
    "/* tenés razón */",
    "const re = /marcá/u;",
    "const a = \"Marcá las que son\";",
    "const b = `hola ${x ? \"podés\" : 'no'} y elegí`;",
    "const c = n / 2; const d = 'volvé';",
  ].join("\n");
  const textos = literalesDeJs(src).map((l) => l.texto);
  assert.ok(!textos.some((t) => /corré|tenés/.test(t)), "un comentario se leyó como texto");
  assert.ok(!textos.includes("marcá"), "una regex se leyó como texto");
  assert.deepEqual(voseoEnFuente(src, "js").map((h) => [h.linea, h.forma]), [[4, "Marcá"], [5, "podés"], [5, "elegí"], [6, "volvé"]]);
  const sh = ["#!/bin/sh", "# corré esto: comentario", "echo \"mirá el error\" # tenés", "printf 'a#b usá'"].join("\n");
  assert.deepEqual(textoDeSh(sh).map((l) => l.linea), [3, 4]);
  assert.deepEqual(voseoEnFuente(sh, "sh").map((h) => h.forma), ["mirá", "usá"]);
});

/** Todo lo que puede mostrársele al capitán: código que corre (sin pruebas) y guiones. */
function fuentesVisibles() {
  const out = [];
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) recorrer(p);
      else if (p === join(RAIZ, "scripts/lib/tuteo.mjs")) continue; // el diccionario del detector
      else if (/\.mjs$/.test(e.name) && !/\.test\.mjs$/.test(e.name)) out.push({ ruta: p, tipo: "js" });
      else if (/\.sh$/.test(e.name)) out.push({ ruta: p, tipo: "sh" });
    }
  };
  recorrer(join(RAIZ, "scripts"));
  for (const f of readdirSync(join(RAIZ, "ops"))) if (f.endsWith(".sh")) out.push({ ruta: join(RAIZ, "ops", f), tipo: "sh" });
  return out;
}

test("§TU-4 · ni la app, ni el teléfono, ni la terminal hablan de vos", () => {
  const fuentes = fuentesVisibles();
  const nombres = fuentes.map((f) => relative(RAIZ, f.ruta));
  // El barrido cubre las superficies que la auditoría nombró (un barrido vacío sería verde mudo).
  for (const debe of ["scripts/lib/app-local/pantallas/colas.mjs", "scripts/lib/tablero-hogar-pantalla.mjs", "scripts/lib/pagos-pantalla.mjs", "ops/app.sh", "scripts/verificar.mjs"]) {
    assert.ok(nombres.includes(debe), `el barrido no ve ${debe}`);
  }
  const hallazgos = [];
  for (const { ruta, tipo } of fuentes) {
    for (const h of voseoEnFuente(readFileSync(ruta, "utf8"), tipo)) hallazgos.push(`${relative(RAIZ, ruta)}:${h.linea} «${h.forma}»`);
  }
  assert.deepEqual(hallazgos, [], "voseo en lo visible: pásalo a tú (o, si no es voseo, nómbralo en tuteo.mjs)");
});

test("§TU-5 · control positivo del barrido: una pantalla real con voseo sembrado se acusa; sembrado en un comentario, no", () => {
  const src = readFileSync(join(RAIZ, "scripts/lib/app-local/pantallas/colas.mjs"), "utf8");
  assert.deepEqual(voseoEnFuente(src, "js"), []);
  assert.deepEqual(voseoEnFuente(`${src}\nconst x = "Elegí una";\n`, "js").map((h) => h.forma), ["Elegí"]);
  assert.deepEqual(voseoEnFuente(`${src}\n// Elegí una\n`, "js"), []);
  const sh = readFileSync(join(RAIZ, "ops/app.sh"), "utf8");
  assert.deepEqual(voseoEnFuente(`${sh}\necho "corré esto"\n`, "sh").map((h) => h.forma), ["corré"]);
});

test("§TU-6 · la guía de la entrevista tampoco (sus preguntas se imprimen)", () => {
  const guia = JSON.parse(readFileSync(join(RAIZ, "onboarding/guia.json"), "utf8"));
  const textos = [];
  const juntar = (v, clave) => {
    if (typeof v === "string") { if (!String(clave).startsWith("_")) textos.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => juntar(x, clave));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) juntar(x, k);
  };
  juntar(guia, "");
  assert.ok(textos.length > 10, "la guía no trajo textos");
  assert.deepEqual(textos.flatMap(formasDeVoseo), []);
});
