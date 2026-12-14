// identidad-app — UNA sola identidad visual para la app local (recibo 0305).
//
// §IDENTIDAD-1 · los tokens de la app son los del tablero, de la MISMA tabla (no una copia).
// §IDENTIDAD-2 · toda gráfica pinta cada categoría con el color de `COLOR_DE_CUBETA`: las leyendas de
//   `/tablero`, dibujado sobre el hogar sintético, se comparan contra la tabla. (`/graficas`, que se
//   comparaba con él, se retiró en el recibo 0318 y lleva al tablero.)
// §IDENTIDAD-3 · el cambio se acota a la app: la hoja base (formulario, «Los Huecos», cobertura,
//   descargas, la puerta del teléfono) no recibe los tokens de la app.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CSS, CSS_TABLERO, CSS_GRAFICAS, TOKENS_DE_COLOR, TOKENS_DE_CATEGORIA, envolver } from "./pagina-local.mjs";
import { CSS_APP_LOCAL } from "./app-local/pantallas/marco.mjs";
import { COLOR_DE_CUBETA } from "./graficas.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Las declaraciones `--t-*` del primer bloque `selector{…}` (el claro) y del de `prefers-color-scheme:dark`. */
function tokensDe(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const claro = css.match(new RegExp(`(?:^|\\n)${esc}\\{([^}]*)\\}`))[1];
  const oscuro = css.match(new RegExp(`@media \\(prefers-color-scheme:dark\\)\\{${esc}\\{([^}]*)\\}\\}`))[1];
  const leer = (b) => Object.fromEntries([...b.matchAll(/--(t-[a-z-]+):(#[0-9a-f]{6})/g)].map(([, k, v]) => [k, v]));
  return { claro: leer(claro), oscuro: leer(oscuro) };
}

test("§IDENTIDAD-1 · la app declara en :root EXACTAMENTE los tokens del tablero, claro y oscuro", () => {
  const app = tokensDe(CSS_APP_LOCAL, ":root");
  const tablero = tokensDe(CSS_TABLERO, ".tablero");
  assert.deepEqual(app, tablero, "la app y el tablero ya no comparten paleta");
  assert.deepEqual(Object.keys(app.claro).sort(), Object.keys(TOKENS_DE_COLOR).sort());
  // Los nombres viejos de la hoja base son ALIAS de los tokens, no colores propios.
  for (const [viejo, token] of [["papel", "t-bg"], ["caja", "t-sup"], ["tinta", "t-tinta"], ["suave", "t-suave"], ["linea", "t-linea"], ["acento", "t-acento"], ["alarma", "t-mal"]]) {
    assert.match(CSS_APP_LOCAL, new RegExp(`--${viejo}:var\\(--${token}\\)`), `--${viejo} no es alias de --${token}`);
  }
  // FC-086: figures and dates share the reading face, not the stack reserved for code.
  assert.match(CSS_APP_LOCAL, /body\{font-family:var\(--t-cuerpo\)/);
  assert.match(CSS_APP_LOCAL, /h1\{font-family:var\(--t-display\)/);
  assert.match(CSS_APP_LOCAL, /--t-cifra:var\(--t-cuerpo\)/);
  assert.match(CSS_APP_LOCAL, /code\{font-family:var\(--t-mono\)/);
  for (const selector of ["td.num,.conteo", ".m-cuando", ".m-monto"]) {
    const rule = CSS_APP_LOCAL.split(`${selector}{`)[1].split("}")[0];
    assert.match(rule, /font-family:var\(--t-cifra\)/, selector);
    assert.match(rule, /font-weight:600/, selector);
    assert.match(rule, /font-variant-numeric:tabular-nums/, selector);
  }
  assert.match(CSS_APP_LOCAL, /\.caja\{[^}]*border-radius:var\(--r-3\);[^}]*box-shadow:none/);
  assert.match(CSS_APP_LOCAL, /\.marca-hueco\{border:1px dashed var\(--t-ojo\)/);
  assert.match(CSS_APP_LOCAL, /\.acuse\{border:1px solid var\(--t-bien\)/);
  assert.match(CSS_APP_LOCAL, /button\.otra\{[^}]*border:1px solid var\(--t-linea-fuerte\)/);
  assert.doesNotMatch(CSS_APP_LOCAL, /url\s*\(|:\/\/|@import/i, "la hoja de la app trae algo de afuera");
});

/** Leyenda de una página: `[nombre, color]` por cada entrada `<i style="background:X"></i>nombre`. */
const leyendas = (html) => [...html.matchAll(/<i style="background:([^";]+)"><\/i>([^<]+)</g)].map(([, color, nombre]) => [nombre.trim(), color]);

/** La cubeta que NOMBRA una entrada de leyenda (las dos páginas las dicen distinto). */
function cubetaDe(nombre) {
  const n = nombre.toLowerCase();
  if (/necesario/.test(n)) return "necesario";
  if (/recortable|gasto libre/.test(n)) return "recortable";
  if (/mixto/.test(n)) return "mixto";
  if (/sin categor/.test(n)) return "sin-categoria";
  if (/costo de (la )?deuda|revolvente/.test(n)) return "deuda";
  return null;
}

test("§IDENTIDAD-2 · el tablero pinta cada categoría con el color de COLOR_DE_CUBETA (hogar sintético)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "identidad-app-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: ROOT, variante: "completo" });
    const ctx = {
      rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
    };
    const tablero = manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta: {}, ctx });
    assert.equal(tablero.codigo, 200);

    const colores = new Set(Object.values(COLOR_DE_CUBETA));
    const porCubeta = (html, quien) => {
      const m = new Map();
      for (const [nombre, color] of leyendas(html)) {
        const c = cubetaDe(nombre);
        if (!c) continue;
        assert.ok(colores.has(color), `${quien}: «${nombre}» pinta ${color}, que no es un color de categoría del tablero`);
        assert.equal(color, COLOR_DE_CUBETA[c], `${quien}: «${nombre}» es ${c} y pinta ${color}`);
        m.set(c, color);
      }
      return m;
    };
    const enTablero = porCubeta(tablero.cuerpo, "/tablero");
    assert.ok(enTablero.size >= 4, `el tablero dejó de dibujar las cubetas que se comparan (${[...enTablero.keys()]})`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§IDENTIDAD-2b · los colores de categoría existen en toda página que dibuja una gráfica", () => {
  for (const t of TOKENS_DE_CATEGORIA) assert.match(CSS_GRAFICAS, new RegExp(`:root\\{[^}]*--${t}:#`), `CSS_GRAFICAS no declara --${t}`);
  for (const v of Object.values(COLOR_DE_CUBETA)) assert.ok(TOKENS_DE_CATEGORIA.includes(v.match(/--([a-z-]+)/)[1]), `${v} no es un token de categoría`);
});

test("§IDENTIDAD-3 · ACOTADO A LA APP: la hoja base no lleva los tokens de la app ni sus familias", () => {
  assert.doesNotMatch(CSS, /--t-[a-z]/, "la hoja base recibió tokens del tablero");
  assert.match(CSS, /:root\{--tinta:#1a1a1a;--papel:#fdfdfb/, "la hoja base del formulario y «Los Huecos» cambió");
  const otra = envolver({ titulo: "t", encabezado: "e", cuerpo: "" });
  assert.doesNotMatch(otra, /--t-bg/, "una página que no es de la app recibió la identidad de la app");
});
