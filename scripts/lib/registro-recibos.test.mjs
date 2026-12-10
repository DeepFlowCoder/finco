// Tests de registro-recibos: el número de recibo no puede duplicarse en silencio.
//
// El cruce contra el árbol REAL (`receipts/`) vive acá y no sólo en `self-audit` porque la
// suite es lo que TODO recibo cita en su `green`: es lo que más corre en este repo. Un
// conflicto de marcadores resuelto mal se pone rojo en la siguiente corrida, sin que nadie
// tenga que acordarse de auditar.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CENTINELA,
  DIR_MARCADORES,
  auditarRegistro,
  motivosDeAlarma,
  parseMarcadores,
  entradasDelRegistroViejo,
  siguienteNumero,
  nombreDeMarcador,
  contenidoDeMarcador,
  slugValido,
  stubDeRecibo,
  pad,
  RE_ARCHIVO_RECIBO,
  NOMBRE_INICIO,
  parseInicio,
} from "./registro-recibos.mjs";
import { insumosDeAuditoria, numerosLocales, leerMarcadores, numerosDeRefsHermanas } from "./registro-disco.mjs";
import { parseReceipt, classifyReceipt } from "./self-audit.mjs";

const RECEIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "receipts");

/** Arma los marcadores sintéticos de una lista de nombres de recibo. */
function marcadoresDe(archivos) {
  return archivos.map((a) => ({ nombre: a.slice(0, 4), contenido: `${a}\n` }));
}

/** El caso sano: los marcadores y los archivos de esos mismos recibos. */
function sano(archivos) {
  return { marcadores: marcadoresDe(archivos), archivos };
}

test("parseMarcadores: un marcador sano rinde número + archivo", () => {
  const p = parseMarcadores(marcadoresDe(["0001-uno.md", "0002-dos.md"]));
  assert.deepEqual(p.claims.map((c) => c.numero), [1, 2]);
  assert.deepEqual(p.claims.map((c) => c.archivo), ["0001-uno.md", "0002-dos.md"]);
  assert.deepEqual(p.malformados, []);
  assert.equal(p.marcasDeConflicto, 0);
});

test("el NOMBRE del marcador es el número y nada más — con slug volvería el defecto original", () => {
  // Si `registro/0159-slug` fuera legal, dos ramas con slugs distintos escribirían RUTAS
  // distintas: fusionarían limpio y el duplicado sería otra vez invisible. Por eso es rojo.
  const p = parseMarcadores([{ nombre: "0159-con-slug", contenido: "0159-con-slug.md\n" }]);
  assert.deepEqual(p.claims, []);
  assert.equal(p.malformados.length, 1);
  assert.match(p.malformados[0].motivo, /el número y nada más/);
});

test("el marcador y su contenido tienen que reclamar el MISMO número", () => {
  const aud = auditarRegistro({ marcadores: [{ nombre: "0002", contenido: "0001-uno.md\n" }], archivos: ["0001-uno.md"] });
  assert.equal(aud.ok, false);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("marcador-malformado: 0002")));
});

test("auditarRegistro: caso sano — marcadores y disco coinciden ⇒ ok, sin motivos", () => {
  const aud = auditarRegistro(sano(["0001-uno.md", "0002-dos.md"]));
  assert.equal(aud.ok, true);
  assert.deepEqual(motivosDeAlarma(aud), []);
  assert.equal(aud.total, 2);
});

test("EL DEFECTO: dos recibos con el mismo número en disco ⇒ ROJO nombrando ambos", () => {
  // La forma exacta del 2026-09-19: dos ramas acuñan 0159 y el árbol fusionado los trae a los
  // dos. Uno de ellos no puede tener marcador (la ruta es una sola), así que además sale
  // `recibo-sin-registrar` — dos motivos para un solo hecho, los dos ciertos.
  const aud = auditarRegistro({
    marcadores: marcadoresDe(["0159-rama-a.md"]),
    archivos: ["0159-rama-a.md", "0159-rama-b.md"],
  });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.duplicadosEnDisco, [{ numero: 159, archivos: ["0159-rama-a.md", "0159-rama-b.md"] }]);
  assert.deepEqual(aud.sinRegistrar, ["0159-rama-b.md"]);
});

test("un marcador committeado sin resolver ⇒ ROJO por marca de git", () => {
  const aud = auditarRegistro({
    marcadores: [{ nombre: "0159", contenido: "<<<<<<< HEAD\n0159-a.md\n=======\n0159-b.md\n>>>>>>> ramaB\n" }],
    archivos: ["0159-a.md"],
  });
  assert.equal(aud.ok, false);
  assert.equal(aud.marcasDeConflicto, 1);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("marca-de-conflicto:")));
});

test("recibo en disco sin su marcador ⇒ ROJO (el número se acuñó a escondidas)", () => {
  const aud = auditarRegistro({ marcadores: marcadoresDe(["0001-uno.md"]), archivos: ["0001-uno.md", "0002-dos.md"] });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.sinRegistrar, ["0002-dos.md"]);
});

