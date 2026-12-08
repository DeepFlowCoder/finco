// Tests del veredicto `descuadre-explicable` — SPEC-F2§B10 (núcleo puro). Fixtures sintéticas.
//   node --test scripts/lib/veredicto-explicable.test.mjs
//
// SABOTAJE (verificado en disco, recibo 0073): apagar la guarda 2 (diagnóstico) ⇒ un descuadre
// MUDO se tipifica ⇒ §B10.2 ROJO.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  identidadInterna, identidadInternaVerde, veredictoIngesta, reVerificarTipificado,
  diagnosticoDelReporte, lineasDeRechazoPorDescuadre, ECUACIONES,
  identidadDelResumen, concordanciaConElPie, glosaDeMotivo,
} from "./veredicto-explicable.mjs";

// Toda cifra de este archivo es SINTÉTICA (inventada acá, redonda, en centavos).
// La convención es OBLIGATORIA: una tarjeta es `deuda`, una cuenta de captación es `activo`.
const DEUDA = { convencion: "deuda" };
const ACTIVO = { convencion: "activo" };

// identidad interna de una TARJETA: saldo_anterior − pagos + cargos = saldo_cierre
const totOK = { saldo_anterior: 100000, pagos: 20000, cargos: 50000, saldo_cierre: 130000 };
const totRota = { saldo_anterior: 100000, pagos: 20000, cargos: 50000, saldo_cierre: 999999 };
const descuadreFalta = { verificable: true, ok: false, direccion: "falta", delta_centavos: -6000 };
const diag = { direccion: "falta", clase: "credito-sin-capturar" };

test("§B10 guarda 1 — identidadInternaVerde (deuda): exacta; sin los 4 campos ⇒ false", () => {
  assert.equal(identidadInternaVerde(totOK, DEUDA), true);
  assert.equal(identidadInternaVerde(totRota, DEUDA), false);
  assert.equal(identidadInternaVerde({ saldo_anterior: 1, pagos: 0, cargos: 0 }, DEUDA), false, "falta saldo_cierre");
  assert.equal(identidadInternaVerde(null, DEUDA), false);
});

test("§B10 guarda 1b — deuda NO-revolvente (BBVA saldo a meses): cierre = anterior − pagos + cargos + a_meses", () => {
  // El estado BBVA parte la deuda: saldo deudor total = saldo regular + saldo a meses. La identidad
  // revolvente sola quedaría rota (sobra) en todo mes con deuda a meses; el componente la cierra.
  const bbva = { saldo_anterior: 100000, pagos: 20000, cargos: 30000, saldo_cierre: 125000, saldo_a_meses: 15000 };
  assert.equal(identidadInternaVerde({ ...bbva, saldo_a_meses: undefined }, DEUDA), false, "sin el componente, la identidad revolvente no cierra");
  assert.equal(identidadInternaVerde(bbva, DEUDA), true, "con el componente, cierra");
});

// ─── SPEC-F1§A2 (recibo 0121) — LAS DOS CONVENCIONES, COMO CONTRATO EJECUTABLE ────────────────
// El extractor de la cuenta mapea `pagos ← DEPÓSITOS` y `cargos ← RETIROS`, y el bloque imprime
// `SALDO INICIAL + DEPÓSITOS − RETIROS = SALDO FINAL`: los signos van AL REVÉS que en la tarjeta.
// Documento sintético de una cuenta PERFECTAMENTE consistente (cierra al centavo):
//   inicial 100000 + depósitos 40000 − retiros 25000 = final 115000
const cuentaOK = { saldo_anterior: 100000, pagos: 40000, cargos: 25000, saldo_cierre: 115000 };

test("§B10 guarda 1 — una CUENTA consistente cierra en su propia ecuación (activo)", () => {
  assert.equal(identidadInternaVerde(cuentaOK, ACTIVO), true, "inicial + depósitos − retiros = final");
  assert.deepEqual(identidadInterna(cuentaOK, ACTIVO), { verde: true, convencion: "activo" });
});

test("§B10 guarda 1 — EL SABOTAJE: aplicarle a un débito el signo del crédito lo vuelve rojo", () => {
  // ÉSTE es el test que se pone ROJO si alguien vuelve a juzgar una cuenta con la ecuación de la
  // tarjeta. Un documento que cierra al centavo NO puede dar `identidad-interna-rota`.
  assert.equal(identidadInternaVerde(cuentaOK, DEUDA), false,
    "con la ecuación de la TARJETA, la cuenta consistente sale rota — eso era el defecto");
  const residuoTarjeta = ECUACIONES.deuda.residuo(cuentaOK, 0);
  assert.equal(residuoTarjeta, -2 * (cuentaOK.pagos - cuentaOK.cargos),
    "el residuo que medía la guarda ciega era −2×(depósitos − retiros): cero SÓLO si no hubo movimiento neto");
  assert.equal(identidadInterna(cuentaOK, ACTIVO).verde, true, "y con su propia ecuación, verde");
});

