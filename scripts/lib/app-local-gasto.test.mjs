// Tests de «Tu gasto» en la app local, rediseñada (D-GASTO 2026-11-11), sobre el hogar SINTÉTICO
// del tablero:
//   · `/gasto` dibuja la fila 9a aprobada (controles → resumen → categorías y matriz → detalle),
//     y la fila 9b (tendencia, ritmo, bancos, hábitos, lo que puedes mover, fugas y lo que no ve); cumple el contrato y
//     mirar NO escribe (huella del libro igual);
//   · el periodo y los filtros viajan en la URL y TODO responde (semana, rango invertido, banco,
//     categoría con su detalle comercio → movimientos);
//   · la ÚNICA excepción de JavaScript de la app es la suya: un solo `<script src="/gasto.js" defer>`,
//     y `/gasto.js` sirve un JS sin red, sin `://` y sin manejadores inline;
//   · sin semáforo por categoría (D1 = a, sin cambio 2026-11-11): la diferencia es una palabra;
//   · el botón de cada recorte es un formulario a `/escenario` con las variables de ESE escenario, y
//     `/escenario` lo recalcula con el recorte (la MISMA simulación);
//   · los nombres de comercio sólo viven en la Mac: ningún módulo fuera de la app compone «Tu gasto»;
//   · el tablero la enlaza.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal.
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, insertEstado, insertTransacciones } from "./ledger.mjs";
import { ordenarCompras } from "./acciones/ordenar-compras.mjs";
import { pendientesDeClasificacion } from "./pendientes-clasificacion.mjs";
import { leerInsumos } from "./app-local/insumos.mjs";
import { agruparResiduo } from "./grupos-residuo.mjs";
import { componer } from "./acciones/comun.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, CLASES_DE_HUECO } from "./app-local/contrato.mjs";
import { gasto as acto } from "./acciones/gasto.mjs";
import { paginaGasto } from "./app-local/pantallas/gasto.mjs";
import { GLOSAS_DE_GASTO } from "./gasto-modelo.mjs";
import { presupuesto as actoPresupuesto } from "./acciones/presupuesto.mjs";
import { paginaPresupuesto } from "./app-local/pantallas/presupuesto.mjs";
import { estadoDeQuincena } from "./tablero-hogar-modelo.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const conHogar = async (variante, fn) => {
  const dir = mkdtempSync(join(tmpdir(), "app-gasto-"));
  try {
    await sembrarHogar(join(dir, "l.sqlite"), { raiz: RAIZ, variante });
    await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const rutas = (dir) => ({ db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") });
const app = (dir) => {
  const ctx = { rutas: rutas(dir), raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {} };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const sha = (dir) => createHash("sha256").update(readFileSync(join(dir, "l.sqlite"))).digest("hex");
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const texto = (h) => desescapar(h.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const formularios = (html) => [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({ action, dentro }));
const ocultos = (dentro) => Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]));

test("/gasto: la composición A en orden, contrato cumplido, y mirar no escribe", async () => {
  await conHogar("categorias", async (dir) => {
    const antes = sha(dir);
    const r = app(dir)("GET", RUTAS.gasto);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
    const h = r.cuerpo;
    assert.deepEqual([...h.matchAll(/data-bloque="([a-z]+)"/g)].map((m) => m[1]),
      ["controles", "resumen", "categorias", "matriz", "detalle", "tendencia", "ritmo", "bancos", "habitos", "recortable", "banco", "fugas", "ciegos"]);
    // Con un mes que SÍ tiene movimientos, la división del periodo aparece (a tu vida vs al servicio de deuda).
    const hSep = app(dir)("GET", RUTAS.gasto, { mes: "2026-09" }).cuerpo;
    assert.ok(hSep.indexOf('data-bloque="vida-deuda"') < hSep.indexOf('data-bloque="categorias"'), "vida y deuda en la respuesta del periodo, antes de categorías");
    assert.match(hSep, /A tu vida/);
    assert.match(hSep, /Al servicio de deuda/);
    const est = acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY });
    assert.ok(est.ok);
    assert.deepEqual(validarEstado({ version: 1, pagina: "gasto", huecos: [], acuse: null, ...acto.ver(est) }).filter((x) => x !== "version-desconocida"), []);
    const t = texto(h);
    assert.match(t, /movimientos en oct 2026/, "el default es el mes en curso");
    assert.match(t, /Semana a semana oct 2026/, "la matriz comparte franja con las categorías");
    assert.match(t, /\d{1,2} [a-zñ]{3}–\d{1,2} [a-zñ]{3}/, "los encabezados son los rangos de cada semana");
    assert.match(t, /En qué se fue Por categoría · oct 2026/);
    assert.match(t, /La tendencia mes a mes · últimos 12/, "la tendencia arranca por mes");
    assert.match(t, /Por banco oct 2026/);
    assert.match(t, /El ritmo día de la semana × semana del mes/);
    assert.doesNotMatch(t, /te cobra cada mes|Cargos recurrentes|Cambiaron de precio/, "lo recurrente se mudó a Suscripciones: un solo juez");
    assert.match(h, new RegExp(`<a class="gas-entrada" href="${RUTAS.suscripciones}" data-entrada="suscripciones">`), "la tarjeta de entrada lleva a Suscripciones y comisiones");
    assert.match(h, new RegExp(`<a href="${RUTAS.grupos}">Categorízalo en Grupos →</a>`), "lo sin categoría lleva a Grupos");
    assert.equal(sha(dir), antes, "mirar no escribe");
  });
});

