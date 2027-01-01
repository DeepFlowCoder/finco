// pagina-local — el ESQUELETO compartido de las páginas que el receptor sirve. PURO.
//
// POR QUÉ EXISTE. El repo tiene DOS superficies web y las dos tienen que cumplir la misma
// promesa: **la página no trae NADA de afuera**. Cero `<script>`, cero `<link>`, cero `src=`,
// cero `url(`, cero `://`. Una tipografía remota delataría la visita a un tercero, que es
// exactamente el canje que el capitán rechazó el 2026-09-05.
//
// Esa promesa no se puede sostener con dos hojas de estilo. Dos copias del mismo CSS se
// separan, y la que se queda atrás es la que un día estrena un `url(...)` que nadie miró: el
// test de la superficie que sí se revisa seguiría verde. Por eso el CSS, el escape y el
// esqueleto viven ACÁ, una vez, y las dos páginas los importan.
//
// Keep inputs at 16 px: on iOS a smaller size zooms the page on focus. The standalone
// form keeps its 48 px controls; in the local app the shared target starts at 44 px.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapa texto para meterlo en HTML. Todo lo que viene de fuera pasa por acá. */
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

// Keep one [light, dark] pair per colour: a separate chart palette once drew the same
// category in two different colours on the dashboard and in its legend (receipt 0305).
export const TOKENS_DE_COLOR = Object.freeze({
  "t-bg": ["#f3f5f4", "#101614"], // papel
  "t-sup": ["#ffffff", "#18201d"], // superficie
  "t-tinta": ["#17201d", "#e6ece9"],
  "t-suave": ["#5b6862", "#9aa9a2"],
  "t-linea": ["#dde3e0", "#2a3531"],
  "t-acento": ["#0f7a5c", "#3fc59a"],
  "t-acento-suave": ["#d6ede5", "#1d3a31"],
  "t-nec": ["#2a5fc0", "#3f72d0"], // necesario
  "t-cut": ["#b86a00", "#c8841c"], // recortable
  "t-mix": ["#b066e0", "#b383e8"], // mixto
  "t-unk": ["#9aa6a1", "#6d7a75"], // sin categoría
  "t-deu": ["#b23b3b", "#e46a6a"], // deuda revolvente
  "t-bien": ["#1f8a4c", "#4cc47f"],
  "t-ojo": ["#b7791f", "#e2a64a"],
  "t-mal": ["#b23b3b", "#e46a6a"],
  // Helper colours of the shared design base (FC-Entry 086). Use dedicated inks for text on soft
  // grounds: a colour that works as a mark need not meet text contrast there.
  "t-hundido": ["#e9edeb", "#0c1210"], // the ground of a neutral chip
  "t-pista": ["#eaeeec", "#243029"], // the empty part of a ruler or a bar
  "t-linea-fuerte": ["#7a8781", "#63716b"], // a control's border, 3:1 against paper and surface
  "t-sobre-acento": ["#ffffff", "#0b1512"], // text on the accent
  "t-acento-texto": ["#0c6a50", "#5fd2ab"],
  "t-bien-texto": ["#17703d", "#6ad395"],
  "t-ojo-suave": ["#f7eedc", "#352b17"],
  "t-ojo-texto": ["#85560f", "#ecb862"],
  "t-mal-suave": ["#f7e3e3", "#3a1f1f"],
  "t-mal-texto": ["#9c2f2f", "#f08585"],
});

/** Los tokens de categoría de gasto: sólo en gráficas, siempre con leyenda. */
export const TOKENS_DE_CATEGORIA = Object.freeze(["t-nec", "t-cut", "t-mix", "t-unk", "t-deu"]);

// The type stacks are SYSTEM stacks close to the approved prototype's: a remote font would give the
// visit away. `t-cifra` is the face of amounts and dates: the reading stack since FC-Entry 086, a
// token of its own so that choice lives on one line. `t-mono` is left for what is typed or copied
// character by character: code, a pasted text, a file name, a pairing code.
const FAMILIAS = Object.freeze({
  "t-display": `"Avenir Next","Futura","Segoe UI Variable Display","Helvetica Neue",system-ui,sans-serif`,
  "t-cuerpo": `"Helvetica Neue","Segoe UI",system-ui,-apple-system,sans-serif`,
  "t-cifra": `var(--t-cuerpo)`,
  "t-mono": `ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace`,
});

// The shared scale: six type sizes (13, 14, 15, 18, 24
// and 40 px at a 16 px root; nothing is smaller), seven gaps, three corners (tag, control, panel) and
// the height of anything pressable. Sizes are in rem so they follow the reader's text size.
export const SCALE = Object.freeze({
  "t-xs": ".8125rem", "t-sm": ".875rem", "t-md": ".9375rem", "t-lg": "1.125rem", "t-xl": "1.5rem", "t-2xl": "2.5rem",
  "sp-1": "4px", "sp-2": "8px", "sp-3": "12px", "sp-4": "16px", "sp-5": "24px", "sp-6": "32px", "sp-7": "48px",
  "r-1": "6px", "r-2": "10px", "r-3": "14px",
  "ctl": "44px",
});

/**
 * The token declarations under `selector`, light and, by `prefers-color-scheme`, dark. `familias`
 * adds the type stacks and the scale; `extra` goes last in the light block (the aliases).
 */
export function declararTokens(selector, { nombres = Object.keys(TOKENS_DE_COLOR), familias = false, extra = "" } = {}) {
  const tema = (i) => nombres.map((n) => `--${n}:${TOKENS_DE_COLOR[n][i]}`).join(";");
  const letras = familias ? `;${Object.entries({ ...FAMILIAS, ...SCALE }).map(([n, v]) => `--${n}:${v}`).join(";")}` : "";
  return `${selector}{${tema(0)}${letras}${extra ? `;${extra}` : ""}}
@media (prefers-color-scheme:dark){${selector}{${tema(1)}}}`;
}

/** `one` when the count is exactly 1, `many` otherwise (Spanish says «0 días»). Only the words: the caller writes the number. */
export const plural = (n, one, many) => (Number(n) === 1 ? one : many);

const SEPARAR_MILES = /\B(?=(\d{3})+(?!\d))/g;

/** Un agregado en pesos, SIN centavos (`$6,000`): las cifras del diseño son redondas (D1 = a). */
export function pesosRedondos(centavos) {
  const abs = Math.round(Math.abs(centavos) / 100);
  // A negative that rounds to $0 carries no sign: «−$0» is not a figure (the same rule as `pesos` in pagos-pantalla).
  return `${centavos < 0 && abs > 0 ? "−" : ""}$${String(abs).replace(SEPARAR_MILES, ",")}`;
}

// Lo propio de las FIGURAS (lib/graficas.mjs, plan §6). Vive ACÁ porque
// lo comparten DOS superficies (la puerta del teléfono y la app local) y la promesa de «nada de
// afuera» se audita sobre UNA hoja: un segundo bloque viviendo en otro módulo es la segunda copia
// que se separa. Sigue sin `url(`, sin `://`. Los colores de CATEGORÍA se declaran en `:root`: una
// gráfica se dibuja también fuera del tablero (la puerta del teléfono) y pinta
// cada categoría con el MISMO color que él (`COLOR_DE_CUBETA`, `graficas.mjs`).
/** The widths a chart is drawn at. Each step is at most 11 % wider than the one before, so a variant never magnifies 14 px text past 15.6 px. */
export const ANCHOS_DE_GRAFICA = Object.freeze([280, 309, 342, 378, 418, 462, 510, 564, 623, 688, 762, 845, 937, 1038]);