test("§B10 guarda 1 — una CUENTA con totales realmente rotos SÍ sale `identidad-interna-rota`", () => {
  const rota = { ...cuentaOK, saldo_cierre: cuentaOK.saldo_cierre + 5000 };
  assert.deepEqual(identidadInterna(rota, ACTIVO), { verde: false, motivo: "identidad-interna-rota" });
});

test("§B10 guarda 1 — CUATRO fracasos, CUATRO motivos: no comparten nombre", () => {
  assert.equal(identidadInterna(totOK, {}).motivo, "convencion-desconocida", "sin convención no hay ecuación que aplicar");
  assert.equal(identidadInterna(totOK, { convencion: "inventada" }).motivo, "convencion-desconocida", "vocabulario CERRADO");
  assert.equal(identidadInterna({ saldo_anterior: 1, pagos: 0, cargos: 0 }, DEUDA).motivo, "totales-incompletos",
    "falta un campo ≠ el documento no cierra: son fracasos opuestos (daño de lectura vs documento inconsistente)");
  assert.equal(identidadInterna({ ...totOK, operandos_de_dos_bloques: true }, DEUDA).motivo, "operandos-de-dos-bloques",
    "los cuatro campos están y NO forman un bloque: no hay identidad que medir, que es otra cosa que medirla y que salga rota");
  assert.equal(identidadInterna(totRota, DEUDA).motivo, "identidad-interna-rota");
  assert.equal(identidadInterna({ ...cuentaOK, saldo_a_meses: 10000 }, ACTIVO).motivo, "saldo-a-meses-no-aplica-a-activo",
    "una cuenta no tiene componente a meses; el campo se niega, no se ignora en silencio");
});

// ─── SPEC-F2§B11 (recibo 0146) — OPERANDOS DE DOS BLOQUES, Y NINGÚN BLOQUE DE FLUJO ────────────
// El caso de `santander-crédito`: `cargos`/`pagos` salen del PIE del detalle y los saldos del
// RESUMEN del periodo, y el documento NO imprime un bloque de flujo que los una (su portada lleva
// saldos, no una apertura con sus componentes y sus pagos). `resumen` no aplica —no hay bloque que
// declarar— y el camino de los cuatro campos mide una COINCIDENCIA, igual que en bbva antes de 0130.
test("§B10 guarda 1 — el VERDE CASUAL es el que hace daño: cuatro campos que cierran sin ser un bloque", () => {
  const casual = { ...totOK, operandos_de_dos_bloques: true };
  assert.equal(identidadInternaVerde(totOK, DEUDA), true,
    "CONTROL: los MISMOS cuatro números, sin la declaración, siguen leyéndose como identidad");
  assert.equal(identidadInternaVerde(casual, DEUDA), false, "con la declaración NO se mide: fail-closed");
  // Y el rojo casual es peor todavía: AFIRMA que el banco imprime totales inconsistentes.
  assert.equal(identidadInterna({ ...totRota, operandos_de_dos_bloques: true }, DEUDA).motivo,
    "operandos-de-dos-bloques",
    "el residuo de una ecuación que no es identidad NO se puede acusar al documento");
  assert.ok(glosaDeMotivo("operandos-de-dos-bloques"));
});

test("§B10 guarda 1 — un perfil que SÍ imprime su bloque se juzga por el bloque, no por la declaración", () => {
  // Orden de precedencia, y no es arbitrario: bbva y hsbc también juntan operandos de dos sitios,
  // y lo resuelven MOSTRANDO el bloque que el documento imprime. Donde hay bloque, hay identidad
  // que medir — declarar ambas cosas no puede degradar un juicio real a "no se mide".
  const totales = {
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 112000, saldo_a_meses: null,
    resumen: RESUMEN_OK, resumen_motivo: null, operandos_de_dos_bloques: true,
  };
  assert.deepEqual(identidadInterna(totales, DEUDA), { verde: true, convencion: "deuda" });
});

test("§B10 — sin identidad NO se tipifica: la declaración CIERRA la puerta de `descuadre-explicable`", () => {
  // La consecuencia es BUSCADA (misma forma que 2b, 2c, 2d y que §H1 en hsbc): o el mes CUADRA
  // EXACTO, o no entra. Este guard sólo puede NEGAR — el conjunto de lo tipificable ENCOGE.
  const casual = { ...totOK, operandos_de_dos_bloques: true };
  assert.equal(veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: diag, ...DEUDA }).veredicto,
    "descuadre-explicable", "CONTROL: sin la declaración, la coincidencia abría la puerta");
  const v = veredictoIngesta({ totales: casual, verif: descuadreFalta, diagnostico: diag, ...DEUDA, perfil: "santander-crédito" });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "operandos-de-dos-bloques");
});

test("§B10 — la convención NO tiene default: un veredicto sin ella BLOQUEA (fail-closed)", () => {
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: diag });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "convencion-desconocida", "elegirle una convención al llamador ERA el defecto");
});

test("§B10.2b — una CUENTA que no cuadra BLOQUEA nombrado: §B10 no la tipifica (no afloja nada)", () => {
  // El arreglo del signo pone la guarda 1 verde para la cuenta consistente. Sin esta guarda esos
  // meses caerían a la guarda 3 y podrían ENTRAR como `descuadre-explicable`: el arreglo de un
  // mensaje aflojando un guard. Bloquean igual que antes, ahora con un motivo que es cierto.
  const v = veredictoIngesta({ totales: cuentaOK, verif: descuadreFalta, diagnostico: diag, ...ACTIVO });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "tipificacion-sin-calibrar-para-activo");
});

