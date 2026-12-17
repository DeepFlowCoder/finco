// Tests de la VISTA de «Pagos y deuda» (SPEC-tablero§14-A/D, PR 3 del plan). La promesa que se
// falsea: la vista DIBUJA lo que el modelo ya decidió y no juzga nada; la sección que no es
// confiable calla SUS cifras (no la página entera); la copia enmascarada no puede llevar un monto;
// y `pagos.mjs --html` no escribe un byte donde git pueda rastrearlo.
// Material SINTÉTICO (`tests/fixtures/pagos/` y un ledger sembrado acá); ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  renderPagos, capaVeredicto, celda, hueco, notas, pesos, CSS_PAGOS,
  CARAS_DE_VEREDICTO, PASOS, CLASES, MAX_CHIPS,
} from "./pagos-pantalla.mjs";
import { construirModeloPagos, glosaDeMotivo } from "./pagos-modelo.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";
import { compareWithClosedList } from "../../tests/herramientas/arnes-reglas.mjs";
import {
  validarModeloPagos, proyectarSinMontos, celda as nuevaCelda,
  MOTIVOS_DE_CABE, PASOS_DE_CASCADA, CLASES_DE_EVENTO,
} from "./pagos-contrato.mjs";
import { openLedger, migrate, insertEstado, upsertAsercion, guardarDeclaracion } from "./ledger.mjs";
import { escribirSalidaSegura } from "./salida-segura.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const FIX = join(RAIZ, "tests", "fixtures", "pagos");
const FIXTURES = ["denso", "diferido-ciego", "gemelos"];
const insumos = (nombre) => JSON.parse(readFileSync(join(FIX, `insumos-${nombre}.json`), "utf8"));
const modelo = (nombre) => { const i = insumos(nombre); return construirModeloPagos(i, { hoy: i._hoy }); };
const clon = (x) => JSON.parse(JSON.stringify(x));
const valido = (m) => { const v = validarModeloPagos(m); assert.equal(v.ok, true, JSON.stringify(v.errores)); return m; };

/** El HTML de UNA sección (`<section … id="X">` … `</section>`), jamás la página entera (0170). */
function seccion(html, id) {
  const i = html.indexOf(`id="${id}"`);
  assert.ok(i >= 0, `no hay sección ${id}`);
  const ini = html.lastIndexOf("<section", i);
  return html.slice(ini, html.indexOf("</section>", i) + "</section>".length);
}
/** El HTML de UNA ficha (`<article … id="ficha-n">`). */
function ficha(html, m, etiqueta) {
  const n = m.fichas.findIndex((f) => f.etiqueta === etiqueta);
  assert.ok(n >= 0, `no hay ficha ${etiqueta}`);
  const i = html.indexOf(`id="ficha-${n + 1}"`);
  return html.slice(html.lastIndexOf("<article", i), html.indexOf("</article>", i) + "</article>".length);
}
/** El texto que se lee SIN CSS: sin `<style>` y BORRANDO las etiquetas (no cambiándolas por un espacio, 0187). */
const sinCss = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "");

// ── (1) SINTAXIS: la vista no importa ninguna librería de dominio ──────────────────────────

