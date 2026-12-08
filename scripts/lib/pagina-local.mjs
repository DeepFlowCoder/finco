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
// 360 px DE PRIMERA CLASE, y no es estético: los controles miden 48 px de alto porque es lo
// que necesita un dedo, y la letra de los `<input>` mide 16 px porque por debajo de eso iOS
// hace zoom al enfocar y la persona pierde de vista la página entera.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapa texto para meterlo en HTML. Todo lo que viene de fuera pasa por acá. */
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

// LOS TOKENS DEL SISTEMA DE DISEÑO que el capitán aprobó («Finanzas del hogar», `tokens.json`,
// 2026-10-07): UNA tabla, `[claro, oscuro]`. De acá salen las declaraciones del tablero (bajo
// `.tablero`), las de la app local entera (bajo `:root`, `CSS_IDENTIDAD`) y los colores de categoría
// que toda gráfica usa (`CSS_GRAFICAS`). Dos copias de un color se separan, y la que se queda atrás
// es la gráfica que pinta «recortable» de otro color que el tablero (pasó: recibo 0305).
export const TOKENS_DE_COLOR = Object.freeze({
  "t-bg": ["#f3f5f4", "#101614"], // papel
  "t-sup": ["#ffffff", "#18201d"], // superficie
  "t-tinta": ["#17201d", "#e6ece9"],
  "t-suave": ["#5b6862", "#9aa9a2"],
  "t-linea": ["#dde3e0", "#2a3531"],
  "t-acento": ["#0f7a5c", "#3fc59a"],
  "t-acento-suave": ["#d6ede5", "#1d3a31"],
  "t-nec": ["#3a5a8c", "#7fa3dc"], // necesario
  "t-cut": ["#d08a1e", "#e7a845"], // recortable
  "t-mix": ["#8a6fb0", "#b59ad8"], // mixto
  "t-unk": ["#9aa6a1", "#6d7a75"], // sin categoría
  "t-deu": ["#b23b3b", "#e46a6a"], // deuda revolvente
  "t-bien": ["#1f8a4c", "#4cc47f"],
  "t-ojo": ["#b7791f", "#e2a64a"],
  "t-mal": ["#b23b3b", "#e46a6a"],
});

/** Los tokens de categoría de gasto: sólo en gráficas, siempre con leyenda. */
export const TOKENS_DE_CATEGORIA = Object.freeze(["t-nec", "t-cut", "t-mix", "t-unk", "t-deu"]);

// LAS TRES FAMILIAS son pilas del SISTEMA que se parecen a las del prototipo aprobado (una grotesca de
// titulares, una sans de lectura, una mono tabular): una fuente remota delataría la visita.
const FAMILIAS = Object.freeze({
  "t-display": `"Avenir Next","Futura","Segoe UI Variable Display","Helvetica Neue",system-ui,sans-serif`,
  "t-cuerpo": `"Helvetica Neue","Segoe UI",system-ui,-apple-system,sans-serif`,
  "t-mono": `ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace`,
});

/**
 * Las declaraciones de los tokens bajo `selector`, en claro y —por `prefers-color-scheme`— en oscuro.
 * `familias` agrega las tres pilas de letra; `extra` va al final del bloque claro (los alias).
 */
export function declararTokens(selector, { nombres = Object.keys(TOKENS_DE_COLOR), familias = false, extra = "" } = {}) {
  const tema = (i) => nombres.map((n) => `--${n}:${TOKENS_DE_COLOR[n][i]}`).join(";");
  const letras = familias ? `;${Object.entries(FAMILIAS).map(([n, v]) => `--${n}:${v}`).join(";")}` : "";
  return `${selector}{${tema(0)}${letras}${extra ? `;${extra}` : ""}}
@media (prefers-color-scheme:dark){${selector}{${tema(1)}}}`;
}

const SEPARAR_MILES = /\B(?=(\d{3})+(?!\d))/g;

/** Un agregado en pesos, SIN centavos (`$6,000`): las cifras del diseño son redondas (D1 = a). */
export function pesosRedondos(centavos) {
  const abs = Math.round(Math.abs(centavos) / 100);
  return `${centavos < 0 ? "−" : ""}$${String(abs).replace(SEPARAR_MILES, ",")}`;
}