test("§B10.2b — pero una CUENTA que CUADRA exacto sigue entrando `ok` (así entró lo que ya está)", () => {
  const cuadra = { verificable: true, ok: true, direccion: "cuadra", delta_centavos: 0 };
  assert.equal(veredictoIngesta({ totales: cuentaOK, verif: cuadra, diagnostico: null, ...ACTIVO }).veredicto, "ok");
});

test("§B10.1 — descuadre + identidad verde + diagnóstico ⇒ descuadre-explicable (tipo, dirección, clase, residual)", () => {
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: diag, ...DEUDA });
  assert.equal(v.veredicto, "descuadre-explicable");
  assert.equal(v.direccion, "falta");
  assert.equal(v.clase, "credito-sin-capturar");
  assert.equal(v.residual_centavos, -6000, "el residual se persiste (interno)");
});

test("§B10.2 — descuadre MUDO (sin clase diagnosticada) ⇒ BLOQUEA (no se tipifica a ciegas)", () => {
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: null, ...DEUDA });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "diagnostico-ausente");
});

test("§B10.3 — identidad interna ROTA ⇒ BLOQUEA (guarda 1 primero, aunque haya diagnóstico)", () => {
  const v = veredictoIngesta({ totales: totRota, verif: descuadreFalta, diagnostico: diag, ...DEUDA });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "identidad-interna-rota");
});

test("§B10 — dirección del diagnóstico ≠ dirección del cuadre ⇒ BLOQUEA (incoherente)", () => {
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: { direccion: "sobra", clase: "x" }, ...DEUDA });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "direccion-inconsistente");
});

test("§B10.4 — re-verificación: residual ALMACENADO torcido (el extract cambió) ⇒ ROJO", () => {
  const almacenado = { tipo: "descuadre-explicable", direccion: "falta", residual_centavos: -6000 };
  assert.equal(reVerificarTipificado(almacenado, -6000).estado, "tipificado-estable", "mismo residual ⇒ estable");
  assert.equal(reVerificarTipificado(almacenado, -6001).estado, "rota", "residual distinto ⇒ el extract cambió bajo el tipo");
});

test("§B10.5 — cura aplicada (el cuadre pasa a OK) ⇒ el veredicto TRANSICIONA a `ok`", () => {
  const curado = { verificable: true, ok: true, direccion: "cuadra", delta_centavos: 0 };
  const v = veredictoIngesta({ totales: totOK, verif: curado, diagnostico: diag, ...DEUDA });
  assert.equal(v.veredicto, "ok", "una cura convierte descuadre-explicable → ok");
});

test("§B10 — diagnosticoDelReporte deriva {direccion, clase} del sub-chequeo; descuadre MUDO ⇒ null", () => {
  const subFalta = { cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "falta" };
  assert.deepEqual(diagnosticoDelReporte(descuadreFalta, subFalta), { direccion: "falta", clase: "pagos-falta" });
  const subCompensado = { cargosDetalle_vs_nuevosCargos: "sobra", pagosDetalle_vs_pagosResumen: "falta" };
  assert.deepEqual(diagnosticoDelReporte(descuadreFalta, subCompensado), { direccion: "falta", clase: "cargos-sobra+pagos-falta" });
  // MUDO: sub-chequeo que no explica (ambos cuadra) ⇒ null ⇒ §B10 bloquea
  assert.equal(diagnosticoDelReporte(descuadreFalta, { cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "cuadra" }), null);
  assert.equal(diagnosticoDelReporte(descuadreFalta, null), null, "sin sub-chequeo (perfil sin composición) ⇒ mudo");
  assert.equal(diagnosticoDelReporte({ verificable: true, ok: true, direccion: "cuadra" }, subFalta), null, "cuadra ⇒ no hay diagnóstico");
});

test("§B10 — pipeline: diagnosticoDelReporte → veredictoIngesta tipifica el descuadre diagnosticado", () => {
  const sub = { cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "falta" };
  const d = diagnosticoDelReporte(descuadreFalta, sub);
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: d, ...DEUDA });
  assert.equal(v.veredicto, "descuadre-explicable");
  assert.equal(v.clase, "pagos-falta");
});

// ─── SPEC-F2§B10 fork A1 (recibo 0078): el gate a `ok` es EXACTO (delta 0), no por tolerancia ───
// El Feb de §B5 Q1: crédito FX mal firmado, residuo ≤50¢ que la tolerancia de verificarContraTotales
// tapaba (verif.ok=true) mientras E1-exacto lo delataba como `rota`. A1 lo tipifica en vez de dejarlo
// pasar como `ok` liso (⇒ E1/E2 rota-alarmista sin tipo persistido).
// SABOTAJE (verificado en disco): revertir el gate exacto a `verif.ok` ⇒ el fixture Feb vuelve a `ok`
// y diagnosticoDelReporte devuelve null ⇒ los dos tests A1 ROJOS.

