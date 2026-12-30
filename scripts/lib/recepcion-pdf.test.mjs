// I4 «Elegir PDF en la Mac» (recibo 0392): el juez PURO de la recepción. Sin disco ni red.
//
// Correr: node --test scripts/lib/recepcion-pdf.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  partesDeMultipart, nombreSeguro, esPdf, juzgarLote, planDeLote, fronteraDe, shaDeBytes,
  LIMITES_DE_RECEPCION, MOTIVOS_DE_RECEPCION, GLOSAS_DE_RECEPCION, ESTADOS_DE_LOTE, TOPE_DEL_CUERPO,
} from "./recepcion-pdf.mjs";
import { MOTIVOS_DE_RECEPCION_APP, ESTADOS_DE_LOTE_APP } from "./app-local/contrato.mjs";
import { GLOSAS_DE_ACCION } from "./acciones/comun.mjs";
import { periodoDesdeNombre } from "./cobertura.mjs";

const FRONTERA = "----frontera-sintetica-0392";
const TIPO = `multipart/form-data; boundary=${FRONTERA}`;
/** Un PDF mínimo con su cabecera y su cierre: lo que mira el juez (no hace falta que se lea). */
const pdf = (marca = "x") => Buffer.from(`%PDF-1.4\n% ${marca}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`, "latin1");
/** Un cuerpo multipart como el que arma el navegador. */
function multipart(partes) {
  const trozos = [];
  for (const p of partes) {
    const nombre = p.filename === undefined ? "" : `; filename="${p.filename}"`;
    trozos.push(Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="${p.campo ?? "pdf"}"${nombre}\r\nContent-Type: application/pdf\r\n\r\n`, "latin1"));
    trozos.push(Buffer.isBuffer(p.bytes) ? p.bytes : Buffer.from(p.bytes ?? "", "latin1"));
    trozos.push(Buffer.from("\r\n", "latin1"));
  }
  trozos.push(Buffer.from(`--${FRONTERA}--\r\n`, "latin1"));
  return Buffer.concat(trozos);
}

test("I4 · los vocabularios del contrato son los del juez, y cada motivo tiene su glosa", () => {
  assert.deepEqual(MOTIVOS_DE_RECEPCION_APP, MOTIVOS_DE_RECEPCION);
  assert.deepEqual(ESTADOS_DE_LOTE_APP, ESTADOS_DE_LOTE);
  for (const m of MOTIVOS_DE_RECEPCION) assert.ok(GLOSAS_DE_RECEPCION[m]?.length >= 8, m);
  for (const m of ["no-es-multipart", "multipart-ilegible", "lote-muy-grande", "sin-archivos", "nada-que-incorporar"]) assert.ok(GLOSAS_DE_ACCION[m], m);
});

test("I4 · el multipart: sólo el campo `pdf`, el selector vacío no es un archivo, y otra forma se niega", () => {
  const r = partesDeMultipart(multipart([
    { filename: "bbva 2026-01.pdf", bytes: pdf("a") },
    { campo: "otro", filename: "ignorado.pdf", bytes: pdf("b") },
    { campo: "texto", bytes: "hola" },
    { filename: "", bytes: "" },
  ]), TIPO);
  assert.equal(r.ok, true);
  assert.deepEqual(r.archivos.map((a) => a.nombre), ["bbva 2026-01.pdf"]);
  assert.ok(r.archivos[0].bytes.equals(pdf("a")), "los bytes llegan íntegros (sin el CRLF del delimitador)");
  assert.deepEqual(partesDeMultipart(multipart([{ filename: "", bytes: "" }]), TIPO), { ok: false, motivo: "sin-archivos" });
  assert.deepEqual(partesDeMultipart(Buffer.from("a=1"), "application/x-www-form-urlencoded"), { ok: false, motivo: "no-es-multipart" });
  assert.deepEqual(partesDeMultipart(Buffer.from("basura"), TIPO), { ok: false, motivo: "multipart-ilegible" });
  // Un cuerpo cortado a la mitad (sin su delimitador de cierre) no se lee a medias.
  const cortado = multipart([{ filename: "a.pdf", bytes: pdf() }]);
  assert.deepEqual(partesDeMultipart(cortado.subarray(0, cortado.length - 30), TIPO), { ok: false, motivo: "multipart-ilegible" });
  assert.deepEqual(partesDeMultipart(Buffer.alloc(TOPE_DEL_CUERPO + 1), TIPO), { ok: false, motivo: "lote-muy-grande" });
  assert.equal(fronteraDe("multipart/form-data; boundary=\"a b\""), "a b");
  assert.equal(fronteraDe("multipart/form-data; boundary=" + "x".repeat(71)), null, "una frontera de más de 70 no es del formato");
  assert.equal(fronteraDe("multipart/form-data"), null);
});

test("I4 · un archivo más allá del tope no se lee: se cuenta como «demasiados-archivos»", () => {
  const n = LIMITES_DE_RECEPCION.archivos + 2;
  const r = partesDeMultipart(multipart(Array.from({ length: n }, (_, i) => ({ filename: `e-${i}.pdf`, bytes: pdf(String(i)) }))), TIPO);
  assert.equal(r.archivos.length, n);
  assert.equal(r.archivos.filter((a) => a.excedente).length, 2);
  assert.ok(r.archivos.filter((a) => a.excedente).every((a) => a.bytes === null), "los bytes de más no se guardan");
  const j = juzgarLote({ archivos: r.archivos, libres: 1e15 });
  assert.equal(j.aceptados, LIMITES_DE_RECEPCION.archivos);
  assert.deepEqual(j.resultados.slice(-2).map((x) => x.motivo), ["demasiados-archivos", "demasiados-archivos"]);
});

test("I4 · el nombre hostil se vuelve un nombre: sin ruta, sin controles, sin punto inicial, `.pdf`, y el mes sobrevive", () => {
  const casos = [
    ["../../../etc/passwd", "passwd.pdf"],
    ["..\\..\\Windows\\win.ini", "win.ini.pdf"],
    ["/Users/alguien/Descargas/bbva 2026-03.pdf", "bbva 2026-03.pdf"],
    [".oculto.pdf", "oculto.pdf"],
    ["--solo.pdf", "solo.pdf"],
    ["a\u0000b\nc.PDF", "abc.pdf"],
    ["estado%22;rm -rf%0A.pdf", "estado__rm -rf.pdf"],
    ["", "estado.pdf"],
    ["....pdf", "estado.pdf"],
    ["Estado de cuenta Ñandú (marzo 2026).pdf", "Estado de cuenta Ñandú (marzo 2026).pdf"],
  ];
  for (const [crudo, esperado] of casos) assert.equal(nombreSeguro(crudo), esperado, JSON.stringify(crudo));
  const largo = nombreSeguro(`${"x".repeat(500)}.pdf`);
  assert.equal(largo, `${"x".repeat(LIMITES_DE_RECEPCION.nombre)}.pdf`);
  for (const [crudo] of casos) {
    const n = nombreSeguro(crudo);
    assert.ok(!/[\\/]/.test(n) && !n.startsWith(".") && !n.startsWith("-") && n.endsWith(".pdf"), n);
  }
  assert.equal(periodoDesdeNombre(nombreSeguro("../x/bbva-2026-04.pdf")), "2026-04", "el mes del nombre es lo que lee el plan");
});

test("I4 · ser PDF lo dicen los bytes, no el nombre", () => {
  assert.equal(esPdf(pdf()), true);
  assert.equal(esPdf(Buffer.from("MZ\x90\x00 esto es un ejecutable renombrado a .pdf %%EOF")), false);
  assert.equal(esPdf(Buffer.from("%PDF-1.4 sin cierre ".repeat(10))), false, "sin %%EOF es un PDF truncado");
  assert.equal(esPdf(Buffer.from("<html>%PDF-1.4 %%EOF</html>")), false, "la cabecera va al principio");
});

test("I4 · el lote, archivo por archivo: falso, vacío, grande, repetido, ya recibido, ya archivado y espacio; los demás pasan", () => {
  const ya = pdf("bandeja");
  const archivado = pdf("archivo");
  const grande = Buffer.concat([pdf("g"), Buffer.alloc(LIMITES_DE_RECEPCION.bytesPorArchivo)]);
  const archivos = [
    { nombre: "bueno.pdf", bytes: pdf("bueno") },
    { nombre: "falso.pdf", bytes: Buffer.from("no soy un pdf, aunque me llame así") },
    { nombre: "vacio.pdf", bytes: Buffer.alloc(0) },
    { nombre: "grande.pdf", bytes: grande },
    { nombre: "copia.pdf", bytes: pdf("bueno") },
    { nombre: "ya.pdf", bytes: ya },
    { nombre: "archivado.pdf", bytes: archivado },
    { nombre: "otro.pdf", bytes: pdf("otro") },
  ];
  const existentes = new Map([[shaDeBytes(ya), "bandeja"], [shaDeBytes(archivado), "archivo"]]);
  const j = juzgarLote({ archivos, existentes, libres: 1e15 });
  assert.deepEqual(j.resultados.map((r) => [r.nombre, r.motivo]), [
    ["bueno.pdf", null], ["falso.pdf", "no-es-pdf"], ["vacio.pdf", "archivo-vacio"], ["grande.pdf", "archivo-muy-grande"],
    ["copia.pdf", "repetido-en-el-lote"], ["ya.pdf", "ya-en-la-bandeja"], ["archivado.pdf", "ya-en-tu-archivo"], ["otro.pdf", null],
  ]);
  assert.equal(j.aceptados, 2, "uno fallido no frena a los otros");
  // Espacio: con el margen, cabe el primero y no el segundo; sin medición, ninguno.
  const justo = LIMITES_DE_RECEPCION.margenLibre + pdf("bueno").length;
  assert.deepEqual(juzgarLote({ archivos: [archivos[0], archivos[7]], libres: justo }).resultados.map((r) => r.motivo), [null, "sin-espacio"]);
  assert.deepEqual(juzgarLote({ archivos: [archivos[0]], libres: null }).resultados.map((r) => r.motivo), ["espacio-sin-medir"]);
});

test("I4 · el plan del lote: mes ocupado, mes repetido, sin mes, sin cuenta e imagen no se confunden con «listo»", () => {
  const c = (archivo, destino, periodo, via = "texto") => ({ archivo, destino, nombre: archivo, periodo, perfil: "bbva", via });
  const docs = planDeLote({
    miembros: [
      { sha: "1", archivo: "a.pdf", en: "bandeja" }, { sha: "2", archivo: "b.pdf", en: "bandeja" },
      { sha: "3", archivo: "c.pdf", en: "bandeja" }, { sha: "4", archivo: "d.pdf", en: "bandeja" },
      { sha: "5", archivo: "e.pdf", en: "bandeja" }, { sha: "6", archivo: "f.pdf", en: "bandeja" },
      { sha: "7", archivo: "g.pdf", en: "bandeja" }, { sha: "8", archivo: "h.pdf", en: "archivo" }, { sha: "9", archivo: null, en: null },
    ],
    clasificados: [
      c("a.pdf", "bbva", "2026-02"), c("b.pdf", "bbva", "2026-01"), c("c.pdf", "amex", "2026-03"), c("d.pdf", "amex", "2026-03"),
      c("e.pdf", "bbva", null), c("f.pdf", "_cuentas/santander/x", "2026-03", "nombre"),
    ],
    pendientes: [{ archivo: "g.pdf", motivo: "sin-marcador", glosa: "no se reconoce el banco" }],
    mesesPorCarpeta: { bbva: ["2026-01"] },
  });
  assert.deepEqual(docs.map((d) => d.estado), ["se-intentara", "mes-ocupado", "mes-repetido", "mes-repetido", "sin-mes", "requiere-ocr", "sin-cuenta", "en-su-carpeta", "ya-no-esta"]);
  assert.equal(docs[6].glosa, "no se reconoce el banco");
});


test("PP5 · el paso de una cuenta nunca reasigna un PDF de otra", () => {
  const miembros = [{ sha: "a", archivo: "uno.pdf", en: "bandeja" }, { sha: "b", archivo: "otro.pdf", en: "bandeja" }];
  const clasificados = [{ archivo: "uno.pdf", destino: "bbva", nombre: "2026-10.pdf", periodo: "2026-10", via: "texto" },
    { archivo: "otro.pdf", destino: "_cuentas/santander", nombre: "2026-11.pdf", periodo: "2026-11", via: "nombre" }];
  assert.deepEqual(planDeLote({ miembros, clasificados, cuenta: "bbva" }).map((d) => d.estado), ["se-intentara", "otra-cuenta"]);
  assert.deepEqual(planDeLote({ miembros, clasificados, cuenta: "_cuentas/santander" }).map((d) => d.estado), ["otra-cuenta", "requiere-ocr"]);
  assert.deepEqual(planDeLote({ miembros, clasificados }).map((d) => d.estado), ["se-intentara", "requiere-ocr"]);
});

test("the note typed beside a PDF (FINC-375): read from the `nota` field only, without controls, at most 500 characters; any other text field is still ignored", () => {
  const largo = "a".repeat(600);
  const con = (nota) => partesDeMultipart(multipart([{ filename: "e.pdf", bytes: pdf("a") }, { campo: "nota", bytes: nota }, { campo: "otro", bytes: "no me leas" }]), TIPO);
  assert.equal(con("  el de enero\u0000\r\n por si falta  ").nota, "el de enero por si falta");
  assert.equal(con(largo).nota.length, 500);
  assert.equal(con("   ").nota, null, "a blank note is no note");
  const sin = partesDeMultipart(multipart([{ filename: "e.pdf", bytes: pdf("a") }]), TIPO);
  assert.equal(sin.nota, null);
  assert.deepEqual(sin.archivos.map((a) => a.nombre), ["e.pdf"]);
  const conArchivoLlamadoNota = partesDeMultipart(multipart([{ filename: "e.pdf", bytes: pdf("a") }, { campo: "nota", filename: "x.pdf", bytes: pdf("b") }]), TIPO);
  assert.equal(conArchivoLlamadoNota.nota, null, "a file part is never taken for the note");
});