function reglasDeAncho() {
  const a = ANCHOS_DE_GRAFICA;
  return a.map((w, i) => {
    const cond = i === 0 ? `(max-width:${a[1] - 0.01}px)` : i === a.length - 1 ? `(min-width:${w}px)` : `(min-width:${w}px) and (max-width:${a[i + 1] - 0.01}px)`;
    return `@container ${cond}{.grafica svg.gv[data-ancho="${w}"]{display:block;max-width:${i === a.length - 1 ? `${w}px;margin-inline:auto` : "100%"}}}`;
  }).join("\n");
}

export const CSS_GRAFICAS = `
${declararTokens(":root", { nombres: TOKENS_DE_CATEGORIA })}
.grafica{container-type:inline-size;margin:0 0 var(--sp-5);border:1px solid var(--linea);border-radius:var(--r-2);background:var(--caja);padding:var(--sp-3);min-width:0;overflow-wrap:anywhere}
.grafica figcaption{font-weight:600;margin:0 0 var(--sp-2);font-size:var(--t-md)}
.grafica svg{display:block;max-width:100%;height:auto}
.grafica svg text{font-size:var(--t-xs);font-family:var(--t-cifra);font-weight:400;font-variant-numeric:tabular-nums}
.grafica svg text.g-r{font-weight:600}
.grafica svg text.g-fuerte{font-size:var(--t-sm);font-weight:600}
.grafica svg text.g-r,.grafica svg text.g-fuerte{paint-order:stroke;stroke:var(--caja);stroke-width:3px;stroke-linejoin:round}
.leyenda{display:flex;flex-wrap:wrap;gap:var(--sp-2) var(--sp-4);font-size:var(--t-sm);color:var(--suave);margin:var(--sp-2) 0 0}
.leyenda i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:var(--sp-1);vertical-align:-1px;flex:none}
.hueco-g,.nota-g{border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-3);color:var(--suave);font-size:var(--t-sm);margin:0 0 var(--sp-1)}
.nota-g{border-color:var(--t-linea)}
.grafica .nota{color:var(--suave);font-size:var(--t-sm);margin:var(--sp-2) 0 0}
/* One drawing per width: the SVG scales its text with its box, so the server draws the chart at each
   width in ANCHOS_DE_GRAFICA and the container shows the widest one that fits (scale 1 to 1.11, text 13 to 15 px). */
.grafica svg.gv{display:none}
${reglasDeAncho()}
`.trim();