test("marcador sin archivo ⇒ ROJO (fantasma)", () => {
  const aud = auditarRegistro({ marcadores: marcadoresDe(["0001-uno.md", "0002-dos.md"]), archivos: ["0001-uno.md"] });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.fantasmas, ["0002-dos.md"]);
});

test("dos marcadores distintos apuntando al MISMO recibo ⇒ ROJO", () => {
  const aud = auditarRegistro({
    marcadores: [
      { nombre: "0001", contenido: "0001-uno.md\n" },
      { nombre: "0002", contenido: "0001-uno.md\n" },
    ],
    archivos: ["0001-uno.md"],
  });
  assert.equal(aud.ok, false);
  // El 0002 además está descuadrado (se llama 0002 y reclama 0001): las dos cosas se dicen.
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("marcador-malformado: 0002")));
});

test("sin el directorio de marcadores ⇒ ROJO (fail-closed: sin registro no está sano, está sin vigilar)", () => {
  const aud = auditarRegistro({ marcadores: [], archivos: ["0001-uno.md"], hayDirectorio: false });
  assert.equal(aud.ok, false);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("sin-directorio:")));
});

// --- GUARD DE TRANSICIÓN ------------------------------------------------------------------

test("una rama abierta ANTES del cambio anexa a REGISTRO.md, fusiona limpio, y acá se pone ROJO", () => {
  // Es el único agujero que el formato nuevo no cierra solo: nadie más toca ese fichero, así
  // que la línea del CLI viejo entra sin conflicto. El recibo llegaría sin número reclamado.
  const aud = auditarRegistro({
    ...sano(["0001-uno.md"]),
    registroViejo: `# prosa\n\n${CENTINELA}\n0159-rama-vieja.md\n`,
  });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.registroViejoConEntradas, ["0159-rama-vieja.md"]);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("registro-viejo-con-entradas: 0159-rama-vieja.md")));
});

test("REGISTRO.md sin nada debajo del centinela es el estado normal, no una rotura", () => {
  assert.deepEqual(entradasDelRegistroViejo(`# prosa\n\n${CENTINELA}\n`), []);
  assert.deepEqual(entradasDelRegistroViejo(null), []);
  assert.deepEqual(entradasDelRegistroViejo("# prosa sin centinela\n0159-trampa.md\n"), []);
});

// --- DERIVACIÓN DEL NÚMERO ----------------------------------------------------------------

test("siguienteNumero sale del MÁXIMO, no del conteo (contar reusaría un hueco)", () => {
  assert.equal(siguienteNumero([1, 3]), "0004");
  assert.equal(siguienteNumero([]), "0001");
  assert.equal(pad(7), "0007");
});

test("siguienteNumero acepta la UNIÓN local+hermanas: un número ajeno mayor CORRE la secuencia", () => {
  // Es la mitad de PREVENCIÓN: sin los números de la rama hermana, las dos derivan el mismo.
  const propios = [157, 158];
  assert.equal(siguienteNumero(propios), "0159");
  assert.equal(siguienteNumero([...propios, 159]), "0160", "un 0159 ajeno tiene que correr el siguiente a 0160");
});

test("nombreDeMarcador y contenidoDeMarcador rechazan lo que el registro no podría releer", () => {
  assert.equal(nombreDeMarcador("0104"), "0104");
  assert.equal(nombreDeMarcador(104), "0104");
  assert.equal(contenidoDeMarcador("0104-slug-valido.md"), "0104-slug-valido.md\n");
  assert.throws(() => contenidoDeMarcador("104-corto.md"), /nombre de recibo inválido/);
  assert.throws(() => contenidoDeMarcador("0104 con espacio.md"), /nombre de recibo inválido/);
  assert.throws(() => nombreDeMarcador(99999), /número de recibo inválido/);
});

test("EL CONTENIDO DEL MARCADOR ES LOAD-BEARING: sin él, dos ramas escriben bytes IDÉNTICOS", () => {
  // Medido con merges de verdad: dos ramas que crean la misma ruta con el MISMO contenido
  // fusionan LIMPIO (exit 0) y el duplicado silencioso vuelve entero. Lo que las hace diferir
  // es el slug, que viaja adentro. Este test fija que el contenido no se puede vaciar.
  const a = contenidoDeMarcador("0159-rama-a.md");
  const b = contenidoDeMarcador("0159-rama-b.md");
  assert.equal(nombreDeMarcador("0159"), nombreDeMarcador("0159"), "la RUTA es la misma: eso es lo que hace chocar");
  assert.notEqual(a, b, "el contenido tiene que DIFERIR o git fusiona limpio y nadie se entera");
  assert.ok(a.trim().length > 0, "un marcador vacío devuelve el defecto original");
});

test("slugValido: los recibos NUEVOS se escriben estrictos aunque el corpus tenga mayúsculas", () => {
  assert.equal(slugValido("numero-de-recibo-choca"), true);
  assert.equal(slugValido("noRed-canary"), false); // 0024/0025/0026 son históricos, no un permiso
  assert.equal(slugValido("con_guion_bajo"), false);
  assert.equal(slugValido(undefined), false);
});

