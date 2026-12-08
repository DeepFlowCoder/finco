// pdf-rayas — la capa vectorial, leída. Material fabricado acá mismo, byte a byte.
//
// Nunca se abre un documento real y no hace falta: lo que este módulo decide es SINTAXIS DE PDF y
// ÁLGEBRA DE MATRICES, y las dos se pueden escribir. Los sabotajes que importan están abajo, cada
// uno con el defecto concreto que impide.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import {
  rayasDelPdf, geometriaDeContenido, horizontales, verticales, SIN_FORMA, MAX_ANIDAMIENTO_DE_FORMA,
  GROSOR_MAXIMO_DE_RAYA, LARGO_MINIMO_DE_RAYA, TOL_ALINEACION, SIN_RAYAS,
} from "./pdf-rayas.mjs";

/** Un PDF mínimo de una página, con su content stream deflado o crudo. */
function pdfMinimo(contenido, { caja = "/MediaBox [0 0 612 792]", flate = true, extraPagina = "" } = {}) {
  const bytes = Buffer.from(contenido, "latin1");
  const cuerpo = flate ? deflateSync(bytes, { level: 9 }) : bytes;
  const filtro = flate ? " /Filter /FlateDecode" : "";
  return Buffer.concat([
    Buffer.from("%PDF-1.4\n", "latin1"),
    Buffer.from("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n", "latin1"),
    Buffer.from(`3 0 obj << /Type /Page /Parent 2 0 R ${caja} ${extraPagina} /Contents 4 0 R >> endobj\n`, "latin1"),
    Buffer.from(`4 0 obj << /Length ${cuerpo.length}${filtro} >>\nstream\n`, "latin1"),
    cuerpo,
    Buffer.from("\nendstream endobj\n", "latin1"),
    Buffer.from("trailer << /Root 1 0 R /Size 5 >>\n%%EOF\n", "latin1"),
  ]);
}

const unaRaya = (pdf) => rayasDelPdf(pdf).paginas[0].rayas;

// ─── el marco de coordenadas ─────────────────────────────────────────────────

test("la `y` se INVIERTE: el PDF mide desde abajo y las palabras desde arriba", () => {
  // Sin esta inversión la rejilla sale entera y espejada, que es la forma de error más difícil
  // de ver: los conteos quedan bien y la tabla aparece al otro lado de la página.
  const [r] = unaRaya(pdfMinimo("0.5 w 50 700 m 550 700 l S"));
  assert.equal(r.orientacion, "horizontal");
  assert.ok(Math.abs((r.y + r.y2) / 2 - 92) < 0.01, "792 − 700 = 92 desde el tope");
  assert.equal(r.x, 50);
  assert.equal(r.x2, 550);
});

test("el lector vectorial conserva CropBox; la guarda externa impide confiar si difiere", () => {
  // Este contrato NO describe a poppler: sin `-cropbox`, las palabras usan MediaBox. Se conserva
  // para demostrar que este encargo no movió una sola coordenada del lector existente.
  const pdf = pdfMinimo("0.5 w 50 700 m 550 700 l S", {
    caja: "/MediaBox [0 0 612 792] /CropBox [20 40 592 752]",
  });
  const pg = rayasDelPdf(pdf).paginas[0];
  assert.equal(pg.ancho, 572);
  assert.equal(pg.alto, 712);
  assert.ok(Math.abs(pg.rayas[0].x - 30) < 0.01, "50 − 20 de margen izquierdo");
  assert.ok(Math.abs((pg.rayas[0].y + pg.rayas[0].y2) / 2 - 52) < 0.01, "752 − 700");
});

test("una página ROTADA se NIEGA nombrada, no se transforma a ojo", () => {
  // La transformación es fácil de escribir y no hay en este corpus un documento con el que
  // comprobarla. Una transformación no comprobada que devuelve coordenadas plausibles es peor
  // que una negativa: ciego no es verde.
  const pg = rayasDelPdf(pdfMinimo("0.5 w 50 700 m 550 700 l S", { extraPagina: "/Rotate 90" })).paginas[0];
  assert.equal(pg.ok, false);
  assert.equal(pg.motivo, SIN_RAYAS.ROTADA);
  assert.deepEqual(pg.rayas, []);
});

