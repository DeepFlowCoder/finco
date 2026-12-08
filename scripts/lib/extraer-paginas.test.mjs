// Tests de extraer-paginas. Lo que NO se testea acá es tesseract (no es mío) ni un PDF
// real (no entra a un test, nunca). Lo que sí:
//   1. El orden NATURAL de las páginas. Es el bug silencioso del lote: con orden
//      lexicográfico p-10 va antes que p-2, las filas siguen bien formadas, los totales
//      siguen cuadrando, y las fechas salen del mes equivocado. Nada falla.
//   2. Que NO degrade en silencio: un PDF de imagen sin --ocr tiene que gritar, no
//      arrancar OCR solo. OCR es una lectura con margen de error; activarlo sin que
//      nadie lo pida convierte un archivo ilegible en datos plausibles.
// Correr: node --test scripts/lib/extraer-paginas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ordenNatural, binarioPresente, extraerPaginas, argsTesseract, LECTURA_DEFAULT, MOTORES, MOTOR_DEFAULT, FUENTE_VISION, binarioVision } from "./extraer-paginas.mjs";
import { PERFILES } from "./pdf-estado.mjs";
import { lecturaOcrDeArtefacto } from "./perfil-de-artefacto.mjs";

test("ROJO→VERDE: las páginas se ordenan por número, no alfabéticamente", () => {
  const pngs = ["p-1.png", "p-10.png", "p-11.png", "p-2.png", "p-9.png"];
  assert.deepEqual(
    [...pngs].sort(ordenNatural),
    ["p-1.png", "p-2.png", "p-9.png", "p-10.png", "p-11.png"],
    "p-10 quedó antes que p-2: las páginas se barajan y las fechas salen de otro mes, sin un solo error",
  );
});

test("ordenNatural es estable cuando no hay número", () => {
  assert.deepEqual(["b.png", "a.png"].sort(ordenNatural), ["a.png", "b.png"]);
});

test("binarioPresente dice que no de algo que no existe, sin explotar", () => {
  assert.equal(binarioPresente("binario-que-no-existe-jamas-xyz"), false);
});

// ── SPEC-F2§H1 — UNA PÁGINA, VARIAS LECTURAS (recibo 0119) ──────────────────────────────────
test("la lectura por defecto sigue siendo `--psm 6`: nada de lo ya calibrado se mueve", () => {
  assert.deepEqual(LECTURA_DEFAULT, { psm: "6" });
  assert.deepEqual(argsTesseract("p.png", "sal", "spa"), ["p.png", "sal", "--psm", "6", "-l", "spa", "tsv"]);
});

test("una lectura LLEVA su psm a tesseract (si no, la región se leería con la del fondo)", () => {
  // El defecto que esto impide es silencioso: si el psm no viajara, las dos "lecturas" serían
  // la misma, la combinación no cambiaría nada, y el resultado se vería igual de plausible.
  assert.deepEqual(argsTesseract("p.png", "sal", "spa", { psm: "11" }),
    ["p.png", "sal", "--psm", "11", "-l", "spa", "tsv"]);
});