// verif.ok=true por tolerancia (≤50¢) pero delta EXACTO ≠ 0 y con dirección — el caso Feb.
const febTolerado = { verificable: true, ok: true, direccion: "falta", delta_centavos: -30 };
const subFebCompensado = { cargosDetalle_vs_nuevosCargos: "sobra", pagosDetalle_vs_pagosResumen: "falta" };

test("§B10-A1 — descuadre ≤tolerancia pero delta≠0 (Feb) con diagnóstico ⇒ TIPIFICA, no `ok` liso", () => {
  const d = diagnosticoDelReporte(febTolerado, subFebCompensado);
  assert.deepEqual(d, { direccion: "falta", clase: "cargos-sobra+pagos-falta" }, "el gate exacto SÍ diagnostica el residuo tolerado");
  const v = veredictoIngesta({ totales: totOK, verif: febTolerado, diagnostico: d, ...DEUDA });
  assert.equal(v.veredicto, "descuadre-explicable", "con el gate de tolerancia viejo daría `ok` — ese era el bug de §B5 Q1");
  assert.equal(v.direccion, "falta");
  assert.equal(v.residual_centavos, -30, "el residual exacto se persiste (lo vigila la guarda 4)");
});

test("§B10-A1 — el cuadre EXACTO (delta 0) sigue `ok` y sin diagnóstico (los verde-lisos no se mueven)", () => {
  const exacto = { verificable: true, ok: true, direccion: "cuadra", delta_centavos: 0 };
  assert.equal(diagnosticoDelReporte(exacto, subFebCompensado), null, "delta 0 ⇒ no hay nada que diagnosticar");
  assert.equal(veredictoIngesta({ totales: totOK, verif: exacto, diagnostico: null, ...DEUDA }).veredicto, "ok");
});

test("§B10-A1 — residuo tolerado pero MUDO (sin lado del sub-chequeo) ⇒ bloquea (fail-closed, no `ok` a ciegas)", () => {
  const mudo = { cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "cuadra" };
  assert.equal(diagnosticoDelReporte(febTolerado, mudo), null);
  const v = veredictoIngesta({ totales: totOK, verif: febTolerado, diagnostico: null, ...DEUDA });
  assert.equal(v.veredicto, "bloquea", "un residuo ≠0 que nadie explica no pasa como verde — lo mira el titular");
  assert.equal(v.motivo, "diagnostico-ausente");
});

// ─── EL MENSAJE (recibo 0121) — el motivo al frente, el pie donde no se lea como diagnóstico ───
// El rechazo traía DOS tokens entre corchetes en la MISMA línea; el segundo era el pie de §B10 y
// para una cuenta salía SIEMPRE. Se leyó como el diagnóstico, y con eso se acusó al banco del
// capitán de imprimir totales inconsistentes. Era falso. Acá se fija la redacción, no la lógica.

const corchetes = (s) => s.match(/\[[^\]]*\]/g) || [];

test("mensaje — la línea del RECHAZO lleva UN token entre corchetes y ES el motivo", () => {
  const lineas = lineasDeRechazoPorDescuadre({
    programa: "ingesta-pdf", n: 33, direccion: "falta", motivoB10: "tipificacion-sin-calibrar-para-activo",
  });
  assert.deepEqual(corchetes(lineas[0]), ["[descuadre-contra-totales]"],
    "un solo token entre corchetes: dos hacen que gane el último, que es el pie");
  assert.match(lineas[0], /^ingesta-pdf: RECHAZADO — \[descuadre-contra-totales\] /, "el motivo va AL FRENTE");
});

test("mensaje — el pie de §B10 NO viaja en la línea del motivo, y se declara que no es la causa", () => {
  const motivoB10 = "tipificacion-sin-calibrar-para-activo";
  const lineas = lineasDeRechazoPorDescuadre({ programa: "ingesta-pdf", n: 33, direccion: "falta", motivoB10 });
  assert.equal(lineas.length, 2, "el pie tiene su PROPIA línea");
  assert.ok(!lineas[0].includes(motivoB10), "el motivo de §B10 no puede aparecer en la línea del rechazo");
  assert.ok(!lineas[0].includes("§B10"), "ni la mención: la línea del rechazo habla de UNA cosa");
  assert.match(lineas[1], /NO es el motivo del rechazo/, "la nota lo dice con todas sus letras");
  assert.deepEqual(corchetes(lineas[1]), [], "el pie NO usa la sintaxis de motivo — así no se puede confundir");
  assert.match(lineas[1], /la cadena de saldo localiza el residuo/, "explica por qué una cuenta se cura en vez de tipificarse");
  assert.match(lineas[1], /§DL, sh ops\/dev\/corregir\.sh ver <emisor> <mes>/, "nombra la doble lectura y su puerta concreta");
  assert.match(lineas[1], /carril manual \(sh ops\/dev\/corregir\.sh manual <emisor> <mes>\)/, "nombra también la salida manual");
  assert.doesNotMatch(lineas[1], /sin calibrar/i, "la nota no invita a calibrar §B10 para una cuenta");
});

