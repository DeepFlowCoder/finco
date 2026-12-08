// Tests de formas-transferencia — el CENSO de las transferencias que la taxonomía no sabe nombrar
// (recibo 0326). Todo es PURO y sintético: descripciones inventadas con la forma del informe
// `finanzas-transferencias-lado-contradicho` §3.1, compuestas con LA composición del ledger.
//
// Correr: node --test scripts/lib/formas-transferencia.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  mascaraDeForma, mascaraEsSegura, senalesDeFila, tokenQueReclama, censoDeFormas, DETALLE_SPEI, OTRAS,
} from "./formas-transferencia.mjs";
import { categorizarLedger } from "./categorizacion-ledger.mjs";
import { VOCABULARIO_DE_FORMATO } from "./descriptor.mjs";
import {
  vistas, TERMINACION, CENTINELA_NOMBRE, CENTINELA_NUMERO, IMPORTES_CENTINELA, DEB,
} from "../../tests/herramientas/formas-transferencia-sintetica.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));

function censo(lado, extra = {}) {
  const v = vistas();
  const comp = categorizarLedger({ texto: v.texto, movimientos: v.movimientos, tax, convenciones: v.convenciones });
  return { comp, c: censoDeFormas({ ...v, asignaciones: comp.asignaciones, tax, terminaciones: [TERMINACION], lado, ...extra }) };
}

test("§FT-1 · la máscara: vocabulario cerrado tal cual, # por número (la hora también), · por otra palabra, corridas colapsadas", () => {
  assert.equal(mascaraDeForma("PAGO TRANSFERENCIA SPEI HORA 10:11:12"), "pago transferencia spei hora #");
  assert.equal(mascaraDeForma("PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A PERSONA SINTETICA"), "pago transf · spei transferencia a ·");
  assert.equal(mascaraDeForma("PAGO TRANSFERENCIA SPEI CODI 4471"), "pago transferencia spei codi #");
  // Las grafías OCR se normalizan (`textoParaAgrupar`): la forma es la misma; la subpoblación las separa.
  assert.equal(mascaraDeForma("PAGO TRANSFERENCIA SPE| HORA 09:08:07"), "pago transferencia spei hora #");
  // El prefijo de fecha de amex no es forma; una palabra con dígitos es número.
  assert.equal(mascaraDeForma("de mayo ABONO A TARJETA DE CREDITO 1234"), "abono a tarjeta de credito #");
  assert.equal(mascaraDeForma("ENVIO AB12 QZXW QZXW 99"), "envio # · #");
  assert.equal(mascaraDeForma(""), "");
});

test("§FT-2 · FAIL-CLOSED: sólo sale una máscara cuyos tokens son todos del vocabulario, # o ·", () => {
  assert.ok(mascaraEsSegura("pago transferencia spei hora #"));
  assert.ok(mascaraEsSegura("pago transf · spei transferencia a ·"));
  assert.equal(mascaraEsSegura("pago qzxw"), false, "una palabra fuera del vocabulario se niega");
  assert.equal(mascaraEsSegura(`pago ${CENTINELA_NUMERO}`), false, "un número crudo se niega");
  assert.equal(mascaraEsSegura("pago  spei"), false, "un token vacío se niega");
  // El vocabulario de detalle es CERRADO y genérico: ninguna palabra del centinela vive ahí.
  for (const w of CENTINELA_NOMBRE.toLowerCase().split(" ")) assert.ok(!DETALLE_SPEI.has(w) && !VOCABULARIO_DE_FORMATO.has(w));
  // Toda máscara que produce la lib es segura (propiedad, sobre el ledger sintético entero).
  for (const t of vistas().texto) assert.ok(mascaraEsSegura(mascaraDeForma(t.descripcion)) || mascaraDeForma(t.descripcion) === "" , t.descripcion);
});

test("§FT-3 · las señales de una fila: beneficiario, hora/codi, número 4+ que no es hora, terminación tuya, número 10+, palabra que nombra", () => {
  assert.deepEqual(senalesDeFila("PAGO TRANSFERENCIA SPEI HORA 10:11:12"),
    { beneficiario: false, horaOCodi: true, numero4: false, terminaTuya: false, numero10: false, nombra: false });
  assert.deepEqual(senalesDeFila("PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A PERSONA SINTETICA"),
    { beneficiario: true, horaOCodi: false, numero4: false, terminaTuya: false, numero10: false, nombra: true });
  const tarjeta = senalesDeFila("ABONO A TARJETA DE CREDITO 554321", { terminaciones: ["4321"] });
  assert.equal(tarjeta.numero4, true);
  assert.equal(tarjeta.terminaTuya, true, "la cola casa con una terminación del libro");
  assert.equal(senalesDeFila("ABONO A TARJETA DE CREDITO 554321", { terminaciones: ["9999"] }).terminaTuya, false);
  assert.equal(senalesDeFila(`PAGO TRANSFERENCIA ${CENTINELA_NUMERO}`).numero10, true);
  // La hora no es un número de cuenta, aunque tenga seis dígitos.
  assert.equal(senalesDeFila("PAGO TRANSFERENCIA SPEI HORA 101112").numero4, true);
  assert.equal(senalesDeFila("PAGO TRANSFERENCIA SPEI HORA 10:11:12").numero4, false);
});

