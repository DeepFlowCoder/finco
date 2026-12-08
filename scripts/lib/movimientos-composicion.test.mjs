// Tests de composición de movimientos — SPEC-F2§B3b. Clasificador por ancla + composición
// declarada. Fixtures sintéticas (paginas a mano), :memory:-free. Correr:
//   node --test scripts/lib/movimientos-composicion.test.mjs
//
// SABOTAJE (verificado en disco): apagar la regla de la clase pago/credito (los pagos vuelven a
// firmarse −1 como cargo) ⇒ el descuadre VUELVE — en fixture (§B3b.1) y en al menos un real
// (2026-07, el único que cuadra).

import { test } from "node:test";
import assert from "node:assert/strict";
import { clasificar, componer, subChequeoComposicion, canarioCR, canarioMarcadoresCR } from "./movimientos-composicion.mjs";
import { extraerMovimientos, verificarContraTotales, contarMarcadoresCR, clasificarMarcadoresCR, esCreditoSinDia, PERFILES } from "./pdf-estado.mjs";

// paginas sintéticas: cada fila = [texto,...] en una banda-y; x creciente. Día en el token 0.
function paginas(rows) {
  const palabras = [];
  rows.forEach((toks, i) => {
    const y = 100 + i * 20;
    toks.forEach((t, j) => palabras.push({ x: 20 + j * 40, y, x2: 20 + j * 40 + 30, texto: t }));
  });
  return [{ numero: 1, palabras }];
}
const REGLAS = PERFILES.amex.composicionMovimientos;
const extra = (rows) => extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: PERFILES.amex, corte: 19 });

test("clasificar: por ancla, primera regla; default catch-all; sin default ⇒ sin-clasificar", () => {
  assert.equal(clasificar("gracias por su pago", REGLAS).clase, "pago/credito");
  assert.equal(clasificar("mercadopago imypet monterrey", REGLAS).clase, "transaccion-comun"); // NO pago
  assert.equal(clasificar("iva comision", REGLAS).clase, "cargo-financiero");
  assert.equal(clasificar("cualquier comercio", REGLAS).clase, "transaccion-comun"); // default
  const sinDefault = REGLAS.filter((r) => r.ancla != null);
  assert.equal(clasificar("cualquier comercio", sinDefault).clase, "sin-clasificar");
});

test("§B3b.1 — pago/abono se firma +1 ⇒ la ecuación cuadra; con la firma vieja (−1) ⇒ descuadre", () => {
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["06", "GRACIAS", "POR", "SU", "PAGO", "50.00"]];
  const r = extra(rows);
  assert.equal(r.ok, true);
  const pago = r.filas.find((f) => f.clase === "pago/credito");
  assert.equal(pago.monto_centavos, 5000); // +1 crédito
  const totales = { verificable: true, cargos: 10000, pagos: 5000 };
  assert.equal(verificarContraTotales(r.filas, totales).ok, true); // Σ = -10000 + 5000 = -5000 = declarado

  // SABOTAJE en test: apagar la regla pago (firma −1 como cargo) ⇒ descuadre
  const saboteado = { ...PERFILES.amex, composicionMovimientos: REGLAS.map((x) => (x.clase === "pago/credito" ? { ...x, firma: -1 } : x)) };
  const rs = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: saboteado, corte: 19 });
  assert.equal(verificarContraTotales(rs.filas, totales).ok, false); // el pago como cargo rompe el cuadre
});

test("§B3b.1b — los créditos de amex/Amex2 (`pago recibido`, `credito por redencion`) se firman +1; el cargo 'servicio de facturacion por redencion' NO", () => {
  // Las dos etiquetas de crédito del adicional (recibo 0094 las atribuyó a MSI; son créditos reales
  // mal firmados). El ancla NO lleva /redencion/ suelto: 'servicio de facturacion por redencion' es
  // cargo/cero, y clasificarlo crédito sería el bug §B3d de la rama que casi-matchea.
  assert.equal(clasificar("pago recibido gracias", REGLAS).clase, "pago/credito");
  assert.equal(clasificar("credito por redencion mr", REGLAS).clase, "pago/credito");
  assert.equal(clasificar("servicio de facturacion por redencion mr", REGLAS).clase, "transaccion-comun");
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["06", "PAGO", "RECIBIDO", "GRACIAS", "50.00"]];
  const r = extra(rows);
  assert.equal(r.filas.find((f) => f.clase === "pago/credito").monto_centavos, 5000);
  assert.equal(verificarContraTotales(r.filas, { verificable: true, cargos: 10000, pagos: 5000 }).ok, true);
});

