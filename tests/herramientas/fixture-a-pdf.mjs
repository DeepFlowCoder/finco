#!/usr/bin/env node
// fixture-a-pdf — convierte un fixture SINTÉTICO (`tests/fixtures/pdf-estado/*.xhtml`,
// la forma que emite `pdftotext -bbox-layout`) en un PDF de verdad, para poder correr los
// CLI de punta a punta sobre material que NADIE tiene que proteger.
//
// POR QUÉ EXISTE. Los CLI exigen `.pdf` y una capa de texto mínima, así que los fixtures
// xhtml no les entran tal cual. El recibo 0097 §2 ya había fabricado este generador… en
// `/tmp`, y murió ahí: la siguiente falsación tuvo que reinventarlo. Un instrumento que se
// tira después de usarlo obliga a re-fabricarlo distinto cada vez, y dos instrumentos
// distintos no miden lo mismo.
//
// DOS MODOS, y el segundo es el que importa acá:
//   (default)  PDF con CAPA DE TEXTO   → ejercita el camino `pdftotext -bbox-layout`.
//   --imagen   PDF de IMAGEN, SIN capa de texto → ejercita el camino `--ocr`.
//
// El modo `--imagen` es la única forma honesta de probar el carril OCR sin abrir el estado
// de nadie: rasteriza el PDF de texto y vuelve a empaquetar SÓLO los píxeles. El resultado
// es indistinguible, para el lector, de lo que manda un banco que escanea: `pdftotext` no
// saca ni una palabra y `extraerPaginas` tira `sin-capa-de-texto`.
//
// Cero dependencias: escribe el PDF a mano (objetos + xref) y usa `zlib` de node. El único
// binario externo es `pdftoppm` (poppler), y sólo en modo `--imagen`.
//
// Uso:
//   node tests/herramientas/fixture-a-pdf.mjs <fixture.xhtml> <salida.pdf> [--imagen] [--dpi N]
//                                                  [--rayas-en-forma]
//
// Exit: 0 escrito · 2 uso · 3 falta pdftoppm.

import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BANDERAS = new Set(["imagen", "dpi", "rayas-en-forma"]);

function parseArgs(argv) {
  const out = { sueltos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--imagen") out.imagen = true;
    else if (a === "--rayas-en-forma") out.rayasEnForma = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) {
        console.error(`fixture-a-pdf: bandera desconocida: ${a} (válidas: ${[...BANDERAS].map((b) => `--${b}`).join(", ")})`);
        process.exit(2);
      }
      out[a.slice(2)] = argv[++i];
    } else out.sueltos.push(a);
  }
  return out;
}

/**
 * `<page …>` + `<word xMin yMin xMax yMax>texto</word>` → páginas con cajas.
 *
 * Y, desde §B11-GEO, `<rule xMin yMin xMax yMax [w="grosor"]/>`: una RAYA de la capa vectorial,
 * medida en el MISMO marco que las palabras (puntos, origen arriba a la izquierda). Es lo que
 * permite fabricar material con una tabla DIBUJADA — sin él no hay forma de probar el carril
 * geométrico sin un estado real, que es justo lo que este repo no usa como material de prueba.
 */
