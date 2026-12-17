// P3 · «Novedades» (SPEC-app-local§hogar H13). PURE: from a version's tracked notes (`releases/vX.Y.md`,
// written by `version.mjs notas`) to what a person reads, in the app and on the GitHub release page. No disk, no
// clock. The notes passed the privacy gate when they were cut; here only the receipt links and the technical
// record go (they are for the record, not for the household), and the changes under the hood are counted.
import { enEspanol } from "./notas-es.mjs";
import { compararVersiones, leerCabeceraDeVersion } from "./version.mjs";

// Las notas nuevas van en inglés; las de antes de la copia siguen en español (versiones heredadas).
const VACIOS = new Set(["Sin novedades visibles declaradas.", "Sin arreglos declarados.", "No visible changes declared.", "No fixes declared."]);
const TITULOS = { nuevos: ["Lo nuevo", "What's new"], arreglos: ["Arreglos", "Fixes"] };
const SIGUIENTE_SECCION = "(?=\\n## |\\nPor dentro: |\\nUnder the hood: )";
// A bullet ends with its receipt link, `([0492](../receipts/0492-….md))`, or with the link of its declared line,
// `([1a2b3c4](../releases/lineas/1a2b3c4d5e6f.md))`.
const RECEIPT_LINK = /\s*\(\[(?:\d{4}|[0-9a-f]{7})\]\([^)]*\)\)$/;
const TECHNICAL_RECORD = /^## (?:Registro técnico|Technical record)$/m;

/** Las viñetas de UNA sección (`## Lo nuevo` / `## What's new`, etc.), sin el enlace final al recibo. */
function vinetas(texto, titulos) {
  const m = titulos.map((t) => new RegExp(`\\n## ${t}\\n\\n([\\s\\S]*?)${SIGUIENTE_SECCION}`).exec(texto)).find(Boolean);
  if (!m) throw new Error("notas-seccion-ausente");
  return m[1].split("\n").map((l) => l.trim()).filter((l) => l && !VACIOS.has(l)).map((l) => {
    if (!l.startsWith("- ")) throw new Error("notas-vineta-invalida");
    return l.slice(2).replace(RECEIPT_LINK, "").trim();
  });
}

/**
 * The Spanish bullets the notes carry themselves (`## Notas en español`, written beside the English by the same
 * receipt or declared line), or null when the notes are older than that and the typed `notas-es.mjs` applies.
 */
export function notasEnEspanol(texto) {
  const i = texto.indexOf("\n## Notas en español\n");
  if (i < 0) return null;
  const bloque = texto.slice(i + 1);
  const seccion = (titulo, vacio) => {
    const m = new RegExp(`\\n### ${titulo}\\n\\n([\\s\\S]*?)(?=\\n### |$)`).exec(bloque);
    if (!m) throw new Error("notas-es-seccion-ausente");
    return m[1].split("\n").map((l) => l.trim()).filter((l) => l && l !== vacio).map((l) => {
      if (!l.startsWith("- ")) throw new Error("notas-es-vineta-invalida");
      return l.slice(2).trim();
    });
  };
  return { nuevos: seccion("Lo nuevo", "Sin novedades visibles declaradas."), arreglos: seccion("Arreglos", "Sin arreglos declarados.") };
}

/** Una versión como la lee el hogar: `{version, fecha, nuevos[], arreglos[], por_dentro}`. Fail-closed. */
export function notasParaPersonas(texto) {
  const { version, fecha } = leerCabeceraDeVersion(texto);
  const dentro = /^(?:Por dentro: (\d+) cambios? que no se ven?|Under the hood: (\d+) changes? you don't see)\.$/m.exec(texto);
  if (!dentro) throw new Error("notas-por-dentro-ausente");
  return { version, fecha, nuevos: vinetas(texto, TITULOS.nuevos), arreglos: vinetas(texto, TITULOS.arreglos), por_dentro: Number(dentro[1] ?? dentro[2]) };
}

/**
 * The notes as the GitHub release page shows them (`.github/workflows/release.yml`): without the technical record
 * and without the receipt links, whose relative paths do not open from a release page. The front matter stays:
 * every installed finco reads the version from the top of the release body (`ofertable` in
 * `actualizar-paquete.mjs`) and skips a version whose body lacks it (`sin-notas`). Throws unless the app reads
 * the page exactly as it reads the notes.
 */
export function releasePageNotes(text) {
  const record = TECHNICAL_RECORD.exec(text);
  const page = `${(record ? text.slice(0, record.index) : text).split("\n")
    .map((line) => (line.startsWith("- ") ? line.replace(RECEIPT_LINK, "") : line)).join("\n").trimEnd()}\n`;
  if (JSON.stringify(notasParaPersonas(page)) !== JSON.stringify(notasParaPersonas(text))) throw new Error("release-page-notes-differ");
  return page;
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
    try {
      const v = notasParaPersonas(texto), es = notasEnEspanol(texto);
      // The notes' own Spanish wins; one that does not count as many bullets as the English is shown as written, never mixed.
      versiones.push(es && es.nuevos.length === v.nuevos.length && es.arreglos.length === v.arreglos.length ? { ...v, ...es } : enEspanol(v));
    } catch { ilegibles++; }
  }
  const tope = instalada?.version ?? null;
  return {
    instalada,
    versiones: versiones.filter((v) => !tope || compararVersiones(v.version, tope) <= 0)
      .sort((a, b) => compararVersiones(b.version, a.version)),
    ilegibles,
  };
}