test("mensaje — sin pie de §B10 la línea del rechazo es la única, e igual de nombrada", () => {
  const lineas = lineasDeRechazoPorDescuadre({ programa: "ingesta-pdf", n: 5, direccion: "sobra" });
  assert.equal(lineas.length, 1);
  assert.deepEqual(corchetes(lineas[0]), ["[descuadre-contra-totales]"]);
});

test("mensaje — el delta sólo viaja si el llamador lo formateó (--montos); jamás se arma plata acá", () => {
  const sin = lineasDeRechazoPorDescuadre({ programa: "ingesta-pdf", n: 5, direccion: "sobra", delta: null });
  assert.ok(!sin[0].includes("delta="), "sin --montos no hay cifra en la salida");
  const con = lineasDeRechazoPorDescuadre({ programa: "ingesta-pdf", n: 5, direccion: "sobra", delta: "$1.23" });
  assert.match(con[0], /delta=\$1\.23/);
});

// ─── EL CABLEADO — que la convención salga del PERFIL, no de un default en la lib ─────────────
// `identidadInterna` es fail-closed sin convención, así que quitarla de un CLI no deja entrar
// nada; lo que hace es devolver el sistema a emitir un motivo que no describe el documento, que
// es el defecto entero. Se fija POR SINTAXIS, como el repo ya fija `dpiOcrDeArtefacto`.

test("cableado — los dos CLI le pasan a veredictoIngesta la convención DEL PERFIL", () => {
  const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
  for (const cli of ["ingesta-pdf.mjs", "re-veredicto.mjs"]) {
    const src = readFileSync(join(raiz, cli), "utf8");
    const llamada = /veredictoIngesta\(\{[^}]*\}\)/.exec(src);
    assert.ok(llamada, `${cli}: no se encontró la llamada a veredictoIngesta`);
    assert.match(llamada[0], /convencion:\s*perfil\.convencionSaldo/,
      `${cli}: la convención tiene que venir del perfil (SPEC-F1§A2), no de un default`);
    assert.ok(!/convencionSaldo\s*\|\|/.test(llamada[0]),
      `${cli}: un '|| "deuda"' acá es el defecto que el recibo 0121 cerró`);
  }
});

// ─── SPEC-F2§B10 (recibo 0130) — EL BLOQUE DE FLUJO QUE EL DOCUMENTO DECLARA ──────────────────
// Toda cifra de acá abajo es SINTÉTICA. El bloque: 1000 + (100 + 50 + 20) − 50 = 1120, y
// 1120 + 0 = 1120. El PIE del detalle mide otro alcance (150), que es el defecto real.

const RESUMEN_OK = {
  forma: "bbva", anterior: 100000, cargos: [10000, 5000, 2000], pagos: 5000,
  saldo_regular: 112000, saldo_a_meses: null, saldo_cierre: 112000,
};

test("§B10 — identidadDelResumen: el periodo cierra y los saldos suman el total", () => {
  assert.deepEqual(identidadDelResumen(RESUMEN_OK), { verde: true });
  // `saldo_a_meses` presente ⇒ participa; la forma revolvente es el caso degradado, no el único.
  assert.deepEqual(
    identidadDelResumen({ ...RESUMEN_OK, saldo_a_meses: 30000, saldo_cierre: 142000 }),
    { verde: true },
  );
});

test("§B10 — DOS ecuaciones, DOS motivos: no se comparten nombre", () => {
  assert.equal(identidadDelResumen({ ...RESUMEN_OK, pagos: 9999 }).motivo, "identidad-interna-rota",
    "el FLUJO del periodo no cierra: eso sí dice algo del documento");
  assert.equal(identidadDelResumen({ ...RESUMEN_OK, saldo_cierre: 999999 }).motivo, "saldos-del-bloque-no-suman",
    "el flujo cierra pero los dos saldos no dan el total: es otra rotura");
  assert.equal(identidadDelResumen({ ...RESUMEN_OK, anterior: null }).motivo, "resumen-incompleto");
  assert.equal(identidadDelResumen(null).motivo, "resumen-incompleto");
});

test("§B10 — con `resumen` la guarda 1 juzga EL BLOQUE, no los cuatro campos del cuadre", () => {
  // Éste es el caso REAL de 2025-12/2026-01/2026-04: los cuatro campos del cuadre NO cierran
  // (1000 − 50 + 150 ≠ 1120) porque `cargos` sale del pie del detalle y `saldo_cierre` del
  // resumen. La ecuación de esos cuatro no es una identidad del documento: es una coincidencia.
  const totales = {
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 112000, saldo_a_meses: null,
    resumen: RESUMEN_OK, resumen_motivo: null,
  };
  assert.equal(identidadInternaVerde({ ...totales, resumen: undefined }, DEUDA), false,
    "CONTROL: sin el bloque, los cuatro campos mezclados dan el motivo FALSO de siempre");
  assert.deepEqual(identidadInterna(totales, DEUDA), { verde: true, convencion: "deuda" },
    "con el bloque, la identidad es VERDE — el banco NO imprime totales inconsistentes");
});

