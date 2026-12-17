// formulario-nomina.test — los sabotajes de SPEC-PL§N1 (enmendada 2026-09-05).
//
// TODOS LOS MONTOS DE ESTE ARCHIVO SON INVENTADOS Y EVIDENTES (11111.11, 22222.22…). Los datos
// del formulario son de una TERCERA PERSONA: no hay, ni puede haber, un fixture real acá. Los
// montos inventados existen justamente para poder AFIRMAR que no salen por ninguna rendija.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SECCIONES, EXCLUIDOS, CAMPOS_TARJETA, cruceDeCampos, planDeEnvio, resumenDePlan,
  paginaFormulario, paginaAcuse, paginaRechazo, paginaParcial, plantillaMarkdown, nombreDeControl, seccion,
  horaDeReloj, selloDeReloj, bloquesDeSeccion, nombreDeCasilla, controlesDelFormulario,
  valoresDeBorrador, borradorDeCuerpo, bloquesQueExigeElBorrador, resumenDeBorrador,
  archivoDeBorrador, borradoresCaducados, DIR_BORRADORES, BORRADOR_CADUCA_DIAS, BORRADOR_MAX_LARGO,
  controlesDeCampo, entidadDeCampo, mensajeDeRechazo, SUFIJOS_HORIZONTE, HORIZONTE_INDEFINIDO,
} from "./formulario-nomina.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION, RE_DISPONE_EN } from "./perfil-laboral.mjs";
import { CAMPOS_GASTO_FIJO } from "./gasto-fijo.mjs";
import { FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";
import { RECEPTOR_EXENTO, ENSAYO_EXENTO, ARNES_EXENTO, auditarImports } from "./onboarding-privacy.mjs";
import { recordatorioDeGastos } from "./recordatorio-gastos.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** El recordatorio REAL: el que sale de `taxonomy.json`, el mismo que le pasa el receptor.
 *  Se lee del archivo y no se escribe acá, porque el punto entero de la lista es que salga de
 *  SU gasto medido y no de un catálogo inventado — tampoco inventado en un test. */
const recordatorioReal = () =>
  recordatorioDeGastos(JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"))).items;

// Montos INVENTADOS. Si alguno aparece en una salida leak-safe, el test lo caza.
const INVENTADO = {
  sueldo: "11111.11",
  fondo: "22222.22",
  saldo: "33333.33",
  limite: "44444.44",
  gasto: "55555.55",
};

/** Un envío completo con datos inventados — el que llenaría alguien de verdad, pero sin serlo. */
function envioCompleto() {
  return {
    "ingreso.modalidad": "observado",
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.periodicidad_pago": "quincenal",
    "ingreso.dia_pago": "15",
    "ingreso.dia_pago_2": "30",
    "ingreso.inicio": "2023-03-01",
    "ingreso.aguinaldo_dias": "15",
    "ingreso.dias_vacaciones": "12",
    "ingreso.prima_vacacional_pct": "25",
    "prestacion.1.tipo": "fondo_ahorro",
    "prestacion.1.clase_flujo": "entrada-real",
    "prestacion.1.monto": INVENTADO.fondo,
    "prestacion.1.pct_propia": "6.5",
    "prestacion.1.base_neto": "neto-ya-descuenta-aporte",
    "prestacion.1.cadencia": "quincenal",
    // DOS disposiciones al año, marcadas casilla por casilla. No es una ventana de dos meses
    // seguidos: son dos meses cualesquiera, y por eso son dos casillas y no una combinación.
    "prestacion.1.dispone_en.01": "01",
    "prestacion.1.dispone_en.12": "12",
    "tarjeta.1.etiqueta": "tarjeta-inventada",
    "tarjeta.1.institucion": "banco-inventado",
    "tarjeta.1.saldo": INVENTADO.saldo,
    "tarjeta.1.limite": INVENTADO.limite,
    "tarjeta.1.corte": "5",
  };
}

// --- El cruce que §N1 mandaba testear ------------------------------------------

test("§N1: preguntados ∪ excluidos == los campos de la entidad (ningún hueco silencioso)", () => {
  const cruce = cruceDeCampos();
  for (const [entidad, r] of Object.entries(cruce)) {
    assert.deepEqual(r.faltantes, [], `${entidad}: campo de la entidad sin pregunta NI motivo declarado`);
    assert.deepEqual(r.sobrantes, [], `${entidad}: pregunta del formulario que no aterriza en ningún slot`);
  }
});

test("ROJO §N1: un campo NUEVO en la entidad sin entrada en el form ⇒ faltante (no pasa callado)", () => {
  const cruce = cruceDeCampos({
    ingreso: [...Object.keys(CAMPOS_INGRESO), "bono_navideno_inventado"],
    prestacion: Object.keys(CAMPOS_PRESTACION),
    tarjeta: CAMPOS_TARJETA,
  });
  assert.deepEqual(cruce.ingreso.faltantes, ["bono_navideno_inventado"]);
  // Y lo mismo del lado del gasto: el campo portante no puede desaparecer del formulario.
  const sinClase = cruceDeCampos({ gasto_fijo: [...Object.keys(CAMPOS_GASTO_FIJO), "cadencia_inventada"] });
  assert.deepEqual(sinClase.gasto_fijo.faltantes, ["cadencia_inventada"]);
});

test("§N1 enm(4) · el cruce cubre gasto_fijo y evento ENTEROS, incluido el campo portante", () => {
  // La entidad `gasto_fijo` tiene tres campos y el formulario los pregunta los tres: sin
  // `clase_flujo` no se puede saber si el dinero se consume, que es la pregunta que trajo esta
  // sección. `evento.deadline` se pregunta DOS VECES (el horizonte de un gasto y el compromiso
  // suelto) y el cruce tiene que verlo igual.
  const cruce = cruceDeCampos();
  assert.deepEqual(cruce.gasto_fijo.preguntados.sort(), ["clase_flujo", "cuenta_destino", "monto"]);
  assert.ok(cruce.evento.preguntados.filter((c) => c === "deadline").length === 2,
    "el deadline se pregunta en las dos secciones; el cruce las cuenta a las dos");
  assert.deepEqual(cruce.evento.faltantes, []);
});

test("§N1 enm(4) · la pregunta del horizonte aterriza en `evento`, no en el gasto fijo", () => {
  // Si `hasta` se contara como campo del gasto, el cruce diría que `gasto_fijo` tiene una
  // pregunta de más Y que `evento.deadline` no se pregunta: se equivocaría en las dos
  // direcciones a la vez, y las dos parecen benignas por separado.
  const gasto = seccion("gasto");
  assert.equal(entidadDeCampo(gasto, gasto.campos.find((c) => c.nombre === "hasta")), "evento");
  assert.equal(entidadDeCampo(gasto, gasto.campos.find((c) => c.nombre === "monto")), "gasto_fijo");
});

test("cada exclusión trae su MOTIVO escrito (una exclusión sin motivo es un olvido disfrazado)", () => {
  for (const campos of Object.values(EXCLUIDOS)) {
    for (const [campo, motivo] of Object.entries(campos)) {
      assert.ok(typeof motivo === "string" && motivo.length > 40, `${campo}: motivo demasiado corto`);
    }
  }
});

// --- El plan de envío ----------------------------------------------------------

test("plan: orden ingreso → prestación → tarjeta (el titular fail-closed necesita el ingreso antes)", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  assert.deepEqual(plan.pasos.map((p) => p.entidad), ["ingreso", "prestacion", "tarjeta"]);
  assert.equal(plan.pasos[0].args[0], "set-ingreso");
  assert.equal(plan.pasos[1].args[0], "set-prestacion");
  assert.equal(plan.pasos[2].args[0], "set-tarjeta");
});

test("plan: la prestación y la tarjeta cuelgan del ingreso de ESTE envío (--titular derivado)", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  for (const p of plan.pasos.slice(1)) {
    assert.equal(p.args[p.args.indexOf("--titular") + 1], "pareja");
  }
  assert.equal(plan.pasos[1].etiqueta, "pareja-fondo_ahorro");
});

