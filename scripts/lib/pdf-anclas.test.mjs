// Tests de pdf-anclas — aprender ancla+relación a partir de un señalamiento.
// Fixtures 100% SINTÉTICOS: XHTML inventado, cero PDFs, cero datos reales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePaginas } from "./pdf-estado.mjs";
import {
  tipoDeToken, parseFecha, normalizarAncla, anclaEsSegura,
  candidatos, derivarRegla, resolverRegla, valorParaModelo,
  upsertRegla, RE_EMISOR, anioDeFecha, sinAniosDeFecha, RANGO_ANIO_PLAUSIBLE,
} from "./pdf-anclas.mjs";

// Constructor de XHTML sintético con jitter sub-punto (como el que emite pdftotext).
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

test("tipoDeToken distingue porcentaje, fecha e importe", () => {
  assert.equal(tipoDeToken("53.97%"), "PORCENTAJE");
  assert.equal(tipoDeToken("15/JUL/2026"), "FECHA");
  assert.equal(tipoDeToken("15/07/2026"), "FECHA");
  assert.equal(tipoDeToken("1,234.56"), "IMPORTE");
  assert.equal(tipoDeToken("HOLA"), null);
});

test("parseFecha entiende mes numérico y textual, y el año de 2 dígitos", () => {
  assert.deepEqual(parseFecha("15/07/2026"), { dia: 15, mes: 7, anio: 2026 });
  assert.deepEqual(parseFecha("15/JUL/26"), { dia: 15, mes: 7, anio: 2026 });
  assert.deepEqual(parseFecha("01-ene-2026"), { dia: 1, mes: 1, anio: 2026 });
  assert.equal(parseFecha("32/07/2026"), null, "día imposible");
  assert.equal(parseFecha("15/XYZ/2026"), null, "mes desconocido");
});

test("normalizarAncla deja texto estable: sin acentos, sin dígitos, sin símbolos", () => {
  assert.equal(normalizarAncla("Tasa de Interés Anual Ordinaria: 53.97%"), "tasa de interes anual ordinaria");
  assert.equal(normalizarAncla("  CAT   (promedio)  76.8%  "), "cat promedio");
});

test("LEAK-SAFE — un ancla con corrida de dígitos se RECHAZA", () => {
  // El ancla va a `perfiles.json`, que SÍ se trackea. Fail-closed ante cualquier duda.
  assert.equal(anclaEsSegura("tasa de interes anual").ok, true);
  assert.equal(anclaEsSegura("cuenta terminacion 1234").ok, false);
  assert.deepEqual(anclaEsSegura("abc 12345").motivos.includes("corrida-de-digitos"), true);
  assert.equal(anclaEsSegura("as").ok, false, "demasiado corta para identificar una fila");
});

const XHTML = doc([
  ["Tasa", "de", "interés", "anual", "ordinaria", "53.97%"],
  ["CAT", "promedio", "informativo", "76.80%"],
  ["Fecha", "de", "corte", "15/JUL/2026"],
  ["Fecha", "límite", "de", "pago", "04/AGO/2026"],
  ["Saldo", "al", "corte", "1,234.56"],
]);
const PGS = parsePaginas(XHTML);

test("candidatos lista sólo los del tipo pedido, con su fila como contexto", () => {
  const pct = candidatos(PGS, "PORCENTAJE");
  assert.equal(pct.length, 2);
  assert.deepEqual(pct.map((c) => c.valor), ["53.97%", "76.80%"]);
  assert.ok(pct[0].contexto.includes("ordinaria"));
  const fechas = candidatos(PGS, "FECHA");
  assert.equal(fechas.length, 2);
  assert.equal(candidatos(PGS, "IMPORTE").length, 1, "el saldo, y NINGÚN porcentaje");
});

test("EL PUNTO — la regla aprendida es ancla+relación, NO una coordenada", () => {
  const pct = candidatos(PGS, "PORCENTAJE");
  const d = derivarRegla("tasa", pct[0]);
  assert.equal(d.ok, true);
  assert.equal(d.regla.ancla, "tasa de interes anual ordinaria");
  assert.equal(d.regla.tipo, "PORCENTAJE");
  assert.ok(!("x" in d.regla) && !("y" in d.regla), "ninguna coordenada en la regla");
});