test("sólo el perfil que lo DECLARA pide dos lecturas; el resto sigue haciendo una", () => {
  // Leer dos veces cuesta el doble de tesseract: donde una alcanza no compra nada. Y un
  // perfil que empezara a leer dos veces sin decirlo cambiaría en silencio lo que ya se midió.
  const hsbc = lecturaOcrDeArtefacto({ institucion: "hsbc" });
  assert.equal(hsbc.fondo.psm, "11");
  assert.equal(hsbc.regiones.length, 1);
  assert.equal(hsbc.regiones[0].lectura.psm, "6");
  // SPEC-F2§H1 (recibo 0120) — santander-débito también, y AL REVÉS: su fondo es la lectura de
  // siempre (lee el detalle) y la región es la del bloque. Se resuelve por la CARPETA de la
  // cuenta, que es la clave que el CLI le pasa — no por el nombre del perfil.
  for (const cuenta of ["_cuentas/santander/captacion", "_cuentas/santander/corriente"]) {
    const sd = lecturaOcrDeArtefacto({ institucion: cuenta });
    assert.equal(sd.fondo.psm, "6", `${cuenta}: el fondo es la lectura de siempre`);
    assert.equal(sd.regiones.length, 1);
    assert.equal(sd.regiones[0].lectura.psm, "11", `${cuenta}: la región es la del bloque`);
  }
  assert.equal(lecturaOcrDeArtefacto({ institucion: "amex" }), null);
  assert.equal(lecturaOcrDeArtefacto({ institucion: "bbva" }), null);
  // Y no tira ante lo que no existe: es un default, no un juez (igual que `dpiOcrDeArtefacto`).
  assert.equal(lecturaOcrDeArtefacto({ institucion: "emisor-que-no-existe" }), null);
  assert.equal(lecturaOcrDeArtefacto({}), null);
  assert.equal("lecturaOcr" in PERFILES.generico, false);
});

