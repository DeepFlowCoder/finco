// Intención: FIC-38 «lenguaje claro» — ninguna pantalla de uso diario le pide a una persona abrir la
// terminal ni le habla con palabras de la máquina; lo de mantenimiento va plegado y marcado, al final de «Tu registro» y en «Aparatos».
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MOTIVOS_DE_AHORRO } from "./plan-ahorro.mjs";
import { NO_SE_GUARDA } from "./escenario.mjs";
import { MOTIVOS_DE_PAGOS } from "./pagos-modelo.mjs";
import { MOTIVOS_DEL_TABLERO } from "./tablero-hogar-modelo.mjs";
import { GLOSAS_DE_ACCION } from "./acciones/comun.mjs";
import { GLOSAS_DE_BAJA } from "./acciones/baja.mjs";
import { GLOSAS_DEL_JUICIO } from "./acciones/registro.mjs";
import { GLOSAS_DEL_DESPACHO } from "./app-local/rutas/comun.mjs";
import { GLOSAS_DE_INSUMOS } from "./app-local/insumos.mjs";
import { MOTIVOS_DE_PORTERO } from "./app-local/portero.mjs";
import { paginaAparatos } from "./app-local/pantallas/aparatos.mjs";
import { COMANDO_DE_LA_PUERTA } from "./acciones/aparatos.mjs";
import { ESTADOS_OFERTA } from "./version-ofertas.mjs";
import { paginaNovedades } from "./app-local/pantallas/novedades.mjs";
import { compareWithClosedList, CLOSED_LIST_PAGES, checkPage } from "../../tests/herramientas/arnes-reglas.mjs";
import { PALABRAS_QUE_NO_LLEGAN, MARCA_MANTENIMIENTO, juzgarPagina, frasesDe, textoVisible } from "./lenguaje-claro.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ids = (html) => juzgarPagina(html).map((h) => h.id);

// Frases que la app dijo de verdad antes de este cambio, una por palabra de la lista.
const ASI_HABLABA = {
  comando: "Márcalo en la Mac: <code>sh ops/pagos.sh pague</code>",
  terminal: "<summary>Lo que sigue en la terminal</summary> Se hacen en la terminal de la Mac.",
  ledger: "Sin movimientos en el ledger: may 2026, jun 2026",
  "hueco-no-cero": "no hay documento — es un HUECO, no un cero",
  enrolar: "<h2>Enrola este dispositivo</h2>",
  "modelo-v5": "se cambian en la Mac · modelo v5.",
  "cobertura-ciega": "la carpeta de estados no está donde se esperaba: la cobertura queda ciega hasta que viva ahí",
  "fuentes-sin-leer": "Faltan fuentes de tu registro por leer.",
  // FIC-79: la pestaña «Planear».
  "codigo-de-decision": "colchón: medio mes de lo necesario ANTES de acelerar; el resto hasta 1 mes, en paralelo con el 10 % del abono (D-C)",
  "version-futura": "las compras a meses por tarjeta todavía no se leen del estado de cuenta (v2: el lector de amex).",
  "clave-de-maquina": "<li>abono-mensual-extra: $1,200.00 ≈7</li>",
  // FIC-127: lo que quedaba en «Planear» y en el tablero del hogar.
  "pull-request": "La serie medida por mes llega con su propio PR; los TRES niveles se dibujan abajo, con el orden recomendado.",
  "tabla-del-libro": "PROVISIONAL · 3 fila(s) provisionales (export de actividad o gasto anotado); no entran a transaccion ni al cuadre.",
  "motivo-entre-corchetes": "Sin línea de tiempo [no-se-salda-en-el-horizonte].",
  // Visual harness (FINC-48 part 1): the app shows «Cargada el 2026-04-16» and «gasto_fijo» on the payment page.
  "fecha-cruda": "Cargada el 2026-04-16 01:30. No confirma actividad posterior.",
  "clave-snake": "Clase de gasto: gasto_fijo",
  "jerga-de-juez": "Lo dicen los jueces del plan.",
  "jerga-de-cifra": "Cada cifra trae su denominador y su estado derivado.",
  "abrir-la-puerta": "<a href=\"/registro\">Abrir la puerta</a> o Abrir la vista",
  "del-modelo": "<option>el mínimo (del modelo)</option>",
  "simular-en-pagos": "<button>Simular</button>",
  "elegir-referencia": "<button>elegir p2:2</button>",
  // The shape the rule catches; the app does not say it today (the export does not carry it).
  "referencia-interna": "Lo que falta: FIC-48, en el plan.",
};

test("la lista cerrada atrapa cada frase que la app decía antes, y sólo una por palabra", () => {
  assert.deepEqual(Object.keys(ASI_HABLABA).sort(), PALABRAS_QUE_NO_LLEGAN.map((p) => p.id).sort());
  for (const [id, frase] of Object.entries(ASI_HABLABA)) {
    assert.deepEqual(ids(`<title>finco · pagos hechos</title><main><p>${frase}</p></main>`), [id], id);
  }
});

