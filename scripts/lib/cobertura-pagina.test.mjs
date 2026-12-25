// tanda: rapida
// Tests de cobertura-pagina — la página que contesta «qué meses están adentro y cuáles no».
//
// TODO EL MATERIAL ES INVENTADO ACÁ. Ni la base del capitán ni un documento real entran: el
// mapa de cobertura se escribe a mano en este archivo y el plan sale de `planDeCarga`, que es
// PURO y recibe metadatos fabricados. Es la regla dura del repo, no una preferencia.
//
// Lo que se fija, y por qué cada cosa:
//   1. La rejilla reparte los meses en AÑOS y deja en blanco lo que no se exige — un cuarto
//      símbolo ahí inventaría una deuda documental que nadie tiene.
//   2. Los tres estados se distinguen POR GLIFO, no sólo por color: «en disco sin cargar» y
//      «no bajado» piden trabajos distintos, y confundirlos manda al capitán al portal del
//      banco por un documento que ya tiene.
//   3. Cada hueco sale con la línea que lo cierra, y esa línea es la de siempre (`ops/`),
//      medida contra el ancho de su terminal.
//   4. CIEGO ≠ VERDE: sin ledger la página NO rinde el porcentaje y lo dice.
//   5. Ni un monto, ni una referencia externa, ni un `<script>`.
//   6. Una cuenta con CERO cobertura se lee igual de bien que una llena.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { aniosDeCuenta, accionesPorCuenta, renderPaginaCobertura, MESES } from "./cobertura-pagina.mjs";
import { declararCobertura, SIMBOLO_ESTADO } from "./cobertura-declarada.mjs";
import { mapaDeCobertura } from "./cobertura.mjs";
import { planDeCarga, LIMITE_COLUMNAS, lineasQueExceden } from "./plan-de-carga.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const HOY = "2026-03-15";

// ── material INVENTADO ───────────────────────────────────────────────────────────────────
// Los DOCUMENTOS son inventados (nombre, mes, sha, forma del PDF); las INSTITUCIONES son
// claves de perfil reales, igual que en `plan-de-carga.test.mjs`. Tiene que ser así: el plan
// predice con los mismos guards que la ingesta, y con una carpeta imaginaria todos los
// documentos caerían en el mismo motivo y la página no probaría ninguna de sus tres salidas.
//
// `bbva` tiene lector y bloque de totales ⇒ sus documentos se ofrecen (por línea o por OCR).
// `bancomer/tarjeta-sintetica` es el emisor SINTÉTICO sin totales ⇒ espera un SEÑALAMIENTO, y
// además es la cuenta con CERO cargados: el caso que tiene que leerse igual de claro.
const sha = (n) => String(n).padStart(2, "0").repeat(32);
const SIN_TOTALES = "bancomer/tarjeta-sintetica";

function archivosInventados() {
  return [
    { cuenta: "bbva", institucion: "bbva", periodo: "2025-12", ruta: "x/1.pdf", sha: sha(1), legible: "texto" },
    { cuenta: "bbva", institucion: "bbva", periodo: "2026-01", ruta: "x/2.pdf", sha: sha(2), legible: "texto" },
    { cuenta: "bbva", institucion: "bbva", periodo: "2026-02", ruta: "x/3.pdf", sha: sha(3), legible: "imagen" },
    { cuenta: SIN_TOTALES, institucion: SIN_TOTALES, periodo: "2025-11", ruta: "y/1.pdf", sha: sha(4), legible: "texto" },
  ];
}

// Sólo el primero está "cargado": los demás están en disco, y a la segunda cuenta no le entró
// nada (0 de 4, con tres meses que ni siquiera están bajados).
const INGERIDOS = new Set([sha(1)]);

function declInventada({ ingeridos = INGERIDOS } = {}) {
  const cobertura = mapaDeCobertura({ archivos: archivosInventados(), shasIngeridos: ingeridos, hasta: "2026-02" });
  return declararCobertura({ cobertura, hasta: "2026-02", legibilidadMedida: true });
}

function planInventado({ ingeridos = INGERIDOS } = {}) {
  return planDeCarga({ archivos: archivosInventados().map((a) => ({ ...a, ingerido: ingeridos.has(a.sha) })) });
}

// ── 1. la rejilla ────────────────────────────────────────────────────────────────────────

test("la rejilla reparte los meses en AÑOS de doce casillas, en orden de calendario", () => {
  const anios = aniosDeCuenta([
    { periodo: "2025-11", estado: "cargado" },
    { periodo: "2025-12", estado: "en-disco" },
    { periodo: "2026-01", estado: "falta" },
  ]);
  assert.deepEqual(anios.map((a) => a.anio), ["2025", "2026"]);
  for (const a of anios) {
    assert.equal(a.celdas.length, 12, "un año no son doce casillas");
    assert.deepEqual(a.celdas.map((c) => c.mes), MESES, "los meses no están en orden de calendario");
  }
});

