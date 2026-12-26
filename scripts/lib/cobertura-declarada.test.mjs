// Contrato ejecutable de la DECLARACIÓN DE COBERTURA.
//
// Lo que estos tests fijan, y por qué:
//   1. Ninguna página puede afirmar algo sobre el conjunto sin decir sobre cuánto habla.
//      El caso que importa NO es el feliz: es el AUSENTE. Sin mapa, la tira tiene que decir
//      "no sé", no desaparecer. El silencio era el defecto.
//   2. Un HUECO (mes sin documento) y un CERO (mes medido, sin movimientos) se distinguen a
//      simple vista Y por texto. Hasta hoy los dos se veían igual, y ésa es la confusión que
//      hace tomar una decisión creyendo que se tiene el dato.
//   3. El porcentaje no redondea hacia la mentira tranquilizadora.
//
// TODO SINTÉTICO: cuentas inventadas, meses inventados, cero cifras de dinero. Ni un PDF real
// ni la base real entran acá — no pueden: este módulo es puro y no sabe leer disco.

import test from "node:test";
import assert from "node:assert/strict";
import { mapaDeCobertura } from "./cobertura.mjs";
import { LIMITE_COLUMNAS } from "./plan-verificacion.mjs";
import {
  COMANDO_CARGAR,
  GLOSA_ESTADO,
  SIMBOLO_ESTADO,
  bannerCobertura,
  declararCobertura,
  fraseDeCobertura,
  fraseSemanalDeCobertura,
  pctTexto,
  rejillaDeMeses,
} from "./cobertura-declarada.mjs";

// Un árbol sintético: dos cuentas inventadas. `banco-uno` tiene un mes SALTEADO (2025-10),
// que es el hueco intercalado — el que se lee como cero cuando nadie lo dibuja.
function mapaSintetico() {
  const arch = [];
  const add = (cuenta, periodo, ingerido) =>
    arch.push({ cuenta, periodo, sha: `sha-${cuenta}-${periodo}`, legible: "texto", ingerido });
  add("banco-uno", "2025-08", true);
  add("banco-uno", "2025-09", true);
  add("banco-uno", "2025-11", false); // en disco, sin cargar
  add("banco-uno", "2025-12", true);
  add("banco-dos/corriente", "2025-11", true);
  add("banco-dos/corriente", "2025-12", false);
  return mapaDeCobertura({
    archivos: arch.map(({ cuenta, periodo, sha, legible }) => ({ cuenta, periodo, sha, legible })),
    shasIngeridos: new Set(arch.filter((a) => a.ingerido).map((a) => a.sha)),
    ingeridosSinArchivo: [],
    hasta: "2025-12",
  });
}

// ── 1. el caso AUSENTE: ciego se DICE, nunca se calla ────────────────────────────────
test("SIN mapa: la declaración es CIEGA y la tira lo DICE — jamás una cadena vacía", () => {
  const d = declararCobertura({});
  assert.equal(d.conocida, false);
  assert.equal(d.nivel, "ciego");
  assert.equal(d.motivo, "sin-mapa");
  assert.equal(d.pct, null);
  assert.match(d.frase, /No puedo decir sobre cuántos documentos hablo/);

  const html = bannerCobertura(d);
  assert.ok(html.trim().length > 0, "la tira ciega no puede ser vacía: el silencio ES el defecto");
  assert.match(html, /cob-ciego/);
  assert.match(html, /No puedo decir sobre cuántos documentos hablo/);
});

test("bannerCobertura SIN argumento tampoco calla: cae a la declaración de ceguera", () => {
  // Un llamador que se olvida de pasar la cobertura no puede producir una página muda: ése era
  // exactamente el camino --db del tablero, que omitía la clave y no dibujaba nada.
  const html = bannerCobertura(null);
  assert.match(html, /cob-ciego/);
  assert.match(html, /No puedo decir/);
});

test("mapa con forma inesperada ⇒ CIEGO nombrado, no un número inventado", () => {
  for (const roto of [{ total: {} }, { total: { cargados: 1 } }, { total: { cargados: -1, enDisco: 0, faltan: 0, exigibles: 1 } }]) {
    const d = declararCobertura({ cobertura: roto });
    assert.equal(d.conocida, false, JSON.stringify(roto));
    assert.equal(d.motivo, "forma-inesperada");
    assert.equal(d.exigibles, null, "no se rinde un denominador que no se pudo leer");
  }
});

