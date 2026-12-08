// I5 (recibo 0400) — la matriz C01–C16 sobre el resolvedor PURO, con valores inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolverDato, resolverTodo, marcaDeDato, observacionHistorica, proyeccionConResoluciones, validarObservacion,
  canalDeFuente, mismoValor, solicitudAbierta, evidenciaDeNota, ESTADOS_DE_DATO, CAMPOS_MIGRADOS, claveDeAlcance,
  fechaDelHecho, cortesDeFichas, esSaldoAUnaFecha,
} from "./dato-resolucion.mjs";
import { notaDeDocumento, FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";

const SHA = "a".repeat(64);
let n = 0;
const base = (campo = "dia_pago") => ({ entidad: "prestamo", etiqueta: "Olivo", clave: "olivo", campo });
const usuario = (valor, en, extra = {}) => ({ ...base(extra.campo), id: ++n, valor, canal: "usuario", fuente: null, efectivo_en: en.slice(0, 10), evidencia: null, autor: "titular:mac", capturado_en: en, origen: "respuesta", ...extra });
const papel = (valor, fecha, en, extra = {}) => ({ ...base(extra.campo), id: ++n, valor, canal: "documento", fuente: "contrato", efectivo_en: fecha, evidencia: SHA, autor: "titular:mac", capturado_en: en, origen: "lectura", ...extra });
const acto = (acto, o, en) => ({ ...base(o.campo), id: ++n, acto, observacion_id: o.id, autor: "titular:mac", resuelto_en: en });

test("C01 · sólo un documento: decide con su fecha", () => {
  const d = papel("20", "2026-11-03", "2026-11-19T10:00:00Z");
  const r = resolverDato({ observaciones: [d] });
  assert.equal(r.estado, "documento");
  assert.equal(r.seleccion, d);
});

test("C02 · sólo tu respuesta: declarada, sin ✓", () => {
  const u = usuario("18", "2026-11-19T10:00:00Z", { campo: "tasa", fuente: "declarado" });
  const r = { entidad: "prestamo", campo: "tasa", ...resolverDato({ observaciones: [u] }) };
  assert.equal(r.estado, "declarada");
  const m = marcaDeDato(r);
  assert.equal(m.fuente, "declarado");
  assert.equal(FUENTES_QUE_VERIFICAN.has(m.fuente), false);
});

test("C03 · respuesta y documento dicen lo mismo (12.5 = 12.50): una salida, el ✓ es del papel", () => {
  const u = usuario("12.50", "2026-11-19T10:00:00Z", { campo: "tasa" });
  const d = papel("12.5", "2026-11-03", "2026-11-20T10:00:00Z", { campo: "tasa" });
  const r = { entidad: "prestamo", campo: "tasa", ...resolverDato({ observaciones: [u, d] }) };
  assert.equal(r.estado, "confirmada");
  assert.equal(r.seleccion, d);
  assert.equal(r.confirma, u);
  assert.deepEqual(marcaDeDato(r), { fuente: "contrato", verificado_en: "2026-11-03", nota: notaDeDocumento(SHA) });
});

test("C04 · respondes otra cosa que el papel vigente: ajuste, el papel se conserva", () => {
  const d = papel("20", "2026-11-03", "2026-11-19T10:00:00Z");
  const u = usuario("18", "2026-11-20T10:00:00Z");
  const r = resolverDato({ observaciones: [d, u] });
  assert.equal(r.estado, "ajuste");
  assert.equal(r.seleccion, u);
  assert.equal(r.base, d);
});

test("C05 · un papel POSTERIOR discrepa del ajuste: la selección NO cambia y se pregunta, sin ✓", () => {
  const d1 = papel("9", "2026-01-10", "2026-11-19T10:00:00Z", { campo: "tasa" });
  const u = usuario("10", "2026-11-20T10:00:00Z", { campo: "tasa", fuente: "declarado" });
  const d2 = papel("11", "2026-06-01", "2026-11-21T10:00:00Z", { campo: "tasa" });
  const r = { entidad: "prestamo", campo: "tasa", ...resolverDato({ observaciones: [d1, u, d2] }) };
  assert.equal(r.estado, "diferencia");
  assert.equal(r.caso, "C05");
  assert.equal(r.seleccion, u);
  assert.equal(r.contra, d2);
  assert.equal(marcaDeDato(r), null, "una diferencia cierra la confianza");
});

test("C06 · usar el documento / mantener tu respuesta, como actos explícitos", () => {
  const u = usuario("18", "2026-11-19T10:00:00Z");
  const d = papel("20", "2026-11-03", "2026-11-20T10:00:00Z");
  const usar = resolverDato({ observaciones: [u, d], resoluciones: [acto("usar-documento", d, "2026-11-21T10:00:00Z")] });
  assert.equal(usar.estado, "documento");
  assert.equal(usar.seleccion, d);
  const mantener = resolverDato({ observaciones: [u, d], resoluciones: [acto("mantener-respuesta", u, "2026-11-21T10:00:00Z")] });
  assert.equal(mantener.estado, "en-revision");
  assert.equal(mantener.seleccion, u);
  assert.equal(mantener.base, d);
  // Un acto que nombra otra observación (lo que la ficha mostró ya no es) no hace nada.
  const caduco = resolverDato({ observaciones: [u, d], resoluciones: [acto("usar-documento", u, "2026-11-21T10:00:00Z")] });
  assert.equal(caduco.estado, "diferencia");
  assert.equal(caduco.ignoradas, 1);
});

test("C07 · un papel posterior confirma tu respuesta en revisión: termina la excepción", () => {
  const u = usuario("18", "2026-11-19T10:00:00Z");
  const d = papel("20", "2026-11-03", "2026-11-20T10:00:00Z");
  const m = acto("mantener-respuesta", u, "2026-11-21T10:00:00Z");
  const d2 = papel("18", "2026-11-22", "2026-11-22T10:00:00Z");
  const r = resolverDato({ observaciones: [u, d, d2], resoluciones: [m] });
  assert.equal(r.estado, "confirmada");
  assert.equal(r.caso, "C07");
  assert.equal(r.seleccion, d2);
});

test("C08 · respuesta previa y papel que discrepa sin ajuste: diferencia, la selección se queda", () => {
  const u = usuario("18", "2026-11-19T10:00:00Z");
  const d = papel("20", "2026-11-03", "2026-11-20T10:00:00Z");
  const r = resolverDato({ observaciones: [u, d] });
  assert.equal(r.estado, "diferencia");
  assert.equal(r.caso, "C08");
  assert.equal(r.seleccion, u);
});

test("C09 · un documento ANTIGUO cargado tarde no reemplaza al vigente: queda como historia", () => {
  const nuevo = papel("36", "2026-05-01", "2026-11-19T10:00:00Z", { campo: "plazo" });
  const viejo = papel("24", "2025-01-01", "2026-11-20T10:00:00Z", { campo: "plazo" });
  const r = resolverDato({ observaciones: [nuevo, viejo] });
  assert.equal(r.estado, "documento");
  assert.equal(r.seleccion, nuevo);
  assert.deepEqual(r.historia, [viejo]);
  // Ni contra un ajuste: un papel más viejo que la base no reabre nada.
  const u = usuario("30", "2026-11-21T10:00:00Z", { campo: "plazo" });
  const r2 = resolverDato({ observaciones: [nuevo, u, { ...viejo, capturado_en: "2026-11-22T10:00:00Z" }] });
  assert.equal(r2.estado, "ajuste");
});

test("C10 · documentos de FECHA distinta: avanza el más reciente por la fecha del hecho, no por la de carga", () => {
  const a = papel("36", "2026-01-01", "2026-11-19T10:00:00Z", { campo: "plazo" });
  const b = papel("48", "2026-09-01", "2026-11-19T11:00:00Z", { campo: "plazo" });
  const r = resolverDato({ observaciones: [a, b] });
  assert.equal(r.estado, "documento");
  assert.equal(r.seleccion, b);
});

test("C11 · dos papeles del mismo día que discrepan: no se elige por cercanía, se pregunta", () => {
  const a = papel("36", "2026-01-01", "2026-11-19T10:00:00Z", { campo: "plazo" });
  const b = papel("48", "2026-01-01", "2026-11-19T11:00:00Z", { campo: "plazo" });
  const r = resolverDato({ observaciones: [a, b] });
  assert.equal(r.estado, "diferencia");
  assert.equal(r.seleccion, a);
});

test("reingerir el mismo papel no reabre una diferencia ya contestada", () => {
  const u = usuario("18", "2026-11-19T10:00:00Z");
  const d = papel("20", "2026-11-03", "2026-11-20T10:00:00Z");
  const m = acto("mantener-respuesta", u, "2026-11-21T10:00:00Z");
  const otra = { ...d, id: ++n, capturado_en: "2026-11-22T10:00:00Z" };
  assert.equal(resolverDato({ observaciones: [u, d, otra], resoluciones: [m] }).estado, "en-revision");
});

test("usuario declarado nunca produce ✓ documental, en ningún estado", () => {
  for (const fuente of [null, "declarado"]) {
    const u = usuario("10", "2026-11-19T10:00:00Z", { campo: "tasa", fuente });
    const d = papel("9", "2026-01-01", "2026-11-18T10:00:00Z", { campo: "tasa" });
    for (const obs of [[u], [d, u]]) {
      const r = { entidad: "prestamo", campo: "tasa", ...resolverDato({ observaciones: obs }) };
      const m = marcaDeDato(r);
      assert.ok(m == null || !FUENTES_QUE_VERIFICAN.has(m.fuente), `${r.estado} no puede verificar`);
    }
  }
  assert.equal(canalDeFuente("declarado"), "usuario");
  assert.equal(canalDeFuente(null), "usuario");
  assert.equal(validarObservacion({ ...usuario("1", "2026-11-19T10:00:00Z"), fuente: "contrato" }).errores.includes("canal-contradice-fuente"), true);
});

test("el día de pago no lleva marca nunca (no es verificable); un documento retirado ya no sella", () => {
  const d = papel("20", "2026-11-03", "2026-11-19T10:00:00Z");
  assert.equal(marcaDeDato({ entidad: "prestamo", campo: "dia_pago", ...resolverDato({ observaciones: [d] }) }), null);
  const t = papel("9", "2026-11-03", "2026-11-19T10:00:00Z", { campo: "tasa" });
  const r = { entidad: "prestamo", campo: "tasa", ...resolverDato({ observaciones: [t] }) };
  assert.equal(marcaDeDato(r, { retirados: new Set([SHA]) }), null);
});

test("lo de antes entra con su procedencia REAL, sin fabricar autor ni documento", () => {
  const h = observacionHistorica({ entidad: "prestamo", etiqueta: "Olivo", campo: "tasa", valor: "9", marca: { fuente: "contrato", verificado_en: "2026-01-01", nota: notaDeDocumento(SHA) }, capturado_en: "2026-11-19T10:00:00Z" });
  assert.equal(h.canal, "documento");
  assert.equal(h.evidencia, SHA);
  assert.equal(h.autor, null);
  const sin = observacionHistorica({ entidad: "prestamo", etiqueta: "Olivo", campo: "tasa", valor: "9", marca: null, capturado_en: "2026-11-19T10:00:00Z" });
  assert.equal(sin.canal, "no-documentado");
  assert.equal(sin.fuente, null);
  assert.equal(observacionHistorica({ entidad: "prestamo", etiqueta: "Olivo", campo: "tasa", valor: null, capturado_en: "x" }), null);
  assert.equal(evidenciaDeNota("nota libre " + SHA), null, "sólo la nota de documento cita una huella");
});

test("el materializador toma cada campo migrado de su resolución (y deja lo demás como estaba)", () => {
  const d = papel("123400", "2026-11-03", "2026-11-19T10:00:00Z", { campo: "pago_mensual" });
  const porAlcance = resolverTodo({ observaciones: [d] });
  assert.ok(porAlcance.has(claveDeAlcance("prestamo", "OLIVO ", "pago_mensual")));
  const proy = { prestamos: [{ etiqueta: "Olivo", pago_mensual_centavos: 1, monto_centavos: 7 }, { etiqueta: "Sauce", pago_mensual_centavos: 5 }] };
  const out = proyeccionConResoluciones(proy, porAlcance);
  assert.deepEqual(out.prestamos, [{ etiqueta: "Olivo", pago_mensual_centavos: 123400, monto_centavos: 7 }, { etiqueta: "Sauce", pago_mensual_centavos: 5 }]);
  assert.equal(proy.prestamos[0].pago_mensual_centavos, 1, "no muta la proyección de entrada");
});

test("una solicitud se cumple sola con un papel posterior; vocabularios cerrados", () => {
  const s = { id: 1, pedido_en: "2026-11-19T10:00:00Z" };
  assert.equal(solicitudAbierta([s], []), s);
  assert.equal(solicitudAbierta([s], [papel("20", "2026-11-03", "2026-11-19T09:00:00Z")]), s, "un papel anterior no la cumple");
  assert.equal(solicitudAbierta([s], [papel("20", "2026-11-03", "2026-11-20T09:00:00Z")]), null);
  assert.deepEqual(Object.keys(CAMPOS_MIGRADOS.prestamo), ["monto", "tasa", "plazo", "dia_pago", "pago_mensual"]);
  assert.equal(ESTADOS_DE_DATO.length, 7);
  assert.equal(mismoValor("36", "36.0"), true);
  assert.equal(mismoValor("36", "48"), false);
});

test("I6 · lo de antes SIN procedencia no es tu respuesta: un papel que discrepa decide y lo de antes queda como historia", () => {
  const h = observacionHistorica({ entidad: "tarjeta", etiqueta: "Roble", campo: "saldo", valor: 900000, marca: null, capturado_en: "2026-11-19T10:00:00Z" });
  h.id = ++n;
  const d = { ...papel("935020", "2026-11-05", "2026-11-19T10:00:00Z", { campo: "saldo", fuente: "estado-de-cuenta" }), entidad: "tarjeta", etiqueta: "Roble", clave: "roble" };
  const r = resolverDato({ observaciones: [h, d] });
  assert.equal(r.estado, "documento");
  assert.equal(r.caso, "C01");
  assert.equal(r.seleccion, d);
  assert.ok(r.historia.includes(h));
  // Tu respuesta explícita, en cambio, sigue protegida (C08, D1 = a). Desde el recibo 0423 un papel de
  // ANTES de tu saldo de hoy ya no abre diferencia: queda como su base y tu respuesta sigue rigiendo.
  const u = { ...usuario("900000", "2026-11-19T09:00:00Z", { campo: "saldo", fuente: "declarado" }), entidad: "tarjeta", etiqueta: "Roble", clave: "roble" };
  const protegida = resolverDato({ observaciones: [u, d] });
  assert.equal(protegida.estado, "ajuste");
  assert.equal(protegida.seleccion, u);
  // Un papel que ya cubre tu respuesta y dice otra cosa sí la discute (C08).
  const nuevo = { ...d, id: ++n, efectivo_en: "2026-11-25", capturado_en: "2026-11-26T10:00:00Z" };
  assert.equal(resolverDato({ observaciones: [u, nuevo] }).estado, "diferencia");
});

// ── D1 del capitán (2026-12-01, recibo 0423): «lo que debes hoy» declarado ─────────────────────
const tarjeta = { entidad: "tarjeta", etiqueta: "Roble", clave: "roble", campo: "saldo" };
const lectura = (valor, periodo, en) => ({ ...tarjeta, id: ++n, valor, canal: "documento", fuente: "estado-de-cuenta", efectivo_en: `${periodo}-01`, evidencia: null, autor: null, capturado_en: en, origen: "lectura" });
const hoyDigo = (valor, fecha, en) => ({ ...tarjeta, id: ++n, valor, canal: "usuario", fuente: "declarado", efectivo_en: fecha, evidencia: null, autor: "uno:mac", capturado_en: en, origen: "respuesta" });

test("D1 · un estado de ANTES de tu saldo de hoy no lo discute: queda como base y tu respuesta rige (C10)", () => {
  const oct = lectura("5000000", "2026-10", "2026-10-15T10:00:00Z");
  const yo = hoyDigo("800000", "2026-12-02", "2026-12-02T10:00:00Z");
  const nov = lectura("5200000", "2026-11", "2026-12-03T10:00:00Z"); // corte 12 nov, cargado tarde
  const r = { ...tarjeta, ...resolverDato({ observaciones: [oct, yo, nov], corte: 12 }) };
  assert.equal(r.estado, "ajuste");
  assert.equal(r.seleccion, yo, "lo que dijiste sigue contando");
  assert.equal(r.base, nov, "el estado de nov es la base de tu ajuste");
  assert.deepEqual(marcaDeDato(r), { fuente: "declarado", verificado_en: "2026-12-02", nota: null }, "sin ✓: es tu palabra");
  // Sin nada de antes, también: sólo tu respuesta y un papel anterior.
  assert.equal(resolverDato({ observaciones: [yo, nov], corte: 12 }).estado, "ajuste");
});

test("D1 · el estado cuyo corte ya cubre tu saldo de hoy lo VALIDA si coincide (C07) o abre la diferencia (C05)", () => {
  const oct = lectura("5000000", "2026-10", "2026-10-15T10:00:00Z");
  const yo = hoyDigo("800000", "2026-12-02", "2026-12-02T10:00:00Z");
  const dicIgual = lectura("800000", "2026-12", "2026-12-14T10:00:00Z");
  const ok = { ...tarjeta, ...resolverDato({ observaciones: [oct, yo, dicIgual], corte: 12 }) };
  assert.equal(ok.estado, "confirmada");
  assert.equal(ok.caso, "C07");
  assert.equal(marcaDeDato(ok).fuente, "estado-de-cuenta", "el ✓ es del papel");
  const dicOtro = lectura("950000", "2026-12", "2026-12-14T10:00:00Z");
  const dif = resolverDato({ observaciones: [oct, yo, dicOtro], corte: 12 });
  assert.equal(dif.estado, "diferencia");
  assert.equal(dif.caso, "C05");
  assert.equal(dif.seleccion, yo, "no cambia sin que elijas");
  assert.equal(dif.contra, dicOtro);
});

test("D1 · la fecha del hecho de una lectura es su corte; sin corte, el día 1 (la validación espera al mes siguiente)", () => {
  const yo = hoyDigo("800000", "2026-12-02", "2026-12-02T10:00:00Z");
  const dic = lectura("950000", "2026-12", "2026-12-14T10:00:00Z");
  assert.equal(fechaDelHecho(dic, 12), "2026-12-12");
  assert.equal(fechaDelHecho(dic, 1), "2026-12-01");
  assert.equal(fechaDelHecho(lectura("1", "2027-02", "x"), 31), "2027-02-28", "un corte 31 en febrero es su último día");
  assert.equal(fechaDelHecho(dic, null), "2026-12-01");
  assert.equal(fechaDelHecho({ ...dic, origen: "respuesta", efectivo_en: "2026-12-01" }, 12), "2026-12-01", "una fecha tecleada es exacta");
  // Corte 1 dic: ese estado es de ANTES de lo que dijiste el 2 dic; sin corte tampoco se sabe: no discute.
  assert.equal(resolverDato({ observaciones: [yo, dic], corte: 1 }).estado, "ajuste");
  assert.equal(resolverDato({ observaciones: [yo, dic] }).estado, "ajuste");
  assert.equal(resolverDato({ observaciones: [yo, dic], corte: 12 }).estado, "diferencia");
  // resolverTodo lleva el corte de cada ficha por su clave.
  const cortes = cortesDeFichas([{ etiqueta: " ROBLE ", corte: 12 }, { etiqueta: "Sin", corte: null }]);
  assert.deepEqual([...cortes], [["tarjeta|roble", 12]]);
  assert.equal(resolverTodo({ observaciones: [yo, dic], cortes }).get("tarjeta|roble|saldo").estado, "diferencia");
});

test("D1 · sólo los saldos a una fecha: un papel viejo de la TASA sigue discutiendo tu respuesta (C08)", () => {
  assert.equal(esSaldoAUnaFecha("tarjeta", "saldo"), true);
  assert.equal(esSaldoAUnaFecha("prestamo", "monto"), true);
  assert.equal(esSaldoAUnaFecha("tarjeta", "tasa"), false);
  const u = usuario("18", "2026-12-02T10:00:00Z", { campo: "tasa", fuente: "declarado" });
  const viejo = papel("20", "2026-03-01", "2026-12-03T10:00:00Z", { campo: "tasa" });
  assert.equal(resolverDato({ observaciones: [u, viejo] }).estado, "diferencia");
  // El préstamo: lo que debes hoy, y un estado del acreedor de antes, no lo discute.
  const yo = usuario("400000", "2026-12-02T10:00:00Z", { campo: "monto", fuente: "declarado" });
  const antes = papel("900000", "2026-11-20", "2026-12-03T10:00:00Z", { campo: "monto", fuente: "estado-de-cuenta" });
  assert.equal(resolverDato({ observaciones: [yo, antes] }).estado, "ajuste");
});

test("I6 · un valor sin nada que atestiguar (límite en cero) no recibe ✓ de ninguna resolución; tarjeta y préstamo homónimos son dos alcances", () => {
  const d = { ...papel("0", "2026-11-05", "2026-11-19T10:00:00Z", { campo: "limite", fuente: "estado-de-cuenta" }), entidad: "tarjeta", etiqueta: "Roble", clave: "roble" };
  assert.equal(marcaDeDato({ entidad: "tarjeta", campo: "limite", ...resolverDato({ observaciones: [d] }) }), null);
  assert.notEqual(claveDeAlcance("tarjeta", "Gemelo", "tasa"), claveDeAlcance("prestamo", "Gemelo", "tasa"));
  const t = { ...papel("50", "2026-11-05", "2026-11-19T10:00:00Z", { campo: "tasa", fuente: "estado-de-cuenta" }), entidad: "tarjeta", etiqueta: "Gemelo", clave: "gemelo" };
  const p = { ...papel("12", "2026-03-01", "2026-11-19T10:00:00Z", { campo: "tasa" }), entidad: "prestamo", etiqueta: "Gemelo", clave: "gemelo" };
  const todo = resolverTodo({ observaciones: [t, p] });
  assert.equal(todo.size, 2);
  assert.equal(todo.get("tarjeta|gemelo|tasa").seleccion, t);
  assert.equal(todo.get("prestamo|gemelo|tasa").seleccion, p);
});
