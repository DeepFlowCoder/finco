// Tests de checklist-html — node:test, sin deps, fixtures SINTÉTICAS.
//
// Lo que hay que proteger acá:
//   1. SIN RED (misma clase de garantía que el tablero y la calculadora).
//   2. La CONFRONTACIÓN existe: la página le dice al titular que su palomita no
//      cambia la realidad — sin ese texto, las casillas son teatro.
//   3. Cada item pendiente lleva su data-id estable (el ancla de las notas);
//      los ✓ NO llevan casilla (no hay nada que "hacer").

import { test } from "node:test";
import assert from "node:assert/strict";
import { armarChecklist } from "./checklist.mjs";
import { generarChecklistHtml } from "./checklist-html.mjs";
import { mapaDeCobertura } from "./cobertura.mjs";
import { COMANDO_CARGAR, CSS_COBERTURA, declararCobertura } from "./cobertura-declarada.mjs";

const CHECK = armarChecklist({
  hoy: "2026-08-10",
  cobertura: { total: { cargados: 1, enDisco: 5, faltan: 3, ilegibles: 4, exigibles: 9 }, ingeridosSinArchivo: [{}] },
  enBandeja: 2,
  verificacion: { total: 8, verificados: 8, vencidos: 0, declarados: 0, faltantes: [], pct: 100 },
  noCubiertos: [],
  lectores: { relevantes: 6, calibradas: 6, sin_validar: 0, sin_regla: 0 },
  pendientes: [],
  boda: { pendientes: 15, vencidos: 9, sinParsear: 5 },
});
const HTML = generarChecklistHtml({ check: CHECK, generadoEn: "2026-08-10" });

test("GUARD generación: checklist inválido o fecha malformada REVIENTA", () => {
  assert.throws(() => generarChecklistHtml({ check: null, generadoEn: "2026-08-10" }));
  assert.throws(() => generarChecklistHtml({ check: { ok: false }, generadoEn: "2026-08-10" }));
  assert.throws(() => generarChecklistHtml({ check: CHECK, generadoEn: "hoy" }));
});

test("SIN RED: el HTML no referencia nada externo", () => {
  for (const patron of ["http://", "https://", "src=", "@import", "url(", "fetch(", "XMLHttpRequest", "<link", "<iframe"]) {
    assert.ok(!HTML.includes(patron), `el HTML contiene "${patron}" — dejó de ser local-only`);
  }
});

test("cada item PENDIENTE lleva data-id estable y casilla; los ✓ no llevan casilla", () => {
  for (const s of CHECK.secciones) {
    for (const i of s.items) {
      assert.ok(HTML.includes(`data-id="${i.id}"`), `falta el ancla data-id de ${i.id}`);
    }
  }
  // un ✓ concreto del fixture: verificación 8/8 — sin casilla en su bloque
  const bloqueOk = /<div class="item n-ok" data-id="verif\.ok">[\s\S]*?<\/div>\s*<div class="confronta"/.exec(HTML);
  assert.ok(bloqueOk && !bloqueOk[0].includes("checkbox"), "un item ✓ no debe ofrecer 'lo hice'");
  const pendientes = CHECK.secciones.flatMap((s) => s.items).filter((i) => i.nivel !== "ok").length;
  const casillas = (HTML.match(/class="nota"/g) || []).length;
  assert.equal(casillas, pendientes, "una casilla por item pendiente, ni más ni menos");
});

test("la CONFRONTACIÓN existe: marcar no cambia la realidad, y se dice con la fecha de la nota", () => {
  assert.ok(HTML.includes("TODAVÍA lo ve pendiente"), "sin confrontación las casillas son teatro");
  assert.ok(HTML.includes("Marcar no cambia la realidad"));
  assert.ok(/marcar no cambia la realidad/i.test(HTML));
  assert.ok(HTML.includes("checklist-notas-v1"), "las notas persisten en localStorage");
  assert.ok(HTML.includes("delete notas[id]"), "una nota de item resuelto se limpia sola");
});

test("el banner dice cómo regenerar y que es local; el comando de cada arreglo viaja con botón", () => {
  assert.ok(HTML.includes("node scripts/checklist.mjs --html"));
  assert.ok(/[Nn]o lo compartas/.test(HTML));
  assert.ok(HTML.includes('button type="button" class="copiar"'));
  assert.ok(HTML.includes("ops/actualizar-boda.sh"), "el arreglo de la boda viaja al HTML");
});

// ─── SPEC-ux-arreglos§A4 — el HTML bifurca por tipo: copiar en comandos, pasos numerados ───
// Fixture con un item de cada tipo, construido con item() (respeta los guards de §A1).
import { item } from "./checklist.mjs";

function htmlDe(...items) {
  const check = { ok: true, hoy: "2026-08-10", secciones: [{ nombre: "prueba", items }], conteos: { ok: 0, atencion: items.length, falta: 0, "sin-datos": 0 } };
  return generarChecklistHtml({ check, generadoEn: "2026-08-10" });
}

test("§A4-1: un item cura rinde 'corre y queda:' + botón copiar con su data-cmd", () => {
  const h = htmlDe(item("docs.bandeja", "atencion", "x", { tipo: "cura", comando: "node scripts/ordenar-estados.mjs" }));
  assert.ok(h.includes("corre y queda:"));
  assert.ok(h.includes('class="arreglo a-cura"'), "la etiqueta viaja como clase en el DOM, no solo color");
  assert.ok(h.includes('data-cmd="node scripts/ordenar-estados.mjs"'));
});

