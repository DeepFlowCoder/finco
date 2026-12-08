// Tests de SPEC-PL§E1/§E2 — la entidad `ingreso` y la entidad `prestacion`. Funciones PURAS.
// Valores SINTÉTICOS e inventados: ningún test lee data/, config/, output/ ni finanzas-datos/,
// y NINGÚN dato de una persona real entra acá.
//
// Correr: node --test scripts/lib/perfil-laboral.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MODALIDADES, CLASES_FLUJO, TIPOS_PRESTACION, BASES_NETO, PERIODICIDADES_PAGO,
  CAMPOS_INGRESO, CAMPOS_PRESTACION, banderaDeCampo, campoDeBandera, mapeoDeCampos,
  validarIngreso, validarPrestacion, estadoDeIngreso, montoDeIngreso,
  efectoDePrestacion, notasDePrestaciones,
  calendarioDePago, notaDeCalendario, mesesDeDisposicion, RE_CADENCIA, RE_DISPONE_EN,
} from "./perfil-laboral.mjs";
import { proyectarEntidades } from "./onboarding-proyeccion.mjs";
import { campoDeSlot, validarSlotFill } from "./onboarding-mantenimiento.mjs";

// ── vocabularios cerrados ────────────────────────────────────────────────────────────
test("§E1/§E2 · los vocabularios son CERRADOS y son exactamente los declarados por la spec", () => {
  assert.deepEqual([...MODALIDADES].sort(), ["modelo", "observado"]);
  assert.deepEqual([...CLASES_FLUJO].sort(), ["entrada-real", "latente", "reduce-vida", "transferencia-interna"]);
  assert.deepEqual([...TIPOS_PRESTACION].sort(), ["bono", "fondo_ahorro", "prima_vacacional", "vales"]);
  assert.deepEqual([...BASES_NETO].sort(), ["neto-incluye-aporte", "neto-ya-descuenta-aporte"]);
});

// ── §E1 · coherencia del ingreso ─────────────────────────────────────────────────────
test("§E1 · `modalidad` es OBLIGATORIA: sin ella el número no dice si es bruto o neto", () => {
  assert.deepEqual(validarIngreso({ bruto: 100000 }).errores, ["modalidad-requerida"]);
  assert.deepEqual(validarIngreso({ modalidad: "  " }).errores, ["modalidad-requerida"]);
});

test("§E1 · una modalidad fuera del vocabulario se RECHAZA nombrada", () => {
  const v = validarIngreso({ modalidad: "aproximado", bruto: 100000 });
  assert.equal(v.ok, false);
  assert.deepEqual(v.errores, ["modalidad-invalida"]);
});

test("§E1 · `modelo` sin bruto y `observado` sin neto ⇒ rechazo (cada uno con su categoría)", () => {
  assert.deepEqual(validarIngreso({ modalidad: "modelo", bruto: null, neto: 100000 }).errores, ["modelo-sin-bruto"]);
  assert.deepEqual(validarIngreso({ modalidad: "observado", neto: null, bruto: 100000 }).errores, ["observado-sin-neto"]);
  assert.equal(validarIngreso({ modalidad: "modelo", bruto: 100000 }).ok, true);
  assert.equal(validarIngreso({ modalidad: "observado", neto: 80000 }).ok, true);
  // SPEC-PL§N2: al pasar a observado el bruto NO estorba — los dos conviven.
  assert.equal(validarIngreso({ modalidad: "observado", neto: 80000, bruto: 100000 }).ok, true);
});

