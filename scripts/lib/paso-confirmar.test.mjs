// Tests de `paso-confirmar.mjs` (PP7, recibo 0418): la composición PURA de las tarjetas del paso
// «confirmar» de una cuenta. Sintético: ningún valor sale de un documento real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tarjetasDeConfirmar, TIPOS_DE_TARJETA } from "./paso-confirmar.mjs";
import { TIPOS_DE_TARJETA_CONFIRMACION, FORMAS_DE_TARJETA_CONFIRMACION, PASOS_DE_CUENTA_APP, RESPUESTAS_DE_CONFIRMACION } from "./app-local/contrato.mjs";
import { claveDePendiente } from "./pendientes-datos.mjs";
import { FUENTES_POR_CAMPO } from "./plan-verificacion.mjs";

const objeto = { entidad: "tarjeta", etiqueta: "tarjeta sintética" };
const pendiente = (causa, alcance, extra = {}) => {
  const p = { clase: "dato", causa, alcance, objeto, motivo: "campo-vacio", titular: { estado: "por-asignar", persona: null },
    entidad: objeto.entidad, etiqueta: objeto.etiqueta, campo: alcance, responsable: null, puede_actuar: "escritura", ...extra };
  return { ...p, clave: claveDePendiente(p.causa, p.objeto, p.alcance) };
};
const paso = (pendientes) => ({ paso: "confirmar", n: pendientes.length, pendientes, meses: [], sin_mes: false });
const campo = (bandera, campoN, extra = {}) => ({ bandera, campo: campoN, valor: null, importe: false, verificable: true,
  fuentes: FUENTES_POR_CAMPO.tarjeta[campoN] ?? null, origen: null, dato: null, ...extra });

test("PP7: una tarjeta por pendiente del paso; la diferencia absorbe el «por confirmar» de su campo", () => {
  const pend = [pendiente("dato-por-confirmar", "tasa"), pendiente("diferencia-de-fuentes", "tasa", { motivo: "documento-discrepa" }),
    pendiente("dato-por-confirmar", "limite")];
  const dato = { estado: "diferencia",
    seleccion: { id: 3, valor: "48", canal: "usuario", fuente: "declarado", fecha: "2026-09-01", autor: null, origen: "respuesta" },
    contra: { id: 7, valor: "50", canal: "documento", fuente: "estado-de-cuenta", fecha: "2026-11-01", autor: null, origen: "lectura" } };
  const tarjetas = tarjetasDeConfirmar(paso(pend), [campo("tasa", "tasa", { valor: "48", dato }), campo("limite", "limite", { valor: 3000000, importe: true })]);
  assert.deepEqual(tarjetas.map((t) => t.tipo), ["diferencia", "valor"]);
  const [dif, lim] = tarjetas;
  assert.equal(dif.diferencia.documento.id, 7);
  assert.equal(dif.diferencia.respuesta.id, 3);
  assert.equal(dif.diferencia.documento.canal, "documento");
  assert.equal(lim.forma, "importe");
  // La partición se conserva en claves: ninguna se pierde (la de «por confirmar» de tasa la cubre la elección).
  assert.ok(tarjetas.every((t) => pend.some((p) => p.clave === t.clave)));
});

test("PP7: «Sí» sólo donde `declarado` es admisible y ningún papel respalda el dato", () => {
  const limite = campo("limite", "limite", { valor: 3000000, importe: true, origen: { estado: "solo-declarado", fuente: "declarado", fecha: "2026-08-01" } });
  const [t1] = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "limite", { motivo: "solo-declarado" })]), [limite]);
  assert.equal(t1.tipo, "valor");
  assert.equal(t1.si, true, "declarado es admisible en limite y no hay papel: «Sí, es ese»");
  // Papel vencido: «Sí» no re-declara sobre un papel; se confirma con uno nuevo (por «Cambió»).
  const tasaVencida = campo("tasa", "tasa", { valor: "60", origen: { estado: "vencido", fuente: "estado-de-cuenta", fecha: "2026-01-05" } });
  const [t2] = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "tasa", { motivo: "vencido" })]), [tasaVencida]);
  assert.equal(t2.si, false);
  // El CAT no admite declarado (FUENTES_POR_CAMPO): jamás «Sí» de memoria.
  const cat = campo("cat", "cat", { valor: "61.2", origen: null });
  const [t3] = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "cat", { motivo: "nunca-verificado" })]), [cat]);
  assert.equal(t3.tipo, "valor");
  assert.equal(t3.si, false);
  assert.deepEqual(t3.fuentes.map((f) => f.id), FUENTES_POR_CAMPO.tarjeta.cat);
});

