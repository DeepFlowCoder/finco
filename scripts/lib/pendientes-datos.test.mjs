import { test } from "node:test";
import assert from "node:assert/strict";
import { componerPendientesDatos, claveDePendiente, datosDeFicha, resumenDePendientesDatos, titularDeDato, validarResumenDePendientes, INGRESO_DEL_HOGAR } from "./pendientes-datos.mjs";

const hoy = "2026-11-19";
const base = () => ({ hoy, porEntidad: {}, participantes: [{ id: 1, nombre: "Persona alfa" }, { id: 2, nombre: "Persona beta" }],
  verificaciones: [], documentos: [], cobertura: { cuentas: [] } });
const cuenta = (extra = {}) => ({ etiqueta: "Débito sintético", institucion: "banco-sintetico", saldo_centavos: null, ...extra });
const componer = (c) => componerPendientesDatos({ ...base(), ...c });

test("I1: vacío no dice completo y cada fuente desconocida impide afirmar un total", () => {
  const vacio = componer({});
  assert.equal(vacio.estado, "sin-datos");
  assert.equal(vacio.n, 0);
  for (const [campo, fuente] of [["porEntidad", "registro"], ["participantes", "registro"], ["verificaciones", "verificacion"], ["documentos", "documentos"], ["cobertura", "cobertura"]]) {
    const p = componer({ [campo]: null });
    assert.equal(p.estado, "desconocido");
    assert.equal(p.n, null);
    assert.ok(p.desconocidas.includes(fuente));
    assert.equal(validarResumenDePendientes(resumenDePendientesDatos(p)), true);
  }
});

test("I1: cuenta nunca documentada aparece sin inventar meses ni titular desde el autor", () => {
  const p = componer({ porEntidad: { cuenta: [cuenta({ autor: "Persona alfa" })] } });
  const ficha = datosDeFicha(p, "cuenta", "DÉBITO SINTÉTICO");
  assert.ok(ficha.some((x) => x.motivo === "nunca-documentada" && x.alcance === "historia"));
  assert.ok(ficha.some((x) => x.clase === "titular"));
  assert.ok(ficha.every((x) => x.titular.estado === "por-asignar" && x.responsable === null));
  assert.equal(ficha.find((x) => x.clase === "estado").puede_actuar, "solo-capitan");
  assert.doesNotMatch(JSON.stringify(p.lista), /centavos|autor|saldo_centavos/);
});

test("I1: compartida aparece una sola vez, separada de responsable y permisos", () => {
  const p = componer({ porEntidad: { cuenta: [cuenta({ titular: "mancomunada" })] } });
  assert.ok(p.lista.every((x) => x.titular.estado === "compartida" && x.responsable === null));
  assert.equal(p.lista.filter((x) => x.clase === "titular").length, 0);
  assert.equal(new Set(p.lista.map((x) => x.clave)).size, p.lista.length);
  assert.deepEqual(titularDeDato({ participante_id: 2 }, base().participantes), { estado: "persona", persona: "Persona beta" });
  assert.deepEqual(titularDeDato({ titular: "desconocido", participante_id: 1 }, base().participantes), { estado: "por-asignar", persona: null });
  assert.deepEqual(titularDeDato({ participante_id: null }, base().participantes), { estado: "por-asignar", persona: null });
});

test("I1: una clave por hecho aunque dos paneles pidan el campo o cambie su motivo", () => {
  const entrada = { porEntidad: { cuenta: [cuenta()] }, requeridos: [
    { entidad: "cuenta", etiqueta: "Débito sintético", campo: "saldo", motivo: "campo-vacio" },
    { entidad: "cuenta", etiqueta: "DÉBITO SINTÉTICO", campo: "saldo", motivo: "vencido" },
  ] };
  const p = componer(entrada);
  assert.equal(p.lista.filter((x) => x.clase === "dato").length, 1);
  const clave = datosDeFicha(p, "cuenta", "Débito sintético").find((x) => x.clase === "dato").clave;
  assert.equal(clave, claveDePendiente("dato-por-confirmar", { entidad: "cuenta", etiqueta: " débito   sintético " }, "saldo"));
  assert.notEqual(clave, claveDePendiente("dato-por-confirmar", { entidad: "prestamo", etiqueta: "Débito sintético" }, "saldo"));
  assert.ok(resumenDePendientesDatos(p).claves.includes(clave));
  const sinRequeridos = componer({ porEntidad: entrada.porEntidad });
  assert.deepEqual(p.lista, sinRequeridos.lista);
  assert.deepEqual(componer(structuredClone(entrada)), p);
});