test("§B3b.2 — fila subtotal ⇒ EXCLUIDA con nombre (aparece en el reporte, no desaparece)", () => {
  const rows = [["05", "COMPRA", "100.00"], ["07", "TOTAL", "DE", "LAS", "TRANSACCIONES", "30.00"]];
  const r = extra(rows);
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 1); // el subtotal NO es movimiento
  assert.equal(r.meta.excluidas, 1);
  assert.equal(r.meta.excluidas_por_clase["subtotal-capturado"], 1);
  assert.equal(r.meta.composicion.porClase["subtotal-capturado"].accion, "excluir");
});

test("§B3b.3 — FX con dos importes ⇒ toma el MXN (último), no por posición ciega", () => {
  // "USD 10.00 ... MN 200.00" — el MXN va último (columna derecha); probado en el documento
  const rows = [["08", "COMERCIO", "USD", "10.00", "MN", "200.00"]];
  const r = extra(rows);
  assert.equal(r.ok, true);
  assert.equal(r.filas[0].clase, "moneda-extranjera");
  assert.equal(r.filas[0].monto_centavos, -20000); // el MXN (200.00), NO el USD (10.00 ⇒ -1000)
});

test("§B3b.4 — cargo-financiero se INCLUYE con −1 (composición probada: dentro de nuevos_cargos)", () => {
  const rows = [["05", "COMPRA", "100.00"], ["09", "IVA", "COMISION", "15.00"]];
  const r = extra(rows);
  const fin = r.filas.find((f) => f.clase === "cargo-financiero");
  assert.equal(fin.monto_centavos, -1500); // incluido como cargo
  // el sub-chequeo es el que lo prueba contra nuevos_cargos
  const sub = subChequeoComposicion(r.filas, { verificable: true, cargos: 11500, pagos: 0 });
  assert.equal(sub.cargosDetalle_vs_nuevosCargos, "cuadra"); // 10000+1500 == 11500
});

test("§B3b.5 — clase sin regla declarada ⇒ NO-VERIFICABLE honesto (no adivina)", () => {
  const sinDefault = { ...PERFILES.amex, composicionMovimientos: REGLAS.filter((x) => x.ancla != null) };
  const r = extraerMovimientos(paginas([["05", "COMERCIO", "RARO", "100.00"]]), { periodo: "2026-07", perfil: sinDefault, corte: 19 });
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, "clase-sin-regla");
});

test("§B3b.6 — generico intacto: firma uniforme, sin composición", () => {
  const r = extraerMovimientos(paginas([["05", "COMPRA", "100.00"]]), { periodo: "2026-07", perfil: PERFILES.generico, corte: 19 });
  assert.equal(r.ok, true);
  assert.equal(r.filas[0].monto_centavos, -10000); // signo -1 uniforme del perfil
  assert.equal(r.filas[0].clase, undefined); // generico no clasifica
  assert.equal(r.meta.composicion, undefined);
});

// ── SPEC-F2§B3d — la clase "a diferir" es CRÉDITO; el ancla que casi-matchea muere en silencio ──
// SABOTAJE (verificado en disco): firmar credito-diferimiento como cargo (−1) ⇒ el descuadre
// VUELVE en el fixture §B3d.1 y en un real (2026-02, que hoy cuadra).

