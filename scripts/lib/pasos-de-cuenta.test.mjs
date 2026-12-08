import { test } from "node:test";
import assert from "node:assert/strict";
import { componerPendientesDatos, claveDePendiente } from "./pendientes-datos.mjs";
import { FUENTES_POR_CAMPO } from "./plan-verificacion.mjs";
import { ACTOS_DE_RESOLUCION } from "./dato-resolucion.mjs";
import { componerPasosDeCuenta, pasoDePendiente, PASOS_DE_CUENTA } from "./pasos-de-cuenta.mjs";

const hoy = "2026-11-26";
const titular = { estado: "persona", persona: "Persona alfa" };
const objeto = { entidad: "tarjeta", etiqueta: "tarjeta sintética" };
const inventario = (extra = {}) => [{ ...objeto, titular, lector_estados: true, ...extra }];
const pendiente = (clase, causa, alcance, extra = {}) => {
  const p = { clase, causa, alcance, objeto, motivo: "campo-vacio", titular, responsable: null,
    puede_actuar: clase === "estado" || clase === "documento" ? "solo-capitan" : "escritura", ...extra };
  return { ...p, clave: claveDePendiente(causa, p.objeto, alcance) };
};
const lista = (ps = [], extra = {}) => ({ lista: ps, n: ps.length, desconocidas: [],
  estado: ps.length ? "pendiente" : "sin-pendientes-observados", ...extra });
const dato = (campo, extra = {}) => pendiente("dato", "dato-por-confirmar", campo, extra);
const clavesDelModelo = (m) => [...m.cuentas.flatMap((c) => c.pasos.flatMap((s) => s.pendientes.map((p) => p.clave))),
  ...m.del_hogar.map((p) => p.clave), ...m.sin_paso.map((p) => p.clave)].sort();
const componer = (p, cuentas = inventario()) => componerPasosDeCuenta(p, { cuentas });

test("PP3: hasta tres pasos, orden fijo; los meses nombrados conservan su año y sus claves", () => {
  const p = lista([dato("limite"), pendiente("dato", "saldo-hoy-en-espera", hoy),
    pendiente("estado", "estado-no-utilizable", "2026-01", { motivo: "falta-descargar" }),
    pendiente("estado", "estado-no-utilizable", "2025-12", { motivo: "por-incorporar" }), dato("saldo"), dato("pago_minimo")]);
  const m = componer(p);
  const [c] = m.cuentas;
  assert.deepEqual(PASOS_DE_CUENTA, ["estados", "saldo-hoy", "confirmar"]);
  assert.deepEqual(c.pasos.map((s) => s.paso), PASOS_DE_CUENTA);
  // 0421: el mes que ya está en la Mac no se confunde con el que hay que bajar del portal.
  assert.deepEqual(c.pasos[0].meses, [{ periodo: "2025-12", nombre: "dic 2025", en_disco: true }, { periodo: "2026-01", nombre: "ene 2026", en_disco: false }]);
  assert.equal(c.pasos[0].n, 4, "campos del corte comparten el paso, no inventan otro mes");
  assert.equal(c.estado, "pendiente");
  assert.deepEqual(clavesDelModelo(m), p.lista.map((x) => x.clave).sort());
  assert.equal(new Set(clavesDelModelo(m)).size, p.lista.length);
});

test("PP3: cuenta sin estados de I1 pide el primero sin inventar meses ni actualidad", () => {
  const p = componerPendientesDatos({ hoy, participantes: [], verificaciones: [], documentos: [], cobertura: { cuentas: [] },
    porEntidad: { cuenta: [{ etiqueta: "Débito sintético", institucion: "banco-sintetico", titular: "mancomunada" }] } });
  const m = componer(p, [{ entidad: "cuenta", etiqueta: "Débito sintético", titular: { estado: "compartida", persona: null }, lector_estados: true }]);
  const [c] = m.cuentas;
  assert.deepEqual(c.pasos.map((s) => s.paso), ["estados", "confirmar"]);
  assert.deepEqual(c.pasos[0].meses, []);
  assert.equal(c.pasos[0].sin_mes, true);
  assert.equal(c.pasos[0].pendientes[0].motivo, "nunca-documentada");
  assert.deepEqual(clavesDelModelo(m), p.lista.map((x) => x.clave).sort());
});