test("cero documentos NO es lo mismo que no haber podido mirar", () => {
  const vacio = mapaDeCobertura({ archivos: [], shasIngeridos: new Set(), hasta: "2026-01" });
  const d = declararCobertura({ cobertura: vacio });
  assert.equal(d.conocida, true, "se miró: eso es un hecho, no una ceguera");
  assert.equal(d.nivel, "vacia");
  assert.equal(d.exigibles, 0);
  assert.match(d.frase, /Cero estados de cuenta cargados/);
  assert.match(d.frase, /lo que tecleaste/, "hay que decir de dónde SÍ salen los números entonces");
  // El nivel ciego y el vacío son distintos en el DOM, no sólo en la prosa.
  assert.match(bannerCobertura(d), /cob-vacia/);
});

// FINC-218 tu-semana: «Tu semana» says its coverage in one line; the other views keep the long sentence.
test("«Tu semana»: sin estados la línea es corta, y ciego o parcial sigue declarando su propia frase", () => {
  const vacia = declararCobertura({ cobertura: mapaDeCobertura({ archivos: [], shasIngeridos: new Set(), hasta: "2026-01" }) });
  assert.equal(fraseSemanalDeCobertura(vacia), "Sin estados cargados: estas cifras salen de lo que tecleaste; la actividad es provisional.");
  assert.match(vacia.frase, /^Cero estados de cuenta cargados/, "las demás vistas conservan la frase larga");
  const ciega = declararCobertura({});
  assert.match(fraseSemanalDeCobertura(ciega), /^No puedo decir sobre cuántos documentos hablo/);
  const parcial = declararCobertura({ cobertura: mapaSintetico() });
  assert.ok(fraseSemanalDeCobertura(parcial).startsWith(parcial.frase), "un mapa parcial sigue diciendo cuántos estados faltan");
});

// ── 2. el denominador, siempre completo ──────────────────────────────────────────────
test("la frase trae numerador, denominador, cuentas y rango de meses — los cuatro", () => {
  const d = declararCobertura({ cobertura: mapaSintetico() });
  assert.equal(d.conocida, true);
  assert.equal(d.nivel, "parcial");
  assert.equal(d.cargados, 4);
  assert.equal(d.exigibles, 7); // banco-uno 2025-08..12 (5) + banco-dos 2025-11..12 (2)
  assert.equal(d.nCuentas, 2);
  assert.deepEqual(d.meses, { desde: "2025-08", hasta: "2025-12", n: 5 });

  const f = d.frase;
  assert.match(f, /4 de 7 estados de cuenta/, "el numerador SIN su denominador es media afirmación");
  assert.match(f, /2 cuentas/);
  assert.match(f, /agosto 2025 a diciembre 2025/);
  assert.match(f, /Los otros 3 meses NO están adentro/, "hay que nombrar lo que queda AFUERA");
});

test("los meses del conjunto son la UNIÓN, no la suma: dos cuentas del mismo mes son UN mes", () => {
  const d = declararCobertura({ cobertura: mapaSintetico() });
  // 7 filas de cuenta en total (5 + 2) pero sólo 5 meses de calendario distintos.
  const filas = d.cuentas.reduce((s, c) => s + c.filas.length, 0);
  assert.equal(filas, 7);
  assert.equal(d.meses.n, 5, "sumar los meses por cuenta inflaría el alcance de la página");
});

test("el conteo de ilegibles NO se rinde si no se midió: un cero ahí sería 'no medí' disfrazado", () => {
  const cob = mapaSintetico();
  assert.equal(declararCobertura({ cobertura: cob }).ilegibles, null);
  assert.equal(declararCobertura({ cobertura: cob, legibilidadMedida: true }).ilegibles, 0);
});

test("huérfanos y archivos sin mes se DICEN en la tira, no se pierden", () => {
  const cob = mapaDeCobertura({
    archivos: [
      { cuenta: "banco-uno", periodo: "2025-11", sha: "s1", legible: "texto" },
      { cuenta: "banco-uno", periodo: null, sha: "s2", legible: "imagen" },
    ],
    shasIngeridos: new Set(["s1"]),
    ingeridosSinArchivo: [{ institucion: "banco-viejo", periodo: "2024-01" }],
    hasta: "2025-11",
  });
  const d = declararCobertura({ cobertura: cob });
  assert.equal(d.huerfanos, 1);
  assert.equal(d.sinPeriodo, 1);
  const html = bannerCobertura(d);
  assert.match(html, /1 cargado\(s\) ya no tienen su archivo en disco/);
  assert.match(html, /1 archivo\(s\) sin mes reconocible/);
});