test("un archivo que no es PDF se rechaza con código, no con un stacktrace", () => {
  const dir = mkdtempSync(join(tmpdir(), "ep-"));
  try {
    const f = join(dir, "no-es.pdf");
    writeFileSync(f, "esto no es un pdf");
    try {
      extraerPaginas(f);
      assert.fail("aceptó un archivo que no es PDF");
    } catch (e) {
      // Cualquiera de los dos es correcto según cómo se queje poppler; lo que NO puede
      // pasar es que devuelva páginas vacías y el resto lo lea como "sin movimientos".
      assert.ok(["pdftotext-fallo", "sin-paginas", "sin-capa-de-texto"].includes(e.codigo),
        `código inesperado: ${e.codigo}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("NO degrada en silencio: sin --ocr, un PDF sin capa de texto pide OCR explícito", () => {
  // PDF mínimo y válido, con una página y CERO texto: es la forma exacta de lo que manda
  // Santander. Sintético: ni un byte viene de un estado real.
  const dir = mkdtempSync(join(tmpdir(), "ep-"));
  try {
    const f = join(dir, "vacio.pdf");
    const cuerpo = [
      "%PDF-1.4",
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj",
      "trailer<</Root 1 0 R>>",
      "%%EOF",
    ].join("\n");
    writeFileSync(f, cuerpo);
    try {
      extraerPaginas(f);
      assert.fail("un PDF sin capa de texto pasó como si tuviera contenido");
    } catch (e) {
      assert.ok(["sin-capa-de-texto", "sin-paginas", "pdftotext-fallo"].includes(e.codigo),
        `código inesperado: ${e.codigo}`);
      if (e.codigo === "sin-capa-de-texto") assert.match(e.message, /--ocr/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── EL MOTOR DE LECTURA ES UN PARÁMETRO (Vision detrás de la MISMA puerta) ─────────────────

test("§V-11 — la lista de MOTORES es CERRADA: lo que no está NIEGA por su nombre", () => {
  // Un motor que cae a un default es un documento leído por algo que nadie eligió.
  assert.deepEqual([...MOTORES].sort(), ["tesseract", "vision"]);
  assert.equal(MOTOR_DEFAULT, "tesseract", "cambiar el default cambia quién leyó TODO el archivo");
  try {
    extraerPaginas("/no/importa.pdf", { ocr: true, motor: "gpt" });
    assert.fail("aceptó un motor que no existe");
  } catch (e) {
    assert.equal(e.codigo, "motor-desconocido");
    assert.match(e.message, /tesseract/, "el mensaje NOMBRA las opciones válidas");
  }
});

test("§V-12 — un motor que lee PÍXELES sin --ocr se NIEGA: no devuelve la capa de texto y dice Vision", () => {
  // Sin este guard, `--motor vision` sin `--ocr` devolvía lo que leyó pdftotext mientras el CLI
  // anunciaba Vision: el motor mintiendo sobre quién leyó. Misma frontera que
  // `segundo-lector-seria-el-mismo` (§DL). Se comprueba ANTES de tocar el archivo.
  try {
    extraerPaginas("/no/existe.pdf", { motor: "vision" });
    assert.fail("leyó la capa de texto en nombre de Vision");
  } catch (e) {
    assert.equal(e.codigo, "motor-sin-ocr");
    assert.match(e.message, /--ocr/);
  }
});

test("§H1 — el DES-LINEADO sin --ocr se NIEGA: actúa sobre el RÁSTER, no sobre la capa de texto", () => {
  // Misma frontera exacta que `motor-sin-ocr`, y por el mismo motivo: por el camino de la capa
  // de texto no hay rasterizador, así que "sin trazos" no querría decir nada — y devolver la
  // MISMA lectura mientras el CLI anuncia que fue des-lineada es el instrumento mintiendo sobre
  // qué leyó. Se comprueba ANTES de tocar el archivo.
  try {
    extraerPaginas("/no/existe.pdf", { sinTrazos: true });
    assert.fail("devolvió la capa de texto en nombre de un des-lineado que no ocurrió");
  } catch (e) {
    assert.equal(e.codigo, "sin-trazos-sin-ocr");
    assert.match(e.message, /--ocr/);
  }
});

test("§H1 — el des-lineado NO se activa solo: el default es leer CON todas las capas", () => {
  // La firma de `extraerPaginas` es el contrato: `sinTrazos` es un parámetro EXPLÍCITO con
  // default `false`. Un default al revés —o un fallback cuando la lectura sale pobre— haría que
  // un documento se leyera con una capa menos sin que nadie lo hubiera decidido.
  const MOD = readFileSync(new URL("./extraer-paginas.mjs", import.meta.url), "utf8");
  assert.match(MOD, /sinTrazos = false/, "el default es CON trazos");
  // Y no hay ningún camino que lo encienda mirando el resultado de la lectura.
  assert.equal(/sinTrazos = true/.test(MOD), false, "nada acá adentro lo enciende solo");
});

test("§V-13 — Vision NIEGA las regiones del perfil en vez de tragárselas en silencio", () => {
  // La partición por regiones cura el tradeoff de `psm` de tesseract; Vision no tiene `psm`.
  // Ignorarla en silencio leería la banda del bloque con lo que no la arma, y el rechazo
  // saldría con el nombre de otra cosa.
  const L = lecturaOcrDeArtefacto({ institucion: "hsbc" });
  assert.ok(L && L.regiones.length, "el perfil de hsbc declara regiones (si no, este test no mide nada)");
  try {
    extraerPaginas("/no/existe.pdf", { ocr: true, motor: "vision", regiones: L.regiones });
    assert.fail("se tragó una región que no sabe leer");
  } catch (e) {
    assert.equal(e.codigo, "vision-sin-regiones");
  }
});

test("§V-14 — un idioma sin traducción a Vision se rechaza ANTES de rasterizar", () => {
  // Rasterizar 8 páginas para descubrir el idioma después es el mismo desperdicio que
  // `ocr-idioma-ausente` vino a cerrar del lado de tesseract.
  try {
    extraerPaginas("/no/existe.pdf", { ocr: true, motor: "vision", lang: "deu" });
    assert.fail("aceptó un idioma que Vision no tiene mapeado");
  } catch (e) {
    assert.ok(["vision-idioma-desconocido", "ocr-ausente"].includes(e.codigo), `código inesperado: ${e.codigo}`);
  }
});

test("§V-15 — el binario de Vision se cachea POR HASH DEL FUENTE, no por ruta ni por fecha", () => {
  // Un binario viejo respondiendo por un fuente nuevo es un motor que ya no es el que está
  // escrito, leyendo documentos en silencio. Se comprueba por SINTAXIS: el hash del `.swift`
  // tiene que participar del nombre del binario.
  const src = readFileSync(new URL("./extraer-paginas.mjs", import.meta.url), "utf8");
  const cuerpo = src.slice(src.indexOf("export function binarioVision"));
  const fin = cuerpo.indexOf("\n}\n");
  const fn = cuerpo.slice(0, fin);
  assert.match(fn, /createHash\("sha256"\)[\s\S]*readFileSync\(fuente\)/,
    "el caché no está indexado por el CONTENIDO del fuente");
  assert.match(fn, /fc-vision-\$\{sha\}/, "el hash no participa del nombre del binario");
  assert.match(fn, /existsSync\(bin\)/, "no reusa el binario ya compilado");
});

test("§V-16 — el fuente del shim de Vision existe y NO trae correccion de idioma encendida", () => {
  // `usesLanguageCorrection` empuja lo leído hacia palabras del diccionario. Sobre una columna
  // de importes eso cambia un token roto y RUIDOSO por uno plausible: el canje exacto que este
  // proyecto no hace (recibo 0129 §4, la lista negra de caracteres).
  const swift = readFileSync(FUENTE_VISION, "utf8");
  assert.match(swift, /usesLanguageCorrection\s*=\s*false/);
  assert.match(swift, /automaticallyDetectsLanguage\s*=\s*false/, "el idioma lo declara quien llama");
  assert.doesNotMatch(swift, /usesLanguageCorrection\s*=\s*true/);
});

// ── SPEC-F2§B11-COLUMNA — LEER RECORTES: la misma lectura con otra ventana ──────────────────
// Vision no corre en CI (ubuntu): el motor se SUSTITUYE por `leerPngs` (un parámetro de función,
// como `abrir` en pantalla.mjs). Lo que se mide acá es lo que SÍ es de este módulo: que `pdftoppm`
// recorte la ventana pedida y que las palabras vuelvan en PUNTOS DE PÁGINA. Esa cuenta, mal hecha,
// deja cada importe en una fila ajena sin que nada falle.

test("§COL-1 — la ventana en píxeles redondea HACIA AFUERA y la vuelta a puntos suma el origen", async () => {
  const { ventanaDeRecorte, aPuntosDePagina } = await import("./extraer-paginas.mjs");
  const v = ventanaDeRecorte({ x0: 490, y0: 81.7, x1: 584.3, y1: 124 }, 600);
  const s = 600 / 72;
  assert.equal(v.X, Math.floor(490 * s));
  assert.equal(v.Y, Math.floor(81.7 * s));
  assert.ok((v.X + v.W) / s >= 584.3 && (v.Y + v.H) / s >= 124, "la ventana cubre el rectángulo entero");
  assert.ok(v.X / s <= 490 && v.Y / s <= 81.7);
  const [w] = aPuntosDePagina([{ x: 10, x2: 20, y: 5, texto: "t", conf: 90 }], v, 600);
  assert.ok(Math.abs(w.x - (10 + v.X / s)) < 1e-9 && Math.abs(w.x2 - (20 + v.X / s)) < 1e-9);
  assert.ok(Math.abs(w.y - (5 + v.Y / s)) < 1e-9);
  assert.equal(w.texto, "t");
  assert.equal(w.conf, 90, "la palabra conserva su forma entera");
});

test("§COL-2 — `leerRecortes` recorta con pdftoppm la ventana pedida y devuelve puntos de PÁGINA", { skip: !binarioPresente("pdftoppm") && "sin pdftoppm" }, async () => {
  const { leerRecortes, ventanaDeRecorte } = await import("./extraer-paginas.mjs");
  const { parseFixture, pdfDeTexto } = await import("../../tests/herramientas/fixture-a-pdf.mjs");
  const fuente = readFileSync(new URL("../../tests/fixtures/pdf-estado/estado-santander-credito-columna-muda.xhtml", import.meta.url), "utf8");
  const dir = mkdtempSync(join(tmpdir(), "fc-recorte-test-"));
  try {
    const pdf = join(dir, "papel.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(fuente)));
    const recortes = [
      { numero: 2, x0: 490, y0: 81.7, x1: 584.3, y1: 124 },
      { numero: 2, x0: 490, y0: 124, x1: 584.3, y1: 208.3 },
    ];
    const vistos = [];
    // El motor sustituto: mide el PNG que recibe y "lee" una palabra en el píxel (12, 6) del recorte.
    const leerPngs = (pngs, { dpi }) => pngs.map((png, i) => {
      const b = readFileSync(png);
      vistos.push({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), dpi });
      return { numero: i + 1, palabras: [{ x: 12 * 72 / dpi, x2: 30 * 72 / dpi, y: 6 * 72 / dpi, texto: `T${i + 1}` }] };
    });
    const out = leerRecortes(pdf, { recortes, motor: "vision", dpi: 300, leerPngs });
    assert.equal(out.length, 2);
    for (const [i, r] of recortes.entries()) {
      const v = ventanaDeRecorte(r, 300);
      assert.deepEqual([vistos[i].w, vistos[i].h], [v.W, v.H], `el PNG ${i + 1} es la ventana pedida`);
      assert.equal(vistos[i].dpi, 300, "el motor recibe el MISMO dpi");
      const [w] = out[i].palabras;
      assert.ok(Math.abs(w.x - (v.X + 12) * 72 / 300) < 1e-9, "x en puntos de página");
      assert.ok(Math.abs(w.y - (v.Y + 6) * 72 / 300) < 1e-9, "y en puntos de página");
      assert.equal(out[i].numero, 2);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§COL-3 — `leerRecortes` NIEGA por su nombre: otro motor, cero recortes, un rectángulo vacío", async () => {
  const { leerRecortes, MOTORES_DE_RECORTE } = await import("./extraer-paginas.mjs");
  assert.deepEqual([...MOTORES_DE_RECORTE], ["vision"], "lista CERRADA: un solo motor medido");
  const leerPngs = () => { throw new Error("no debía leer"); };
  const intenta = (opts) => { try { leerRecortes("/no/existe.pdf", { leerPngs, ...opts }); return null; } catch (e) { return e.codigo; } };
  assert.equal(intenta({ motor: "tesseract", recortes: [{ numero: 1, x0: 0, y0: 0, x1: 1, y1: 1 }] }), "recorte-motor-no-soportado");
  assert.equal(intenta({ recortes: [] }), "recorte-vacio");
  assert.equal(intenta({ recortes: [{ numero: 1, x0: 5, y0: 0, x1: 5, y1: 1 }] }), "recorte-invalido");
  assert.equal(intenta({ recortes: [{ numero: 0, x0: 0, y0: 0, x1: 1, y1: 1 }] }), "recorte-invalido");
  assert.equal(intenta({ recortes: [{ x0: 0, y0: 0, x1: 1, y1: 1 }] }), "recorte-invalido");
});

test("§COL-4 — `vision-sin-regiones` SIGUE negando las BANDAS de `lecturaOcr`; el recorte es otra puerta", () => {
  // La enmienda (propuesta) no afloja el guard: las bandas de §H1 son otra SEGMENTACIÓN y Vision no
  // la tiene. Lo que se agregó es leer una VENTANA con el mismo motor, por `leerRecortes`.
  const src = readFileSync(new URL("./extraer-paginas.mjs", import.meta.url), "utf8");
  assert.match(src, /if \(motor === "vision" && regiones\.length\) \{\s*throw err\("vision-sin-regiones"/);
  assert.match(src, /ENMENDADO \(SPEC-F2§B11-COLUMNA, propuesto al capitán\)/);
});

test("el shim de Vision precompilado que trae finco.app se usa sin swiftc (FC_VISION_BIN)", () => {
  const antes = process.env.FC_VISION_BIN;
  try {
    process.env.FC_VISION_BIN = process.execPath;
    assert.equal(binarioVision("/no/existe.swift"), process.execPath);
  } finally {
    if (antes === undefined) delete process.env.FC_VISION_BIN; else process.env.FC_VISION_BIN = antes;
  }
});