// Lo propio de las FIGURAS (lib/graficas.mjs, plan §6). Vive ACÁ porque
// lo comparten DOS superficies (la puerta del teléfono y la app local) y la promesa de «nada de
// afuera» se audita sobre UNA hoja: un segundo bloque viviendo en otro módulo es la segunda copia
// que se separa. Sigue sin `url(`, sin `://`. Los colores de CATEGORÍA se declaran en `:root`: una
// gráfica se dibuja también fuera del tablero (la puerta del teléfono) y pinta
// cada categoría con el MISMO color que él (`COLOR_DE_CUBETA`, `graficas.mjs`).
export const CSS_GRAFICAS = `
${declararTokens(":root", { nombres: TOKENS_DE_CATEGORIA })}
.grafica{margin:0 0 24px;border:1px solid var(--linea);border-radius:10px;background:var(--caja);padding:12px;min-width:0;overflow-wrap:anywhere}
.grafica figcaption{font-weight:600;margin:0 0 8px;font-size:.95rem}
.grafica svg{display:block;max-width:100%;height:auto}
.leyenda{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:.88rem;color:var(--suave);margin:8px 0 0}
.leyenda i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px;flex:none}
.hueco-g{border:1px dashed var(--linea);border-radius:8px;padding:8px 10px;color:var(--suave);font-size:.88rem;margin:0 0 4px}
.grafica .nota{color:var(--suave);font-size:.85rem;margin:8px 0 0}
.grafica svg.g-angosto{display:none}
@media (max-width:760px){.grafica svg.g-ancho{display:none}.grafica svg.g-angosto{display:block}}
`.trim();

