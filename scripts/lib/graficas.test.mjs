// Tests de `graficas.mjs` (plan §6, PR-3). Lo que se falsea: la lib es PURA (ni dominio ni
// `node:fs`); las figuras no traen nada de afuera (la promesa de `pagina-local`); los montos se
// ENMASCARAN con `montos=false` (ni un `$` ni un dígito); y un hueco se dibuja como HUECO — barra
// punteada «sin dato», quiebre en la línea, banda ausente — jamás se rellena con un cero.
// Material SINTÉTICO; ningún test lee `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  svgBarrasApiladas, svgLineas, svgBarrasHorizontales, svgPresupuestoDiario, figuraVacia,
  pesosCortos,
} from "./graficas.mjs";
import { CSS_GRAFICAS, ANCHOS_DE_GRAFICA } from "./pagina-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// ── (1) SINTAXIS: la lib no importa dominio ni `node:fs` ────────────────────────────────────

test("(1) the lib imports only `pagina-local.mjs`, the money formatter and the date wording leaf: no domain, no `node:*`", () => {
  const src = readFileSync(join(HERE, "graficas.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  const imports = [...src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gms)].map((x) => x[1]);
  assert.ok(imports.length >= 1, "no se leyó ni una importación: el test sería vacuo");
  assert.deepEqual([...new Set(imports)].sort(), ["./fecha-palabras.mjs", "./pagina-local.mjs", "./pesos.mjs"]);
  assert.equal(/\bimport\s*\(|\brequire\s*\(/.test(src), false, "la lib carga módulos dinámicamente");
});

// ── (2) la promesa de `pagina-local`: sin script, src=, ://, url(, ni link ──────────────────

test("(2) ninguna figura trae algo de afuera, con y sin montos", () => {
  const casos = [
    svgBarrasApiladas({ meses: ["2026-04", "2026-05"], series: [{ nombre: "necesario", color: "var(--acento)", datos: [100, 200] }], titulo: "barras", montos: true }),
    svgLineas({ meses: ["2026-04", "2026-05"], lineas: [{ nombre: "deuda", color: "var(--tinta)", datos: [100, 50] }], titulo: "línea", montos: true }),
    svgBarrasHorizontales({ filas: [{ nombre: "A", total: 100, msi: 0, color: "var(--alarma)" }], titulo: "h", montos: true }),
    svgPresupuestoDiario({ porDia: { 1: 10 }, dias: 30, tope: 500, titulo: "diario", montos: true }),
    figuraVacia({ titulo: "vacía", motivo: "sin datos" }),
  ];
  const externo = /<(script|link)\b|\bsrc\s*=|:\/\/|url\s*\(/i;
  for (const c of casos) assert.equal(externo.test(c), false, `trae algo de afuera: ${c.slice(0, 80)}`);
});

test("(2b) la hoja de las figuras no trae nada de afuera", () => {
  assert.equal(/<(script|link)\b|\bsrc\s*=|:\/\/|url\s*\(/i.test(CSS_GRAFICAS), false);
});

// ── (3) los montos se ENMASCARAN: `montos=false` deja fuera TODO peso y dígito ───────────────

test("(3) con `montos=false` no sale ni un `$`: toda cifra va enmascarada", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-04"], series: [{ nombre: "necesario", color: "var(--acento)", datos: [12345] }],
    linea: { nombre: "ingreso", color: "var(--tinta)", datos: [23456] }, titulo: "x", montos: false,
  });
  assert.equal(/\$/.test(fig), false, "salió un signo de pesos con montos=false");
  assert.ok(fig.includes("·····"), "la máscara no apareció");
});

test("(3b) control positivo: con `montos=true` sí salen cifras", () => {
  const fig = svgBarrasApiladas({ meses: ["2026-04"], series: [{ nombre: "a", color: "var(--tinta)", datos: [12345] }], titulo: "x", montos: true });
  assert.ok(/\$\d/.test(fig), "no salió ni un peso con montos=true");
});

// ── (4) UN HUECO SE DIBUJA HUECO, nunca se rellena ──────────────────────────────────────────

test("(4a) una deuda sin dato sale «sin dato» con barra punteada, jamás una barra de cero", () => {
  const fig = svgBarrasHorizontales({
    filas: [{ nombre: "Tarjeta A", total: 5000, msi: 0, color: "var(--alarma)" },
             { nombre: "Tarjeta B", total: null, msi: null, color: "var(--alarma)" }],
    titulo: "deuda", montos: true,
  });
  assert.ok(fig.includes("sin dato"), "el hueco no dice «sin dato»");
  assert.ok(/stroke-dasharray="4 3"/.test(fig), "el hueco no se dibuja con barra punteada");
  // La fila SIN dato no puede llevar su `<title>` de monto: un cero pintado diría «pagada».
  assert.equal(/Tarjeta B: \$\d/.test(fig), false, "el hueco se rellenó con una cifra");
});

test("(4b) un dato ausente en una línea QUIEBRA la línea: no hay puente entre los vecinos", () => {
  const fig = svgLineas({ meses: ["m1", "m2", "m3", "m4"], lineas: [{ nombre: "deuda", color: "var(--tinta)", datos: [100, null, 80, 60] }], titulo: "l", montos: true });
  // Dos segmentos (m1 solo; m3–m4), cada uno su `<polyline>`: no se unen m1 con m3.
  const polys = fig.match(/<polyline[^>]*points="([^"]*)"/g) ?? [];
  // La figura se dibuja una vez por ancho (el CSS elige una): 2 segmentos × un dibujo por ancho.
  assert.equal(polys.length, 2 * ANCHOS_DE_GRAFICA.length, `esperaba 2 segmentos por dibujo (el null quiebra la línea), hay ${polys.length}`);
  for (const p of polys) {
    const pts = p.match(/points="([^"]*)"/)[1].trim();
    assert.equal(pts.includes("NaN"), false, "el hueco produjo un punto NaN");
  }
});

test("(4c) un mes sin estado es un tramo corto punteado rotulado «sin estado», jamás una barra llena ni un cero", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-04", "2026-05", "2026-06"], series: [{ nombre: "a", color: "var(--acento)", datos: [null, 100, 200] }],
    titulo: "b", montos: true, huecos: [{ indice: 0, motivo: "sin movimientos cargados" }],
  });
  assert.ok(fig.includes("sin movimientos cargados"), "el motivo del hueco no viajó al `<title>`");
  assert.ok(fig.includes(">sin estado<"), "el hueco no se dice con palabras");
  const dibujo = /<svg [^>]*data-ancho="623"[\s\S]*?<\/svg>/.exec(fig)[0];
  const tramo = /<rect [^>]*height="16"[^>]*stroke-dasharray/.exec(dibujo);
  assert.ok(tramo, "el mes sin estado no es un tramo punteado de 16 unidades");
  assert.equal((dibujo.match(/<rect[^>]*fill="var\(--acento\)"/g) ?? []).length, 2, "el mes sin estado pintó una barra");
});