test("la regla se re-resuelve sobre el MISMO documento y cae en el mismo valor", () => {
  const pct = candidatos(PGS, "PORCENTAJE");
  const d = derivarRegla("tasa", pct[0]);
  const r = resolverRegla(PGS, d.regla);
  assert.equal(r.ok, true);
  assert.equal(r.valor, "53.97%");
});

test("LA PRUEBA QUE IMPORTA — la regla sobrevive a que el banco mueva la tabla", () => {
  // Mismo contenido, distinta maqueta: filas reordenadas y desplazadas. Una regla basada
  // en coordenadas fallaría acá; una basada en ancla, no.
  const otroMes = parsePaginas(doc([
    ["Estado", "de", "cuenta", "del", "periodo"],
    ["Saldo", "al", "corte", "9,876.54"],
    ["CAT", "promedio", "informativo", "80.10%"],
    ["Tasa", "de", "interés", "anual", "ordinaria", "58.40%"],
  ]));
  const d = derivarRegla("tasa", candidatos(PGS, "PORCENTAJE")[0]);
  const r = resolverRegla(otroMes, d.regla);
  assert.equal(r.ok, true);
  assert.equal(r.valor, "58.40%", "encontró la tasa NUEVA, no la vieja ni el CAT");
});

test("ROJO — un ancla que aparece dos veces se declara AMBIGUA, no se elige al azar", () => {
  const dup = parsePaginas(doc([
    ["Tasa", "de", "interés", "anual", "ordinaria", "53.97%"],
    ["Tasa", "de", "interés", "anual", "ordinaria", "61.00%"],
  ]));
  const d = derivarRegla("tasa", candidatos(dup, "PORCENTAJE")[0]);
  const r = resolverRegla(dup, d.regla);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ancla-ambigua");
  assert.equal(r.n, 2);
});

