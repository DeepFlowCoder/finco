import { test } from "node:test";
import assert from "node:assert/strict";
import { siguienteVersion, compararVersiones, partesDeVersion, renderNotas, leerCabeceraDeVersion } from "./version.mjs";
import { parseReceipt, classifyReceipt } from "./self-audit.mjs";
import { countHits } from "./finance-recognizers.mjs";
import { validarNovedad } from "./novedad-recibo.mjs";
import { readFileSync } from "node:fs";

const recibo = (novedad) => `---\nreceipt: 0001\nclauses: [SPEC-app-local§versiones]\ncode_sha: abcdefa\nverifier: code\n${novedad === undefined ? "" : `novedad: ${novedad}\n`}---\n## green\n\`test => PASS\`\n## note\nCanon: FC-Entry 046.\n`;

test("nombres numéricos, primera versión, minor, parche y mayor explícitos", () => {
  assert.equal(siguienteVersion(null), "v1.0");
  assert.equal(siguienteVersion("v1.9"), "v1.10");
  assert.equal(siguienteVersion("v1.9", "parche"), "v1.9.1");
  assert.equal(siguienteVersion("v1.9.2", "parche"), "v1.9.3");
  assert.equal(siguienteVersion("v1.9.2", "mayor"), "v2.0");
  assert.ok(compararVersiones("v1.10", "v1.9.2") > 0);
  for (const v of ["v0.1", "v01.2", "v1.02", "v1.2.0", "v1.2-beta", "../v1.2", "v1.2\n"]) assert.throws(() => partesDeVersion(v));
  assert.throws(() => siguienteVersion(null, "desconocido"));
});

test("self-audit admite recibos históricos y valida la novedad opcional sin revelar su valor", () => {
  assert.ok(classifyReceipt(parseReceipt(recibo())).valido);
  assert.ok(classifyReceipt(parseReceipt(recibo("El tablero te ayuda a revisar tus pendientes."))).valido);
  for (const valor of ["", "Tienes 42 pendientes", "Tu gasto creció veinte %", "|", "<script>", "x".repeat(241)]) {
    const c = classifyReceipt(parseReceipt(recibo(valor)));
    assert.equal(c.valido, false);
    assert.ok(c.motivos.every((m) => m.startsWith("novedad-")));
  }
  const doble = recibo("Una frase.").replace("novedad: Una frase.", "novedad: Una frase.\nnovedad: Otra frase.");
  assert.ok(classifyReceipt(parseReceipt(doble)).motivos.includes("novedad-repetida"));
  const multilinea = recibo("Una frase.").replace("novedad: Una frase.", "novedad: Una frase.\n  continuación");
  assert.ok(classifyReceipt(parseReceipt(multilinea)).motivos.includes("novedad-multilinea"));
  const secreto = "sk-" + "proj-" + "abcdefgh".repeat(6);
  assert.ok(classifyReceipt(parseReceipt(recibo(secreto))).motivos.includes("novedad-privacidad"));
});