test("plan: modalidad observado ⇒ --neto; modalidad modelo ⇒ --bruto (una pregunta, dos destinos)", () => {
  const obs = planDeEnvio({ "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo }, { etiqueta: "pareja" });
  assert.ok(obs.pasos[0].args.includes("--neto"));
  assert.ok(!obs.pasos[0].args.includes("--bruto"));
  const mod = planDeEnvio({ "ingreso.modalidad": "modelo", "ingreso.monto": INVENTADO.sueldo }, { etiqueta: "pareja" });
  assert.ok(mod.pasos[0].args.includes("--bruto"));
  assert.ok(!mod.pasos[0].args.includes("--neto"));
});

test("plan: VACÍO = ausente, JAMÁS cero (la regla de ops/perfil.sh, intacta)", () => {
  const plan = planDeEnvio({
    "ingreso.modalidad": "observado",
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.dia_pago": "",       // Enter vacío
    "ingreso.aguinaldo_dias": "   ", // sólo espacios: lo mismo
  }, { etiqueta: "pareja" });
  const args = plan.pasos[0].args;
  assert.ok(!args.includes("--dia-pago"), "un campo vacío no puede generar su bandera");
  assert.ok(!args.includes("--aguinaldo-dias"));
  assert.ok(!args.includes("0"), "y muchísimo menos un cero");
  assert.deepEqual(plan.pasos[0].campos, ["modalidad", "neto"]);
});

// --- VARIAS prestaciones (el hueco que el capitán chocó el 2026-09-05) ---------

test("§N1 enm · el formulario admite VARIAS prestaciones, y todas van DESPUÉS del ingreso", () => {
  // "corrige que se puedan agregar mas beneficios laborales. solo puedo escoger 1."
  const plan = planDeEnvio({
    ...envioCompleto(),
    "prestacion.2.tipo": "vales",
    "prestacion.2.clase_flujo": "reduce-vida",
    "prestacion.2.desde": "2026-10",
    "prestacion.3.tipo": "bono",
    "prestacion.3.clase_flujo": "entrada-real",
    "prestacion.3.cadencia": "anual",
  }, { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  assert.deepEqual(plan.pasos.map((p) => p.entidad),
    ["ingreso", "prestacion", "prestacion", "prestacion", "tarjeta"]);
  // EL ORDEN NO SE PUEDE AFLOJAR: `set-prestacion` valida `titular` fail-closed contra los
  // ingresos que EXISTEN, así que ninguna prestación puede adelantarse al ingreso.
  assert.equal(plan.pasos[0].entidad, "ingreso");
  assert.deepEqual(plan.pasos.slice(1, 4).map((p) => p.etiqueta),
    ["pareja-fondo_ahorro", "pareja-vales", "pareja-bono"]);
  for (const p of plan.pasos.slice(1)) assert.equal(p.args[p.args.indexOf("--titular") + 1], "pareja");
});

test("§N1 enm SABOTAJE · dos prestaciones del MISMO tipo NO pueden pisarse (upsert por etiqueta)", () => {
  // `set-prestacion` es un upsert por etiqueta: dos bloques `bono` derivando `pareja-bono`
  // habrían escrito uno encima del otro reportando ÉXITO las dos veces — el instrumento
  // diciendo "guardado" mientras borra.
  const plan = planDeEnvio({
    "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo,
    "prestacion.1.tipo": "bono", "prestacion.1.clase_flujo": "entrada-real", "prestacion.1.cadencia": "anual",
    "prestacion.2.tipo": "bono", "prestacion.2.clase_flujo": "entrada-real", "prestacion.2.cadencia": "mensual",
    "prestacion.3.tipo": "bono", "prestacion.3.clase_flujo": "latente",
  }, { etiqueta: "pareja" });
  const etiquetas = plan.pasos.filter((p) => p.entidad === "prestacion").map((p) => p.etiqueta);
  assert.deepEqual(etiquetas, ["pareja-bono", "pareja-bono-2", "pareja-bono-3"]);
  assert.equal(new Set(etiquetas).size, 3, "tres bloques llenos tienen que ser tres filas distintas");
  // y la terminal del capitán VE las tres etiquetas, no una repetida
  const resumen = resumenDePlan(plan).join("\n");
  for (const e of etiquetas) assert.ok(resumen.includes(e), `el resumen esconde ${e}`);
});

test("§N1 enm · un bloque de prestación vacío no inventa nada; uno a medio llenar SÍ llega al guard", () => {
  const plan = planDeEnvio({
    "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo,
    "prestacion.2.tipo": "vales", // sin clase_flujo: incompleta, pero declarada
    "prestacion.3.monto": "99999.99", // sin tipo NI clase: bloque que ella no llenó
  }, { etiqueta: "pareja" });
  const prest = plan.pasos.filter((p) => p.entidad === "prestacion");
  assert.equal(prest.length, 1, "sólo el bloque con tipo o clase produce un paso");
  assert.equal(prest[0].etiqueta, "pareja-vales");
  // El bloque 3 no viaja: ni su etiqueta ni su monto. Los guards del CLI juzgan el bloque 2.
  assert.ok(!JSON.stringify(plan).includes("99999.99"), "un bloque sin llenar no filtra su valor");
});

test("§N1 enm · el número de bloques del PLAN es el mismo que el de la PÁGINA", () => {
  // Si el plan leyera menos bloques de los que la página dibuja, lo escrito en el último se
  // perdería en silencio — el instrumento mintiendo en la dirección que tranquiliza.
  const cuerpo = { "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo };
  for (let i = 1; i <= 6; i++) { cuerpo[`prestacion.${i}.tipo`] = "bono"; cuerpo[`prestacion.${i}.clase_flujo`] = "latente"; }
  const conSeis = planDeEnvio(cuerpo, { etiqueta: "pareja", prestaciones: 6 });
  assert.equal(conSeis.pasos.filter((p) => p.entidad === "prestacion").length, 6);
  const html = paginaFormulario({ etiqueta: "pareja", prestaciones: 6 });
  for (let i = 1; i <= 6; i++) assert.ok(html.includes(`name="prestacion.${i}.tipo"`), `falta el bloque ${i}`);
  // y por default son CUATRO, uno por cada tipo del vocabulario cerrado
  assert.equal(planDeEnvio(cuerpo, { etiqueta: "pareja" }).pasos.filter((p) => p.entidad === "prestacion").length, 4);
});

// --- GASTOS FIJOS y COMPROMISOS: lo que el capitán pidió el 2026-09-06 ---------
//
// El encargo trajo dos ejemplos y una frase: planes personales de retiro, manutención de
// dependientes, y *"ayúdame a que no se me olvide"*. Los dos ejemplos NO son la misma cosa, y
// esa diferencia es lo que estos tests protegen.

/** Un bloque de gasto fijo, con los nombres de control que la página dibuja. */
function bloqueGasto(i, { etiqueta, monto, clase, cuenta, hastaMes, nunca } = {}) {
  const c = {};
  const set = (campo, v) => { if (v != null) c[nombreDeControl("gasto", campo, i)] = v; };
  set("etiqueta", etiqueta);
  set("monto", monto);
  set("clase", clase);
  set("cuenta_destino", cuenta);
  const base = nombreDeControl("gasto", "hasta", i);
  if (hastaMes != null) c[nombreDeCasilla(base, SUFIJOS_HORIZONTE.mes)] = hastaMes;
  if (nunca) c[nombreDeCasilla(base, SUFIJOS_HORIZONTE.indefinido)] = HORIZONTE_INDEFINIDO;
  return c;
}

const conIngreso = (extra) => ({
  "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo, ...extra,
});

test("§N1 enm(4) · EL PLAN DE RETIRO NO ES UN GASTO: viaja con su clase y su cuenta destino", () => {
  // El caso entero del encargo, en puro. Si `--clase-flujo` no llegara, el CLI guardaría un
  // gasto plano y ese dinero saldría de la caja del mes sin llegar a ninguna cuenta.
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, {
    etiqueta: "plan de retiro", monto: INVENTADO.gasto, clase: "transferencia-interna", cuenta: "ahorro-inventado",
  })), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  const paso = plan.pasos.find((p) => p.entidad === "gasto_fijo");
  assert.equal(paso.args[0], "set-gasto-fijo");
  assert.equal(paso.args[paso.args.indexOf("--clase-flujo") + 1], "transferencia-interna");
  assert.equal(paso.args[paso.args.indexOf("--cuenta-destino") + 1], "ahorro-inventado");
  assert.deepEqual(paso.campos.sort(), ["clase_flujo", "cuenta_destino", "monto"]);
});

test("§N1 enm(4) · la manutención SÍ es gasto, y no arrastra cuenta destino", () => {
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, {
    etiqueta: "manutención", monto: INVENTADO.gasto, clase: "gasto-real",
  })), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  const paso = plan.pasos.find((p) => p.entidad === "gasto_fijo");
  assert.equal(paso.args[paso.args.indexOf("--clase-flujo") + 1], "gasto-real");
  assert.ok(!paso.args.includes("--cuenta-destino"), "un gasto que se consume no acumula en ningún lado");
});

test("§N1 enm(4) SABOTAJE · un gasto fijo SIN decir qué pasa con el dinero se RECHAZA", () => {
  // Es la única pregunta obligatoria de un bloque repetible en todo el formulario, y por la
  // misma razón que `modalidad` en el sueldo: sin ella el monto no significa nada. Un gasto
  // fijo sin clase se lee como dinero consumido — y aplicado a un plan de retiro, borra el
  // ahorro de alguien de su propio patrimonio.
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, { etiqueta: "plan de retiro", monto: INVENTADO.gasto })),
    { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["gasto-sin-clase:plan de retiro"]);
  assert.deepEqual(plan.pasos, [], "un plan rechazado no escribe NADA, ni el ingreso");
  // Y se le dice en su lengua, nombrando cuál de los seis bloques fue.
  assert.match(mensajeDeRechazo(plan.errores[0]), /plan de retiro/);
  assert.match(mensajeDeRechazo(plan.errores[0]), /se gasta o si se ahorra/);
});

test("§N1 enm(4) · el HORIZONTE de un gasto fijo emite un `evento` con LA MISMA etiqueta", () => {
  // El cruce gasto_fijo↔evento es por NOMBRE (`normalizarCompromisos`), y es lo único que
  // saca a un gasto fijo de `sin-evento-con-deadline`. Un nombre distinto lo dejaría ahí.
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, {
    etiqueta: "terreno", monto: INVENTADO.gasto, clase: "gasto-real", hastaMes: "2029-06",
  })), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  const [gasto, evento] = plan.pasos.filter((p) => p.entidad !== "ingreso");
  assert.equal(gasto.entidad, "gasto_fijo");
  assert.equal(evento.entidad, "evento");
  assert.equal(evento.etiqueta, gasto.etiqueta, "si los nombres no coinciden, el horizonte no cruza con nada");
  assert.equal(evento.args[evento.args.indexOf("--deadline") + 1], "2029-06");
  // El `hasta` NO viaja con el gasto: no es un campo suyo.
  assert.ok(!gasto.args.includes("--deadline"));
});