test("I1: cobertura y contrato conservan sus jueces y su alcance", () => {
  const d = { id: 1, tipo: "contrato-credito", sujeto_entidad: "prestamo", sujeto_etiqueta: "Préstamo sintético", origen_sha256: "a".repeat(64), vigencia_hasta: "2026-01-01" };
  const p = componer({ documentos: [d], porEntidad: { cuenta: [cuenta({ titular: "Persona beta" })] },
    cobertura: { cuentas: [{ cuenta: "banco-sintetico", filas: [{ periodo: "2026-10", estado: "en-disco", legible: "?" }] }] } });
  assert.equal(p.lista.find((x) => x.clase === "estado").motivo, "lectura-desconocida");
  assert.equal(p.lista.find((x) => x.clase === "estado").titular.persona, "Persona beta");
  assert.equal(p.por_clase.documento, 2);
  assert.ok(!("clasificacion" in p.por_clase));
  assert.equal(p.campos.total, 1);
  assert.equal(p.campos.verificados, 0);
  assert.equal(validarResumenDePendientes(resumenDePendientesDatos(p)), true);
  const confirmada = componer({ porEntidad: { cuenta: [cuenta({ saldo_centavos: 0, titular: "Persona alfa" })] },
    verificaciones: [{ entidad: "cuenta", etiqueta: "Débito sintético", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: hoy }],
    cobertura: { cuentas: [{ cuenta: "banco-sintetico", filas: [{ periodo: "2026-10", estado: "cargado" }] }] } });
  assert.equal(confirmada.estado, "sin-pendientes-observados");
  assert.equal(confirmada.campos.verificados, 1);
});

test("I1: retiradas no exigen estados; vínculo ambiguo no elige titular", () => {
  const p = componer({ cobertura: { cuentas: [{ cuenta: "retirada-sintetica", retirada: true, filas: [{ periodo: "2026-01", estado: "falta" }] }] } });
  assert.equal(p.lista.length, 0);
  const compartida = componer({ porEntidad: { cuenta: [cuenta({ titular: "Persona alfa" }), cuenta({ etiqueta: "Otra sintética", titular: "Persona beta" })] },
    cobertura: { cuentas: [{ cuenta: "banco-sintetico", filas: [{ periodo: "2026-10", estado: "falta" }] }] } });
  assert.equal(compartida.lista.filter((x) => x.clase === "estado").length, 1);
  assert.equal(compartida.lista.find((x) => x.clase === "estado").titular.estado, "por-asignar");
  assert.equal(compartida.lista.filter((x) => x.motivo === "vinculo-ambiguo").length, 2);
});

// P8 (recibo 0426): un pendiente por objeto que FALTA. Sólo se afirma con la tabla leída y vacía.
test("ROJO→VERDE P8: sin ningún ingreso, «falta tu ingreso» es UN pendiente del hogar con clave fija", () => {
  const p = componer({ porEntidad: { cuenta: [cuenta({ titular: "mancomunada" })], ingreso: [] } });
  const falta = p.lista.filter((x) => x.causa === "objeto-faltante");
  assert.equal(falta.length, 1);
  assert.deepEqual([falta[0].clase, falta[0].objeto, falta[0].alcance, falta[0].motivo], ["dato", INGRESO_DEL_HOGAR, "existencia", "sin-ingreso"]);
  assert.equal(falta[0].clave, claveDePendiente("objeto-faltante", INGRESO_DEL_HOGAR, "existencia"));
  assert.equal(falta[0].puede_actuar, "solo-capitan", "se da de alta en la terminal de la Mac");
  assert.equal(validarResumenDePendientes(resumenDePendientesDatos(p)), true);
  // Con un ingreso (aunque sin montos todavía) ya no falta el objeto; sin la tabla leída no se afirma.
  assert.ok(!componer({ porEntidad: { cuenta: [cuenta()], ingreso: [{ etiqueta: "Ingreso sintético" }] } }).lista.some((x) => x.causa === "objeto-faltante"));
  assert.ok(!componer({ porEntidad: { cuenta: [cuenta()] } }).lista.some((x) => x.causa === "objeto-faltante"), "sin la clave, no leer no es «no hay»");
  assert.ok(!componer({ porEntidad: { ingreso: [] }, participantes: null }).lista.some((x) => x.causa === "objeto-faltante"), "sin registro leído no se afirma");
});