test("PP7: la tarjeta vacía no tiene «Sí» y las fuentes con papel marcan su fecha", () => {
  const [t] = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "corte")]), [campo("corte", "corte")]);
  assert.equal(t.tipo, "vacia");
  assert.equal(t.si, false);
  assert.deepEqual(t.fuentes, [
    { id: "estado-de-cuenta", con_fecha: true },
    { id: "portal", con_fecha: false },
  ]);
  // El día de pago del préstamo no lleva papel: sin botones de fuente.
  const prestamo = { entidad: "prestamo", etiqueta: "préstamo sintético" };
  const p = pendiente("dato-por-confirmar", "dia_pago", { objeto: prestamo, entidad: "prestamo", etiqueta: prestamo.etiqueta });
  const [d] = tarjetasDeConfirmar(paso([p]), [{ bandera: "dia-pago", campo: "dia_pago", valor: null, importe: false, verificable: false, fuentes: null, origen: null }]);
  assert.equal(d.tipo, "vacia");
  assert.deepEqual(d.fuentes, []);
});

test("PP7: lo que no es dato de una pregunta conserva su acto de siempre (tarea), nunca se pierde", () => {
  const tit = pendiente("titular-no-declarado", "titular", { clase: "titular", via: "ficha" });
  const vin = pendiente("vinculo-documental", "institucion", { clase: "vinculo", via: "ficha" });
  const doc = pendiente("esperando-documento", "tasa", { clase: "documento", via: "documentos" });
  const compra = pendiente("compra-por-confirmar", "ref-sintetica", { via: "anotar" });
  const tarjetas = tarjetasDeConfirmar(paso([tit, vin, doc, compra]), []);
  assert.deepEqual(tarjetas.map((t) => t.tipo), ["tarea", "tarea", "tarea", "tarea"]);
  assert.equal(tarjetas[0].tarea.via, "ficha");
  assert.equal(tarjetas[2].tarea.via, "documentos");
  assert.equal(tarjetas[3].tarea.causa, "compra-por-confirmar");
});

test("PP7: defectos visibles, jamás callados: campo ausente o diferencia resuelta caen en «tarea»", () => {
  const sinCampo = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "limite")]), []);
  assert.equal(sinCampo[0].tipo, "tarea", "el pendiente sin su campo no se inventa una tarjeta");
  const resuelta = campo("tasa", "tasa", { valor: "50", dato: { estado: "documento", seleccion: { id: 7 }, contra: null } });
  const [t] = tarjetasDeConfirmar(paso([pendiente("diferencia-de-fuentes", "tasa", { motivo: "documento-discrepa" })]), [resuelta]);
  assert.equal(t.tipo, "tarea", "la diferencia que ya no es diferencia no muestra dos lados vacíos");
  assert.deepEqual(tarjetasDeConfirmar(null, []), []);
});

test("PP7: los vocabularios son los del contrato (una sola lista por concepto)", () => {
  assert.deepEqual([...TIPOS_DE_TARJETA], [...TIPOS_DE_TARJETA_CONFIRMACION]);
  assert.deepEqual([...PASOS_DE_CUENTA_APP], ["estados", "saldo-hoy", "confirmar"]);
  assert.deepEqual([...RESPUESTAS_DE_CONFIRMACION], ["si", "cambio"]);
  assert.ok(FORMAS_DE_TARJETA_CONFIRMACION.includes("importe") && FORMAS_DE_TARJETA_CONFIRMACION.includes("texto"));
});

// ── P5 y D1 (recibos 0425 y 0423): contestado · espera papel, y «¿cuánto debes hoy?» ───────────
import { papelQueConfirma, tarjetaDeDeudaHoy, DEUDA_DE_HOY } from "./paso-confirmar.mjs";
import { validarEstado } from "./app-local/contrato.mjs";

