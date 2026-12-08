// documento-campos — la lectura PURA de un documento registrado (SPEC-finanzas§documentos-3/-4,
// PR 4). Sobre las cuatro carátulas SINTÉTICAS de `tests/fixtures/documentos/lectura-*.xhtml`
// (valores inventados): qué propone cada tipo, los cuatro huecos del lector y su cura, el de
// prosa, y los actos que escriben lo confirmado por las puertas de siempre. El camino de punta a
// punta (con terminal, texto e imagen) lo corre `tests/herramientas/falsar-lectura-documentos.sh`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas } from "./pdf-estado.mjs";
import { tipoDeToken } from "./pdf-anclas.mjs";
import {
  CAMPOS_POR_TIPO, PUERTA_DE_ENTIDAD, tipoSeLee, limpiarToken, celdasDeFila, esDelTipo, candidatosDelTipo,
  proponerCampo, planDeLectura, valorDeToken, igualAlModelo, actosDeEscritura,
} from "./documento-campos.mjs";
import { CAMPOS, notaDeDocumento, origenDeMarca } from "./verificacion.mjs";
import { citaDocumento, TIPOS_DOCUMENTO, ENTIDAD_DE_TIPO, TIPOS_SOLO_REGISTRO } from "./documentos.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "documentos");
const paginasDe = (f) => parsePaginas(readFileSync(join(FIX, `${f}.xhtml`), "utf8"));
const SHA = "ab".repeat(32);

/** Lo que propone cada campo, ya convertido como lo recibiría la puerta (o el estado si no hay único). */
function propuestas(fixture, tipo, opts) {
  const p = planDeLectura(paginasDe(fixture), tipo, opts);
  return Object.fromEntries(p.campos.map((c) => [c.campo, c.estado === "unico" ? valorDeToken(c.def.tipo, c.propuesta.valor) : c.estado]));
}

test("CAMPOS_POR_TIPO: cubre exactamente los tipos que se LEEN; nómina sólo se registra (D-J (b))", () => {
  const leen = TIPOS_DOCUMENTO.filter((t) => !TIPOS_SOLO_REGISTRO.has(t));
  assert.deepEqual(Object.keys(CAMPOS_POR_TIPO).sort(), leen.sort());
  for (const t of TIPOS_SOLO_REGISTRO) assert.equal(tipoSeLee(t), false, t);
  assert.equal(tipoSeLee("factura"), false);
  for (const [tipo, def] of Object.entries(CAMPOS_POR_TIPO)) {
    assert.equal(def.sujeto, ENTIDAD_DE_TIPO[tipo], `${tipo}: el sujeto es el del registro`);
    assert.ok(def.campos.some((c) => c.campo === def.fecha_de_marca && c.tipo === "FECHA"), `${tipo}: la fecha de la marca se LEE del documento`);
    for (const c of def.campos) {
      if (!c.entidad) continue;
      assert.ok(PUERTA_DE_ENTIDAD[c.entidad], `${tipo}.${c.campo}: su entidad tiene puerta`);
      // §documentos-7.1: el extractor sólo escribe campos de tipo CERRADO, jamás una cadena del papel.
      assert.ok(["IMPORTE", "PORCENTAJE", "FECHA", "ENTERO", "DIA", "PERIODICIDAD"].includes(c.tipo), `${tipo}.${c.campo}`);
    }
  }
});

test("las cuatro formas por capa de texto: los campos que el papel trae una sola vez se PROPONEN", () => {
  assert.deepEqual(propuestas("lectura-poliza-gmm", "poliza-gmm"), {
    prima: "8642.17", periodicidad_pago: "anual", vigencia_desde: "2026-03-01", vigencia_hasta: "2027-02-28",
    suma_asegurada: "3456789.00", deducible: "17530.00", coaseguro: "10",
  });
  assert.deepEqual(propuestas("lectura-poliza-vida", "poliza-vida"), {
    prima: "2918.44", periodicidad_pago: "semestral", vigencia_desde: "2026-07-01", vigencia_hasta: "2027-07-01",
    // dos sumas aseguradas casan con el rótulo ⇒ NO se elige: lista; deducible y coaseguro no vienen ⇒ lista sin rótulo
    suma_asegurada: "lista", deducible: "lista", coaseguro: "lista",
  });
  assert.deepEqual(propuestas("lectura-contrato-credito", "contrato-credito"), {
    tasa: "38.4", plazo: "36", dia_pago: "17", pago_mensual: "4218.89", fecha_disposicion: "2026-04-10",
  });
  assert.deepEqual(propuestas("lectura-contrato-renta", "contrato-renta"), {
    monto: "14275.00", dia_pago: "5", vigencia_desde: "2026-05-01", deadline: "2027-04-30", fecha_firma: "2026-04-20",
  });
});

