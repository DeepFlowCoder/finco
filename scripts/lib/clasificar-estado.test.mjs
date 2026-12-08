// Tests de clasificar-estado — de qué banco es un PDF, sin leer nada más.
// Fixtures 100% SINTÉTICOS: texto inventado que imita un encabezado. Cero datos reales.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectarEmisor, normalizar, nombreLibre, resumir, MARCADORES,
  detectarPorNombre, clasificar, PATRONES_ARCHIVO, rutaDeArchivo, separacionDeCuenta,
  detectarTarjetaAmex, identidadesAmex, indiceDeReferenciasAmex,
} from "./clasificar-estado.mjs";
import { comandoDeCarga, lineasQueExceden, LIMITE_COLUMNAS, VIA_OCR } from "./plan-de-carga.mjs";

// Identidades completamente sintéticas: sólo imitan la FORMA que declara el documento.
const AMEX_PRINCIPAL = "1111-222222-33333";
const AMEX_SEGUNDA = "4444-555555-66666";
const AMEX_NUEVA = "7777-888888-99999";
const textoAmex = (id) => `AMERICAN EXPRESS COMPANY MEXICO\nNúmero de Tarjeta: ${id}`;
const REFERENCIAS_AMEX = indiceDeReferenciasAmex([
  { tarjeta: null, texto: textoAmex(AMEX_PRINCIPAL) },
  { tarjeta: "Amex2", texto: textoAmex(AMEX_SEGUNDA) },
]);

test("reconoce cada emisor por su razón social", () => {
  assert.equal(detectarEmisor("BANCO SANTANDER MEXICO, S.A. — Estado de cuenta").emisor, "santander");
  assert.equal(detectarEmisor("BBVA México, S.A. Institución de Banca Múltiple").emisor, "bbva");
  assert.equal(detectarEmisor("Grupo Financiero HSBC — resumen del periodo").emisor, "hsbc");
  assert.equal(detectarEmisor("American Express Company (Mexico)").emisor, "amex");
});

test("tolera acentos, mayúsculas y espacios raros", () => {
  assert.equal(detectarEmisor("banco   santander    méxico").emisor, "santander");
  assert.equal(detectarEmisor("BBVA   MÉXICO").emisor, "bbva");
  assert.equal(normalizar("  BBVA   MÉXICO \n"), "bbva mexico");
});

test("ROJO — dos emisores presentes ⇒ AMBIGUO, no gana el que más aparece", () => {
  // Un estado de BBVA puede traer una promoción de Santander en el pie. Elegir por
  // conteo archivaría el documento en el banco equivocado y envenenaría la validación
  // de DOS perfiles a la vez: el que recibe basura y el que se queda sin documento.
  const t = "BBVA México ... promoción válida también en Banco Santander México";
  const r = detectarEmisor(t);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ambiguo");
  assert.deepEqual(r.candidatos, ["bbva", "santander"]);
});

test("sin marcador reconocible ⇒ se rinde, no adivina", () => {
  assert.deepEqual(detectarEmisor("Estado de cuenta mensual"), { ok: false, motivo: "sin-marcador" });
  assert.deepEqual(detectarEmisor(""), { ok: false, motivo: "sin-texto" });
  assert.deepEqual(detectarEmisor(null), { ok: false, motivo: "sin-texto" });
});

test("ROJO — la salida NO contiene fragmentos del documento (leak-safe)", () => {
  // Si la función devolviera contexto "para depurar", ese contexto podría traer un
  // monto o un número de cuenta. Lo que entra no sale.
  const texto = "BANCO SANTANDER MEXICO saldo 12345.67 cuenta 4152313312341234";
  const salida = JSON.stringify(detectarEmisor(texto));
  assert.ok(!salida.includes("12345"), "ningún monto");
  assert.ok(!salida.includes("4152"), "ningún número de cuenta");
  assert.equal(JSON.parse(salida).emisor, "santander");
});

test("todos los marcadores configurados son minúsculas sin sorpresas", () => {
  for (const [emisor, cfg] of Object.entries(MARCADORES)) {
    assert.ok(cfg.incluye.length > 0, `${emisor} sin marcadores`);
    for (const m of cfg.incluye) assert.equal(m, m.toLowerCase(), `${emisor}: '${m}' debe ir en minúsculas`);
  }
});