test("PP3: campos y fuentes se componen de la tabla; saldo y mínimo del corte nunca se preguntan", () => {
  for (const entidad of ["tarjeta", "cuenta", "prestamo"]) for (const [campo, fuentes] of Object.entries(FUENTES_POR_CAMPO[entidad])) {
    const o = { entidad, etiqueta: "sintética" };
    const p = dato(campo, { objeto: o });
    const m = componer(lista([p]), [{ ...o, titular, lector_estados: true }]);
    const esperado = entidad === "tarjeta" && ["saldo", "pago_minimo"].includes(campo) ? "estados" : "confirmar";
    assert.equal(m.cuentas[0].pasos[0].paso, esperado, `${entidad}.${campo}`);
    assert.deepEqual(m.cuentas[0].pasos[0].pendientes[0].fuentes, fuentes);
  }
  // D1 (recibo 0423): una diferencia en un dato del corte (tu saldo de hoy contra el estado que lo cubre)
  // se ELIGE lado a lado en confirmar; antes caía en estados, donde nada la dejaba contestar.
  for (const campo of ["saldo", "pago_minimo"]) {
    const p = pendiente("dato", "diferencia-de-fuentes", campo);
    assert.equal(pasoDePendiente(p, { lector_estados: true }), "confirmar");
    assert.equal(pasoDePendiente(p, { lector_estados: false }), "confirmar");
  }
});

test("PP3: diferencia conserva la pregunta y los actos de I5, sin resolver ni fabricar valores", () => {
  const p = lista([dato("tasa"), pendiente("dato", "diferencia-de-fuentes", "tasa", { motivo: "documento-discrepa" })]);
  const [s] = componer(p).cuentas[0].pasos;
  assert.equal(s.paso, "confirmar");
  assert.equal(s.n, 2, "dos causas del mismo campo siguen siendo dos claves");
  assert.deepEqual(s.pendientes.find((x) => x.causa === "diferencia-de-fuentes").actos, ACTOS_DE_RESOLUCION);
  assert.deepEqual(s.pendientes.find((x) => x.causa === "dato-por-confirmar").actos, []);
  assert.doesNotMatch(JSON.stringify(s), /centavos|verificado|valor|token/);
});

test("PP3: préstamo sin lector conserva trabajo sin paso de estados; no inventa un lector por sus fuentes", () => {
  const o = { entidad: "prestamo", etiqueta: "préstamo sintético" };
  const ps = [dato("monto", { objeto: o }), dato("dia_pago", { objeto: o }),
    pendiente("estado", "estado-no-utilizable", "historia", { objeto: o }),
    pendiente("documento", "esperando-documento", "plazo", { objeto: o })];
  const [c] = componer(lista(ps), [{ ...o, titular, lector_estados: false }]).cuentas;
  assert.deepEqual(c.pasos.map((s) => s.paso), ["confirmar"]);
  assert.equal(c.pasos[0].n, ps.length);
  assert.equal(c.pasos[0].pendientes.find((p) => p.clase === "estado").sin_lector, true);
  assert.equal(c.pasos[0].pendientes.find((p) => p.clase === "estado").puede_actuar, "solo-capitan");
  assert.equal(c.estado, "pendiente");
});

test("PP3: al día exige lista leída; inventario vacío y fuente desconocida no afirman completitud", () => {
  const cuentas = inventario();
  assert.equal(componer(lista(), cuentas).cuentas[0].estado, "al-dia");
  assert.deepEqual(componer(lista(), cuentas).cuentas[0].pasos, []);
  assert.deepEqual(componer(lista([], { estado: "sin-datos" }), []).cuentas, []);
  for (const fuente of ["registro", "verificacion", "cobertura", "documentos"]) {
    const p = lista([], { estado: "desconocido", n: null, desconocidas: [fuente] });
    const m = componer(p, cuentas);
    assert.equal(m.cuentas[0].estado, "desconocido");
    assert.equal(m.n, null);
    assert.deepEqual(m.desconocidas, [fuente]);
  }
  assert.equal(componer(null, cuentas).cuentas[0].estado, "desconocido");
  assert.equal(componer(lista([], { estado: "sin-datos" }), cuentas).cuentas[0].estado, "desconocido");
  const p = componerPendientesDatos({ hoy, participantes: [], documentos: [],
    porEntidad: { cuenta: [{ etiqueta: "Común sintética", institucion: "banco-sintetico", titular: "mancomunada", saldo_centavos: 0 }] },
    verificaciones: [{ entidad: "cuenta", etiqueta: "Común sintética", campo: "saldo", fuente: "portal", verificado_en: hoy }],
    cobertura: { cuentas: [{ cuenta: "banco-sintetico", filas: [{ periodo: "2026-10", estado: "cargado" }] }] } });
  assert.equal(componer(p, [{ entidad: "cuenta", etiqueta: "Común sintética", titular: { estado: "compartida", persona: null }, lector_estados: true }]).cuentas[0].estado, "al-dia");
});

