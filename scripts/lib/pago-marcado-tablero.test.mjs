// FINC-218, part pago-marcado: what a mark leaves on the board's «Por decidir», on «Ya lo pagué» and on «Tu semana» when it
// covers only part of a payment, when the model cannot let it move the figure, when it belongs to a period that has gone by,
// and for each role. The full mark and its undo are the journey of `pago-marcado-recorrido.test.mjs`.
// Invented household only (tests/fixtures/tablero-hogar).
import test from "node:test";
import assert from "node:assert/strict";
import { conHogar, tarjetas } from "../../tests/herramientas/board-household.mjs";
import { textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { ver } from "./acciones/pagos-hechos.mjs";
import { pendienteDelPago } from "./pago-hecho.mjs";
import { openLedger, insertEstado, upsertAsercion, insertTransacciones } from "./ledger.mjs";

const token = (html) => /name="token" value="([0-9a-f]{64})"/.exec(html)?.[1];
async function marcar(app, campos, extra) {
  const sim = await app(extra)("POST", RUTAS.pagosSimular, campos);
  const g = await app(extra)("POST", RUTAS.pagosGuardar, { ...campos, token: token(sim.cuerpo) });
  assert.equal(g.codigo, 200);
}
const filaDePagos = (html, etiqueta) => textoVisible(html.split('<div class="mq-pago"').find((f) => f.includes(`<b>${etiqueta}</b>`)) ?? "");

test("exactly half of a payment marked keeps the other half due, with the amount left", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "4000" });
    const filas = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    const alfa = filas.find((t) => /Paga Alfa sint/.test(t));
    assert.ok(alfa, `Alfa is gone after half was marked: ${filas.join(" | ")}`);
    assert.match(alfa, /\$4,000 mín\. \$0/);
    assert.match(alfa, /ya marcaste \$4,000/);
    assert.doesNotMatch(alfa, /del estado de cuenta de sep 2026/, "what is left is a calculated figure, not the statement's");
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)), "half a payment is not done");
    const pagos = (await app()("GET", RUTAS.pagos)).cuerpo;
    assert.match(filaDePagos(pagos, "Alfa sint"), /Pagué el total/);
    assert.match(filaDePagos(pagos, "Alfa sint"), /ya marcaste \$4,000/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Te espera Vence Tarjeta · Alfa sint/);
  });
});

test("a mark the model cannot let move the figure (a refinancing whose loan does not exist) offers nothing as paid", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    db.prepare("INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, declarado_en, traspaso_de) VALUES (?,?,?,?,?,?,?)")
      .run("tarjeta", "Alfa sint", "2026-10-06", 800000, "otro", "2026-10-06", "Prestamo inexistente sint");
    db.close();
    const filas = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible);
    assert.ok(filas.some((t) => /Paga Alfa sint .*\$8,000/.test(t)), `the board hides Alfa for a mark that moves nothing: ${filas.join(" | ")}`);
    assert.ok(!filas.some((t) => /Pagaste Alfa sint/.test(t)));
    assert.match(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
  });
});

const PAREJA = "pareja@ejemplo.invalid";
const personas = (rol) => [{ login: "titular@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];
const juezDe = (rol) => { const lista = personas(rol); return (m, r, c) => ({ ok: juzgarPermisoHogar({ login: PAREJA, metodo: m, ruta: r, cuerpo: c }, lista).ok, clase: claseDeRuta(m, r, c) }); };

test("«Deshacer» follows the role: a role that can write keeps it, a read-only role loses the row, on the phone and in the Mac's pair face", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" });
    const html = (await app()("GET", RUTAS.tablero)).cuerpo;
    const caras = {
      phone: (rol) => caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol }, clase: juezDe(rol), enLaMac: false }),
      mac: (rol) => caraEnLaMac(html, { nombre: "Pareja sintética", rol, login: PAREJA, persona: "pareja" }),
    };
    for (const [donde, cara] of Object.entries(caras)) {
      const escritura = tarjetas(cara("escritura")).map(textoVisible).find((t) => /Pagaste Alfa sint/.test(t));
      assert.match(escritura ?? "", /Deshacer/, `a writing role loses «Deshacer» (${donde})`);
      assert.ok(!tarjetas(cara("lectura")).some((t) => /Pagaste Alfa sint/.test(textoVisible(t))), `a read-only role keeps the done row (${donde})`);
    }
  });
});

