// P3 · «Novedades» (SPEC-app-local§hogar H13). PURO: de las notas trackeadas de una versión
// (`releases/vX.Y.md`, las arma `version.mjs notas`) a lo que una persona lee. Sin disco ni reloj.
// Las notas ya pasaron el gate de privacidad al cortarse; aquí sólo se quitan los enlaces a recibos
// (son para el registro técnico, no para el hogar) y se cuentan los cambios por dentro.
import { enEspanol } from "./notas-es.mjs";
import { compararVersiones, leerCabeceraDeVersion } from "./version.mjs";

// Las notas nuevas van en inglés; las de antes de la copia siguen en español (versiones heredadas).
const VACIOS = new Set(["Sin novedades visibles declaradas.", "Sin arreglos declarados.", "No visible changes declared.", "No fixes declared."]);
const TITULOS = { nuevos: ["Lo nuevo", "What's new"], arreglos: ["Arreglos", "Fixes"] };
const SIGUIENTE_SECCION = "(?=\\n## |\\nPor dentro: |\\nUnder the hood: )";

/** Las viñetas de UNA sección (`## Lo nuevo` / `## What's new`, etc.), sin el enlace final al recibo. */
function vinetas(texto, titulos) {
  const m = titulos.map((t) => new RegExp(`\\n## ${t}\\n\\n([\\s\\S]*?)${SIGUIENTE_SECCION}`).exec(texto)).find(Boolean);
  if (!m) throw new Error("notas-seccion-ausente");
  return m[1].split("\n").map((l) => l.trim()).filter((l) => l && !VACIOS.has(l)).map((l) => {
    if (!l.startsWith("- ")) throw new Error("notas-vineta-invalida");
    return l.slice(2).replace(/\s*\(\[\d{4}\]\([^)]*\)\)$/, "").trim();
  });
}

/** Una versión como la lee el hogar: `{version, fecha, nuevos[], arreglos[], por_dentro}`. Fail-closed. */
export function notasParaPersonas(texto) {
  const { version, fecha } = leerCabeceraDeVersion(texto);
  const dentro = /^(?:Por dentro: (\d+) cambios? que no se ven?|Under the hood: (\d+) changes? you don't see)\.$/m.exec(texto);
  if (!dentro) throw new Error("notas-por-dentro-ausente");
  return { version, fecha, nuevos: vinetas(texto, TITULOS.nuevos), arreglos: vinetas(texto, TITULOS.arreglos), por_dentro: Number(dentro[1] ?? dentro[2]) };
}

/**
 * Lo que «Novedades» muestra: la versión instalada (o por qué no se sabe) y las notas de las versiones
 * de este código, de la más nueva a la más vieja. Con versión instalada, sólo hasta ella: lo que no
 * está instalado no es una novedad. Una nota ilegible se cuenta y no se dibuja.
 */
export function componerNovedades({ instalada, notas }) {
  const versiones = [];
  let ilegibles = 0;
  for (const texto of notas) {
    try { versiones.push(enEspanol(notasParaPersonas(texto))); } catch { ilegibles++; }
  }
  const tope = instalada?.version ?? null;
  return {
    instalada,
    versiones: versiones.filter((v) => !tope || compararVersiones(v.version, tope) <= 0)
      .sort((a, b) => compararVersiones(b.version, a.version)),
    ilegibles,
  };
}