test("el periodo y los filtros viajan en la URL y todo responde", async () => {
  await conHogar("categorias", async (dir) => {
    const p = app(dir);
    const semana = p("GET", RUTAS.gasto, {}, { p: "semana" }).cuerpo;
    assert.match(texto(semana), /La tendencia semana a semana · últimas 12/, "por semana cambia la tendencia");
    assert.doesNotMatch(semana, /data-bloque="matriz"/, "con periodo «semana» no hay matriz: un solo subperiodo");
    const rango = p("GET", RUTAS.gasto, {}, { p: "rango", de: "2026-10", a: "2026-08" }).cuerpo;
    assert.match(texto(rango), /de ago 2026 a oct 2026/, "un rango invertido se ordena y se dice");
    assert.match(texto(rango), /Mes a mes de ago 2026 a oct 2026/, "en rango la matriz es por mes");
    const cat = p("GET", RUTAS.gasto, {}, { cat: "gasto.restaurantes" }).cuerpo;
    assert.match(texto(cat), /Sus comercios principales/, "con categoría hay detalle comercio → movimientos");
    assert.match(cat, /quitar el filtro de categoría/, "el detalle ofrece quitar el filtro");
    const banco = texto(p("GET", RUTAS.gasto, {}, { banco: "no-existe" }).cuerpo);
    assert.match(banco, /sólo no-existe/, "un banco sin gasto se DICE en el resumen");
    assert.match(banco, /⊘ Sin gasto|Nada que contar/, "y nunca es un panel de ceros mudo");
  });
});