// Lo propio del «Tablero del hogar» (`tablero-hogar-pantalla.mjs`). Vive ACÁ por la misma razón
// que `CSS_GRAFICAS`: lo dibujan DOS superficies (la app local entera y la versión compacta del
// teléfono) y la promesa de «nada de afuera» se audita sobre UNA hoja. Todo va bajo `.tablero`
// —sus TOKENS de color incluidos— para no pisar las clases de la página que lo hospeda.
// Los TOKENS salen de `TOKENS_DE_COLOR` (arriba). Los colores, radios y espacios son los del sistema de diseño que el capitán aprobó (2026-10-07):
// paneles sin sombra, el nivel elegido con borde `acento`, un HUECO en borde punteado `ojo` y un
// ESTADO VACÍO (lo que el modelo todavía no tiene) en borde punteado `linea`. A lo angosto
// (≤ 760 px) las rejillas pasan a una columna y toda cifra mide al menos 16 px.
const CSS_TABLERO_BASE = `
${declararTokens(".tablero", { familias: true, extra: "--acento:var(--t-acento);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--caja:var(--t-sup);--papel:var(--t-bg)" })}
.tablero{display:grid;gap:28px;background:var(--t-bg);color:var(--t-tinta);font-family:var(--t-cuerpo);font-size:15px;line-height:1.5;border-radius:16px;padding:16px;margin:0 0 16px;min-width:0}
.tablero *{box-sizing:border-box}
.tablero h2,.tablero h3{font-family:var(--t-display);font-size:18px;font-weight:700;margin:0;text-wrap:balance;color:var(--t-tinta);text-transform:none;letter-spacing:normal}
.tablero .franja{display:grid;gap:14px;min-width:0}
.tablero .bloque-cab{display:flex;justify-content:space-between;align-items:baseline;gap:4px 12px;flex-wrap:wrap}
.tablero .bloque-cab span{font-size:12px;color:var(--t-suave)}
.tablero a{color:var(--t-acento)}
.tablero code{font-family:var(--t-mono);font-size:12px;overflow-wrap:anywhere}
.tablero .ceja{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--t-suave);font-weight:600;margin:0}
.tablero .apunte{font-size:12px;color:var(--t-suave);margin:4px 0 0}
.tablero .apunte.aviso{color:var(--t-mal)}
.tablero .num{font-family:var(--t-mono);font-variant-numeric:tabular-nums;font-weight:500;white-space:nowrap}
.tablero .apagado{color:var(--t-suave);letter-spacing:.1em}
.tablero .marca{font-size:11px;color:var(--t-suave);margin-left:4px;white-space:nowrap}
.tablero .sd{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px 6px}
.tablero .nd{font-weight:600;color:var(--t-ojo);font-size:13px}
.tablero .glosa{color:var(--t-suave);font-size:12px;font-family:var(--t-cuerpo);font-weight:400;white-space:normal}
.tablero .ghost{display:inline-block;height:12px;width:56px;border:1px dashed var(--t-linea);border-radius:4px;vertical-align:middle}
.tablero .ghost.ancho{display:block;width:100%;height:16px;margin:0 0 8px}
.tablero .hueco{border:1px dashed var(--t-ojo);border-radius:10px;padding:10px 12px;font-size:13px;color:var(--t-suave)}
.tablero .hueco p{margin:4px 0}
.tablero .hueco .cerrado{font-weight:600;font-size:11px;color:var(--t-ojo);border:1px solid var(--t-ojo);border-radius:99px;padding:1px 8px;margin-right:6px;text-transform:uppercase;white-space:nowrap}
.tablero .hueco .campo{display:inline-block;margin:4px 4px 0 0;font-size:11px;border:1px dashed var(--t-linea);border-radius:99px;padding:0 8px}
.tablero .hueco-g{border:1px dashed var(--t-linea);border-radius:8px;padding:8px 10px;color:var(--t-suave);font-size:13px;margin:0}
.tablero .supuestos{margin:4px 0 0;padding:0;list-style:none;font-size:11px;color:var(--t-suave)}
.tablero .supuestos .ref{font-weight:700}
.tablero .lv:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .hoy{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:22px;display:flex;flex-direction:column;gap:14px;min-width:0;container-type:inline-size}
.tablero .hoy-resto{display:contents}
.tablero .hoy-arriba{display:flex;justify-content:space-between;gap:14px 20px;flex-wrap:wrap;min-width:0}
.tablero .izq{display:grid;gap:8px;align-content:start;min-width:0;flex:1 1 260px}
.tablero .grande{font-family:var(--t-display);font-size:clamp(30px,11cqi,48px);font-weight:700;line-height:1.1;letter-spacing:-.02em}
.tablero .grande .num{font-family:var(--t-display);font-size:inherit;font-weight:700;white-space:nowrap}
.tablero details.de-donde{border:0;border-radius:0;background:transparent;margin:0;overflow:visible}
.tablero .de-donde summary{min-height:44px;padding:0;font-size:12px;font-weight:600;color:var(--t-suave);display:flex;align-items:center}
.tablero .de-donde summary::after{content:"+";margin-left:8px;font-size:14px}
.tablero .de-donde[open] summary::after{content:"\\2212"}
.tablero [data-apartados] .num,.tablero [data-piso-caja] .num{font-size:16px}
.tablero .cuenta-paso{margin:4px 0 12px;min-width:0}
.tablero .cuenta-t{margin:0 0 4px;font-size:13px;font-weight:600;color:var(--t-tinta)}
.tablero .cuenta-paso ol{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.tablero .cuenta-paso li{display:grid;grid-template-columns:1.25em minmax(13ch,1fr) auto auto;gap:2px 8px;align-items:center;font-size:13px;min-width:0;border-bottom:1px solid var(--t-linea);padding:4px 0}
.tablero .cuenta-paso li[data-op="igual"]{border-bottom:0;font-weight:700}
.tablero .cuenta-paso .signo{font-weight:700;color:var(--t-suave);text-align:center}
.tablero .cuenta-paso .nom{min-width:0;overflow-wrap:anywhere}
.tablero .cuenta-paso .org{display:block;font-size:13px;color:var(--t-suave);font-weight:400}
.tablero .cuenta-paso .v{text-align:right;white-space:nowrap}
.tablero .cuenta-paso .num{font-size:16px}
.tablero .cuenta-paso .apunte{font-size:13px;margin:4px 0 0}
.tablero .cuenta-paso .ir,.tablero .cuenta-paso form{justify-self:end;margin:0}
@media (max-width:560px){.tablero .cuenta-paso li{grid-template-columns:1.25em minmax(13ch,1fr) auto}.tablero .cuenta-paso .ir,.tablero .cuenta-paso form{grid-column:2 / -1;justify-self:start}}
.tablero .cuenta-paso a.ir,.tablero .cuenta-paso button.ir{display:inline-flex;align-items:center;min-height:44px;padding:0 2px;font-size:13px;font-weight:600;color:var(--t-acento);background:transparent;border:0;cursor:pointer;text-decoration:underline;width:auto}
.tablero .nota-dia{font-size:14px;color:var(--t-suave);margin:0}
.tablero .quin{display:flex;flex-direction:column;gap:4px;align-items:flex-end;text-align:right;flex:0 1 180px;min-width:160px}
.tablero .quin .barra{width:160px;max-width:100%}
.tablero .datos{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:14px;border-top:1px solid var(--t-linea);padding-top:14px;min-width:0}
@container (max-width:440px){.tablero .quin{align-items:stretch;text-align:left;flex-basis:100%}.tablero .quin .barra{width:100%}}
.tablero .grande .marca{font-size:12px;font-family:var(--t-cuerpo);letter-spacing:0}
.tablero .grande.sin{color:var(--t-suave)}
.tablero .pills{display:flex;flex-wrap:wrap;gap:6px}
.tablero .pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;color:var(--t-suave);background:color-mix(in srgb,var(--t-unk) 18%,transparent)}
.tablero .pill .pto{width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
.tablero .pill.dentro{color:var(--t-tinta);background:color-mix(in srgb,var(--t-bien) 14%,transparent)}
.tablero .pill.dentro .pto{background:var(--t-bien)}
.tablero .pill.cerca{color:var(--t-ojo);background:color-mix(in srgb,var(--t-ojo) 16%,transparent)}
.tablero .pill.pasado{color:var(--t-mal);background:color-mix(in srgb,var(--t-mal) 14%,transparent)}
.tablero .juez-palabra{font-size:12px;font-weight:600;color:var(--t-suave);align-self:center}
.tablero .etq{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:5px;margin-left:4px;vertical-align:1px;white-space:nowrap}
.tablero .etq.calc{color:var(--t-acento);background:var(--t-acento-suave)}
.tablero .etq.decl{color:var(--t-nec);background:color-mix(in srgb,var(--t-nec) 14%,transparent)}
.tablero .etq.prov,.tablero .etq.falta{color:var(--t-ojo);background:color-mix(in srgb,var(--t-ojo) 15%,transparent)}
.tablero .kpi{min-width:0;display:flex;flex-direction:column;gap:2px}
.tablero .kpi .v{font-family:var(--t-mono);font-size:20px;font-weight:500;overflow-wrap:anywhere}
.tablero .kpi .v .num{font-size:20px}
.tablero .kpi .s{font-size:12px;color:var(--t-suave)}
.tablero .barra{height:8px;border-radius:4px;background:var(--t-linea);overflow:hidden;margin-top:6px}
.tablero .barra>i{display:block;height:100%;background:var(--t-bien)}
.tablero .barra.cerca>i{background:var(--t-ojo)}
.tablero .barra.pasado>i{background:var(--t-mal)}
.tablero .grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start;min-width:0}
.tablero .panel{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:20px;min-width:0;display:grid;gap:12px;align-content:start;overflow-wrap:anywhere}
.tablero .panel.alertas h2,.tablero .panel.alertas h3{font-size:16px}
.tablero .panel.suelta{background:transparent;border:0;padding:0}
.tablero .vacio-e{border:1px dashed var(--t-linea);border-radius:10px;padding:14px 16px;font-size:13px;color:var(--t-suave);display:grid;gap:4px}
.tablero .vacio-e b{color:var(--t-tinta);font-weight:600}
.tablero .panel .head{display:flex;justify-content:space-between;align-items:baseline;gap:4px 10px;flex-wrap:wrap}
.tablero .panel .head span{font-size:12px;color:var(--t-suave)}
.tablero .grafica{margin:0;background:transparent;border:0;padding:0}
.tablero .lista{display:grid;margin:0;padding:0;list-style:none;font-size:14px}
.tablero .lista li{display:grid;grid-template-columns:58px minmax(13ch,1fr) auto;gap:6px 10px;align-items:center;padding:9px 0;border-top:1px solid var(--t-linea);margin:0;overflow-wrap:break-word}
.tablero .lista li:first-child{border-top:0}
.tablero .fecha-c{font-family:var(--t-mono);font-size:12px;color:var(--t-suave);display:block}
.tablero .fecha-c small,.tablero .que small,.tablero .monto small{display:block;font-size:11px;color:var(--t-suave);font-family:var(--t-cuerpo)}
.tablero .que{min-width:0}
.tablero .que b{font-weight:600}
.tablero .que .tipo{font-size:11px;color:var(--t-suave);text-transform:none;letter-spacing:0}
.tablero .monto{text-align:right;min-width:0}
.tablero .monto .num{font-size:14px}
.tablero .mas{color:var(--t-bien);font-family:var(--t-mono)}
.tablero .lista.metas li{grid-template-columns:minmax(13ch,1fr) auto;row-gap:6px}
.tablero .lista.metas .barra{grid-column:1/-1;margin-top:0}
.tablero .lista.metas .veredicto{grid-column:1/-1;margin:0}
.tablero .lista form{grid-column:2/-1;justify-self:start;margin:0}
.tablero .lista .debajo{grid-column:2/-1;font-size:12px;color:var(--t-suave);display:block}
.tablero .lista .debajo b{font-weight:600;color:var(--t-tinta)}
.tablero .lista.metas form{grid-column:1/-1}
.tablero button.completar{width:auto;min-height:44px;margin:0;padding:8px 18px;font-size:14px;font-weight:600;line-height:1.25;background:var(--t-bg);color:var(--t-tinta);border:1px solid var(--t-linea);border-radius:10px;cursor:pointer}
.tablero button.completar:hover{border-color:var(--t-acento)}
.tablero .metas-tel .falta-dato{display:block;font-size:12px;color:var(--t-suave)}
.tablero .lista.metas li.no-activa .que b,.tablero .lista.metas li.no-activa .monto{color:var(--t-suave)}
.tablero .choque{margin:0;padding:10px 12px;border:1px solid var(--t-mal);border-radius:10px;font-size:13px;color:var(--t-tinta)}
.tablero .metas-tel{display:grid;gap:8px;margin:0;padding:0;list-style:none;font-size:14px}
.tablero .metas-tel li{margin:0;min-width:0}
.tablero .metas-tel .tipo{font-size:12px;color:var(--t-suave);text-transform:none;letter-spacing:0}
.tablero .lista.metas .tipo,.tablero .metas-tel .tipo{white-space:nowrap}
.tablero .juez{display:grid;gap:4px;padding-bottom:10px;margin-bottom:2px;border-bottom:1px solid var(--t-linea)}
.tablero .juez-cab{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px}
.tablero .juez-cab b{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--t-suave)}
.tablero .juez-v small{font-size:13px;color:var(--t-suave)}
.tablero .juez .barra{position:relative}
.tablero .juez .barra .ritmo{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--t-tinta)}
.tablero .lista.cats li{grid-template-columns:minmax(0,1fr) auto;row-gap:6px}
.tablero .lista.cats .barra{grid-column:1/-1;margin-top:0}
.tablero .barra.cat>i{background:var(--t-unk)}
.tablero .barra.c-discrecional>i{background:var(--t-cut)}
.tablero .barra.c-mixto>i{background:var(--t-mix)}
.tablero .barra.c-necesario>i{background:var(--t-nec)}
.tablero .barra.c-deuda>i{background:var(--t-deu)}
.tablero .barra.c-sin-categoria>i{background:var(--t-unk)}
.tablero .hbarras{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.tablero .hbarra{display:grid;grid-template-columns:minmax(110px,180px) minmax(0,1fr) auto;gap:6px 12px;align-items:center;min-width:0}
.tablero .hbarra .n{font-size:13px;min-width:0}
.tablero .hbarra .n b{font-weight:600}
.tablero .hbarra .n small{display:block;font-size:12px;color:var(--t-suave)}
.tablero .hbarra .v{text-align:right;font-size:13px;min-width:0}
.tablero .hbarra .v .de,.tablero .hbarra .v small{font-size:12px;color:var(--t-suave)}
.tablero .hbarra .v small{display:block}
.tablero .barra.pista{height:14px;border-radius:3px;margin-top:0;position:relative}
.tablero .barra.pista .ref{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--t-tinta);border-radius:1px}
.tablero .hbarra.sin-pista{grid-template-columns:minmax(110px,180px) minmax(0,1fr)}
.tablero .hbarra.sin-pista .v{grid-column:2}
.tablero .leyenda i.raya-ref{width:12px;height:2px;border-radius:0;vertical-align:3px}
.tablero details.mas-cats{margin:8px 0 0;background:transparent}
.tablero .mas-cats summary{min-height:44px;padding:8px 12px;font-size:13px}
.tablero .mas-cats .lista{padding:0 12px}
.tablero .freedom{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.tablero .lv{display:grid;gap:2px;border:1px solid var(--t-linea);border-radius:10px;padding:10px 12px;color:inherit;text-decoration:none;min-width:0}
.tablero .lv.on{border-color:var(--t-acento);box-shadow:inset 0 0 0 1px var(--t-acento)}
.tablero .lv .n{font-size:12px;color:var(--t-suave)}
.tablero .lv .d{font-family:var(--t-display);font-weight:700;font-size:18px}
.tablero .lv .i{font-family:var(--t-mono);font-size:12px;color:var(--t-suave)}
.tablero .lv .i .num{font-size:12px}
.tablero .chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.tablero .chips-fila{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.tablero .chips-fila>.chips{display:contents}
.tablero .chip{border:1px solid var(--t-linea);border-radius:14px;font-size:13px;background:var(--t-bg);min-width:0}
.tablero .chip .n{font-family:var(--t-mono);font-variant-numeric:tabular-nums;margin-right:.6em}
.tablero .chip .porque{display:block;margin-top:2px;color:var(--t-suave);font-size:13px}
.tablero .chip>*{display:block;padding:10px 14px;min-height:44px}
.tablero .chip a,.tablero .chip form{color:inherit;text-decoration:none;margin:0}
.tablero .chip form{padding:0;min-height:0}
.tablero .chip button{display:block;width:100%;margin:0;padding:10px 14px;min-height:44px;border:0;border-radius:14px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.tablero .chip button:hover,.tablero .chip a:hover{color:var(--t-acento)}
.tablero .chip button:focus-visible,.tablero .chip a:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .lista .ir{display:inline-flex;align-items:center;min-height:44px;margin:-12px 0;padding:0 2px;font-size:13px;font-weight:600;color:var(--t-acento);text-decoration:none;white-space:nowrap}
.tablero .lista .ir:hover{text-decoration:underline}
.tablero .lista .ir:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
.tablero .orden-l{margin:0;padding-left:20px;font-size:14px}
.tablero .apunte.costo{font-size:13px;color:var(--t-tinta)}
.tablero .accion{font-size:12px;color:var(--t-suave);margin:4px 0 0}
`.trim();