// The sheet of the «Tablero del hogar» (`tablero-hogar-pantalla.mjs`). It lives HERE for the same
// reason as `CSS_GRAFICAS`: two surfaces draw it (the local app and the phone's compact version) and
// the «nothing from outside» promise is audited on ONE sheet. Everything hangs from `.tablero`, its
// tokens included, so it never steps on the classes of the page that hosts it. Panels have no shadow,
// the chosen level has an `acento` border, a GAP a dashed `ojo` border and an EMPTY STATE (what the
// model does not have yet) a dashed `linea` border. No rule sets text under 13 px and a state word
// takes its `-texto` ink, on the Mac and on the phone alike: the phone used to raise both by itself
// (recibo 0317 (archivo privado)), and two derivations of one floor drift apart. At 760 px and under
// the grids become one column and every row figure measures 1rem.
const CSS_TABLERO_BASE = `
${declararTokens(".tablero", { familias: true, extra: "--acento:var(--t-acento);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--caja:var(--t-sup);--papel:var(--t-bg)" })}
.tablero{display:grid;gap:var(--sp-6);background:var(--t-bg);color:var(--t-tinta);font-family:var(--t-cuerpo);font-size:var(--t-md);line-height:1.5;border-radius:var(--r-3);padding:var(--sp-4);margin:0 0 var(--sp-4);min-width:0}
.tablero *{box-sizing:border-box}
.tablero h2,.tablero h3{font-family:var(--t-display);font-size:var(--t-lg);font-weight:600;margin:0;text-wrap:balance;color:var(--t-tinta);text-transform:none;letter-spacing:normal}
.tablero .franja{display:grid;gap:var(--sp-4);min-width:0}
.tablero .bloque-cab{display:flex;justify-content:space-between;align-items:baseline;gap:var(--sp-1) var(--sp-3);flex-wrap:wrap}
.tablero .bloque-cab span{font-size:var(--t-xs);color:var(--t-suave)}
.tablero a{color:var(--t-acento)}
.tablero code{font-family:var(--t-mono);font-size:var(--t-xs);overflow-wrap:anywhere}
.tablero small{font-size:var(--t-xs)}
.tablero .ceja{font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;color:var(--t-suave);font-weight:600;margin:0}
.tablero .apunte{font-size:var(--t-xs);color:var(--t-suave);margin:var(--sp-1) 0 0}
.tablero .apunte.aviso{color:var(--t-mal-texto)}
.tablero .num{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
.tablero .apagado{color:var(--t-suave);letter-spacing:.1em}
.tablero .marca{font-size:var(--t-xs);color:var(--t-suave);margin-left:var(--sp-1);white-space:nowrap}
.tablero .sd{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px var(--sp-2)}
.tablero .nd{white-space:nowrap;font-weight:600;color:var(--t-ojo-texto);font-size:var(--t-xs)}
.tablero .glosa{color:var(--t-suave);font-size:var(--t-xs);font-family:var(--t-cuerpo);font-weight:400;white-space:normal}
.tablero .ghost{display:inline-block;height:12px;width:56px;border:1px dashed var(--t-linea);border-radius:4px;vertical-align:middle}
.tablero .hueco{border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-4);font-size:var(--t-sm);color:var(--t-tinta)}
.tablero .hueco p{margin:0}
.tablero .hueco p+p{margin-top:var(--sp-1)}
.tablero .hueco .cerrado{font-weight:600;font-size:var(--t-xs);color:var(--t-ojo-texto);border:1px solid var(--t-ojo);border-radius:var(--r-1);padding:1px var(--sp-2);margin-right:var(--sp-2);white-space:nowrap}
.tablero .hueco .campo{display:inline-block;margin:var(--sp-1) var(--sp-1) 0 0;font-size:var(--t-xs);border:1px dashed var(--t-linea);border-radius:var(--r-1);padding:0 var(--sp-2)}
.tablero .hueco-g,.tablero .nota-g{border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-3);color:var(--t-suave);font-size:var(--t-xs);margin:0}
.tablero .nota-g{border-color:var(--t-linea)}
.tablero .supuestos{margin:var(--sp-1) 0 0;padding:0;list-style:none;font-size:var(--t-xs);color:var(--t-suave)}
.tablero .supuestos .ref{font-weight:700}
.tablero .lv:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .hoy{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-5);display:flex;flex-direction:column;gap:var(--sp-4);min-width:0;container-type:inline-size}
.tablero .hoy-resto,.tablero .hoy-cifras{display:contents}
.tablero .hoy-arriba{display:flex;justify-content:space-between;gap:var(--sp-4) var(--sp-5);flex-wrap:wrap;min-width:0}
.tablero .izq{display:grid;gap:var(--sp-2);align-content:start;min-width:0;flex:1 1 260px}
.tablero .grande{font-family:var(--t-display);font-size:var(--t-2xl);font-weight:600;line-height:1.1;letter-spacing:-.02em}
.tablero .grande .num{font-family:var(--t-display);font-size:inherit;font-weight:600;white-space:nowrap}
.tablero details.de-donde{border:0;border-radius:0;background:transparent;margin:0;overflow:visible}
.tablero .de-donde summary{min-height:var(--ctl);padding:0;font-size:var(--t-xs);font-weight:600;color:var(--t-suave);display:flex;align-items:center}
.tablero .de-donde summary::after{content:"+";margin-left:var(--sp-2);font-size:var(--t-sm)}
.tablero .de-donde[open] summary::after{content:"\\2212"}
.tablero :where([data-apartados],[data-piso-caja]) .num{font-size:var(--t-md)}
.tablero .cuenta-paso{margin:var(--sp-1) 0 var(--sp-3);min-width:0}
.tablero .cuenta-t{margin:0 0 var(--sp-1);font-size:var(--t-xs);font-weight:600;color:var(--t-tinta)}
.tablero .cuenta-paso ol{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.tablero .cuenta-paso li{display:grid;grid-template-columns:1.25em minmax(13ch,1fr) auto auto;gap:2px var(--sp-2);align-items:center;font-size:var(--t-xs);min-width:0;border-bottom:1px solid var(--t-linea);padding:var(--sp-1) 0}
.tablero .cuenta-paso li[data-op="igual"]{border-bottom:0;font-weight:700}
.tablero .cuenta-paso .signo{font-weight:700;color:var(--t-suave);text-align:center}
.tablero .cuenta-paso .nom{min-width:0;overflow-wrap:anywhere}
.tablero .cuenta-paso .org{display:block;font-size:var(--t-xs);color:var(--t-suave);font-weight:400}
.tablero .cuenta-paso .v{text-align:right;white-space:nowrap}
.tablero :where(.cuenta-paso) .num{font-size:var(--t-md)}
.tablero .cuenta-paso .apunte{font-size:var(--t-xs);margin:var(--sp-1) 0 0}
.tablero .cuenta-paso .ir,.tablero .cuenta-paso form{justify-self:end;margin:0}
@media (max-width:560px){.tablero .cuenta-paso li{grid-template-columns:1.25em minmax(13ch,1fr) auto}.tablero .cuenta-paso .ir,.tablero .cuenta-paso form{grid-column:2 / -1;justify-self:start}}
.tablero .cuenta-paso a.ir,.tablero .cuenta-paso button.ir{display:inline-flex;min-width:var(--ctl);justify-content:center;align-items:center;min-height:var(--ctl);padding:0 2px;font-size:var(--t-xs);font-weight:600;color:var(--t-acento);background:transparent;border:0;cursor:pointer;text-decoration:underline;width:auto}
.tablero .nota-dia{font-size:var(--t-sm);color:var(--t-suave);margin:0}
.tablero .quin{display:flex;flex-direction:column;gap:var(--sp-1);align-items:flex-end;text-align:right;flex:0 1 180px;min-width:160px}
.tablero .quin .barra{width:160px;max-width:100%}
.tablero .datos{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:var(--sp-4);border-top:1px solid var(--t-linea);padding-top:var(--sp-4);min-width:0}
@container (max-width:440px){.tablero .quin{align-items:stretch;text-align:left;flex-basis:100%}.tablero .quin .barra{width:100%}.tablero .grande{font-size:var(--t-xl)}}
.tablero .grande .marca{font-size:var(--t-xs);font-family:var(--t-cuerpo);letter-spacing:0}
.tablero .grande.sin{color:var(--t-suave)}
.tablero .sin-libre{margin:0;padding:var(--sp-3) var(--sp-4);border:1px dashed var(--t-linea);border-radius:var(--r-2);color:var(--t-suave);font-size:var(--t-sm)}
.tablero .pills{display:flex;flex-wrap:wrap;gap:var(--sp-2)}
.tablero .pill{display:inline-flex;align-items:center;gap:var(--sp-2);font-size:var(--t-xs);font-weight:600;padding:var(--sp-1) var(--sp-3);border-radius:var(--r-1);color:var(--t-tinta);background:var(--t-hundido)}
.tablero .pill .pto{width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
.tablero .pill.dentro{color:var(--t-tinta);background:color-mix(in srgb,var(--t-bien) 14%,transparent)}
.tablero .pill.dentro .pto{background:var(--t-bien)}
.tablero .pill.cerca{color:var(--t-ojo-texto);background:var(--t-ojo-suave)}
.tablero .pill.pasado{color:var(--t-mal-texto);background:var(--t-mal-suave)}
.tablero .juez-palabra{font-size:var(--t-xs);font-weight:600;color:var(--t-suave);align-self:center}
.tablero .etq{display:inline-block;font-size:var(--t-xs);font-weight:600;padding:1px var(--sp-2);border-radius:var(--r-1);margin-left:var(--sp-1);vertical-align:1px;white-space:nowrap}
.tablero .etq.calc{color:var(--t-acento-texto);background:var(--t-acento-suave)}
.tablero .etq.decl{color:var(--t-nec);background:color-mix(in srgb,var(--t-nec) 14%,transparent)}
.tablero .etq.prov,.tablero .etq.falta{color:var(--t-ojo-texto);background:var(--t-ojo-suave)}
.tablero .kpi{min-width:0;display:flex;flex-direction:column;gap:2px}
.tablero .kpi .v{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-lg);font-weight:600;overflow-wrap:anywhere}
.tablero .kpi .v .num{font-size:var(--t-lg)}
.tablero .kpi .s{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .barra{height:8px;border-radius:4px;background:var(--t-linea);overflow:hidden;margin-top:var(--sp-2)}
.tablero .barra>i{display:block;height:100%;background:var(--t-bien)}
.tablero .barra.cerca>i{background:var(--t-ojo)}
.tablero .barra.pasado>i{background:var(--t-mal)}
.tablero .grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-5);align-items:start;min-width:0}
.tablero .panel{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-5);min-width:0;display:grid;gap:var(--sp-3);align-content:start;overflow-wrap:anywhere}
.tablero .panel.alertas h2,.tablero .panel.alertas h3{font-size:var(--t-md)}
.tablero .panel.suelta{background:transparent;border:0;padding:0}
.tablero .vacio-e{border:1px dashed var(--t-linea);border-radius:var(--r-2);padding:var(--sp-4);font-size:var(--t-xs);color:var(--t-suave);display:grid;gap:var(--sp-1)}
.tablero .vacio-e b{color:var(--t-tinta);font-weight:600}
.tablero .panel .head{display:flex;justify-content:space-between;align-items:baseline;gap:var(--sp-1) var(--sp-3);flex-wrap:wrap}
.tablero .panel .head span{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .grafica{margin:0;background:transparent;border:0;padding:0}
.tablero .lista{display:grid;margin:0;padding:0;list-style:none;font-size:var(--t-sm)}
.tablero .lista li{display:grid;grid-template-columns:58px minmax(13ch,1fr) auto;gap:var(--sp-2) var(--sp-3);align-items:center;padding:var(--sp-2) 0;border-top:1px solid var(--t-linea);margin:0;overflow-wrap:break-word}
.tablero .lista li:first-child{border-top:0}
.tablero .fecha-c{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xs);font-weight:600;color:var(--t-suave);display:block}
.tablero .fecha-c small,.tablero .que small,.tablero .monto small{display:block;font-size:var(--t-xs);font-weight:400;color:var(--t-suave);font-family:var(--t-cuerpo)}
.tablero .que{min-width:0}
.tablero .que b{font-weight:600}
.tablero .que .tipo{font-size:var(--t-xs);color:var(--t-suave);text-transform:none;letter-spacing:0}
.tablero .monto{text-align:right;min-width:0}
.tablero .monto .num{font-size:var(--t-sm)}
.tablero .mas{color:var(--t-bien-texto);font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600}
.tablero .lista.metas li{grid-template-columns:minmax(13ch,1fr) auto;row-gap:var(--sp-2)}
.tablero .lista.hermanos li{grid-template-columns:minmax(13ch,1fr) auto}
.tablero .lista.metas .barra{grid-column:1/-1;margin-top:0}
.tablero .lista.metas .veredicto{grid-column:1/-1;margin:0}
.tablero .lista form{grid-column:2/-1;justify-self:start;margin:0}
.tablero .lista .debajo{grid-column:2/-1;font-size:var(--t-xs);color:var(--t-suave);display:block}
.tablero .lista .debajo b{font-weight:600;color:var(--t-tinta)}
.tablero .lista.metas form{grid-column:1/-1}
.tablero button.completar{width:auto;min-height:var(--ctl);margin:0;padding:var(--sp-2) var(--sp-4);font-size:var(--t-sm);font-weight:600;line-height:1.25;background:var(--t-bg);color:var(--t-tinta);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);cursor:pointer}
.tablero button.completar:hover{border-color:var(--t-acento)}
.tablero .metas-tel .falta-dato{display:block;font-size:var(--t-xs);color:var(--t-suave)}
.tablero .lista.metas li.no-activa .que b,.tablero .lista.metas li.no-activa .monto{color:var(--t-suave)}
.tablero .choque{margin:0;padding:var(--sp-3);border:1px solid var(--t-mal);border-radius:var(--r-2);font-size:var(--t-xs);color:var(--t-tinta)}
.tablero .metas-tel{display:grid;gap:var(--sp-2);margin:0;padding:0;list-style:none;font-size:var(--t-sm)}
.tablero .metas-tel li{margin:0;min-width:0}
.tablero .metas-tel .tipo{font-size:var(--t-xs);color:var(--t-suave);text-transform:none;letter-spacing:0}
.tablero .lista.metas .tipo,.tablero .metas-tel .tipo{white-space:nowrap}
.tablero .juez{display:grid;gap:var(--sp-1);padding-bottom:var(--sp-3);margin-bottom:2px;border-bottom:1px solid var(--t-linea)}
.tablero .juez-cab{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2)}
.tablero .juez-cab b{font-size:var(--t-xs);letter-spacing:.06em;text-transform:uppercase;color:var(--t-suave)}
.tablero .juez-v small{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .juez .barra{position:relative}
.tablero .juez .barra .ritmo{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--t-tinta)}
.tablero .lista.cats li{grid-template-columns:minmax(0,1fr) auto;row-gap:var(--sp-2)}
.tablero .lista.cats .barra{grid-column:1/-1;margin-top:0}
.tablero .barra.cat>i{background:var(--t-unk)}
.tablero .barra.c-discrecional>i{background:var(--t-cut)}
.tablero .barra.c-mixto>i{background:var(--t-mix)}
.tablero .barra.c-necesario>i{background:var(--t-nec)}
.tablero .barra.c-deuda>i{background:var(--t-deu)}
.tablero .barra.c-sin-categoria>i{background:var(--t-unk)}
.tablero .hbarras{display:grid;gap:var(--sp-3);margin:0;padding:0;list-style:none}
.tablero .hbarra{display:grid;grid-template-columns:minmax(110px,180px) minmax(0,1fr) auto;gap:var(--sp-2) var(--sp-3);align-items:center;min-width:0}
.tablero .hbarra .n{font-size:var(--t-xs);min-width:0}
.tablero .hbarra .n b{font-weight:600}
.tablero .hbarra .n small{display:block;font-size:var(--t-xs);color:var(--t-suave)}
.tablero .hbarra .v{text-align:right;font-size:var(--t-xs);min-width:0}
.tablero .hbarra .v .de,.tablero .hbarra .v small{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .hbarra .v small{display:block}
.tablero .barra.pista{height:14px;border-radius:3px;margin-top:0;position:relative}
.tablero .barra.pista .ref{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--t-tinta);border-radius:1px}
.tablero .hbarra.sin-pista{grid-template-columns:minmax(110px,180px) minmax(0,1fr)}
.tablero .hbarra.sin-pista .v{grid-column:2}
.tablero .leyenda i.raya-ref{width:12px;height:2px;border-radius:0;vertical-align:3px}
.tablero details.mas-cats{margin:var(--sp-2) 0 0;background:transparent}
.tablero .mas-cats summary{min-height:var(--ctl);padding:var(--sp-2) var(--sp-3);font-size:var(--t-xs)}
.tablero .mas-cats .lista{padding:0 var(--sp-3)}
.tablero .freedom{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--sp-3)}
.tablero .lv{display:grid;gap:2px;border:1px solid var(--t-linea);border-radius:var(--r-2);padding:var(--sp-3);color:inherit;text-decoration:none;min-width:0}
.tablero .lv.on{border:2px solid var(--t-acento);padding:calc(var(--sp-3) - 1px)}
.tablero .lv .n{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .lv .d{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600;font-size:var(--t-lg)}
.tablero .lv .i{font-size:var(--t-xs);color:var(--t-suave)}
.tablero .lv .i .num{font-size:var(--t-xs)}
.tablero .chips{display:flex;flex-wrap:wrap;gap:var(--sp-2);margin:0;padding:0;list-style:none}
.tablero .chips-fila{display:flex;flex-wrap:wrap;gap:var(--sp-2);min-width:0}
.tablero .chips-fila>.chips{display:contents}
.tablero .chip{border:1px solid var(--t-linea);border-radius:var(--r-3);font-size:var(--t-xs);background:var(--t-bg);min-width:0}
.tablero .chip .n{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600;margin-right:var(--sp-2)}
.tablero .chip .porque{display:block;margin-top:2px;color:var(--t-suave);font-size:var(--t-xs)}
.tablero .chip>*{display:block;padding:var(--sp-3) var(--sp-4);min-height:var(--ctl)}
.tablero .chip a,.tablero .chip form{color:inherit;text-decoration:none;margin:0}
.tablero .chip form{padding:0;min-height:0}
.tablero .chip button{display:block;width:100%;margin:0;padding:var(--sp-3) var(--sp-4);min-height:var(--ctl);border:0;border-radius:var(--r-3);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.tablero .chip button:hover,.tablero .chip a:hover{color:var(--t-acento)}
.tablero .chip button:focus-visible,.tablero .chip a:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .lista .ir{display:inline-flex;min-width:var(--ctl);justify-content:center;align-items:center;min-height:var(--ctl);margin:calc(-1*var(--sp-3)) 0;padding:0 2px;font-size:var(--t-xs);font-weight:600;color:var(--t-acento);text-decoration:none;white-space:nowrap}
.tablero .lista .ir:hover{text-decoration:underline}
.tablero .lista .ir:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .orden-l{margin:0;padding-left:var(--sp-5);font-size:var(--t-sm)}
.tablero .apunte.costo{font-size:var(--t-xs);color:var(--t-tinta)}
.tablero .accion{font-size:var(--t-xs);color:var(--t-suave);margin:var(--sp-1) 0 0}
`.trim();