export function parseFixture(xhtml) {
  const RE_PAGE = /<page\b[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"[^>]*>([\s\S]*?)<\/page>/gi;
  const RE_WORD = /<word\s+xMin="([\d.-]+)"\s+yMin="([\d.-]+)"\s+xMax="([\d.-]+)"\s+yMax="([\d.-]+)"\s*>([\s\S]*?)<\/word>/gi;
  const RE_RULE = /<rule\s+xMin="([\d.-]+)"\s+yMin="([\d.-]+)"\s+xMax="([\d.-]+)"\s+yMax="([\d.-]+)"(?:\s+w="([\d.]+)")?\s*\/>/gi;
  const RE_SELLO = /<sello\s+xMin="([\d.-]+)"\s+yMin="([\d.-]+)"\s+xMax="([\d.-]+)"\s+yMax="([\d.-]+)"\s+forma="([^"]+)"\s*\/>/gi;
  const paginas = [];
  let p;
  while ((p = RE_PAGE.exec(xhtml)) !== null) {
    const palabras = [];
    const rayas = [];
    let w;
    RE_WORD.lastIndex = 0;
    while ((w = RE_WORD.exec(p[3])) !== null) {
      const texto = w[5].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
      if (texto === "") continue;
      palabras.push({ x: +w[1], y: +w[2], x2: +w[3], y2: +w[4], texto });
    }
    RE_RULE.lastIndex = 0;
    let r;
    while ((r = RE_RULE.exec(p[3])) !== null) {
      rayas.push({ x: +r[1], y: +r[2], x2: +r[3], y2: +r[4], grosor: r[5] ? +r[5] : 0.5 });
    }
    RE_SELLO.lastIndex = 0;
    const sellos = [];
    let sl;
    while ((sl = RE_SELLO.exec(p[3])) !== null) {
      sellos.push({ x: +sl[1], y: +sl[2], x2: +sl[3], y2: +sl[4], forma: sl[5] });
    }
    paginas.push({ ancho: +p[1], alto: +p[2], palabras, rayas, sellos });
  }
  return paginas;
}

/**
 * Las rayas de una página, como programa de PDF (`m → l → S`). El fixture mide `y` desde ARRIBA y
 * el PDF dibuja desde ABAJO, igual que con las palabras: la inversión se hace acá, una vez.
 *
 * Se emite el EJE de la raya y su grosor por `w`, no un rectángulo relleno: es la forma en que un
 * banco dibuja una línea, y es la que `pdf-rayas.mjs` tiene que saber leer sin ayuda.
 */
export function programaDeRayas(pg) {
  return (pg.rayas || []).map((r) => {
    const ejeH = Math.abs(r.y2 - r.y) <= Math.abs(r.x2 - r.x);
    const y0 = pg.alto - (ejeH ? (r.y + r.y2) / 2 : r.y2);
    const y1 = pg.alto - (ejeH ? (r.y + r.y2) / 2 : r.y);
    const x0 = ejeH ? r.x : (r.x + r.x2) / 2;
    const x1 = ejeH ? r.x2 : (r.x + r.x2) / 2;
    return `${(r.grosor ?? 0.5).toFixed(2)} w ${x0.toFixed(2)} ${y0.toFixed(2)} m ${x1.toFixed(2)} ${y1.toFixed(2)} l S`;
  }).join("\n");
}

/**
 * LAS RAYAS METIDAS EN UN XObject DE FORMULARIO, que es como las dibuja el documento real.
 *
 * MEDIDO sobre los 25 estados de `santander-crédito`: la página traza 14 filetes horizontales
 * propios y dibuja TODO lo demás con `Do` (160 a 232 por documento). Una fixture que ponga su
 * rejilla en el content stream de la página **no modela ese documento**, y con ella el carril
 * geométrico se ve verde mientras sobre el corpus real está mudo — el arnés confirmando lo que uno
 * quiere oír. Ésta es la forma que lo hace falsable.
 *
 * Devuelve la LLAMADA que va en el programa de la página y la ENTRADA que la declara dentro del
 * `/XObject` de sus recursos (cada llamador compone ese diccionario, porque el de imagen ya tiene
 * su ráster adentro); el objeto de la forma ya quedó empujado en `objetos`.
 */
function formaDeRayas(objetos, rayas, pg) {
  const datos = Buffer.from(rayas, "latin1");
  const id = objetos.push(Buffer.concat([
    Buffer.from(`<</Type/XObject/Subtype/Form/BBox [0 0 ${pg.ancho} ${pg.alto}]/Length ${datos.length}>>\nstream\n`),
    datos, Buffer.from("\nendstream"),
  ]));
  return { llamada: "q /FcRayas Do Q", entrada: `/FcRayas ${id} 0 R` };
}

const escapar = (s) => s.replace(/([\\()])/g, "\\$1");