test("PP3: compartida una vez; identidad canónica y entidad separan homónimos, sin asignar responsable", () => {
  const compartida = { estado: "compartida", persona: null };
  const ps = [dato("limite", { titular: compartida }), dato("tasa", { titular: compartida }),
    dato("tasa", { objeto: { entidad: "prestamo", etiqueta: objeto.etiqueta } })];
  const cuentas = [...inventario({ etiqueta: " TARJETA   SINTÉTICA ", titular: compartida }),
    { entidad: "prestamo", etiqueta: objeto.etiqueta, titular, lector_estados: false }];
  const m = componer(lista(ps), cuentas);
  assert.equal(m.cuentas.length, 2);
  assert.deepEqual(m.cuentas.find((c) => c.objeto.entidad === "tarjeta").titular, compartida);
  assert.ok(m.cuentas.flatMap((c) => c.pasos.flatMap((s) => s.pendientes)).every((p) => p.responsable === null));
  assert.deepEqual(clavesDelModelo(m), ps.map((p) => p.clave).sort());
  assert.throws(() => componer(lista(), [...cuentas, cuentas[0]]), /cuenta-duplicada/);
});

test("PP3: sin capacidad declarada no se promete lector y los datos reservados al corte no caen en confirmar", () => {
  const p = lista([dato("saldo"), pendiente("estado", "estado-no-utilizable", "2026-10")]);
  for (const lector_estados of [false, null]) {
    const m = componer(p, inventario({ lector_estados }));
    assert.equal(m.cuentas[0].estado, "defecto");
    assert.ok(m.sin_paso.some((x) => x.alcance === "saldo"));
    assert.ok(!m.cuentas[0].pasos.some((s) => s.paso === "estados"));
    assert.ok(!m.cuentas[0].pasos.flatMap((s) => s.pendientes).some((x) => x.alcance === "saldo"));
    assert.deepEqual(clavesDelModelo(m), p.lista.map((x) => x.clave).sort());
  }
  assert.ok(componer(p, []).sin_paso.length > 0, "una cuenta descubierta por I1 tampoco inventa lector");
});

test("PP3: Del hogar sólo datos del plan; carpeta ambigua y campo desconocido se ven como defecto", () => {
  const ps = [dato("monto", { objeto: { entidad: "gasto_fijo", etiqueta: "renta sintética" } }),
    dato("neto", { objeto: { entidad: "ingreso", etiqueta: "sueldo sintético" } }),
    pendiente("vinculo", "vinculo-documental", "institucion", { objeto: { entidad: "documental", etiqueta: "sin-vinculo" } }),
    dato("campo-nuevo")];
  const m = componer(lista(ps));
  assert.deepEqual(m.del_hogar.map((p) => p.objeto.entidad).sort(), ["gasto_fijo", "ingreso"]);
  assert.equal(m.sin_paso.length, 2);
  assert.equal(m.cuentas[0].estado, "defecto");
  assert.equal(m.estado, "defecto");
  assert.deepEqual(clavesDelModelo(m), ps.map((p) => p.clave).sort());
});

test("PP3: I1 completo conserva todas sus clases y causas sin crear pasos vacíos ni perder permisos", () => {
  const ps = [dato("limite"), pendiente("titular", "titular-no-declarado", "titular"),
    pendiente("vinculo", "vinculo-documental", "institucion"),
    pendiente("documento", "documento-sin-leer", "1"), pendiente("documento", "vigencia-documental", "vigencia"),
    pendiente("documento", "esperando-documento", "tasa"),
    pendiente("dato", "compra-por-confirmar", "ref-sintetica"), pendiente("dato", "saldo-hoy-en-espera", hoy)];
  const m = componer(lista(ps));
  assert.equal(m.sin_paso.length, 0);
  assert.deepEqual(m.cuentas[0].pasos.map((s) => s.paso), ["saldo-hoy", "confirmar"]);
  assert.ok(m.cuentas[0].pasos.every((s) => s.n > 0));
  for (const p of m.cuentas[0].pasos.flatMap((s) => s.pendientes)) {
    const original = ps.find((x) => x.clave === p.clave);
    for (const k of Object.keys(original)) assert.deepEqual(p[k], original[k]);
  }
  assert.deepEqual(clavesDelModelo(m), ps.map((p) => p.clave).sort());
});