// ── nombreLibre ────────────────────────────────────────────────────────────────

test("ROJO — un nombre repetido NO se sobrescribe: se sufija", () => {
  // Dos bancos nombran su descarga igual ("estado.pdf"). Pisar uno sería perder un mes
  // entero de evidencia sin que nadie se entere.
  assert.equal(nombreLibre("estado.pdf", []), "estado.pdf");
  assert.equal(nombreLibre("estado.pdf", ["estado.pdf"]), "estado (2).pdf");
  assert.equal(nombreLibre("estado.pdf", ["estado.pdf", "estado (2).pdf"]), "estado (3).pdf");
});

test("nombreLibre respeta archivos sin extensión y con puntos", () => {
  assert.equal(nombreLibre("estado", ["estado"]), "estado (2)");
  assert.equal(nombreLibre("2026.07.19.pdf", ["2026.07.19.pdf"]), "2026.07.19 (2).pdf");
});

// ── resumir ────────────────────────────────────────────────────────────────────

test("resumir cuenta por emisor y marca cuáles ya se pueden validar", () => {
  // Validar necesita ≥2 documentos del mismo emisor. El resumen tiene que decir cuáles
  // llegaron a ese umbral, si no el titular tiene que contarlos a mano.
  const r = resumir([
    { ok: true, emisor: "santander", archivo: "a.pdf" },
    { ok: true, emisor: "santander", archivo: "b.pdf" },
    { ok: true, emisor: "bbva", archivo: "c.pdf" },
    { ok: false, motivo: "sin-marcador", archivo: "d.pdf" },
  ]);
  assert.equal(r.total, 4);
  assert.equal(r.clasificados, 3);
  assert.deepEqual(r.por_emisor, { santander: 2, bbva: 1 });
  assert.deepEqual(r.listos_para_validar, ["santander"], "bbva tiene 1 solo: todavía no");
  assert.deepEqual(r.pendientes, [{ archivo: "d.pdf", motivo: "sin-marcador", candidatos: undefined }]);
});

test("resumir de una bandeja vacía no revienta", () => {
  const r = resumir([]);
  assert.equal(r.total, 0);
  assert.deepEqual(r.listos_para_validar, []);
});

// ── detectarPorNombre — el respaldo cuando el PDF no tiene capa de texto ───────

test("ROJO — los estados de Santander son IMÁGENES: sin el nombre no se clasifican", () => {
  // Medido 2026-08-09 sobre documentos reales: Santander ~270 imágenes y ~30 operadores
  // de texto por estado; Amex 913 operadores. pdftotext devuelve vacío para Santander.
  // Sin esta segunda fuente, 35 de 43 estados se quedaban en la bandeja.
  const r = detectarPorNombre("ESTADO DE CUENTA-SANTANDER LIKEU-JULIO2026-070826.pdf");
  assert.equal(r.ok, true);
  assert.equal(r.emisor, "santander");
  assert.equal(r.tarjeta, "likeu");
  assert.equal(r.tipo, "tarjeta");
});

test("el nombre distingue las tres tarjetas Santander entre sí", () => {
  assert.equal(detectarPorNombre("ESTADO DE CUENTA-FIESTA REWARDS ORO-ENERO2026.pdf").tarjeta, "Fiesta Rewards");
  assert.equal(detectarPorNombre("ESTADO DE CUENTA-UNIQUE REWARDS PLATINUM-ABRIL2026.pdf").tarjeta, "Unique Rewards");
  assert.equal(detectarPorNombre("ESTADO DE CUENTA-SANTANDER LIKEU-MAYO2026.pdf").tarjeta, "likeu");
});

test("ROJO — una CUENTA no es una TARJETA y se marca distinto", () => {
  // Una cuenta corriente no tiene tasa de tarjeta ni fecha de corte. Archivarla con las
  // tarjetas haría que `perfiles --validar` corra reglas contra un documento que nunca
  // las tuvo, y contaría como falla del perfil algo que no es culpa del perfil.
  for (const n of ["ESTADO DE CUENTA-CUENTA CORRIENTE-JUNIO2026.pdf",
                   "ESTADO DE CUENTA-CAPTACION TRADICIONAL-MAYO2026.pdf"]) {
    const r = detectarPorNombre(n);
    assert.equal(r.tipo, "cuenta", n);
    assert.equal(r.tarjeta, null);
    assert.equal(r.emisor, "santander");
  }
});