test("§N1 enm(4) · “no se acaba nunca” es una PALABRA del modelo, no un campo vacío", () => {
  // `indefinido` es un VALOR: sin él, "todavía no lo averigüé" y "no tiene fin" quedan
  // indistinguibles y el aviso de calendario incompleto se queda prendido para siempre.
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, {
    etiqueta: "luz", monto: INVENTADO.gasto, clase: "gasto-real", nunca: true,
  })), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  const evento = plan.pasos.find((p) => p.entidad === "evento");
  assert.equal(evento.args[evento.args.indexOf("--deadline") + 1], HORIZONTE_INDEFINIDO);
});

test("§N1 enm(4) SABOTAJE · marcar “nunca” Y poner un mes se RECHAZA (no se elige por ella)", () => {
  const plan = planDeEnvio(conIngreso(bloqueGasto(1, {
    etiqueta: "luz", monto: INVENTADO.gasto, clase: "gasto-real", hastaMes: "2029-06", nunca: true,
  })), { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["horizonte-contradictorio:Gasto fijo 1"]);
  assert.match(mensajeDeRechazo(plan.errores[0]), /Gasto fijo 1/, "se nombra el bloque, no “hay un error”");
});

test("§N1 enm(4) SABOTAJE · dos gastos con el MISMO nombre se rechazan (el upsert borraría uno)", () => {
  // `set-gasto-fijo` es un upsert por etiqueta: el segundo pisa al primero REPORTANDO ÉXITO LAS
  // DOS VECES. Un instrumento que dice "guardado" mientras borra es peor que uno que falla.
  const plan = planDeEnvio(conIngreso({
    ...bloqueGasto(1, { etiqueta: "colegiatura", monto: INVENTADO.gasto, clase: "gasto-real" }),
    ...bloqueGasto(2, { etiqueta: "colegiatura", monto: INVENTADO.saldo, clase: "gasto-real" }),
  }), { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["etiqueta-repetida:gasto fijo:colegiatura"]);
  assert.match(mensajeDeRechazo(plan.errores[0]), /el segundo borra al primero/);
  // Y no se resuelve con un sufijo: `colegiatura-2` dejaría de cruzar con su `evento`.
  assert.ok(!plan.pasos.some((p) => /-2$/.test(p.etiqueta)));
});

test("§N1 enm(4) SABOTAJE · dos tarjetas con el mismo nombre también (el hueco viejo)", () => {
  // La sección de tarjetas arrastraba el mismo defecto desde que es repetible.
  const plan = planDeEnvio(conIngreso({
    "tarjeta.1.etiqueta": "la azul", "tarjeta.1.institucion": "banco-a", "tarjeta.1.saldo": INVENTADO.saldo,
    "tarjeta.2.etiqueta": "la azul", "tarjeta.2.institucion": "banco-b", "tarjeta.2.saldo": INVENTADO.limite,
  }), { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["etiqueta-repetida:tarjeta:la azul"]);
});

test("alta de tarjeta: una etiqueta sin institución se rechaza nombrada", () => {
  const plan = planDeEnvio(conIngreso({ "tarjeta.1.etiqueta": "la sintética" }), { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["institucion-ausente:tarjeta:la sintética"]);
  assert.match(mensajeDeRechazo(plan.errores[0]), /Falta el banco/);
  assert.ok(!plan.pasos.some((p) => p.entidad === "tarjeta"));
});

test("§N1 enm(4) SABOTAJE · un compromiso que se llama como el horizonte de un gasto se rechaza", () => {
  // Los dos emiten `set-evento`. Con el mismo nombre, el segundo pisa el deadline del primero.
  const plan = planDeEnvio(conIngreso({
    ...bloqueGasto(1, { etiqueta: "terreno", monto: INVENTADO.gasto, clase: "gasto-real", hastaMes: "2029-06" }),
    "evento.1.etiqueta": "terreno", "evento.1.descripcion": "el terreno de allá",
  }), { etiqueta: "pareja" });
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.errores, ["etiqueta-repetida:compromiso:terreno"]);
});

test("§N1 enm(4) · un compromiso suelto entra solo, con su descripción y su fecha", () => {
  const plan = planDeEnvio(conIngreso({
    "evento.1.etiqueta": "boda", "evento.1.descripcion": "la boda",
    [nombreDeCasilla(nombreDeControl("evento", "deadline", 1), SUFIJOS_HORIZONTE.mes)]: "2027-11",
  }), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  const ev = plan.pasos.find((p) => p.entidad === "evento");
  assert.deepEqual(ev.campos.sort(), ["deadline", "descripcion"]);
  assert.equal(ev.args[ev.args.indexOf("--deadline") + 1], "2027-11");
});

test("§N1 enm(4) · un bloque con NOMBRE y nada más no escribe un evento vacío", () => {
  // Escribir `set-evento --etiqueta x` sin un solo campo crearía una fila que no dice nada y
  // que después aparece en el modelo como un compromiso sin horizonte.
  const plan = planDeEnvio(conIngreso({ "evento.1.etiqueta": "algo" }), { etiqueta: "pareja" });
  assert.ok(plan.ok);
  assert.ok(!plan.pasos.some((p) => p.entidad === "evento"));
});

test("§N1 enm(4) · un bloque de gasto en blanco se ignora (no es un gasto de cero)", () => {
  const plan = planDeEnvio(conIngreso({ ...bloqueGasto(2, { clase: "gasto-real" }) }), { etiqueta: "pareja" });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  assert.ok(!plan.pasos.some((p) => p.entidad === "gasto_fijo"), "sin nombre, el bloque no se llenó");
});

// --- LA LISTA QUE IMPIDE OLVIDAR ------------------------------------------------

test("§N1 enm(4) · la página TRAE el recordatorio, y sale de SU taxonomía", () => {
  const items = recordatorioReal();
  const html = paginaFormulario({ etiqueta: "pareja", recordatorio: items });
  for (const i of items) assert.ok(html.includes(i.texto), `el recordatorio perdió: ${i.texto}`);
  assert.match(html, /¿Se te olvida alguno\?/);
});

test("§N1 enm(4) · SUGERIR NO ES PREGUNTAR: el recordatorio no dibuja ni un control", () => {
  // 25 casillas cansan hasta que el formulario se abandona. La lista se lee; los bloques que se
  // llenan siguen siendo pocos y de texto libre.
  const html = paginaFormulario({ etiqueta: "pareja", recordatorio: recordatorioReal() });
  const bloque = html.match(/<div class="recuerdo">[\s\S]*?<\/div>/);
  assert.ok(bloque, "no se encontró el bloque del recordatorio");
  assert.ok(!/<input|<select|<textarea/.test(bloque[0]), "el recordatorio se lee, no se contesta");
});

test("§N1 enm(4) · sin taxonomía la página sale SIN lista, no con una lista inventada", () => {
  const html = paginaFormulario({ etiqueta: "pareja", recordatorio: [] });
  assert.ok(!html.includes("¿Se te olvida alguno?"), "sin fuente honesta, no se sugiere nada");
  assert.ok(html.includes("Gastos fijos de cada mes"), "pero la sección sigue estando");
});

// --- El calendario de entradas llega al carril ---------------------------------

test("§N1 enm · la quincena viaja del formulario al carril con sus DOS días", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  const args = plan.pasos[0].args;
  assert.equal(args[args.indexOf("--periodicidad-pago") + 1], "quincenal");
  assert.equal(args[args.indexOf("--dia-pago") + 1], "15");
  assert.equal(args[args.indexOf("--dia-pago-2") + 1], "30");
  // Y los meses de disposición llegan estructurados, no como frase. En orden de CALENDARIO:
  // marcar casillas no tiene orden, y el mismo par no puede producir dos valores distintos.
  const fondo = plan.pasos[1].args;
  assert.equal(fondo[fondo.indexOf("--dispone-en") + 1], "01,12");
  assert.equal(fondo[fondo.indexOf("--cadencia") + 1], "quincenal");
});

// --- LOS MESES DE DISPOSICIÓN: cualquier combinación, no una lista de casos previstos ------
// "el fondo de ahorro se puede disponer 2 veces al año y no viene esa opción" (2026-09-05).
// Eran doce meses sueltos + DOS combinaciones fijas en un `<select>` de una sola respuesta.
// El malentendido que hay que dejar escrito: "dic y enero" NO es una ventana de dos meses
// seguidos, son DOS DISPOSICIONES al año, y el par puede ser cualquiera.

/** Marca los meses `MM` de un bloque de prestación, como lo haría el teléfono. */
function marcarMeses(bloque, ...meses) {
  const base = nombreDeControl("prestacion", "dispone_en", bloque);
  return Object.fromEntries(meses.map((m) => [nombreDeCasilla(base, m), m]));
}

const soloFondo = (extra) => ({
  "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo,
  "prestacion.1.tipo": "fondo_ahorro", "prestacion.1.clase_flujo": "entrada-real", ...extra,
});
const disponeEn = (plan) => {
  const a = plan.pasos.find((p) => p.entidad === "prestacion").args;
  const i = a.indexOf("--dispone-en");
  return i === -1 ? null : a[i + 1];
};

test("§N1 enm(3) · CUALQUIER combinación de meses se puede contestar, no sólo las anticipadas", () => {
  // El caso del capitán: DOS disposiciones al año. El par de antes (`12,01`) y —lo que importa—
  // pares que NINGUNA lista anticipada traía, más tríos y el año entero.
  assert.equal(disponeEn(planDeEnvio(soloFondo(marcarMeses(1, "01", "12")), { etiqueta: "pareja" })), "01,12");
  assert.equal(disponeEn(planDeEnvio(soloFondo(marcarMeses(1, "03", "09")), { etiqueta: "pareja" })), "03,09");
  assert.equal(disponeEn(planDeEnvio(soloFondo(marcarMeses(1, "02", "07", "11")), { etiqueta: "pareja" })), "02,07,11");
  const todos = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
  assert.equal(disponeEn(planDeEnvio(soloFondo(marcarMeses(1, ...todos)), { etiqueta: "pareja" })), todos.join(","));
  // Y el valor que produce lo ACEPTA el guard del carril: no es una forma paralela.
  for (const meses of [["01", "12"], ["03", "09"], ["02", "07", "11"], todos]) {
    assert.match(disponeEn(planDeEnvio(soloFondo(marcarMeses(1, ...meses)), { etiqueta: "pareja" })), RE_DISPONE_EN);
  }
});

test("§N1 enm(3) · el orden del valor es el del CALENDARIO, no el de las casillas marcadas", () => {
  // Marcar casillas no tiene orden. Si el valor heredara el orden en que el navegador manda los
  // pares, el mismo par de meses produciría dos `dispone_en` distintos y la fila cambiaría sin
  // que nadie cambiara nada.
  const alReves = { ...soloFondo({}), ...marcarMeses(1, "12", "01") };
  assert.equal(disponeEn(planDeEnvio(alReves, { etiqueta: "pareja" })), "01,12");
});

test("§N1 enm(3) SABOTAJE · una casilla de mes INVENTADA no entra al valor", () => {
  // Un POST a mano con `dispone_en.99` no puede colarse: sólo se leen las casillas DECLARADAS.
  const cuerpo = { ...soloFondo({}), ...marcarMeses(1, "06"), "prestacion.1.dispone_en.99": "99", "prestacion.1.dispone_en.00": "00" };
  assert.equal(disponeEn(planDeEnvio(cuerpo, { etiqueta: "pareja" })), "06");
});

test("§N1 enm(3) · sin ningún mes marcado, el campo queda AUSENTE (no una lista vacía)", () => {
  // La regla intacta de `ops/perfil.sh`: vacío = no lo declaro. Un `--dispone-en ""` sería un
  // campo declarado en blanco, que es otra cosa.
  const plan = planDeEnvio(soloFondo({}), { etiqueta: "pareja" });
  assert.equal(disponeEn(plan), null);
  assert.ok(!plan.pasos.find((p) => p.entidad === "prestacion").campos.includes("dispone_en"));
});

test("§N1 enm(3) · la página dibuja UNA casilla por mes en CADA bloque, y ya no un select de casos", () => {
  const html = paginaFormulario({ etiqueta: "pareja", prestaciones: 2 });
  for (let i = 1; i <= 2; i++) {
    for (const mm of ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"]) {
      assert.match(html, new RegExp(`type="checkbox" name="prestacion\\.${i}\\.dispone_en\\.${mm}"`), `falta la casilla ${i}/${mm}`);
    }
  }
  // Las combinaciones fijas eran la solución que no escalaba: no pueden sobrevivir al lado de
  // las casillas, o habría dos formas de contestar lo mismo y una elegiría por la persona.
  assert.ok(!html.includes('value="12,01"'), "la combinación anticipada sigue ahí");
  assert.ok(!html.includes('value="06,12"'));
  assert.ok(!/name="prestacion\.\d+\.dispone_en"/.test(html), "el select de una sola respuesta sigue ahí");
  // Y el PAPEL pregunta lo mismo: los doce meses, con su casilla.
  const md = plantillaMarkdown();
  for (const m of ["Enero", "Junio", "Diciembre"]) assert.ok(md.includes(`- [ ] ${m}`), `el papel no ofrece ${m}`);
  assert.ok(/Marca TODOS los que apliquen/.test(md), "el papel no dice que se pueden marcar varios");
});

test("plan: sin sección 2 ni 3, un solo paso (lo opcional que no se llenó no inventa entidades)", () => {
  const plan = planDeEnvio({ "ingreso.modalidad": "observado", "ingreso.monto": INVENTADO.sueldo }, { etiqueta: "pareja" });
  assert.equal(plan.pasos.length, 1);
});

test("plan: un bloque de tarjeta SIN nombre es un bloque que no se llenó (no genera paso)", () => {
  const plan = planDeEnvio({
    ...envioCompleto(),
    "tarjeta.2.saldo": "55555.55", // saldo sin etiqueta: bloque a medio tocar
  }, { etiqueta: "pareja" });
  assert.equal(plan.pasos.filter((p) => p.entidad === "tarjeta").length, 1);
  assert.ok(!JSON.stringify(plan).includes("55555.55"), "y su valor no viaja a ningún lado");
});

test("plan RECHAZADO: sin modalidad o sin monto ⇒ categorías nombradas y CERO pasos", () => {
  const sinNada = planDeEnvio({}, { etiqueta: "pareja" });
  assert.ok(!sinNada.ok);
  assert.deepEqual(sinNada.errores, ["modalidad-ausente", "monto-ausente"]);
  assert.deepEqual(sinNada.pasos, [], "un rechazo no escribe nada, ni siquiera a medias");

  const sinEtiqueta = planDeEnvio(envioCompleto(), { etiqueta: "" });
  assert.ok(!sinEtiqueta.ok);
  assert.ok(sinEtiqueta.errores.includes("etiqueta-de-ingreso-ausente"));
  assert.equal(sinEtiqueta.pasos.filter((p) => p.entidad === "ingreso").length, 0);
});

// --- La distinción de FUENTE de §N1, que no se puede perder --------------------

test("§N1: la fuente del formulario es SIEMPRE `declarado` — registra, NO verifica", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  for (const p of plan.pasos) {
    assert.equal(p.args[p.args.indexOf("--fuente") + 1], "declarado", `${p.entidad} sin --fuente declarado`);
  }
});

test("ROJO adversarial: el plan JAMÁS emite una fuente que VERIFIQUE (es su palabra, no un papel)", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  const todos = plan.pasos.flatMap((p) => p.args);
  for (const f of FUENTES_QUE_VERIFICAN) {
    assert.ok(!todos.includes(f), `el formulario no puede emitir --fuente ${f}: sería pintar de verde una palabra`);
  }
});

// --- Ceguera: ni un peso vuelve al agente --------------------------------------

test("FUGA: el resumen que ve la terminal (y el agente) no trae UN SOLO monto", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  const texto = resumenDePlan(plan).join("\n");
  for (const [nombre, valor] of Object.entries(INVENTADO)) {
    assert.ok(!texto.includes(valor), `el resumen filtró ${nombre}`);
  }
  // Lo que SÍ sale: entidades, etiquetas y nombres de campo.
  assert.match(texto, /ingreso\/pareja/);
  assert.match(texto, /modalidad/);
});