test("PP3: entradas congeladas, orden reproducible y clasificación ajena visible, nunca silencio", () => {
  const congelar = (v) => { if (v && typeof v === "object") { Object.values(v).forEach(congelar); Object.freeze(v); } return v; };
  const ps = [dato("tasa"), dato("saldo"), pendiente("estado", "estado-no-utilizable", "2026-10")];
  const p = congelar(lista(ps));
  const cs = congelar(inventario());
  const m = componer(p, cs);
  assert.deepEqual(componer(lista([...ps].reverse()), cs), m);
  const ajena = pendiente("clasificacion", "movimientos-sin-categoria", "2026-11");
  const roto = componer(lista([ajena]));
  assert.equal(roto.sin_paso[0].clave, ajena.clave);
  assert.equal(roto.cuentas[0].estado, "defecto");
});

// ── D1/D2 del capitán (2026-12-01, recibo 0424): «al día», el medidor y «Sigue» ────────────────
import { esperaPapel, elegirSigue, MARCAS_DE_PASO } from "./pasos-de-cuenta.mjs";

test("D1: lo contestado que espera papel no le quita el «al día» a su cuenta; lo vencido o nunca contestado sí", () => {
  const contestados = lista([dato("limite", { motivo: "solo-declarado" }), dato("saldo", { motivo: "solo-declarado" })]);
  const [c] = componer(contestados).cuentas;
  assert.equal(c.estado, "al-dia");
  assert.deepEqual([c.por_hacer, c.esperan_papel, c.n], [0, 2, 2], "siguen en la lista de I1: el papel se mide aparte");
  assert.deepEqual(c.medidor.map((m) => `${m.paso}:${m.marca}`), ["estados:hecho", "saldo-hoy:no-aplica", "confirmar:hecho"]);
  assert.ok(c.pasos.every((s) => s.pendientes.every((p) => p.espera_papel)));
  for (const motivo of ["vencido", "nunca-verificado", "campo-vacio"]) {
    const [x] = componer(lista([dato("limite", { motivo })])).cuentas;
    assert.equal(x.estado, "pendiente", motivo);
    assert.deepEqual(x.medidor.map((m) => m.marca), ["hecho", "no-aplica", "falta"], motivo);
  }
  // Una diferencia pide elegir; una solicitud de documento abierta sólo espera papel.
  assert.equal(esperaPapel(pendiente("dato", "diferencia-de-fuentes", "tasa", { motivo: "documento-discrepa" })), false);
  assert.equal(esperaPapel(pendiente("documento", "esperando-documento", "tasa", { motivo: "solicitud-abierta" })), true);
  assert.deepEqual(MARCAS_DE_PASO, ["hecho", "falta", "no-aplica", "desconocido"]);
});

test("D2: el medidor siempre dice los tres pasos; sin lector no aplica estados; sin lista leída no afirma ✓", () => {
  const o = { entidad: "prestamo", etiqueta: "préstamo sintético" };
  const [p] = componer(lista([dato("tasa", { objeto: o, motivo: "solo-declarado" })]), [{ ...o, titular, lector_estados: false }]).cuentas;
  assert.equal(p.estado, "al-dia");
  assert.deepEqual(p.medidor.map((m) => `${m.paso}:${m.marca}`), ["estados:no-aplica", "saldo-hoy:no-aplica", "confirmar:hecho"]);
  const ciego = componer(lista([], { desconocidas: ["cobertura"], n: null, estado: "desconocido" }));
  assert.equal(ciego.cuentas[0].estado, "desconocido");
  assert.deepEqual(ciego.cuentas[0].medidor.map((m) => m.marca), ["desconocido", "no-aplica", "desconocido"]);
  const espera = componer(lista([pendiente("dato", "saldo-hoy-en-espera", hoy)])).cuentas[0];
  assert.equal(espera.medidor.find((m) => m.paso === "saldo-hoy").marca, "falta", "una espera de I7 sí pide algo");
});