test("§B3d.1 — fila 'a diferir' ⇒ clase crédito ⇒ cuadra; con el ancla vieja /diferid/ ⇒ default y descuadra", () => {
  // compra completa (cargo) + monto a diferir (crédito que netea 2/3); queda el 1/3 = nuevos_cargos
  const rows = [["05", "COMPRA", "GRANDE", "900.00"], ["06", "MONTO", "A", "DIFERIR", "MESES", "600.00"]];
  const r = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: PERFILES.amex, corte: 19 });
  const dif = r.filas.find((f) => f.clase === "credito-diferimiento");
  assert.ok(dif, "la fila 'a diferir' se clasifica credito-diferimiento");
  assert.equal(dif.monto_centavos, 60000); // +1 crédito
  const totales = { verificable: true, cargos: 30000, pagos: 0 }; // el 1/3 = 900-600 = 300
  assert.equal(verificarContraTotales(r.filas, totales).ok, true); // Σ = -90000 + 60000 = -30000 = declarado

  // el ancla VIEJA /diferid/ NO matchea "diferiR" ⇒ la fila cae a default (cargo −1) ⇒ descuadre.
  // (documenta la lección: una clase que casi-matchea muere en silencio)
  const viejo = { ...PERFILES.amex, composicionMovimientos: REGLAS.map((x) => (x.clase === "credito-diferimiento" ? { ...x, ancla: /diferid/ } : x)) };
  const rv = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: viejo, corte: 19 });
  assert.ok(!rv.filas.some((f) => f.clase === "credito-diferimiento"), "con /diferid/ la fila NO se clasifica crédito");
  assert.equal(verificarContraTotales(rv.filas, totales).ok, false); // cae a cargo ⇒ descuadre

  // SABOTAJE: firmar credito-diferimiento como cargo ⇒ descuadre vuelve
  const sab = { ...PERFILES.amex, composicionMovimientos: REGLAS.map((x) => (x.clase === "credito-diferimiento" ? { ...x, firma: -1 } : x)) };
  const rs = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: sab, corte: 19 });
  assert.equal(verificarContraTotales(rs.filas, totales).ok, false);
});

test("§B3d.2 — canario CR: token CR + cero filas credito-diferimiento ⇒ DIVERGENCIA (no silencio)", () => {
  // contarMarcadoresCR cuenta 'CR' salvo la leyenda
  assert.equal(contarMarcadoresCR(paginas([["05", "COMPRA", "100.00", "CR"]])), 1);
  assert.equal(contarMarcadoresCR(paginas([["CR", "CREDITO"]])), 0); // fila de leyenda: no cuenta
  // canario: hay marcador CR pero cero créditos clasificados ⇒ divergencia (advertencia)
  assert.equal(canarioCR(1, 0).divergencia, true);
  assert.equal(canarioCR(2, 2).divergencia, false);
});

// ─── SPEC-F2§B5 — el canario CR refinado: huérfano vs crédito NO capturado ───
const esMov = (tk) => PERFILES.amex.esMovimiento(tk);

test("§B5.1 — fila CR con IMPORTE que esMovimiento rechaza ⇒ credito_no_capturado ⇒ ALARMA", () => {
  // 'ABONO FX 500.00 CR': sin día inicial ⇒ esMovimiento false; tiene importe ⇒ crédito perdido.
  const m = clasificarMarcadoresCR(paginas([["ABONO", "FX", "500.00", "CR"]]), esMov);
  assert.equal(m.credito_no_capturado, 1);
  assert.equal(m.huerfano, 0);
  assert.equal(canarioMarcadoresCR(m, 0).alarma, true);
});

test("§B5.2 — token CR DESNUDO (sin importe), no-movimiento ⇒ huerfano, SIN alarma", () => {
  const m = clasificarMarcadoresCR(paginas([["CR"]]), esMov);
  assert.equal(m.huerfano, 1);
  assert.equal(m.credito_no_capturado, 0);
  assert.equal(canarioMarcadoresCR(m, 0).alarma, false);
});

test("§B5.3 — CR dentro de una fila-movimiento capturada (CR mid-fila, importe al final) ⇒ en_movimiento, SIN alarma", () => {
  const m = clasificarMarcadoresCR(paginas([["05", "COMPRA", "CR", "900.00"]]), esMov);
  assert.equal(m.en_movimiento, 1);
  assert.equal(m.credito_no_capturado, 0);
  assert.equal(canarioMarcadoresCR(m, 1).alarma, false);
});