test("FUGA: el acuse que ella ve confirma por CONTEO y etiqueta, nunca repitiendo el número", () => {
  const plan = planDeEnvio(envioCompleto(), { etiqueta: "pareja" });
  const html = paginaAcuse(plan);
  for (const valor of Object.values(INVENTADO)) assert.ok(!html.includes(valor));
  assert.match(html, /dato\(s\) guardados/);
});

test("A MEDIAS: si un paso pasó y otro no, la página lo DICE — no dice “no se guardó nada”", () => {
  // El caso apareció vivo en la falsación del recibo 0104: ingreso y tarjeta escritos, la
  // prestación rechazada por un guard, y la página contestaba "No se guardó nada".
  const html = paginaParcial(["ingreso/pareja", "tarjeta/tarjeta-inventada"], ["prestacion/pareja-fondo_ahorro"]);
  assert.ok(!/No se guardó nada/.test(html), "el instrumento no puede mentir en la dirección que tranquiliza");
  assert.match(html, /Sí se guardó/);
  assert.match(html, /ingreso\/pareja/);
  assert.match(html, /No se guardó[\s\S]*prestacion\/pareja-fondo_ahorro/);
  // Y reenviar tiene que ser seguro, así que se le dice.
  assert.match(html, /no duplica nada/);
});

test("FUGA: la página del formulario nace VACÍA (no pre-llena montos en una página web)", () => {
  const html = paginaFormulario({ etiqueta: "pareja", cuentas: ["cuenta-inventada"] });
  for (const valor of Object.values(INVENTADO)) assert.ok(!html.includes(valor));
  // El único `value=` con dato es la etiqueta que fijó el capitán, más los vocabularios cerrados.
  const valores = [...html.matchAll(/value="([^"]*)"/g)].map((m) => m[1]);
  const vocabulario = new Set([
    "pareja", "cuenta-inventada", "",
    // `indefinido` es un VALOR del modelo (RE_DEADLINE), no un dato de nadie: la casilla que
    // dice "no se acaba nunca" lo lleva como `value`, igual que un radio lleva su clase.
    HORIZONTE_INDEFINIDO,
    ...SECCIONES.flatMap((s) => s.campos.flatMap((c) => (c.opciones || []).map((o) => o.valor))),
  ]);
  for (const v of valores) assert.ok(vocabulario.has(v), `value="${v}" no es vocabulario ni la etiqueta`);
});

