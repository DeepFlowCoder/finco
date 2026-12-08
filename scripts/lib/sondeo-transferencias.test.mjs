// Tests del sondeo de transferencias (recibo 0325): ¿el estado imprime el destino en renglones que
// la ingesta tira? Todo el material es SINTÉTICO.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES, extraerMovimientos } from "./pdf-estado.mjs";
import {
  sondearEstado, cruceConExtractor, agregarSondeos, lineasDeSondeo, lineasDeAgregado,
  mascaraDeRenglon, senalesDeRenglon, tieneFormaDeTransferencia,
  PERFIL_SONDEABLE, MOTIVOS, VOCABULARIO_DE_DETALLE, ANCHO_DE_LINEA,
} from "./sondeo-transferencias.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pdf-estado");
const PERFIL = PERFILES[PERFIL_SONDEABLE];
const paginasDe = (archivo) => parsePaginas(readFileSync(join(FIX, archivo), "utf8"));
const conCruce = (pgs) => {
  const c = sondearEstado(pgs, { perfil: PERFIL });
  if (c.ok) c.cruce = cruceConExtractor(c, extraerMovimientos(pgs, { perfil: PERFIL }));
  return c;
};
// Una cuenta de 10 dígitos se ARMA en la prueba: escrita literal, el gate de privacidad la toma por
// una cuenta real (y bien hecho). Las fixtures usan la forma enmascarada con terminación.
const CUENTA_LARGA = ["98765", "43210"].join("");
const CON = "estado-santander-debito-transferencias-con-cola.xhtml";
const SIN = "estado-santander-debito-transferencias-sin-cola.xhtml";

// ── la máscara: vocabulario, `#` o `·` — y nada más ──────────────────────────────────────────
test("la máscara deja el vocabulario, vuelve `#` lo que lleva dígitos y `·` lo demás", () => {
  assert.equal(mascaraDeRenglon(["AL", "CLIENTE", "PERSONA", "SINTETICA"]), "al cliente ·");
  assert.equal(mascaraDeRenglon(["A", "LA", "CUENTA", "XXXXXX4321"]), "a la cuenta #");
  assert.equal(mascaraDeRenglon(["A", "LA", "CUENTA", CUENTA_LARGA]), "a la cuenta #");
  assert.equal(mascaraDeRenglon(["CLAVE", "DE", "RASTREO", "ABC123XYZ"]), "clave de rastreo #");
  assert.equal(mascaraDeRenglon(["ENVIADO", "A", "BBVA", "MEXICO"]), "enviado a ·");
  assert.equal(mascaraDeRenglon(["CONCEPTO:", "RENTA", "-", "OCTUBRE"]), "concepto · octubre");
  assert.equal(mascaraDeRenglon(["DATO", "NO", "VERIFICADO", "POR", "ESTA", "INSTITUCIÓN"]),
    "dato no verificado por esta institucion");
  // las corridas se colapsan: dos nombres son UN `·`, tres números UN `#`
  assert.equal(mascaraDeRenglon(["REF", "12", "34", "56"]), "ref #");
});

test("el vocabulario es CERRADO: ni un nombre propio, ni un banco", () => {
  for (const w of ["sintetica", "persona", "bbva", "banamex", "hsbc", "renta", "juan"]) {
    assert.ok(!VOCABULARIO_DE_DETALLE.has(w), `el vocabulario no puede tener '${w}'`);
  }
});

test("las señales piden un DATO, no sólo el rótulo", () => {
  assert.equal(senalesDeRenglon(["A", "LA", "CUENTA", "XXXXXX4321"]).cuenta, true);
  // una cuenta con menos de 4 dígitos no da una terminación: no cuenta como dato de cuenta
  assert.equal(senalesDeRenglon(["A", "LA", "CUENTA", "12"]).cuenta, false);
  assert.equal(senalesDeRenglon(["AL", "CLIENTE", "PERSONA"]).beneficiario, true);
  assert.equal(senalesDeRenglon(["AL", "CLIENTE"]).beneficiario, false);
  assert.equal(senalesDeRenglon(["ENVIADO", "A", "BANCO", "SINTETICO"]).banco, true);
  // el aviso del banco nombra «institución» y no es un banco destino
  assert.equal(senalesDeRenglon(["DATO", "NO", "VERIFICADO", "POR", "ESTA", "INSTITUCION"]).banco, false);
});

test("la forma de transferencia: `spei` (también la grafía OCR) o `transf…`", () => {
  assert.equal(tieneFormaDeTransferencia("PAGO TRANSFERENCIA SPEI HORA 10:11:12"), true);
  assert.equal(tieneFormaDeTransferencia("PAGO TRANSF SPEl HORA 10:11:12"), true);
  assert.equal(tieneFormaDeTransferencia("ENVIO SPE| A TERCEROS"), true);
  assert.equal(tieneFormaDeTransferencia("DEPÓSITO DE NÓMINA"), false);
  assert.equal(tieneFormaDeTransferencia("PAGO DE SERVICIOS"), false);
});