// ── §E1 · el lector DECLARA la ausencia; jamás la rellena con 0 ──────────────────────
test("§E1 SABOTAJE · `modalidad=modelo` sin bruto: el lector lo reporta AUSENTE, no cero", () => {
  const fila = { etiqueta: "pareja", modalidad: "modelo", bruto_centavos: null, neto_centavos: null,
    dia_pago: 15, inicio: null, aguinaldo_dias: null, dias_vacaciones: null,
    prima_vacacional_pct: null, pct_destinado_aguinaldo: null };
  const e = estadoDeIngreso(fila);
  assert.ok(e.ausentes.includes("bruto"), `ausentes: ${e.ausentes.join(",")}`);
  assert.ok(!e.declarados.includes("bruto"));
  assert.deepEqual(e.declarados, ["modalidad", "dia_pago"]);
  assert.equal(e.completo, false);
  // y la puerta por la que un consumidor pide el número NIEGA en vez de devolver 0
  const m = montoDeIngreso(fila);
  assert.equal(m.ok, false);
  assert.equal(m.motivo, "bruto-ausente");
  assert.equal(m.centavos, undefined, "un rechazo NO trae un monto (ni 0)");
});

test("§E1 · `montoDeIngreso` devuelve el monto que MANDA según la modalidad, y dice cuál es", () => {
  const modelo = { modalidad: "modelo", bruto_centavos: 5000000, neto_centavos: null };
  assert.deepEqual(montoDeIngreso(modelo), { ok: true, centavos: 5000000, base: "bruto", modalidad: "modelo" });
  // observado con AMBOS: gana el observado (doctrina de neto.mjs), el bruto sigue ahí para el aguinaldo
  const observado = { modalidad: "observado", bruto_centavos: 5000000, neto_centavos: 3900000 };
  assert.deepEqual(montoDeIngreso(observado), { ok: true, centavos: 3900000, base: "neto", modalidad: "observado" });
  assert.deepEqual(montoDeIngreso({ modalidad: "observado", neto_centavos: null }), { ok: false, motivo: "neto-ausente" });
  assert.deepEqual(montoDeIngreso({}), { ok: false, motivo: "modalidad-ausente" });
});

// ── §E1 enmendada · el ingreso NO asume que se cobra una vez al mes ──────────────────
// El capitán, 2026-09-05: "tambien agrega pago quincenal". `dia_pago` solo declaraba un
// calendario que no existe para quien cobra dos veces al mes.

test("§E1 enm · `periodicidad_pago` es vocabulario CERRADO, y catorcenal/semanal quedan FUERA", () => {
  assert.deepEqual([...PERIODICIDADES_PAGO].sort(), ["mensual", "quincenal"]);
  // No son un olvido: no son ciclos de DÍA DEL MES (se anclan a una fecha y corren cada
  // 14 / 7 días). Aceptarlas acá sería el mismo defecto que se está cerrando, con otra cara.
  for (const fuera of ["catorcenal", "semanal", "quincena", "Quincenal"]) {
    assert.equal(PERIODICIDADES_PAGO.has(fuera), false, `${fuera} no puede colarse`);
    assert.deepEqual(
      validarIngreso({ modalidad: "observado", neto: 1, periodicidad_pago: fuera }).errores,
      ["periodicidad-pago-invalida"]);
  }
});

test("§E1 enm SABOTAJE · una quincena A MEDIAS se RECHAZA (media quincena esconde media nómina)", () => {
  const base = { modalidad: "observado", neto: 1 };
  assert.deepEqual(
    validarIngreso({ ...base, periodicidad_pago: "quincenal", dia_pago: 15 }).errores,
    ["quincenal-sin-segundo-dia"]);
  assert.deepEqual(
    validarIngreso({ ...base, periodicidad_pago: "quincenal", dia_pago_2: 30 }).errores,
    ["quincenal-sin-primer-dia"]);
  assert.deepEqual(
    validarIngreso({ ...base, periodicidad_pago: "quincenal" }).errores,
    ["quincenal-sin-primer-dia", "quincenal-sin-segundo-dia"]);
  // Y con los dos, procede.
  assert.equal(validarIngreso({ ...base, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }).ok, true);
});