test("§B5.4 — la fila de LEYENDA no cuenta en ninguna clase", () => {
  const m = clasificarMarcadoresCR(paginas([["CR", "CREDITO"]]), esMov);
  assert.equal(m.total, 0);
  assert.equal(canarioMarcadoresCR(m, 0).alarma, false);
});

test("§B5 SABOTAJE — borrar el chequeo de IMPORTE (todo CR no-mov ⇒ huerfano) APAGA la alarma real", () => {
  // el crédito perdido (fixture §B5.1) sólo alarma si el importe lo distingue del huérfano.
  const conImporte = clasificarMarcadoresCR(paginas([["ABONO", "FX", "500.00", "CR"]]), esMov);
  assert.equal(canarioMarcadoresCR(conImporte, 0).alarma, true, "con el chequeo de importe: alarma");
  // simular el bug: clasificar SIN mirar el importe ⇒ el crédito perdido pasa por huérfano ⇒ no alarma.
  const saboteado = { ...conImporte, huerfano: conImporte.huerfano + conImporte.credito_no_capturado, credito_no_capturado: 0 };
  assert.equal(canarioMarcadoresCR(saboteado, 0).alarma, false, "sin el chequeo: el crédito real se disfraza de huérfano y NO alarma");
});

test("§B5 — contraste con el viejo nCR≠nCred: marcadores huérfanos NO deben alarmar (el viejo sí divergía)", () => {
  // crédito capturado (importe al final) + su CR detached en fila propia + otro huérfano: como en lo real.
  const m = clasificarMarcadoresCR(paginas([["05", "GRACIAS", "POR", "SU", "PAGO", "50.00"], ["CR"], ["CR"]]), esMov);
  assert.equal(m.huerfano, 2);
  assert.equal(m.credito_no_capturado, 0);
  assert.equal(canarioCR(2, 1).divergencia, true, "el viejo grita divergencia por los huérfanos (nCR≠nCred)");
  assert.equal(canarioMarcadoresCR(m, 1).alarma, false, "el nuevo NO alarma: son marcadores huérfanos, no un crédito perdido");
});

// --- SPEC-F2§B8 — la fila-crédito sin día se captura (+1, fecha de corte) y hace cuadrar ---

// totales sintéticos a mano: verificarContraTotales sólo lee {verificable, cargos, pagos}.
const totalesSint = (cargos, pagos) => ({ verificable: true, cargos, pagos });

test("§B8 — esCreditoSinDia discrimina por FORMA: CR + un importe interior + sin DD", () => {
  assert.equal(esCreditoSinDia(["ABONO", "PARCIAL", "60.00", "CR"]), true, "la silueta de 2026-06");
  assert.equal(esCreditoSinDia(["05", "COMPRA", "100.00", "CR"]), false, "con DD ⇒ es un movimiento normal");
  assert.equal(esCreditoSinDia(["ABONO", "FX", "500.00", "1200.00", "CR"]), false, "dos importes ⇒ crédito FX (cura de Feb, no ésta)");
  assert.equal(esCreditoSinDia(["ABONO", "PARCIAL", "60.00"]), false, "sin CR ⇒ no es esta clase");
  assert.equal(esCreditoSinDia(["CR", "CREDITO"]), false, "la fila de leyenda no cuenta");
});

test("§B8.1 — VERDE: la fila-crédito sin día se captura +1, se fecha al corte, y la ecuación cuadra", () => {
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["ABONO", "PARCIAL", "60.00", "CR"]];
  const r = extra(rows);
  assert.equal(r.ok, true);
  const cred = r.filas.find((f) => f.clase === "credito-sin-dia");
  assert.ok(cred, "el crédito sin día entra al ledger");
  assert.equal(cred.monto_centavos, 6000, "CR = crédito ⇒ firma +1");
  assert.equal(cred.fecha, "2026-07-19", "sin día propio ⇒ fecha de corte del periodo");
  assert.equal(r.meta.creditos_sin_dia, 1);
  const v = verificarContraTotales(r.filas, totalesSint(10000, 6000), 50);
  assert.equal(v.ok, true);
  assert.equal(v.direccion, "cuadra", "con el crédito capturado, delta → 0");
});