test("un nombre sin patrón conocido no inventa nada", () => {
  assert.equal(detectarPorNombre("2026-07-19.pdf").ok, false);
  assert.equal(detectarPorNombre("").ok, false);
});

// ── clasificar — texto manda, nombre respalda ─────────────────────────────────

test("el CONTENIDO manda sobre el nombre, y el nombre aporta tarjeta y tipo", () => {
  const r = clasificar({
    nombre: "ESTADO DE CUENTA-SANTANDER LIKEU-JULIO2026.pdf",
    texto: "BANCO SANTANDER MEXICO S.A.",
  });
  assert.equal(r.ok, true);
  assert.equal(r.emisor, "santander");
  assert.equal(r.tarjeta, "likeu", "el texto no sabe la tarjeta; el nombre sí");
  assert.equal(r.fuente, "texto+nombre");
});

test("ROJO — si el texto y el nombre se CONTRADICEN, se rinde", () => {
  // Un archivo renombrado a mano, o descargado en la carpeta equivocada. Adivinar acá
  // archiva mal y envenena la validación de dos perfiles a la vez.
  const r = clasificar({
    nombre: "ESTADO DE CUENTA-SANTANDER LIKEU-JULIO2026.pdf",
    texto: "BBVA México, S.A. Institución de Banca Múltiple",
  });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "contradiccion");
  assert.deepEqual(r.candidatos, ["bbva", "santander"]);
});

test("sin texto (PDF de imagen) cae al nombre; sin ninguno de los dos, se rinde", () => {
  const soloNombre = clasificar({ nombre: "ESTADO DE CUENTA-FIESTA REWARDS ORO-ENERO2026.pdf", texto: "" });
  assert.equal(soloNombre.ok, true);
  assert.equal(soloNombre.fuente, "nombre");

  const nada = clasificar({ nombre: "documento.pdf", texto: "" });
  assert.equal(nada.ok, false);
  assert.equal(nada.motivo, "sin-texto-ni-patron");
});

test("sólo texto (Amex, que sí tiene capa de texto) alcanza cuando su identidad tiene carpeta", () => {
  const r = clasificar({ nombre: "estado.pdf", texto: textoAmex(AMEX_PRINCIPAL), referenciasAmex: REFERENCIAS_AMEX });
  assert.equal(r.ok, true);
  assert.equal(r.emisor, "amex");
  assert.equal(r.fuente, "texto+archivo");
  assert.equal(r.tipo, "tarjeta");
});

test("ROJO — la identidad del documento separa las dos tarjetas Amex y nunca sale en el resultado", () => {
  const principal = clasificar({ nombre: "estado-a.pdf", texto: textoAmex(AMEX_PRINCIPAL), referenciasAmex: REFERENCIAS_AMEX });
  const segunda = clasificar({ nombre: "estado-b.pdf", texto: textoAmex(AMEX_SEGUNDA), referenciasAmex: REFERENCIAS_AMEX });
  assert.equal(rutaDeArchivo(principal), "amex");
  assert.equal(rutaDeArchivo(segunda), "amex/Amex2");
  assert.ok(!JSON.stringify([principal, segunda]).includes(AMEX_PRINCIPAL));
  assert.ok(!JSON.stringify([principal, segunda]).includes(AMEX_SEGUNDA));
});

test("la identidad se extrae sólo junto a su etiqueta, no desde cualquier cifra con esa forma", () => {
  assert.deepEqual(identidadesAmex(`referencia ${AMEX_PRINCIPAL}`), []);
  assert.deepEqual(identidadesAmex(textoAmex(AMEX_SEGUNDA)), [AMEX_SEGUNDA]);
});