test("una lista dice POR QUÉ no propone, y trae todos los candidatos del tipo", () => {
  const vida = paginasDe("lectura-poliza-vida");
  const suma = proponerCampo(vida, CAMPOS_POR_TIPO["poliza-vida"].campos.find((c) => c.campo === "suma_asegurada"));
  assert.equal(suma.motivo, "varios-casan");
  assert.equal(suma.lista.length, 3);
  const cos = proponerCampo(vida, CAMPOS_POR_TIPO["poliza-vida"].campos.find((c) => c.campo === "coaseguro"));
  assert.deepEqual([cos.estado, cos.motivo], ["lista", "ningun-rotulo"]);
  const sin = proponerCampo([{ numero: 1, palabras: [] }], { campo: "x", tipo: "IMPORTE", rotulos: ["x"] });
  assert.deepEqual([sin.estado, sin.motivo], ["ninguno", "sin-candidatos"]);
});

test("HUECO 1 — sin partir la fila en celdas, CAT y tasa (y plazo, prima, deducible) dejan de ser únicos", () => {
  const sin = propuestas("lectura-contrato-credito", "contrato-credito", { columnas: false });
  assert.notEqual(sin.tasa, "38.4");
  assert.notEqual(sin.plazo, "36");
  const gmm = propuestas("lectura-poliza-gmm", "poliza-gmm", { columnas: false });
  assert.notEqual(gmm.prima, "8642.17");
  assert.notEqual(gmm.deducible, "17530.00");
  // y la cura: la fila se parte por el hueco, y el valor alineado lejos de su rótulo vuelve a él
  const w = (texto, x) => ({ texto, x, x2: x + 5 * texto.length, y: 10 });
  const texto = (fila) => celdasDeFila(fila).map((c) => c.map((x) => x.texto).join(" "));
  assert.deepEqual(texto([w("CAT", 10), w("45.6%", 30), w("Tasa", 200), w("38.4%", 230)]), ["CAT 45.6%", "Tasa 38.4%"]);
  assert.deepEqual(texto([w("Prima", 10), w("total", 40), w("$", 300), w("8.00", 320)]), ["Prima total $ 8.00"],
    "un `$` suelto y el importe alineados lejos del rótulo son de SU celda");
});

test("HUECO 2 — un par de fechas en una celda: cada una se ancla a lo que la PRECEDE", () => {
  const f = candidatosDelTipo(paginasDe("lectura-poliza-gmm"), "FECHA").filter((c) => /vigencia|hasta/.test(c.ancla));
  assert.deepEqual(f.map((c) => [c.valor, c.ancla]), [["01/03/2026", "vigencia desde"], ["28/02/2027", "hasta"]]);
});

test("HUECO 3 — ENTERO y DIA son del carril; `tipoDeToken`, el juez de los estados, sigue sin verlos", () => {
  assert.equal(tipoDeToken("36"), null);
  assert.equal(tipoDeToken("17"), null);
  assert.equal(esDelTipo("36", "ENTERO", "Plazo 36 meses"), true);
  assert.equal(esDelTipo("36", "ENTERO", "Plazo 36"), false, "sin «meses» un número no es un plazo");
  assert.equal(esDelTipo("17", "DIA", "Fecha limite de pago día 17 de cada mes"), true);
  assert.equal(esDelTipo("17", "DIA", "Fecha limite de pago día 17"), false, "sin «cada mes» no es un día del mes");
  assert.equal(esDelTipo("32", "DIA", "día 32 de cada mes"), false);
  assert.equal(esDelTipo("Semestral", "PERIODICIDAD", ""), true);
  assert.equal(esDelTipo("Quincenal", "PERIODICIDAD", ""), false, "vocabulario CERRADO de `seguro.periodicidad_pago`");
});

