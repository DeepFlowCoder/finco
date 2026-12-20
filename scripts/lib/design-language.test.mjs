// FC-Entry 086: the shared pieces are served HTML. Keep the same ink, type and interaction
// contracts in either theme, including when a value is missing or falls outside the track.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chip, figure, ruler, tabs, CSS_KIT, CSS_PUERTA_DISENO, TOKENS_DE_COLOR } from "./pagina-local.mjs";
import { bloqueHueco, CSS_APP_LOCAL } from "./app-local/pantallas/marco.mjs";
import { notaProvisional } from "./pagos-pantalla.mjs";
import { renderPaginaCobertura } from "./cobertura-pagina.mjs";
import { svgLineas } from "./graficas.mjs";
import { paginaAplicar } from "./app-local/pantallas/aplicar.mjs";
import { paginaEntradaHogar } from "./hogar-pantalla.mjs";

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((channel) => {
    const v = parseInt(channel, 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

test("FC-086: small text reaches 4.5:1 and controls and ruler marks reach 3:1 in both themes", () => {
  const check = (ink, ground, minimum) => {
    for (const theme of [0, 1]) {
      const [a, b] = [ink, ground].map((name) => luminance(TOKENS_DE_COLOR[`t-${name}`][theme]));
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      assert.ok(ratio >= minimum, `${ink} on ${ground}, ${theme ? "dark" : "light"}: ${ratio}`);
    }
  };
  for (const ground of ["bg", "sup"]) {
    for (const ink of ["tinta", "suave", "acento", "acento-texto", "bien-texto", "ojo-texto", "mal-texto"]) check(ink, ground, 4.5);
    for (const edge of ["linea-fuerte", "ojo", "acento"]) check(edge, ground, 3);
  }
  for (const state of ["acento", "ojo", "mal"]) check(`${state}-texto`, `${state}-suave`, 4.5);
  check("tinta", "hundido", 4.5);
  check("sobre-acento", "acento", 4.5);
  for (const fill of ["acento", "ojo", "mal", "suave", "tinta"]) check(fill, "pista", 3);
});

test("FC-086: the app and the phone serve the same six type steps, spacing and corners", () => {
  for (const css of [CSS_APP_LOCAL, CSS_PUERTA_DISENO]) {
    const root = css.match(/:root\{([^}]+)\}/)[1];
    const tokens = Object.fromEntries(root.split(";").map((pair) => pair.split(":")));
    assert.deepEqual(["xs", "sm", "md", "lg", "xl", "2xl"].map((step) => tokens[`--t-${step}`]),
      [".8125rem", ".875rem", ".9375rem", "1.125rem", "1.5rem", "2.5rem"]);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((i) => tokens[`--sp-${i}`]), ["4px", "8px", "12px", "16px", "24px", "32px", "48px"]);
    assert.deepEqual([1, 2, 3].map((i) => tokens[`--r-${i}`]), ["6px", "10px", "14px"]);
    assert.equal(tokens["--ctl"], "44px");
    assert.match(css, /h1\{[^}]*font-size:1\.625rem;font-weight:600/);
  }
});

test("FC-086: a labelled ruler clamps the fill, its marker and the named marks together", () => {
  for (const [value, expected] of [[-5, 0], [62.5, 62.5], [140, 100]]) {
    const html = ruler({ value, label: "Ritmo de <mayo>", here: "Hoy", marks: [{ at: 50, text: "Mitad" }, { at: 105, text: "Tope" }] });
    assert.match(html, /role="img" aria-label="Ritmo de &lt;mayo&gt;"/);
    assert.ok(html.includes(`class="k-ruler-fill" style="width:${expected}%"`));
    assert.ok(html.includes(`style="left:${expected}%"><b>Hoy</b>`));
    assert.match(html, /left:50%"><b>Mitad<\/b>/);
    assert.match(html, /left:100%"><b>Tope<\/b>/);
  }
});

test("FC-086: an unknown measurement or tick never becomes a measured zero", () => {
  for (const value of [null, undefined, NaN, Infinity]) {
    assert.equal(ruler({ label: "Ritmo", value, here: "Hoy" }), "");
    const measured = ruler({ label: "Ritmo", value: 0, here: "Hoy", marks: [{ at: value, text: "Tope" }, { at: 0, text: "Inicio" }] });
    assert.doesNotMatch(measured, /Tope/);
    assert.match(measured, /left:0%"><b>Inicio<\/b>/);
    assert.match(measured, /left:0%"><b>Hoy<\/b>/);
  }
});

test("FC-086: the compact trend keeps the last date inside the axis and separates adjacent dates", () => {
  const dates = ["abr 2026", "may 2026", "jun 2026", "jul 2026", "ago 2026", "sep 2026", "oct 2026", "nov 2026", "dic 2026", "ene 2027", "feb 2027", "mar 2027"];
  const html = svgLineas({ meses: dates, etiquetas: dates, titulo: "Movimientos por mes",
    lineas: [{ nombre: "Movimientos", color: "var(--tinta)", datos: [11, 15, 8, 16, 17, 22, 16, 18, 13, 12, 9, 14] }] });
  const svg = html.match(/<svg class="gv" data-ancho="280"[^>]*>(.*?)<\/svg>/s)[1];
  const labels = [...svg.matchAll(/<text x="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]+)<\/text>/g)].filter((m) => dates.includes(m[3]));
  assert.ok(labels.length >= 2);
  assert.equal(labels.at(-1)[3], dates.at(-1));
  assert.equal(labels.at(-1)[2], "end");
  for (let i = 1; i < labels.length; i++) assert.ok(Number(labels[i][1]) - Number(labels[i - 1][1]) >= 60);
  assert.equal(svg.match(/points="([^"]+)"/)[1].split(" ").length, dates.length);
});

test("FC-086: applying changes highlights only the action available at this stage", () => {
  const aplicado = { estado: "sin-registro" };
  const acuse = { categorizadas: 3, total: 4, cobertura: .75, por_dinero: { cargos: .75, abonos: 1 }, overrides: { aplicados: 1 } };
  for (const [simulacion, label] of [[null, "probar (no escribe nada)"], [{ ok: false, huecos: [] }, "probar otra vez"],
    [{ ok: true, acuse }, "✓ aplicar al libro"]]) {
    const page = paginaAplicar({ aplicado, simulacion });
    const actions = [...page.matchAll(/<button class="k-boton is-filled" type="submit">([^<]+)<\/button>/g)];
    assert.deepEqual(actions.map((m) => m[1]), [label]);
  }
});

test("FC-086: household entry highlights the code submission on the first attempt and on retry", () => {
  for (const page of [paginaEntradaHogar(), paginaEntradaHogar("sin-sesion")]) {
    const buttons = [...page.matchAll(/<button\b([^>]*)>([^<]+)<\/button>/g)];
    assert.deepEqual(buttons.filter(([, attrs]) => /\bis-filled\b/.test(attrs)).map((m) => m[2]), ["Entrar"]);
  }
});

test("FC-086: a figure keeps its basis and optional provenance; each state has a sign and a word", () => {
  const html = figure({ label: "Días", value: "4", basis: "Desde el corte de <mayo>", stamp: "calculado" });
  assert.match(html, />Días <span class="k-stamp">calculado<\/span><\/p><p class="k-figure-n">4<\/p><p class="k-figure-b">Desde el corte de &lt;mayo&gt;<\/p>/);
  assert.doesNotMatch(figure({ label: "Días", value: "0", basis: "Hoy" }), /k-stamp/);
  const signs = new Set();
  for (const [state, word] of [["ok", "Al día"], ["warn", "Por revisar"], ["bad", "Vencido"], ["", "Pendiente"]]) {
    const rendered = chip(word, state);
    assert.ok(rendered.endsWith(`</svg>${word}</span>`));
    signs.add(rendered.match(/<svg [^>]*aria-hidden="true">(.+)<\/svg>/)[1]);
  }
  assert.equal(signs.size, 4);
});

test("FC-086: the active tab is an underlined link; a zero count is not a missing count", () => {
  const html = tabs("Vista", [{ text: "Por mes", href: "?p=mes&de=todo", count: 0, current: true }, { text: "Por semana", href: "?p=semana" }]);
  assert.match(html, /href="\?p=mes&amp;de=todo" aria-current="page">Por mes <span class="k-count">0<\/span><\/a><a href="\?p=semana">Por semana<\/a>/);
  assert.match(CSS_KIT, /\.k-selector a\{[^}]*border-bottom:2px solid transparent/);
  assert.match(CSS_KIT, /\.k-selector a\[aria-current\]\{[^}]*border-bottom-color:var\(--t-acento\)/);
  assert.doesNotMatch(CSS_KIT, /\.k-selector[^{]*\{[^}]*background:/);
});

test("FC-086: a gap keeps its sign, plain-language label and explanation together", () => {
  const html = bloqueHueco({ clase: "simulacion-caducada", glosa: "Vuelve a simular." });
  assert.match(html, /<span class="clase">↻ Cambió mientras mirabas<\/span>: Vuelve a simular\./);
  assert.match(CSS_APP_LOCAL, /\.marca-hueco \.clase\{[^}]*white-space:nowrap/);
});

test("FC-086: singular agreement applies only to one, never to zero or an unknown publication margin", () => {
  for (const [n, rows, days] of [[0, "0 filas provisionales", "días"], [1, "1 fila provisional", "día"], [3, "3 filas provisionales", "días"]]) {
    const note = notaProvisional({ provisional: true, n_provisional: n });
    assert.ok(note.includes(`${rows} (`));
    assert.ok(note.includes(n === 1 ? "no viene de un estado de cuenta ni entra" : "no vienen de un estado de cuenta ni entran"));
    assert.ok(coverage(n).includes(`<b>${n}</b> ${days} de publicación`));
  }
  assert.ok(coverage(null).includes("<b>?</b> días de publicación"));
});

function coverage(margenDias) {
  return renderPaginaCobertura({ hoy: "2026-10-01", decl: { conocida: true, cuentas: [], hasta: "2026-08", margenDias } });
}