test("FAIL-CLOSED — Amex sin identidad, nueva, múltiple o archivada en dos carpetas se rechaza nombrado", () => {
  assert.equal(detectarTarjetaAmex("sin identidad", REFERENCIAS_AMEX).motivo, "amex-sin-identidad-tarjeta");
  assert.equal(detectarTarjetaAmex(textoAmex(AMEX_NUEVA), REFERENCIAS_AMEX).motivo, "amex-identidad-desconocida");
  assert.equal(
    detectarTarjetaAmex(`${textoAmex(AMEX_PRINCIPAL)}\nNúmero de Cuenta: ${AMEX_SEGUNDA}`, REFERENCIAS_AMEX).motivo,
    "amex-identidad-ambigua",
  );
  const conflicto = indiceDeReferenciasAmex([
    { tarjeta: null, texto: textoAmex(AMEX_PRINCIPAL) },
    { tarjeta: "Amex2", texto: textoAmex(AMEX_PRINCIPAL) },
  ]);
  assert.equal(detectarTarjetaAmex(textoAmex(AMEX_PRINCIPAL), conflicto).motivo, "amex-identidad-en-dos-carpetas");
  assert.equal(clasificar({ nombre: "estado.pdf", texto: "AMERICAN EXPRESS COMPANY MEXICO" }).motivo, "amex-sin-identidad-tarjeta");
});

test("todo patrón de archivo declara emisor y tipo válidos", () => {
  for (const p of PATRONES_ARCHIVO) {
    assert.ok(p.emisor, "sin emisor");
    assert.ok(["tarjeta", "cuenta"].includes(p.tipo), `tipo inválido: ${p.tipo}`);
    assert.ok(p.re instanceof RegExp);
  }
});

// ── rutaDeArchivo — el discriminador de cuenta SOBREVIVE al archivado ──────────
//
// El defecto que estos tests fijan: a una TARJETA se le conservaba su discriminador en la
// ruta y a una CUENTA se le TIRABA, así que las dos cuentas de débito de un mismo emisor
// caían en la MISMA carpeta. Cada mes quedaba con dos archivos para el par (carpeta, mes) y
// el plan de carga —que con razón no elige cuál— detenía los 14. Fixtures SINTÉTICAS: la
// forma de un nombre, ni un documento real, ni una cifra.

test("ROJO — una CUENTA conserva su discriminador en la ruta (el bug: se tiraba)", () => {
  const captacion = clasificar({ nombre: "ESTADO DE CUENTA-CAPTACION TRADICIONAL-MAYO2026.pdf", texto: "" });
  const corriente = clasificar({ nombre: "ESTADO DE CUENTA-CUENTA CORRIENTE-MAYO2026.pdf", texto: "" });
  const a = rutaDeArchivo(captacion);
  const b = rutaDeArchivo(corriente);
  assert.notEqual(a, b, "si colapsan, las dos cuentas vuelven a compartir carpeta y a empatar cada mes");
  assert.ok(a.startsWith("_cuentas/santander/"), a);
  assert.ok(b.startsWith("_cuentas/santander/"), b);
});

test("ROJO — el discriminador sobrevive TAMBIÉN cuando el PDF sí tiene capa de texto", () => {
  // La rama `texto+nombre` de `clasificar` se comía `cuenta`: con capa de texto el
  // documento perdía su discriminador y volvía a la carpeta compartida. Un defecto que
  // aparecería el día que el banco empiece a mandar PDFs legibles, no antes.
  const r = clasificar({
    nombre: "ESTADO DE CUENTA-CAPTACION TRADICIONAL-MAYO2026.pdf",
    texto: "BANCO SANTANDER MEXICO S.A.",
  });
  assert.equal(r.fuente, "texto+nombre");
  assert.equal(r.cuenta, "captacion");
  assert.equal(rutaDeArchivo(r), "_cuentas/santander/captacion");
});

test("una TARJETA se archiva como siempre: eso no se tocó", () => {
  const r = clasificar({ nombre: "ESTADO DE CUENTA-SANTANDER LIKEU-JULIO2026.pdf", texto: "" });
  assert.equal(rutaDeArchivo(r), "santander/likeu");
});

test("FAIL-CLOSED — sin discriminador la cuenta va a la carpeta del emisor, como hoy", () => {
  assert.equal(rutaDeArchivo({ tipo: "cuenta", emisor: "santander", cuenta: null }), "_cuentas/santander");
  assert.equal(rutaDeArchivo({ tipo: "tarjeta", emisor: "bbva", tarjeta: null }), "bbva");
  assert.equal(rutaDeArchivo({ tipo: "tarjeta", emisor: "amex", tarjeta: "" }), "amex");
});