test("Spending overview: period tabs share the filter toolbar and category differences respect the model", async () => {
  await conHogar("categorias", async (dir) => {
    const est = acto.ver(acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY }));
    const x = est.gasto.explorar;
    const cat = { ...x.categorias[0], total_centavos: 10001, promedio_centavos: 10000, direccion: "arriba", diferencia_centavos: 1 };
    const modificado = { ...x, categorias: [cat], filtros: { institucion: "banco & prueba", categoria: cat.categoria } };
    const h = paginaGasto({ ...est, gasto: { ...est.gasto, explorar: modificado } });
    const headings = [...h.matchAll(/<h2\b[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(headings.slice(0, 2), ["gas-periodo", "gas-enque"]);
    const toolbar = h.split('class="gas-toolbar"')[1]?.split('class="gas-conf"')[0] ?? "";
    assert.match(toolbar, /aria-label="Tipo de periodo"[\s\S]*<form class="gas-ctl" method="get"/);
    assert.match(toolbar, /p=semana&amp;banco=banco\+%26\+prueba&amp;cat=/);
    const filtros = h.match(/<details class="gas-filtros-tel">([\s\S]*?)<\/details>/)?.[1] ?? "";
    assert.match(filtros, /<summary>Filtrar ·/);
    assert.match(filtros, /<form class="gas-ctl" method="get" action="\/gasto">/);
    for (const campo of ["p", "mes", "banco", "cat"]) assert.ok(filtros.includes(`name="${campo}"`), campo);
    const categorias = h.match(/id="gas-categorias"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
    assert.match(texto(categorias), /\$100 menos de \$1 arriba de tu promedio/, "rounding must not reverse or erase the model direction");
    assert.equal((categorias.match(/class="gas-raya"/g) ?? []).length, 1, "el promedio viaja como raya");
    const sinPromedio = paginaGasto({ ...est, gasto: { ...est.gasto, explorar: { ...x, categorias: [{ ...cat, promedio_centavos: null, diferencia_centavos: null }] } } });
    const sin = sinPromedio.match(/id="gas-categorias"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
    assert.match(sin, /sin promedio/);
    assert.doesNotMatch(sin, /class="gas-raya"/, "un promedio ausente no se dibuja como cero");
    const detalle = app(dir)("GET", RUTAS.gasto, {}, { cat: "gasto.restaurantes", mes: "2026-09" }).cuerpo;
    const arriba = detalle.replace(/<style>[\s\S]*?<\/style>/g, "").split('id="gas-tendencia"')[0];
    assert.match(arriba, /class="gas-det-lista gas-det-movs"/);
    assert.doesNotMatch(arriba, /\$[\d,]+\.\d\d|≈\d/, "la mitad de arriba sigue D1");
    const notice = h.indexOf('class="gas-conf"');
    assert.ok(notice >= 0 && notice < h.indexOf('id="gas-resumen"'), "la banda de datos parciales precede las cifras");
  });
});

test("fila 9b: la mitad de abajo en franjas del kit, la tendencia apilada que se aísla y todo en pesos redondos", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo.replace(/<style>[\s\S]*?<\/style>/g, "");
    const franjas = ["Cómo vas", "Lo que tus datos dicen", "Lo que puedes mover", "Fugas", "Lo que esta pantalla no ve"].map((f) => h.indexOf(`>${f}</h2>`));
    assert.ok(franjas.every((i, k) => i > 0 && (k === 0 || i > franjas[k - 1])), `las cinco franjas de la mitad de abajo, en orden: ${franjas}`);
    assert.doesNotMatch(h.replace(/<title>[\s\S]*?<\/title>/g, ""), /\$[\d,]+\.\d\d|≈\d/, "toda la página sigue D1 (el detalle al centavo sólo en el puntero)");
    assert.doesNotMatch(h, /class="gas-sec"/, "ya no quedan secciones planas");
    const series = new Set([...h.matchAll(/<rect [^>]*data-serie-tendencia="([^"]+)"/g)].map((m) => m[1]));
    const chips = [...h.matchAll(/<button type="button" class="gas-chip" data-cat="([^"]+)" aria-pressed="false">/g)].map((m) => m[1]);
    assert.ok(series.size > 0, "la tendencia es de barras apiladas por categoría");
    assert.deepEqual([...new Set(chips)].sort(), [...series].sort(), "un chip «Ver sólo:» por cada serie que el JS puede aislar");
    assert.match(h, /<div class="gas-solo" data-leyenda-tendencia>/);
    const recortes = formularios(h).filter((f) => f.action === RUTAS.escenario);
    assert.ok(recortes.every((f) => f.dentro.includes('<button class="k-boton" type="submit">Verlo en Plan →</button>')), "el botón secundario lleva a Plan");
    assert.match(h, /<h3>Posibles cobros dobles<\/h3>/, "cada clase de fuga que queda es su panel");
    assert.match(h, /<a href="\/cola\?c=pendientes">Los mayores primero →<\/a>/, "lo sin categoría ofrece la cola desde lo que no ve");
  });
});

test("fila 9b: un subperiodo sin observación es hueco en la tendencia, el parcial lleva «*» y la media su rótulo", async () => {
  await conHogar("categorias", async (dir) => {
    const est = acto.ver(acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY }));
    const x = est.gasto.explorar;
    const tendencia = { unidad: "mes", puntos: [{ id: "2026-08", parcial: false }, { id: "2026-09", parcial: true }, { id: "2026-10", parcial: true }], series: [{ categoria: "gasto.compras", cubeta: "discrecional", datos: [10000, null, 30000] }] };
    const h = paginaGasto({ ...est, gasto: { ...est.gasto, explorar: { ...x, tendencia, media_mensual_centavos: 20000 } } });
    const panel = h.match(/id="gas-tendencia"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
    const dibujos = (panel.match(/<svg class="gv"/g) ?? []).length;
    assert.ok(dibujos >= 2, "la figura se dibuja una vez por ancho");
    assert.equal((panel.match(/data-serie-tendencia="gasto\.compras"/g) ?? []).length, 2 * dibujos, "dos barras por dibujo: el null no se dibuja como barra baja");
    assert.match(panel, /stroke-dasharray="3 3"><title>septiembre 2026: sin observación/, "el mes sin observación es el tramo punteado");
    assert.match(panel, />oct\*<\/text>/, "el parcial con dato lleva «*»");
    assert.match(panel, /tu media \$200</, "la media lleva su rótulo directo");
    assert.match(texto(panel), /sep no tiene observación: se dibuja hueco/);
  });
});

test("la ÚNICA excepción de JavaScript (D-GASTO): un solo script same-origin, y el JS no trae nada de afuera", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo;
    const scripts = [...h.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
    assert.deepEqual(scripts, [`<script src="${RUTAS.gastoJs}" defer>`], "un solo script, exactamente éste");
    assert.doesNotMatch(h, /\son[a-z]+=/i, "ningún manejador inline");
    const js = app(dir)("GET", RUTAS.gastoJs);
    assert.equal(js.codigo, 200);
    assert.match(js.tipo, /javascript/);
    assert.match(js.cuerpo, /data-leyenda-tendencia/, "el JS aisla series de la tendencia");
    for (const prohibido of [/:\/\//, /fetch\(/, /XMLHttpRequest/, /<script/i, /<link/i, /url\(/i, /\son[a-z]+=/i]) {
      assert.doesNotMatch(js.cuerpo, prohibido, String(prohibido));
    }
  });
});