// --- Ni una petición a un tercero ----------------------------------------------

test("§N1: la página NO hace ni una petición a un tercero — se revisa el HTML entero", () => {
  const conBorrador = borradorDeCuerpo(envioCompleto(), {}).valores;
  const paginas = {
    // Con el recordatorio REAL puesto: la lista contra el olvido es markup nuevo, y una lista
    // que se dibujara con algo externo delataría la visita igual que una tipografía remota.
    formulario: paginaFormulario({ etiqueta: "pareja", cuentas: ["cuenta-inventada"], recordatorio: recordatorioReal() }),
    acuse: paginaAcuse(planDeEnvio(envioCompleto(), { etiqueta: "pareja" })),
    rechazo: paginaRechazo(["monto-ausente", "etiqueta-repetida:gasto fijo:colegiatura", "gasto-sin-clase:plan de retiro"]),
    parcial: paginaParcial(["ingreso/pareja"], ["prestacion/pareja-fondo_ahorro"]),
    // Las superficies NUEVAS del borrador entran al mismo barrido: guardar sin enviar no
    // puede ser la rendija por la que se cuele un `<script>` que las otras no tienen.
    recuperado: paginaFormulario({ etiqueta: "pareja", valores: conBorrador, borrador: { tipo: "recuperado", sello: "05/09 a las 19:42" } }),
    guardado: paginaFormulario({ etiqueta: "pareja", valores: conBorrador, borrador: { tipo: "guardado", sello: "05/09 a las 19:42" } }),
  };
  // Una tipografía de Google acá delataría la visita, que es justo el canje que se rechazó.
  const PROHIBIDO = [
    [/<script/i, "script"],
    [/<link/i, "link (hoja de estilo o icono externo)"],
    [/\bsrc\s*=/i, "src="],
    [/:\/\//, "URL absoluta"],
    [/url\s*\(/i, "url() de CSS"],
    [/@import/i, "@import"],
    [/<iframe|<object|<embed/i, "marco embebido"],
    [/\bfetch\s*\(|XMLHttpRequest|EventSource|WebSocket/i, "llamada de red desde el navegador"],
    [/\son[a-z]+\s*=/i, "manejador de evento en línea (JS)"],
  ];
  for (const [nombre, html] of Object.entries(paginas)) {
    for (const [re, que] of PROHIBIDO) {
      assert.ok(!re.test(html), `página ${nombre}: contiene ${que}`);
    }
    // La única acción del formulario es este mismo receptor, por ruta relativa. `formaction`
    // entra en el mismo barrido: el botón de guardar apunta a `/borrador`, y un `formaction`
    // absoluto mandaría el sueldo de alguien a otro origen desde el mismo formulario.
    for (const a of [...html.matchAll(/\b(?:form)?action="([^"]*)"/g)].map((m) => m[1])) {
      assert.ok(a.startsWith("/"), `página ${nombre}: action="${a}" no es relativa al receptor`);
    }
    // Y los enlaces de "volver al formulario" también son de este receptor.
    for (const h of [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])) {
      assert.ok(h.startsWith("/"), `página ${nombre}: href="${h}" sale del receptor`);
    }
  }
});

test("360 px de primera clase: viewport, una columna, y 16px de letra en los campos", () => {
  const html = paginaFormulario({ etiqueta: "pareja" });
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  // Por debajo de 16px iOS hace zoom al enfocar y ella pierde de vista el formulario.
  assert.match(html, /input\[type=text\][^{]*\{[^}]*font-size:16px/);
  // Blancos táctiles: nada por debajo de 48px de alto en los controles.
  assert.match(html, /min-height:48px/);
  assert.ok(!/\bfloat\s*:|display:\s*table/.test(html), "nada de layouts de dos columnas");
});

test("la página trae un control por cada pregunta declarada, con su nombre de control", () => {
  // `controlesDelFormulario` es la MISMA cuenta que usa el borrador para decidir qué guarda:
  // cruzarla contra el HTML es lo que impide que un control se dibuje y no se lea, o al revés.
  const opts = { etiqueta: "pareja", tarjetas: 2, prestaciones: 2 };
  const html = paginaFormulario(opts);
  const controles = controlesDelFormulario(opts);
  assert.ok(controles.length > 0);
  for (const n of controles) assert.ok(html.includes(`name="${n}"`), `falta el control ${n}`);
  // `cuenta_destino` se ofrece como LISTA de lo que existe: validarPrestacion es fail-closed
  // contra las cuentas del modelo, y un campo libre sería un callejón sin salida en su teléfono.
  assert.match(paginaFormulario({ etiqueta: "pareja", cuentas: ["ahorro-inventada"] }), /<option value="ahorro-inventada">/);
});

// --- El papel y la pantalla no se pueden desincronizar -------------------------

test("la plantilla de papel sale de la MISMA tabla: pregunta lo mismo que la pantalla", () => {
  const md = plantillaMarkdown();
  for (const s of SECCIONES) for (const c of s.campos) {
    assert.ok(md.includes(c.etiqueta), `el papel no pregunta “${c.etiqueta}”`);
  }
  // Y dice, por escrito, lo que NO pregunta.
  for (const campos of Object.values(EXCLUIDOS)) for (const campo of Object.keys(campos)) {
    assert.ok(md.includes(campo), `el papel no declara la exclusión de ${campo}`);
  }
  // SIN DATOS, por contrato: cada línea de captura es un blanco vacío, y no hay un solo importe.
  assert.ok(!/`_+`[^\n]*\S/.test(md), "la plantilla imprimible se entrega en blanco");
  assert.ok(!/\d[\d,]*\.\d{2}\b|\$/.test(md), "la plantilla imprimible no lleva un solo importe");
});

test("papel y pantalla dibujan el MISMO número de bloques repetibles", () => {
  // Si el papel imprimiera tres bloques y la página cuatro, una respuesta capturada en la mesa
  // no tendría dónde aterrizar — la desincronización que las dos superficies existen para evitar.
  const md = plantillaMarkdown();
  for (const s of SECCIONES.filter((x) => x.repetible)) {
    const n = bloquesDeSeccion(s);
    for (let i = 1; i <= n; i++) assert.ok(md.includes(`### ${s.nombreBloque} ${i}`), `el papel no trae ${s.nombreBloque} ${i}`);
    assert.ok(!md.includes(`### ${s.nombreBloque} ${n + 1}`), `el papel trae un bloque de más en ${s.id}`);
  }
});

test("docs/form-nomina.md es el generado vigente (archivo generado: se regenera, no se edita)", () => {
  const ruta = join(RAIZ, "docs", "form-nomina.md");
  assert.ok(existsSync(ruta), "falta docs/form-nomina.md — generalo con --plantilla");
  // Con la MISMA taxonomía real que le pasa el CLI: el recordatorio del papel sale de
  // `taxonomy.json`, así que compararlo contra un generador sin lista diría "quedó atrás" por
  // algo que no cambió — o peor, dejaría pasar un papel SIN la lista contra el olvido.
  assert.equal(
    readFileSync(ruta, "utf8"), plantillaMarkdown({ recordatorio: recordatorioReal() }),
    "el papel quedó atrás: `node scripts/onboarding-formulario.mjs --plantilla docs/form-nomina.md`",
  );
});

// --- La superficie de red del repo, acotada por test ---------------------------

test("sólo el receptor exento (app) y el servidor del ensayo (dev, nombrado aparte) tocan un módulo de red", () => {
  // Se usa el detector AUTORITATIVO del repo (`auditarImports`, SPEC-privacy-onboarding§1b), no
  // una segunda regex propia: dos jueces del mismo hecho terminan discrepando. El arnés queda
  // fuera porque LLEVA los patrones como dato (los usa para envenenar), no como import.
  // RECORRE LOS SUBDIRECTORIOS: desde `lib/acciones/` (PR 1) y `lib/app-local/` (PR 2) hay módulos
  // un nivel más abajo, y un barrido de un solo nivel no los vería — justo ahí vive el despacho de
  // una app que escucha.
  const conRed = [];
  const recorrer = (sub) => {
    for (const e of readdirSync(join(RAIZ, sub), { withFileTypes: true })) {
      const rel = `${sub}/${e.name}`;
      if (e.isDirectory()) { recorrer(rel); continue; }
      if (!/\.mjs$/.test(e.name) || e.name.includes(".test.") || ARNES_EXENTO.includes(rel)) continue;
      const r = auditarImports(readFileSync(join(RAIZ, rel), "utf8"));
      if (r.violaciones.includes("modulo-red")) conRed.push(rel);
    }
  };
  for (const sub of ["scripts", "ops"]) recorrer(sub);
  // FINC-49: the rehearsal's listener is a separate dev-only list, so the app still has ONE named listener.
  assert.deepEqual([...conRed].sort(), [...RECEPTOR_EXENTO, ...ENSAYO_EXENTO].sort(),
    "abrir un listener más (o renombrar uno) tiene que doler: la superficie de red está nombrada, la de la app es UNA");
  assert.deepEqual(RECEPTOR_EXENTO, ["scripts/onboarding-formulario.mjs"]);
});

test("el receptor escucha en 127.0.0.1 y NUNCA en 0.0.0.0 (servir sin interfaz ya publicó .git una vez)", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  assert.match(codigo, /servidor\.listen\(puerto, "127\.0\.0\.1"/);
  assert.ok(!/0\.0\.0\.0/.test(codigo.replace(/^\s*\/\/.*$/gm, "")), "ni siquiera como opción");
});

test("el receptor es de UN SOLO USO: cierra en cuanto el envío se guarda, y tiene reloj", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  assert.match(codigo, /servidor\.close\(\);\s*\n\s*responder\(res, 200, paginaAcuse/);
  assert.match(codigo, /reloj = setTimeout\(/, "sin reloj, 'de un solo uso' sólo aplica al caso feliz");
});

// --- EL RELOJ QUE PERDIÓ EL TRABAJO DEL CAPITÁN --------------------------------
// Se apagaba a los 900s contados DESDE EL ENCENDIDO. Él lo llenó, envió, y del otro lado ya
// no había nadie. Dos cosas estaban mal: el número, y lo que el reloj MEDÍA.

test("§N1 enm · el reloj mide INACTIVIDAD y se reinicia cuando la página se abre", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  // Cargar la página es la señal de vida más clara que hay: si hay alguien del otro lado,
  // apagarse es tirar su trabajo. El reinicio va ANTES de armar la página, para que la hora
  // límite impresa sea la de ESTA visita.
  assert.match(codigo, /const cuando = reiniciarReloj\(\);[\s\S]{0,400}?responder\(res, 200, html\(horaDeReloj\(cuando\)\)\)/,
    "el GET de la página tiene que reiniciar el reloj antes de responder");
  // Un envío rechazado también: ella va a corregir y reenviar, y el reloj no puede vencer ahí.
  assert.match(codigo, /reiniciarReloj\(\);\s*\n\s*const cuerpo = Object\.fromEntries/);
  // Y el techo que la actividad NO corre: sin él, una pestaña olvidada lo dejaría vivo toda
  // la tarde, que es exactamente lo que la enmienda de §N1 prohíbe.
  // El techo es DEL MODO desde la puerta de pagos (SPEC-tablero§14-G: 60 min, no 120): se fija que
  // el del formulario sigue siendo el de siempre y que sólo la cuarta superficie lo acorta.
  assert.match(codigo, /const TECHO = NACIDO \+ TECHO_DEL_MODO \* 1000/);
  assert.match(codigo, /const TECHO_DEL_MODO = MODO_PAGOS \? TECHO_PAGOS : MODO_APP_LOCAL \? TECHO_SEGUNDOS_APP_LOCAL : TECHO_SEGUNDOS;/);
  assert.match(codigo, /const TECHO_SEGUNDOS = 7200;/);
  assert.match(codigo, /Math\.min\(Date\.now\(\) \+ espera \* 1000, TECHO\)/);
  // El default deja de ser 15 minutos: no alcanzan para llenarlo por primera vez en un teléfono.
  assert.match(codigo, /const ESPERA_DEFAULT = 3600;/);
});

test("§N1 enm · la página DICE hasta cuándo puede enviar (sin una línea de JavaScript)", () => {
  const con = paginaFormulario({ etiqueta: "pareja", limite: "19:42" });
  assert.match(con, /Tienes hasta las <strong>19:42<\/strong>/);
  assert.match(con, /lo que hayas guardado no se pierde/i);
  // Sin límite conocido no se inventa uno: una hora falsa es peor que ninguna.
  assert.ok(!/Tienes hasta las/.test(paginaFormulario({ etiqueta: "pareja" })));
  // Y sigue sin traer nada externo ni un solo `<script>` (el aviso es texto, no un contador).
  assert.ok(!/<script|\bsrc\s*=|:\/\//.test(con));
});

test("§N1 enm · `horaDeReloj` es 24 h y sin locale (la máquina que sirve no decide qué se lee)", () => {
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 9, 5)), "09:05");
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 19, 42)), "19:42");
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 0, 0)), "00:00");
});