test("un mes fuera del rango exigible queda EN BLANCO, no como hueco", () => {
  const [a2025] = aniosDeCuenta([{ periodo: "2025-11", estado: "cargado" }]);
  assert.equal(a2025.celdas[10].estado, "cargado", "noviembre debería llevar su estado");
  // Enero a octubre de ese año NO son huecos: a esa cuenta no se le exigía nada todavía.
  // Pintarlos de `falta` inventaría diez meses de deuda documental.
  assert.deepEqual(a2025.celdas.slice(0, 10).map((c) => c.estado), Array(10).fill(null));
});

// ── 2. las acciones, repartidas por cuenta ───────────────────────────────────────────────

test("el plan se reparte POR CUENTA y cada ítem cae en la cuenta que dice su propio campo", () => {
  const acciones = accionesPorCuenta(planInventado());
  assert.ok(acciones.has("bbva") && acciones.has(SIN_TOTALES), "falta alguna cuenta");
  for (const [cuenta, acc] of acciones) {
    for (const i of [...acc.ingeribles, ...acc.porOcr]) {
      assert.ok(i.comando.includes(i.periodo), `la línea de ${cuenta} no nombra su mes`);
    }
  }
});

test("un documento que YA tiene puerta abierta no se lista además como bloqueo", () => {
  // Un PDF de imagen sigue contado en `detenidos` con su motivo `de-imagen` —así lo cuenta la
  // terminal— pero si además tiene línea de OCR, leerlo dos veces haría creer que hay dos
  // trabajos donde hay uno.
  const plan = planInventado();
  const acciones = accionesPorCuenta(plan);
  for (const [, acc] of acciones) {
    const conPuerta = new Set([...acc.ingeribles, ...acc.porOcr].map((i) => i.periodo));
    for (const o of [...acc.otros, ...acc.duplicados]) {
      assert.ok(!conPuerta.has(o.periodo), `${o.periodo} sale como bloqueo teniendo su línea`);
    }
  }
});

test("un plan vacío no revienta ni inventa cuentas", () => {
  assert.equal(accionesPorCuenta(null).size, 0);
  assert.equal(accionesPorCuenta(planDeCarga({ archivos: [] })).size, 0);
});

// ── 3. la página: lo que el capitán pidió ────────────────────────────────────────────────

function pagina(opts = {}) {
  return renderPaginaCobertura({ decl: declInventada(), plan: planInventado(), hoy: HOY, ...opts });
}

test("cada cuenta sale con su propia rejilla y sus conteos", () => {
  const html = pagina();
  for (const cuenta of ["bbva", SIN_TOTALES]) {
    assert.ok(html.includes(`<h3>${cuenta}</h3>`), `falta la tarjeta de ${cuenta}`);
  }
  assert.equal((html.match(/<section class="cuenta">/g) || []).length, 2);
});

test("los TRES estados se distinguen por GLIFO DENTRO DE LA CELDA, no sólo por color", () => {
  // El glifo tiene que estar en la CELDA, no sólo en la leyenda: el color solo no sobrevive a
  // una captura en gris, a un daltonismo ni a un teléfono al sol. Por eso se mira el contenido
  // de cada `<span class="c e-…">` — buscar el glifo en el HTML entero lo encontraría en la
  // leyenda y el test pasaría con las casillas vacías.
  const html = pagina();
  const celdas = [...html.matchAll(/<span class="c e-([a-z-]+)"[^>]*>([^<]*)<\/span>/g)];
  for (const [estado, glifo] of Object.entries(SIMBOLO_ESTADO)) {
    const suyas = celdas.filter((m) => m[1] === estado);
    assert.ok(suyas.length, `no hay ninguna casilla ${estado}`);
    assert.ok(suyas.every((m) => m[2] === glifo), `una casilla ${estado} salió sin su glifo`);
  }
});

test("«en disco sin cargar» y «no bajado» reciben acciones DISTINTAS", () => {
  const html = pagina();
  // El de disco entra por una línea de carga (o de OCR); el que no está bajado manda al portal
  // del banco. Si los dos dijeran lo mismo, la página haría perder el viaje.
  assert.match(html, /sh ops\/cargar\.sh /, "falta la línea que carga un mes que YA está en disco");
  assert.match(html, /sólo por OCR/, "un PDF de imagen tiene que decir que pide OCR");
  assert.match(html, /del portal del banco/, "un mes sin documento tiene que mandar al portal");
});

test("una cuenta con CERO cargados se lee igual de clara que una llena", () => {
  const html = pagina();
  const cero = html.slice(html.indexOf(`<h3>${SIN_TOTALES}</h3>`));
  const seccion = cero.slice(0, cero.indexOf("</section>"));
  assert.match(seccion, /<span class="n">0<\/span> cargado\(s\)/, "no dice que tiene cero cargados");
  assert.ok(seccion.includes('class="anio"'), "una cuenta vacía se quedó sin rejilla");
  assert.ok(seccion.includes('class="sigue"'), "una cuenta vacía se quedó sin qué hacer");
});

