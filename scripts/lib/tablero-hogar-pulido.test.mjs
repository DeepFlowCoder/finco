// Intención: el pulido visible del tablero (FIC-46, recibo 0449) — un déficit se dice en UNA frase por
// día sin rango negativo, y «Nada por atender» sólo vale para lo que se miró (HUECO ≠ CERO).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { seccionHoy, tableroCompacto, seccionEspera } from "./tablero-hogar-pantalla.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const texto = (html) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");

async function leer(opciones = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tablero-pulido-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
    return leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: join(dir, "asesor"), ...opciones }).tablero;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("un déficit se dice en una frase POR DÍA, sin rango negativo ni el exceso total (quincena $420 arriba, 4 días por delante)", async () => {
  const t = await leer();
  const s = seccionHoy(t);
  assert.match(texto(s), /Ya no hay libre, en los 4 días que quedan: te pasas entre \$89 y \$121 por día/);
  assert.match(s, /<p class="ceja" id="t-hoy">Lo libre de la quincena<\/p>/, "en déficit la ceja no promete lo que no hay");
  assert.doesNotMatch(texto(s), /[−-]\$\d[\d,]*\s*[–—-]\s*[−-]\$\d/, "ningún rango negativo con raya");
});

test("FC-086: the last day and a single provisional row take the singular throughout the dashboard", async () => {
  const t = await leer();
  const seguimiento = { ...t.hoy_.seguimiento, dias_restantes: 1, n_provisional: 1 };
  const page = texto(seccionHoy({ ...t, hoy_: { ...t.hoy_, seguimiento } }));
  assert.match(page, /Ya no hay libre, queda 1 día:/);
  assert.match(page, /1 fila provisional \(/);
  assert.doesNotMatch(page, /1 días|1 filas|día\(s\)|fila\(s\)/);
});

test("un déficit que redondea a cero no dice «te pasas por $0»", async () => {
  const t = await leer();
  const casi = { ...t, hoy_: { ...t.hoy_, diario: { ...t.hoy_.diario, minimo: { ...t.hoy_.diario.minimo, centavos: -10 }, maximo: { ...t.hoy_.diario.maximo, centavos: -4 } } } };
  const f = texto(seccionHoy(casi));
  assert.match(f, /Ya no hay libre para hoy, en los 4 días que quedan/);
  assert.doesNotMatch(f, /te pasas (por|entre|hasta)/);
});

test("A one-cent overshoot is explained even when the two displayed amounts round to the same peso", async () => {
  const model = await leer();
  const q = model.hoy_.quincena;
  const quincena = { ...q, gastado: { ...q.gastado, centavos: q.tope.centavos + 1 }, estado: "pasado", pct: 100 };
  const html = seccionHoy({ ...model, hoy_: { ...model.hoy_, quincena } }, undefined, { overview: true });
  assert.match(html, /aria-label="Llevas \$1,080 de \$1,080 \(100 % del tope\)\. Exceso: menos de \$1\."/);
  assert.match(texto(html), /Exceso: menos de \$1\./);
});

test("sin los conteos del asesor (teléfono) «nada por atender» se dice sólo de lo que se ve aquí; con ellos, sin matiz", async () => {
  const t = await leer();
  const vacio = { ...t.espera, campos_sin_verificar: { n: 0, total: 25 }, sin_diferido: 0, estados_faltan: 0, pendientes: null };
  const compacto = tableroCompacto({ ...t, espera: { ...vacio, propuestas: null, preguntas: null } }, { montos: true });
  assert.match(texto(compacto), /Nada por atender de lo que se ve aquí; lo del asesor se ve en la Mac\./);
  assert.doesNotMatch(texto(compacto), /Nada por atender ahora/);
  const completo = seccionEspera({ ...t, espera: { ...vacio, propuestas: { n: 0, motivo: null }, preguntas: { n: 0, motivo: null } } }, {});
  assert.match(texto(completo), /Nada por atender ahora\./);
});

// Plan FIC-38 parte 6: transiciones entre páginas en CSS puro, apagadas con «menos movimiento»; la
// barra de pestañas tiene cuatro destinos (FIC-48 pregunta 4 = juntar, recibo 0348 precisado) y «Registro» deja el signo de más.
test("la transición entre páginas vive sólo bajo no-preference y la barra deja a Registro sin el signo de más", async () => {
  const { CSS_APP_LOCAL, pagina } = await import("./app-local/pantallas/marco.mjs");
  const { RUTAS } = await import("./app-local/contrato.mjs");
  const bloque = CSS_APP_LOCAL.match(/@media \(prefers-reduced-motion:no-preference\)\{([^\n]*)/)[1];
  assert.match(bloque, /@view-transition\{navigation:auto\}/);
  assert.equal(CSS_APP_LOCAL.split("@view-transition").length - 1, 1, "una sola regla, dentro del bloque");
  const html = pagina({ titulo: "t", encabezado: "t", cuerpo: "<p>x</p>", actual: "registro" });
  assert.doesNotMatch(html, /<script/, "sin JavaScript");
  const barra = html.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)[0];
  assert.equal([...barra.matchAll(/<a href=/g)].length, 4, "cuatro destinos");
  const registro = barra.match(new RegExp(`<a href="${RUTAS.registro}"[\\s\\S]*?</a>`))[0];
  assert.doesNotMatch(registro, /M12 5v14M5 12h14/, "sin signo de más");
});