test("(4c2) un mes a medio ingerir conserva sus barras y lleva un contorno punteado, sin la palabra «sin estado»", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-04", "2026-05"], series: [{ nombre: "a", color: "var(--acento)", datos: [100, 200] }],
    titulo: "b", montos: true, huecos: [{ indice: 1, motivo: "a medio ingerir" }],
  });
  assert.ok(fig.includes("a medio ingerir"));
  assert.equal(fig.includes(">sin estado<"), false);
  assert.equal(/<svg [^>]*data-ancho="623"[\s\S]*?<\/svg>/.exec(fig)[0].match(/<rect[^>]*fill="var\(--acento\)"/g).length, 2);
});

test("(4d) un tope ausente NO inventa la banda ±15%: se declara «tope sin declarar»", () => {
  const fig = svgPresupuestoDiario({ porDia: { 1: 100, 2: 50 }, dias: 30, tope: null, titulo: "diario", montos: true });
  assert.ok(fig.includes("tope sin declarar"), "la ausencia del tope no se declaró");
  assert.equal(/<polygon/.test(fig), false, "se dibujó la banda con un tope inexistente");
  // El acumulado SÍ se dibuja: lo medido no se tira por falta de tope.
  assert.ok(/<polyline[^>]*stroke="var\(--t-cut\)"/.test(fig), "el gasto acumulado no se dibujó (con el color «recortable» del tablero)");
});