// EL TELÉFONO (D-6 de la auditoría UX, GO del capitán 2026-10-08; recibo 0317): la puerta del teléfono
// (`.tablero.compacto`) se lee a 360 px y al sol, así que ahí ninguna letra mide menos de 13 px y todo
// texto contrasta ≥ 4.5:1. La Mac queda en el diseño aprobado (glosa 12 px, ceja 11 px). La letra se
// DERIVA de la hoja de arriba: toda regla de menos de 13 px vuelve a escribirse a 13 px bajo
// `.tablero:where(.compacto)` (MISMA especificidad, después en la hoja: gana a la de la Mac y pierde con
// el 16 px de las cifras a lo angosto, que va al final); una glosa nueva de 12 px no se escapa. La tinta
// de los colores de estado se oscurece mezclándola con `t-tinta` (en oscuro, la mezcla aclara): los
// porcentajes son los mínimos medidos con margen sobre su fondo, en claro y en oscuro.
const LETRA_MINIMA_TELEFONO = 13;
const TELEFONO = ".tablero:where(.compacto)";
function letraDelTelefono(css) {
  const selectores = [];
  for (const [, sel, px] of css.matchAll(/^([^{}@\n]+)\{[^}]*?font-size:(\d+(?:\.\d+)?)px/gm)) {
    if (Number(px) < LETRA_MINIMA_TELEFONO) selectores.push(...sel.split(",").map((s) => s.trim().replace(/^\.tablero(?=[ .:]|$)/, TELEFONO)));
  }
  return `${selectores.join(",")}{font-size:${LETRA_MINIMA_TELEFONO}px}`;
}
const tintaDeEstado = (token, pct) => `color-mix(in srgb,var(--${token}) ${pct}%,var(--t-tinta))`;
const CSS_TABLERO_TELEFONO = `
${letraDelTelefono(CSS_TABLERO_BASE)}
${TELEFONO} small{font-size:max(${LETRA_MINIMA_TELEFONO}px,1em)}
${TELEFONO} .nd,${TELEFONO} .hueco .cerrado,${TELEFONO} .pill.cerca,${TELEFONO} .etq.prov,${TELEFONO} .etq.falta{color:${tintaDeEstado("t-ojo", 70)}}
${TELEFONO} .mas{color:${tintaDeEstado("t-bien", 80)}}
${TELEFONO} .etq.calc{color:${tintaDeEstado("t-acento", 90)}}
${TELEFONO} .pill.pasado,${TELEFONO} .apunte.aviso{color:${tintaDeEstado("t-mal", 90)}}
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
.tablero details.plegable-tel>summary,.tablero details.plegable-bloque>summary{min-height:44px;padding:0;display:flex;align-items:center;justify-content:space-between;gap:4px 12px;cursor:pointer}
.tablero details.plegable-tel>summary{font-size:13px;font-weight:600;color:var(--t-acento);border-top:1px solid var(--t-linea)}
.tablero details.plegable-bloque>summary{flex-wrap:nowrap}
.tablero details.plegable-tel>summary::after,.tablero details.plegable-bloque>summary::after{flex:none;content:"+";margin-left:8px;font-size:18px;font-weight:400;color:var(--t-suave)}
.tablero details.plegable-tel[open]>summary::after,.tablero details.plegable-bloque[open]>summary::after{content:"\\2212"}
.tablero details.plegable-bloque>summary h2{flex:1 1 auto}
.tablero details.plegable-bloque>summary span{flex:0 1 auto;font-size:13px;color:var(--t-suave)}
.tablero details.plegable-bloque[open]>summary{margin-bottom:14px}
.tablero .lista.continua li:first-child{border-top:1px solid var(--t-linea)}
@supports selector(::details-content){
.tablero details.franja::details-content{display:grid;gap:14px;min-width:0}
@media (min-width:761px){
.tablero details.plegable-bloque::details-content{content-visibility:visible}
.tablero details.plegable-bloque>summary{pointer-events:none;cursor:default;min-height:0;margin-bottom:14px}
.tablero details.plegable-bloque>summary::after{display:none}
.tablero details.plegable-tel{display:contents}
.tablero details.plegable-tel::details-content{content-visibility:visible;display:contents}
.tablero details.plegable-tel>summary{display:none}
.tablero .chips-fila .plegable-tel>.chips{display:contents}
}
}
@media (max-width:760px){
.tablero .hoy{gap:8px}
.tablero .grid2:has(>.hoy){display:flex;flex-direction:column;align-items:stretch;gap:10px}
.tablero .grid2:has(>.hoy)>.hoy{display:contents}
.tablero .grid2:has(>.hoy) .hoy-arriba{order:0;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:16px;container-type:inline-size}
.tablero .grid2:has(>.hoy)>[data-seccion=t-proximos]{order:1}
.tablero .grid2:has(>.hoy) .hoy-resto{display:flex;flex-direction:column;gap:8px;order:2;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:16px;min-width:0}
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
.tablero .grande.deficit{font-size:clamp(20px,6.4cqi,30px);line-height:1.25;letter-spacing:-.01em}
.tablero .grande.deficit .num{font-size:inherit}
`.trim();