test("P5: lo contestado que espera papel lo dice su tarjeta, con el papel que lo confirmaría (sin mes fuera de un saldo)", () => {
  const p = pendiente("dato-por-confirmar", "limite", { motivo: "solo-declarado", espera_papel: true });
  const [t] = tarjetasDeConfirmar(paso([p]), [campo("limite", "limite", { valor: 3000000, importe: true,
    origen: { estado: "solo-declarado", fuente: "declarado", fecha: "2026-12-02" } }), campo("corte", "corte", { valor: 12 })]);
  assert.equal(t.espera_papel, true);
  assert.deepEqual(t.papel, { fuentes: ["estado-de-cuenta", "portal"], periodo: null }, "un límite lo confirma cualquier estado");
  const [n] = tarjetasDeConfirmar(paso([pendiente("dato-por-confirmar", "tasa", { motivo: "nunca-verificado" })]), [campo("tasa", "tasa", { valor: "48" })]);
  assert.equal(n.espera_papel, false);
  assert.equal(n.papel, null);
});

test("papelQueConfirma: el primer estado cuyo corte cubre tu respuesta, sólo en un saldo y con corte", () => {
  assert.deepEqual(papelQueConfirma("tarjeta", "saldo", { desde: "2026-12-02", corte: 12 }), { fuentes: ["estado-de-cuenta", "portal"], periodo: "2026-12" });
  assert.equal(papelQueConfirma("tarjeta", "saldo", { desde: "2026-12-12", corte: 12 }).periodo, "2026-12", "el día del corte lo cubre");
  assert.equal(papelQueConfirma("tarjeta", "saldo", { desde: "2026-12-20", corte: 12 }).periodo, "2027-01", "ya pasó el corte: el de enero");
  assert.equal(papelQueConfirma("tarjeta", "saldo", { desde: "2026-12-20", corte: null }).periodo, null, "sin corte no se nombra un mes");
  assert.deepEqual(papelQueConfirma("prestamo", "monto", { desde: "2026-12-02" }).fuentes, ["estado-de-cuenta", "portal"], "lo de memoria no confirma");
  assert.equal(papelQueConfirma("prestamo", "monto", { desde: "2026-12-02", corte: 12 }).periodo, "2026-12");
});

test("D1: «¿cuánto debes hoy?» en tarjeta y préstamo; dice lo que dijiste y el papel que lo validará; no duplica una tarjeta del paso", () => {
  assert.deepEqual(DEUDA_DE_HOY, { tarjeta: "saldo", prestamo: "monto" });
  const saldo = campo("saldo", "saldo", { valor: 800000, importe: true, origen: { estado: "solo-declarado", fuente: "declarado", fecha: "2026-12-02" },
    dato: { estado: "ajuste", seleccion: { id: 9, valor: 800000, canal: "usuario", fuente: "declarado", fecha: "2026-12-02" } } });
  const t = tarjetaDeDeudaHoy("tarjeta", [saldo], [], { corte: 12, hoy: "2026-12-02" });
  assert.equal(t.tipo, "deuda-hoy");
  assert.deepEqual(t.tuya, { fecha: "2026-12-02", papel: { fuentes: ["estado-de-cuenta", "portal"], periodo: "2026-12" } });
  assert.equal(tarjetaDeDeudaHoy("cuenta", [saldo], []), null, "una cuenta no debe: no lleva esta tarjeta");
  assert.equal(tarjetaDeDeudaHoy("tarjeta", [saldo], [{ campo: "saldo" }]), null, "si ya es una tarjeta del paso, ahí se contesta");
  // El contrato de la página la acepta y niega lo que duplica.
  const base = { pagina: "confirmar", entidad: "tarjeta", etiqueta: "x", pasos: [], al_dia: false, n: 0, tarjetas: [], campos: [], deuda_hoy: t };
  assert.deepEqual(validarEstado(base).filter((x) => x.startsWith("confirmar")), []);
  assert.ok(validarEstado({ ...base, entidad: "cuenta" }).includes("confirmar.deuda_hoy:sin-forma"));
});