test("a partial mark leaves what is left, which is not what was marked", async () => {
  await conHogar(async ({ app }) => {
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "3000" });
    const alfa = tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible).find((t) => /Paga Alfa sint/.test(t));
    assert.match(alfa ?? "", /\$5,000 mín\. \$0/, "the board offers the $5,000 left");
    assert.match(alfa, /ya marcaste \$3,000/);
  });
});

const ABONO_SINT = "PAGO GRACIAS sint";
/** A statement of the card's folder whose last line is on 5 Oct, closing at `cierre` and holding one payment line of `abono` on `fecha`. */
function estadoConAbono(db, { cierre, abono, fecha, diferido = 100000 }) {
  const sha = "f".repeat(64);
  const e = insertEstado(db, { institucion: "bbva", periodo: "2026-10", archivo: "2026-10x.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-06T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha, descripcion: ABONO_SINT, monto_centavos: abono, moneda: "MXN" },
    { fecha: "2026-10-05", descripcion: "OXXO sint", monto_centavos: -10000, moneda: "MXN" },
  ], sha);
  upsertAsercion(db, { institucion: "bbva", periodo: "2026-10", convencion: "deuda", saldo_anterior_centavos: 900000, saldo_cierre_centavos: cierre, origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-10-06T00:00:00Z", saldo_a_meses_centavos: diferido });
}
const marcaDirecta = (db, fecha, centavos, capturada = "2026-10-06") => db.prepare("INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, declarado_en) VALUES (?,?,?,?,?,?)").run("tarjeta", "Alfa sint", fecha, centavos, "otro", capturada);
const alfaDelTablero = async (app) => tarjetas((await app()("GET", RUTAS.tablero)).cuerpo).map(textoVisible).filter((t) => /Alfa sint/.test(t));

test("a statement that already counts the payment but still asks for money keeps the payment on offer on both screens", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    marcaDirecta(db, "2026-10-06", 300000);
    estadoConAbono(db, { cierre: 900000, abono: 300000, fecha: "2026-10-04" });
    db.close();
    const alfa = await alfaDelTablero(app);
    // The amount column is the statement's $8,000, not what was marked ($3,000), and not the two subtracted.
    assert.ok(alfa.some((t) => /el monto es lo que falta \$8,000 mín\. \$450/.test(t)), `the board's amount is not the statement's figure: ${alfa.join(" | ")}`);
    assert.ok(!alfa.some((t) => /Pagaste/.test(t)));
    const fila = filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint");
    assert.match(fila, /Tarjeta · vence el 9 oct \$8,000 para no generar intereses/);
    assert.match(fila, /ya marcaste \$3,000/);
    assert.match(fila, /Pagué el total/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Te espera Vence Tarjeta · Alfa sint/);
  });
});

/** The portal said what the card owes on `dia`: the registered debt is newer than the statement or older than the mark. */
const saldoDelPortal = (db, dia) => db.prepare("UPDATE verificacion SET fuente = 'portal', verificado_en = ? WHERE entidad = 'tarjeta' AND etiqueta = 'Alfa sint' AND campo = 'saldo'").run(dia);

test("a payment the registered balance holds but the September statement does not still closes the payment", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    saldoDelPortal(db, "2026-10-06");
    marcaDirecta(db, "2026-10-06", 800000);
    db.close();
    const alfa = await alfaDelTablero(app);
    assert.match(alfa.join(" | "), /Pagaste Alfa sint/, `the debt already holds the mark, the statement does not: ${alfa.join(" | ")}`);
    assert.doesNotMatch(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Hecho Pagaste Tarjeta · Alfa sint/);
  });
});