test("(4e) sin ningún dato la figura se declara vacía, no se dibuja un eje con ceros", () => {
  const fig = svgBarrasApiladas({ meses: [], series: [], titulo: "nada", montos: true });
  assert.ok(fig.includes("⊘ sin datos"), "la figura vacía no declara su hueco");
  assert.equal(/<svg/.test(fig), false, "la figura vacía dibujó un eje");
});

// ── (5) LA FORMA DEL DISEÑO (PR 4): sin título repetido, meses «may», rótulos directos ────────

test("(5a) sinTitulo quita el figcaption pero la figura sigue nombrada por su aria-label", () => {
  const fig = svgBarrasApiladas({ meses: ["2026-05"], series: [{ nombre: "a", color: "var(--tinta)", datos: [100] }], titulo: "La gráfica", montos: true, sinTitulo: true });
  assert.equal(fig.includes("<figcaption>"), false, "el título repetido siguió");
  assert.ok(fig.includes('aria-label="La gráfica"'), "el nombre accesible se perdió");
  const vacia = figuraVacia({ titulo: "Vacía", motivo: "sin datos", sinTitulo: true });
  assert.equal(vacia.includes("<figcaption>"), false);
});

test("(5a2) svgLineas con sinTitulo (PR 5, «El camino»): sin figcaption, nombrada por su aria-label; sin la bandera, el título sigue", () => {
  const base = { meses: ["2026-05", "2026-06"], lineas: [{ nombre: "deuda", color: "var(--tinta)", datos: [100, 50] }], titulo: "La línea", montos: true };
  const sin = svgLineas({ ...base, sinTitulo: true });
  assert.equal(sin.includes("<figcaption>"), false, "el título repetido siguió");
  assert.ok(sin.includes('aria-label="La línea"'), "el nombre accesible se perdió");
  assert.ok(svgLineas(base).includes("<figcaption>La línea</figcaption>"), "el default cambió");
});

test("(5b) el mes en curso va al 55 % con «*» y sin caja punteada; las etiquetas cortas reemplazan «26-05»", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-09", "2026-10"], series: [{ nombre: "a", color: "var(--tinta)", datos: [100, 200] }],
    titulo: "t", montos: true, etiquetas: ["sep", "oct"], actuales: [1],
  });
  assert.ok(fig.includes(">sep<") && fig.includes(">oct*<"), "las marcas del eje no son las del diseño");
  assert.ok(fig.includes('opacity="0.55"'), "el mes en curso no va al 55 %");
  assert.equal(/stroke-dasharray="4 3"/.test(fig), false, "el mes en curso llevó caja punteada");
});

test("FINC-61 · without its own labels the month axis says the month in words, never a trimmed «26-10»", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-09", "2026-10"], series: [{ nombre: "a", color: "var(--tinta)", datos: [100, 200] }],
    titulo: "t", montos: true,
  });
  assert.ok(fig.includes(">sep 2026<") && fig.includes(">oct 2026<"), "the axis marks are not months in words");
  assert.doesNotMatch(fig, />26-\d\d</);
});

test("(5c) la línea con etiqueta se ROTULA en el SVG y sale de la leyenda; el rótulo se enmascara con montos=false", () => {
  const base = { meses: ["2026-09", "2026-10"], series: [{ nombre: "a", color: "var(--tinta)", datos: [100, 200] }], titulo: "t" };
  const con = svgBarrasApiladas({ ...base, montos: true, linea: { nombre: "Ingreso (registro de hoy)", color: "var(--tinta)", datos: [300, 300], etiqueta: "ingreso $3" } });
  assert.ok(con.includes(">ingreso $3</text>"), "el rótulo directo no se dibujó");
  assert.equal(/class="ley">[^<]*Ingreso/.test(con), false, "la línea rotulada siguió en la leyenda");
  const sin = svgBarrasApiladas({ ...base, montos: false, linea: { nombre: "Ingreso (registro de hoy)", color: "var(--tinta)", datos: [300, 300], etiqueta: "ingreso $3" } });
  assert.equal(sin.includes("ingreso $3"), false, "el rótulo salió con montos=false");
});