test("§B8.2 — SABOTAJE (perfil sin la cura): el crédito se pierde ⇒ descuadre 'falta'", () => {
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["ABONO", "PARCIAL", "60.00", "CR"]];
  const perfilSinCura = { ...PERFILES.amex, capturaCreditoSinDia: false };
  const r = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: perfilSinCura, corte: 19 });
  assert.ok(!r.filas.some((f) => f.clase === "credito-sin-dia"), "sin la cura, no se rescata");
  assert.equal(r.meta.creditos_sin_dia ?? 0, 0);
  const v = verificarContraTotales(r.filas, totalesSint(10000, 6000), 50);
  assert.equal(v.ok, false, "el crédito perdido reabre el descuadre");
  assert.equal(v.direccion, "falta", "captura demasiado poco crédito ⇒ suma < declarado");
});

test("§B8.3 — el canario cierra el loop: capturada ⇒ benigna; sin la cura ⇒ vuelve a alarmar", () => {
  const pg = paginas([["ABONO", "PARCIAL", "60.00", "CR"]]);
  const conCura = clasificarMarcadoresCR(pg, esMov, esCreditoSinDia);
  assert.equal(conCura.credito_no_capturado, 0, "capturada por §B8 ⇒ ya no es un crédito perdido");
  assert.equal(conCura.capturado_sin_dia, 1);
  assert.equal(canarioMarcadoresCR(conCura, 0).alarma, false);
  // llamada legacy (sin el predicado): idéntica a §B5 — la fila sigue alarmando (preserva §B5.1).
  const legacy = clasificarMarcadoresCR(pg, esMov);
  assert.equal(legacy.credito_no_capturado, 1);
  assert.equal(canarioMarcadoresCR(legacy, 0).alarma, true, "sin la cura el canario re-alarma: captura y canario NO divergen");
});

test("§B8.4 — `generico` intacto: no rescata créditos sin día (la cura es amex-only)", () => {
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["ABONO", "PARCIAL", "60.00", "CR"]];
  const r = extraerMovimientos(paginas(rows), { periodo: "2026-07", perfil: PERFILES.generico });
  assert.ok(!r.filas.some((f) => f.clase === "credito-sin-dia"), "generico no tiene el flag ⇒ no captura");
});

test("§B9 poda — msi/diferido conserva su rama VIVA; 'a N meses' (normaliza a 'a meses') nunca fue msi (rama muerta, poda sum-neutral)", () => {
  assert.equal(clasificar("mensualidad", REGLAS).clase, "msi/diferido", "la rama viva /mensualidad/ sobrevive");
  // "a 3 meses" ⇒ ancla normalizada "a meses" (dígitos quitados): la rama /a \d+ meses/ jamás matcheó.
  assert.equal(clasificar("a meses", REGLAS).clase, "transaccion-comun", "la rama muerta podada no cambia clasificación");
});

test("§B8.5 — GUARD DURO DE FECHA: si el corte no resuelve una fecha válida en el ciclo ⇒ NO se captura (la alarma §B5 permanece)", () => {
  // corte 31 sobre febrero ⇒ 2026-02-31 no existe ⇒ fuera de ciclo ⇒ la cura NO inventa una fecha.
  const rows = [["05", "COMPRA", "UNO", "100.00"], ["ABONO", "PARCIAL", "60.00", "CR"]];
  const r = extraerMovimientos(paginas(rows), { periodo: "2026-02", perfil: PERFILES.amex, corte: 31 });
  assert.equal(r.meta.creditos_sin_dia ?? 0, 0, "sin fecha válida en ciclo, el crédito NO se captura");
  assert.ok(!r.filas.some((f) => f.clase === "credito-sin-dia"));
  // la fila sigue siendo un crédito perdido para el canario: la alarma permanece (no se calla con fecha inventada).
  const legacy = clasificarMarcadoresCR(paginas([["ABONO", "PARCIAL", "60.00", "CR"]]), esMov);
  assert.equal(canarioMarcadoresCR(legacy, 0).alarma, true);
  // SABOTAJE (verificado en disco, recibo 0070): quitar el guard (aceptar fecha fuera de ciclo) ⇒ este test captura ⇒ ROJO.
});