test("a payment the new statement holds but the registered balance predates is not taken off twice", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    saldoDelPortal(db, "2026-10-01");
    marcaDirecta(db, "2026-10-06", 300000);
    estadoConAbono(db, { cierre: 900000, abono: 300000, fecha: "2026-10-04" });
    db.close();
    const alfa = await alfaDelTablero(app);
    assert.ok(alfa.some((t) => /el monto es lo que falta \$8,000 mín\. \$450/.test(t)), `the statement's figure was taken down twice: ${alfa.join(" | ")}`);
    assert.ok(alfa.some((t) => /del estado de cuenta de oct 2026/.test(t) && !/calculado/.test(t)), `a figure nothing was taken off says who brings it: ${alfa.join(" | ")}`);
    const fila = filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint");
    assert.match(fila, /vence el 9 oct \$8,000 para no generar intereses/);
    assert.match(fila, /Pagué el total/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Te espera Vence Tarjeta · Alfa sint/);
  });
});

test("a statement that confirms the payment and leaves a credit in favour closes it: nothing is due", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    marcaDirecta(db, "2026-10-06", 800000);
    estadoConAbono(db, { cierre: -50000, abono: 800000, fecha: "2026-10-04", diferido: 0 });
    db.close();
    const alfa = await alfaDelTablero(app);
    assert.match(alfa.join(" | "), /Pagaste Alfa sint/, `a credit is read as an amount due: ${alfa.join(" | ")}`);
    assert.ok(!alfa.some((t) => /Paga Alfa sint/.test(t)));
    assert.doesNotMatch(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Hecho Pagaste Tarjeta · Alfa sint/);
  });
});

test("a card with no statement keeps the minimum left unknown after a mark, and the mark still shows", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    db.prepare("DELETE FROM asercion_saldo WHERE institucion = 'bbva'").run();
    db.close();
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "1000" });
    const alfa = (await alfaDelTablero(app)).find((t) => /Paga Alfa sint/.test(t));
    assert.ok(alfa, "the card with no statement is still due");
    assert.match(alfa, /ya marcaste \$1,000/);
    assert.doesNotMatch(alfa, /mín\. \$[0-9]/, `a minimum was taken down with no statement to take it from: ${alfa}`);
  });
});

test("a statement that confirms the payment and leaves zero closes it on both screens: zero is a number, not a gap", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    marcaDirecta(db, "2026-10-06", 800000);
    estadoConAbono(db, { cierre: 100000, abono: 800000, fecha: "2026-10-04" });
    db.close();
    const alfa = await alfaDelTablero(app);
    assert.match(alfa.join(" | "), /Pagaste Alfa sint confirmado por tu estado de cuenta/);
    assert.ok(!alfa.some((t) => /Paga Alfa sint/.test(t)));
    const fila = filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint");
    assert.doesNotMatch(fila, /Pagué el total/);
    assert.match(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Hecho Pagaste Tarjeta · Alfa sint/);
  });
});

test("a statement that contradicts a mark that held brings the payment back on both screens", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    marcaDirecta(db, "2026-10-01", 800000);
    db.close();
    assert.match((await alfaDelTablero(app)).join(" | "), /Pagaste Alfa sint/, "the mark closes the payment before the statement arrives");
    const db2 = openLedger(rutas.db);
    estadoConAbono(db2, { cierre: 900000, abono: 123400, fecha: "2026-10-02" });
    db2.close();
    const alfa = await alfaDelTablero(app);
    assert.ok(alfa.some((t) => /Paga Alfa sint .*\$8,000/.test(t)), `the contradicted mark still closes the payment: ${alfa.join(" | ")}`);
    assert.ok(!alfa.some((t) => /Pagaste/.test(t)));
    assert.match(filaDePagos((await app()("GET", RUTAS.pagos)).cuerpo, "Alfa sint"), /Pagué el total/);
  });
});