test("(5d) los rótulos directos del acumulado: «hoy · $X» con su punto y «tope <nivel> $Y», sin leyenda; se enmascaran con montos=false", () => {
  const con = svgPresupuestoDiario({ porDia: { 1: 100, 2: 50 }, dias: 30, hastaDia: 6, tope: 500, titulo: "t", montos: true, rotuloHoy: "hoy · $2", rotuloTope: "tope moderado $5" });
  assert.ok(con.includes(">hoy · $2</text>") && con.includes(">tope moderado $5</text>"), "faltan los rótulos");
  assert.ok(/<circle[^>]*r="4"/.test(con), "el punto de «hoy» no se dibujó");
  assert.equal(con.includes('class="leyenda"'), false, "la leyenda siguió");
  const sin = svgPresupuestoDiario({ porDia: { 1: 100 }, dias: 30, tope: 500, titulo: "t", montos: false, rotuloHoy: "hoy · $2", rotuloTope: "tope moderado $5" });
  assert.equal(/\$\d/.test(sin), false, "un rótulo con cifra salió con montos=false");
  // Sin tope no hay «tope $Y»: la ausencia se declara, jamás se inventa.
  const sinTope = svgPresupuestoDiario({ porDia: { 1: 100 }, dias: 30, tope: null, titulo: "t", montos: true, rotuloTope: "tope moderado $5" });
  assert.equal(sinTope.includes("tope moderado $5"), false, "se rotuló un tope que no existe");
  assert.ok(sinTope.includes("tope sin declarar"));
});

// ── formato: aritmética entera, sin flotantes ───────────────────────────────────────────────

test("pesosCortos writes a short axis label from whole centavos", () => {
  assert.equal(pesosCortos(1200000), "$12k");
  assert.equal(pesosCortos(250000), "$2.5k");
  assert.equal(pesosCortos(9800), "$98");
});

// ── (6) EL TEXTO A LA ESCALA: un dibujo por ancho, rótulos con cifra de un juez ─────────────────

const MESES = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
const DATOS = (v) => MESES.map((_, i) => (i < 2 ? null : i === 5 ? 200_000 : v));
const base = () => ({
  meses: MESES, etiquetas: ["may", "jun", "jul", "ago", "sep", "oct"], actuales: [5], montos: true, titulo: "Ingreso contra gasto",
  series: [{ nombre: "Necesario", color: "var(--t-nec)", datos: DATOS(1_750_000) }],
  linea: { nombre: "Ingreso", color: "var(--tinta)", datos: MESES.map(() => 6_000_000), etiqueta: "Ingreso $60,000" },
  huecos: [{ indice: 0, motivo: "sin movimientos cargados" }, { indice: 1, motivo: "sin movimientos cargados" }],
});