test("toda línea que la página ofrece PEGAR entra en la terminal del capitán", () => {
  const html = pagina();
  const comandos = [...html.matchAll(/<code>([^<]*)<\/code>/g)].map((m) => m[1]);
  assert.ok(comandos.length > 0, "la página no ofreció ni una línea");
  assert.deepEqual(lineasQueExceden(comandos), [], `alguna línea pasa de ${LIMITE_COLUMNAS} columnas y se partiría al pegarse`);
});

// ── 4. ciego ≠ verde ─────────────────────────────────────────────────────────────────────

test("sin ledger la página NO rinde el porcentaje, y dice por qué", () => {
  // Es el caso más peligroso de todos: sin ledger TODO cae a «en disco», así que la página
  // saldría impecable afirmando 0% cargado. El 0% de la banda es la NEGATIVA explicándose
  // ("un 0% acá sería falso"); lo que no puede aparecer es la AFIRMACIÓN — ni la frase de
  // cobertura ni el renglón de total con sus números.
  const html = pagina({ ledgerLeido: false });
  const conLedger = pagina();
  assert.match(html, /No pude leer el ledger/);
  assert.match(html, /TOTAL: sin decir/);
  assert.ok(!html.includes(declInventada().frase), "se afirmó la cobertura sobre un mapa ciego");
  assert.ok(!/TOTAL: <b>/.test(html), "se rindió el total sobre un mapa ciego");
  assert.ok(/TOTAL: <b>/.test(conLedger), "con ledger el total SÍ se rinde (si no, este test no mide nada)");
});

test("sin plan la página dibuja el mapa y declara que no hay líneas, en vez de callarse", () => {
  const html = renderPaginaCobertura({ decl: declInventada(), plan: null, hoy: HOY });
  assert.match(html, /No pude armar el plan de carga/);
  assert.ok(html.includes("<h3>bbva</h3>"), "el mapa tiene que salir igual");
});

test("sin mapa la página declara CEGUERA en vez de dibujar una rejilla vacía", () => {
  const html = renderPaginaCobertura({ decl: declararCobertura({}), plan: null, hoy: HOY });
  assert.match(html, /No puedo decir sobre cuántos documentos hablo/);
  assert.match(html, /TOTAL: sin decir/);
  assert.ok(!html.includes('class="anio"'), "dibujó rejilla sin mapa");
});

test("un `hoy` que no es una fecha se RECHAZA: una foto sin fecha no se puede fechar después", () => {
  assert.throws(() => renderPaginaCobertura({ decl: declInventada(), hoy: "marzo" }), /hoy debe ser/);
  assert.throws(() => renderPaginaCobertura({ decl: null, hoy: HOY }), /falta la declaración/);
});

// ── 5. privacidad y local-only ───────────────────────────────────────────────────────────

test("la página no lleva ni una cifra de dinero", () => {
  const html = pagina();
  assert.ok(!html.includes("$"), "apareció un signo de peso");
  assert.ok(!/\d{1,3}(,\d{3})+(\.\d{2})?/.test(html), "apareció algo con forma de importe");
  assert.ok(!/(?<!\d)\d{10,}(?!\d)/.test(html), "apareció algo con forma de número de cuenta");
});

test("la página no trae NADA de afuera y no lleva JavaScript", () => {
  const html = pagina();
  for (const prohibido of ["://", "src=", "@import", "url(", "<link", "<iframe", "fetch(", "XMLHttpRequest", "<script"]) {
    assert.ok(!html.includes(prohibido), `la página referencia algo externo: ${prohibido}`);
  }
});

test("la página declara su viewport: sin eso Safari maqueta a 980 px y la encoge", () => {
  assert.match(pagina(), /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test("el render es PURO: la lib no abre disco ni la base", () => {
  const fuente = readFileSync(join(HERE, "cobertura-pagina.mjs"), "utf8");
  for (const prohibido of ["node:fs", "node:child_process", "./ledger.mjs", "./ledger/", "openLedger", "readFileSync"]) {
    assert.ok(!fuente.includes(prohibido), `el render dejó de ser puro: usa ${prohibido}`);
  }
});

// ── 6. el cableado, contra un árbol SINTÉTICO ────────────────────────────────────────────

test("el CLI escribe la página desde el mismo mapa que imprime la terminal", () => {
  const raiz = mkdtempSync(join(tmpdir(), "cobertura-pagina-"));
  try {
    const est = join(raiz, "data", "estados_cuenta", "banco-inventado");
    mkdirSync(est, { recursive: true });
    for (const mes of ["2025-12", "2026-01"]) writeFileSync(join(est, `${mes}.pdf`), `documento sintetico ${mes}\n`);
    const salida = join(raiz, "cobertura.html");
    execFileSync(process.execPath, [
      "scripts/cargar.mjs", "pagina", "--raiz", raiz, "--db", join(raiz, "no-hay.sqlite"),
      "--hoy", HOY, "--salida", salida,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const html = readFileSync(salida, "utf8");
    assert.ok(html.includes("<h3>banco-inventado</h3>"), "la cuenta del árbol sintético no salió");
    assert.match(html, /No pude leer el ledger/, "sin ledger la página tiene que decirlo");
    assert.ok(!html.includes("$"), "se coló una cifra");
    assert.ok(!html.includes("://"), "se coló una referencia externa");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