test("§B10 — `resumen: null` es CIEGO y fail-closed: no se cae al camino de los cuatro campos", () => {
  const totales = { ...totOK, resumen: null, resumen_motivo: "resumen-sin-cierre-de-bloque" };
  assert.deepEqual(identidadInterna(totales, DEUDA), { verde: false, motivo: "resumen-no-legible" });
  assert.equal(identidadInternaVerde(totOK, DEUDA), true,
    "CONTROL: los MISMOS cuatro campos, sin la clave, siguen entrando por el camino de siempre");
});

test("§B10 — concordanciaConElPie nombra el LADO que no concuerda", () => {
  assert.deepEqual(concordanciaConElPie(RESUMEN_OK, { cargos: 17000, pagos: 5000 }), { concuerda: true, lados: [] });
  assert.deepEqual(concordanciaConElPie(RESUMEN_OK, { cargos: 15000, pagos: 5000 }), { concuerda: false, lados: ["cargos"] });
  assert.deepEqual(concordanciaConElPie(RESUMEN_OK, { cargos: 17000, pagos: 1 }), { concuerda: false, lados: ["pagos"] });
  assert.deepEqual(concordanciaConElPie(RESUMEN_OK, { cargos: 1, pagos: 1 }), { concuerda: false, lados: ["cargos", "pagos"] });
});

test("§B10 guarda 2c — el pie y el resumen que no concuerdan NO tipifican, y el motivo es CIERTO", () => {
  const totales = {
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 112000, saldo_a_meses: null,
    resumen: RESUMEN_OK, resumen_motivo: null,
  };
  const v = veredictoIngesta({
    totales, verif: { verificable: true, ok: false, direccion: "sobra", delta_centavos: 1000 },
    diagnostico: { direccion: "sobra", clase: "pagos-sobra" }, convencion: "deuda",
  });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "pie-y-resumen-no-concuerdan");
  assert.deepEqual(v.lados, ["cargos"]);
});

test("§B10 guarda 2c — va DESPUÉS del gate a `ok`: un mes que CUADRA EXACTO sigue entrando", () => {
  // Es la misma razón que 2b (recibo 0121): los meses de bbva que ya están en el ledger
  // entraron cuadrando exacto, y esta guarda no puede sacarlos.
  const totales = {
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 112000, saldo_a_meses: null,
    resumen: RESUMEN_OK, resumen_motivo: null,
  };
  const v = veredictoIngesta({
    totales, verif: { verificable: true, ok: true, direccion: "cuadra", delta_centavos: 0 },
    diagnostico: null, convencion: "deuda",
  });
  assert.deepEqual(v, { veredicto: "ok" }, "el pie no concuerda con el resumen y AUN ASÍ entra: cuadró exacto");
});

// ─── SPEC-F2§B10 (decisión del dueño, 2026-09-11; recibo 0135) — bbva NO tipifica ────────────
// 2d es la hermana de 2b: §B10 se calibró sobre la composición de AMEX, y bbva no declara tabla
// de composición de movimientos — la `clase` que emitiría la guarda 3 no nombra NINGUNA clase
// real, es la dirección del residuo redicha. Un descuadre de bbva que pase 2c (pie == resumen)
// queda FUERA con motivo nombrado, jamás tipificado. Sin 2d, el primer test de abajo TIPIFICARÍA.

// totales de bbva con pie == resumen: la identidad sale del BLOQUE (verde), 2c no frena (lados
// vacíos) y AUN ASÍ el descuadre no debe tipificar. Toda cifra es SINTÉTICA.
const bbvaPieIgualResumen = {
  saldo_anterior: 100000, pagos: 5000, cargos: 17000, saldo_cierre: 112000, saldo_a_meses: null,
  resumen: RESUMEN_OK, resumen_motivo: null,
};

test("§B10 guarda 2d — un descuadre de bbva con pie == resumen NO tipifica: queda fuera nombrado", () => {
  // Control: sin el freno de 2c, este es EXACTAMENTE el caso que hoy llegaría a tipificarse.
  assert.deepEqual(concordanciaConElPie(RESUMEN_OK, bbvaPieIgualResumen), { concuerda: true, lados: [] },
    "el pie mide lo mismo que el resumen, así que 2c NO frena acá");
  const caso = (perfil) => veredictoIngesta({
    totales: bbvaPieIgualResumen,
    verif: { verificable: true, ok: false, direccion: "sobra", delta_centavos: 1000 },
    diagnostico: { direccion: "sobra", clase: "cargos-sobra" },
    convencion: "deuda",
    perfil,
  });
  const v = caso("bbva");
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "tipificacion-sin-calibrar-para-bbva");
  // EL MOTIVO NOMBRA AL PERFIL QUE LO DISPARÓ, y no a `bbva` escrito a mano: desde que `hsbc`
  // declara su bloque CONDUSEF (§H1) hay DOS perfiles que entran por acá, y un motivo que
  // dijera «para-bbva» sobre un estado de HSBC sería la misma clase de motivo FALSO que el
  // recibo 0121 encontró en la guarda 1.
  assert.equal(caso("hsbc").motivo, "tipificacion-sin-calibrar-para-hsbc");
  // Y toda la familia tiene glosa: un kebab suelto enseña a ignorar la línea.
  assert.ok(glosaDeMotivo("tipificacion-sin-calibrar-para-hsbc"));
  assert.ok(glosaDeMotivo(caso(null).motivo), "sin perfil declarado se nombra la CONDICIÓN, con glosa");
});