test("el stub sin llenar sale INVALID en el harness — un placeholder no pasa por recibo", () => {
  // Si el stub trajera `clauses: []` (o un comentario a la derecha de la clave), el parser
  // del harness lo leería como VALOR y el recibo vacío contaría como válido: el instrumento
  // mintiendo en la dirección que tranquiliza.
  const cls = classifyReceipt(parseReceipt(stubDeRecibo("0104", "un-slug")));
  assert.equal(cls.valido, false);
  assert.deepEqual(cls.motivos.sort(), ["frontmatter-falta-clauses", "frontmatter-falta-code_sha", "green-no-parseable"]);
});

test("el stub sí trae el número acuñado en el frontmatter", () => {
  assert.equal(parseReceipt(stubDeRecibo("0104", "un-slug")).frontmatter.receipt, "0104");
});

// --- LA CONSULTA A LAS RAMAS HERMANAS DECLARA SU CEGUERA ---------------------------------

test("fuera de un árbol de git NO se devuelve cero en silencio: se devuelve la CEGUERA", () => {
  // Cero números y "no se pudo mirar" son cosas distintas, y confundirlas acá devuelve el
  // defecto entero: el número volvería a salir sólo del árbol local sin que nadie lo sepa.
  const tmp = mkdtempSync(join(tmpdir(), "registro-sin-git-"));
  try {
    const r = numerosDeRefsHermanas(tmp);
    assert.equal(r.consultado, false, "un directorio sin git no puede decir que consultó");
    assert.ok(r.motivo, "la negativa tiene que venir NOMBRADA");
    assert.deepEqual(r.numeros, []);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("un directorio sin `registro/` se declara, no se lee como registro vacío", () => {
  const tmp = mkdtempSync(join(tmpdir(), "registro-sin-dir-"));
  try {
    assert.equal(leerMarcadores(tmp).hayDirectorio, false);
    // Y eso basta para que la auditoría se ponga roja: fail-closed.
    assert.equal(auditarRegistro(insumosDeAuditoria(tmp)).ok, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("EN EL REPO REAL la consulta SÍ ocurre — el camino no está muerto", () => {
  // Sin esto, un `consultado:false` permanente (git ausente, ruta mal armada) dejaría la
  // mitad de PREVENCIÓN apagada y los tests de arriba seguirían verdes.
  const r = numerosDeRefsHermanas(RECEIPTS);
  assert.equal(r.consultado, true, `la consulta a las refs falló: ${r.motivo}`);
});

// --- CRUCE CONTRA EL ÁRBOL REAL ---------------------------------------------------------

test("CRUCE REAL: receipts/ y receipts/registro/ concuerdan", () => {
  const aud = auditarRegistro(insumosDeAuditoria(RECEIPTS));
  assert.deepEqual(motivosDeAlarma(aud), [], "los marcadores no cuadran con receipts/");
});

test("CRUCE REAL: el directorio de marcadores no trae nada que no sea un marcador", () => {
  // Un README ahí adentro se leería como marcador malformado. La prosa vive en REGISTRO.md.
  const sobrantes = readdirSync(join(RECEIPTS, DIR_MARCADORES)).filter((f) => !/^\d{4}$/.test(f) && f !== NOMBRE_INICIO);
  assert.deepEqual(sobrantes, [], `receipts/${DIR_MARCADORES}/ sólo lleva marcadores NNNN y, en una copia, INICIO`);
});

// --- UNA COPIA QUE NACE SIN RECIBOS PARTE DEL ÚLTIMO NÚMERO DE DONDE SALE ------------------

test("parseInicio: sólo un número de cuatro cifras es una partida", () => {
  assert.equal(parseInicio("0482\n"), 482);
  for (const malo of ["", "482", "0482 y más", "x", "<<<<<<< HEAD"]) assert.equal(parseInicio(malo), null, malo);
});

test("INICIO válido no es un recibo ni un marcador malformado, y aporta el número de partida", () => {
  const tmp = mkdtempSync(join(tmpdir(), "registro-inicio-"));
  try {
    mkdirSync(join(tmp, DIR_MARCADORES), { recursive: true });
    writeFileSync(join(tmp, DIR_MARCADORES, NOMBRE_INICIO), "0482\n");
    const insumos = insumosDeAuditoria(tmp);
    assert.equal(insumos.inicio, 482);
    assert.deepEqual(motivosDeAlarma(auditarRegistro(insumos)), []);
    assert.equal(siguienteNumero([insumos.inicio]), "0483");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("un INICIO ilegible se nombra como marcador malformado en vez de ignorarse", () => {
  const tmp = mkdtempSync(join(tmpdir(), "registro-inicio-malo-"));
  try {
    mkdirSync(join(tmp, DIR_MARCADORES), { recursive: true });
    writeFileSync(join(tmp, DIR_MARCADORES, NOMBRE_INICIO), "cuatrocientos\n");
    const insumos = insumosDeAuditoria(tmp);
    assert.equal(insumos.inicio, null);
    assert.ok(motivosDeAlarma(auditarRegistro(insumos)).some((m) => m.startsWith("marcador-malformado: INICIO")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