// LO PLEGABLE (recibo 0449): en el teléfono lo secundario llega cerrado (`<details>`: un toque lo
// abre, sin JavaScript) y a lo ancho se ve abierto como siempre. La forma de abrirlo solo es
// `::details-content`: con ella `plegable-tel` desaparece del diseño (`display:contents`) y su
// contenido se acomoda como si nadie lo envolviera, y `plegable-bloque` conserva su encabezado
// (sin toque ni signo) y muestra su cuerpo. Un navegador sin `::details-content` deja el plegable
// cerrado a lo ancho: se abre con un toque, nada se pierde.
const CSS_TABLERO_PLEGABLES = `
.tablero details.plegable-tel,.tablero details.plegable-bloque{border:0;border-radius:0;background:transparent;margin:0;overflow:visible;padding:0}
.tablero details.plegable-tel[open],.tablero details.plegable-bloque[open]{padding:0}
.tablero details.plegable-tel>summary,.tablero details.plegable-bloque>summary{min-height:var(--ctl);padding:0;display:flex;align-items:center;justify-content:space-between;gap:var(--sp-1) var(--sp-3);cursor:pointer}
.tablero details.plegable-tel>summary{font-size:var(--t-xs);font-weight:600;color:var(--t-acento);border-top:1px solid var(--t-linea)}
.tablero details.plegable-bloque>summary{flex-wrap:nowrap}
.tablero details.plegable-tel>summary::after,.tablero details.plegable-bloque>summary::after{flex:none;content:"+";margin-left:var(--sp-2);font-size:var(--t-lg);font-weight:400;color:var(--t-suave)}
.tablero details.plegable-tel[open]>summary::after,.tablero details.plegable-bloque[open]>summary::after{content:"\\2212"}
.tablero details.plegable-bloque>summary h2{flex:1 1 auto}
.tablero details.plegable-bloque>summary span{flex:0 1 auto;font-size:var(--t-xs);color:var(--t-suave)}
@media (max-width:760px){
.tablero details.plegable-bloque>summary{flex-wrap:wrap}
.tablero details.plegable-bloque>summary h2{white-space:nowrap}
.tablero details.plegable-bloque>summary span{order:3;flex:1 0 100%}
}
.tablero details.plegable-bloque[open]>summary{margin-bottom:var(--sp-4)}
.tablero .lista.continua li:first-child{border-top:1px solid var(--t-linea)}
@supports selector(::details-content){
.tablero details.franja::details-content{display:grid;gap:var(--sp-4);min-width:0}
@media (min-width:761px){
.tablero details.plegable-bloque::details-content{content-visibility:visible}
.tablero details.plegable-bloque>summary{pointer-events:none;cursor:default;margin-bottom:var(--sp-4)}
.tablero details.plegable-bloque>summary::after{display:none}
.tablero details.plegable-tel{display:contents}
.tablero details.plegable-tel::details-content{content-visibility:visible;display:contents}
.tablero details.plegable-tel>summary{display:none}
.tablero .chips-fila .plegable-tel>.chips{display:contents}
}
}
@media (max-width:760px){
.tablero .hoy{gap:var(--sp-2)}
.tablero .grid2:has(>.hoy){display:flex;flex-direction:column;align-items:stretch;gap:var(--sp-3)}
.tablero .grid2:has(>.hoy)>.hoy{display:contents}
.tablero .grid2:has(>.hoy) .hoy-arriba{order:0;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-4);container-type:inline-size}
.tablero .grid2:has(>.hoy)>[data-seccion=t-proximos]{order:1}
.tablero .grid2:has(>.hoy) .hoy-resto{display:flex;flex-direction:column;gap:var(--sp-2);order:2;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-4);min-width:0}
.tablero .grid2:has(>.hoy) .hoy-cifras{display:block;order:0;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-4);min-width:0}
.tablero .grid2:has(>.hoy) .hoy-resto>.pills{order:1}
.tablero .grid2:has(>.hoy) .hoy-resto>.plegable-tel{order:2}
.tablero .grid2:has(>.hoy) .hoy-resto>.de-donde{order:3}
.tablero .hoy-arriba>.plegable-tel{flex:1 1 100%}
.tablero .hoy .datos{border-top:0;padding-top:0}
.tablero .chips-fila>.plegable-tel{flex:1 1 100%}
.tablero .chips{flex-direction:column}
.tablero .chips-fila>.chips,.tablero .plegable-tel>.chips{display:flex;flex:1 1 100%;flex-direction:column;width:100%}
.tablero .chips .chip{width:100%}
}
.tablero .grande.deficit{font-size:var(--t-xl);line-height:1.25;letter-spacing:-.01em}
.tablero .grande.deficit .num{font-size:inherit}
`.trim();