test("§FT-4 · el token que reclama es el de la taxonomía, del lado que entra; si no es ingreso.transferencia, `otra`", () => {
  assert.equal(tokenQueReclama("PAGO TRANSFERENCIA SPEI HORA 10:11:12", tax), "spei");
  assert.equal(tokenQueReclama("ABONO A TARJETA DE CREDITO 1234", tax), "abono");
  assert.equal(tokenQueReclama("DEPOSITO A CUENTA DE TERCEROS", tax), "deposito");
  assert.equal(tokenQueReclama("AMAZON MX SINTETICO", tax), "otra");
});

test("§FT-5 · cargos: las TRES subpoblaciones aparte; «por declarar» es el MISMO conteo de `probar`", () => {
  const { comp, c } = censo("cargo");
  assert.equal(c.reclamadas.n, comp.porDeclarar["ingreso.transferencia"], "el número es el de `probar`");
  assert.deepEqual([c.reclamadas.n, c.gemelas.n, c.sinSpei.n, c.todas.n, c.porDeclararOtras], [5, 1, 1, 7, 0]);
  assert.deepEqual(c.reclamadas.reclamo, { spei: 4, abono: 1 });
  assert.deepEqual(c.gemelas.reclamo, { spei: 1 }, "la gemela la reclamaría `spei` con el SPEI normalizado");
  assert.equal("reclamo" in c.sinSpei, false);
  assert.deepEqual(c.reclamadas.formas, { "pago transf · spei transferencia a ·": 2, "pago transferencia spei hora #": 2, [OTRAS]: 1 }, "las de n = 1 se pliegan");
  assert.deepEqual(c.reclamadas.senales, { beneficiario: 2, horaOCodi: 2, numero4: 1, terminaTuya: 1, numero10: 0, nombra: 2 });
  assert.deepEqual(c.reclamadas.importeRepetido, { filas: 2, importes: 1 });
  assert.deepEqual(c.reclamadas.par, { deuda: 1, cuenta: 0, otra: 0, ambiguo: 0, ninguno: 4 }, "el abono a tarjeta tiene su par en la deuda");
  assert.deepEqual(c.reclamadas.caminos, { nombre: 2, importe: 2, suelta: 1, categorizada: 0 });
  assert.deepEqual(c.sinSpei.senales.numero10, 1);
  assert.deepEqual(c.todas.carpetas, { [DEB]: 7 });
  assert.deepEqual(c.todas.meses, { "2026-03": 4, "2026-04": 3 });
});

test("§FT-6 · abonos: lo que la taxonomía llama ingreso.transferencia y su gemela OCR; lo categorizado lo dice", () => {
  const { c } = censo("abono");
  assert.deepEqual([c.reclamadas.n, c.gemelas.n, c.sinSpei.n], [1, 1, 0]);
  assert.deepEqual(c.reclamadas.reclamo, { spei: 1 });
  assert.deepEqual(c.reclamadas.caminos, { nombre: 0, importe: 0, suelta: 0, categorizada: 1 });
  assert.deepEqual(c.gemelas.reclamo, { spei: 1 });
  assert.throws(() => censoDeFormas({ ...vistas(), asignaciones: [], tax, lado: "ambos" }), /lado inválido/);
});

test("§FT-7 · lo que el capitán ya declaró sale del censo: un override gana y la fila deja de estar por declarar", () => {
  const v = vistas();
  const store = { version: 1, overrides: [{ linea_hash: "h1", categoria: "gasto.vivienda", fecha: "2026-10-09" }] };
  const comp = categorizarLedger({ texto: v.texto, movimientos: v.movimientos, tax, convenciones: v.convenciones, store });
  const c = censoDeFormas({ ...v, asignaciones: comp.asignaciones, tax, lado: "cargo" });
  assert.equal(c.reclamadas.n, 4);
  assert.equal(c.reclamadas.n, comp.porDeclarar["ingreso.transferencia"]);
});

test("§FT-8 · FUGA (lib): el censo entero no lleva el centinela, el número, una terminación ni un importe", () => {
  for (const lado of ["cargo", "abono"]) {
    const texto = JSON.stringify(censo(lado).c);
    assert.ok(!texto.toUpperCase().includes("CENTINELA") && !texto.toUpperCase().includes("QZXW"), "salió el nombre");
    assert.ok(!texto.includes(CENTINELA_NUMERO), "salió el número");
    assert.ok(!texto.includes(TERMINACION), "salió la terminación");
    for (const imp of IMPORTES_CENTINELA) assert.ok(!texto.includes(imp), `salió un importe (${imp})`);
  }
});