test("sin semáforo por categoría (D1 = a): la diferencia es una palabra y no hay pastilla", async () => {
  await conHogar("categorias", async (dir) => {
    // El CUERPO de la página (la hoja de estilo declara los tokens de toda la app).
    const h = app(dir)("GET", RUTAS.gasto).cuerpo.split("</style>").at(-1);
    assert.doesNotMatch(h, /class="pill|semaforo|t-mal|t-bien/);
    assert.match(h, /(arriba|abajo|igual) de tu promedio|sin promedio/, "la comparación se DICE");
  });
});

test("el botón de cada recorte lleva a /escenario con las variables de ESE escenario, y allá se recalcula", async () => {
  await conHogar("categorias", async (dir) => {
    const p = app(dir);
    const h = p("GET", RUTAS.gasto).cuerpo;
    const forms = formularios(h).filter((f) => f.action === RUTAS.escenario);
    assert.ok(forms.length >= 3, "un botón por categoría recortable");
    const cuerpo = ocultos(forms[0].dentro);
    const recorte = Object.keys(cuerpo).find((k) => k.startsWith("r."));
    assert.ok(recorte, "el formulario lleva el recorte de su categoría");
    const r = p("POST", RUTAS.escenario, cuerpo);
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, new RegExp(`name="${recorte.replace(/\./g, "\\.")}"[^>]*value="${cuerpo[recorte]}"`), "el escenario vuelve con ese recorte puesto");
  });
});

test("los nombres de comercio sólo viven en la Mac: nada fuera de la app compone «Tu gasto»", () => {
  const LIB = join(RAIZ, "scripts", "lib");
  const quien = (mod) => [...readdirSync(LIB, { recursive: true })].filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))
    .filter((f) => new RegExp(`from "[./]*(?:\\.\\./)?${mod}"`).test(readFileSync(join(LIB, f), "utf8"))).sort();
  assert.deepEqual(quien("gasto-disco.mjs"), ["acciones/gasto.mjs"]);
  assert.deepEqual(quien("acciones/gasto.mjs"), ["app-local/rutas/gasto.mjs"]);
  assert.ok(CLASES_DE_HUECO.includes("gasto-ilegible"));
});

test("el tablero enlaza «Tu gasto»", async () => {
  await conHogar("completo", async (dir) => {
    assert.ok(app(dir)("GET", RUTAS.tablero).cuerpo.includes(`href="${RUTAS.gasto}"`));
  });
});

test("la proyección «a este ritmo» se dibuja en el resumen del mes en curso, declarada y con su base", async () => {
  await conHogar("categorias", async (dir) => {
    const page = app(dir)("GET", RUTAS.gasto).cuerpo;
    const t = texto(page);
    assert.match(page, /class="k-ruler-mark[^>]*><b>tu promedio \$[0-9,]+<\/b>/);
    assert.match(t, /proyección: a este ritmo \(llevas 6 de 31 días\), terminarías el mes en \$[0-9,]+/, "el mes en curso a medias proyecta con su base de días");
    assert.match(t, /Sólo repite lo que va: no prevé quincenas, gastos grandes ni lo que falte cargar\./);
    const pasado = texto(app(dir)("GET", RUTAS.gasto, {}, { mes: "2026-09" }).cuerpo);
    assert.doesNotMatch(pasado, /a este ritmo/, "un mes pasado no se proyecta");
  });
});

test("FC-086: the partial-month notice offers the inbox as a standalone action", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo;
    const notice = h.match(/<p class="gas-conf">[^]*?<\/p>/)?.[0] ?? "";
    assert.match(notice, /<a class="k-action" href="\/estados#bandeja">Ir a la bandeja →<\/a>/);
  });
});