export const CSS_TABLERO = `
${CSS_TABLERO_BASE}
@media (max-width:760px){.tablero{padding:var(--sp-3);gap:var(--sp-5)}.tablero .grid2,.tablero .freedom{grid-template-columns:minmax(0,1fr)}.tablero .hoy,.tablero .panel{padding:var(--sp-4)}.tablero .panel.suelta{padding:0}
.tablero .hbarra{grid-template-columns:minmax(0,1fr) auto}.tablero .hbarra .pista{grid-column:1/-1;grid-row:2}
.tablero .num,.tablero .monto .num,.tablero .lv .i .num,.tablero .chip b{font-size:1rem}}
${CSS_TABLERO_PLEGABLES}
`.trim();

// Prefix shared parts with k-: the standalone form, navigation and dashboard already use
// conflicting names for headers, panels and chips. The host supplies the tokens on :root.
export const CSS_KIT = `
.k-cabeza{display:flex;justify-content:space-between;align-items:flex-end;gap:var(--sp-3) var(--sp-4);flex-wrap:wrap;min-width:0;margin:0 0 var(--sp-6)}
.k-titulo{display:flex;flex-direction:column;gap:var(--sp-1);min-width:0}
.k-titulo h1{margin:0}
.k-ceja{margin:0;font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--t-suave)}
.k-volver{display:inline-flex;align-items:center;min-height:var(--ctl);align-self:flex-start;font-size:var(--t-sm);font-weight:600;color:var(--t-acento);text-decoration:none}
.k-discreto{display:inline-flex;align-items:center;min-height:var(--ctl);align-self:flex-start;margin:calc(-1*var(--sp-2)) 0 calc(-1*var(--sp-3));font-size:var(--t-xs);color:var(--t-suave);text-decoration-color:var(--t-linea);text-underline-offset:3px}
.k-discreto:hover{color:var(--t-tinta)}
.k-atajos{display:flex;flex-wrap:wrap;gap:var(--sp-2);margin:var(--sp-2) 0 0}
.k-atajos a{display:inline-flex;align-items:center;justify-content:center;min-height:var(--ctl);padding:0 var(--sp-4);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);background:var(--t-sup);color:var(--t-tinta);font-size:var(--t-sm);font-weight:600;text-decoration:none}
.k-atajos a:hover{border-color:var(--t-acento)}
.k-atajos a:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
p.tablero-pie{margin:0 0 var(--sp-4)}
.k-lado{display:flex;flex-direction:column;gap:var(--sp-2);align-items:flex-end;max-width:100%;min-width:0}
.k-lado form{margin:0}
.k-control{display:contents}
.k-pie-lado{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--sp-1) var(--sp-3);max-width:100%}
.k-apunte{margin:0;font-size:var(--t-xs);color:var(--t-suave)}
.k-apunte.aviso{color:var(--t-mal-texto)}
.k-selector{display:flex;flex-wrap:wrap;gap:0 var(--sp-5);border-bottom:1px solid var(--t-linea);max-width:100%;min-width:0}
.k-selector a{display:inline-flex;align-items:center;gap:var(--sp-2);min-height:var(--ctl);min-width:var(--ctl);max-width:100%;overflow-wrap:anywhere;margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--t-suave);text-decoration:none;font-size:var(--t-sm);font-weight:500}
.k-selector a:hover{color:var(--t-tinta)}
.k-selector a[aria-current]{color:var(--t-tinta);font-weight:600;border-bottom-color:var(--t-acento)}
.k-count{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xs);font-weight:500;color:var(--t-suave)}
.k-selector a:focus-visible,.k-volver:focus-visible,.k-discreto:focus-visible,.k-boton:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
a.k-boton,button.k-boton,summary.k-boton{display:inline-flex;align-items:center;justify-content:center;gap:var(--sp-2);width:auto;min-height:var(--ctl);margin:0;padding:var(--sp-2) var(--sp-4);font-family:var(--t-cuerpo);font-size:var(--t-sm);font-weight:600;line-height:1.25;text-decoration:none;background:var(--t-sup);color:var(--t-tinta);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-2);cursor:pointer}
a.k-boton:hover,button.k-boton:hover,summary.k-boton:hover{border-color:var(--t-acento)}
a.k-boton.is-filled,button.k-boton.is-filled{background:var(--t-acento);border-color:var(--t-acento);color:var(--t-sobre-acento)}
a.k-boton.is-tinted,button.k-boton.is-tinted{background:var(--t-acento-suave);border-color:transparent;color:var(--t-acento-texto)}
a.k-boton.is-quiet,button.k-boton.is-quiet{background:transparent;border-color:transparent;color:var(--t-suave)}
.k-franja{display:flex;flex-direction:column;gap:var(--sp-4);min-width:0;margin:0 0 var(--sp-6)}
.k-franja>header,.k-panel>header{display:flex;justify-content:space-between;align-items:baseline;gap:var(--sp-1) var(--sp-3);flex-wrap:wrap}
.k-franja>header h2,.k-panel>header :is(h2,h3){margin:0;font-size:var(--t-lg);line-height:1.3}
.k-glosa{font-size:var(--t-xs);color:var(--t-suave)}
.k-panel{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-5);display:flex;flex-direction:column;gap:var(--sp-3);min-width:0;overflow-wrap:anywhere}
.k-par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-5);min-width:0}
.k-figure{display:flex;flex-direction:column;gap:var(--sp-1);min-width:0}
.k-figure-l,.k-figure-b{margin:0;font-size:var(--t-xs);line-height:1.4;color:var(--t-suave);overflow-wrap:anywhere}
.k-figure-n{margin:0;font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xl);font-weight:600;line-height:1.15;letter-spacing:-.01em;color:var(--t-tinta);overflow-wrap:anywhere}
.k-figure.is-big .k-figure-n{font-family:var(--t-display);font-size:var(--t-2xl);line-height:1.05;letter-spacing:-.02em}
.k-stamp{display:inline-flex;align-items:center;min-height:20px;margin-left:var(--sp-1);padding:0 var(--sp-2);border:1px solid var(--t-linea-fuerte);border-radius:var(--r-1);font-size:var(--t-xs);font-weight:500;line-height:1;color:var(--t-suave);white-space:nowrap;vertical-align:middle}
.k-ruler{min-width:0}
.k-ruler.has-here{padding-top:var(--sp-6)}
.k-ruler.has-marks{padding-bottom:var(--sp-5)}
.k-ruler-track{position:relative;height:8px;border-radius:4px;background:var(--t-pista)}
.k-ruler-fill{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:var(--t-acento)}
.k-ruler.is-warn .k-ruler-fill{background:var(--t-ojo)}
.k-ruler.is-bad .k-ruler-fill{background:var(--t-mal)}
.k-ruler.is-calm .k-ruler-fill{background:var(--t-suave)}
.k-ruler-mark,.k-ruler-here{font-style:normal;position:absolute;top:0;width:0;height:100%}
.k-ruler-mark::before{content:"";position:absolute;left:-1px;top:-5px;width:2px;height:18px;border-radius:1px;background:var(--t-tinta)}
.k-ruler-here::before{content:"";position:absolute;left:-4px;top:-10px;width:8px;height:8px;border-radius:1px;background:var(--t-tinta);transform:rotate(45deg)}
.k-ruler-mark b,.k-ruler-here b{position:absolute;left:0;transform:translateX(-50%);font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xs);line-height:1;white-space:nowrap}
.k-ruler-mark b{top:18px;font-weight:600;color:var(--t-suave)}
.k-ruler-here b{bottom:calc(100% + 11px);font-weight:600;color:var(--t-tinta)}
.k-ruler .is-after b{transform:none}
.k-ruler .is-before b{left:auto;right:0;transform:none}
.k-chip{display:inline-flex;align-items:center;max-width:100%;overflow-wrap:anywhere;gap:var(--sp-1);min-height:26px;padding:0 var(--sp-2);border-radius:var(--r-1);background:var(--t-hundido);color:var(--t-tinta);font-size:var(--t-xs);font-weight:500;line-height:1.2;vertical-align:middle}
.k-chip svg{flex:none;width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.k-chip.is-ok{background:var(--t-acento-suave);color:var(--t-acento-texto)}
.k-chip.is-warn{background:var(--t-ojo-suave);color:var(--t-ojo-texto)}
.k-chip.is-bad{background:var(--t-mal-suave);color:var(--t-mal-texto)}
@media (max-width:760px){.k-cabeza{flex-direction:column;align-items:stretch;margin-bottom:var(--sp-4)}.k-atajos:has(a:nth-child(4)){display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.k-atajos{flex-wrap:nowrap}.k-atajos a{flex:1 1 0;min-width:0;padding:0 var(--sp-2);font-size:var(--t-xs)}.k-lado{align-items:stretch}.k-pie-lado{justify-content:flex-start}.k-franja{margin-bottom:var(--sp-4)}.k-par{grid-template-columns:minmax(0,1fr);gap:var(--sp-4)}.k-panel{padding:var(--sp-4)}}
`.trim();