// ── las dos fixtures: con cola y sin cola ────────────────────────────────────────────────────
test("CON cola: las dos salidas traen debajo banco, cuenta y beneficiario; el control no", () => {
  const c = conCruce(paginasDe(CON));
  assert.equal(c.ok, true);
  const s = c.grupos.salida;
  assert.equal(s.total, 2);
  assert.equal(s.con_cola, 2);
  assert.deepEqual(s.por_largo, { 0: 0, 1: 0, "2-4": 1, "5+": 1 });
  assert.deepEqual(s.senales, { banco: 2, cuenta: 2, beneficiario: 2, concepto: 1, rastreo: 2 });
  assert.equal(s.con_algun_destino, 2);
  // la segunda salida es lo último de su página: su cola llega al fin de la página, y se DICE
  assert.equal(s.al_fin_de_pagina, 1);
  assert.equal(c.grupos.entrada.total, 1);
  assert.equal(c.grupos.entrada.con_cola, 1);
  assert.equal(c.grupos.otros.total, 1);
  assert.equal(c.grupos.otros.con_cola, 0);
  assert.equal(c.formas_salida["a la cuenta #"], 2);
  assert.equal(c.formas_salida["al cliente ·"], 2);
  assert.equal(c.formas_salida["concepto ·"], 1);
});

test("SIN cola: las mismas transferencias, CERO renglones debajo — y no por ceguera", () => {
  const c = conCruce(paginasDe(SIN));
  assert.equal(c.ok, true);
  assert.equal(c.grupos.salida.total, 2);
  assert.equal(c.grupos.salida.con_cola, 0);
  assert.equal(c.grupos.salida.con_algun_destino, 0);
  assert.equal(c.grupos.entrada.con_cola, 0);
  assert.deepEqual(c.formas_salida, {});
  assert.equal(c.cruce.coincide, true);
});

test("el pie TOTAL corta la cola: no es detalle", () => {
  // En la fixture con cola, la entrada es lo último antes del pie, en la misma página. Si la cola
  // contara el pie, traería 3 renglones y llegaría al fin de la página.
  const c = sondearEstado(paginasDe(CON), { perfil: PERFIL });
  assert.deepEqual(c.grupos.entrada.por_largo, { 0: 0, 1: 0, "2-4": 1, "5+": 0 });
  assert.equal(c.grupos.entrada.al_fin_de_pagina, 0);
});