test("§B10 guarda 2d — va DESPUÉS del gate a `ok`: un mes de bbva que CUADRA exacto sigue verde", () => {
  const v = veredictoIngesta({
    totales: bbvaPieIgualResumen,
    verif: { verificable: true, ok: true, direccion: "cuadra", delta_centavos: 0 },
    diagnostico: null,
    convencion: "deuda",
  });
  assert.deepEqual(v, { veredicto: "ok" }, "es como entraron los meses de bbva que ya están en el ledger");
});

test("§B10 guarda 2d — va DESPUÉS de 2c: un bbva con pie ≠ resumen conserva el motivo de 2c", () => {
  const pieDistinto = { ...bbvaPieIgualResumen, cargos: 15000 };
  const v = veredictoIngesta({
    totales: pieDistinto,
    verif: { verificable: true, ok: false, direccion: "falta", delta_centavos: -2000 },
    diagnostico: { direccion: "falta", clase: "cargos-falta" },
    convencion: "deuda",
  });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "pie-y-resumen-no-concuerdan", "2026-04 queda fuera por la MISMA puerta de antes");
  assert.deepEqual(v.lados, ["cargos"]);
});

test("§B10 guarda 2d — un perfil SIN `resumen` (amex) sigue tipificando con sus clases: 2d no lo toca", () => {
  // `totOK` no lleva la clave `resumen`, así que 2d no muerde: el camino de la tarjeta con tabla
  // de composición queda exactamente como estaba.
  const v = veredictoIngesta({ totales: totOK, verif: descuadreFalta, diagnostico: diag, ...DEUDA });
  assert.equal(v.veredicto, "descuadre-explicable");
  assert.equal(v.clase, "credito-sin-capturar");
});

test("§B10 — el conjunto que puede tipificarse sólo ENCOGE: la condición nueva IMPLICA la vieja", () => {
  // La vieja era `residuo(cargos) == residuo(pagos)` (los dos lados se restan en la ecuación de
  // cuatro campos); la nueva es `residuo(cargos) == 0 ∧ residuo(pagos) == 0`. Por álgebra la
  // segunda implica la primera, así que ningún mes puede EMPEZAR a entrar por este cambio. Se
  // fija por test para que nadie lo "afine" y lo invierta. De paso: el caso que la vieja dejaba
  // pasar y la nueva no son los DOS ERRORES QUE SE CANCELAN (recibo 0126).
  let cancelados = 0;
  for (const dCargos of [-2000, -1, 0, 1, 2000]) {
    for (const dPagos of [-2000, -1, 0, 1, 2000]) {
      const totales = {
        saldo_anterior: RESUMEN_OK.anterior,
        cargos: RESUMEN_OK.cargos.reduce((a, b) => a + b, 0) + dCargos,
        pagos: RESUMEN_OK.pagos + dPagos,
        saldo_cierre: RESUMEN_OK.saldo_cierre,
        saldo_a_meses: null,
      };
      // La ecuación VIEJA, tal cual la corría `ECUACIONES.deuda` sobre los cuatro campos.
      const vieja = ECUACIONES.deuda.residuo(totales, 0) === 0;
      const nueva = concordanciaConElPie(RESUMEN_OK, totales).concuerda;
      if (nueva) assert.equal(vieja, true, `la nueva no puede admitir lo que la vieja bloqueaba (${dCargos}/${dPagos})`);
      if (vieja && !nueva) cancelados++;
    }
  }
  assert.ok(cancelados > 0, "y sí existen casos que la vieja bendecía y la nueva no: dos errores que se cancelaban");
});

// ─── EL MOTIVO NOMBRA LA CAUSA, NO REPITE LA INCÓGNITA (recibo 0133) ──────────────────────────
// `pie-y-resumen-no-concuerdan` decía "no se sabe si al detalle le falta una fila o si el pie
// totaliza otro alcance": verdadero cuando se escribió, y VACÍO — deja la causa como incógnita, y
// un motivo así se vuelve a leer como daño de lectura. Ya se sabe: el pie totaliza su tabla
// entera, así que cuenta COMPLETA la compra nueva a meses del periodo, y el bloque sólo su
// PARCIALIDAD. Medido 8 de 8 (la divergencia iguala la Σ de los renglones «a N msi», y es cero en
// los meses sin compra nueva a meses). Esto fija el TEXTO; la guarda y su tolerancia no se tocan.

test("glosa — `pie-y-resumen-no-concuerdan` nombra la compra a meses, no una incógnita", () => {
  const glosa = glosaDeMotivo("pie-y-resumen-no-concuerdan");
  assert.ok(glosa, "el motivo tiene glosa");
  assert.match(glosa, /pie/i, "nombra el PIE, que totaliza su tabla entera");
  assert.match(glosa, /a meses/, "y la compra a meses, que es lo que cuentan distinto");
  assert.match(glosa, /parcialidad/i, "la palabra que separa las dos medidas");
  assert.match(glosa, /diferimiento/i, "y dice qué clase de hecho es: contabilidad, no lectura");
  // Y desde §H1 la guarda tiene un SEGUNDO perfil: en hsbc el bloque del periodo cuenta además
  // intereses, IVA y comisiones, que tampoco son filas del detalle. Una glosa que sólo nombrara
  // la compra a meses mandaría a buscar un diferimiento donde lo que sobra son cargos financieros.
  assert.match(glosa, /intereses/i, "nombra también los componentes que no son filas");
});