test("§E1 enm SABOTAJE · dos días IGUALES no son una quincena: son el mismo dato capturado dos veces", () => {
  assert.deepEqual(
    validarIngreso({ modalidad: "observado", neto: 1, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 15 }).errores,
    ["quincena-con-dias-iguales"]);
  // `"15"` y `15` son el mismo día aunque vengan tipados distinto (el CLI manda strings).
  assert.deepEqual(
    validarIngreso({ modalidad: "observado", neto: 1, periodicidad_pago: "quincenal", dia_pago: "15", dia_pago_2: 15 }).errores,
    ["quincena-con-dias-iguales"]);
});

test("§E1 enm SABOTAJE · un SEGUNDO día sin quincena se rechaza (sería un número que nadie lee)", () => {
  const base = { modalidad: "observado", neto: 1, dia_pago: 15, dia_pago_2: 30 };
  assert.deepEqual(validarIngreso({ ...base, periodicidad_pago: "mensual" }).errores, ["segundo-dia-en-pago-mensual"]);
  assert.deepEqual(validarIngreso(base).errores, ["segundo-dia-sin-periodicidad"]);
});

test("§E1 enm · `periodicidad_pago` NO es obligatoria: las filas de antes siguen siendo escribibles", () => {
  // Exigirla volvería inescribible todo ingreso ya registrado, y un guard que rompe lo que
  // ya está no se puede desplegar: se termina desactivando. La ausencia se declara al LEER.
  assert.equal(validarIngreso({ modalidad: "observado", neto: 1, dia_pago: 15 }).ok, true);
});

test("§E1 enm SABOTAJE · `calendarioDePago` NIEGA con motivo; JAMÁS supone `mensual`", () => {
  // Ésta es la falsación que importa: la fila de antes de la enmienda.
  const vieja = { etiqueta: "titular", modalidad: "observado", neto_centavos: 1, dia_pago: 15, periodicidad_pago: null };
  const c = calendarioDePago(vieja);
  assert.equal(c.ok, false);
  assert.equal(c.motivo, "periodicidad-no-declarada");
  assert.equal(c.dias, undefined, "un rechazo NO trae días (ni el que sí estaba declarado)");
  assert.equal(c.entradasPorMes, undefined, "y muchísimo menos un 1 por default");
  assert.match(notaDeCalendario(vieja), /NO declara cada cuándo le pagan/);
  assert.match(notaDeCalendario(vieja), /no se supone mensual/);
});

test("§E1 enm · el calendario de una quincena trae SUS DOS días y dice que son dos entradas", () => {
  const quincenal = { etiqueta: "pareja", periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 };
  assert.deepEqual(calendarioDePago(quincenal),
    { ok: true, periodicidad: "quincenal", dias: [15, 30], entradasPorMes: 2 });
  assert.match(notaDeCalendario(quincenal), /pago quincenal — 2 entrada\(s\) al mes, día\(s\) 15 y 30/);

  const mensual = { etiqueta: "titular", periodicidad_pago: "mensual", dia_pago: 1 };
  assert.deepEqual(calendarioDePago(mensual),
    { ok: true, periodicidad: "mensual", dias: [1], entradasPorMes: 1 });
  // Las dos formas producen calendarios DISTINTOS: si dieran lo mismo, el campo no serviría.
  assert.notEqual(calendarioDePago(quincenal).entradasPorMes, calendarioDePago(mensual).entradasPorMes);
});

test("§E1 enm · una periodicidad declarada SIN sus días se niega distinto que una sin declarar", () => {
  const a = calendarioDePago({ etiqueta: "x", periodicidad_pago: "quincenal", dia_pago: 15 });
  assert.deepEqual(a, { ok: false, motivo: "dias-de-pago-ausentes", periodicidad: "quincenal" });
  assert.match(notaDeCalendario({ etiqueta: "x", periodicidad_pago: "mensual" }), /SIN sus días/);
});