test("sin caja no hay marco: se niega en vez de inventar un tamaño carta", () => {
  const pg = rayasDelPdf(pdfMinimo("0.5 w 50 700 m 550 700 l S", { caja: "" })).paginas[0];
  assert.equal(pg.ok, false);
  assert.equal(pg.motivo, SIN_RAYAS.SIN_CAJA);
});

test("la `/MediaBox` se HEREDA del nodo `/Pages`: una página sin caja propia no queda sin tamaño", () => {
  const cuerpo = deflateSync(Buffer.from("0.5 w 50 700 m 550 700 l S", "latin1"), { level: 9 });
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n", "latin1"),
    Buffer.from(`4 0 obj << /Length ${cuerpo.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
    cuerpo,
    Buffer.from("\nendstream endobj\ntrailer << /Root 1 0 R /Size 5 >>\n%%EOF\n", "latin1"),
  ]);
  const pg = rayasDelPdf(pdf).paginas[0];
  assert.equal(pg.ok, true);
  assert.equal(pg.alto, 792);
});

// ─── qué es una raya y qué no ────────────────────────────────────────────────

test("un `re` RELLENO y delgado es una raya: es la forma más común de imprimir una línea", () => {
  // Un lector que sólo mire `S` se pierde la mitad de las tablas del mundo y concluye, con toda
  // seguridad, que este documento no dibuja nada.
  const [r] = unaRaya(pdfMinimo("100 600 2 100 re f"));
  assert.equal(r.orientacion, "vertical");
  assert.equal(r.via, "relleno");
  assert.equal(r.x, 100);
  assert.equal(r.x2, 102);
});

test("un relleno GRUESO no es una raya: es un fondo, y se CUENTA en vez de tirarse", () => {
  // El sombreado alterno de los renglones mide el alto de un renglón. Nombrar lo que se descartó
  // es lo que permite volver: una banda de fondo también declara dónde empieza un renglón.
  const inf = rayasDelPdf(pdfMinimo(`100 600 400 ${GROSOR_MAXIMO_DE_RAYA + 5} re f`));
  assert.equal(inf.rayas, 0);
  assert.equal(inf.rellenos_gruesos, 1);
});

test("`W n` es un RECORTE y no pinta nada: contarlo inventaría un borde en cada margen", () => {
  const inf = rayasDelPdf(pdfMinimo("0 0 612 792 re W n"));
  assert.equal(inf.rayas, 0);
});

test("una DIAGONAL no es una raya, y un trazo corto tampoco", () => {
  const inf = rayasDelPdf(pdfMinimo(`50 700 m 200 650 l S 50 600 m ${50 + LARGO_MINIMO_DE_RAYA - 2} 600 l S`));
  assert.equal(inf.rayas, 0);
  assert.equal(inf.descartadas, 2);
});

test("el GROSOR viaja en la caja de tinta: una raya ideal sin espesor no cruza nunca nada", () => {
  const [r] = unaRaya(pdfMinimo("4 w 50 700 m 550 700 l S"));
  assert.ok(Math.abs((r.y2 - r.y) - 4) < 0.01);
});

// ─── la máquina de estado gráfico ────────────────────────────────────────────

test("`cm` PREMULTIPLICA y `q`/`Q` restauran: una raya dentro de una transformación cae donde el papel la muestra", () => {
  // Con la composición al revés (o sin pila), las rayas de un bloque transformado salen en otra
  // parte de la página y la rejilla se arma con celdas que no existen.
  const g = geometriaDeContenido(Buffer.from("q 1 0 0 1 100 50 cm 0 0 m 200 0 l S Q 0 0 m 10 0 l S", "latin1"));
  assert.equal(g.segmentos.length, 2);
  assert.deepEqual([g.segmentos[0].x0, g.segmentos[0].y0], [100, 50]);
  assert.deepEqual([g.segmentos[1].x0, g.segmentos[1].y0], [0, 0], "el Q restauró la matriz");
});

test("una ESCALA de la matriz escala también el grosor", () => {
  const g = geometriaDeContenido(Buffer.from("q 2 0 0 2 0 0 cm 1 w 0 0 m 100 0 l S Q", "latin1"));
  assert.ok(Math.abs(g.segmentos[0].grosor - 2) < 0.01);
});

test("una `S` dentro de una CADENA es una letra, no un trazo (el escáner la salta)", () => {
  const g = geometriaDeContenido(Buffer.from("BT (SSS m l S) Tj ET", "latin1"));
  assert.equal(g.trazos, 0);
  assert.equal(g.segmentos.length, 0);
});

test("los `Do` se CUENTAN aunque no se abran: cero rayas con muchas formas es otra respuesta", () => {
  // «No dibujo nada» y «lo dibujo donde no miraste» son dos cosas distintas, y un instrumento
  // que las confunda manda a buscar el problema al lado equivocado.
  const inf = rayasDelPdf(pdfMinimo("q /Im0 Do Q q /Fx1 Do Q"));
  assert.equal(inf.rayas, 0);
  assert.equal(inf.formas, 2);
});

// ─── el `Do`: la tabla que el banco dibuja DETRÁS de una puerta ──────────────
//
// La medición que abrió esta sección, sobre los 25 estados reales de `santander-crédito`: 14 rayas
// por documento, todas HORIZONTALES, cero verticales, cero rejillas — y de 160 a 232 `Do` sin
// abrir. Sin una sola vertical no puede formarse ninguna rejilla, así que la tercera fuente del
// alcance (§B11-GEO) estaba muda en el 100% del corpus. Abriendo las formas: de 136 a 963
// horizontales, de 146 a 677 verticales y de 8 a 11 rejillas por documento.

/** Un PDF de una página con XObjects declarados en sus `/Resources`. */
function pdfConFormas(contenido, formas, { recursosEnPages = false, recursosPagina = null } = {}) {
  const partes = [Buffer.from("%PDF-1.4\n", "latin1")];
  const nombres = Object.keys(formas);
  const xobj = nombres.map((n, k) => `/${n} ${5 + k} 0 R`).join(" ");
  const recursos = recursosPagina ?? `/Resources << /XObject << ${xobj} >> >>`;
  partes.push(Buffer.from("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"));
  partes.push(Buffer.from(`2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792]${recursosEnPages ? ` ${recursos}` : ""} >> endobj\n`, "latin1"));
  partes.push(Buffer.from(`3 0 obj << /Type /Page /Parent 2 0 R ${recursosEnPages ? "" : recursos} /Contents 4 0 R >> endobj\n`, "latin1"));
  const c = Buffer.from(contenido, "latin1");
  partes.push(Buffer.from(`4 0 obj << /Length ${c.length} >>\nstream\n`, "latin1"), c, Buffer.from("\nendstream endobj\n", "latin1"));
  nombres.forEach((n, k) => {
    const f = formas[n];
    const datos = Buffer.from(f.programa ?? "", "latin1");
    partes.push(Buffer.from(`${5 + k} 0 obj << /Type /XObject /Subtype /${f.subtipo ?? "Form"}` +
      `${f.bbox ? ` /BBox [${f.bbox.join(" ")}]` : ""}${f.matriz ? ` /Matrix [${f.matriz.join(" ")}]` : ""}` +
      `${f.recursos ?? ""} /Length ${datos.length} >>\nstream\n`, "latin1"));
    partes.push(datos, Buffer.from("\nendstream endobj\n", "latin1"));
  });
  partes.push(Buffer.from(`trailer << /Root 1 0 R /Size ${5 + nombres.length} >>\n%%EOF\n`, "latin1"));
  return Buffer.concat(partes);
}

test("EL CASO QUE CIERRA: la rejilla que vive DENTRO de un `Do` se lee", () => {
  // Es el defecto medido: la página sólo traza sus 14 filetes horizontales y dibuja TODO lo demás
  // con formas. Sin abrirlas no hay ni una vertical, y sin verticales `rejillasDePagina` no puede
  // formar nada: la geometría queda muda justo donde el carril existe para hablar.
  const rejilla = [
    "0.5 w 50 500 m 550 500 l S", "0.5 w 50 450 m 550 450 l S", "0.5 w 50 400 m 550 400 l S",
    "0.5 w 50 400 m 50 500 l S", "0.5 w 300 400 m 300 500 l S", "0.5 w 550 400 m 550 500 l S",
  ].join(" ");
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", { Fx0: { programa: rejilla, bbox: [0, 0, 612, 792] } }));
  assert.equal(inf.formas, 1);
  assert.equal(inf.formas_abiertas, 1);
  assert.equal(horizontales(inf.paginas[0].rayas).length, 3);
  assert.equal(verticales(inf.paginas[0].rayas).length, 3, "SIN esto la rejilla no existe");
});

test("la `/Matrix` de la forma PREMULTIPLICA, como un `cm`", () => {
  // Equivocarla deja la tabla entera en otro sitio del papel, con todos los conteos intactos: la
  // forma de error más difícil de ver, la misma que la `y` sin invertir.
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 0 0 m 200 0 l S", bbox: [0, 0, 612, 792], matriz: [1, 0, 0, 1, 100, 700] },
  }));
  const [r] = inf.paginas[0].rayas;
  assert.equal(r.x, 100, "la traslación de la matriz de la forma se aplicó");
  assert.ok(Math.abs((r.y + r.y2) / 2 - 92) < 0.01, "792 − 700 desde el tope");
});

test("la matriz de la forma se COMPONE con la CTM vigente, y en ESE orden", () => {
  // EL ORDEN SÓLO SE VE CON UNA ESCALA: dos traslaciones conmutan, así que una fixture de puras
  // traslaciones da el mismo número con la composición al derecho y al revés — el sabotaje pasaría
  // verde. Acá la página escala ×2 y la forma traslada: al derecho la traslación queda escalada
  // (100 × 2 = 200), al revés no (100).
  const inf = rayasDelPdf(pdfConFormas("q 2 0 0 2 0 0 cm /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 0 0 m 100 0 l S", bbox: [0, 0, 612, 792], matriz: [1, 0, 0, 1, 100, 300] },
  }));
  const [r] = inf.paginas[0].rayas;
  assert.equal(r.x, 200, "la `/Matrix` actúa ANTES del `cm`: su traslación va escalada");
  assert.ok(Math.abs((r.y + r.y2) / 2 - (792 - 600)) < 0.01, "y su `y` también: 300 × 2");
});

test("el `/BBox` RECORTA: lo que la forma dibuja fuera de su caja NO está en la página", () => {
  // Una raya inventada en el sitio equivocado es peor que ninguna: `rejilla.mjs` la toma por
  // columna. NO está medido que estos documentos dibujen fuera de la caja — el guard está
  // DECLARADO, como el corte de columna de §D1, y los dientes se los pone esta fixture.
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 50 700 m 550 700 l S 0.5 w 50 100 m 550 100 l S", bbox: [0, 600, 612, 792] },
  }));
  assert.equal(inf.paginas[0].rayas.length, 1, "la de y=100 cae fuera del /BBox");
  assert.equal(inf.formas_abiertas, 1);
});

test("una raya que CRUZA el borde del `/BBox` se recorta, no se descarta entera", () => {
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 300, 792] },
  }));
  const [r] = inf.paginas[0].rayas;
  assert.equal(r.x, 50);
  assert.equal(r.x2, 300, "el tramo visible llega hasta el borde de la caja");
});

test("una forma cuya caja NO toca la de su madre no pinta NADA (vacía ≠ sin recorte)", () => {
  // `null` ahí querría decir «sin recorte» y la dejaría pintar entera: la peor consecuencia del
  // módulo, bordes inventados en mitad del papel.
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "q /Fx1 Do Q", bbox: [0, 600, 612, 792], recursos: " /Resources << /XObject << /Fx1 6 0 R >> >>" },
    Fx1: { programa: "0.5 w 50 100 m 550 100 l S", bbox: [0, 0, 612, 200] },
  }));
  assert.equal(inf.paginas[0].rayas.length, 0);
  assert.equal(inf.formas_abiertas, 2, "se abrieron las dos; lo que no pasó fue la tinta");
});

test("un `/Subtype /Image` NO se abre, y el motivo se NOMBRA: no tiene geometría que leer", () => {
  // Es el ráster del escaneo, y son la mayoría de los `Do` de estos documentos (132-148 por
  // estado). «No la abrí» y «no tenía» no son lo mismo.
  const inf = rayasDelPdf(pdfConFormas("q /Im0 Do Q", { Im0: { programa: "", subtipo: "Image" } }));
  assert.equal(inf.formas, 1);
  assert.equal(inf.formas_abiertas, 0);
  assert.equal(inf.motivos_de_forma[SIN_FORMA.NO_ES_FORMA], 1);
});

test("un `Do` que no está en los recursos se NOMBRA, no se inventa", () => {
  const inf = rayasDelPdf(pdfMinimo("q /Fantasma Do Q"));
  assert.equal(inf.formas, 1);
  assert.equal(inf.motivos_de_forma[SIN_FORMA.NO_DECLARADA], 1);
});

test("el censo CIERRA: los `Do` vistos son los abiertos MÁS los motivos", () => {
  // Un censo que no cierra esconde un camino, y ése es el que un día se lleva la tabla.
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q q /Im0 Do Q q /Nadie Do Q", {
    Fx0: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
    Im0: { programa: "", subtipo: "Image" },
  }));
  const motivos = Object.values(inf.motivos_de_forma).reduce((a, n) => a + n, 0);
  assert.equal(inf.formas, inf.formas_abiertas + motivos);
  assert.equal(inf.formas, 3);
});

test("una forma que se dibuja a SÍ MISMA no cuelga: el ciclo se NOMBRA", () => {
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: {
      programa: "0.5 w 50 700 m 550 700 l S q /Fx0 Do Q",
      bbox: [0, 0, 612, 792],
      recursos: " /Resources << /XObject << /Fx0 5 0 R >> >>",
    },
  }));
  assert.equal(inf.motivos_de_forma[SIN_FORMA.CICLO], 1);
  assert.equal(inf.paginas[0].rayas.length, 1, "lo que sí dibujó se conserva");
});

test("una forma anidada usa SUS recursos, y hereda los de su madre si no los declara", () => {
  // Resolver siempre contra los de la página dejaría sin abrir toda forma anidada con recursos
  // propios — y en estos documentos las formas se anidan.
  const conPropios = rayasDelPdf(pdfConFormas("q /A Do Q", {
    A: { programa: "q /B Do Q", bbox: [0, 0, 612, 792], recursos: " /Resources << /XObject << /B 6 0 R >> >>" },
    B: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
  }));
  assert.equal(conPropios.formas_abiertas, 2);
  assert.equal(conPropios.paginas[0].rayas.length, 1);

  const heredando = rayasDelPdf(pdfConFormas("q /A Do Q", {
    A: { programa: "q /B Do Q", bbox: [0, 0, 612, 792] },
    B: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
  }));
  assert.equal(heredando.formas_abiertas, 2, "sin `/Resources` propios se usan los de la página");
});

test("los `/Resources` se HEREDAN del nodo `/Pages`: un `Do` se resuelve igual", () => {
  // La cabecera de `paginasOrdenadas` ya prometía esta herencia y el código no la hacía. Sin ella
  // una página que declara sus recursos en el padre —forma legal y común— se lee como una página
  // sin recursos, y TODO `Do` suyo queda sin resolver.
  const inf = rayasDelPdf(pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
  }, { recursosEnPages: true }));
  assert.equal(inf.formas_abiertas, 1);
  assert.equal(inf.paginas[0].rayas.length, 1);
});

test("los `/Resources` pueden venir por REFERENCIA INDIRECTA, no sólo inline", () => {
  // Los estados reales usan las DOS formas en el mismo archivo: la página inline, sus formas por
  // referencia. Un lector que sólo contemple una devuelve `null` y el documento parece no
  // declarar lo que sí declara.
  const pdf = pdfConFormas("q /Fx0 Do Q", {
    Fx0: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
  }, { recursosPagina: "/Resources 6 0 R" });
  const conObjeto = Buffer.concat([
    pdf.subarray(0, pdf.indexOf("trailer")),
    Buffer.from("6 0 obj << /XObject << /Fx0 5 0 R >> >> endobj\n", "latin1"),
    pdf.subarray(pdf.indexOf("trailer")),
  ]);
  const inf = rayasDelPdf(conObjeto);
  assert.equal(inf.formas_abiertas, 1);
  assert.equal(inf.paginas[0].rayas.length, 1);
});

test("el NOMBRE del `Do` se lee del buffer de SU programa, no del de la página", () => {
  // El token de nombre viaja como un TRAMO DE BYTES (`tokensDeContenido`), y resolverlo contra el
  // buffer equivocado devuelve otro nombre —o basura— con toda la cara de un identificador.
  const inf = rayasDelPdf(pdfConFormas("q /A Do Q", {
    A: {
      programa: "                    q /B Do Q",
      bbox: [0, 0, 612, 792],
      recursos: " /Resources << /XObject << /B 6 0 R >> >>",
    },
    B: { programa: "0.5 w 50 700 m 550 700 l S", bbox: [0, 0, 612, 792] },
  }));
  assert.equal(inf.formas_abiertas, 2);
  assert.equal(inf.paginas[0].rayas.length, 1);
});

test("el anidamiento tiene TOPE, y el tope se CUENTA en vez de cortar en silencio", () => {
  // Más hondo que esto no describe ninguna maquetación: describe un ciclo que el detector de
  // ciclos no vio (formas distintas que se llaman en cadena). Cortar callado dejaría un documento
  // a medio leer con cara de documento leído.
  const n = MAX_ANIDAMIENTO_DE_FORMA + 3;
  const formas = {};
  for (let k = 0; k < n; k++) {
    formas[`F${k}`] = {
      programa: k === n - 1 ? "0.5 w 50 700 m 550 700 l S" : `q /F${k + 1} Do Q`,
      bbox: [0, 0, 612, 792],
      recursos: k === n - 1 ? "" : ` /Resources << /XObject << /F${k + 1} ${5 + k + 1} 0 R >> >>`,
    };
  }
  const inf = rayasDelPdf(pdfConFormas("q /F0 Do Q", formas));
  assert.equal(inf.formas_abiertas, MAX_ANIDAMIENTO_DE_FORMA, "se abren N niveles y el siguiente no");
  assert.equal(inf.motivos_de_forma[SIN_FORMA.PROFUNDIDAD], 1);
  assert.equal(inf.rayas, 0, "la raya del fondo de la cadena queda sin leer, y se DICE");
});

test("un nombre REPETIDO en `/XObject` se resuelve con la PRIMERA entrada, no la última", () => {
  // Un diccionario de PDF no debería repetir clave. Si la repite, elegir en silencio es elegir —
  // y acá la elección decide QUÉ PROGRAMA se ejecuta. Se fija la primera y se dice que es fija.
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /Resources << /XObject << /Fx 5 0 R /Fx 6 0 R >> >> /Contents 4 0 R >> endobj\n", "latin1"),
    Buffer.from("4 0 obj << /Length 11 >>\nstream\nq /Fx Do Q\nendstream endobj\n", "latin1"),
    Buffer.from("5 0 obj << /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Length 26 >>\nstream\n0.5 w 50 700 m 550 700 l S\nendstream endobj\n", "latin1"),
    Buffer.from("6 0 obj << /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Length 26 >>\nstream\n0.5 w 50 100 m 550 100 l S\nendstream endobj\n", "latin1"),
    Buffer.from("trailer << /Root 1 0 R /Size 7 >>\n%%EOF\n", "latin1"),
  ]);
  const [r] = rayasDelPdf(pdf).paginas[0].rayas;
  assert.ok(Math.abs((r.y + r.y2) / 2 - 92) < 0.01, "792 − 700: ganó la PRIMERA entrada");
});

test("sin resolutor, `geometriaDeContenido` se comporta como antes: cuenta y no sigue", () => {
  const g = geometriaDeContenido(Buffer.from("q /Fx0 Do Q", "latin1"));
  assert.equal(g.formas, 1);
  assert.equal(g.formas_abiertas, 0);
  assert.deepEqual(g.motivos_de_forma, {}, "sin resolutor no hay negativa que reportar");
});

// ─── la estructura del archivo ───────────────────────────────────────────────

test("un content stream SIN filtro se lee igual que uno deflado", () => {
  // Las fixtures de este repo se generan sin comprimir y los documentos reales vienen deflados:
  // un lector que sólo entienda uno de los dos se cae justo donde se lo prueba, o justo donde se
  // lo usa.
  assert.equal(unaRaya(pdfMinimo("0.5 w 50 700 m 550 700 l S", { flate: false })).length, 1);
});

test("las páginas salen EN ORDEN del árbol `/Kids`, que es el orden en que rasteriza pdftoppm", () => {
  // Un conjunto sin orden deja la geometría de una página contra las palabras de otra, y las dos
  // lecturas parecen no tener nada que ver.
  const c1 = Buffer.from("0.5 w 10 700 m 500 700 l S", "latin1");
  const c2 = Buffer.from("0.5 w 20 700 m 500 700 l S 0.5 w 20 600 m 500 600 l S", "latin1");
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [5 0 R 3 0 R] /Count 2 /MediaBox [0 0 612 792] >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n", "latin1"),
    Buffer.from(`4 0 obj << /Length ${c1.length} >>\nstream\n`, "latin1"), c1, Buffer.from("\nendstream endobj\n", "latin1"),
    Buffer.from("5 0 obj << /Type /Page /Parent 2 0 R /Contents 6 0 R >> endobj\n", "latin1"),
    Buffer.from(`6 0 obj << /Length ${c2.length} >>\nstream\n`, "latin1"), c2, Buffer.from("\nendstream endobj\n", "latin1"),
    Buffer.from("trailer << /Root 1 0 R /Size 7 >>\n%%EOF\n", "latin1"),
  ]);
  const pgs = rayasDelPdf(pdf).paginas;
  assert.equal(pgs[0].numero, 1);
  assert.equal(pgs[0].rayas.length, 2, "el primer /Kids es el objeto 5, el de DOS rayas");
  assert.equal(pgs[1].rayas.length, 1);
});

test("los DOS content streams de una página son UN programa: se concatenan, no se leen aparte", () => {
  // Un `q` de la primera parte abre un estado que la segunda cierra. Interpretarlos por separado
  // deja la matriz de la segunda mitad en identidad y sus rayas caen sin transformar.
  const a = Buffer.from("q 1 0 0 1 100 50 cm", "latin1");
  const b = Buffer.from("0 0 m 200 0 l S Q", "latin1");
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /Contents [4 0 R 5 0 R] >> endobj\n", "latin1"),
    Buffer.from(`4 0 obj << /Length ${a.length} >>\nstream\n`, "latin1"), a, Buffer.from("\nendstream endobj\n", "latin1"),
    Buffer.from(`5 0 obj << /Length ${b.length} >>\nstream\n`, "latin1"), b, Buffer.from("\nendstream endobj\n", "latin1"),
    Buffer.from("trailer << /Root 1 0 R /Size 6 >>\n%%EOF\n", "latin1"),
  ]);
  const [r] = rayasDelPdf(pdf).paginas[0].rayas;
  assert.equal(r.x, 100, "la traslación de la primera parte se aplicó a la raya de la segunda");
});

test("un PDF sin páginas alcanzables no devuelve una lista vacía: devuelve un motivo", () => {
  const inf = rayasDelPdf(Buffer.from("%PDF-1.4\n%%EOF\n", "latin1"));
  assert.deepEqual(inf.paginas, []);
  assert.ok(inf.motivos[SIN_RAYAS.SIN_CONTENIDO] >= 1, "la ceguera se NOMBRA");
});

// ─── los auxiliares de orden ─────────────────────────────────────────────────

test("`horizontales` y `verticales` parten por orientación y ordenan por su eje", () => {
  const rayas = unaRaya(pdfMinimo("0.5 w 50 600 m 550 600 l S 0.5 w 50 700 m 550 700 l S 0.5 w 300 500 m 300 700 l S"));
  assert.equal(horizontales(rayas).length, 2);
  assert.equal(verticales(rayas).length, 1);
  assert.ok(horizontales(rayas)[0].y < horizontales(rayas)[1].y, "de arriba abajo");
});

test("`TOL_ALINEACION` es media punto: un trazo que se desvía más no es un borde de celda", () => {
  assert.equal(TOL_ALINEACION, 0.5);
  const inf = rayasDelPdf(pdfMinimo("0.5 w 50 700 m 550 700.4 l S"));
  assert.equal(inf.rayas, 1, "0.4 pt de desvío sobre 500 pt sigue siendo una raya");
  const inf2 = rayasDelPdf(pdfMinimo("0.5 w 50 700 m 550 703 l S"));
  assert.equal(inf2.rayas, 0);
});

test("un `re` MALFORMADO no cae por el switch hasta `S`: no se traza un camino que nadie pintó", () => {
  // El `break` dentro del `if` dejaba que un `re` con menos de cuatro operandos siguiera hasta
  // `case "S"`, o sea que un operador roto INVENTABA rayas (y contaba un trazo de más). Lo
  // encontró la relectura del switch, no un síntoma: sobre un documento sano no se nota.
  const g = geometriaDeContenido(Buffer.from("50 700 m 550 700 l 10 20 re", "latin1"));
  assert.equal(g.trazos, 0, "nadie pintó nada: no hubo `S`");
  assert.equal(g.segmentos.length, 0);
  assert.equal(g.rectangulos.length, 0);
});