// --- LA ETIQUETA, CAZADA DONDE TODAVÍA SE PUEDE CORREGIR ------------------------

test("§N1 enm · la etiqueta se cruza ANTES de escuchar y ANTES de publicar, no en un aviso", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  // El aviso viejo salía DENTRO del callback de `listen`, debajo del banner, y se lo llevaba
  // el scroll: se abrió el formulario como "pareja" en vez de "Luna" y nadie lo leyó hasta
  // que ya estaba lleno. Ahora es un rechazo, y ocurre antes de que exista el puerto.
  const gate = codigo.indexOf("exigirEtiquetaValida();\n\n// --- El reloj");
  const listen = codigo.indexOf("servidor.listen(");
  assert.ok(gate > 0 && gate < listen, "el cruce de la etiqueta tiene que correr antes de listen()");
  assert.ok(!/avisarSiLaEtiquetaNoEsUnParticipante/.test(codigo), "el aviso tardío no puede sobrevivir al lado del guard");
  assert.match(codigo, /process\.exit\(2\)/, "una etiqueta inexistente es un ERROR, no una nota");

  // Y `ops/formulario.sh` lo corre ANTES de `tailscale serve` y del "ABRÍ ESTO EN SU TELÉFONO":
  // después de eso el teléfono ya cambió de manos. Un solo juez, usado dos veces.
  const guion = readFileSync(join(RAIZ, "ops", "formulario.sh"), "utf8");
  const comprobar = guion.indexOf("--comprobar");
  const publica = guion.indexOf("tailscale serve --bg");
  assert.ok(comprobar > 0 && comprobar < publica, "ops/formulario.sh publica antes de cruzar la etiqueta");
  assert.ok(guion.indexOf("ABRE ESTO") > comprobar);
});

// --- EL BORRADOR: lo tecleado sobrevive a la interrupción ----------------------
// No se guardaba NADA hasta que se enviaba TODO, y el capitán perdió el formulario entero DOS
// VECES el 2026-09-05: una porque el reloj venció mientras pensaba, otra porque un campo no
// admitía su respuesta y se quedó parado. Doce campos, varias prestaciones y dos personas es
// una conversación que se interrumpe por diseño.

/** Un cuerpo que llena TODOS los controles que la página dibuja, con valores sintéticos. */
function cuerpoQueLlenaTodo(opts = {}) {
  const cuerpo = {};
  for (const s of SECCIONES) {
    const n = bloquesDeSeccion(s, opts);
    for (let i = 1; i <= n; i++) {
      const idx = s.repetible ? i : null;
      for (const c of s.campos) {
        const base = nombreDeControl(s.id, c.nombre, idx);
        if (c.control === "meses") for (const o of c.opciones) cuerpo[nombreDeCasilla(base, o.valor)] = o.valor;
        // El horizonte dibuja DOS controles y acá se llenan los dos, porque esta función existe
        // para cruzar "lo que se dibuja" contra "lo que se guarda". Llenar los dos es además la
        // CONTRADICCIÓN que `planDeEnvio` rechaza: quien use este cuerpo para un plan tiene que
        // quitar una mitad (lo hace el test del plan, y lo dice).
        else if (c.control === "horizonte") {
          for (const n of controlesDeCampo(c, base)) cuerpo[n] = n.endsWith(SUFIJOS_HORIZONTE.mes) ? "2031-01" : HORIZONTE_INDEFINIDO;
        }
        else if (c.opciones) cuerpo[base] = c.opciones[0].valor;
        // Las ETIQUETAS que ella teclea tienen que ser DISTINTAS entre bloques: dos iguales son
        // un upsert encima del otro, y desde 2026-09-06 el plan las rechaza (`repetida`).
        else if (c.nombre === "etiqueta") cuerpo[base] = `${s.id}-${i}`;
        else cuerpo[base] = "1";
      }
    }
  }
  return cuerpo;
}

test("§N1 enm(3) · lo tecleado a MEDIAS se guarda y vuelve a la página tal cual", () => {
  // El caso entero, en puro: llena una parte, se interrumpe, y lo que escribió reaparece.
  const aMedias = {
    "ingreso.modalidad": "observado",
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.dia_pago": "15",
    "prestacion.1.tipo": "fondo_ahorro",
    "prestacion.1.monto": INVENTADO.fondo,
    ...marcarMeses(1, "01", "12"),
    "tarjeta.1.etiqueta": "tarjeta-inventada",
    "tarjeta.1.saldo": INVENTADO.saldo,
  };
  const b = borradorDeCuerpo(aMedias, {});
  assert.deepEqual(b.campos.sort(), Object.keys(aMedias).sort(), "el borrador tiene que guardar TODO lo tecleado");

  const html = paginaFormulario({ etiqueta: "pareja", valores: b.valores, borrador: { tipo: "recuperado", sello: "05/09 a las 19:42" } });
  // Cada control vuelve en su forma: texto con `value`, radio y casilla `checked`, select `selected`.
  assert.match(html, new RegExp(`name="ingreso\\.monto"[^>]*value="${INVENTADO.sueldo}"`));
  assert.match(html, /name="ingreso\.dia_pago"[^>]*value="15"/);
  assert.match(html, /name="ingreso\.modalidad" value="observado"[^>]*checked/);
  assert.match(html, /<option value="fondo_ahorro" selected>/);
  assert.match(html, /name="prestacion\.1\.dispone_en\.01"[^>]*checked/);
  assert.match(html, /name="prestacion\.1\.dispone_en\.12"[^>]*checked/);
  assert.ok(!/name="prestacion\.1\.dispone_en\.06"[^>]*checked/.test(html), "un mes que NO marcó no puede volver marcado");
  assert.match(html, new RegExp(`name="tarjeta\\.1\\.saldo"[^>]*value="${INVENTADO.saldo}"`));
  // Y se le DICE de cuándo es, porque un sueldo pudo cambiar entre una sesión y la otra.
  assert.match(html, /dejaste escrito el <strong>05\/09 a las 19:42<\/strong>/);
});