/**
 * La CABEZA de página del kit: (un «volver» arriba de la ceja, en acento) · la ceja · el `h1` · lo
 * que va `debajo` del título (un enlace discreto) | a la derecha, `lado`: el control de la página
 * (el selector de nivel, el del periodo o nada). Todo lo de adentro llega YA escapado salvo la ceja,
 * el título y el texto del «volver».
 */
export function cabezaDePagina({ ceja = "", titulo, lado = "", volver = null, debajo = "" }) {
  const atras = volver ? `<a class="k-volver" href="${esc(volver.href)}">${esc(volver.texto)}</a>` : "";
  return `<header class="k-cabeza"><div class="k-titulo">${atras}${ceja ? `<p class="k-ceja">${esc(ceja)}</p>` : ""}<h1>${esc(titulo)}</h1>${debajo}</div>`
    + `${lado ? `<div class="k-lado">${lado}</div>` : ""}</header>`;
}

const PANEL_SIN_ANCLA = /(<section class="k-panel"><header>)<h2>([^<]*)<\/h2>/g;

/**
 * Una FRANJA del kit: `h2` y glosa a la derecha; agrupa paneles de lo urgente a lo lejano. A panel with no anchor is
 * written as `h2` (it hangs from the `h1`); inside a franja it hangs from the franja's `h2`, so it drops one level
 * (WCAG 1.3.1: no heading skips a level).
 */
export const franja = (id, titulo, glosa, cuerpo) => `<section class="k-franja" aria-labelledby="${esc(id)}">`
  + `<header><h2 id="${esc(id)}">${esc(titulo)}</h2>${glosa ? `<span class="k-glosa">${esc(glosa)}</span>` : ""}</header>${cuerpo.replace(PANEL_SIN_ANCLA, '$1<h3>$2</h3>')}</section>`;

/** Top-level panels keep their section links and heading level when they replace a band. */
export const panel = (titulo, glosa, cuerpo, { sectionHeading = "" } = {}) => `<section class="k-panel">`
  + (titulo ? `<header>${sectionHeading ? `<h2 id="${esc(sectionHeading)}">${esc(titulo)}</h2>` : `<h2>${esc(titulo)}</h2>`}${glosa ? `<span class="k-glosa">${esc(glosa)}</span>` : ""}</header>` : "") + `${cuerpo}</section>`;

/**
 * The slim TABS: the views of one place as served links, no JavaScript. `links` are
 * `{ href, text, current, count }`: the current one carries `aria-current`, and a count (optional)
 * goes after its name. A view has a current page; a level has a current choice (`true`).
 */