/**
 * LOS SELLOS (SPEC-F2§B11-SIGNO): `<sello xMin yMin xMax yMax forma="+|-|x"/>` en el fixture ⇒ una
 * IMAGEN INLINE de 1 bit (`BI /W /H /IM true /BPC 1 ID … EI`) colocada en esa caja, que es como el
 * productor de los estados de `santander-crédito` imprime el glifo de la celda de signo (y todo su
 * texto). Una fixture que pusiera el signo como TEXTO dibujaría donde el banco no dibuja: el lector
 * estructural pasaría verde sobre material que no se parece al real (la lección de 0149/0150).
 *
 * Los mapas de bits son DE ESTE ARNÉS, dibujados a mano (una cruz y una barra con margen en blanco,
 * de tamaños distintos a propósito: el lector juzga la FORMA de la tinta, no el tamaño del sello).
 * `x` es una forma que NO es signo, para medir el «sello ilegible». Un bit en CERO pinta.
 */
const MAPAS_DE_SELLO = {
  "+": { w: 16, h: 16, pinta: (c, r) => ((c === 7 || c === 8) && r >= 1 && r <= 14) || ((r === 7 || r === 8) && c >= 1 && c <= 14) },
  "-": { w: 16, h: 8, pinta: (c, r) => r >= 1 && r <= 3 && c >= 2 && c <= 13 },
  x: { w: 12, h: 12, pinta: (c, r) => Math.abs(c - r) <= 0 || Math.abs(c + r - 11) <= 0 },
};
export function bitsDeSello(forma) {
  const m = MAPAS_DE_SELLO[forma];
  if (!m) throw new Error(`fixture-a-pdf: sello de forma desconocida '${forma}' (válidas: ${Object.keys(MAPAS_DE_SELLO).join(", ")})`);
  const porFila = Math.ceil(m.w / 8);
  const datos = Buffer.alloc(porFila * m.h, 0xff);
  for (let r = 0; r < m.h; r++) for (let c = 0; c < m.w; c++) {
    if (m.pinta(c, r)) datos[r * porFila + (c >> 3)] &= ~(1 << (7 - (c & 7)));
  }
  return { w: m.w, h: m.h, datos };
}

/** Los sellos de una página como programa de PDF (bytes: los datos de la imagen son binarios). */
export function programaDeSellos(pg) {
  return Buffer.concat((pg.sellos || []).map((s) => {
    const { w, h, datos } = bitsDeSello(s.forma);
    const ancho = s.x2 - s.x, alto = s.y2 - s.y;
    return Buffer.concat([
      Buffer.from(`q ${ancho.toFixed(3)} 0 0 ${alto.toFixed(3)} ${s.x.toFixed(3)} ${(pg.alto - s.y2).toFixed(3)} cm BI /W ${w} /H ${h} /IM true /BPC 1 ID `, "latin1"),
      datos, Buffer.from("\nEI Q\n", "latin1"),
    ]);
  }));
}

// Anchos REALES de Helvetica (milésimas de em, tabla AFM estándar), no un promedio.
// El promedio miente donde más duele: las mayúsculas de un pie de totales ("TOTAL CARGOS")
// miden ~0.68 em y no 0.52, así que la palabra se dibujaba MÁS ANCHA que su caja, invadía
// la de al lado, y el OCR devolvía `TOTALCARGOS` pegado — con lo que la etiqueta del total
// dejaba de existir y el estado quedaba "no verificable" por un defecto del generador, no
// del carril. Medido sobre este mismo fixture antes de la tabla.
const W_HELVETICA = {};
{
  const filas = [
    [32, [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278]],
    [48, [556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556]],
    [64, [1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778]],
    [80, [667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556]],
    [96, [333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556]],
    [112, [556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]],
  ];
  for (const [base, anchos] of filas) anchos.forEach((w, i) => { W_HELVETICA[String.fromCharCode(base + i)] = w / 1000; });
}