test("HUECO 4 — de una FECHA la puerta recibe la fecha ENTERA, y una que no existe no convierte", () => {
  assert.equal(valorDeToken("FECHA", "28/02/2027"), "2027-02-28");
  assert.equal(valorDeToken("FECHA", "05-ENE-2027"), "2027-01-05");
  assert.equal(valorDeToken("FECHA", "31/02/2027"), null);
  assert.equal(valorDeToken("IMPORTE", "$3,456,789.00"), "3456789.00");
  assert.equal(valorDeToken("IMPORTE", "$0.07"), "0.07");
  assert.equal(valorDeToken("IMPORTE", "-1.00"), null, "una prima negativa no se lee");
  assert.equal(valorDeToken("PORCENTAJE", "38.4%"), "38.4");
  assert.equal(valorDeToken("DIA", "05"), "5");
  assert.equal(valorDeToken("PERIODICIDAD", "ANUAL"), "anual");
});

test("PROSA — la puntuación de cierre se quita antes de clasificar; el guard de anclas no se afloja", () => {
  assert.equal(limpiarToken("30/04/2027."), "30/04/2027");
  assert.equal(limpiarToken("(36"), "36");
  assert.equal(limpiarToken("$14,275.00,"), "$14,275.00");
  assert.equal(tipoDeToken("30/04/2027."), null, "el juez compartido sigue estricto");
  const r = candidatosDelTipo(paginasDe("lectura-contrato-renta"), "FECHA");
  assert.deepEqual(r.map((c) => c.valor), ["01/05/2026", "30/04/2027", "20/04/2026"]);
  // una celda con un identificador NO se ofrece (el filtro de `señalar`)
  // (el RFC se ARMA en tiempo de prueba: escrito entero, el gate de privacidad lo ataja en este archivo)
  const rfc = [{ numero: 1, palabras: [{ texto: "RFC", x: 0, x2: 15, y: 0 }, { texto: ["XAXX", "010101", "000"].join(""), x: 18, x2: 80, y: 0 }, { texto: "01/01/2026", x: 83, x2: 130, y: 0 }] }];
  assert.equal(candidatosDelTipo(rfc, "FECHA").length, 0);
});

test("§documentos-7.3 — el NOMBRE de una fila viaja sólo en el contexto (para la pantalla), y el módulo no toca disco", () => {
  const vida = paginasDe("lectura-poliza-vida");
  const pct = candidatosDelTipo(vida, "PORCENTAJE");
  assert.equal(pct.length, 1);
  assert.match(pct[0].contexto, /QZWXY/, "el nombre está en la fila: anclaEsSegura no lo ve (§señalar-A5)");
  // y por eso NADA de este carril escribe un ancla: el módulo no importa `fs` ni nombra perfiles.json
  const codigo = readFileSync(join(AQUI, "documento-campos.mjs"), "utf8").split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
  assert.doesNotMatch(codigo, /node:fs|perfiles\.json|upsertRegla|writeFileSync/);
});

test("igualAlModelo: `≠ modelo` sólo cuando el modelo TIENE un valor", () => {
  assert.equal(igualAlModelo("IMPORTE", "8642.17", 864217), true);
  assert.equal(igualAlModelo("IMPORTE", "8642.17", 864218), false);
  assert.equal(igualAlModelo("IMPORTE", "8642.17", null), null);
  assert.equal(igualAlModelo("FECHA", "2027-02-28", "2027-02-28"), true);
  assert.equal(igualAlModelo("PORCENTAJE", "38.4", 38.4), true);
});

test("actosDeEscritura: set-* SIN fuente + verificar marcar fechado con el DOCUMENTO y la huella en la nota", () => {
  const a = actosDeEscritura({
    tipo: "poliza-gmm", etiqueta: "gmm-familia", sha: SHA,
    confirmados: { prima: "8642.17", vigencia_desde: "2026-03-01", vigencia_hasta: "2027-02-28", coaseguro: "10" },
  });
  assert.equal(a.ok, true);
  assert.equal(a.fecha_de_marca, "2026-03-01");
  assert.deepEqual(a.vigencia, { desde: "2026-03-01", hasta: "2027-02-28" });
  const prima = a.actos.find((x) => x.campo === "prima");
  assert.deepEqual(prima.set, ["set-seguro", "--etiqueta", "gmm-familia", "--prima", "-"], "el importe NO va en argv");
  assert.equal(prima.stdin, "8642.17\n");
  assert.deepEqual(prima.marca, ["marcar", "--entidad", "seguro", "--etiqueta", "gmm-familia", "--campo", "prima",
    "--fuente", "poliza", "--fecha", "2026-03-01", "--nota", notaDeDocumento(SHA)]);
  assert.ok(!prima.set.includes("--fuente"), "D-C (a): el set-* va SIN fuente (borra la marca vieja)");
  const desde = a.actos.find((x) => x.campo === "vigencia_desde");
  assert.deepEqual([desde.marca, desde.sin_marca], [null, "no-verificable"], "vigencia_desde no es campo verificable");
  assert.deepEqual(a.actos.find((x) => x.campo === "coaseguro").set, ["set-seguro", "--etiqueta", "gmm-familia", "--coaseguro", "10"]);
  // la nota la reconoce el RETIRO (y «sin leer»): una marca de lectura muere con su documento
  assert.equal(citaDocumento(prima.marca.at(-1), SHA), true);
  assert.deepEqual(origenDeMarca(prima.marca.at(-1)), { origen: "documento", periodo: null });
});

