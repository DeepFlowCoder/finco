// Tests de perfiles.json — el archivo TRACKEADO con las reglas de lectura aprendidas.
//
// Lee el perfiles.json real del repo (sólo contiene anclas y conteos: es publicable por
// construcción, §señalar-A2) y prueba las reglas contra fixtures 100% SINTÉTICOS.
// Cero PDFs, cero datos reales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas } from "./pdf-estado.mjs";
import { normalizarAncla, anclaEsSegura, resolverRegla, valorParaModelo } from "./pdf-anclas.mjs";
import { CAMPOS_PERFIL, RANGO_PLAUSIBLE, estadoDeCelda } from "./perfiles.mjs";

const PERFILES = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "perfiles.json"), "utf8"));

// Constructor de XHTML sintético, el mismo idioma que pdf-anclas.test.mjs.
const doc = (filas) => {
  const w = (x, y, t) => `<word xMin="${x.toFixed(2)}" yMin="${y.toFixed(2)}" xMax="${(x + t.length * 5).toFixed(2)}" yMax="${(y + 9).toFixed(2)}">${t}</word>`;
  const body = filas.map((toks, i) => {
    let x = 60;
    return toks.map((t, j) => {
      const s = w(x, 100 + i * 14 + (j % 2 ? 0.8 : 0), t);
      x += t.length * 5 + 8;
      return s;
    }).join("\n");
  }).join("\n");
  return `<html><body>\n<page width="612" height="792">\n${body}\n</page>\n</body></html>`;
};

const CLAVES_REGLA = ["campo", "ancla", "relacion", "tipo", "aprendida_de", "validado"];

test("toda regla del archivo trackeado está bien formada y es publicable", () => {
  for (const [emisor, cfg] of Object.entries(PERFILES.emisores)) {
    for (const r of cfg.reglas || []) {
      assert.ok(CAMPOS_PERFIL.includes(r.campo), `${emisor}: campo desconocido ${r.campo}`);
      assert.ok(["misma-fila-derecha", "misma-fila-izquierda"].includes(r.relacion), `${emisor}: relacion desconocida`);
      assert.ok(["PORCENTAJE", "FECHA", "IMPORTE"].includes(r.tipo), `${emisor}: tipo desconocido`);
      // El ancla que se guarda es la que `derivarRegla` normalizó: aplicarle la misma
      // normalización la deja idéntica (sin dígitos, sin mayúsculas, sin símbolos de importe).
      assert.equal(normalizarAncla(r.ancla), r.ancla, `${emisor}: el ancla no es la forma normalizada`);
      // Viaja en un archivo trackeado: el MISMO guard que `planDeSenalamiento` la vuelve a juzgar.
      assert.equal(anclaEsSegura(r.ancla).ok, true, `${emisor}: ancla que el gate rechaza`);
      assert.ok(Number.isInteger(r.aprendida_de?.pagina) && r.aprendida_de.pagina >= 1, `${emisor}: pagina de aprendizaje`);
      assert.deepEqual(Object.keys(r).sort(), CLAVES_REGLA.filter((k) => k !== "validado" || r.validado).sort(),
        `${emisor}: ninguna clave fuera del contrato`);
    }
  }
});

// ── Los tres emisores nuevos (bbva, hsbc, santander) ───────────────────────────
// Cada regla se prueba contra una fila SINTÉTICA con el vocabulario de su banco:
// resuelve, cae en el porcentaje de la fila y convierte a una tasa del modelo.

const NUEVOS = {
  bbva: ["Tasa", "de", "interés", "sin", "IVA", "38.90%"],
  hsbc: ["Intereses", "a", "sin", "IVA", "55.10%"],
  // El «?» del ancla es parte del TOKEN del documento (sobrevive a `normalizarAncla`),
  // así que en la fila va pegado a su palabra, como en la capa de texto real.
  santander: ["No", "generar", "intereses?", "a", "sin", "IVA", "42.50%"],
};

for (const [emisor, fila] of Object.entries(NUEVOS)) {
  test(`${emisor}: la regla de tasa existe y RESUELVE sobre una fila sintética de su vocabulario`, () => {
    const regla = (PERFILES.emisores[emisor]?.reglas || []).find((r) => r.campo === "tasa");
    assert.ok(regla, `${emisor} no tiene regla de tasa en el archivo`);
    const r = resolverRegla(parsePaginas(doc([fila])), regla);
    assert.equal(r.ok, true, `${emisor}: ${r.motivo}`);
    assert.equal(r.valor, fila[fila.length - 1], "cae en el porcentaje de ESA fila");
    const valor = valorParaModelo("tasa", r.valor);
    assert.ok(valor >= RANGO_PLAUSIBLE.tasa[0] && valor <= RANGO_PLAUSIBLE.tasa[1],
      "convierte a una tasa dentro del rango plausible");
  });

  test(`${emisor}: ROJO — el vocabulario de otro banco NO resuelve`, () => {
    const regla = PERFILES.emisores[emisor].reglas.find((r) => r.campo === "tasa");
    const r = resolverRegla(parsePaginas(doc([["Saldo", "al", "corte", "1,234.56"]])), regla);
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "ancla-no-encontrada");
  });
}

test("los tres emisores nuevos son `sin-validar` (la verdad) y amex.tasa sigue `calibrado`", () => {
  // El bloque `validado` de amex es la ÚNICA evidencia de que su regla de tasa se midió
  // contra 7 documentos (2026-08-09, consolidarValidacion). Quitarlo a mano convertiría
  // una afirmación VERDADERA del archivo trackeado en una falsa — la clase de defecto del
  // recibo 0145 — y el checklist mandaría a re-validar lo que ya se midió.
  assert.equal(estadoDeCelda(PERFILES.emisores.amex, "tasa"), "calibrado");
  assert.equal(PERFILES.emisores.amex.reglas[0].validado.calibrado, true);
  for (const emisor of Object.keys(NUEVOS)) {
    assert.equal(estadoDeCelda(PERFILES.emisores[emisor], "tasa"), "sin-validar",
      `${emisor}: aprendida y aún no validada contra otros meses — eso es lo que debe decir`);
  }
});