/** Ancho de un texto en em (Helvetica). Lo no-ASCII se estima con el ancho de 'o'. */
export function anchoEm(texto) {
  let em = 0;
  for (const ch of String(texto)) em += W_HELVETICA[ch] ?? 0.556;
  return em || 0.556;
}

/**
 * Tamaño de fuente de una palabra: LIMITADO POR SU CAJA, no fijo.
 * Con un tamaño fijo las palabras anchas se pisan, y dos palabras pegadas son UNA sola
 * palabra tanto para `pdftotext` como para el OCR: el fixture deja de tener la forma que
 * dice tener, y lo que falla después parece un defecto del lector.
 */
export function tamanoQueEntra(texto, ancho, alto) {
  return Math.max(3, Math.min(alto, ancho / anchoEm(texto)));
}

/**
 * UN tamaño por FILA VISUAL, no uno por palabra. Medido: con tamaño por palabra, en la
 * misma línea conviven cuerpos de 6 y de 9 puntos; comparten baseline pero NO el tope de
 * la tinta, y el tope de la tinta es justo lo que `agruparFilas` compara cuando la página
 * viene por OCR (tesseract reporta `top`, no baseline). Resultado medido sobre este mismo
 * fixture: la fila del movimiento BBVA se partía en dos (spread 4.08pt > tol 3.0) y el
 * perfil veía 0 movimientos. Ningún banco imprime así una fila: el tamaño lo fija la
 * línea, no la palabra. La cota por caja sigue viva — se toma la MÁS CHICA de la fila.
 */
export function tamanosPorFila(palabras, tol = 3.0) {
  const orden = [...palabras].map((w, i) => ({ w, i })).sort((a, b) => a.w.y - b.w.y);
  const size = new Array(palabras.length);
  let grupo = [];
  let ref = null;
  const cerrar = () => {
    if (!grupo.length) return;
    const s = Math.min(...grupo.map(({ w }) => tamanoQueEntra(w.texto, w.x2 - w.x, w.y2 - w.y)));
    for (const { i } of grupo) size[i] = s;
    grupo = [];
  };
  for (const it of orden) {
    if (ref === null || Math.abs(it.w.y - ref) <= tol) { if (ref === null) ref = it.w.y; grupo.push(it); }
    else { cerrar(); ref = it.w.y; grupo.push(it); }
  }
  cerrar();
  return size;
}

/** Ensambla un PDF a partir de objetos ya serializados (índice 1..n). Devuelve un Buffer. */
function ensamblar(objetos) {
  const partes = [Buffer.from("%PDF-1.4\n")];
  const offsets = [];
  let pos = partes[0].length;
  objetos.forEach((cuerpo, i) => {
    const buf = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo), Buffer.from("\nendobj\n")]);
    offsets.push(pos);
    partes.push(buf);
    pos += buf.length;
  });
  let xref = `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<</Size ${objetos.length + 1}/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF\n`;
  partes.push(Buffer.from(xref));
  return Buffer.concat(partes);
}

/**
 * Fixture → PDF con capa de texto (una página del PDF por página del fixture).
 *
 * `conRayas:false` deja fuera la capa vectorial, y existe para UN uso: el paso intermedio de
 * `--imagen`. Ahí el ráster tiene que salir del TEXTO SOLO, para que las rayas se agreguen después
 * como vectores encima — que es la forma del documento real (un escaneo con su rejilla en una capa
 * aparte). Quemarlas en el ráster y volver a dibujarlas encima daría una fixture con la tinta
 * duplicada, y un des-lineado medido sobre ella mentiría en la dirección que tranquiliza.
 */