test("(6a) cada gráfica se dibuja una vez por ancho, con viewBox = ancho (escala 1: el texto no se agranda ni se encoge)", () => {
  for (const fig of [svgBarrasApiladas(base()), svgLineas({ meses: MESES, lineas: [{ nombre: "d", color: "var(--tinta)", datos: [5, 4, 3, 2, 1, 0] }], titulo: "l", montos: true })]) {
    const dibujos = [...fig.matchAll(/<svg class="gv" data-ancho="(\d+)" viewBox="0 0 (\d+) /g)];
    assert.deepEqual(dibujos.map((d) => Number(d[1])), [...ANCHOS_DE_GRAFICA]);
    for (const d of dibujos) assert.equal(d[1], d[2], "el viewBox no mide su ancho");
  }
  // Cada paso agranda como mucho 11 %: 14 px de texto fuerte quedan ≤ 15.6 px dentro del contenedor.
  ANCHOS_DE_GRAFICA.slice(1).forEach((w, i) => assert.ok(w / ANCHOS_DE_GRAFICA[i] <= 1.11 + 1e-9, `${ANCHOS_DE_GRAFICA[i]}→${w} agranda más de 11 %`));
});

test("(6b) la hoja muestra exactamente un dibujo por ancho de contenedor", () => {
  for (const w of ANCHOS_DE_GRAFICA) assert.ok(CSS_GRAFICAS.includes(`svg.gv[data-ancho="${w}"]{display:block`), `falta la regla del ancho ${w}`);
  assert.equal((CSS_GRAFICAS.match(/@container/g) ?? []).length, ANCHOS_DE_GRAFICA.length);
});

test("(6c) el rótulo del ingreso y el del gasto dicen su cifra; la anotación usa la cifra que le llegó, sin calcularla", () => {
  const fig = svgBarrasApiladas({ ...base(), rotuloGasto: true, anotacion: { cifra: "≈ $42,500", texto: "para pagar deudas este mes" } });
  const dibujo = /<svg [^>]*data-ancho="623"[\s\S]*?<\/svg>/.exec(fig)[0];
  assert.ok(dibujo.includes(">Ingreso $60,000<"));
  assert.ok(dibujo.includes(">$17,500 al mes<"), "el gasto mensual no se rotula sobre su barra");
  assert.ok(dibujo.includes(">≈ $42,500<"), "la anotación no lleva la cifra del juez");
  assert.equal([...dibujo.matchAll(/≈|\$4\d,\d{3}/g)].length, 4, "la cifra de la brecha sólo aparece donde la puso quien llama (texto y título)");
});

test("(6d) sin cifra de juez no hay anotación; sin montos no sale ninguna cifra", () => {
  const sin = svgBarrasApiladas({ ...base(), rotuloGasto: true });
  assert.equal(sin.includes("≈"), false);
  assert.equal(/stroke="var\(--acento\)" stroke-width="1.5"/.test(sin), false, "se dibujó el corchete sin cifra");
  const mudo = svgBarrasApiladas({ ...base(), montos: false, rotuloGasto: true, anotacion: { cifra: "≈ $42,500", texto: "x" } });
  assert.equal(/\$\d/.test(mudo), false, "el modo sin montos dejó pasar una cifra");
});

test("(6e) un mes en curso conserva su marca (55 %, «*») y dice su monto", () => {
  const dibujo = /<svg [^>]*data-ancho="623"[\s\S]*?<\/svg>/.exec(svgBarrasApiladas(base()))[0];
  assert.ok(dibujo.includes('opacity="0.55"'));
  assert.ok(dibujo.includes(">oct*<"));
  assert.ok(dibujo.includes(">$2,000<"));
});

test("(6f) como mucho cuatro marcas de eje, con una escala redonda", () => {
  const dibujo = /<svg [^>]*data-ancho="623"[\s\S]*?<\/svg>/.exec(svgBarrasApiladas(base()))[0];
  const marcas = [...dibujo.matchAll(/text-anchor="end" fill="var\(--suave\)">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(marcas, ["$0", "$20k", "$40k", "$60k"]);
});

test("(6g) el monto de un mes en curso que llega a la línea no se imprime sobre el rótulo de la línea", () => {
  // «Tu gasto», 1100 px: el mes provisional de julio llega a «tu media» y su monto caía sobre el rótulo.
  const fig = svgBarrasApiladas({
    meses: ["2026-07", "2026-08"], etiquetas: ["jul", "ago"], actuales: [0], montos: true, titulo: "Tu gasto",
    series: [{ nombre: "Necesario", color: "var(--t-nec)", datos: [2_188_900, 2_188_900] }],
    linea: { nombre: "tu media", color: "var(--tinta)", datos: [2_188_900, 2_188_900], etiqueta: "tu media $21,889" },
  });
  const dibujo = /<svg [\s\S]*?<\/svg>/.exec(fig)[0];
  const yDe = (re) => Number(re.exec(dibujo)[1]);
  const yRotulo = yDe(/<text class="g-r" x="[\d.]+" y="([\d.]+)"[^>]*>tu media/);
  const yMonto = yDe(/<text x="[\d.]+" y="([\d.]+)" text-anchor="middle" fill="var\(--suave\)">\$21,889</);
  assert.ok(Math.abs(yRotulo - yMonto) >= 16, `el rótulo (${yRotulo}) y el monto (${yMonto}) se pisan`);
});