test("a small mark for a card's next due date does not close it because the earlier due date was paid in full", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    marcaDirecta(db, "2026-10-06", 800000);
    marcaDirecta(db, "2026-10-28", 100000, "2026-10-28");
    db.close();
    const dia = app({ hoy: "2026-10-28" });
    const alfa = tarjetas((await dia("GET", RUTAS.tablero)).cuerpo).map(textoVisible).filter((t) => /Alfa sint/.test(t));
    assert.ok(alfa.some((t) => /9 nov Paga Alfa sint .*\$7,000/.test(t)), `the 9 Nov payment is closed or mis-stated: ${alfa.join(" | ")}`);
    assert.ok(!alfa.some((t) => /9 nov Pagaste/.test(t)));
    const pagos = filaDePagos((await dia("GET", RUTAS.pagos)).cuerpo, "Alfa sint");
    assert.match(pagos, /vence el 9 nov/);
    assert.match(pagos, /ya marcaste \$1,000/);
    assert.match(pagos, /Pagué el total/);
    assert.match(textoVisible((await dia("GET", RUTAS.semana)).cuerpo), /Te espera Vence Tarjeta · Alfa sint · 9 nov/);
  });
});

test("with a statement but no declared minimum, the minimum left is unknown and says why", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    db.prepare("UPDATE tarjeta SET pago_minimo_centavos = NULL WHERE etiqueta = 'Alfa sint'").run();
    db.close();
    await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto: "1000" });
    const { modelo } = ver(rutas, { hoy: "2026-10-06" });
    const minimo = pendienteDelPago(modelo, { entidad: "tarjeta", etiqueta: "Alfa sint", periodo: "2026-10-09" }).minimo;
    assert.equal(minimo.centavos, null);
    assert.equal(minimo.motivo, "minimo-no-declarado", "the gap keeps the reason the model gave");
    assert.match((await alfaDelTablero(app)).join(" | "), /ya marcaste \$1,000.*mín\. —/);
  });
});

test("a card whose data are not verified shows no amount because of a mark: nothing is revealed or closed", async () => {
  for (const monto of ["8000", "4000"]) {
    await conHogar(async ({ rutas, app }) => {
      const db = openLedger(rutas.db);
      db.prepare("DELETE FROM verificacion WHERE entidad = 'tarjeta' AND etiqueta = 'Alfa sint' AND campo = 'tasa'").run();
      db.close();
      await marcar(app, { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "otro", monto });
      const alfa = await alfaDelTablero(app);
      assert.ok(alfa.some((t) => /Paga Alfa sint/.test(t)), `the board closed or dropped Alfa after ${monto}: ${alfa.join(" | ")}`);
      assert.ok(!alfa.some((t) => /Pagaste|ya marcaste|\$[0-9]/.test(t)), `a mark revealed an amount the board leaves as a gap: ${alfa.join(" | ")}`);
      assert.doesNotMatch(textoVisible((await app()("GET", RUTAS.semana)).cuerpo), /Hecho Pagaste Tarjeta · Alfa sint/);
    });
  }
});

test("a loan paid for its due date is offered again for the next month's due date, on both screens", async () => {
  await conHogar(async ({ rutas, app }) => {
    const db = openLedger(rutas.db);
    db.prepare("UPDATE prestamo SET dia_pago = 2 WHERE etiqueta = 'Nomina sint'").run();
    db.close();
    const nomina = async (hoy) => {
      const dia = app({ hoy });
      const tablero = tarjetas((await dia("GET", RUTAS.tablero)).cuerpo).map(textoVisible).filter((t) => /Nomina sint/.test(t));
      return { tablero, pagos: filaDePagos((await dia("GET", RUTAS.pagos)).cuerpo, "Nomina sint") };
    };
    await marcar(app, { entidad: "prestamo", etiqueta: "Nomina sint", tipo: "previsto" }, { hoy: "2026-10-02" });
    const pagado = await nomina("2026-10-02");
    assert.match(pagado.tablero.join(" | "), /2 oct Pagaste Nomina sint/);
    assert.match(pagado.pagos, /vence el 2 oct/);
    assert.doesNotMatch(pagado.pagos, /Pagué lo previsto/);
    const siguiente = await nomina("2026-10-30");
    assert.ok(siguiente.tablero.some((t) => /2 nov Paga Nomina sint/.test(t)), `the 2 Nov payment is not offered: ${siguiente.tablero.join(" | ")}`);
    assert.match(siguiente.pagos, /vence el 2 nov/);
    assert.match(siguiente.pagos, /Pagué lo previsto/);
  });
});