test("el patrón de teléfono: la tab bar de cuatro destinos (FIC-48 pregunta 4 = juntar) con icono y su marca servida", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo;
    const barra = h.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.ok(barra, "la tab bar existe");
    assert.equal((barra.match(/<a href="/g) ?? []).length, 4, "cuatro destinos");
    assert.equal((barra.match(/<svg /g) ?? []).length, 4, "un icono por destino");
    for (const [ruta, , corto] of [["/tablero", "", "Tablero"], ["/gasto", "", "Tu gasto"], ["/presupuesto", "", "Plan"], ["/registro", "", "Registro"]]) {
      assert.ok(barra.includes(`<a href="${ruta}"`), ruta);
      assert.ok(barra.includes(`<span>${corto}</span>`), corto);
    }
    assert.match(barra, /<a href="\/gasto" aria-current="page">/, "la sección en curso se marca servida");
    assert.doesNotMatch(barra, /\son[a-z]+=/i, "sin manejadores inline (D6)");
    // «Tu registro» conserva los cuatro destinos y marca el suyo también abajo (0363).
    const reg = app(dir)("GET", RUTAS.registro).cuerpo.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.equal((reg.match(/<a href="/g) ?? []).length, 4, "cuatro destinos también en Tu registro");
    assert.match(reg, /href="\/registro" aria-current="page"/);
    // Arriba los cuatro enlaces siguen, ahora con su clase (se esconden a lo ancho por CSS, no aquí).
    assert.match(h, /<a class="destino" href="\/tablero"><svg[\s\S]*?<\/svg><span>Tablero del hogar<\/span><\/a>/);
  });
});

test("la BARRA DE ARRIBA viste el mock (2026-11-15): marca «finco», cuatro píldoras con icono y la activa marcada", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo;
    const cabeza = h.match(/<div class="cabeza">[\s\S]*?<\/div>/)?.[0] ?? "";
    assert.ok(cabeza, "la cabeza existe");
    assert.match(h, /<body>\n<div class="cabeza">/, "la barra va en el body ANTES del main: a todo lo ancho");
    // La marca es el enlace a la portada (la ruta se conserva; lo que el enlace decía va en el title).
    assert.match(cabeza, /<a class="marca" href="\/" title="a la portada">finco<\/a>/);
    const nav = cabeza.match(/<nav aria-label="Secciones">[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.ok(nav, "los destinos van en su propio nav");
    assert.equal((nav.match(/<a class="destino" href="/g) ?? []).length, 4, "cuatro destinos");
    assert.equal((nav.match(/<svg /g) ?? []).length, 4, "un icono por destino (el MISMO de la tab bar)");
    for (const [ruta, nombre] of [["/tablero", "Tablero del hogar"], ["/gasto", "Tu gasto"], ["/presupuesto", "Plan"], ["/registro", "Tu registro"]]) {
      assert.match(nav, new RegExp(`<a class="destino" href="${ruta}"( aria-current="page")?><svg[\\s\\S]*?</svg><span>${nombre}</span></a>`), nombre);
    }
    assert.match(nav, /<a class="destino" href="\/gasto" aria-current="page">/, "la sección en curso se marca servida");
    assert.match(cabeza, /<form method="post" action="\/apagar">/, "«apagar la app» queda a la derecha");
    assert.doesNotMatch(nav, /\son[a-z]+=/i, "sin manejadores inline (D6)");
    // FC-086 keeps the navigation pill but uses the dedicated ink on the tinted ground.
    assert.match(h, /\.cabeza\{position:sticky;top:0;[^}]*background:var\(--caja\);border-bottom:1px solid var\(--linea\)/);
    assert.match(h, /\.cabeza a\.destino\[aria-current="page"\]\{color:var\(--t-acento-texto\);background:var\(--t-acento-suave\)\}/);
  });
});

test("«Tu presupuesto» dice lo gastado del mes en curso y su proyección contra el tope", async () => {
  await conHogar("categorias", async (dir) => {
    const antes = sha(dir);
    const r = app(dir)("GET", RUTAS.presupuesto);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    const t = texto(r.cuerpo);
    assert.match(t, /Llevas gastado \( ?oct 2026 ?\): \$[0-9,]+/, "el gasto libre del mes en curso contra su tope");
    assert.match(t, /% del tope/);
    assert.equal(sha(dir), antes, "mirar el presupuesto conserva el libro byte a byte");
    const est = actoPresupuesto.ver(actoPresupuesto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY }));
    const p = est.presupuesto;
    assert.equal(p.proyeccion.estado, estadoDeQuincena(p.proyeccion.gastado_centavos, p.tope.centavos).estado, "un solo juez para la pastilla del mes");
    assert.match(r.cuerpo, /class="pr-pastilla [^"]+"><i aria-hidden="true"><\/i>En octubre /);
    assert.equal((r.cuerpo.match(/<h1>/g) ?? []).length, 1);
    assert.doesNotMatch(r.cuerpo.replace(ETIQUETAS_DE_APP, ""), /≈\d|<script|<link/);
    for (const f of [...p.por_categoria.libres, p.por_categoria.sin_categoria]) {
      assert.match(r.cuerpo, new RegExp(`data-categoria="${f.categoria.replaceAll(".", "\\.")}"`), "ninguna categoría desaparece");
    }
    // La dirección es del juez, aun cuando una cifra redondeada parezca igual a su referencia.
    const f = p.por_categoria.libres[0];
    const igualRedondeado = { ...f, gastado_centavos: 10001, referencia_centavos: 10000, direccion: "encima" };
    const h = paginaPresupuesto({ ...est, presupuesto: { ...p, por_categoria: { ...p.por_categoria, libres: [igualRedondeado] } } });
    assert.match(h, /\$100 <span class="pr-de">de \$100<\/span><small>arriba de su referencia<\/small>/);
  });
});

test("Presupuesto vacío declara sus huecos sin convertirlos en ceros ni pastillas", async () => {
  await conHogar("vacio", async (dir) => {
    const antes = sha(dir);
    const r = app(dir)("GET", RUTAS.presupuesto);
    assert.equal(r.codigo, 200);
    const h = r.cuerpo.replace(/<style>[\s\S]*?<\/style>/g, "");
    assert.match(h, /⊘ Todavía no/);
    assert.doesNotMatch(h, /\$0|class="pr-pastilla|class="pr-etq"/);
    assert.match(h, /Ir a la bandeja/);
    assert.equal(sha(dir), antes);
  });
});

// Seguimiento de FIC-151: quien instala finco y carga su primer estado antes de dar de alta la
// tarjeta veía /presupuesto en 500 (`presupuesto:cobertura-sin-forma`): el porcentaje llegaba como
// el mapa de cobertura entero.
test("Presupuesto con un estado cargado y nada dado de alta responde 200 y dice su cobertura en porcentaje", async () => {
  await conHogar("vacio", async (dir) => {
    const documento = "documento sintético enero";
    const carpeta = join(dir, "data", "estados_cuenta", "bbva");
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, "2026-01.pdf"), documento);
    const db = openLedger(join(dir, "l.sqlite"));
    try {
      insertEstado(db, { institucion: "bbva", periodo: "2026-01", archivo: "2026-01.pdf",
        origen_sha256: createHash("sha256").update(documento).digest("hex"), formato: "pdf", ingerido_en: "2026-02-01T12:00:00Z" });
    } finally { db.close(); }
    const r = app(dir)("GET", RUTAS.presupuesto);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    // HOY 2026-10-06: una cuenta sin corte exige de enero a septiembre (9 meses); 1 de 9 es 11.1 %, a la baja 11.
    assert.match(texto(r.cuerpo), /⊘ 11% de tus estados cargados, hasta sep 2026\./);
  });
});

test("la matriz: el encabezado de una semana VISTA enlaza a esa semana; una no vista, no", async () => {
  // Directo de la vista, con un explorar mínimo: el hogar sintético no siembra observación de
  // corrido, así que el camino HTTP dejaría todo en ⊘; acá se controlan las columnas a mano.
  const explorar = {
    ok: true,
    periodo: { tipo: "mes", mes: "2026-09" },
    filtros: { institucion: null, categoria: null },
    referencia: { meses: ["2026-06"], parciales: [] },
    habitos_estado: "sin-patron",
    opciones: { meses: ["2026-09"], semanas: [{ id: "2026-08-31", ini: 0, fin: 0 }], instituciones: [], categorias: [] },
    resumen: { total_centavos: 100000, n: 1, parcial: false, promedio_centavos: null, diferencia_centavos: null, direccion: "igual" },
    media_mensual_centavos: null,
    vida_deuda: { consumo_centavos: 100000, deuda_centavos: 0, n_consumo: 1, n_deuda: 0 },
    alertas: [],
    categorias: [],
    tendencia: { unidad: "mes", puntos: [], series: [] },
    bancos: [],
    matriz: {
      unidad: "semana",
      columnas: [
        { id: "2026-08-31", parcial: false, visto: true },
        { id: "2026-09-28", parcial: true, visto: false },
      ],
      filas: [{ categoria: "gasto.restaurantes", cubeta: "discrecional", n: null, celdas: [100000, null], total_centavos: 100000 }],
      totales: [100000, null],
    },
    calor: { celdas: Array.from({ length: 7 }, () => Array(5).fill(null)), estados: Array.from({ length: 7 }, () => Array(5).fill("fuera-del-periodo")), base: "calendario", dias_de_pago: [], tope_centavos: 0 },
    habitos: [],
    detalle: null,
  };
  const g = {
    explorar,
    recortable: { ok: false, motivo: "sin-nivel" },
    banco: { ok: false, motivo: "sin-meses-completos" },
    fugas: { ok: false, motivo: "gasto-no-medido" },
    ciegos: { sin_categoria: null, efectivo: null, carpetas: [] },
  };
  const h = paginaGasto({ gasto: g, glosas: GLOSAS_DE_GASTO, hoy: "2026-09-30", acuse: null, huecos: [] });
  assert.match(h, /\?p=semana&sem=2026-08-31/, "la semana vista enlaza a ella como periodo");
  assert.doesNotMatch(h, /\?p=semana&sem=2026-09-28/, "la semana sin observación no enlaza");
  assert.match(h, /⊘<\/td>/, "la celda sin observación se dibuja como hueco");
});


test("history opens largest-first uncategorized review across cards and accounts; saved category survives reload", async () => {
  await conHogar("categorias", async dir => {
    const db = openLedger(join(dir, "l.sqlite"));
    for (const [inst, conv, c, descriptions] of [
      ["_cuentas/banco-sintetico/cheques", "activo", "e", [["COMPRA MEDIANA ZZQ SINT", -250000], ["COMPRA CHICA ZZQ SINT", -500]]],
      ["banco-sintetico/tarjeta", "deuda", "f", [["COMPRA GRANDE ZZQ SINT", -900000], ...Array.from({ length: 35 }, (_, i) => [`COMPRA MENOR QZZ ${i}`, -10])]],
    ]) {
      const digest = c.repeat(64);
      const e = insertEstado(db, { institucion: inst, periodo: "2026-09", archivo: "sintetico.pdf", origen_sha256: digest, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
      insertTransacciones(db, e, descriptions.map(([descripcion, monto_centavos], i) => ({ fecha: `2026-09-${String((i % 28) + 1).padStart(2, "0")}`, descripcion, monto_centavos, moneda: "MXN" })), digest);
      db.prepare("INSERT INTO asercion_saldo(institucion,periodo,convencion,saldo_cierre_centavos,origen_sha256,fuente,creada_en) VALUES (?,'2026-09',?,0,?,'documento','2026-10-01T00:00:00Z')").run(inst, conv, digest);
    }
    db.close();
    const pedir = app(dir);
    const history = pedir("GET", RUTAS.gasto, {}, { mes: "2026-09", cat: "sin-categoria" });
    assert.match(history.cuerpo, /href="\/cola\?c=pendientes"/);
    const queue = pedir("GET", RUTAS.cola, {}, { c: "pendientes" });
    assert.equal(queue.codigo, 200);
    const disclosed = queue.cuerpo.match(/30 de (\d+) fila/);
    assert.ok(disclosed && Number(disclosed[1]) > 30, "queue cap must disclose the full pending count");
    assert.ok(queue.cuerpo.indexOf("COMPRA GRANDE ZZQ") < queue.cuerpo.indexOf("COMPRA MEDIANA ZZQ"));
    assert.ok(queue.cuerpo.indexOf("COMPRA MEDIANA ZZQ") < queue.cuerpo.indexOf("COMPRA CHICA ZZQ"));
    const form = formularios(queue.cuerpo).find(f => f.action === RUTAS.colaSimular);
    const field = form.dentro.match(/<select name="(r\.[^"]+)"/)[1];
    const answer = { ...ocultos(form.dentro), [field]: "gasto.compras" };
    assert.equal(existsSync(rutas(dir).store), false);
    const simulated = pedir("POST", RUTAS.colaSimular, answer);
    assert.equal(simulated.codigo, 200);
    assert.equal(existsSync(rutas(dir).store), false, "simulation must not persist");
    const save = formularios(simulated.cuerpo).find(f => f.action === RUTAS.colaGuardar);
    const body = ocultos(save.dentro);
    assert.equal(pedir("POST", RUTAS.colaGuardar, { ...body, token: "invalid" }).codigo, 409);
    assert.equal(existsSync(rutas(dir).store), false);
    assert.equal(pedir("POST", RUTAS.colaGuardar, body).codigo, 200);
    const persisted = JSON.parse(readFileSync(rutas(dir).store, "utf8"));
    assert.equal(persisted.overrides.find(o => `r.${o.linea_hash}` === field)?.categoria, "gasto.compras");
    assert.doesNotMatch(app(dir)("GET", RUTAS.cola, {}, { c: "pendientes" }).cuerpo, /COMPRA GRANDE ZZQ/);
    const refreshed = app(dir)("GET", RUTAS.gasto, {}, { mes: "2026-09", cat: "gasto.compras" });
    assert.match(refreshed.cuerpo, /COMPRA GRANDE ZZQ/, "history recomposes saved category without an apply-to-ledger step");
  });
});

test("terminal declara 30 mostradas de 45 pendientes sin revelar importes", async () => {
 await conHogar("completo", async dir => {
  const db = openLedger(join(dir, "l.sqlite"));
  const digest = createHash("sha256").update("cola-terminal-sintetica").digest("hex");
  const e = insertEstado(db, { institucion: "banco-sintetico/tarjeta", periodo: "2020-01", archivo: "sintetico.pdf", origen_sha256: digest, formato: "pdf", ingerido_en: "2020-02-01T00:00:00Z" });
  insertTransacciones(db, e, Array.from({ length: 45 }, (_, i) => ({ fecha: "2020-01-15", descripcion: `ZZQ SINTETICO ${i}`, monto_centavos: -987654, moneda: "MXN" })), digest);
  db.close();
  const r = spawnSync(process.execPath, ["scripts/reclasificar.mjs", "--db", join(dir, "l.sqlite"), "--local", join(dir, "ausente.json"), "--store", join(dir, "recl.json"), "--mes", "2020-01", "--lado", "cargo", "--limite", "30"], { cwd: RAIZ, input: "q\n", encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /reclasificar: 30 de 45 fila\(s\) de 'sin-categoria'/);
  assert.doesNotMatch(r.stdout, /987[,.]?654|9[,.]876/);
 });
});

test('PP2: Ordenar compras tiene destino propio, cobertura de PP1 y no escribe', async () => {
  await conHogar('categorias', async (dir) => {
    const antes = sha(dir);
    const ins = leerInsumos(rutas(dir), { hoy: HOY }).insumos;
    const pp1 = pendientesDeClasificacion({ filas: componer(ins).filas, sinCategoria: ins.tax.sin_categoria }).meses[0];
    const mes = pp1.mes;
    const compras = ordenarCompras(ins, mes);
    assert.deepEqual(compras.cobertura, { movimientos: pp1.movimientos, por_ordenar: pp1.sin_categoria, pct: 100 - pp1.pct });
    const agrupados = agruparResiduo({ filas: componer(ins).filas.filter((f) => f.fecha.startsWith(mes)), tax: ins.tax, partidos: new Set(ins.sesion.partidos) });
    assert.deepEqual(compras.grupos, agrupados.grupos.map((g) => ({ nombre: g.clave ?? 'Movimientos con el mismo importe', n: g.filas.length })));
    assert.deepEqual(ordenarCompras(null, mes), { mes, cobertura: null, grupos: null });
    const r = await app(dir)('GET', '/gasto/ordenar', {}, { mes });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /<h1>Ordenar compras<\/h1>/);
    assert.match(r.cuerpo, /href="\/grupos"/);
    assert.match(r.cuerpo, /href="\/cola\?c=pendientes"/);
    assert.match(r.cuerpo, /aria-current="page"[^>]*>[\s\S]*?Tu gasto/);
    assert.equal(sha(dir), antes);
    const portada = await app(dir)('GET', '/');
    assert.doesNotMatch(portada.cuerpo, /Grupos pendientes|Gastos sin categoría|La sesión de grupos/);
    const gasto = await app(dir)('GET', '/gasto');
    assert.match(gasto.cuerpo, /href="\/gasto\/ordenar"/);
    const sinMes = await app(dir)('GET', '/gasto/ordenar', {}, { mes: '2099-01' });
    assert.equal(sinMes.codigo, 200);
    assert.match(sinMes.cuerpo, /⊘ Sin datos/);
    assert.doesNotMatch(sinMes.cuerpo, /100 %|0 por ordenar/);
    assert.equal((await app(dir)('GET', '/gasto/ordenar', {}, { mes: '2026-13' })).codigo, 400);
    assert.equal((await app(dir)('POST', '/gasto/ordenar')).codigo, 405);
    const ilegible = await manejar({ metodo: 'GET', ruta: '/gasto/ordenar', ctx: { rutas: { ...rutas(dir), taxonomia: join(dir, 'ausente.json') }, hoy: HOY } });
    assert.equal(ilegible.codigo, 200);
    assert.match(ilegible.cuerpo, /⊘ Sin datos/);
    assert.doesNotMatch(ilegible.cuerpo, /100 %|0 por ordenar/);
  });
});

// FINC-101 (v1.9, gap «Tu gasto»): the page ran ~5 000 px; the four lower bands are born folded, content intact.
test("tu gasto: lo que no responde «en qué se fue» nace plegado, con todos sus bloques en la página", async () => {
  await conHogar("categorias", async (dir) => {
    const h = app(dir)("GET", RUTAS.gasto).cuerpo;
    const plegadas = [...h.matchAll(/<details class="k-franja gas-plegable" data-franja="([a-z-]+)">([\s\S]*?)<\/details>\s*(?=<details class="k-franja|<script|<\/main|<\/div>)/g)].map((m) => m[1]);
    assert.deepEqual(plegadas, ["gas-dicen", "gas-mover", "gas-fuga", "gas-nove"]);
    for (const b of ["habitos", "recortable", "banco", "fugas", "ciegos"]) assert.match(h, new RegExp(`data-bloque="${b}"`));
    const abiertas = [...h.matchAll(/<details class="k-franja gas-plegable"[^>]*\bopen\b/g)];
    assert.equal(abiertas.length, 0);
    for (const arriba of ["resumen", "categorias", "tendencia"]) {
      assert.ok(h.indexOf(`data-bloque="${arriba}"`) < h.indexOf('class="k-franja gas-plegable"'), `${arriba} queda a la vista, antes de lo plegado`);
    }
  });
});