test("ROJO — un ancla que no aparece se declara no encontrada", () => {
  const r = resolverRegla(PGS, { campo: "tasa", ancla: "vocabulario de otro banco", relacion: "misma-fila-derecha", tipo: "PORCENTAJE" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ancla-no-encontrada");
});

test("derivarRegla RECHAZA señalar una fila con un identificador", () => {
  const conCuenta = parsePaginas(doc([["Cuenta", "terminacion", "1234", "tasa", "53.97%"]]));
  const d = derivarRegla("tasa", candidatos(conCuenta, "PORCENTAJE")[0]);
  assert.equal(d.ok, false);
  assert.ok(d.motivos.includes("corrida-de-digitos"));
});

test("valorParaModelo convierte al número que espera el modelo", () => {
  assert.equal(valorParaModelo("tasa", "53.97%"), 53.97);
  assert.equal(valorParaModelo("corte", "15/JUL/2026"), 15, "del día, no de la fecha completa");
  assert.equal(valorParaModelo("pago", "04/AGO/2026"), 4);
  assert.equal(valorParaModelo("tasa", "no-es-un-valor"), null);
});

test("REGRESIÓN — un ancla larga NO matchea las filas vecinas con etiqueta corta", () => {
  // Caso real: el estado repite el mismo % en varias filas; sólo una trae la etiqueta
  // completa. Con contención bidireccional, señalar la fila buena se declaraba ambiguo
  // porque el ancla larga "contenía" las cortas de las vecinas.
  const pgs = parsePaginas(doc([
    ["Tasa", "de", "Interés", "Anual", "Por", "Crédito", "54.40%"],
    ["Por", "Crédito", "54.40%"],
    ["Por", "Crédito", "54.40%"],
  ]));
  const cands = candidatos(pgs, "PORCENTAJE");
  assert.equal(cands.length, 3);
  const d = derivarRegla("tasa", cands[0]);            // la fila con etiqueta completa
  assert.equal(d.ok, true);
  const r = resolverRegla(pgs, d.regla);
  assert.equal(r.ok, true, "debe resolver, no declararse ambigua");
  assert.equal(r.valor, "54.40%");
});

test("y una etiqueta corta SÍ sigue siendo ambigua si de verdad se repite", () => {
  const pgs = parsePaginas(doc([["Por", "Crédito", "54.40%"], ["Por", "Crédito", "61.00%"]]));
  const d = derivarRegla("tasa", candidatos(pgs, "PORCENTAJE")[0]);
  const r = resolverRegla(pgs, d.regla);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ancla-ambigua");
});

// ── upsertRegla — el bug del emisor por default ────────────────────────────────

const R = (campo, ancla) => ({ campo, ancla, relacion: "misma-fila-derecha", tipo: "PORCENTAJE" });

test("ROJO — dos emisores NO comparten bolsa: la regla del segundo no pisa la del primero", () => {
  // El bug: `args.emisor || "sin-emisor"` mandaba todo a la misma bolsa y el filter
  // por campo borraba la regla del emisor anterior. Señalabas Santander, después BBVA,
  // y el mes siguiente se leía el estado de Santander con el ancla de BBVA.
  let p = { version: 1, emisores: {} };
  p = upsertRegla(p, "santander", R("tasa", "tasa de interes anual ordinaria")).perfiles;
  const r = upsertRegla(p, "bbva", R("tasa", "tasa anual ordinaria"));
  assert.equal(r.ok, true);
  assert.equal(r.perfiles.emisores.santander.reglas.length, 1, "santander conserva su regla");
  assert.equal(r.perfiles.emisores.santander.reglas[0].ancla, "tasa de interes anual ordinaria");
  assert.equal(r.perfiles.emisores.bbva.reglas[0].ancla, "tasa anual ordinaria");
  assert.deepEqual(r.otros_emisores_con_el_campo, ["santander"]);
});

test("un emisor inválido se RECHAZA en vez de crear una bolsa basura", () => {
  for (const malo of [undefined, null, "", "sin emisor", "Santander", "santander!", "ácme"]) {
    assert.equal(upsertRegla({}, malo, R("tasa", "x")).ok, false, `debería rechazar: ${String(malo)}`);
  }
  assert.equal(upsertRegla({}, "santander", R("tasa", "x")).ok, true);
  assert.equal(upsertRegla({}, "bbva-mx", R("tasa", "x")).ok, true);
});

test("reemplazar la regla de un campo se REPORTA, no pasa callado", () => {
  // Reemplazar está bien: así se corrige un ancla mal elegida. Callarlo, no.
  let p = upsertRegla({}, "santander", R("tasa", "ancla vieja")).perfiles;
  const r = upsertRegla(p, "santander", R("tasa", "ancla nueva"));
  assert.equal(r.reemplazada.ancla, "ancla vieja");
  assert.equal(r.perfiles.emisores.santander.reglas.length, 1, "no se duplica el campo");
  assert.equal(r.perfiles.emisores.santander.reglas[0].ancla, "ancla nueva");
});

test("campos distintos del MISMO emisor conviven", () => {
  let p = upsertRegla({}, "santander", R("tasa", "a")).perfiles;
  p = upsertRegla(p, "santander", R("corte", "b")).perfiles;
  const campos = p.emisores.santander.reglas.map((x) => x.campo).sort();
  assert.deepEqual(campos, ["corte", "tasa"]);
});

test("upsertRegla es PURA: no muta el perfil que recibe", () => {
  const original = { version: 1, emisores: { santander: { reglas: [R("tasa", "a")] } } };
  const copia = JSON.parse(JSON.stringify(original));
  upsertRegla(original, "santander", R("tasa", "b"));
  assert.deepEqual(original, copia, "el input quedó intacto");
});

test("RE_EMISOR documenta el formato que el CLI debe exigir", () => {
  assert.ok(RE_EMISOR.test("hsbc"));
  assert.ok(!RE_EMISOR.test("sin-emisor".toUpperCase()));
});

// ─── SPEC-F1§A2 — el SALDO de una cuenta corriente entra por el mismo carril de anclas ───

test("§A2 — valorParaModelo convierte un IMPORTE a PESOS (lo que consume `set-cuenta --saldo <MXN>`)", () => {
  // Cifras SINTÉTICAS e inventadas: este archivo jamás toca un estado real.
  assert.equal(valorParaModelo("saldo", "$1,234.56"), 1234.56);
  assert.equal(valorParaModelo("saldo", "890.00"), 890);
  // UN IMPORTE LLEVA SUS DOS DECIMALES, siempre: `RE_IMPORTE` (pdf-estado) los EXIGE, y no se
  // aflojó para esto. Esa regex es la que decide qué fila es un movimiento en TODOS los
  // perfiles: aflojarla acá para ganar un caso cambiaría la captura de amex y bbva de rebote.
  // "$7,000" es TXT, no un importe ⇒ no se convierte, y así se queda.
  assert.equal(valorParaModelo("saldo", "$7,000"), null);
  // El redondeo pasa por el entero de centavos, no por un float intermedio.
  assert.equal(valorParaModelo("saldo", "0.10"), 0.1);
  // Un sobregiro es legítimo en una cuenta corriente: el signo NO se aplana con abs().
  assert.equal(valorParaModelo("saldo", "-25.50"), -25.5);
  // Lo que no es un importe sigue sin convertirse.
  assert.equal(valorParaModelo("saldo", "no-es-un-importe"), null);
});

test("§A2 — los campos viejos NO cambiaron de tipo al agregar IMPORTE", () => {
  assert.equal(valorParaModelo("tasa", "36.5%"), 36.5);
  assert.equal(valorParaModelo("corte", "19/03/2026"), 19);
});

// ─── §señalar-A4 — UN AÑO NO ES UN FOLIO, y la prueba es que el folio siga bloqueado ───
//
// Todo lo de acá abajo existe para que nadie «arregle» este guard bajándole el umbral, y para
// que el arreglo que SÍ se hizo no pueda degenerar en eso sin ponerse rojo. Cifras 100%
// inventadas: este archivo no toca un documento real.

test("anioDeFecha DEMUESTRA que es un año: fecha entera, día y mes reales, valor de calendario", () => {
  assert.equal(anioDeFecha("15/JUL/2026"), "2026");
  assert.equal(anioDeFecha("15/07/2026"), "2026");
  assert.equal(anioDeFecha("01-ene-1999"), "1999");
  // Forma de fecha, contenido de folio: NO es un año.
  assert.equal(anioDeFecha("15/13/2026"), null, "mes 13 — no es una fecha");
  assert.equal(anioDeFecha("32/01/2026"), null, "día 32 — no es una fecha");
  assert.equal(anioDeFecha("15/XYZ/2026"), null, "mes desconocido");
  assert.equal(anioDeFecha("15/07/8347"), null, "fuera del calendario: es un folio con forma de fecha");
  // Ni un año suelto ni una corrida pelada: sin la fecha entera no hay nada que demostrar.
  assert.equal(anioDeFecha("2026"), null);
  assert.equal(anioDeFecha("12345678"), null);
  // Un token con basura pegada NO es FECHA para el lector, así que tampoco acá.
  assert.equal(anioDeFecha("15/JUL/2026,"), null);
  assert.equal(tipoDeToken("15/JUL/2026,"), null, "la MISMA definición de fecha en las dos preguntas");
  // Un año de 2 dígitos no es una corrida de 4: no hay nada que eximir.
  assert.equal(anioDeFecha("15/JUL/26"), null);
  assert.equal(anclaEsSegura("fecha de corte 15/JUL/26").ok, true, "y la fila entra igual");
});

test("el rango de años NO está calibrado contra los documentos de hoy", () => {
  // Si alguna vez hay que mover estos bordes, que sea una decisión visible y no el efecto de
  // haber elegido el año en curso como referencia. 2026 está lejos de los dos.
  assert.deepEqual(RANGO_ANIO_PLAUSIBLE, [1900, 2199]);
  assert.equal(anioDeFecha("01/01/1900"), "1900");
  assert.equal(anioDeFecha("01/01/2199"), "2199");
  assert.equal(anioDeFecha("01/01/1899"), null);
  assert.equal(anioDeFecha("01/01/2200"), null);
});

test("sinAniosDeFecha borra POR TOKEN — no puede pegar dos corridas vecinas", () => {
  assert.equal(sinAniosDeFecha("fecha de corte 15/JUL/2026"), "fecha de corte 15/JUL/");
  assert.equal(sinAniosDeFecha("15/07/2026 10/08/2026"), "15/07/ 10/08/");
  // Lo que no es una fecha vuelve INTACTO, y el espacio que separa dos tokens se conserva:
  // un `join("")` que se comiera los blancos convertiría `123 456` en `123456`.
  assert.equal(sinAniosDeFecha("folio 1234 5678"), "folio 1234 5678");
  assert.equal(sinAniosDeFecha(""), "");
  assert.equal(sinAniosDeFecha(null), "");
});

test("EL TEST QUE IMPORTA — un FOLIO en la misma fila que una FECHA sigue RECHAZADO", () => {
  // Éste es el que se pone rojo si alguien vuelve a confundir un folio con un año, por
  // cualquiera de los dos caminos que llevan ahí:
  //   · subir el umbral (`\d{5,}`), que deja pasar todo folio de 4 dígitos;
  //   · borrar los años con un `replace(/\d{4}/g, "")` global, que le come cuatro dígitos a
  //     CUALQUIER corrida y deja `12345678` en nada.
  // Se prueban las longitudes que SÓLO ataja este guard (4-9 dígitos): de 10 en adelante lo
  // atraparía además el recognizer `account`, y entonces el test pasaría por otro motivo.
  for (const folio of ["1234", "12345", "123456", "1234567", "12345678", "123456789"]) {
    const conFecha = anclaEsSegura(`referencia ${folio} fecha de corte 15/JUL/2026`);
    assert.equal(conFecha.ok, false, `un folio de ${folio.length} dígitos junto a una fecha`);
    assert.ok(conFecha.motivos.includes("corrida-de-digitos"), `y el motivo lo NOMBRA (${folio.length} dígitos)`);
    // Y sin la fecha al lado, igual: la fecha no es lo que lo salvaba ni lo que lo condena.
    assert.equal(anclaEsSegura(`referencia ${folio}`).ok, false);
  }
});

test("un AÑO suelto, sin su fecha, sigue siendo una corrida de dígitos", () => {
  // No se exime «cualquier cosa que parezca un año»: se exime el año DE UNA FECHA. Un `2026`
  // suelto en una fila puede ser un año, un folio o una cifra sin decimales, y desde el texto
  // no se puede saber cuál — el mismo criterio que `ambiguedad-categoria.mjs`: se frena.
  const d = anclaEsSegura("ejercicio fiscal 2026");
  assert.equal(d.ok, false);
  assert.ok(d.motivos.includes("corrida-de-digitos"));
  assert.equal(anclaEsSegura("cuenta terminacion 1234").ok, false, "el caso de siempre, intacto");
});

test("LOS RECOGNIZERS VEN EL TEXTO ORIGINAL — la excisión no les quita nada", () => {
  // La excisión es SÓLO para la pregunta de la corrida de dígitos. Si se le pasara el texto
  // recortado al gate, la excisión se volvería una vía para partir un identificador en
  // pedazos que ya no matchean.
  //
  // Los tokens se CONSTRUYEN en runtime por concatenación (la regla de
  // `finance-recognizers.test.mjs`): un run sensible como literal contiguo haría que este
  // archivo trackeado auto-disparara el gate cuando el gate se escanea a sí mismo. La salida
  // es `isPlaceholder` o la concatenación, **jamás aflojar el recognizer** (AGENTS.md).
  const synthAccount = "58" + "01" + "2345" + "678";            // 11 dígitos, sin run ≥6
  const synthClabe = "146" + "18" + "0127" + "8901" + "23456";  // 18 dígitos
  const conCuenta = anclaEsSegura(`fecha de corte 15/JUL/2026 cuenta ${synthAccount}`);
  assert.equal(conCuenta.ok, false);
  assert.ok(conCuenta.motivos.includes("account"), "el recognizer sigue firmando por su nombre");
  const conClabe = anclaEsSegura(`fecha de corte 15/JUL/2026 clabe ${synthClabe}`);
  assert.ok(conClabe.motivos.includes("clabe"));
});

test("SINTAXIS — `anclaEsSegura` le pasa a `scanLine` el ancla CRUDA, no la excisada", () => {
  // Un test de comportamiento no puede cazar este sabotaje: hoy ninguna fecha contiene los
  // 10+ dígitos contiguos que un recognizer necesita, así que recortar antes de `scanLine`
  // daría exactamente el mismo resultado sobre todo el material actual — y se caería el día
  // en que un emisor imprima una fecha de otra forma. Se asierta sobre el código.
  const src = readFileSync(new URL("./pdf-anclas.mjs", import.meta.url), "utf8");
  assert.ok(/const cats = scanLine\(a\);/.test(src), "scanLine se llama con el ancla original");
  assert.ok(!/scanLine\(\s*sinAniosDeFecha/.test(src), "y NUNCA con el texto sin años");
});

// ─── §señalar-A4 — TRES FECHAS EN EL MISMO DOCUMENTO: anclar la CORRECTA ───
//
// amex imprime fecha de corte, fecha de PRÓXIMO corte y fecha límite de pago. Desbloquear el
// anclaje no alcanza: un ancla que acierte el token y se lleve la fecha equivocada entra al
// ledger con cara de buena, que es PEOR que no anclar. Esto fija que cada campo se ancla a SU
// fecha, y que cuando no se puede distinguir, no se elige.

const TRES_FECHAS = parsePaginas(doc([
  ["Fecha", "de", "corte", "19/JUL/2026"],
  ["Fecha", "de", "próximo", "corte", "19/AGO/2026"],
  ["Fecha", "límite", "de", "pago", "08/AGO/2026"],
]));

test("§A4 — las tres fechas son ANCLABLES, y cada etiqueta las separa", () => {
  const cands = candidatos(TRES_FECHAS, "FECHA");
  assert.equal(cands.length, 3);
  assert.deepEqual(cands.map((c) => c.ancla), [
    "fecha de corte", "fecha de proximo corte", "fecha limite de pago",
  ]);
  for (const c of cands) assert.equal(anclaEsSegura(c.contexto).ok, true, `anclable: ${c.ancla}`);
});

test("§A4 — `corte` se ancla al CORTE y `pago` al LÍMITE DE PAGO, no al de al lado", () => {
  const cands = candidatos(TRES_FECHAS, "FECHA");
  const corte = derivarRegla("corte", cands[0]);
  assert.equal(corte.regla.ancla, "fecha de corte");
  const rc = resolverRegla(TRES_FECHAS, corte.regla);
  assert.equal(rc.ok, true, "'fecha de corte' NO está contenida en 'fecha de proximo corte'");
  assert.equal(rc.valor, "19/JUL/2026");

  const pago = derivarRegla("pago", cands[2]);
  assert.equal(pago.regla.ancla, "fecha limite de pago");
  const rp = resolverRegla(TRES_FECHAS, pago.regla);
  assert.equal(rp.ok, true);
  assert.equal(rp.valor, "08/AGO/2026", "el límite de pago, no el próximo corte");
  // Y el DÍA que llega al modelo es el de SU fecha: es acá donde una confusión se vuelve dato.
  assert.equal(valorParaModelo("corte", rc.valor), 19);
  assert.equal(valorParaModelo("pago", rp.valor), 8);
});

test("§A4 ROJO — un ancla que no distingue las dos fechas de CORTE se declara AMBIGUA", () => {
  // `corte` solo empareja la fila del corte Y la del próximo corte. Elegir una al azar es
  // exactamente el fallo que importa: el mes que viene lee la otra y nadie se entera.
  const r = resolverRegla(TRES_FECHAS, {
    campo: "corte", ancla: "corte", relacion: "misma-fila-derecha", tipo: "FECHA",
  });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ancla-ambigua");
  assert.equal(r.n, 2);
});

test("§A4 ROJO — dos fechas en UNA fila no se desempatan: el ancla no las distingue", () => {
  // Cuando el banco imprime las dos en el mismo renglón, las dos candidatas comparten la
  // etiqueta y el ancla no puede nombrar a una. `derivarRegla` la acepta (la fila es segura),
  // y es `resolverRegla` —guard 2— el que frena: cae en DOS filas... o peor, en la de al lado.
  const unaFila = parsePaginas(doc([
    ["Fecha", "de", "corte", "19/JUL/2026", "Fecha", "límite", "de", "pago", "08/AGO/2026"],
  ]));
  const cands = candidatos(unaFila, "FECHA");
  assert.equal(cands.length, 2);
  // Las dos candidatas de esa fila arrastran la etiqueta de la otra: ninguna ancla las separa.
  for (const c of cands) {
    assert.ok(c.ancla.includes("fecha de corte") && c.ancla.includes("limite de pago"));
  }
  // Y el guard 2 lo frena: el ancla aprendida NO se re-encuentra, porque al resolver la fila
  // aporta además el MES de la otra fecha. Rechazo nombrado, no una regla a medias.
  const d = derivarRegla("corte", cands[0]);
  assert.equal(d.ok, true, "la fila es segura: lo que falla es que el ancla no identifica");
  const r = resolverRegla(unaFila, d.regla);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "ancla-no-encontrada");
});