export const CSS_TABLERO = `
${CSS_TABLERO_BASE}
${CSS_TABLERO_TELEFONO}
@media (max-width:760px){.tablero{padding:10px;gap:20px}.tablero .grid2,.tablero .freedom{grid-template-columns:minmax(0,1fr)}.tablero .hoy,.tablero .panel{padding:16px}.tablero .panel.suelta{padding:0}
.tablero .hbarra{grid-template-columns:minmax(0,1fr) auto}.tablero .hbarra .pista{grid-column:1/-1;grid-row:2}
.tablero .num,.tablero .monto .num,.tablero .lv .i .num,.tablero .chip b{font-size:16px}}
${CSS_TABLERO_PLEGABLES}
`.trim();

// EL KIT DEL DISEÑO (§3.3 del informe de la comparación con el diseño aprobado, GO del capitán
// 2026-11-18; nace en el recibo 0357): las piezas con que toda pantalla de la app viste el lenguaje
// del tablero — la CABEZA de página (ceja, `h1` y, a la derecha, el control de la página en la
// MISMA fila; sin subtítulo de sistema), el SELECTOR (opciones de 44 px, la elegida en acento), la
// FRANJA (`h2` y glosa a la derecha) y el PANEL (superficie, borde `linea`, radio 14, relleno 20).
// Sus clases van PREFIJADAS `k-`: las de la hoja base (`.bloque`, `.volver`), las de la app (`.cabeza`
// es la barra) y las del tablero (`.panel`, `.franja`) chocan entre sí. Lee sólo los tokens `--t-*`,
// que la app declara en `:root` (`CSS_APP_LOCAL`): el kit es de la app, no de la puerta del teléfono.
export const CSS_KIT = `
.k-cabeza{display:flex;justify-content:space-between;align-items:flex-end;gap:12px 16px;flex-wrap:wrap;min-width:0;margin:0 0 28px}
.k-titulo{display:flex;flex-direction:column;gap:4px;min-width:0}
.k-titulo h1{margin:0}
.k-ceja{margin:0;font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--t-suave)}
.k-volver{display:inline-flex;align-items:center;min-height:44px;align-self:flex-start;font-size:14px;font-weight:600;color:var(--t-acento);text-decoration:none}
.k-discreto{display:inline-flex;align-items:center;min-height:44px;align-self:flex-start;margin:-6px 0 -12px;font-size:13px;color:var(--t-suave);text-decoration-color:var(--t-linea);text-underline-offset:3px}
.k-discreto:hover{color:var(--t-tinta)}
.k-atajos{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 0}
.k-atajos a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 14px;border:1px solid var(--t-linea);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);font-size:14px;font-weight:600;text-decoration:none}
.k-atajos a:hover{border-color:var(--t-acento)}
.k-atajos a:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
p.tablero-pie{margin:0 0 16px}
.k-lado{display:flex;flex-direction:column;gap:8px;align-items:flex-end;max-width:100%;min-width:0}
.k-lado form{margin:0}
.k-control{display:contents}
.k-pie-lado{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 12px;max-width:100%}
.k-apunte{margin:0;font-size:12px;color:var(--t-suave)}
.k-apunte.aviso{color:var(--t-mal)}
.k-selector{display:flex;flex-wrap:wrap;gap:4px;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:10px;padding:4px;max-width:100%}
.k-selector a{display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border-radius:7px;color:var(--t-suave);text-decoration:none;font-size:14px}
.k-selector a[aria-current]{background:var(--t-acento);color:var(--t-bg);font-weight:600}
.k-selector a:focus-visible,.k-volver:focus-visible,.k-discreto:focus-visible{outline:2px solid var(--t-acento);outline-offset:2px}
button.k-boton{width:auto;min-height:44px;margin:0;padding:8px 18px;font-size:14px;font-weight:600;line-height:1.25;background:var(--t-sup);color:var(--t-tinta);border:1px solid var(--t-linea);border-radius:10px;cursor:pointer}
button.k-boton:hover{border-color:var(--t-acento)}
.k-franja{display:flex;flex-direction:column;gap:14px;min-width:0;margin:0 0 28px}
.k-franja>header,.k-panel>header{display:flex;justify-content:space-between;align-items:baseline;gap:4px 12px;flex-wrap:wrap}
.k-franja>header h2,.k-panel>header h3{margin:0;font-size:18px;line-height:1.3}
.k-glosa{font-size:12px;color:var(--t-suave)}
.k-panel{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0;overflow-wrap:anywhere}
.k-par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;min-width:0}
@media (max-width:760px){.k-cabeza{flex-direction:column;align-items:stretch;margin-bottom:14px}.k-atajos:has(a:nth-child(4)){display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.k-atajos{flex-wrap:nowrap}.k-atajos a{flex:1 1 0;min-width:0;padding:0 6px;font-size:13px}.k-lado{align-items:stretch}.k-pie-lado{justify-content:flex-start}.k-franja{margin-bottom:18px}.k-par{grid-template-columns:minmax(0,1fr);gap:14px}.k-panel{padding:16px}}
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

/** Una FRANJA del kit: `h2` y glosa a la derecha; agrupa paneles de lo urgente a lo lejano. */
export const franja = (id, titulo, glosa, cuerpo) => `<section class="k-franja" aria-labelledby="${esc(id)}">`
  + `<header><h2 id="${esc(id)}">${esc(titulo)}</h2>${glosa ? `<span class="k-glosa">${esc(glosa)}</span>` : ""}</header>${cuerpo}</section>`;

/** Un PANEL del kit: superficie, borde `linea`, radio 14; cabeza con `h3` y glosa a la derecha. */
export const panel = (titulo, glosa, cuerpo) => `<section class="k-panel">`
  + `${titulo ? `<header><h3>${esc(titulo)}</h3>${glosa ? `<span class="k-glosa">${esc(glosa)}</span>` : ""}</header>` : ""}${cuerpo}</section>`;

// LA PUERTA DEL TELÉFONO VISTE LA IDENTIDAD DEL DISEÑO (PR 6 del plan de la comparación con el
// diseño aprobado, D2, GO del capitán 2026-11-18; recibo 0362): los MISMOS tokens en `:root` (los
// nombres viejos de la hoja base quedan ALIAS, como en la app local) y la letra del diseño — la
// puerta medía fondo `#fdfdfb`, `system-ui` a 17 px y, en oscuro, DOS negros (la página `#141414`
// contra el tablero `#101614`): queda UNO, el del diseño. La puerta es SÓLO teléfono (D-6): la
// ceja, los apuntes del kit y la «juez-cab» del tablero, que en la Mac miden 11–12 px, acá nacen a
// 13 — con selector de MÁS peso (`p.` / `main `), porque la puerta compone esta hoja ANTES que el
// kit y el tablero. El ámbar `--sin` de `pagos-pantalla` medía 4.2:1 sobre el fondo del diseño:
// acá se oscurece a `#96600d` (4.8:1) en claro, y el oscuro se REDECLARA (`#e0af68`), porque la
// regla de `:root` sin medio pisa a la del medio por ORDEN, no por peso.
export const CSS_PUERTA_DISENO = `
${declararTokens(":root", { familias: true, extra: "--papel:var(--t-bg);--caja:var(--t-sup);--tinta:var(--t-tinta);--suave:var(--t-suave);--linea:var(--t-linea);--acento:var(--t-acento);--alarma:var(--t-mal);--sin:#96600d" })}
body{font-family:var(--t-cuerpo);font-size:15px;line-height:1.5}
h1{font-family:var(--t-display);font-size:26px;font-weight:700;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}
h2,h3{font-family:var(--t-display);font-weight:700;text-wrap:balance}
@media (prefers-color-scheme:dark){:root{--sin:#e0af68}}
p.k-ceja,p.k-apunte{font-size:13px}
main .tablero .juez-cab b{font-size:13px}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
`.trim();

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
.ob{font-style:normal;font-size:.72rem;color:var(--alarma);font-weight:600;letter-spacing:.03em;text-transform:uppercase}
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
`.trim();

/**
 * LA POLÍTICA DEL REFERENTE DE TODA SUPERFICIE CUYO PORTERO JUZGA EL `Origin` — hoy la app local
 * (`--app`) y las puertas del teléfono (`--pagos`, `--tablero`; «Los Huecos» se retiró: recibo 0319). UNA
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
 * páginas de las superficies cuyo portero juzga el `Origin`; las demás conservan `no-referrer`.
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
