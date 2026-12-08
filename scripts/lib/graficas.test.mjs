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
  pesos, pesosCortos,
} from "./graficas.mjs";
import { CSS_GRAFICAS } from "./pagina-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// ── (1) SINTAXIS: la lib no importa dominio ni `node:fs` ────────────────────────────────────

test("(1) la lib importa SÓLO `pagina-local.mjs` — ni dominio, ni `node:*`", () => {
  const src = readFileSync(join(HERE, "graficas.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  const imports = [...src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gms)].map((x) => x[1]);
  assert.ok(imports.length >= 1, "no se leyó ni una importación: el test sería vacuo");
  assert.deepEqual([...new Set(imports)].sort(), ["./pagina-local.mjs"]);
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
  // La figura se dibuja ancha y angosta (el CSS elige una a ≤ 760 px): 2 segmentos × 2 dibujos.
  assert.equal(polys.length, 2 * 2, `esperaba 2 segmentos por dibujo (el null quiebra la línea), hay ${polys.length}`);
  for (const p of polys) {
    const pts = p.match(/points="([^"]*)"/)[1].trim();
    assert.equal(pts.includes("NaN"), false, "el hueco produjo un punto NaN");
  }
});

test("(4c) un mes entero incompleto se marca con una caja punteada (hueco), no se pinta liso", () => {
  const fig = svgBarrasApiladas({
    meses: ["2026-04", "2026-05"], series: [{ nombre: "a", color: "var(--acento)", datos: [100, 200] }],
    titulo: "b", montos: true, huecos: [{ indice: 1, motivo: "mes a medio ingerir" }],
  });
  assert.ok(fig.includes("mes a medio ingerir"), "el motivo del hueco no viajó al `<title>`");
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

test("pesos y pesosCortos formatean enteros sin aritmética de flotantes", () => {
  assert.equal(pesos(123456), "$1,234.56");
  assert.equal(pesos(-500), "−$5.00");
  assert.equal(pesosCortos(1200000), "$12k");
  assert.equal(pesosCortos(250000), "$2.5k");
  assert.equal(pesosCortos(9800), "$98");
});