export function pdfDeTexto(paginas, { conRayas = true, rayasEnForma = false } = {}) {
  const nPag = paginas.length;
  // 1 catálogo · 2 pages · 3 fuente · luego, por página: contenido y page.
  const objetos = ["", "", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"];
  const kids = [];
  paginas.forEach((pg, i) => {
    const sizes = tamanosPorFila(pg.palabras);
    const lineas = pg.palabras.map((w, k) => {
      // El fixture mide y desde ARRIBA (convención de pdftotext); el PDF dibuja desde ABAJO.
      const y = pg.alto - w.y2;
      return `BT /F1 ${sizes[k].toFixed(2)} Tf 1 0 0 1 ${w.x.toFixed(2)} ${y.toFixed(2)} Tm (${escapar(w.texto)}) Tj ET`;
    }).join("\n");
    const rayas = conRayas ? programaDeRayas(pg) : "";
    const forma = rayas && rayasEnForma ? formaDeRayas(objetos, rayas, pg) : null;
    const programa = forma ? `${forma.llamada}\n${lineas}` : (rayas ? `${rayas}\n${lineas}` : lineas);
    // Los sellos van a nivel de PÁGINA, como en el documento real, y SÓLO si se piden las capas
    // (el paso intermedio de `--imagen` rasteriza el texto solo; los sellos se ponen encima después).
    const sellos = conRayas ? programaDeSellos(pg) : Buffer.alloc(0);
    const stream = Buffer.concat([Buffer.from(programa, "latin1"), sellos.length ? Buffer.from("\n", "latin1") : Buffer.alloc(0), sellos]);
    const idContenido = objetos.push(Buffer.concat([Buffer.from(`<</Length ${stream.length}>>\nstream\n`), stream, Buffer.from("\nendstream")]));
    const idPage = objetos.push(`<</Type/Page/Parent 2 0 R/MediaBox [0 0 ${pg.ancho} ${pg.alto}]/Resources <</Font <</F1 3 0 R>>${forma ? `/XObject <<${forma.entrada}>>` : ""}>>/Contents ${idContenido} 0 R>>`);
    kids.push(`${idPage} 0 R`);
    void i;
  });
  objetos[0] = "<</Type/Catalog/Pages 2 0 R>>";
  objetos[1] = `<</Type/Pages/Kids [${kids.join(" ")}]/Count ${nPag}>>`;
  return ensamblar(objetos);
}

/** PGM binario (P5) de pdftoppm → {ancho, alto, datos}. */
export function parsePGM(buf) {
  if (buf.slice(0, 2).toString("latin1") !== "P5") throw new Error("fixture-a-pdf: se esperaba un PGM binario (P5)");
  let i = 2;
  const campos = [];
  while (campos.length < 3) {
    while (i < buf.length && /\s/.test(String.fromCharCode(buf[i]))) i++;
    if (buf[i] === 0x23) { while (i < buf.length && buf[i] !== 0x0a) i++; continue; }  // comentario
    let t = "";
    while (i < buf.length && !/\s/.test(String.fromCharCode(buf[i]))) t += String.fromCharCode(buf[i++]);
    campos.push(Number(t));
  }
  i++; // el único blanco que separa el encabezado de los píxeles
  return { ancho: campos[0], alto: campos[1], datos: buf.slice(i) };
}

/**
 * Páginas rasterizadas (PGM) → PDF de IMAGEN: píxeles y, cuando el fixture las declara, la CAPA
 * VECTORIAL DE RAYAS encima. Sin capa de texto.
 *
 * Esa combinación —un escaneo abajo, una rejilla vectorial arriba— es exactamente la forma de los
 * documentos que §H1 midió en hsbc y la que §B11-GEO va a medir en santander. Una fixture de
 * imagen SIN rayas no puede falsar ni el des-lineado ni el carril geométrico.
 */
export function pdfDeImagen(rasters, tamanos, { rayasEnForma = false } = {}) {
  const objetos = ["", ""];
  const kids = [];
  rasters.forEach((pgm, i) => {
    const { ancho: aPag, alto: hPag } = tamanos[i];
    const zip = deflateSync(pgm.datos, { level: 9 });
    const idImg = objetos.push(Buffer.concat([
      Buffer.from(`<</Type/XObject/Subtype/Image/Width ${pgm.ancho}/Height ${pgm.alto}/ColorSpace /DeviceGray/BitsPerComponent 8/Filter /FlateDecode/Length ${zip.length}>>\nstream\n`),
      zip, Buffer.from("\nendstream"),
    ]));
    const rayas = programaDeRayas(tamanos[i]);
    const forma = rayas && rayasEnForma ? formaDeRayas(objetos, rayas, tamanos[i]) : null;
    const dibujo = forma ? forma.llamada : rayas;
    const contenido = Buffer.concat([
      Buffer.from(`q ${aPag} 0 0 ${hPag} 0 0 cm /Im0 Do Q${dibujo ? `\n${dibujo}` : ""}\n`, "latin1"),
      programaDeSellos(tamanos[i]),
    ]);
    const idContenido = objetos.push(Buffer.concat([
      Buffer.from(`<</Length ${contenido.length}>>\nstream\n`, "latin1"), contenido, Buffer.from("\nendstream", "latin1"),
    ]));
    const idPage = objetos.push(`<</Type/Page/Parent 2 0 R/MediaBox [0 0 ${aPag} ${hPag}]/Resources <</XObject <</Im0 ${idImg} 0 R${forma ? ` ${forma.entrada}` : ""}>>>>/Contents ${idContenido} 0 R>>`);
    kids.push(`${idPage} 0 R`);
  });
  objetos[0] = "<</Type/Catalog/Pages 2 0 R>>";
  objetos[1] = `<</Type/Pages/Kids [${kids.join(" ")}]/Count ${rasters.length}>>`;
  return ensamblar(objetos);
}

// ── CLI ───────────────────────────────────────────────────────────────────────
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const [entrada, salida] = args.sueltos;
  if (!entrada || !salida) {
    console.error("fixture-a-pdf: uso: <fixture.xhtml> <salida.pdf> [--imagen] [--dpi N]");
    process.exit(2);
  }
  const paginas = parseFixture(readFileSync(entrada, "utf8"));
  if (!paginas.length) { console.error(`fixture-a-pdf: el fixture no trae ni una <page>: ${entrada}`); process.exit(2); }
  if (!args.imagen) {
    writeFileSync(salida, pdfDeTexto(paginas, { rayasEnForma: !!args.rayasEnForma }));
    console.log(`fixture-a-pdf: ${salida} — ${paginas.length} página(s) CON capa de texto` +
      (args.rayasEnForma ? " y las rayas DENTRO de un XObject de formulario" : ""));
    process.exit(0);
  }

  const dpi = Number(args.dpi) || 200;
  const dir = mkdtempSync(join(tmpdir(), "fc-fixpdf-"));
  try {
    const previo = join(dir, "texto.pdf");
    // SIN rayas: el ráster lleva el texto y nada más, y la rejilla se dibuja después como capa
    // vectorial encima (ver `pdfDeImagen`).
    writeFileSync(previo, pdfDeTexto(paginas, { conRayas: false }));
    try {
      execFileSync("pdftoppm", ["-r", String(dpi), "-gray", previo, join(dir, "p")], { stdio: ["ignore", "ignore", "ignore"] });
    } catch {
      console.error("fixture-a-pdf: falta `pdftoppm` (brew install poppler) o no pudo rasterizar");
      process.exit(3);
    }
    const pgms = readdirSync(dir).filter((f) => f.endsWith(".pgm"))
      .sort((a, b) => (Number(/(\d+)(?=\.\w+$)/.exec(a)?.[1] || 0) - Number(/(\d+)(?=\.\w+$)/.exec(b)?.[1] || 0)));
    const rasters = pgms.map((f) => parsePGM(readFileSync(join(dir, f))));
    writeFileSync(salida, pdfDeImagen(rasters, paginas, { rayasEnForma: !!args.rayasEnForma }));
    console.log(`fixture-a-pdf: ${salida} — ${rasters.length} página(s) de IMAGEN a ${dpi} dpi, SIN capa de texto` +
      (args.rayasEnForma ? " y las rayas DENTRO de un XObject de formulario" : ""));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.exit(0);
}