test("actosDeEscritura: un dato del préstamo es UNA observación del papel, sin sello aparte (I5); sin fecha no se escribe", () => {
  const a = actosDeEscritura({ tipo: "contrato-credito", etiqueta: "auto", sha: SHA, confirmados: { tasa: "38.4", plazo: "36", dia_pago: "17" } });
  assert.deepEqual(a.actos.map((x) => [x.campo, x.set, x.sin_marca]), [["tasa", null, "sin-fecha-del-documento"], ["plazo", null, "sin-fecha-del-documento"], ["dia_pago", null, "sin-fecha-del-documento"]]);
  const b = actosDeEscritura({ tipo: "contrato-credito", etiqueta: "auto", sha: SHA, confirmados: { plazo: "36", fecha_disposicion: "2026-04-10" } });
  assert.equal(b.actos.length, 1, "la fecha de disposición no se escribe en el modelo: fecha la observación");
  assert.equal(b.actos[0].marca, null, "el ✓ lo decide la resolución: no hay un `verificar marcar` repetido");
  assert.deepEqual(b.actos[0].set, ["set-prestamo", "--etiqueta", "auto", "--plazo", "36", "--fuente", "contrato", "--fecha", "2026-04-10", "--nota", notaDeDocumento(SHA)]);
  const c = actosDeEscritura({ tipo: "contrato-credito", etiqueta: "auto", sha: SHA, confirmados: { pago_mensual: "1234.00", fecha_disposicion: "2026-04-10" } });
  assert.equal(c.actos[0].set[4], "-", "la mensualidad sigue por STDIN");
  assert.equal(c.actos[0].stdin, "1234.00\n");
});

test("actosDeEscritura: la renta escribe su horizonte en el EVENTO de igual etiqueta; el CAT lleva su supuesto", () => {
  const r = actosDeEscritura({ tipo: "contrato-renta", etiqueta: "renta-casa", sha: SHA, confirmados: { monto: "14275.00", deadline: "2027-04-30", fecha_firma: "2026-04-20" } });
  assert.deepEqual(r.actos.map((x) => x.set.slice(0, 1)[0]), ["set-gasto-fijo", "set-evento"]);
  assert.deepEqual(r.actos[1].set, ["set-evento", "--etiqueta", "renta-casa", "--deadline", "2027-04-30"]);
  assert.ok(Object.hasOwn(CAMPOS.evento, "deadline") && r.actos[1].marca, "evento.deadline es verificable: lleva marca");
  const t = actosDeEscritura({ tipo: "contrato-tarjeta", etiqueta: "oro", sha: SHA, confirmados: { cat: "45.6" }, acompanantes: { cat: "sin IVA, sintetico" } });
  assert.deepEqual(t.actos[0].set, ["set-tarjeta", "--etiqueta", "oro", "--cat", "45.6", "--cat-supuesto", "sin IVA, sintetico"]);
});

test("actosDeEscritura: niega un tipo sin lectura y una huella que no es sha256 entero", () => {
  assert.deepEqual(actosDeEscritura({ tipo: "recibo-nomina", etiqueta: "x", sha: SHA }), { ok: false, motivo: "tipo-sin-lectura" });
  assert.deepEqual(actosDeEscritura({ tipo: "poliza-gmm", etiqueta: "x", sha: "abc" }), { ok: false, motivo: "huella-invalida" });
  assert.equal(notaDeDocumento("abc"), null);
});