test("P4: con sus estados cargados, el dato del corte que falta se dice como del lector; sin lista leída o sin carpeta, no", () => {
  const [c] = componer(lista([dato("pago_minimo", { motivo: "nunca-verificado" }), dato("tasa")])).cuentas;
  assert.deepEqual(c.pasos.find((s) => s.paso === "estados").corte_sin_leer, ["pago_minimo"]);
  const conMes = componer(lista([dato("pago_minimo"), pendiente("estado", "estado-no-utilizable", "2026-11", { motivo: "falta-descargar" })])).cuentas[0];
  assert.deepEqual(conMes.pasos[0].corte_sin_leer, [], "falta un estado: se pide el estado, no se culpa al lector");
  const sinCarpeta = componer(lista([dato("pago_minimo"), pendiente("vinculo", "vinculo-documental", "institucion", { motivo: "sin-vinculo" })])).cuentas[0];
  assert.deepEqual(sinCarpeta.pasos[0].corte_sin_leer, []);
  const ciego = componer(lista([dato("pago_minimo")], { desconocidas: ["cobertura"], n: null, estado: "desconocido" })).cuentas[0];
  assert.deepEqual(ciego.pasos[0].corte_sin_leer, []);
  const yaContestado = componer(lista([dato("saldo", { motivo: "solo-declarado" })])).cuentas[0];
  assert.deepEqual(yaContestado.pasos[0].corte_sin_leer, [], "lo que dijiste que debes hoy espera papel, no al lector");
});

test("P7: «Sigue» elige lo que puedes hacer hoy: salta lo que espera papel y deja al final lo que el lector no lee", () => {
  const conEtapa = (m, etapa = "actualidad") => ({ ...m, cuentas: m.cuentas.map((c) => ({ ...c, etiqueta: c.objeto.etiqueta,
    pasos: c.pasos.map((s) => ({ ...s, pendientes: s.pendientes.map((p) => ({ ...p, etapa })) })) })) });
  const a = { entidad: "tarjeta", etiqueta: "a sintética" }, b = { entidad: "tarjeta", etiqueta: "b sintética" };
  const ps = lista([dato("pago_minimo", { objeto: a, motivo: "nunca-verificado" }), dato("limite", { objeto: a, motivo: "solo-declarado" }),
    dato("tasa", { objeto: b, motivo: "nunca-verificado" })]);
  const m = conEtapa(componer(ps, [{ ...a, titular, lector_estados: true }, { ...b, titular, lector_estados: true }]), "bloquea");
  const s = elegirSigue(m);
  assert.equal(s.tipo, "paso");
  assert.deepEqual([s.cuenta.objeto.etiqueta, s.paso.paso], ["b sintética", "confirmar"], "el mínimo que el lector no lee va al final");
  // Sólo queda lo atascado: entonces sí se ofrece (su salida es la app del banco o el lector).
  const solo = conEtapa(componer(lista([dato("pago_minimo", { objeto: a })]), [{ ...a, titular, lector_estados: true }]));
  assert.equal(elegirSigue(solo).paso.paso, "estados");
  // Todo contestado: nada que hacer.
  assert.equal(elegirSigue(conEtapa(componer(lista([dato("limite", { motivo: "solo-declarado" })])))), null);
  // Al volver de un pendiente abierto, se sigue en SU paso.
  const tasa = m.cuentas[1].pasos[0].pendientes[0].clave;
  assert.equal(elegirSigue(m, { foco: tasa }).foco, tasa);
});

test("ROJO→VERDE P8: «falta tu ingreso» va a Del hogar (no es defecto) y no le quita el «al día» a ninguna cuenta", () => {
  const p = componerPendientesDatos({ hoy, porEntidad: { ingreso: [] }, participantes: [], verificaciones: [], documentos: [], cobertura: { cuentas: [] } });
  assert.equal(p.n, 1);
  // Un hogar con una tarjeta sin otros pendientes: el ingreso que falta no es de ninguna cuenta.
  const m = componer(lista(p.lista));
  assert.deepEqual(m.del_hogar.map((x) => [x.causa, x.espera_papel]), [["objeto-faltante", false]]);
  assert.deepEqual(m.sin_paso, [], "un pendiente sin paso es un defecto que se ve");
  assert.equal(m.cuentas[0].estado, "al-dia");
  assert.deepEqual(clavesDelModelo(m), p.lista.map((x) => x.clave).sort());
});