test("§E1 enm SABOTAJE · el slot `dia_pago_2` LLEVA UN DÍGITO y aun así se proyecta y se valida", () => {
  // El nombre del campo lleva un dígito, y las dos gramáticas de slot lo rechazaban:
  // `parseSlotEntidad` lo mandaba a noMapeados (valor DESCARTADO) y `campoDeSlot` devolvía
  // null (valor sin validador). Un campo nuevo esquivando su propio guard, en silencio.
  assert.equal(campoDeSlot("ingreso[pareja].dia_pago_2"), "dia_pago_2");
  assert.equal(validarSlotFill("ingreso[pareja].dia_pago_2", "32").ok, false, "y su validador CORRE");
  assert.equal(validarSlotFill("ingreso[pareja].dia_pago_2", "30").ok, true);

  const proy = proyectarEntidades({
    "ingreso[pareja].periodicidad_pago": "quincenal",
    "ingreso[pareja].dia_pago": "15",
    "ingreso[pareja].dia_pago_2": "30",
  });
  assert.deepEqual(proy.noMapeados, [], `noMapeados: ${proy.noMapeados.join(",")}`);
  assert.equal(proy.ingresos[0].dia_pago_2, 30, "el segundo día NO puede perderse en el viaje");
});

test("§E1 enm ROJO · aflojar la gramática NO abrió una puerta: un campo con dígito inventado sigue en ALARMA", () => {
  const proy = proyectarEntidades({ "ingreso[x].modalidad": "modelo", "ingreso[x].dia_pago_9": "3" });
  assert.ok(proy.noMapeados.includes("ingreso[x].dia_pago_9"), `noMapeados: ${proy.noMapeados.join(",")}`);
  assert.equal("dia_pago_9" in proy.ingresos[0], false);
});

// ── §E2 enmendada · el fondo de ahorro del capitán, tal como lo describió ─────────────
// "el fondo de ahorro se descuenta por QUINCENA y se dispone en DICIEMBRE y ENERO."

test("§E2 enm · `cadencia` gana `quincenal` (el vocabulario le faltaba un valor, no forma)", () => {
  for (const buena of ["quincenal", "mensual", "anual", "2026-12"]) {
    assert.ok(RE_CADENCIA.test(buena), `cadencia válida rechazada: ${buena}`);
  }
  for (const mala of ["catorcenal", "cada quincena", "quincenalmente", "2026-13"]) {
    assert.equal(RE_CADENCIA.test(mala), false, `cadencia inválida aceptada: ${mala}`);
  }
});

test("§E2 enm · la VENTANA de disposición es estructurada, no una frase", () => {
  assert.deepEqual(mesesDeDisposicion("12,01"), ["12", "01"], "diciembre y enero, en el orden dicho");
  assert.deepEqual(mesesDeDisposicion("06"), ["06"]);
  // Texto libre y meses imposibles se rechazan: un campo con forma guardado sin ella es
  // `tasa = "LA_QUE_VISTE"` otra vez.
  for (const mala of ["dic y enero", "diciembre", "13", "0", "1,2", "12,", ""]) {
    assert.equal(RE_DISPONE_EN.test(mala), false, `ventana inválida aceptada: ${mala}`);
    assert.deepEqual(mesesDeDisposicion(mala), []);
  }
});

test("§E2 enm · el fondo del capitán ENTERO cabe, y su nota lo DICE (cadencia + ventana + cuenta)", () => {
  const fondo = {
    etiqueta: "Luna-fondo_ahorro", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna",
    cuenta_destino: "Fondo pareja", base_neto: "neto-ya-descuenta-aporte",
    cadencia: "quincenal", dispone_en: "12,01",
  };
  const e = efectoDePrestacion(fondo);
  assert.equal(e.contada, true);
  assert.equal(e.efecto, "acumula-en-cuenta");
  assert.match(e.nota, /Fondo pareja/, "dice a qué cuenta acumula");
  assert.match(e.nota, /cadencia quincenal/, "dice cada cuándo se descuenta");
  // Dice CUÁNTAS VECES al año y en qué meses. El conteo no es adorno: "se dispone en 12,01" se
  // leyó una vez como UNA ventana de dos meses seguidos, y son DOS disposiciones al año.
  assert.match(e.nota, /se dispone 2 veces al año \(meses 12,01\)/, "dice cuántas veces y cuándo");
  assert.match(efectoDePrestacion({ ...fondo, dispone_en: "06" }).nota, /se dispone 1 vez al año \(mes 06\)/);
  // Y un par NO consecutivo se dice igual: la lista nunca fue un rango.
  assert.match(efectoDePrestacion({ ...fondo, dispone_en: "03,09" }).nota, /se dispone 2 veces al año \(meses 03,09\)/);
  // Sin meses declarados, la nota NO inventa ninguno: la ausencia se nota por lo que no dice.
  assert.ok(!/se dispone/.test(efectoDePrestacion({ ...fondo, dispone_en: null }).nota));
});