test("FINC-61 · «ya lo pagué» no dice ninguna forma de «simular», y las otras pantallas la conservan", () => {
  for (const frase of ["Simular", "simular el retiro", "Algo cambió: vuelve a simular", "Simulación · Auto", "ya simulado", "el juez de la quincena", "los jueces del plan"]) {
    const pagos = `<title>finco · pagos hechos</title><main><p>${frase}</p></main>`;
    assert.ok(ids(pagos).length > 0, `no atrapa «${frase}»`);
  }
  assert.deepEqual(ids("<title>finco · tu registro</title><main><p>Simular el retiro · Simulación · vuelve a simular</p></main>"), []);
});

test("las palabras de la lista no atrapan lo que sí se le dice a una persona", () => {
  const bien = "<p>Tu libro sigue al día. Sin dato, no es cero: «Confirmar un dato» te dice qué falta. Vincula este teléfono con el código de la Mac. A ciegas no se aplica. Cada transacción cuenta una vez [ver abajo].</p>";
  assert.deepEqual(ids(bien), []);
});

test("un comando sólo se nombra dentro del bloque plegado de mantenimiento", () => {
  const cmd = "<code>sh ops/documentos.sh ordenar</code>";
  const plegado = `<details ${MARCA_MANTENIMIENTO}><summary>Para quien mantiene la app</summary><p>En la terminal de la Mac: ${cmd}</p></details>`;
  assert.deepEqual(ids(`<main><p>Listo.</p>${plegado}</main>`), []);
  assert.deepEqual(ids(`<main>${plegado}<p>Corre ${cmd}</p></main>`), ["comando"], "fuera del bloque sigue siendo un comando");
  assert.ok(textoVisible(`<main>${plegado}</main>`, { conMantenimiento: true }).includes("sh ops/documentos.sh"));
});

test("⊘ siempre con palabras: pegadas, con nombre accesible o en su leyenda", () => {
  assert.deepEqual(ids('<p><span aria-hidden="true">⊘</span> No se pudo leer el estado.</p>'), []);
  assert.deepEqual(ids('<table><tr><td class="hueco" title="sin observación: no se puede afirmar un cero">⊘</td></tr></table>'), []);
  assert.deepEqual(ids("<p>⊘ = sin observación; → = futuro</p>"), []);
  assert.deepEqual(ids("<table><tr><td>$600</td><td>⊘</td><td>⊘</td></tr></table>"), ["glifo-sin-palabras", "glifo-sin-palabras"]);
  assert.deepEqual(ids("<p>Hoy ⊘</p>"), ["glifo-sin-palabras"]);
});

test("un estado vacío o de error dice qué pasó y el paso que sigue en dos frases", () => {
  assert.deepEqual(frasesDe("✗ No se pudo: ese grupo cambió. Vuelve a simular."), ["No se pudo: ese grupo cambió.", "Vuelve a simular."]);
  assert.deepEqual(frasesDe("Cubre 3.5 meses de gasto. Sí."), ["Cubre 3.5 meses de gasto.", "Sí."]);
  const largo = '<div class="vacio"><b>Nada se guarda todavía.</b> Elige y toca Simular. Aquí verás qué cambia. Simular no escribe.</div>';
  assert.deepEqual(ids(largo), ["mas-de-dos-frases"]);
  const bien = '<div class="vacio"><b>Nada se guarda todavía.</b> Elige y toca Simular: aquí verás qué cambia.</div>';
  assert.deepEqual(ids(bien), []);
  const rechazo = '<div class="marca-hueco" data-hueco="grupo-cambio"><span class="clase">↻ grupo-cambio-sin-aviso</span> — ese grupo cambió.</div>';
  assert.deepEqual(ids(rechazo), ["codigo-de-maquina"], "el nombre de la clase es de la máquina");
});

test("un comando de node también es un comando", () => {
  assert.deepEqual(ids("<p>Se guarda con node scripts/reconciliar.mjs</p>"), ["comando"]);
});

// El volcado sintético no dibuja cada estado: las glosas que llegan a una pantalla se juzgan en su diccionario.
test("ninguna glosa que llega a una pantalla trae una palabra de la lista", () => {
  const diccionarios = { MOTIVOS_DE_AHORRO, MOTIVOS_DE_PAGOS, MOTIVOS_DEL_TABLERO, GLOSAS_DE_ACCION, GLOSAS_DE_BAJA, GLOSAS_DEL_JUICIO, GLOSAS_DEL_DESPACHO, GLOSAS_DE_INSUMOS, MOTIVOS_DE_PORTERO, NO_SE_GUARDA };
  const malas = Object.entries(diccionarios).flatMap(([nombre, d]) => Object.entries(d)
    .filter(([, v]) => typeof v === "string")
    .flatMap(([clave, v]) => juzgarPagina(`<p>${v}</p>`).map((h) => `${nombre}.${clave}: ${h.id}`)));
  assert.deepEqual(malas, []);
});