test("(1) la vista importa SÓLO `pagina-local.mjs` y `pagos-contrato.mjs` — ni dominio, ni `node:*`", () => {
  const src = readFileSync(join(HERE, "pagos-pantalla.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  const imports = [...src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gms)].map((x) => x[1]);
  assert.ok(imports.length >= 2, "no se leyó ni una importación: el test sería vacuo");
  assert.deepEqual([...new Set(imports)].sort(), ["./graficas.mjs", "./nombres-del-hogar.mjs", "./pagina-local.mjs", "./pagos-contrato.mjs"]);
  // `nombres-del-hogar` es VOCABULARIO, no dominio: una hoja sin imports (recibos 0306 y 0308).
  assert.doesNotMatch(readFileSync(join(HERE, "nombres-del-hogar.mjs"), "utf8"), /^\s*import\s/m, "nombres-del-hogar dejó de ser hoja");
  // Tampoco por la puerta de atrás: ni un `import(` dinámico ni un `require(`.
  assert.equal(/\bimport\s*\(|\brequire\s*\(/.test(src), false, "la vista carga módulos dinámicamente");
  for (const prohibido of ["verificacion", "tarjetas", "cortes-de-pago", "abono-deuda", "ledger", "pagos-modelo", "node:"]) {
    assert.equal(imports.some((x) => x.includes(prohibido)), false, `la vista importa ${prohibido}`);
  }
});

test("los rótulos de la vista cubren EXACTAMENTE los vocabularios cerrados del contrato", () => {
  assert.deepEqual(Object.keys(CARAS_DE_VEREDICTO).sort(), [...MOTIVOS_DE_CABE].sort());
  assert.deepEqual(Object.keys(PASOS).sort(), [...PASOS_DE_CASCADA].sort());
  assert.deepEqual(Object.keys(CLASES).sort(), [...CLASES_DE_EVENTO].sort());
});

test("un modelo que NO cumple el contrato no se dibuja «con lo que haya»: se rechaza nombrado", () => {
  const m = clon(modelo("denso"));
  delete m.veredicto.exigido.estado;
  assert.throws(() => renderPagos(m), /\[modelo-invalido\].*veredicto\.exigido: celda-sin-estado/);
});

// ── (2) SIN RED, SIN JAVASCRIPT, SIN ESCRITURA ─────────────────────────────────────────────

test("(2) la página no trae NADA de afuera: sin script, link, src=, ://, url( ni manejadores — en los 3 fixtures y las 2 caras", () => {
  for (const f of FIXTURES) {
    for (const montos of [false, true]) {
      const html = renderPagos(modelo(f), { montos });
      for (const [re, nombre] of [[/<script/i, "<script>"], [/<link/i, "<link>"], [/\bsrc\s*=/i, "src="],
        [/:\/\//, "://"], [/url\(/i, "url("], [/\son[a-z]+\s*=/i, "manejador en línea"]]) {
        assert.equal(re.test(html), false, `${f} (montos ${montos}) trae ${nombre}`);
      }
      assert.match(html, /<meta name="viewport"/, "sin viewport, Safari maqueta a 980 px");
    }
  }
});

test("D6 ENMENDADA (§pago-hecho-4, D-P4): la casilla efímera se RETIRA — ni un `<input>` ni un `<form>`, y el límite dice dónde se marca", () => {
  const html = renderPagos(modelo("denso"), { montos: true });
  assert.equal((html.match(/<input[^>]*>/g) ?? []).length, 0, "una casilla «ya lo pagué» en el teléfono es el segundo significado de la marca");
  assert.equal(/<form/i.test(html), false, "la vista estrenó un formulario: es de sólo lectura");
  assert.match(sinCss(html), /Márcalo en la Mac, en «Ya lo pagué»\./);
  assert.doesNotMatch(sinCss(html), /no se guarda\)/);
});

// ── (3) POR CELDA, NO POR PÁGINA ───────────────────────────────────────────────────────────

test("(3a) compuerta NO confiable ⇒ ESA sección calla sus cifras y dibuja el desglose y los chips; la de al lado sigue rindiendo", () => {
  const m = modelo("diferido-ciego");
  assert.equal(m.veredicto.compuerta.estado, "no-confiable", "el fixture dejó de cerrar el veredicto");
  assert.equal(m.agenda.compuerta.estado, "confiable");
  const html = renderPagos(m, { montos: true });
  const ver = seccion(html, "veredicto");
  assert.equal(ver.includes("$"), false, "el veredicto cerrado rinde una cifra");
  assert.match(ver, /class="hueco"/);
  assert.ok(ver.includes(m.veredicto.compuerta.desglose), "falta el desglose de rastroDeFaltantes");
  for (const f of m.veredicto.compuerta.faltan.slice(0, MAX_CHIPS)) assert.ok(ver.includes(`${f.etiqueta}·${f.campo}`), "falta el chip del campo");
  assert.match(sinCss(ver), /⚠ cerrado/, "la palabra va DENTRO del renglón, con su glifo");
  assert.ok(ver.includes("se lista en «Confirmar un dato»"), "falta dónde se ve lo que falta");
  assert.ok(!ver.includes(m.veredicto.compuerta.precondicion.texto), "la página no nombra el comando");
  // POR CELDA: la PÁGINA sí lleva cifras (otras secciones son confiables).
  assert.ok(html.includes("$"), "la página entera calló: el test no distinguiría sección de página");
});

test("(3b) POR FICHA: una tarjeta cerrada no rinde ni un peso, su vecina confiable sí — en la MISMA página", () => {
  const m = modelo("diferido-ciego");
  const html = renderPagos(m, { montos: true });
  const cerrada = m.fichas.find((f) => f.compuerta.estado === "no-confiable");
  const abierta = m.fichas.find((f) => f.compuerta.estado === "confiable" && f.tres_numeros.pngi.estado !== "sin-dato");
  assert.ok(cerrada && abierta, "el fixture dejó de tener una ficha de cada clase");
  const fc = ficha(html, m, cerrada.etiqueta);
  assert.equal(fc.includes("$"), false, "la ficha cerrada rinde una cifra");
  assert.ok(fc.includes(cerrada.compuerta.desglose));
  const fa = ficha(html, m, abierta.etiqueta);
  assert.ok(fa.includes(pesos(abierta.tres_numeros.pngi.centavos)), "la ficha abierta no rinde su «para no generar intereses»");
});

test("(3c) compuerta confiable ⇒ la sección contiene sus cifras", () => {
  const m = modelo("denso");
  const ver = seccion(renderPagos(m, { montos: true }), "veredicto");
  assert.ok(ver.includes(pesos(m.veredicto.disponible.centavos)));
  assert.ok(ver.includes(pesos(m.veredicto.exigido.centavos)));
  assert.equal(ver.includes('class="hueco"'), false);
});

test("(3d) una Celda `sin-dato` ⇒ `.ghost` + «sin dato» + la glosa de SU motivo, nunca un cero", () => {
  const m = modelo("gemelos");
  const f = m.fichas.find((x) => x.compuerta.estado === "confiable" && x.tres_numeros.minimo.estado === "sin-dato");
  assert.ok(f, "el fixture dejó de tener un mínimo sin dato en una ficha abierta");
  const html = renderPagos(m, { montos: true });
  const fh = ficha(html, m, f.etiqueta);
  const fila = fh.slice(fh.indexOf('class="r min"'), fh.indexOf('class="r pngi"'));
  assert.match(fila, /class="ghost"/);
  assert.ok(fila.includes(f.tres_numeros.minimo.glosa), "falta la glosa del motivo");
  assert.match(sinCss(fila), /— sin dato/);
  assert.equal(/\$0\.00/.test(fila), false, "un hueco se dibujó como cero");
  // Unidad: la celda nula y la oculta son DOS símbolos distintos (— vs ·····).
  const nula = nuevaCelda({ estado: "sin-dato", motivo: "x-y", glosa: "porque sí" });
  assert.match(celda(nula), /— sin dato/);
  assert.match(celda({ estado: "medido", fuente: "modelo", motivo: null, valor_visible: false }), /·····/);
});

// ── (4) LOS TRES ESTADOS DE `cabe`, distinguibles SIN CSS ───────────────────────────────────

function conCabe(cabe, motivo) {
  const m = clon(modelo("denso"));
  const v = m.veredicto;
  v.cabe = cabe;
  v.motivo = motivo;
  if (cabe === false) v.faltante = nuevaCelda({ centavos: 123400, estado: "derivado", fuente: "modelo", supuesto: "s" });
  if (cabe === null) {
    v.exigido = nuevaCelda({ estado: "sin-dato", fuente: "modelo", motivo: "exigido-incompleto", glosa: "g" });
    v.exigido_parcial = nuevaCelda({ centavos: 100000, estado: "derivado", fuente: "modelo", supuesto: "s" });
  }
  return valido(m);
}
const cara = (m) => {
  const ver = seccion(renderPagos(m, { montos: true }), "veredicto");
  const p = ver.slice(ver.indexOf('<p class="a">'), ver.indexOf("</p>", ver.indexOf('<p class="a">')));
  return sinCss(p).trim();
};

test("(4) cabe true / false / null dibujan TRES caras distintas, con el glifo y la palabra DENTRO del renglón", () => {
  const caras = [conCabe(true, "cabe"), conCabe(false, "no-cabe"), conCabe(null, "exigido-incompleto")].map(cara);
  assert.match(caras[0], /^✓ ALCANZA/);
  assert.match(caras[1], /^✕ NO ALCANZA/);
  assert.match(caras[2], /^\? NO SE SABE/);
  assert.equal(new Set(caras).size, 3, `dos estados comparten cara: ${caras.join(" | ")}`);
  // Y la cuarta razón (lo disponible no se declaró) es otro trabajo: otra cara.
  const sinDisp = cara(valido(modelo("gemelos")));
  assert.match(sinDisp, /^\? NO SE SABE — falta declarar lo de «para pagar deudas este mes»/);
});

test("(4b) `exigido-incompleto` rinde la COTA «≥», jamás la suma parcial como el exigido", () => {
  const ver = seccion(renderPagos(conCabe(null, "exigido-incompleto"), { montos: true }), "veredicto");
  assert.match(ver, /≥ \$1,000\.00/);
});

test("(4c) un CABE con alcance parcial no es verde liso: «(parcial)»", () => {
  const m = modelo("denso");
  assert.equal(m.veredicto.alcance_completo, false);
  assert.match(cara(m), /^✓ ALCANZA \(parcial\)/);
});

// ── (5) LAS TRES CIFRAS SEPARADAS Y LA NOTA DEL DIFERIDO ───────────────────────────────────

test("(5) los tres números van en TRES renglones, cada uno con SU celda, y la nota cierra la resta con el diferido", () => {
  const m = modelo("denso");
  const f = m.fichas.find((x) => x.etiqueta === "Tarjeta Azul");
  const fh = ficha(renderPagos(m, { montos: true }), m, f.etiqueta);
  const filas = ["min", "pngi", "tot"].map((k) => {
    const i = fh.indexOf(`class="r ${k}"`);
    assert.ok(i >= 0, `falta el renglón ${k}`);
    return fh.slice(i, fh.indexOf("</div>", fh.indexOf('class="v"', i)));
  });
  const valores = [f.tres_numeros.minimo, f.tres_numeros.pngi, f.tres_numeros.total].map((c) => pesos(c.centavos));
  filas.forEach((fila, j) => {
    assert.ok(fila.includes(valores[j]), `el renglón ${j} no lleva su cifra`);
    assert.equal((fila.match(/\$/g) ?? []).length, 1, "un renglón con dos cifras: están pegadas");
  });
  assert.equal(new Set(valores).size, 3, "el fixture dejó de distinguir las tres cifras");
  const nota = sinCss(fh);
  assert.ok(nota.includes(`Deuda total − para no generar intereses = diferido a meses: ${pesos(f.diferido.centavos)}`));
});

// ── (6) `sin_fecha` ARRIBA del veredicto ───────────────────────────────────────────────────

test("(6) lo que el veredicto NO incluye se dice ARRIBA de él — abierto y cerrado", () => {
  const m = modelo("denso");
  assert.ok(m.veredicto.sin_fecha.length > 0, "el fixture dejó de tener deudas sin fecha");
  const ver = seccion(renderPagos(m, { montos: true }), "veredicto");
  const iSin = ver.indexOf("data-sin-fecha");
  assert.ok(iSin >= 0 && iSin < ver.indexOf('class="ver '), "sin_fecha no va ARRIBA del veredicto");
  for (const s of m.veredicto.sin_fecha) assert.ok(ver.includes(s.etiqueta));
  // Con la compuerta cerrada, sigue arriba del hueco: el alcance no depende de la confianza.
  const g = clon(m);
  g.veredicto.compuerta = clon(modelo("diferido-ciego").veredicto.compuerta);
  const cerrado = seccion(renderPagos(valido(g), { montos: true }), "veredicto");
  assert.ok(cerrado.indexOf("data-sin-fecha") >= 0 && cerrado.indexOf("data-sin-fecha") < cerrado.indexOf('class="hueco"'));
});

// ── (7) LEAK-SAFE: la cara enmascarada no lleva un solo monto ──────────────────────────────

/** Toda celda con número pasa a valer el CENTINELA: si sale, se nota. */
function conCentinela(m, centavos) {
  const visitar = (x) => {
    if (Array.isArray(x)) { x.forEach(visitar); return; }
    if (x == null || typeof x !== "object") return;
    if ("supuesto" in x && "estado" in x && Number.isInteger(x.centavos)) { x.centavos = centavos; return; }
    Object.values(x).forEach(visitar);
  };
  const c = clon(m);
  visitar(c);
  return valido(c);
}

test("(7) leak-safe con CENTINELAS: enmascarada no sale ni el centinela ni un `$`; con --montos sale (control positivo)", () => {
  const CENT = 9876543; // $98,765.43
  for (const f of FIXTURES) {
    const m = conCentinela(modelo(f), CENT);
    const oculta = renderPagos(m);
    for (const marca of ["98,765", "9876543", "98765", "$"]) assert.equal(oculta.includes(marca), false, `${f}: la cara oculta lleva «${marca}»`);
    assert.match(oculta, /·····/, `${f}: la cara oculta no dice que hay un monto apagado`);
    assert.match(oculta, /Montos OCULTOS/);
    assert.ok(renderPagos(m, { montos: true }).includes("$98,765.43"), `${f}: control positivo — el centinela no llegó a la página`);
  }
});

test("(7b) la cara enmascarada se dibuja de `proyectarSinMontos`: la vista ni siquiera RECIBE los montos", () => {
  const src = readFileSync(join(HERE, "pagos-pantalla.mjs"), "utf8");
  assert.match(src, /const m = montos \? modelo : proyectarSinMontos\(modelo\);/);
  // Las capas leen `m` (la proyectada), no el `modelo` crudo.
  const cuerpo = src.slice(src.indexOf("export function renderPagos"), src.indexOf("export const CSS_PAGOS"));
  assert.equal(/capa\w+\(modelo\)|pestanaPlanear\(modelo\)/.test(cuerpo), false);
});

// ── (8) 360 px: lo estático, aquí; la medición en vivo, en `tests/herramientas/medir-pagos-360.sh` ──

test("(8) la hoja de estilos promete el teléfono: cifras ≥ 16 px y todo lo tocable ≥ 44 px", () => {
  assert.match(CSS_PAGOS, /\.num\{[^}]*font-size:16px/);
  for (const sel of [".pestanas a", "a.ir", ".pago", ".plegado summary"]) {
    const re = new RegExp(`${sel.replace(/[.*]/g, (c) => `\\${c}`)}\\{[^}]*min-height:44px`);
    assert.match(CSS_PAGOS, re, `${sel} sin min-height:44px`);
  }
  assert.equal(/url\(|:\/\//.test(CSS_PAGOS), false);
});

test("(8b) FC-086: Pagos takes its corners and caption size from the shared tokens, not private values", () => {
  const radii = [...CSS_PAGOS.matchAll(/border-radius:([^;}]+)/g)].map((m) => m[1]);
  // Hairline marks (1-3 px, 0) and pills stay literal; a panel or control corner takes a token.
  assert.deepEqual(radii.filter((r) => /^(\d+)px$/.test(r) && Number.parseInt(r, 10) > 4 && Number.parseInt(r, 10) < 999), []);
  assert.equal(/font-size:\.8125rem/.test(CSS_PAGOS), false);
});

// ── unidades de la gramática del hueco ─────────────────────────────────────────────────────

test("hueco: `confiable` no dibuja nada; `sin-datos` no enumera campos ni da comando (la puerta falsa de 0169)", () => {
  const base = { n_evaluados: 2, n_faltan: 0, faltan: [], por_motivo: {}, desglose: "", precondicion: { tipo: "ninguna", texto: null } };
  assert.equal(hueco({ ...base, estado: "confiable" }, "x"), "");
  const vacio = hueco({ ...base, estado: "sin-datos", n_evaluados: 0 }, "x");
  assert.match(sinCss(vacio), /⊘ sin datos/);
  assert.equal(/class="campo"|Se abre con/.test(vacio), false);
  const muchos = Array.from({ length: 5 }, (_, i) => ({ entidad: "tarjeta", etiqueta: `T${i}`, campo: "saldo", motivo: "vencido" }));
  const lleno = hueco({ ...base, estado: "no-confiable", n_faltan: 5, faltan: muchos, desglose: "5 ⏰ vencido", precondicion: { tipo: "comando", texto: "cmd" } }, "x");
  assert.equal((lleno.match(/class="campo"/g) ?? []).length, MAX_CHIPS + 1, "los chips no se topean (+N más)");
  assert.match(lleno, /\+2 más/);
});

test("pesos: enteros a texto, sin aritmética de flotantes", () => {
  assert.equal(pesos(0), "$0.00");
  assert.equal(pesos(5), "$0.05");
  assert.equal(pesos(123456789), "$1,234,567.89");
  assert.equal(pesos(-150), "−$1.50");
});

test("pesos: los formatos de D1 = a — redondo para leer, pago con sus centavos si no son cero (recibo 0358)", () => {
  assert.equal(pesos(123456, { formato: "exacto" }), pesos(123456), "exacto es el de siempre");
  assert.equal(pesos(123456, { formato: "redondo" }), "$1,235", "la mitad sube");
  assert.equal(pesos(123449, { formato: "redondo" }), "$1,234");
  assert.equal(pesos(-123450, { formato: "redondo" }), "−$1,235");
  assert.equal(pesos(-49, { formato: "redondo" }), "$0", "un negativo que se redondea a cero no lleva signo");
  assert.equal(pesos(95276, { formato: "pago" }), "$952.76", "lo que se paga no se redondea");
  assert.equal(pesos(45000, { formato: "pago" }), "$450");
  assert.equal(pesos(-150, { formato: "pago" }), "−$1.50");
  assert.throws(() => pesos(100, { formato: "aprox" }), /formato desconocido/);
});

test("celda sin marcas: la cifra estimada va limpia y su supuesto queda en la lista (el tablero, D1 = a)", () => {
  const n = notas({ marcas: false, formato: "redondo" });
  const c = { estado: "derivado", centavos: 1234567, supuesto: "un supuesto" };
  assert.equal(celda(c, n), `<span class="num">$12,346</span>`);
  assert.equal(celda(c, n, { formato: "pago" }), `<span class="num">$12,345.67</span>`, "la celda puede pedir otro formato");
  assert.equal(n.html(), `<ul class="supuestos" aria-label="supuestos de las cifras estimadas"><li>un supuesto</li></ul>`);
  const conMarcas = notas();
  assert.match(celda(c, conMarcas), /\$12,345\.67<\/span><span class="marca">≈1<\/span>/, "fuera del tablero, como siempre");
});

test("capaVeredicto lee la cascada EN SU ORDEN: la frase de acción nombra los pasos como vienen", () => {
  const m = modelo("denso");
  // El orden esperado se toma ANTES de dibujar: una vista que reordenara EN SITIO (`reverse()`)
  // movería también la expectativa, y el test quedaría verde sobre el defecto (medido por sabotaje).
  const ava = m.veredicto.cascada.find((p) => p.paso === "avalancha").items.map((it) => it.etiqueta);
  const texto = sinCss(capaVeredicto(m));
  const accion = texto.slice(texto.indexOf("Paga primero:"));
  const pos = ava.map((e) => accion.indexOf(e));
  assert.ok(pos.every((p) => p >= 0), "la frase no nombra cada deuda de la avalancha");
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, "la frase reordenó la avalancha: la vista eligió un orden");
});

test("la vista NO MUTA el modelo: dibujar dos veces da lo mismo y el objeto sale intacto", () => {
  for (const f of FIXTURES) {
    const m = modelo(f);
    const antes = clon(m);
    const a = renderPagos(m, { montos: true });
    assert.deepEqual(m, antes, `${f}: la vista cambió el modelo que dibuja`);
    assert.equal(renderPagos(m, { montos: true }), a);
  }
});

test("(10) la pestaña Planear dibuja sus gráficas con montos, y las calla sin ellos", () => {
  const html = renderPagos(modelo("denso"), { montos: true });
  assert.match(html, /<figure class="grafica"/, "con montos no hay gráficas en Planear");
  assert.match(html, /Deuda por tarjeta y préstamo/);
  assert.match(html, /Deuda por mes/);
  const oculta = renderPagos(modelo("denso"));
  assert.equal(/<figure class="grafica"/.test(oculta), false, "sin montos se dibujaron gráficas (filtrarían cifras)");
  assert.match(oculta, /Montos OCULTOS \(·····\): las gráficas/);
});

test("(11) Planear dice en palabras por qué no hay orden o línea de tiempo; la clave del motivo queda en `data-motivo`", () => {
  const i = insumos("denso");
  i.declaraciones.abono_extra_mensual = 0;
  const sinLinea = valido(construirModeloPagos(i, { hoy: i._hoy }));
  assert.equal(sinLinea.plan.horizonte.motivo, "no-se-salda-en-el-horizonte");
  // Dos marcadas callan el plan entero con su compuerta: el orden sin motivo sólo se alcanza armado a mano.
  const sinOrden = clon(modelo("denso"));
  sinOrden.plan.orden = { ok: false, motivo: "excepcion-ambigua", glosa: glosaDeMotivo("excepcion-ambigua"), etiquetas: [], filas: [], excluidas: [], sin_dato: [] };
  const linea = seccion(renderPagos(sinLinea, { montos: true }), "planear");
  const orden = seccion(renderPagos(valido(sinOrden), { montos: true }), "planear");
  assert.ok(sinCss(linea).includes("Todavía no se puede decir cuándo. Con ese abono la deuda no termina dentro del horizonte simulado."));
  assert.ok(linea.includes('data-motivo="no-se-salda-en-el-horizonte"'));
  assert.ok(sinCss(orden).includes("⚠ Más de una deuda marcada como prioritaria: no se elige un orden."));
  assert.ok(orden.includes('data-motivo="excepcion-ambigua"'));
  // The closed list of today's breaks: the «al revés» disclosure prints the month as 2027-10 (a raw date).
  // Only shrinks: once that text says the month in words, this entry is stale and the test is red.
  const hallazgos = [...juzgarPagina(linea), ...juzgarPagina(orden)].map((h) => ({ rule: h.id }));
  assert.deepEqual(compareWithClosedList("planear", hallazgos, { planear: ["fecha-cruda"] }), { uncovered: [], stale: [] });
});

test("un motivo del plan sin glosa se rechaza nombrado: no llega mudo, ni como clave, a la página", () => {
  const sinGlosa = (ruta) => {
    const m = clon(modelo("denso"));
    Object.assign(m.plan[ruta], { motivo: "motivo-nuevo", glosa: null });
    return m;
  };
  assert.throws(() => renderPagos(sinGlosa("horizonte")), /\[modelo-invalido\].*plan\.horizonte\.glosa: celda-sin-glosa/);
  assert.throws(() => renderPagos(sinGlosa("orden")), /\[modelo-invalido\].*plan\.orden\.glosa: celda-sin-glosa/);
});

// ── (9) `pagos.mjs --html`: opt-in, y JAMÁS a una ruta rastreable ni a un enlace ───────────

function sembrar(db) {
  migrate(db, join(RAIZ, "db", "migrations"));
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Azul", 1, 1842300, 5000000, "45.5", 19, 10, "bbva", "s1");
  insertEstado(db, { institucion: "bbva", periodo: "2026-09", archivo: "2026-09.pdf", origen_sha256: "sha-sint-bbva-2026-09", formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
  upsertAsercion(db, {
    institucion: "bbva", periodo: "2026-09", convencion: "deuda", saldo_anterior_centavos: 100000, saldo_cierre_centavos: 1542300,
    origen_sha256: "sha-sint-bbva-2026-09", fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: 300000,
  });
  const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  for (const campo of ["saldo", "tasa"]) marca.run("tarjeta", "Azul", campo, "estado-de-cuenta", "2026-09-28");
  for (const campo of ["corte", "pago"]) marca.run("tarjeta", "Azul", campo, "contrato", "2026-08-01");
  guardarDeclaracion(db, { clase: "disponible-mes", mes: "2026-10", centavos: 4500000, declarado_en: "2026-10-01" });
  return db;
}
function ledgerSintetico() {
  const dir = mkdtempSync(join(tmpdir(), "pagos-pantalla-"));
  const ruta = join(dir, "ledger.sqlite");
  sembrar(openLedger(ruta)).close();
  mkdirSync(join(dir, "raiz"));
  return { dir, ruta, raiz: join(dir, "raiz") };
}
const pagos = (args) => spawnSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--hoy", "2026-10-06", ...args], { encoding: "utf8" });

test("(9) --html a una ruta que git RASTREARÍA ⇒ RECHAZADO [salida-rastreable], cero bytes — y antes de abrir el libro", () => {
  const destino = join(RAIZ, "docs", "__pagos-prueba-no-debe-existir__.html");
  assert.equal(existsSync(destino), false);
  const r = pagos(["--db", "/no/existe/ledger.sqlite", "--html", destino]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /RECHAZADO \[salida-rastreable\]/);
  assert.equal(/no encuentro el ledger/.test(r.stderr), false, "la salida se juzgó DESPUÉS de abrir el libro");
  assert.equal(existsSync(destino), false, "se escribió en territorio trackeado");
});

test("(9) --html a un ENLACE ⇒ RECHAZADO [salida-es-symlink], y su destino no recibe un byte", () => {
  const { dir, ruta, raiz } = ledgerSintetico();
  try {
    const destino = join(dir, "destino.html");
    writeFileSync(destino, "");
    const enlace = join(dir, "pagos.html");
    symlinkSync(destino, enlace);
    const r = pagos(["--db", ruta, "--raiz", raiz, "--html", enlace]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /RECHAZADO \[salida-es-symlink\]/);
    assert.equal(statSync(destino).size, 0, "el enlace se siguió: el destino recibió la página");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("(9) control positivo: --html fuera del árbol escribe la página ENMASCARADA (0600); con --montos lleva cifras", () => {
  const { dir, ruta, raiz } = ledgerSintetico();
  try {
    const salida = join(dir, "pagos.html");
    const r = pagos(["--db", ruta, "--raiz", raiz, "--html", salida]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /montos OCULTOS/);
    assert.equal(/\$\d/.test(r.stdout), false, "la terminal imprimió una cifra");
    const oculta = readFileSync(salida, "utf8");
    assert.match(oculta, /Pagos y deuda/);
    assert.equal(oculta.includes("$"), false, "la página enmascarada lleva un monto");
    assert.equal(statSync(salida).mode & 0o777, 0o600);
    const r2 = pagos(["--db", ruta, "--raiz", raiz, "--html", salida, "--montos"]);
    assert.equal(r2.status, 0, r2.stderr);
    assert.ok(readFileSync(salida, "utf8").includes("$15,423.00"), "con --montos la página no lleva el pago del corte");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("(9) --montos solo, o --json con --html, se rechazan por uso", () => {
  assert.equal(pagos(["--montos"]).status, 2);
  assert.equal(pagos(["--json", "--html", join(tmpdir(), "x.html")]).status, 2);
});

test("el CLI declara --html en su lista blanca y no escribe el html por default", () => {
  const src = readFileSync(join(RAIZ, "scripts", "pagos.mjs"), "utf8");
  assert.match(src, /const BANDERAS = new Set\(\[[^\]]*"html"/);
  assert.equal(/writeFileSync/.test(src), false, "el CLI escribe por fuera de salida-segura");
  execFileSync(process.execPath, ["--check", join(RAIZ, "scripts", "pagos.mjs")]);
});

// ── la escritura misma (`salida-segura.mjs`): el segundo juicio, el que corre al escribir ──────
// El CLI juzga ANTES de abrir el libro y VUELVE a juzgar al escribir (entre las dos miradas pudo
// aparecer un enlace). Estos tests miden el segundo sin el primero: si no, el primero lo tapa.

test("salida-segura: una ruta RASTREABLE se niega sin crear el archivo ni su directorio", () => {
  const dir = join(RAIZ, "docs", "__pagos-prueba-dir-no-debe-existir__");
  const r = escribirSalidaSegura(join(dir, "x.html"), "contenido", { raiz: RAIZ });
  assert.deepEqual(r, { ok: false, motivo: "salida-rastreable" });
  assert.equal(existsSync(dir), false, "una negativa dejó un directorio");
});

test("salida-segura: un ENLACE se niega por su nombre y su destino no recibe un byte", () => {
  const dir = mkdtempSync(join(tmpdir(), "salida-segura-"));
  try {
    const destino = join(dir, "destino.html");
    writeFileSync(destino, "");
    symlinkSync(destino, join(dir, "enlace.html"));
    const r = escribirSalidaSegura(join(dir, "enlace.html"), "contenido", { raiz: RAIZ });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "salida-es-symlink");
    assert.equal(statSync(destino).size, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("salida-segura: una ruta permitida se escribe 0600 y devuelve la ruta REAL", () => {
  const dir = mkdtempSync(join(tmpdir(), "salida-segura-"));
  try {
    const r = escribirSalidaSegura(join(dir, "sub", "p.html"), "hola", { raiz: RAIZ });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(readFileSync(r.ruta, "utf8"), "hola");
    assert.equal(statSync(r.ruta).mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