// ── §E2 · coherencia de la prestación ────────────────────────────────────────────────
const CTX = { ingresos: ["titular", "pareja"], cuentas: ["banco-a"] };
const BASE = { titular: "pareja", tipo: "bono", clase_flujo: "entrada-real" };

test("§E2 SABOTAJE · `clase_flujo` fuera del vocabulario ⇒ rechazo", () => {
  const v = validarPrestacion({ ...BASE, clase_flujo: "transferencia_interna" }, CTX); // guión bajo
  assert.equal(v.ok, false);
  assert.deepEqual(v.errores, ["clase-flujo-invalida"]);
  assert.deepEqual(validarPrestacion({ ...BASE, clase_flujo: null }, CTX).errores, ["clase-flujo-requerida"]);
});

test("§E2 SABOTAJE · `transferencia-interna` con `cuenta_destino` INEXISTENTE ⇒ rechazo (fail-closed)", () => {
  const inventada = validarPrestacion(
    { ...BASE, tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", cuenta_destino: "cuenta-que-no-existe" }, CTX);
  assert.equal(inventada.ok, false);
  assert.deepEqual(inventada.errores, ["cuenta-destino-inexistente"]);
  // sin destino tampoco pasa: acumular "en algún lado" no es acumular
  assert.deepEqual(
    validarPrestacion({ ...BASE, clase_flujo: "transferencia-interna" }, CTX).errores, ["cuenta-destino-requerida"]);
  // con una cuenta que SÍ existe, procede
  assert.equal(
    validarPrestacion({ ...BASE, clase_flujo: "transferencia-interna", cuenta_destino: "banco-a" }, CTX).ok, true);
});

test("§E2 · `titular` tiene que ser un ingreso EXISTENTE; `reduce-vida` exige `desde`", () => {
  assert.deepEqual(validarPrestacion({ ...BASE, titular: "vecino" }, CTX).errores, ["titular-inexistente"]);
  assert.deepEqual(validarPrestacion({ ...BASE, titular: null }, CTX).errores, ["titular-requerido"]);
  assert.deepEqual(validarPrestacion({ ...BASE, clase_flujo: "reduce-vida" }, CTX).errores, ["desde-requerido"]);
  assert.equal(validarPrestacion({ ...BASE, clase_flujo: "reduce-vida", desde: "2026-10" }, CTX).ok, true);
});

test("§E2 · `tipo` y `base_neto` también son vocabulario cerrado", () => {
  assert.deepEqual(validarPrestacion({ ...BASE, tipo: "aguinaldo" }, CTX).errores, ["tipo-invalido"]);
  assert.deepEqual(validarPrestacion({ ...BASE, base_neto: "ya-lo-descuenta" }, CTX).errores, ["base-neto-invalida"]);
});

// ── §E2 · una prestación aceptada CAMBIA una salida, según su clase ──────────────────
test("§E2 SABOTAJE · las cuatro clases producen CUATRO efectos distintos, cada uno con su nota", () => {
  const casos = [
    { etiqueta: "bono-x", tipo: "bono", clase_flujo: "entrada-real", cadencia: "2026-12" },
    { etiqueta: "fondo-x", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", cuenta_destino: "banco-a", base_neto: "neto-ya-descuenta-aporte" },
    { etiqueta: "vales-x", tipo: "vales", clase_flujo: "reduce-vida", desde: "2026-10" },
    { etiqueta: "patronal-x", tipo: "fondo_ahorro", clase_flujo: "latente" },
  ];
  const efectos = casos.map((c) => efectoDePrestacion(c));
  assert.deepEqual(efectos.map((e) => e.efecto),
    ["suma-a-entradas", "acumula-en-cuenta", "baja-la-vida", "no-contada"]);
  assert.equal(new Set(efectos.map((e) => e.efecto)).size, 4, "una clase que no cambia nada sería un número que no se queja");
  for (const e of efectos) assert.ok(e.nota && e.nota.length > 10, `la clase ${e.clase} no imprime nada`);
  // la nota de cada clase NOMBRA su consecuencia, no sólo la etiqueta
  assert.match(efectos[1].nota, /banco-a/);
  assert.match(efectos[2].nota, /2026-10/);
});

test("§E2 · `latente` se DICE aunque no se cuente (toda salida que la omita lo declara)", () => {
  const e = efectoDePrestacion({ etiqueta: "fondo-patronal", tipo: "fondo_ahorro", clase_flujo: "latente" });
  assert.equal(e.contada, false);
  assert.equal(e.motivo, "latente");
  assert.match(e.nota, /latente, no contada/);
  const notas = notasDePrestaciones([{ etiqueta: "vales-x", tipo: "vales", clase_flujo: "reduce-vida", desde: "2026-10" },
    { etiqueta: "fondo-patronal", tipo: "fondo_ahorro", clase_flujo: "latente" }]);
  assert.equal(notas.length, 2);
  assert.ok(notas.some((n) => /latente/.test(n)));
});

test("§C4 declarado en el dato · el fondo sin `base_neto` NO se cuenta y lo DICE; y las dos bases difieren", () => {
  const sinBase = efectoDePrestacion({ etiqueta: "fondo-x", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", cuenta_destino: "banco-a" });
  assert.equal(sinBase.contada, false);
  assert.equal(sinBase.motivo, "base-neto-ausente");
  assert.match(sinBase.nota, /NO se cuenta/);
  const incluye = efectoDePrestacion({ etiqueta: "fondo-x", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", cuenta_destino: "banco-a", base_neto: "neto-incluye-aporte" });
  assert.equal(incluye.contada, false, "sumarlo sería el doble conteo");
  const descuenta = efectoDePrestacion({ etiqueta: "fondo-x", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", cuenta_destino: "banco-a", base_neto: "neto-ya-descuenta-aporte" });
  assert.equal(descuenta.contada, true, "el aporte propio es dinero del hogar que ese mes fue a una cuenta");
  assert.notEqual(incluye.efecto === descuenta.efecto && incluye.contada === descuenta.contada, true,
    "las dos bases NO pueden tratarse igual: ahí vive el doble conteo");
});

// ── el cableado: bandera ↔ campo ↔ slot ──────────────────────────────────────────────
test("§E3 · toda bandera va y vuelve a su campo (`--dia-pago` ↔ `dia_pago`), sin colisiones", () => {
  for (const campo of [...Object.keys(CAMPOS_INGRESO), ...Object.keys(CAMPOS_PRESTACION)]) {
    assert.equal(campoDeBandera(banderaDeCampo(campo)), campo, `no cierra el círculo: ${campo}`);
    assert.ok(!/_/.test(banderaDeCampo(campo)), `la bandera de ${campo} lleva guión bajo: la CLI usa guiones`);
  }
  assert.equal(banderaDeCampo("prima_vacacional_pct"), "prima-pct", "la excepción declarada por la spec");
  assert.equal(banderaDeCampo("saldo"), "saldo", "los campos de las entidades viejas no cambian");
});

test("§E1 · TODO campo declarado se PROYECTA (ninguno cae en noMapeados)", () => {
  const valores = { modalidad: "modelo", bruto: "50000.00", neto: "39000.00",
    periodicidad_pago: "quincenal", dia_pago: "15", dia_pago_2: "30",
    inicio: "2025-03-01", aguinaldo_dias: "30", dias_vacaciones: "12", prima_vacacional_pct: "25",
    pct_destinado_aguinaldo: "60" };
  // Un campo NUEVO en la tabla sin valor acá entraría como `undefined` y este test seguiría
  // verde sobre basura. Se afirma primero que la fixture cubre la tabla entera.
  assert.deepEqual(Object.keys(CAMPOS_INGRESO).filter((c) => valores[c] === undefined), [],
    "campo de CAMPOS_INGRESO sin valor en la fixture");
  const slots = Object.fromEntries(Object.keys(CAMPOS_INGRESO).map((c) => [`ingreso[x].${c}`, valores[c]]));
  const proy = proyectarEntidades(slots);
  assert.deepEqual(proy.noMapeados, [], `noMapeados: ${proy.noMapeados.join(",")}`);
  assert.equal(proy.ingresos.length, 1);
  assert.equal(proy.ingresos[0].bruto_centavos, 5000000, "el monto entra en CENTAVOS");
  assert.equal(proy.ingresos[0].dia_pago, 15);
  assert.equal(proy.ingresos[0].prima_vacacional_pct, 25);
});

test("§E1 · un porcentaje con decimales SOBREVIVE la proyección (6.5% no es null)", () => {
  const proy = proyectarEntidades({ "prestacion[fondo-x].pct_propia": "6.5" });
  assert.equal(proy.prestaciones[0].pct_propia, 6.5, "un pct decimal no puede desaparecer callado");
});

test("§E1 SABOTAJE · `ingreso[x].campo_inventado` cae en noMapeados (ALARMA), no en la entidad", () => {
  const proy = proyectarEntidades({ "ingreso[x].modalidad": "modelo", "ingreso[x].campo_inventado": "algo" });
  assert.ok(proy.noMapeados.includes("ingreso[x].campo_inventado"), `noMapeados: ${proy.noMapeados.join(",")}`);
  assert.ok(!proy.deprecados.includes("ingreso[x].campo_inventado"), "un campo inventado NO es un retiro esperado");
  assert.equal(proy.ingresos.length, 1);
  assert.equal("campo_inventado" in proy.ingresos[0], false);
});

test("mapeoDeCampos espeja la tabla de campos (campo → [columna, tipo])", () => {
  const m = mapeoDeCampos(CAMPOS_INGRESO);
  assert.deepEqual(m.bruto, ["bruto_centavos", "monto"]);
  assert.deepEqual(m.dia_pago, ["dia_pago", "dia"]);
  assert.equal(Object.keys(m).length, Object.keys(CAMPOS_INGRESO).length);
});

// ── leak-safety de lo que estas funciones DEVUELVEN ──────────────────────────────────
test("LEAK-SAFE · ninguna nota ni error lleva un monto adentro", () => {
  const fila = { etiqueta: "pareja", modalidad: "observado", neto_centavos: 3987654, bruto_centavos: 5123456 };
  const salidas = [
    ...estadoDeIngreso(fila).ausentes, ...estadoDeIngreso(fila).declarados,
    ...validarIngreso({ modalidad: "modelo", neto: 3987654 }).errores,
    efectoDePrestacion({ etiqueta: "bono-x", tipo: "bono", clase_flujo: "entrada-real", monto_centavos: 3987654 }).nota,
    ...notasDePrestaciones([{ etiqueta: "fondo-x", tipo: "fondo_ahorro", clase_flujo: "latente", monto_centavos: 5123456 }]),
  ].join(" | ");
  assert.ok(!/3987654|5123456|39876|51234/.test(salidas), `se filtró un monto: ${salidas}`);
});