export function tabs(label, links, { className = "", current = "page" } = {}) {
  const tab = (link) => {
    const active = link.current ? ` aria-current="${esc(current)}"` : "";
    const count = link.count == null ? "" : ` <span class="k-count">${esc(link.count)}</span>`;
    return `<a href="${esc(link.href)}"${active}>${esc(link.text)}${count}</a>`;
  };
  return `<nav class="k-selector${className ? ` ${esc(className)}` : ""}" aria-label="${esc(label)}">${links.map(tab).join("")}</nav>`;
}

const onRuler = (x) => Math.min(Math.max(x, 0), 100);

// A name centred on its line would run off the track near an end: there it sits beside the line.
const nameSide = (at) => (at <= 12 ? " is-after" : at >= 88 ? " is-before" : "");

/**
 * The RULER: a track filled up to `value` on a scale of 0 to 100. `marks` are `{ at, text }`, a named
 * line across the track; `here` puts a marker carrying that text at the value. `tone` is "", "warn",
 * "bad" or "calm": it colours the fill and never tells a state by itself, so a chip or a sentence
 * beside the ruler says it in words. A screen reader gets the whole drawing as one image named `label`.
 */
export function ruler({ value, label, marks = [], here = null, tone = "" }) {
  // An absent measurement is not a measured zero. The caller supplies the reason instead.
  if (!Number.isFinite(value)) return "";
  const ticks = marks.filter((mark) => Number.isFinite(mark?.at));
  const v = onRuler(value);
  const named = (className, at, text) => `<i class="${className}${nameSide(at)}" style="left:${at}%"><b>${esc(text)}</b></i>`;
  const classes = ["k-ruler", ["warn", "bad", "calm"].includes(tone) ? `is-${tone}` : "", here == null ? "" : "has-here", ticks.length ? "has-marks" : ""].filter(Boolean).join(" ");
  return `<div class="${classes}" role="img" aria-label="${esc(label)}"><div class="k-ruler-track"><span class="k-ruler-fill" style="width:${v}%"></span>`
    + `${ticks.map((m) => named("k-ruler-mark", onRuler(m.at), m.text)).join("")}${here == null ? "" : named("k-ruler-here", v, here)}</div></div>`;
}

/**
 * The FIGURE with its basis: what it measures, the figure, and a line saying where it comes from.
 * `stamp` adds its provenance in a word beside the label, such as «calculado»; `big` is for the one
 * main figure of a screen. Everything arrives as text and is escaped here.
 */
export function figure({ label, value, basis = "", stamp = "", big = false }) {
  return `<div class="k-figure${big ? " is-big" : ""}"><p class="k-figure-l">${esc(label)}${stamp ? ` <span class="k-stamp">${esc(stamp)}</span>` : ""}</p>`
    + `<p class="k-figure-n">${esc(value)}</p>${basis ? `<p class="k-figure-b">${esc(basis)}</p>` : ""}</div>`;
}

// The sign of each state, drawn inline with the chip's own ink: a CSS mask or a picture would need
// a `url(`, which no page of finco carries.
const STATE_SIGNS = Object.freeze({
  neutral: `<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.5"/>`,
  ok: `<path d="M5 12l4 4 10-10"/>`,
  warn: `<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>`,
  bad: `<path d="M6 6l12 12M18 6L6 18"/>`,
});

/**
 * A state CHIP: a word on a soft ground with its sign before it, so a state is never told by colour
 * alone. `state` is "ok" (a check), "warn" (a triangle) or "bad" (a cross); without one the chip is
 * neutral and carries the information sign.
 */
export function chip(text, state = "") {
  const kind = Object.hasOwn(STATE_SIGNS, state) ? state : "neutral";
  return `<span class="k-chip is-${kind}"><svg viewBox="0 0 24 24" aria-hidden="true">${STATE_SIGNS[kind]}</svg>${esc(text)}</span>`;
}

// THE PHONE DOOR WEARS THE DESIGN'S IDENTITY (recibo 0362 (archivo privado)): the SAME tokens on
// `:root` (the old names of the base sheet stay as ALIASES, as in the local app) and the design's
// type. The door used to measure a `#fdfdfb` ground, `system-ui` at 17 px and, in dark, TWO blacks
// (the page `#141414` against the tablero `#101614`): ONE is left, the design's. The `--sin` amber
// of `pagos-pantalla` measured 4.2:1 on the design's ground: here it is darkened to `#96600d`
// (4.8:1) in light, and the dark one is REDECLARED (`#e0af68`), because the `:root` rule outside the
// media query beats the one inside it by ORDER, not by weight.
export const CSS_PUERTA_DISENO = `
${declararTokens(":root", { familias: true, extra: "--papel:var(--t-bg);--caja:var(--t-sup);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--acento:var(--t-acento);--alarma:var(--t-mal);--sin:#96600d" })}
body{font-family:var(--t-cuerpo);font-size:var(--t-md);font-variant-numeric:tabular-nums;line-height:1.5}
h1{font-family:var(--t-display);font-size:1.625rem;font-weight:600;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}
h2,h3{font-family:var(--t-display);font-size:var(--t-lg);font-weight:600;text-wrap:balance}
.sub,button{font-size:var(--t-sm)}
.nota,.preg{font-size:var(--t-md)}
.tira{color:var(--suave);font-size:var(--t-sm);margin:0 0 var(--sp-1)}
small,code,.ob,.pie{font-size:var(--t-xs)}
@media (prefers-color-scheme:dark){:root{--sin:#e0af68}}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
`.trim();

// EL ESTADO DE PULSADO y la transición de color de todo lo que se toca (botones, filas, enlaces del kit y de las
// barras). 140 ms: dentro de los 120-160 que se sienten inmediatos y aún se ven. El pulsado oscurece y encoge un
// 2 %: lo sostiene el dedo, sin cambiar de tamaño de caja (`transform`). Sin movimiento, el pulsado sigue
// siendo visible por el filtro y la transición se quita (prefers-reduced-motion). Sólo toca `filter` y
// `transform`, que ninguna regla de hover de las pantallas fija, para ganarles sin subir su especificidad.
const TOCABLES = "button,a.k-boton,.k-atajos a,.k-selector a,.k-volver,.k-discreto,.a-tarjetas,.cabeza a,.nav-tel a,summary,.tablero .lista .ir,.colas a,.op";
const CSS_PULSADO = `
${TOCABLES}{-webkit-tap-highlight-color:transparent}
:is(${TOCABLES}):active{filter:brightness(.92)}
@media (prefers-reduced-motion:no-preference){
:is(${TOCABLES}){transition:background-color .14s ease,border-color .14s ease,color .14s ease,transform .14s ease,filter .14s ease}
:is(${TOCABLES}):active{transform:scale(.98)}
}`.trim();