test("la ruta que emite CABE en la terminal del capitán (su último segmento es el alias)", () => {
  // El alias que se teclea es el ÚLTIMO segmento de la carpeta, y la línea del plan tiene
  // que entrar en LIMITE_COLUMNAS. Un nombre de carpeta largo aborta el plan entero — le
  // pasó a `cuenta-corriente`, que da 45 columnas. Éste es el guard, en el lado del nombre.
  for (const p of PATRONES_ARCHIVO.filter((x) => x.cuenta)) {
    const ruta = rutaDeArchivo({ tipo: "cuenta", emisor: p.emisor, cuenta: p.cuenta });
    const linea = comandoDeCarga({ alias: ruta.split("/").pop(), periodo: "2026-01", via: VIA_OCR });
    assert.deepEqual(lineasQueExceden([linea]), [],
      `'${p.cuenta}' no cabe: ${linea.length} col > ${LIMITE_COLUMNAS} ⇒ el plan abortaría por el nombre de una carpeta`);
  }
});

// ── separacionDeCuenta — el viaje de UNA vez, y sobre todo lo que NO hace ──────

test("separa lo que quedó amontonado en `_cuentas/<emisor>/`, por NOMBRE (cero PDFs abiertos)", () => {
  const a = separacionDeCuenta({ carpeta: "_cuentas/santander", archivo: "ESTADO-CAPTACION TRADICIONAL-MAYO2026.pdf" });
  const b = separacionDeCuenta({ carpeta: "_cuentas/santander", archivo: "ESTADO-CUENTA CORRIENTE-MAYO2026.pdf" });
  assert.equal(a.separa, true);
  assert.equal(b.separa, true);
  assert.notEqual(a.destino, b.destino, "el punto entero es que dejen de compartir carpeta");
});

test("ROJO — NO es un re-acomodo del árbol: una tarjeta archivada a mano NO se toca", () => {
  // Las carpetas de tarjeta son referencias del clasificador Amex. Este viaje sólo separa
  // cuentas bajo `_cuentas/`: nunca reinterpreta ni mueve la evidencia que lo alimenta.
  for (const carpeta of ["amex", "amex/Amex2", "bbva", "santander/likeu", "_cuentas"]) {
    assert.equal(separacionDeCuenta({ carpeta, archivo: "2026-01.pdf" }).separa, false, carpeta);
  }
});

test("ROJO — nunca cruza emisores, nunca vuelve a bajar, y lo que no nombra no se mueve", () => {
  // otro-emisor: el nombre dice una cuenta de otro banco ⇒ es un archivo mal puesto, no una
  // cuenta por separar. fuera-de-alcance: ya está en su carpeta, no se re-baja.
  assert.equal(separacionDeCuenta({ carpeta: "_cuentas/bbva", archivo: "ESTADO-CAPTACION-MAYO.pdf" }).motivo, "otro-emisor");
  assert.equal(separacionDeCuenta({ carpeta: "_cuentas/santander/captacion", archivo: "ESTADO-CAPTACION-MAYO.pdf" }).motivo, "fuera-de-alcance");
  assert.equal(separacionDeCuenta({ carpeta: "_cuentas/santander", archivo: "2026-01.pdf" }).motivo, "sin-discriminador");
  assert.equal(separacionDeCuenta({ carpeta: "_cuentas/santander", archivo: "ESTADO-CAPTACION Y CUENTA CORRIENTE.pdf" }).motivo, "ambiguo");
  assert.equal(separacionDeCuenta().separa, false);
});

test("lo que separa aterriza EXACTAMENTE donde `rutaDeArchivo` archivaría hoy", () => {
  // Dos caminos hacia la misma carpeta (lo nuevo, por la bandeja; lo viejo, por `separar`).
  // Si se desalinean, el viaje de una vez deja los documentos al lado de su destino real.
  const nombre = "ESTADO DE CUENTA-CAPTACION TRADICIONAL-MAYO2026.pdf";
  assert.equal(
    separacionDeCuenta({ carpeta: "_cuentas/santander", archivo: nombre }).destino,
    rutaDeArchivo(clasificar({ nombre, texto: "" })),
  );
});
