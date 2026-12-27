// formulario-nomina.test — los sabotajes de SPEC-PL§N1 (enmendada 2026-09-05).
//
// TODOS LOS MONTOS DE ESTE ARCHIVO SON INVENTADOS Y EVIDENTES (11111.11, 22222.22…). Los datos
// del formulario son de una TERCERA PERSONA: no hay, ni puede haber, un fixture real acá. Los
// montos inventados existen justamente para poder AFIRMAR que no salen por ninguna rendija.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SECCIONES, EXCLUIDOS, CAMPOS_TARJETA, cruceDeCampos, planDeEnvio, resumenDePlan, nombreDeControl, seccion,
  nombreDeCasilla, entidadDeCampo, SUFIJOS_HORIZONTE, HORIZONTE_INDEFINIDO,
} from "./formulario-nomina.mjs";
import {
  paginaFormulario, paginaAcuse, paginaParcial, plantillaMarkdown, mensajeDeRechazo,
} from "./formulario-nomina-paginas.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION, RE_DISPONE_EN } from "./perfil-laboral.mjs";
import { CAMPOS_GASTO_FIJO } from "./gasto-fijo.mjs";
import { FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";
import { recordatorioReal, INVENTADO, envioCompleto, marcarMeses } from "../../tests/herramientas/formulario-nomina-ayudas.mjs";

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