test("glosa — la redacción vieja, verdadera y muda, NO puede volver", () => {
  const glosa = glosaDeMotivo("pie-y-resumen-no-concuerdan");
  assert.ok(!/no se sabe si al detalle le falta una fila/.test(glosa),
    "dejar la causa como incógnita es lo que hacía que el motivo se leyera como daño de lectura");
});

// ─── LA GLOSA DICE LO QUE SABE, Y NO DICTAMINA SOBRE EL DOCUMENTO (recibo 0206) ───────────────
// 0133 le dio la causa al motivo y de paso le dio un VEREDICTO: cerraba con «no daño de lectura ni
// un documento inconsistente». Eso el sub-chequeo no lo puede saber — lo único que sabe es que, con
// alcances distintos, NO PUDO LOCALIZAR el residuo contra el pie. «No lo pude ubicar» y «no lo hay»
// son la distinción `ciego`/`vacía`, fundidas en una frase.
//
// Y la frase absolvía sobre el mes equivocado: MEDIDO sobre los 8 estados de bbva (2026-09-24),
// esta guarda NO rechaza ninguno — la divergencia pie↔bloque está en cuatro y los cuatro entran
// `ok`, porque el gate a `ok` corre antes. A 2c sólo llega un mes que YA falló el cuadre, y su
// residuo es otro, independiente y SIN diagnosticar. O sea que el único lector que llega a leer
// esta glosa es justo el que NO debe salir tranquilo.

test("glosa — `pie-y-resumen-no-concuerdan` declara que NO dictamina sobre el documento", () => {
  const glosa = glosaDeMotivo("pie-y-resumen-no-concuerdan");
  assert.match(glosa, /no pudo localizar|no localiz/i,
    "lo ÚNICO que el sub-chequeo sabe: que no pudo ubicar el residuo contra el pie");
  assert.match(glosa, /no dictamina|no dice que est|falta información|falta informacion/i,
    "y tiene que DECIR que no es un veredicto sobre el documento");
  assert.match(glosa, /sin explicar|falta información|falta informacion/i,
    "quien la lee sale sabiendo que le falta información, no que tenga un dictamen");
});

test("glosa — la frase EXCULPATORIA no puede volver: absolvía al documento sin poder saberlo", () => {
  const glosa = glosaDeMotivo("pie-y-resumen-no-concuerdan");
  // La redacción literal de 0133. Es la que indujo la lectura «el estado está sano».
  assert.ok(!/no daño de lectura ni un documento inconsistente/.test(glosa),
    "el sub-chequeo no puede absolver al documento: sólo sabe que no localizó el residuo");
  // Y la forma general, por si vuelve con otras palabras: una absolución NO puede ir sin su negación.
  // `descarta` sólo se admite negado («no descarta …»); una afirmación pelada es el defecto.
  const absuelveSinNegar = /(?<!no\s)(?<!ni\s)descarta\s+(el\s+)?daño de lectura/i.test(glosa);
  assert.ok(!absuelveSinNegar, "ni con otras palabras: nada acá descarta el daño de lectura");
});

test("glosa — el motivo EMITIDO no cambia: la guarda bloquea lo mismo, sólo DICE otra cosa", () => {
  const desconcuerda = {
    saldo_anterior: RESUMEN_OK.anterior,
    cargos: RESUMEN_OK.cargos.reduce((a, b) => a + b, 0) + 7000, // el pie cuenta de más: la compra diferida
    pagos: RESUMEN_OK.pagos,
    saldo_cierre: RESUMEN_OK.saldo_cierre,
    saldo_a_meses: null,
    resumen: RESUMEN_OK,
  };
  assert.equal(concordanciaConElPie(RESUMEN_OK, desconcuerda).concuerda, false, "el freno sigue mordiendo");
  const v = veredictoIngesta({
    totales: desconcuerda,
    verif: { verificable: true, ok: false, direccion: "sobra", delta_centavos: 7000 },
    diagnostico: { direccion: "sobra", clase: "cargos-sobra" },
    convencion: "deuda",
  });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "pie-y-resumen-no-concuerdan", "el motivo es el mismo de siempre");
  // y la causa llega hasta la salida: la nota del rechazo, en su línea y sin corchetes.
  const lineas = lineasDeRechazoPorDescuadre({
    programa: "ingesta-pdf", n: 63, direccion: "sobra", motivoB10: "pie-y-resumen-no-concuerdan",
  });
  assert.match(lineas[1], /parcialidad/i, "la causa no se queda en el catálogo");
  assert.deepEqual(corchetes(lineas[1]), [], "y sigue sin usar la sintaxis de motivo");
});