test("§N1 enm(3) · una sección opcional con algo escrito se ABRE sola (plegada, el rescate no se ve)", () => {
  const vacia = paginaFormulario({ etiqueta: "pareja" });
  assert.match(vacia, /<details><summary>3 · Tarjetas/, "sin nada escrito, las opcionales nacen plegadas");
  const con = paginaFormulario({ etiqueta: "pareja", valores: { "tarjeta.1.etiqueta": "tarjeta-inventada" } });
  assert.match(con, /<details open><summary>3 · Tarjetas/, "lo recuperado tiene que verse, o se da por perdido otra vez");
});

test("§N1 enm(3) · el botón de guardar es HTML, no JavaScript, y NO valida los obligatorios", () => {
  const html = paginaFormulario({ etiqueta: "pareja" });
  // `formnovalidate` es el que importa: sin él el navegador se negaría a guardar mientras
  // falten las dos preguntas obligatorias — que es EXACTAMENTE cuando ella se interrumpe.
  assert.match(html, /<button type="submit" class="otra" formaction="\/borrador" formnovalidate>/);
  assert.match(html, /Guardar y seguir después/);
  // Y sigue sin un solo byte de JS: ni `<script>`, ni un manejador en línea.
  assert.ok(!/<script|\son[a-z]+\s*=|\bfetch\s*\(/i.test(html));
});

test("§N1 enm(3) · el borrador guarda EXACTAMENTE lo que la página dibuja, ni más ni menos", () => {
  // Guardar una clave que la página no dibuja sería devolverla del disco a ningún lado; no
  // guardar una que sí dibuja sería perderla. `controlesDelFormulario` es la única cuenta.
  const opts = { prestaciones: 2, tarjetas: 1, gastos: 2, eventos: 1 };
  const b = borradorDeCuerpo(cuerpoQueLlenaTodo(opts), opts);
  assert.deepEqual(b.campos.sort(), controlesDelFormulario(opts).sort());
  assert.deepEqual(b.fuera, []);
});

test("§N1 enm(3) SABOTAJE · un control fuera de los bloques dibujados NO se guarda callado", () => {
  // El receptor se enciende dos veces y no tiene por qué llevar las mismas banderas.
  const b = borradorDeCuerpo({
    "ingreso.monto": INVENTADO.sueldo,
    "prestacion.6.tipo": "bono",       // seis bloques, pero la página dibujó cuatro
    "etiqueta": "pareja",              // el campo oculto: no es respuesta a ninguna pregunta
  }, {});
  assert.deepEqual(b.campos, ["ingreso.monto"]);
  assert.deepEqual(b.fuera, ["prestacion.6.tipo"], "lo que no cabe se NOMBRA, no se traga");
  assert.ok(!("etiqueta" in b.valores));
});

test("§N1 enm(3) · el borrador ENSANCHA los bloques para caber entero (o dos se perderían)", () => {
  // Seis prestaciones guardadas y una página de cuatro: dos bloques suyos no tendrían dónde
  // dibujarse. Es el defecto de `bloquesDeSeccion`, pero atravesando el disco.
  assert.deepEqual(bloquesQueExigeElBorrador({}), {});
  assert.deepEqual(
    bloquesQueExigeElBorrador({ "prestacion.6.tipo": "bono", "tarjeta.2.etiqueta": "x", "ingreso.monto": "1" }),
    { prestaciones: 6, tarjetas: 2 },
  );
  // Y con los bloques ensanchados, el mismo borrador cabe entero.
  const valores = { "prestacion.6.tipo": "bono" };
  const opts = bloquesQueExigeElBorrador(valores);
  assert.deepEqual(borradorDeCuerpo(valores, opts).fuera, []);
  assert.ok(paginaFormulario({ etiqueta: "pareja", ...opts, valores }).includes('name="prestacion.6.tipo"'));
});

test("§N1 enm(3) · lo que el borrador guarda, el PLAN lo lee (ningún control se dibuja para nada)", () => {
  // El cruce que impide la pérdida silenciosa entre las tres superficies: si un control se
  // dibujara y `planDeEnvio` no lo leyera, ella lo llenaría y nunca llegaría al modelo.
  const opts = { prestaciones: 1, tarjetas: 1, gastos: 1, eventos: 1 };
  const cuerpo = cuerpoQueLlenaTodo(opts);
  // Se quita la mitad "no se acaba nunca" de cada horizonte: `cuerpoQueLlenaTodo` llena las DOS
  // (es su trabajo, cruzar dibujado↔guardado) y las dos juntas son la contradicción que el plan
  // rechaza. Acá lo que se cruza es dibujado↔leído, así que se contesta una sola.
  for (const k of Object.keys(cuerpo)) if (k.endsWith(`.${SUFIJOS_HORIZONTE.indefinido}`)) delete cuerpo[k];
  const plan = planDeEnvio(cuerpo, { etiqueta: "pareja", ...opts });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  // Se ACUMULA por entidad: una sección puede emitir dos pasos de la misma entidad (el horizonte
  // de un gasto fijo es un `evento`), y quedarse con el último escondería lo que trajo el otro.
  const porEntidad = {};
  for (const p of plan.pasos) (porEntidad[p.entidad] ??= []).push(...p.campos);
  for (const s of SECCIONES) {
    for (const c of s.campos) {
      if (c.cubre.length === 0) continue;                       // `tarjeta.etiqueta`: es la llave
      // `cubre[0]` y no `nombre`: la pregunta puede llamarse distinto del campo que llena
      // (`ingreso.monto` → `neto`, `gasto.clase` → `clase_flujo`, `gasto.hasta` → `deadline`).
      const ent = entidadDeCampo(s, c);
      assert.ok(porEntidad[ent]?.includes(c.cubre[0]),
        `${s.id}.${c.nombre} se dibuja pero el plan no lo lee en ${ent}`);
    }
  }
});

test("FUGA §N1 enm(3) · lo que la terminal ve de un borrador son NOMBRES y conteos, ni un peso", () => {
  const b = borradorDeCuerpo(envioCompleto(), {});
  const linea = resumenDeBorrador(b.campos);
  for (const [nombre, valor] of Object.entries(INVENTADO)) {
    assert.ok(!linea.includes(valor), `el resumen del borrador filtró ${nombre}`);
  }
  assert.match(linea, /campo\(s\)/);
  assert.match(linea, /ingreso\.monto/);
});

test("§N1 enm(3) · un archivo de borrador es dato del disco, no entrada de confianza", () => {
  const { valores, descartados } = valoresDeBorrador({
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.dia_pago": "  15  ",                 // se recorta
    "ingreso.inicio": "",                          // vacío = no lo dijo: no se guarda, no se descarta
    "ingreso.aguinaldo_dias": 15,                  // no es string
    "tarjeta.1.msi": "x".repeat(BORRADOR_MAX_LARGO + 1),
    "no.es!un.control": "lo que sea",              // no es respuesta a ninguna pregunta
    "../../fuera": "escape",
  });
  assert.deepEqual(valores, { "ingreso.monto": INVENTADO.sueldo, "ingreso.dia_pago": "15" });
  assert.deepEqual(descartados, ["ingreso.aguinaldo_dias", "tarjeta.1.msi"], "lo descartado se NOMBRA");
  // Y una lectura de basura no explota ni inventa contenido.
  assert.deepEqual(valoresDeBorrador(null).valores, {});
  assert.deepEqual(valoresDeBorrador("hola").valores, {});
  assert.deepEqual(valoresDeBorrador([1, 2]).valores, {});
});

test("§N1 enm(3) SABOTAJE · la etiqueta no puede sacar el archivo de `data/`", () => {
  assert.equal(archivoDeBorrador("Luna"), "Luna.json");
  assert.equal(archivoDeBorrador("mi pareja"), "mi-pareja.json");
  // Una travesía no produce una ruta: produce un NOMBRE, y el nombre no lleva separadores
  // ni segmentos `..`. El archivo con el sueldo de alguien no aterriza donde diga un argumento.
  for (const malo of ["../../etc/passwd", "/etc/passwd", "a/b", "~/.ssh/id_rsa"]) {
    const r = archivoDeBorrador(malo);
    assert.ok(!r.includes("/"), `${malo} produjo una ruta: ${r}`);
    assert.ok(!r.split(/[^A-Za-z0-9_-]+/).includes(".."), `${malo} produjo una travesía: ${r}`);
    assert.equal(join(DIR_BORRADORES, r), `${DIR_BORRADORES}/${r}`, `${malo} se salió de ${DIR_BORRADORES}`);
  }
  // Y lo que no da ningún nombre se RECHAZA en vez de caer a un default que mezclaría personas.
  for (const vacia of ["", "   ", "///", "!!!", "..", "."]) {
    assert.throws(() => archivoDeBorrador(vacia), /nombre de archivo seguro/, `'${vacia}' no se rechazó`);
  }
});

test("§N1 enm(3) · el borrador CADUCA, y la regla es una función pura (no una promesa en prosa)", () => {
  const dia = 24 * 3600 * 1000;
  const ahora = 1_000 * dia;
  const r = borradoresCaducados([
    { archivo: "recien.json", modificado_en: ahora },
    { archivo: "de-ayer.json", modificado_en: ahora - dia },
    { archivo: "justo-al-borde.json", modificado_en: ahora - BORRADOR_CADUCA_DIAS * dia },
    { archivo: "viejo.json", modificado_en: ahora - 30 * dia },
  ], ahora);
  assert.deepEqual(r.caducados.map((x) => x.archivo), ["justo-al-borde.json", "viejo.json"]);
  assert.deepEqual(r.vivos.map((x) => x.archivo), ["recien.json", "de-ayer.json"]);
  // Siete días: alcanza para preguntarle a alguien más y volver, y no llega a "para siempre".
  assert.equal(BORRADOR_CADUCA_DIAS, 7);
  // Y vive DENTRO de `data/`, que es el árbol gitignored donde ya viven el ledger y las sesiones.
  assert.match(DIR_BORRADORES, /^data\//);
});

test("§N1 enm(3) · `selloDeReloj` es 24 h y sin locale (la máquina que sirve no decide qué se lee)", () => {
  assert.equal(selloDeReloj(new Date(2026, 8, 5, 19, 42)), "05/09 a las 19:42");
  assert.equal(selloDeReloj(new Date(2026, 0, 1, 0, 0)), "01/01 a las 00:00");
});

// --- El receptor, leído: el orden en que guarda es el arreglo entero -----------

test("§N1 enm(3) · el receptor GUARDA antes de juzgar, y borra sólo cuando todo entró al modelo", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  const iGuarda = codigo.indexOf("try { b = guardarBorrador(cuerpo); }");
  const iPlan = codigo.indexOf("const plan = planDeEnvio(cuerpo,");
  assert.ok(iGuarda > 0 && iGuarda < iPlan,
    "guardar tiene que ocurrir ANTES de armar el plan: un rechazo de los guards no puede costar el formulario");
  // El borrado sólo cuelga del camino en que TODO entró: si colgara del rechazo o del parcial,
  // el instrumento borraría justo lo que ella todavía necesita.
  const iBorra = codigo.indexOf('borrarBorrador("el envío completo entró al modelo")');
  const iAcuse = codigo.indexOf("paginaAcuse(plan,");
  assert.ok(iBorra > 0 && iBorra < iAcuse);
  assert.ok(codigo.indexOf("return responder(res, 400, paginaRechazo") < iBorra, "el rechazo no borra");
  assert.ok(codigo.indexOf("return responder(res, 400, paginaParcial") < iBorra, "el parcial tampoco");
  // Y `/borrador` NO escribe al modelo: contesta y RETORNA antes de que exista el plan.
  const iEsBorrador = codigo.indexOf("if (esBorrador) {");
  assert.ok(iEsBorrador > 0 && iEsBorrador < iPlan, "/borrador tiene que contestar antes de planDeEnvio");
  assert.match(codigo.slice(iEsBorrador, iPlan), /return responder\(res, 200, paginaFormulario\(/,
    "/borrador tiene que RETORNAR ahí: caer al camino de abajo escribiría al modelo sin que nadie lo pidiera");
});

test("§N1 enm(3) · el canary diario purga los borradores caducados (la única mano que corre sola)", () => {
  // "Se borra la próxima vez que abras el formulario" es una regla que se puede no cumplir
  // nunca. Un borrador con el sueldo de alguien que se queda ahí para siempre es peor que
  // perder el formulario, así que el que manda es el canary.
  const codigo = readFileSync(join(RAIZ, "scripts", "self-audit.mjs"), "utf8");
  assert.match(codigo, /borradoresCaducados/, "self-audit no purga: la caducidad sería sólo prosa");
  assert.match(codigo, /DIR_BORRADORES/);
  assert.match(codigo, /borradores de formulario/, "y lo tiene que REPORTAR, o purgar en silencio es lo mismo que no purgar");
});

// --- El borrador, visto EN DISCO ------------------------------------------------

test("§N1 enm(3) SABOTAJE en disco · --borrar-borrador borra de verdad; una etiqueta insegura no escribe", () => {
  const dir = mkdtempSync(join(tmpdir(), "form-bor-"));
  try {
    const ruta = join(dir, "b.json");
    const correr = (args) => {
      try {
        return { code: 0, salida: execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), ...args],
          { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["ignore", "pipe", "pipe"] }) };
      } catch (e) { return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` }; }
    };

    writeFileSync(ruta, JSON.stringify({ etiqueta: "Uno", guardado_en: new Date().toISOString(), valores: { "ingreso.monto": INVENTADO.sueldo } }));
    const borra = correr(["--etiqueta", "Uno", "--borrar-borrador", "--borrador", ruta]);
    assert.equal(borra.code, 0, borra.salida);
    assert.match(borra.salida, /borrador BORRADO/);
    assert.ok(!existsSync(ruta), "el archivo tiene que dejar de existir, no sólo decirse");
    // Y jamás repite el valor que borró.
    assert.ok(!borra.salida.includes(INVENTADO.sueldo));

    // Idempotente: borrar dos veces no es un error.
    const otra = correr(["--etiqueta", "Uno", "--borrar-borrador", "--borrador", ruta]);
    assert.equal(otra.code, 0);
    assert.match(otra.salida, /no había borrador/);

    // Y la etiqueta no puede sacar el archivo de `data/`. Una travesía se CONTIENE: la ruta
    // que el CLI imprime sigue estando dentro de la carpeta de borradores, con el nombre
    // saneado, y no hay nada escrito dos niveles más arriba.
    const contenida = correr(["--etiqueta", "../../fuera", "--borrar-borrador"]);
    assert.equal(contenida.code, 0, contenida.salida);
    assert.match(contenida.salida, new RegExp(`${DIR_BORRADORES}/fuera\\.json`));
    assert.ok(!/\.\./.test(contenida.salida.split("—")[1] ?? ""), "la ruta impresa no puede llevar `..`");
    assert.ok(!existsSync(join(RAIZ, "..", "..", "fuera.json")), "no puede haber quedado nada escrito fuera");

    // Y lo que no produce NINGÚN nombre se rechaza, en vez de caer a un default que mezclaría
    // los borradores de dos personas en un archivo.
    const sinNombre = correr(["--etiqueta", "..", "--borrar-borrador"]);
    assert.equal(sinNombre.code, 2, `una etiqueta sin nombre seguro tiene que ser un ERROR:\n${sinNombre.salida}`);
    assert.match(sinNombre.salida, /nombre de archivo seguro/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("seccion(): se busca por id, no por índice (el orden de SECCIONES es del render)", () => {
  assert.equal(seccion("tarjeta").entidad, "tarjeta");
  assert.throws(() => seccion("inventada"), /sección desconocida/);
});

// --- El guard de la etiqueta, VISTO NEGARSE EN DISCO ---------------------------
// "Ningún guard sin sabotaje verificado EN DISCO" (regla transversal de SPEC-PL). `--comprobar`
// no escucha en ningún puerto: cruza la etiqueta y sale. Ledger SINTÉTICO en tmp, jamás `data/`.

test("§N1 enm SABOTAJE · una etiqueta que no es participante se RECHAZA (exit 2) y nombra las que sí", async () => {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const dir = mkdtempSync(join(tmpdir(), "form-etq-"));
  try {
    const db = join(dir, "l.sqlite");
    const conn = openLedger(db);
    migrate(conn, join(RAIZ, "db", "migrations"));
    // Nombres SINTÉTICOS, no los del capitán.
    for (const n of ["Uno", "Dos"]) conn.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run(n, "s1");

    const correr = (args) => {
      try {
        return { code: 0, salida: execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), ...args],
          { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["ignore", "pipe", "pipe"] }) };
      } catch (e) { return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` }; }
    };

    const mala = correr(["--etiqueta", "inventada", "--comprobar", "--db", db]);
    assert.equal(mala.code, 2, `una etiqueta inexistente tiene que ser un ERROR:\n${mala.salida}`);
    assert.match(mala.salida, /ETIQUETA RECHAZADA/);
    assert.match(mala.salida, /Uno, Dos/, "el rechazo nombra las etiquetas que SÍ existen");
    assert.match(mala.salida, /ops\/formulario\.sh abrir Uno/, "y nombra el arreglo, no sólo el problema");

    assert.equal(correr(["--etiqueta", "Dos", "--comprobar", "--db", db]).code, 0, "la etiqueta buena pasa");

    // La salida está NOMBRADA, no cerrada: un ingreso cuyo titular no es participante es
    // legítimo. Lo que no puede ser es el default silencioso.
    const forzada = correr(["--etiqueta", "inventada", "--comprobar", "--sin-participante", "--db", db]);
    assert.equal(forzada.code, 0);
    assert.match(forzada.salida, /--sin-participante/, "seguir adelante queda DICHO");

    // Sin participantes contra qué cruzar, no se inventa un veredicto.
    assert.match(correr(["--etiqueta", "quien-sea", "--comprobar", "--db", join(dir, "no-existe.sqlite")]).salida,
      /sin cruzar/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