// ── 3. HUECO ≠ CERO, a simple vista y por escrito ────────────────────────────────────
test("un mes sin documento se dibuja DISTINTO de uno cargado: clase, glifo y rótulo", () => {
  const d = declararCobertura({ cobertura: mapaSintetico() });
  const rej = rejillaDeMeses(d);

  // Tres estados, tres clases, tres glifos. Ninguno comparte marca con otro.
  assert.match(rej, /class="cob-mes e-cargado"/);
  assert.match(rej, /class="cob-mes e-en-disco"/);
  assert.match(rej, /class="cob-mes e-falta"/);
  assert.equal(new Set(Object.values(SIMBOLO_ESTADO)).size, 3, "dos estados con el mismo glifo son un estado");

  // 2025-10 no tiene archivo en banco-uno: tiene que salir NOMBRADO como hueco.
  assert.match(rej, /title="octubre 2025 · no hay documento: falta el dato, no es un cero"/);
  // Y el mes cargado, nombrado como cargado.
  assert.match(rej, /title="agosto 2025 · cargado a tus movimientos"/);
});

test("la leyenda dice, con esas palabras, que un mes sin documento no es un cero", () => {
  const rej = rejillaDeMeses(declararCobertura({ cobertura: mapaSintetico() }));
  assert.match(rej, /falta el dato, no es un cero/);
  for (const e of Object.keys(SIMBOLO_ESTADO)) {
    assert.ok(rej.includes(GLOSA_ESTADO[e]), `la leyenda no explica el estado ${e}`);
  }
});

test("el glifo va DENTRO de la celda: el color solo no sobrevive al gris ni al sol", () => {
  const rej = rejillaDeMeses(declararCobertura({ cobertura: mapaSintetico() }));
  for (const g of Object.values(SIMBOLO_ESTADO)) {
    assert.ok(rej.includes(`>${g}</span>`), `el glifo ${g} no está en el texto de la celda`);
  }
});