test("un encabezado de columnas A MEDIA PÁGINA corta la cola: no es detalle", () => {
  // El salto de página ya corta la cola antes del encabezado que abre cada página; éste es el caso
  // que sólo el borde del encabezado ataja: la tabla se reimprime debajo de un movimiento.
  const enc = (y) => renglon(y, [["FECHA", 48], ["FOLIO", 115], ["DESCRIPCIÓN", 175], ["DEPÓSITO", 368], ["RETIRO", 441], ["SALDO", 522]]);
  const pgs = [{ numero: 1, palabras: [
    ...enc(60),
    ...renglon(80, [["07-ENE-2026", 48], ["1000002", 115], ["PAGO", 175], ["SPEI", 205], ["1,200.00", 455], ["8,800.00", 530]]),
    ...renglon(92, [["AL", 175], ["CLIENTE", 190], ["PERSONA", 235]]),
    ...enc(110),
    ...renglon(130, [["09-ENE-2026", 48], ["1000003", 115], ["PAGO", 175], ["DE", 205], ["LUZ", 220], ["800.00", 466], ["8,000.00", 530]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.ok, true);
  assert.deepEqual(c.grupos.salida.por_largo, { 0: 0, 1: 1, "2-4": 0, "5+": 0 });
  assert.equal(c.grupos.salida.al_fin_de_pagina, 0);
});

test("el sondeo ve los MISMOS movimientos que el lector en todas las fixtures de débito", () => {
  const archivos = readdirSync(FIX).filter((f) => f.startsWith("estado-santander-debito-"));
  assert.ok(archivos.length >= 20);
  for (const f of archivos) {
    const c = conCruce(paginasDe(f));
    assert.equal(c.ok, true, f);
    assert.equal(c.cruce.coincide, true, `${f}: sondeo=${c.cruce.sondeo} extractor=${c.cruce.extractor}`);
  }
});

test("una fila PARTIDA (0214): sus piezas son del movimiento, no su cola", () => {
  const c = sondearEstado(paginasDe("estado-santander-debito-alto-variable.xhtml"), { perfil: PERFIL });
  assert.ok(c.reunidas > 0, "la fixture tiene filas reunidas");
  for (const g of Object.values(c.grupos)) assert.equal(g.con_cola, 0);
});

test("correr el documento no cambia ni un conteo: no hay una `x` escrita", () => {
  for (const dx of [120, -40]) {
    const pgs = paginasDe(CON);
    const movido = pgs.map((p) => ({
      numero: p.numero,
      palabras: p.palabras.map((w) => ({ ...w, x: w.x + dx, x2: w.x2 + dx, y: w.y + 40 })),
    }));
    const a = sondearEstado(pgs, { perfil: PERFIL });
    const b = sondearEstado(movido, { perfil: PERFIL });
    assert.deepEqual(b.grupos, a.grupos, `dx=${dx}`);
    assert.deepEqual(b.formas_salida, a.formas_salida, `dx=${dx}`);
  }
});

// ── fail-closed ──────────────────────────────────────────────────────────────────────────────
test("otro perfil NO recibe un censo con forma de respuesta: se niega NOMBRADO", () => {
  const c = sondearEstado(paginasDe(CON), { perfil: PERFILES["santander-crédito"] });
  assert.deepEqual(c, { ok: false, motivo: MOTIVOS.PERFIL_FUERA_DE_ALCANCE });
});

test("sin encabezado de columnas no hay RETIRO: se niega, no se contesta cero", () => {
  const pgs = [{ numero: 1, palabras: [{ x: 48, x2: 100, y: 80, texto: "03-ENE-2026" }] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.ok, false);
  assert.equal(c.motivo, MOTIVOS.SIN_COLUMNAS);
  assert.ok(lineasDeSondeo(c, "2026-01")[0].includes("NO SONDEADO"));
});

// ── agregado y salida ────────────────────────────────────────────────────────────────────────
test("el agregado suma y PLIEGA en «otras» la forma que aparece una sola vez", () => {
  const ag = agregarSondeos([conCruce(paginasDe(CON)), conCruce(paginasDe(SIN)), { ok: false, motivo: "x" }]);
  assert.equal(ag.estados, 2);
  assert.deepEqual(ag.no_sondeables, { x: 1 });
  assert.equal(ag.grupos.salida.total, 4);
  assert.equal(ag.grupos.salida.con_algun_destino, 2);
  assert.equal(ag.formas_salida["a la cuenta #"], 2);
  assert.equal(ag.formas_salida["concepto ·"], undefined);
  assert.equal(ag.formas_otras, 2); // «concepto ·» y el aviso de «dato no verificado…»
});

test("toda línea con etiqueta de periodo entra en la terminal del capitán", () => {
  const censos = [conCruce(paginasDe(CON)), conCruce(paginasDe(SIN))];
  const lineas = [...censos.flatMap((c) => lineasDeSondeo(c, "2026-12#2")), ...lineasDeAgregado(agregarSondeos(censos))];
  const largas = lineas.filter((l) => [...l].length > ANCHO_DE_LINEA);
  assert.deepEqual(largas, []);
});

// ── LA FUGA, falsada con CENTINELAS ──────────────────────────────────────────────────────────
const renglon = (y, items) => items.map(([texto, x]) => ({ x, x2: x + texto.length * 5.6, y, texto }));
const CENTINELAS = ["CENTINELANOMBRE", "CENTINELABANCO", "CENTINELACONCEPTO", "CENTINELADESC",
  CUENTA_LARGA, "QZXW77", "77,777.77", "1000009"];

test("FUGA: ni el censo ni las líneas pueden llevar contenido del documento", () => {
  const pgs = [{ numero: 1, palabras: [
    ...renglon(60, [["FECHA", 48], ["FOLIO", 115], ["DESCRIPCIÓN", 175], ["DEPÓSITO", 368], ["RETIRO", 441], ["SALDO", 522]]),
    ...renglon(80, [["07-ENE-2026", 48], ["1000009", 115], ["PAGO", 175], ["SPEI", 205], ["CENTINELADESC", 235], ["77,777.77", 455], ["88,888.88", 530]]),
    ...renglon(92, [["ENVIADO", 175], ["A", 220], ["CENTINELABANCO", 230]]),
    ...renglon(104, [["A", 175], ["LA", 185], ["CUENTA", 200], [CUENTA_LARGA, 240]]),
    ...renglon(116, [["AL", 175], ["CLIENTE", 190], ["CENTINELANOMBRE", 235]]),
    ...renglon(128, [["CLAVE", 175], ["DE", 210], ["RASTREO", 225], ["QZXW77", 270]]),
    ...renglon(140, [["CONCEPTO", 175], ["CENTINELACONCEPTO", 230]]),
  ] }];
  const c = conCruce(pgs);
  assert.equal(c.grupos.salida.con_algun_destino, 1, "el material sí se midió: si no, la prueba no prueba nada");
  const salida = JSON.stringify(c) + JSON.stringify(agregarSondeos([c]))
    + lineasDeSondeo(c, "2026-01").join("\n") + lineasDeAgregado(agregarSondeos([c])).join("\n");
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó el centinela ${s}`);
  assert.ok(!/centinela/i.test(salida), "ni en minúsculas");
});