test("notas: cada recibo una vez, novedades, arreglos e internos; sólo se exporta la novedad", () => {
  const meta = { version: "v1.0", desde: "inicio", hasta: "a".repeat(40), fecha: "2026-11-18" };
  const recibos = [
    { archivo: "0001-uno.md", texto: recibo("El tablero te explica sus cambios.") },
    { archivo: "0002-dos.md", texto: recibo("arreglo: Tu registro conserva el orden.") },
    { archivo: "0003-noRed.md", texto: recibo() + "Texto técnico que no debe publicarse.\n" },
  ];
  const texto = renderNotas({ ...meta, recibos });
  assert.deepEqual(leerCabeceraDeVersion(texto), meta);
  assert.match(texto, /## What's new\n\n- El tablero/);
  assert.match(texto, /## Fixes\n\n- Tu registro/);
  assert.match(texto, /Under the hood: 1 change you don't see\./);
  assert.match(texto, /FC-Entry 046/);
  assert.doesNotMatch(texto, /Texto técnico/);
  for (const r of recibos) assert.equal(texto.split(`../receipts/${r.archivo}`).length - 1, 1);
  assert.throws(() => renderNotas({ ...meta, recibos: [...recibos, recibos[0]] }), /identidad/);
  assert.throws(() => renderNotas({ ...meta, fecha: "2026-02-30", recibos }), /fecha/);
  assert.throws(() => renderNotas({ ...meta, recibos: [{ archivo: "0001-uno.md", texto: recibo("Tienes 42 pendientes") }] }), /novedad-invalida/);
});

test("self-audit juzga el español opcional de una novedad como el inglés, y su clase debe coincidir", () => {
  const con = (es) => recibo("Una frase.").replace("novedad: Una frase.", `novedad: Una frase.\nnovedad_es: ${es}`);
  assert.ok(classifyReceipt(parseReceipt(con("Otra frase."))).valido);
  for (const [es, motivo] of [["arreglo: Otra frase.", "novedad-es-clase-distinta"], ["Tienes 42 pendientes", "novedad-es-con-cifras"], ["", "novedad-es-forma"]]) {
    assert.ok(classifyReceipt(parseReceipt(con(es))).motivos.includes(motivo), es);
  }
});

// Intent: only «arreglo:» marks a line's section, so the notes would print a literal «new:», «nuevo:», «change:» or
// «cambio:» at the start of a What's new bullet. A receipt, its Spanish and a declared line refuse one; a sentence that
// only starts with one of those words still passes.
test("a novedad that starts with a class word other than «arreglo:» is refused, in English, in Spanish and on a declared line", () => {
  for (const inicio of ["nuevo:", "new:", "change:", "cambio:", "New:", "CAMBIO :", "arreglo: new:"]) {
    assert.deepEqual(classifyReceipt(parseReceipt(recibo(`${inicio} El tablero te explica sus cambios.`))).motivos, ["novedad-class-word"], inicio);
  }
  for (const frase of ["New accounts show on the board.", "Nuevo enlace: «Tus datos» mide tu hogar.", "Changes to «Tu semana» are kept.", "arreglo: Cambio de orden en el tablero."]) {
    assert.ok(classifyReceipt(parseReceipt(recibo(frase))).valido, frase);
  }
  const conEs = recibo("Una frase.").replace("novedad: Una frase.", "novedad: Una frase.\nnovedad_es: nuevo: Otra frase.");
  assert.deepEqual(classifyReceipt(parseReceipt(conEs)).motivos, ["novedad-es-class-word"]);

  const meta = { version: "v1.9", desde: "v1.8", hasta: "a".repeat(40), fecha: "2026-12-20" };
  assert.throws(() => renderNotas({ ...meta, recibos: [{ archivo: "0001-uno.md", texto: recibo("change: El tablero te explica sus cambios.") }] }), /recibo-0001-novedad-invalida/);
  const linea = { commit: "b".repeat(40), novedad: "You can now pin a card to the top of the board.", novedad_es: "Ahora puedes fijar una tarjeta arriba del tablero." };
  assert.match(renderNotas({ ...meta, recibos: [], declaradas: [linea] }), /## What's new\n\n- You can now pin a card/);
  for (const roto of [{ novedad: `new: ${linea.novedad}` }, { novedad_es: `nuevo: ${linea.novedad_es}` }]) {
    assert.throws(() => renderNotas({ ...meta, recibos: [], declaradas: [{ ...linea, ...roto }] }), /linea-bbbbbbb-invalida/);
  }
});

// Intent: «improvement:» and «mejora:» reach the release page as written, like the other class words, but published
// v1.10 printed them for two receipts and its audit re-renders those receipts with today's contract. A new receipt,
// its Spanish and a declared line refuse them; the two published receipts keep them and no other class word.
test("«improvement:» and «mejora:» are refused except on the two receipts published v1.10 printed them for", () => {
  for (const inicio of ["improvement:", "mejora:", "Improvement :", "MEJORA:", "arreglo: mejora:"]) {
    for (const numero of [undefined, "0544"]) {
      const c = classifyReceipt(parseReceipt(recibo(`${inicio} El tablero te explica sus cambios.`)), numero);
      assert.deepEqual(c.motivos, ["novedad-class-word"], `${inicio} ${numero}`);
    }
  }
  for (const frase of ["Improvements to «Tu semana» are kept.", "Mejora el orden del tablero."]) {
    assert.ok(classifyReceipt(parseReceipt(recibo(frase)), "0544").valido, frase);
  }
  const conEs = (novedad, es) => recibo(novedad).replace(`novedad: ${novedad}`, `novedad: ${novedad}\nnovedad_es: ${es}`);
  const publicado = conEs("improvement: the phone pages fit the width of every iPhone.", "mejora: las páginas del teléfono caben en el ancho de cualquier iPhone.");
  for (const numero of ["0542", "0543"]) assert.ok(classifyReceipt(parseReceipt(publicado), numero).valido, numero);
  assert.deepEqual(classifyReceipt(parseReceipt(publicado), "0544").motivos, ["novedad-class-word", "novedad-es-class-word"]);
  assert.deepEqual(classifyReceipt(parseReceipt(recibo("new: El tablero te explica sus cambios.")), "0542").motivos, ["novedad-class-word"]);

  const meta = { version: "v1.12", desde: "v1.11", hasta: "a".repeat(40), fecha: "2026-12-27" };
  const notas = renderNotas({ ...meta, recibos: [{ archivo: "0542-ios-web-fit.md", texto: publicado }] });
  assert.match(notas, /## What's new\n\n- improvement: the phone pages fit/);
  assert.match(notas, /### Lo nuevo\n\n- mejora: las páginas del teléfono/);
  assert.throws(() => renderNotas({ ...meta, recibos: [{ archivo: "0544-nuevo.md", texto: publicado }] }), /recibo-0544-novedad-invalida/);
  const soloEs = conEs("The phone pages fit the width of every iPhone.", "mejora: las páginas del teléfono caben en el ancho de cualquier iPhone.");
  assert.throws(() => renderNotas({ ...meta, recibos: [{ archivo: "0544-nuevo.md", texto: soloEs }] }), /recibo-0544-novedad-es-class-word/);
  const linea = { commit: "b".repeat(40), novedad: "You can now pin a card to the top of the board.", novedad_es: "Ahora puedes fijar una tarjeta arriba del tablero." };
  for (const roto of [{ novedad: `improvement: ${linea.novedad}` }, { novedad_es: `mejora: ${linea.novedad_es}` }]) {
    assert.throws(() => renderNotas({ ...meta, recibos: [], declaradas: [{ ...linea, ...roto }] }), /linea-bbbbbbb-invalida/);
  }
});

// Intent: the exemption holds exactly the receipts whose bullet published v1.10 starts with «improvement:», so no other
// receipt number keeps the word, and those receipts as they stand still pass the contract the audit re-renders them with.
test("the receipt numbers that keep «improvement:» and «mejora:» are the published v1.10 bullets that start with them, and they pass the contract", () => {
  const raiz = new URL("../../", import.meta.url);
  const notas = readFileSync(new URL("releases/v1.10.md", raiz), "utf8");
  const conMejora = [...notas.matchAll(/^- improvement: .*\(\[(\d{4})\]\(\.\.\/receipts\/([\w-]+\.md)\)\)$/gm)];
  assert.equal(notas.match(/^- mejora: /gm)?.length, conMejora.length);
  const todos = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, "0"));
  for (const palabra of ["improvement:", "mejora:"]) {
    const aceptados = todos.filter((numero) => validarNovedad(`${palabra} the board explains its changes.`, numero).motivos.length === 0);
    assert.deepEqual(aceptados, conMejora.map((m) => m[1]), palabra);
  }
  for (const [, numero, archivo] of conMejora) {
    const { motivos } = classifyReceipt(parseReceipt(readFileSync(new URL(`receipts/${archivo}`, raiz), "utf8")), numero);
    assert.deepEqual(motivos.filter((m) => m.startsWith("novedad")), [], archivo);
  }
});

// Intent: the audit and the privacy gate refuse notes that hold an RFC, an account or a card, and
// about one random commit ID in 65 made the notes that cite it read as one. Invented commit IDs.
test("notes that cite commits whose IDs read as an RFC, an account or a card pass the privacy check the audit runs on them", () => {
  const completar = (inicio) => inicio + "cafebabedeadbeef".repeat(3).slice(0, 40 - inicio.length);
  const cuenta = completar("a" + "30" + "5178" + "9024" + "f");
  const rfc = completar("fac" + "310529" + "e07");
  const digitosDeTarjeta = "3168299" + "20473262";
  const tarjeta = completar("cafeba" + digitosDeTarjeta);
  assert.deepEqual(countHits(`cuenta ${cuenta.slice(0, 12)}`).categories, ["account"]);
  assert.deepEqual(countHits(`rfc ${rfc.slice(0, 12)}`).categories, ["rfc"]);
  assert.deepEqual(countHits(`tarjeta ${digitosDeTarjeta}`).categories, ["card"]);
  const declaradas = [
    { commit: cuenta, novedad: "arreglo: Cards no longer jump when the board reloads.", novedad_es: "arreglo: Las tarjetas ya no saltan al recargar el tablero." },
    { commit: rfc, novedad: "You can now pin a card to the top of the board.", novedad_es: "Ahora puedes fijar una tarjeta arriba del tablero." },
  ];
  const texto = renderNotas({ version: "v1.9", desde: "v1.8", hasta: tarjeta, fecha: "2026-12-20", recibos: [], declaradas });
  for (const id of [cuenta, rfc]) assert.ok(texto.includes(`/lineas/${id.slice(0, 12)}.md)`), id);
  assert.ok(texto.includes(`hasta: ${tarjeta}\n`));
  assert.deepEqual(countHits(texto), { total: 0, categories: [] });
});