test("§A4-2: un item diagnostico rinde 'solo diagnóstico:' — y NUNCA 'corre y queda:'", () => {
  const h = htmlDe(item("docs.forma", "atencion", "x", { tipo: "diagnostico", comando: "node scripts/cargar.mjs --estado" }));
  assert.ok(h.includes("solo diagnóstico:"));
  assert.ok(h.includes('class="arreglo a-diagnostico"'));
  assert.ok(!h.includes("corre y queda:"), "un diagnóstico JAMÁS promete cura");
});

test("§A4-3: un item manual rinde <ol> con tantos <li> como pasos, en orden", () => {
  const h = htmlDe(item("boda.vencidos", "atencion", "x", { tipo: "manual", comando: "ops/actualizar-boda.sh", pasos: ["pagar", "marcar en el Sheet", "descargar CSV"] }));
  const ol = /<ol class="pasos">([\s\S]*?)<\/ol>/.exec(h);
  assert.ok(ol, "los pasos van en una <ol>, no en un <p>");
  const lis = ol[1].match(/<li>[\s\S]*?<\/li>/g) || [];
  assert.deepEqual(lis, ["<li>pagar</li>", "<li>marcar en el Sheet</li>", "<li>descargar CSV</li>"]);
});

test("§A4-4: un paso con <script> llega escapado (el esc() cubre los pasos)", () => {
  const h = htmlDe(item("docs.vacio", "falta", "x", { tipo: "manual", pasos: ["<script>alert(1)</script>", "paso normal"] }));
  assert.ok(!h.includes("<script>alert(1)</script>"), "el paso no debe llegar como HTML vivo");
  assert.ok(h.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "el paso llega escapado");
});

test("§A4-6: ops/actualizar-boda.sh sigue viajando al HTML vía el comando del manual de boda.vencidos", () => {
  const h = htmlDe(item("boda.vencidos", "atencion", "x", { tipo: "manual", comando: "ops/actualizar-boda.sh", pasos: ["pagar", "correr `ops/actualizar-boda.sh`"] }));
  assert.ok(h.includes('data-cmd="ops/actualizar-boda.sh"'), "el comando del manual viaja con botón copiar");
  assert.ok(h.includes("detalle:"));
});

// ── COBERTURA: la página no puede afirmar nada sin decir sobre cuánto habla ───────────
// (Y el teléfono: esta hoja se abre desde el móvil por la red privada.)

test("la página DECLARA su cobertura arriba, con denominador, y da la ruta para cargar", () => {
  const decl = declararCobertura({
    cobertura: mapaDeCobertura({
      archivos: [
        { cuenta: "banco-uno", periodo: "2025-11", sha: "s1", legible: "texto" },
        { cuenta: "banco-uno", periodo: "2026-01", sha: "s2", legible: "texto" },
      ],
      shasIngeridos: new Set(["s1"]),
      hasta: "2026-01",
    }),
  });
  const html = generarChecklistHtml({ check: CHECK, generadoEn: "2026-08-10", cobertura: decl });
  assert.match(html, /class="cob cob-parcial"/);
  assert.match(html, /1 de 3 estados de cuenta/, "la tira sin denominador no sirve de nada");
  assert.ok(html.includes(COMANDO_CARGAR), "la ruta a 'ya lo cargué' tiene que estar EN la vista");
  // Y va ANTES de las secciones: un denominador que hay que buscar no es un denominador.
  assert.ok(html.indexOf('class="cob ') < html.indexOf("<h2>"), "la tira va arriba, no al pie");
});

test("SIN cobertura la página NO se calla: declara ceguera (el silencio era el defecto)", () => {
  // Es el caso real del tablero contra la base: la clave no viajaba y no se dibujaba nada,
  // así que la página se leía como si conociera todos los documentos.
  assert.match(HTML, /class="cob cob-ciego"/);
  assert.match(HTML, /No puedo decir sobre cuántos documentos hablo/);
});

test("un mes sin documento se ve DISTINTO de uno cargado, y la leyenda dice que no es un cero", () => {
  const decl = declararCobertura({
    cobertura: mapaDeCobertura({
      archivos: [
        { cuenta: "banco-uno", periodo: "2025-11", sha: "s1", legible: "texto" },
        { cuenta: "banco-uno", periodo: "2026-01", sha: "s2", legible: "texto" },
      ],
      shasIngeridos: new Set(["s1"]),
      hasta: "2026-01",
    }),
  });
  const html = generarChecklistHtml({ check: CHECK, generadoEn: "2026-08-10", cobertura: decl });
  assert.match(html, /class="cob-mes e-cargado"/);
  assert.match(html, /class="cob-mes e-falta"/);
  assert.match(html, /falta el dato, no es un cero/);
  assert.match(html, /title="diciembre 2025 · no hay documento/, "el mes intercalado sin archivo es un hueco nombrado");
});

test("TELÉFONO: la página declara viewport — sin eso Safari maqueta a 980px y la encoge", () => {
  assert.match(HTML, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test("TELÉFONO: la tira de cobertura y sus reglas responsivas viajan en la hoja de estilo", () => {
  assert.ok(HTML.includes(CSS_COBERTURA.trim().split("\n")[0]), "el CSS de la tira no se pegó");
  assert.match(HTML, /@media \(max-width: 480px\)/, "sin regla angosta, el comando se sale de la caja en 360px");
});

test("la fecha de la nota es la del calendario LOCAL: el script incrusta hoyLocal y es JS válido (recibo 0309)", () => {
  const script = HTML.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  assert.match(script, /function hoyLocal\(/);
  assert.match(script, /notas\[id\] = hoyLocal\(\)/);
  assert.doesNotMatch(script, /toISOString/);
  // Compila tal cual (sin DOM no se corre, pero un error de sintaxis aquí rompería la página entera).
  assert.doesNotThrow(() => new Function(script));
});