test("pages exported to a relative directory pass the page rules and keep commands inside maintenance blocks", () => {
  const dir = mkdtempSync(join(tmpdir(), "lenguaje-claro-"));
  try {
    const exporter = join(RAIZ, "tests", "herramientas", "app-local-sintetica.mjs");
    const r = spawnSync(process.execPath, [exporter, basename(dir)], { cwd: dirname(dir), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const paginas = readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
    assert.ok(paginas.length >= 204, `el volcado trae los 204 estados (${paginas.length})`);
    const leidas = Object.fromEntries(paginas.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
    // Every page's rules (text, structure and charts) against the closed list, in both directions.
    const malas = paginas.flatMap((f) => {
      const { uncovered, stale } = compareWithClosedList(f, checkPage(leidas[f]), CLOSED_LIST_PAGES);
      return [...uncovered.map((r) => `${f}: ${r} outside the closed list`), ...stale.map((r) => `${f}: ${r} no longer breaks; remove it from CLOSED_LIST_PAGES`)];
    });
    assert.deepEqual(malas, []);

    // La marca sólo la llevan las dos pantallas que la plan nombra: «Tu registro» y «Aparatos».
    const tituloDe = (f) => /<title>([^<]*)/.exec(leidas[f])?.[1];
    const conMarca = paginas.filter((f) => leidas[f].includes(MARCA_MANTENIMIENTO)).map(tituloDe);
    assert.deepEqual([...new Set(conMarca)].sort(), ["finco · aparatos", "finco · tu registro"]);

    // «Tus tareas» ya no manda a la terminal; el mantenimiento vive plegado al final de «Tu registro».
    assert.ok(!textoVisible(leidas["portada.html"], { conMantenimiento: true }).includes("terminal"));
    const registro = leidas["registro.html"];
    const pliegue = new RegExp(`<details[^>]*${MARCA_MANTENIMIENTO}[^>]*>[\\s\\S]*?</details>\\s*</div>`).exec(registro);
    assert.ok(pliegue, "«Tu registro» trae el bloque de mantenimiento al final");
    assert.ok(!pliegue[0].includes("<details", 10), "el bloque no anida otro plegable");
    assert.ok(textoVisible(pliegue[0], { conMantenimiento: true }).includes("sh ops/documentos.sh ordenar"));
    assert.ok(!textoVisible(registro).includes("ops/dev/corregir.sh"), "lo de mantenimiento no se repite fuera del bloque");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// El volcado sintético no dibuja ninguna oferta de versión: cada estado de «Novedades» se juzga aquí.
test("«Novedades» dice cada estado de la oferta de versión en palabras, sin comando fuera del bloque de mantenimiento", () => {
  const notas = { nuevos: ["Instalar desde la ventana"], arreglos: [], por_dentro: 1 };
  for (const estado of ESTADOS_OFERTA) {
    const oferta = { estado, omitidas: [], puede_volver: estado === "lista", ...(estado === "lista" ? { version: "v1.1", notas } : {}) };
    const html = paginaNovedades({ novedades: { versiones: [], ilegibles: 0, instalada: { estado: "instalada", version: "v1.0" }, oferta } });
    assert.deepEqual(juzgarPagina(html), [], estado);
  }
});

// Going back is offered only with a saved previous version: without one the page says so and why.
test("«Novedades» dice que no hay versión anterior guardada cuando no hay a dónde volver, y se calla cuando la hay", () => {
  const novedades = (puede_volver) => ({ versiones: [], ilegibles: 0, instalada: { estado: "instalada", version: "v1.0" }, oferta: { estado: "al-dia", omitidas: [], puede_volver } });
  const sin = paginaNovedades({ novedades: novedades(false) });
  assert.deepEqual(juzgarPagina(sin), []);
  assert.ok(textoVisible(sin).includes("No hay una versión anterior guardada. finco la guarda cuando instalas una versión nueva desde aquí"));
  assert.ok(!textoVisible(paginaNovedades({ novedades: novedades(true) })).includes("No hay una versión anterior guardada"));
});

// Una instalación nueva no tiene personas: el volcado sintético no dibuja ese estado y la pantalla lo dice con su propio texto.
test("«Aparatos» sin personas en la lista dice el paso y su comando sólo plegado", () => {
  const html = paginaAparatos({ aparatos: { puerta: { estado: "apagada" }, comando: COMANDO_DE_LA_PUERTA, personas: [], lista: "ok", dispositivos: [], emparejamiento: null } });
  assert.deepEqual(juzgarPagina(html), []);
  assert.ok(textoVisible(html).includes("se agregan desde la Mac"));
  assert.ok(!textoVisible(html).includes("hogar.sh persona"));
  assert.ok(textoVisible(html, { conMantenimiento: true }).includes("sh ops/hogar.sh persona"));
});