test("cada celda lleva aria-label además del title: el rótulo no depende de pasar el mouse", () => {
  const rej = rejillaDeMeses(declararCobertura({ cobertura: mapaSintetico() }));
  const celdas = rej.match(/<span class="cob-mes[^>]*>/g) || [];
  assert.equal(celdas.length, 7);
  for (const c of celdas) assert.match(c, /aria-label="/);
});

test("cada cuenta rinde su propio n/m: el total no tapa una cuenta entera sin cargar", () => {
  const d = declararCobertura({ cobertura: mapaSintetico() });
  const rej = rejillaDeMeses(d);
  assert.match(rej, /banco-uno <span class="cob-conteo">3\/5 meses cargados/);
  assert.match(rej, /banco-dos\/corriente <span class="cob-conteo">1\/2 meses cargados/);
});

// ── 4. el porcentaje no redondea hacia la mentira ────────────────────────────────────
test("pctTexto NUNCA dice 100% sobre algo incompleto (99.4% es 99%, y ese 1% es un mes)", () => {
  const arch = Array.from({ length: 200 }, (_, i) => {
    const anio = 2010 + Math.floor(i / 12);
    const mes = String((i % 12) + 1).padStart(2, "0");
    return { cuenta: "banco-uno", periodo: `${anio}-${mes}`, sha: `s${i}`, legible: "texto" };
  });
  // 199 de 200 cargados = 99.5% — que redondeado al entero más cercano sería 100%.
  const cob = mapaDeCobertura({
    archivos: arch,
    shasIngeridos: new Set(arch.slice(0, 199).map((a) => a.sha)),
    hasta: arch[arch.length - 1].periodo,
  });
  const d = declararCobertura({ cobertura: cob });
  assert.equal(d.nivel, "parcial");
  assert.ok(d.pct > 99, `pct real ${d.pct}`);
  assert.equal(pctTexto(d), "99%", "un 100% sobre 199/200 es la mentira tranquilizadora exacta");
});

test("100% se dice SÓLO cuando está completo de verdad", () => {
  const arch = [{ cuenta: "banco-uno", periodo: "2026-01", sha: "s1", legible: "texto" }];
  const d = declararCobertura({ cobertura: mapaDeCobertura({ archivos: arch, shasIngeridos: new Set(["s1"]), hasta: "2026-01" }) });
  assert.equal(d.nivel, "completa");
  assert.equal(pctTexto(d), "100%");
  assert.match(d.frase, /todos cargados/);
});

test("pctTexto sobre una declaración ciega es —, jamás un número", () => {
  assert.equal(pctTexto(declararCobertura({})), "—");
  assert.equal(pctTexto(null), "—");
});

// ── 5. la RUTA: de "me falta algo" a "ya lo cargué" ──────────────────────────────────
test("la tira SIEMPRE trae el comando de carga, también con cobertura completa", () => {
  const parcial = declararCobertura({ cobertura: mapaSintetico() });
  assert.match(bannerCobertura(parcial), /Para meter lo que falta/);
  assert.ok(bannerCobertura(parcial).includes(COMANDO_CARGAR));

  const arch = [{ cuenta: "banco-uno", periodo: "2026-01", sha: "s1", legible: "texto" }];
  const completa = declararCobertura({ cobertura: mapaDeCobertura({ archivos: arch, shasIngeridos: new Set(["s1"]), hasta: "2026-01" }) });
  // Esconder la ruta cuando todo está al día obliga a RECORDAR que existe, que es justo lo que
  // hoy hay que saber de memoria (`node scripts/cargar.mjs plan`).
  assert.ok(bannerCobertura(completa).includes(COMANDO_CARGAR), "la ruta no se esconde cuando todo está al día");
  assert.match(bannerCobertura(completa), /Cuando baje uno nuevo/);

  // Y hasta la tira CIEGA la trae: no saber cuánto falta no es motivo para no dar la puerta.
  assert.ok(bannerCobertura(declararCobertura({})).includes(COMANDO_CARGAR));
});

test("el comando entra en la terminal del capitán (mismo límite que el plan de huecos)", () => {
  // Una línea que no entra se pega igual y se PARTE en dos comandos. Es el defecto que
  // `ops/cargar.sh` existe para cerrar; emitir acá una línea larga lo reintroduciría.
  assert.ok(COMANDO_CARGAR.length <= LIMITE_COLUMNAS,
    `${COMANDO_CARGAR} mide ${COMANDO_CARGAR.length} col y el límite es ${LIMITE_COLUMNAS}`);
});

// ── 6. la tira no trae red, ni script, ni cifras ─────────────────────────────────────
test("la tira no referencia NADA externo y no lleva ni un <script>", () => {
  const html = bannerCobertura(declararCobertura({ cobertura: mapaSintetico() }));
  for (const p of ["http://", "https://", "src=", "@import", "url(", "<script", "<link", "<iframe", "fetch("]) {
    assert.ok(!html.includes(p), `la tira contiene "${p}"`);
  }
  // El detalle se abre con <details>, que es HTML: cero JavaScript, igual que el formulario.
  assert.match(html, /<details><summary>/);
});

test("la tira no puede rendir una cifra de dinero: el módulo no recibe ninguna", () => {
  const html = bannerCobertura(declararCobertura({ cobertura: mapaSintetico(), legibilidadMedida: true }));
  assert.ok(!/\$\s?\d/.test(html), "apareció algo con forma de monto en la tira de cobertura");
});

test("el nombre de una cuenta se ESCAPA: una carpeta con < o & no inyecta HTML", () => {
  const cob = mapaDeCobertura({
    archivos: [{ cuenta: '<img src=x>&"', periodo: "2026-01", sha: "s1", legible: "texto" }],
    shasIngeridos: new Set(),
    hasta: "2026-01",
  });
  const html = bannerCobertura(declararCobertura({ cobertura: cob }));
  assert.ok(!html.includes("<img src=x>"));
  assert.match(html, /&lt;img src=x&gt;&amp;&quot;/);
});

// ── 7. la frase es DERIVADA, no un segundo texto escrito a mano ──────────────────────
test("fraseDeCobertura es la MISMA que la declaración trae: no hay dos redacciones del hecho", () => {
  const d = declararCobertura({ cobertura: mapaSintetico() });
  assert.equal(d.frase, fraseDeCobertura(d));
  assert.ok(bannerCobertura(d).includes(d.frase.replace(/—/g, "—")));
});