// SIN NI UNA REFERENCIA EXTERNA, por contrato. Los tests de las dos superficies lo AFIRMAN
// sobre el HTML entero, en vez de confiar en que nadie metió ninguna.
export const CSS = `
:root{--tinta:#1a1a1a;--papel:#fdfdfb;--suave:#5c5c5c;--linea:#d8d5cd;--acento:#0b5d3b;--alarma:#8a2b1f;--caja:#ffffff}
@media (prefers-color-scheme:dark){:root{--tinta:#ececec;--papel:#141414;--suave:#a6a6a6;--linea:#3a3a3a;--acento:#5fd39b;--alarma:#ff9b8a;--caja:#1d1d1d}}
*{box-sizing:border-box}
body{margin:0;padding:16px;background:var(--papel);color:var(--tinta);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:17px;line-height:1.5}
main{max-width:640px;margin:0 auto}
h1{font-size:1.45rem;line-height:1.25;margin:.2em 0 .4em}
.sub{color:var(--suave);font-size:.95rem;margin:0 0 1.4em}
.nota{border-left:3px solid var(--acento);padding:.7em .9em;background:var(--caja);border-radius:0 6px 6px 0;font-size:.92rem;margin:0 0 1.6em}
details{border:1px solid var(--linea);border-radius:10px;margin:0 0 14px;background:var(--caja);overflow:hidden}
details[open]{padding-bottom:6px}
summary{padding:16px;font-weight:600;cursor:pointer;min-height:52px;display:flex;align-items:center}
summary::-webkit-details-marker{display:none}
summary::after{content:"+";margin-left:auto;font-weight:400;color:var(--suave);font-size:1.4rem;line-height:1}
details[open] summary::after{content:"\\2212"}
.cuerpo{padding:0 16px}
.intro{color:var(--suave);font-size:.92rem;margin:0 0 1.2em}
.campo{margin:0 0 22px}
.preg{display:block;font-weight:600;margin:0 0 4px;font-size:1rem}
.ob{font-style:normal;font-size:.8125rem;color:var(--alarma);font-weight:600;letter-spacing:.03em;text-transform:uppercase}
.ayuda{color:var(--suave);font-size:.85rem;margin:0 0 8px}
input[type=text],input[type=number],input[type=date],input[type=month],select{width:100%;font-size:16px;font-family:inherit;color:inherit;padding:12px;min-height:48px;border:1px solid var(--linea);border-radius:8px;background:var(--papel)}
input:focus,select:focus{outline:2px solid var(--acento);outline-offset:1px}
.op{display:flex;align-items:flex-start;gap:10px;padding:11px 12px;margin:0 0 8px;border:1px solid var(--linea);border-radius:8px;min-height:48px;background:var(--papel)}
.op input{margin-top:3px;width:20px;height:20px;flex:none}
.meses{display:grid;grid-template-columns:repeat(2,1fr);gap:0 8px}
.mes{align-items:center}
.bloque{border-top:1px dashed var(--linea);padding-top:14px;margin-top:6px}
.bloque h3{font-size:.82rem;text-transform:uppercase;letter-spacing:.06em;color:var(--suave);margin:0 0 14px}
button{width:100%;font-size:1.05rem;font-family:inherit;font-weight:600;padding:16px;min-height:56px;border:0;border-radius:10px;background:var(--acento);color:var(--papel);margin:8px 0 12px}
button.otra{background:var(--caja);color:var(--tinta);border:1px solid var(--linea);margin-bottom:24px}
.pie{color:var(--suave);font-size:.82rem;text-align:center;margin:0 0 32px}
.reloj{border-left-color:var(--alarma)}
.recuerdo{border:1px dashed var(--linea);border-radius:8px;padding:10px 14px;margin:0 0 20px;background:var(--papel)}
.rtit{font-weight:600;font-size:.9rem;margin:0 0 6px}
.recuerdo ul{margin:0;padding-left:1.1em;color:var(--suave);font-size:.88rem}
.recuerdo li{margin:0 0 3px}
a{color:var(--acento)}
.volver{display:inline-block;margin:0 0 24px;font-weight:600;color:var(--acento)}
${CSS_PULSADO}
`.trim();

/**
 * THE REFERRER POLICY OF EVERY SURFACE WHOSE PORTER JUDGES THE `Origin` — today the local app
 * (`--app`), the standalone form and the phone doors (`--pagos`, `--tablero`; «Los Huecos» was retired: receipt 0319). UNA
 * definición: la cabecera del receptor y el `<meta>` de cada página la leen de acá, y el `<meta>`
 * es el que manda (el navegador aplica el del documento DESPUÉS de la cabecera).
 *
 * MEDIDO en Chrome (SPEC-app-local PR 2, recibo 0256; y en «Los Huecos» y la puerta de pagos,
 * recibo 0257): con `no-referrer`, el POST de un `<form>` del MISMO origen sale con `Origin: null`
 * —la regla de Fetch: con `no-referrer` el `Origin` de una petición que no es CORS se serializa
 * `null`; con `same-origin`, sólo cuando el destino es de OTRO origen—. El portero
 * (`peticionEsLocal`) niega `null` como foráneo, así que cada pantalla se negaba a sí misma: 403
 * `origen-foraneo` en `/cerrar` de «Los Huecos» y en `/codigo` de la puerta, que entonces no se
 * podía ni abrir.
 *
 * LA CURA ES DEL LADO DE LA PÁGINA, NO DEL GUARD, y es la decisión: `null` sigue siendo foráneo a
 * pleno (un iframe con `sandbox`, una página ajena con `no-referrer`). Aceptar `null` con la cookie
 * de sesión, o con `Sec-Fetch-Site: same-origin`, sería un guard nuevo con su propio alcance —y la
 * puerta de pagos no tiene sesión todavía en `/codigo`—. Con `same-origin` el referente sólo viaja
 * a este mismo origen (la CSP `default-src 'none'` impide cualquier otro destino), y el `Origin` de
 * sus POST vuelve a ser el suyo.
 */
export const REFERENTE_DE_PORTERO = "same-origin";

/**
 * El esqueleto de toda página local. `css` extra se concatena DESPUÉS del compartido, nunca
 * en lugar de él: una página que reemplaza la hoja se queda sin los 48 px del dedo.
 *
 * `<meta name="referrer" content="no-referrer">` va acá y no en cada página: es parte de la
 * promesa, no de la decoración.
 *
 * `referente` existe por UNA medición: ver `REFERENTE_DE_PORTERO` justo arriba. Lo pasan las
 * páginas de las superficies cuyo portero juzga el `Origin` (including the standalone form); the others keep `no-referrer`.
 *
 * `cabecera` (HTML ya escapado, con su `<h1>`) reemplaza al `<h1>` + subtítulo de siempre: la usa la
 * pantalla que viste la cabecera del tablero (ceja, título y su enlace de vuelta en una fila).
 *
 * `antes` (HTML ya armado) va en el `<body>` ANTES del `<main>`: la barra de navegación de la app,
 * que viste el mock pegajosa y a todo lo ancho desde el borde de arriba de la ventana (recibo 0354).
 * Vacío, la salida es byte a byte la de siempre.
 * `etiquetasApp` (HTML ya armado, `identidad-instalable.mjs`) va en la cabeza y pide `viewport-fit=cover`: así la
 * app en pantalla completa pinta bajo la muesca y las zonas seguras se respetan con `env()`.
 */
export function envolver({ titulo, encabezado, subtitulo = "", cuerpo, css = "", referente = "no-referrer", cabecera = null, antes = "", refrescar = null, etiquetasApp = "" }) {
  // `refrescar` (segundos): la página se vuelve a pedir sola, por GET y sin JavaScript (D6). Sólo un
  // entero positivo; lo demás no emite nada. Lo usa «Bandeja y carga» mientras carga (recibo 0429).
  const refresco = Number.isInteger(refrescar) && refrescar > 0 ? `\n<meta http-equiv="refresh" content="${refrescar}">` : "";
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1${etiquetasApp ? ",viewport-fit=cover" : ""}">
<meta name="referrer" content="${esc(referente)}">${refresco}${etiquetasApp ? `\n${etiquetasApp}` : ""}
<title>${esc(titulo)}</title>
<style>${CSS}${css ? `\n${css}` : ""}</style>
</head>
<body>
${antes ? `${antes}\n` : ""}<main>
${cabecera ?? `<h1>${esc(encabezado)}</h1>
${subtitulo ? `<p class="sub">${esc(subtitulo)}</p>` : ""}`}
${cuerpo}
</main>
</body>
</html>
`;
}
