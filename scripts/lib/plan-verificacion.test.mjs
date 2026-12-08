// Tests del PLAN para cerrar huecos — las dos razones por las que llevaban meses abiertos.
//
// (1) LONGITUD: los comandos que el plan imprimía medían 125–188 caracteres contra una
//     terminal de ~56 columnas. Al pegarlos se metía un salto DE VERDAD y zsh corría dos
//     comandos, el primero truncado. Acá se CUENTAN los caracteres, no se miran a ojo.
// (2) PROCEDENCIA: el plan proponía `--fuente estado-de-cuenta` para TODOS los huecos,
//     incluidos el monto de un gasto fijo y el deadline de un evento, que ningún estado
//     confirma. Acá se falsea que esa sugerencia ya no existe.
//
// Fixtures SINTÉTICAS: ningún test lee `data/`, el ledger real ni un estado de cuenta. Los
// ledgers de los tests de integración se crean vacíos en un tmpdir y se borran.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAMPOS, ENTIDADES_VERIFICABLES, FUENTES, FUENTES_QUE_VERIFICAN, estadoDeEntidad, indexar } from "./verificacion.mjs";
import { banderaDeCampo } from "./perfil-laboral.mjs";
import {
  FUENTES_POR_CAMPO, CAMPOS_SENALABLES, SUBCOMANDO, LIMITE_COLUMNAS, INVOCACION,
  fuentesDeCampo, esSenalable, slotsVerificables, slotPorNumero, planDeHuecos,
  comandosDePlan, lineasQueExceden, lineasPlan,
  ACOMPANANTE_DE_CAMPO, acompananteDeCampo, claveDeHueco,
} from "./plan-verificacion.mjs";
import { rastrosDeHuecos } from "./huecos-estado.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-09-05";

/** Un modelo sintético con TODAS las entidades verificables. `etiqueta` parametrizable a
 *  propósito: el largo de la línea corta NO puede depender de cómo se llamen las cosas del
 *  capitán. `ingreso`/`prestacion` traen sus campos POBLADOS porque sólo cuentan los presentes
 *  (`CAMPOS_SOLO_SI_PRESENTES`): una fila vacía no rendiría hueco y el test no vería nada.
 *
 *  CADA ENTIDAD VIEJA TRAE DOS FILAS, y no es adorno: una POBLADA (su hueco se cierra
 *  ATESTIGUANDO — el valor ya está, falta la procedencia) y una VACÍA (su hueco se cierra
 *  TECLEANDO). Con una sola fila poblada, todo caía en la misma mitad y las aserciones sobre
 *  la otra eran bucles vacíos que pasaban sin mirar nada — que es cómo la etiqueta "hay que
 *  teclear" pudo estar mal durante meses sin que ningún test se quejara.
 *
 *  La vacía de `ingreso`/`prestacion` no existe a propósito: sus campos ausentes ni siquiera
 *  rinden slot (`CAMPOS_SOLO_SI_PRESENTES`), así que una fila vacía ahí no aporta nada. */
function estadosSinteticos(etiqueta = "Sintetica", verificaciones = []) {
  const idx = indexar(verificaciones);
  const vacia = `${etiqueta} sin valor`;
  const filas = {
    tarjeta: [
      { etiqueta, saldo_centavos: 1, limite_centavos: 2, tasa: "1", corte: 1, pago: 1 },
      // `limite: 0` es el caso que NO es "vacío" para un `!= null` ingenuo y sí lo es para el
      // modelo: cero no es una línea de crédito, es el hueco todavía sin llenar.
      { etiqueta: vacia, saldo_centavos: null, limite_centavos: 0, tasa: null, corte: null, pago: null },
    ],
    prestamo: [
      { etiqueta, monto_centavos: 1, plazo: "30", tasa: "1" },
      { etiqueta: vacia, monto_centavos: null, plazo: null, tasa: null },
    ],
    cuenta: [{ etiqueta, saldo_centavos: 1 }, { etiqueta: vacia, saldo_centavos: null }],
    gasto_fijo: [{ etiqueta, monto_centavos: 1 }, { etiqueta: vacia, monto_centavos: null }],
    evento: [{ etiqueta, deadline: "2026-12-01" }, { etiqueta: vacia, deadline: null }],
    ingreso: [{
      etiqueta, modalidad: "modelo", bruto_centavos: 1, neto_centavos: 1, dia_pago: 1,
      inicio: "2026-01-01", aguinaldo_dias: 15, dias_vacaciones: 12, prima_vacacional_pct: 25,
    }],
    prestacion: [{ etiqueta, monto_centavos: 1, pct_propia: 5, pct_patronal: 5 }],
  };
  return ENTIDADES_VERIFICABLES.flatMap((e) => estadoDeEntidad(e, filas[e] || [], idx, HOY));
}

// ─────────────────────────────────────────────────────────────────────────────
// (1) LONGITUD — el guard, y su control positivo
// ─────────────────────────────────────────────────────────────────────────────

test("GUARD · toda línea que el plan emite entra en la terminal del capitán", () => {
  const plan = planDeHuecos(estadosSinteticos());
  const cmds = comandosDePlan(plan);
  assert.ok(cmds.length >= 11, "el modelo sintético tiene que dar al menos un hueco por campo");
  assert.deepEqual(lineasQueExceden(cmds), [], `alguna línea pasa de ${LIMITE_COLUMNAS} columnas`);
});

test("GUARD · el largo NO depende de la etiqueta (una de 200 caracteres da la misma línea)", () => {
  // Es la propiedad que hace al guard confiable: si la etiqueta viajara en la línea corta,
  // pasar el test con nombres cortos no diría nada sobre el modelo real.
  const cmds = comandosDePlan(planDeHuecos(estadosSinteticos("X".repeat(200))));
  assert.deepEqual(lineasQueExceden(cmds), []);
  assert.deepEqual(
    cmds, comandosDePlan(planDeHuecos(estadosSinteticos("a"))),
    "la misma lista de campos tiene que dar las MISMAS líneas cortas",
  );
});

test("GUARD · con 999 slots la línea sigue entrando (el número crece a 3 dígitos)", () => {
  const muchos = Array.from({ length: 250 }, (_, i) => ({
    etiqueta: `T${String(i).padStart(4, "0")}`, saldo_centavos: 1, limite_centavos: 2, tasa: "1", corte: 1, pago: 1,
  }));
  const estados = estadoDeEntidad("tarjeta", muchos, indexar([]), HOY);
  const plan = planDeHuecos(estados);
  // El total se DERIVA de cuántos campos tiene la entidad: escrito a mano (1250 = 250 × 5),
  // agregar un campo a `tarjeta` ponía este test en rojo por el motivo equivocado y tapaba lo
  // único que afirma — que con ~1000 slots el número llega a 4 dígitos y la línea sigue entrando.
  const porTarjeta = Object.keys(CAMPOS.tarjeta).length;
  assert.equal(plan.huecos.at(-1).n, muchos.length * porTarjeta);
  assert.ok(plan.huecos.at(-1).n >= 1000, "el número tiene que llegar a 4 dígitos para que el guard signifique algo");
  assert.deepEqual(lineasQueExceden(comandosDePlan(plan)), []);
});

test("CONTROL POSITIVO · lineasQueExceden SÍ caza una línea de más", () => {
  // Sin esto, un guard que devuelve [] siempre pasaría por bueno.
  const justa = "x".repeat(LIMITE_COLUMNAS);
  const larga = "x".repeat(LIMITE_COLUMNAS + 1);
  assert.deepEqual(lineasQueExceden([justa]), []);
  assert.deepEqual(lineasQueExceden([larga]), [{ linea: larga, largo: LIMITE_COLUMNAS + 1 }]);
});

test("la línea corta invoca ops/verificar.sh y nada más", () => {
  const plan = planDeHuecos(estadosSinteticos());
  for (const h of plan.huecos) assert.ok(h.comando.startsWith(`${INVOCACION} ${h.n}`), h.comando);
  // Señalar NO lleva valor: el valor está en el PDF, no en el teclado.
  assert.ok(plan.senalables.length > 0);
  for (const h of plan.senalables) assert.equal(h.comando, `${INVOCACION} ${h.n}`);
  // ATESTIGUAR TAMPOCO, y acá está el punto: el número ya está guardado, así que la línea NO
  // puede invitar a volver a escribirlo. Un `<valor>` de más ahí es la trampa de retecleo
  // puesta por la propia herramienta — reteclear un valor bueno es un dedazo hecho mientras
  // se le da más confianza.
  assert.ok(plan.atestiguables.length > 0, "el fixture tiene que rendir huecos con valor");
  for (const h of plan.atestiguables) assert.equal(h.comando, `${INVOCACION} ${h.n}`);
  // El placeholder es `<valor>`, NO el nombre del campo: `prima_vacacional_pct` empujaba la
  // línea a 46 columnas. El campo se lee en el renglón de arriba.
  assert.ok(plan.tecleables.length > 0, "el fixture tiene que rendir huecos SIN valor");
  for (const h of plan.tecleables) assert.equal(h.comando, `${INVOCACION} ${h.n} <valor>`);
});

// ─────────────────────────────────────────────────────────────────────────────
// (2) PROCEDENCIA — la fuente honesta, y dónde el plan NO elige
// ─────────────────────────────────────────────────────────────────────────────

test("NINGÚN campo que un estado de cuenta no confirma ofrece estado-de-cuenta", () => {
  // El corazón del arreglo. La renta y el terreno no salen de ningún estado bancario, y una
  // fecha pactada tampoco: ofrecerlo sería lavarle la procedencia al dato.
  assert.deepEqual(fuentesDeCampo("gasto_fijo", "monto"), ["contrato", "declarado"]);
  assert.deepEqual(fuentesDeCampo("evento", "deadline"), ["contrato", "declarado"]);
  for (const par of [["gasto_fijo", "monto"], ["evento", "deadline"]]) {
    assert.ok(!fuentesDeCampo(...par).includes("estado-de-cuenta"), `${par.join(".")} ofrece estado-de-cuenta`);
  }
});

test("donde hay más de una fuente posible, el plan NO elige: obliga a elegir", () => {
  const plan = planDeHuecos(estadosSinteticos());
  // Las DOS mitades que escriben una marca: atestiguar no es un atajo para saltarse la
  // procedencia, así que su fuente se elige con la misma regla que la de teclear.
  for (const h of [...plan.atestiguables, ...plan.tecleables]) {
    assert.ok(h.fuentes, `${h.entidad}.${h.campo} sin tabla de fuentes`);
    assert.equal(h.elegir, h.fuentes.length !== 1, `${h.entidad}.${h.campo}`);
  }
  // Y el texto lo DICE: un hueco ambiguo no imprime una fuente sola.
  const texto = lineasPlan(plan).join("\n");
  assert.match(texto, /fuente: eliges \(contrato\|declarado\)/);
  // El banco también lo muestra en su app; y lo que debes hoy también se dice (D1, recibo 0423).
  assert.match(texto, /fuente: eliges \(estado-de-cuenta\|portal\|declarado\)$/m);
});

test("la tabla de fuentes cubre TODOS los campos verificables y no inventa ninguna", () => {
  // Un campo nuevo sin entrada acá caería en el default de antes (la fuente más fuerte).
  for (const [entidad, campos] of Object.entries(CAMPOS)) {
    for (const campo of Object.keys(campos)) {
      const f = fuentesDeCampo(entidad, campo);
      assert.ok(f, `${entidad}.${campo} no está en FUENTES_POR_CAMPO`);
      for (const x of f) assert.ok(FUENTES.has(x), `${entidad}.${campo} ofrece una fuente desconocida: ${x}`);
    }
  }
  // Y al revés: nada en la tabla que no sea un campo real del modelo.
  for (const [entidad, campos] of Object.entries(FUENTES_POR_CAMPO)) {
    for (const campo of Object.keys(campos)) {
      assert.ok(CAMPOS[entidad]?.[campo], `FUENTES_POR_CAMPO tiene ${entidad}.${campo}, que CAMPOS no conoce`);
    }
  }
});

test("ningún campo de nómina ofrece papel del BANCO, y ninguno del banco ofrece papel de NÓMINA", () => {
  // La generalización de la regla anterior a las entidades de SPEC-PL§E3. Un depósito en el
  // estado del banco no confirma un bruto, ni un porcentaje, ni una cuenta de días: sólo dice
  // que entró dinero. Y al revés: un recibo de nómina no dice cuánto debe una tarjeta.
  const DE_NOMINA = ["recibo-nomina", "carta-oferta"];
  const DE_BANCO = ["estado-de-cuenta", "portal"];
  const esDeNomina = (e) => e === "ingreso" || e === "prestacion";
  for (const [entidad, campos] of Object.entries(FUENTES_POR_CAMPO)) {
    for (const [campo, f] of Object.entries(campos)) {
      const prohibidas = esDeNomina(entidad) ? DE_BANCO : DE_NOMINA;
      for (const p of prohibidas) {
        assert.ok(!f.includes(p), `${entidad}.${campo} ofrece '${p}', que no puede confirmar ese campo`);
      }
    }
  }
});

test("`declarado`, donde se ofrece, va SIEMPRE al final: es el último recurso, no la sugerencia", () => {
  // `declarado` se registra y NO verifica (FUENTES_QUE_VERIFICAN). Es legítimo ofrecerlo —
  // SPEC-PL§N1 transcribe el form de nómina justo así— pero encabezar la lista con él sería
  // enseñar a bajarle la vara a un campo que un documento podía respaldar.
  for (const [entidad, campos] of Object.entries(FUENTES_POR_CAMPO)) {
    for (const [campo, f] of Object.entries(campos)) {
      if (!f.includes("declarado")) continue;
      assert.equal(f.at(-1), "declarado", `${entidad}.${campo}: declarado no está al final`);
      assert.ok(f.length > 1, `${entidad}.${campo}: declarado como ÚNICA opción no deja verificar nunca`);
      assert.ok(f.slice(0, -1).every((x) => FUENTES_QUE_VERIFICAN.has(x)),
        `${entidad}.${campo}: delante de declarado tiene que haber sólo fuentes que VERIFICAN`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// (3) LAS TRES MITADES — señalar un documento, atestiguar lo que ya está, teclear
// ─────────────────────────────────────────────────────────────────────────────

test("el plan parte los huecos en TRES, sin solapamiento ni pérdida", () => {
  const plan = planDeHuecos(estadosSinteticos());
  assert.equal(
    plan.senalables.length + plan.atestiguables.length + plan.tecleables.length,
    plan.huecos.length,
  );
  const clave = (h) => `${h.entidad}|${h.etiqueta}|${h.campo}`;
  const grupos = [plan.senalables, plan.atestiguables, plan.tecleables].map((g) => g.map(clave));
  for (const [i, a] of grupos.entries()) {
    for (const [j, b] of grupos.entries()) {
      if (i >= j) continue;
      assert.deepEqual(a.filter((k) => b.includes(k)), [], `mitades ${i} y ${j} se solapan`);
    }
  }
  // Los señalables son EXACTAMENTE los que `scripts/señalar.mjs` sabe leer de un PDF, por
  // ENTIDAD: `cuenta.saldo` se señala (es el único campo de una cuenta de débito) y
  // `tarjeta.saldo` no. Compararlos por nombre de campo suelto los confundiría.
  const esperados = Object.entries(CAMPOS_SENALABLES)
    .flatMap(([ent, campos]) => campos.map((c) => `${ent}.${c}`)).sort();
  assert.deepEqual([...new Set(plan.senalables.map((h) => `${h.entidad}.${h.campo}`))].sort(), esperados);
  assert.ok(esperados.includes("cuenta.saldo") && !esperados.includes("tarjeta.saldo"));
  for (const h of [...plan.atestiguables, ...plan.tecleables]) {
    assert.equal(esSenalable(h.entidad, h.campo), false);
  }
});

test("la mitad que se ATESTIGUA es exactamente la que YA tiene su valor — medido, no declarado", () => {
  // El defecto que este test existe para cazar: la etiqueta describía el trabajo que quedaba
  // por la ENTIDAD ("teclear"), no por el estado del dato. Los ocho huecos de esa mitad ya
  // tenían su número; lo único que les faltaba era la procedencia. La partición se MIDE.
  const plan = planDeHuecos(estadosSinteticos());
  for (const h of plan.atestiguables) {
    assert.equal(h.presente, true, `${h.entidad}/${h.etiqueta}.${h.campo} se atestigua sin valor`);
    assert.equal(h.sin_valor, null);
  }
  for (const h of plan.tecleables) {
    assert.equal(h.presente, false, `${h.entidad}/${h.etiqueta}.${h.campo} se manda a teclear con valor`);
    assert.ok(["campo-vacio", "limite-en-cero"].includes(h.sin_valor), String(h.sin_valor));
  }
  // Y el caso que un `!= null` ingenuo pondría del lado equivocado.
  const limite = plan.tecleables.find((h) => h.campo === "limite");
  assert.ok(limite, "el fixture tiene una tarjeta con límite en cero");
  assert.equal(limite.sin_valor, "limite-en-cero");
});

test("CONTROL POSITIVO · llenar el valor mueve el hueco de teclear a atestiguar", () => {
  // Sin esto, un `presente` clavado en true (o en false) pasaría los dos tests de arriba con
  // sólo elegir el fixture adecuado. Acá es el MISMO campo el que cambia de mitad.
  const idx = indexar([]);
  const vacio = planDeHuecos(estadoDeEntidad("gasto_fijo", [{ etiqueta: "G", monto_centavos: null }], idx, HOY));
  const lleno = planDeHuecos(estadoDeEntidad("gasto_fijo", [{ etiqueta: "G", monto_centavos: 1 }], idx, HOY));
  assert.deepEqual(vacio.tecleables.map((h) => h.campo), ["monto"]);
  assert.deepEqual(vacio.atestiguables, []);
  assert.deepEqual(lleno.atestiguables.map((h) => h.campo), ["monto"]);
  assert.deepEqual(lleno.tecleables, []);
  // El comando cambia con la mitad: el que ya tiene valor NO ofrece `<valor>`.
  assert.equal(vacio.tecleables[0].comando, `${INVOCACION} 1 <valor>`);
  assert.equal(lleno.atestiguables[0].comando, `${INVOCACION} 1`);
});

test("el texto del plan nombra las TRES mitades y su diferencia", () => {
  const texto = lineasPlan(planDeHuecos(estadosSinteticos())).join("\n");
  assert.match(texto, /SEÑALANDO EL DATO EN TU PDF/);
  assert.match(texto, /ATESTIGUANDO EL VALOR QUE YA ESTÁ/);
  assert.match(texto, /TECLEANDO EL VALOR/);
  // La promesa que el capitán tiene que poder leer sin correr nada.
  assert.match(texto, /NO se re-teclea/);
  assert.match(texto, /Atestiguar NO salta la fuente/);
  // Y el encabezado CUENTA las tres, para que la lista no vuelva a parecer más cara.
  assert.match(texto, /sólo declarando de dónde/);
});

test("un plan sin huecos de una mitad lo DICE, no la esconde", () => {
  // `(ninguno)` importa: una sección que desaparece se lee como "no existe ese camino".
  const idx = indexar([]);
  const plan = planDeHuecos(estadoDeEntidad("gasto_fijo", [{ etiqueta: "G", monto_centavos: 1 }], idx, HOY));
  const texto = lineasPlan(plan).join("\n");
  assert.match(texto, /A · SEÑALANDO[\s\S]*?\(ninguno\)/);
  assert.match(texto, /C · TECLEANDO[\s\S]*?\(ninguno\)/);
  assert.equal(plan.atestiguables.length, 1);
});

// ─────────────────────────────────────────────────────────────────────────────
// (4) LA NUMERACIÓN — estable, para que la línea pegada no cambie de destino
// ─────────────────────────────────────────────────────────────────────────────

test("cerrar un hueco NO renumera los demás", () => {
  // Si el número indexara los HUECOS, cerrar el primero correría a los quince restantes y la
  // línea que quedó en la terminal escribiría en el campo equivocado.
  const antes = planDeHuecos(estadosSinteticos());
  const despues = planDeHuecos(estadosSinteticos("Sintetica", [
    { entidad: "tarjeta", etiqueta: "Sintetica", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: HOY },
  ]));
  assert.equal(despues.huecos.length, antes.huecos.length - 1);
  for (const h of despues.huecos) {
    const igual = antes.huecos.find((a) => a.n === h.n);
    assert.ok(igual, `el número ${h.n} desapareció`);
    assert.equal(`${igual.entidad}.${igual.campo}`, `${h.entidad}.${h.campo}`);
  }
});

test("el orden NO depende del orden de filas del ledger", () => {
  const idx = indexar([]);
  const filas = [{ etiqueta: "Bcard", saldo_centavos: 1, limite_centavos: 2, tasa: "1", corte: 1, pago: 1 },
                 { etiqueta: "Acard", saldo_centavos: 1, limite_centavos: 2, tasa: "1", corte: 1, pago: 1 }];
  const a = slotsVerificables(estadoDeEntidad("tarjeta", filas, idx, HOY));
  const b = slotsVerificables(estadoDeEntidad("tarjeta", [...filas].reverse(), idx, HOY));
  assert.deepEqual(a.map((s) => `${s.n}:${s.etiqueta}.${s.campo}`), b.map((s) => `${s.n}:${s.etiqueta}.${s.campo}`));
  assert.equal(a[0].etiqueta, "Acard");
});

test("slotPorNumero devuelve el mismo campo que el plan imprimió", () => {
  const estados = estadosSinteticos();
  for (const h of planDeHuecos(estados).huecos) {
    const s = slotPorNumero(estados, h.n);
    assert.equal(`${s.entidad}|${s.etiqueta}|${s.campo}`, `${h.entidad}|${h.etiqueta}|${h.campo}`);
  }
  assert.equal(slotPorNumero(estados, 0), null);
  assert.equal(slotPorNumero(estados, 9999), null);
  assert.equal(slotPorNumero(estados, "no-es-un-numero"), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// (5) LOS SUBCOMANDOS EXISTEN — el hueco que NO se podía cerrar de ninguna forma
// ─────────────────────────────────────────────────────────────────────────────

test("cada (entidad, campo) del plan corre de verdad contra onboarding-mantenimiento", () => {
  // El plan anterior interpolaba la entidad: emitía `set-gasto_fijo` (guion BAJO), que no
  // existe ⇒ exit 2. Ese hueco no se cerraba ni sustituyendo bien el valor. Acá se EJECUTA
  // cada par contra un ledger y un store sintéticos en tmp — jamás `data/`.
  //
  // Y se ejecuta con la BANDERA, no con el nombre del campo: `--dia_pago` lo rechaza la lista
  // blanca (exit 2), que es el mismo defecto con otra cara.
  const dir = mkdtempSync(join(tmpdir(), "plan-verif-"));
  const correr = (args, que) => {
    const r = execFileSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args,
      "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    assert.match(r, new RegExp(`${que} SET`), args.join(" "));
  };
  try {
    // Las entidades con guard de coherencia nacen COMPLETAS: un hueco de `ingreso` sólo puede
    // existir sobre una fila que ya está, y el guard juzga la fila RESULTANTE, no el comando
    // de hoy. Sembrarlas así es lo que hace el capitán antes de tener huecos que cerrar.
    // La quincena entra COMPLETA en la semilla por la misma razón: `periodicidad_pago`,
    // `dia_pago` y `dia_pago_2` son UN hecho repartido en tres campos, y el guard juzga la fila
    // entera. Sembrar `quincenal` a medias haría que cerrar el hueco de un campo dependiera del
    // orden en que se cierran los otros dos — que es justo lo que el guard existe para impedir.
    correr(["set-ingreso", "--etiqueta", "Sintetica", "--modalidad", "modelo", "--bruto", "100",
            "--periodicidad-pago", "quincenal", "--dia-pago", "15", "--dia-pago-2", "30"], "ingreso");
    correr(["set-prestacion", "--etiqueta", "Sintetica", "--titular", "Sintetica",
            "--tipo", "bono", "--clase-flujo", "entrada-real", "--monto", "100"], "prestacion");
    // `tarjeta` también tiene guard de coherencia desde SPEC-finanzas§CAT: un CAT sin su
    // supuesto se rechaza. La semilla lo trae, igual que la quincena de arriba — el par es UN
    // hecho repartido en dos campos, y sembrarlo a medias haría que cerrar el hueco del CAT
    // dependiera de haber cerrado antes el otro. Que el plan sepa PEDIR el acompañante es
    // otra afirmación, y vive en su propio test.
    correr(["set-tarjeta", "--etiqueta", "Sintetica", "--institucion", "banco-inventado", "--saldo", "100", "--limite", "1000",
            "--cat-supuesto", "sin IVA, al corte"], "tarjeta");
    // `seguro` (SPEC-finanzas§documentos-5) juzga la fila resultante: sin `tipo` y `estado` no es
    // un seguro ni una ausencia declarada.
    correr(["set-seguro", "--etiqueta", "Sintetica", "--tipo", "vida", "--estado", "contratado"], "seguro");

    const VALOR = {
      deadline: "2026-12-01", tasa: "12.0", plazo: "30", corte: "10", pago: "1",
      inicio: "2026-01-01", periodicidad_pago: "quincenal", dia_pago: "15", dia_pago_2: "30",
      aguinaldo_dias: "15", dias_vacaciones: "12",
      prima_vacacional_pct: "25", pct_propia: "5", pct_patronal: "5",
    };
    // Mismo nombre de campo, otro vocabulario: la periodicidad de una prima no es quincenal.
    const VALOR_DE_ENTIDAD = { seguro: { periodicidad_pago: "anual", vigencia_hasta: "2026-12-31", coaseguro: "10" } };
    for (const [entidad, campos] of Object.entries(CAMPOS)) {
      for (const campo of Object.keys(campos)) {
        correr([SUBCOMANDO[entidad], "--etiqueta", "Sintetica",
                `--${banderaDeCampo(campo)}`, VALOR_DE_ENTIDAD[entidad]?.[campo] ?? VALOR[campo] ?? "100", "--fuente", "declarado"], entidad);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────
// (6) EL CLI — plan-item resuelve lo que el plan imprime, y se niega donde debe
// ─────────────────────────────────────────────────────────────────────────────

/** Ledger sintético en tmp con las cinco entidades. Cero datos del capitán. */
async function ledgerSintetico(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Tarjeta Sintetica", 1, 1, 2, "1", 1, 1, "banco-sintetico", "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sintetico", 1, "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)").run("Evento Sintetico", "x", "2026-12-01", "s1");
  // Una fila SIN valor, para que el ledger sintético rinda las dos mitades que escriben: la
  // que se atestigua (valor ya guardado) y la que se teclea. Con todo poblado, el camino de
  // teclear no aparecía en el CLI y sus aserciones no medían nada.
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sin Valor", null, "s1");
  // SPEC-PL§E3 — `dia_pago` está poblado a propósito: es el campo cuya BANDERA (`--dia-pago`)
  // no coincide con su nombre, y es el que caza una traducción olvidada.
  db.prepare("INSERT INTO ingreso (etiqueta, modalidad, bruto_centavos, dia_pago, sesion_id) VALUES (?,?,?,?,?)")
    .run("Ingreso Sintetico", "modelo", 1, 15, "s1");
  return { ruta, db };
}

const correr = (args, dbRuta) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ["scripts/verificar.mjs", ...args, "--db", dbRuta],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }) };
  } catch (e) { return { code: e.status, out: String(e.stdout || ""), err: String(e.stderr || "") }; }
};

test("CLI · plan-item traduce cada número del plan al campo que el plan imprimió", async () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-cli-"));
  try {
    const { ruta } = await ledgerSintetico(dir);
    const plan = correr(["listar", "--plan"], ruta);
    assert.equal(plan.code, 0);
    const numeros = [...plan.out.matchAll(/sh ops\/verificar\.sh (\d+)/g)].map((m) => Number(m[1]));
    assert.ok(numeros.length >= 7, `el plan tiene que numerar los huecos (vi ${numeros.length})`);
    const vistos = [];
    const vias = [];
    for (const n of numeros) {
      const r = correr(["plan-item", "--n", String(n)], ruta);
      assert.equal(r.code, 0, `plan-item --n ${n}`);
      const [via, entidad, etiqueta, campo, fuentes, sub, , bandera] = r.out.trimEnd().split("\t");
      assert.ok(["señalar", "atestiguar", "teclear"].includes(via), `via desconocida: ${via}`);
      assert.ok(CAMPOS[entidad]?.[campo], `${entidad}.${campo}`);
      assert.ok(etiqueta.length > 0);
      assert.equal(sub, SUBCOMANDO[entidad]);
      assert.deepEqual(fuentes.split(","), fuentesDeCampo(entidad, campo));
      // La BANDERA viaja aparte del CAMPO y es la que `onboarding-mantenimiento` acepta.
      assert.equal(bandera, banderaDeCampo(campo), `${entidad}.${campo}`);
      vistos.push(`${entidad}.${campo}=${bandera}`);
      vias.push(`${etiqueta}.${campo}=${via}`);
    }
    // El caso que hace falta que exista: un campo cuya bandera NO es su nombre.
    assert.ok(vistos.includes("ingreso.dia_pago=dia-pago"), `no vi el campo con bandera distinta: ${vistos.join(" ")}`);
    // LAS TRES VÍAS, contra el ledger de verdad: el mismo campo (`gasto_fijo.monto`) cae en
    // una o en otra SÓLO por si su fila tiene el número. Es el canal máquina de la partición
    // que el plan imprime, y es lo que `ops/verificar.sh` lee para no mandar a reteclear.
    assert.ok(vias.includes("Gasto Sintetico.monto=atestiguar"), vias.join(" "));
    assert.ok(vias.includes("Gasto Sin Valor.monto=teclear"), vias.join(" "));
    assert.ok(vias.some((v) => v.endsWith(".tasa=señalar")), vias.join(" "));
    // Y el gasto fijo NO trae estado-de-cuenta ni siquiera en el canal máquina.
    const gasto = numeros.map((n) => correr(["plan-item", "--n", String(n)], ruta).out)
      .find((l) => l.split("\t")[1] === "gasto_fijo");
    assert.ok(gasto, "el ledger sintético tiene un gasto fijo pendiente");
    assert.equal(gasto.split("\t")[4], "contrato,declarado");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI · plan-item se niega con un número fuera de lista y con un campo ya verificado", async () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-cli-no-"));
  try {
    const { ruta, db } = await ledgerSintetico(dir);
    const fuera = correr(["plan-item", "--n", "9999"], ruta);
    assert.equal(fuera.code, 2);
    assert.match(fuera.err, /numero-fuera-de-lista/);

    // El slot 1 es tarjeta.saldo (primera entidad, primera etiqueta, primer campo).
    db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)")
      .run("tarjeta", "Tarjeta Sintetica", "saldo", "estado-de-cuenta", hoyLocal());
    const ya = correr(["plan-item", "--n", "1"], ruta);
    assert.equal(ya.code, 1);
    assert.match(ya.err, /ya-verificado/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────
// (7) EL ACOMPAÑANTE — un campo que no se puede escribir solo (SPEC-finanzas§CAT)
// ─────────────────────────────────────────────────────────────────────────────

test("el ACOMPAÑANTE se declara en la lib, no en el shell", () => {
  // La regla vive acá para que `ops/verificar.sh` siga siendo genérico. Un `if [ campo = cat ]`
  // en el guion sería la misma regla escrita por segunda vez, en el idioma que menos se testea.
  const comp = acompananteDeCampo("tarjeta", "cat");
  assert.equal(comp.campo, "cat_supuesto");
  // El campo NO es la bandera: `cat_supuesto` se teclea `--cat-supuesto`, y la lista blanca
  // rechaza `--cat_supuesto` con exit 2.
  assert.equal(comp.bandera, "cat-supuesto");
  assert.ok(comp.pregunta.length > 0, "el guion tiene que tener QUÉ preguntar");
  assert.equal(acompananteDeCampo("tarjeta", "tasa"), null, "la tasa se escribe sola");
  assert.equal(acompananteDeCampo("inventada", "cat"), null);
});

test("todo acompañante declarado es una BANDERA que el CLI acepta de verdad", () => {
  // Un acompañante con una bandera que la lista blanca rechaza haría fallar la cura JUSTO
  // en el comando final, después de que el capitán ya tecleó el valor y eligió la fuente.
  const dir = mkdtempSync(join(tmpdir(), "acomp-"));
  try {
    for (const [entidad, campos] of Object.entries(ACOMPANANTE_DE_CAMPO)) {
      for (const [campo, comp] of Object.entries(campos)) {
        assert.ok(CAMPOS[entidad]?.[campo], `${entidad}.${campo} tiene que ser un campo verificable`);
        const r = execFileSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", SUBCOMANDO[entidad],
          "--etiqueta", "Sintetica", "--institucion", "banco-inventado", "--saldo", "100", "--limite", "1000",
          `--${comp.bandera}`, "valor de prueba",
          "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")],
          { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
        assert.match(r, new RegExp(`${entidad} SET`), `--${comp.bandera} tiene que existir en la lista blanca`);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI · plan-item EMITE el acompañante, y '-' donde no hace falta", async () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-acomp-"));
  try {
    const { ruta } = await ledgerSintetico(dir);
    const plan = correr(["listar", "--plan"], ruta);
    const numeros = [...plan.out.matchAll(/sh ops\/verificar\.sh (\d+)/g)].map((m) => Number(m[1]));
    let vioCat = false;
    for (const n of numeros) {
      const r = correr(["plan-item", "--n", String(n)], ruta);
      const cols = r.out.trimEnd().split("\t");
      // Las DIECISÉIS columnas, siempre: ninguna vacía. Una vacía se colapsaría al partir la línea
      // en `sh` y correría todas las de la derecha un lugar. (11-15 son los rastros: §RASTRO-OPS;
      // 16 dice si un campo señalable admite también teclearse — PR 2b, sólo el pago mínimo.)
      assert.equal(cols.length, 16, `plan-item --n ${n} tiene que emitir 16 columnas`);
      for (const c of cols) assert.ok(c.length > 0, `columna vacía en --n ${n}`);
      const [, entidad, , campo, , , , , compBandera, compPregunta] = cols;
      const esperado = acompananteDeCampo(entidad, campo);
      assert.equal(compBandera, esperado ? esperado.bandera : "-", `${entidad}.${campo}`);
      assert.equal(compPregunta, esperado ? esperado.pregunta : "-", `${entidad}.${campo}`);
      if (campo === "cat") vioCat = true;
    }
    assert.ok(vioCat, "el hueco del CAT tiene que aparecer en el plan, o este test no midió nada");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`ops/verificar.sh` NO reimplementa la regla: pregunta lo que el plan le dice", () => {
  // Control por SINTAXIS. El defecto que caza: alguien resuelve el CAT con un `if` en el
  // shell, y el día que otro campo necesite compañía nadie se acuerda de que ese `if` existe.
  const sh = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8");
  assert.ok(/COMP_BANDERA=\$\(campo 9\)/.test(sh), "el guion lee el acompañante del plan");
  assert.ok(!/\bcat_supuesto\b|--cat-supuesto/.test(sh),
    "el guion no puede nombrar el campo del acompañante: lo recibe del plan");
});

// ─────────────────────────────────────────────────────────────────────────────
// (7) §RENGLON-ENTIDAD · EL PLAN TIENE QUE DECIR DE QUÉ ES CADA HUECO (recibo 0195)
//
// La identidad de un hueco tiene TRES partes (`entidad|etiqueta|campo`): es la llave con la que
// `plan-item` lo resuelve, la que `ops/verificar.sh` imprime en su primer renglón y la que las
// dos pantallas dibujan desde 0180/0181. Esta lista dibujaba DOS y callaba la ENTIDAD.
//
// MEDIDO el 2026-09-21 sobre un modelo con una `tarjeta` y una `cuenta` llamadas las dos
// `Santander` y un `prestamo` y un `gasto_fijo` llamados los dos `Coche`:
//   · la palabra de la entidad aparecía en **0 de los 11** bloques;
//   · quitando el ordinal —que no nombra nada— y la línea de FUENTE, quedaban **9 caras de 11**:
//     dos PARES byte a byte.
//
// Y LA FUENTE NO ES UNA IDENTIDAD: hoy ningún par de gemelos comparte tabla (`FUENTES_POR_CAMPO`
// + `esSenalable`, medido), así que los bloques COMPLETOS difieren por accidente de otra tabla.
// Eso es una propiedad del corpus de hoy, no un guard: el día que `cuenta.saldo` y
// `tarjeta.saldo` reciban la misma tabla, los dos bloques salen idénticos. Se mide la cara SIN
// la fuente justamente para no apoyarse en ese accidente.
//
// ACÁ SE ELIGE, y eso es lo que lo separa de una omisión cosmética: el `n` que el capitán pega lo
// decide MIRANDO esta lista. La sección B ATESTIGUA —escribe SÓLO la marca sobre el valor
// guardado—, así que el error es una marca de `verificado` en el campo de al lado, con la fuente
// que él eligió y sin un solo error.
// ─────────────────────────────────────────────────────────────────────────────

/** Un modelo con DOS PARES de entidades GEMELAS de nombre. El de arriba no los tiene: sus
 *  etiquetas son todas distintas, y esta clase de defecto sólo existe ENTRE dos filas. */
function estadosGemelos() {
  const idx = indexar([]);
  const filas = {
    // `saldo` vive en tarjeta Y en cuenta; `monto` en prestamo Y en gasto_fijo (`CAMPOS`).
    tarjeta: [{ etiqueta: "Santander", saldo_centavos: 1111111, limite_centavos: null, tasa: null, corte: null, pago: null }],
    cuenta: [{ etiqueta: "Santander", saldo_centavos: 2222222 }],
    prestamo: [{ etiqueta: "Coche", monto_centavos: 3333333 }],
    gasto_fijo: [{ etiqueta: "Coche", monto_centavos: 4444444 }],
  };
  return ENTIDADES_VERIFICABLES.flatMap((e) => estadoDeEntidad(e, filas[e] || [], idx, HOY));
}

/**
 * LOS BLOQUES DEL PLAN, definidos por la INDENTACIÓN y no por una ventana de N líneas fijas
 * (la lección del recibo 0186: una ventana de dos líneas se lleva el renglón del VECINO y los
 * dos «bloques» difieren por eso — verde por la razón equivocada).
 *
 * Un bloque empieza en el renglón que abre con el número del hueco y sigue mientras los
 * renglones vengan sangrados con siete espacios.
 */
function bloquesDelPlan(lineas) {
  const bloques = [];
  for (const l of lineas) {
    if (/^ {2} *\d+ {2}/.test(l)) bloques.push([l]);
    else if (bloques.length && /^ {7}\S/.test(l)) bloques[bloques.length - 1].push(l);
  }
  return bloques;
}

/** El número de hueco que abre un bloque. Es lo que se pega, así que es lo que lo identifica. */
const numeroDelBloque = (b) => Number(b[0].trim().split(/\s+/)[0]);

/** La CARA de un bloque: lo que lo distingue de otro SIN el ordinal (que no nombra nada) y SIN
 *  la línea de fuente (que habla de la procedencia del valor, no de qué cosa es). */
const caraDelBloque = (b) => b
  .filter((l) => !/ops\/verificar\.sh/.test(l) && !/^ {7}fuente:/.test(l))
  .join(" | ").replace(/^ *\d+ +/, "").trim();

test("§RENGLON-ENTIDAD EL PUNTO — dos huecos de entidades distintas no pueden salir con la misma cara", () => {
  const plan = planDeHuecos(estadosGemelos());
  const bloques = bloquesDelPlan(lineasPlan(plan));
  assert.equal(bloques.length, plan.huecos.length,
    `se dibuja un bloque por hueco: ${bloques.length} de ${plan.huecos.length}`);
  // El fixture TIENE los gemelos, o el test no mide nada.
  assert.equal(plan.huecos.filter((h) => h.etiqueta === "Santander" && h.campo === "saldo").length, 2,
    "el fixture tiene DOS huecos `Santander · saldo`, uno por entidad");
  assert.equal(plan.huecos.filter((h) => h.etiqueta === "Coche" && h.campo === "monto").length, 2,
    "el fixture tiene DOS huecos `Coche · monto`, uno por entidad");
  const caras = bloques.map(caraDelBloque);
  const dup = caras.filter((c, i) => caras.indexOf(c) !== i);
  assert.deepEqual(dup, [],
    `dos bloques con la misma cara son dos cosas distintas con una sola identidad: ${JSON.stringify([...new Set(dup)])}`);
});

test("§RENGLON-ENTIDAD cada bloque dice la ENTIDAD del hueco que es, bloque por bloque", () => {
  // La aserción fuerte: no «aparece la palabra en la página» (la leyenda y las cabeceras la
  // dirían), sino que el bloque del hueco `n` nombra la entidad DE ESE hueco. Un mapeo cruzado
  // —la entidad del vecino— es el defecto que esto existe para cazar, y pasaría un grep global.
  const plan = planDeHuecos(estadosGemelos());
  const bloques = bloquesDelPlan(lineasPlan(plan));
  assert.ok(bloques.length >= 11, `el fixture tiene que dar al menos 11 bloques: ${bloques.length}`);
  for (const b of bloques) {
    const n = numeroDelBloque(b);
    const h = plan.huecos.find((x) => x.n === n);
    assert.ok(h, `el bloque abre con un número que el plan no tiene: ${n}`);
    const texto = b.join("\n");
    assert.match(texto, new RegExp(`entidad: ${h.entidad}$`, "m"),
      `el bloque #${n} tiene que decir su entidad (${h.entidad}): ${JSON.stringify(b)}`);
    assert.ok(texto.includes(h.campo), `el bloque #${n} sigue diciendo su campo`);
  }
});

test("§RENGLON-ENTIDAD la palabra es la de la TERMINAL, sin maquillar", () => {
  // `gasto_fijo`, no «gasto fijo»: es la misma que imprime `verificar listar` en su columna, la
  // que se teclea en `--entidad` y la que emite `plan-item`. Maquillarla acá crearía un segundo
  // nombre del mismo hecho, y el capitán tendría que traducir entre dos.
  const texto = lineasPlan(planDeHuecos(estadosGemelos())).join("\n");
  assert.match(texto, /entidad: gasto_fijo$/m);
  assert.ok(!/entidad: gasto fijo/.test(texto), "el guión bajo no se cambia por un espacio");
});

test("§RENGLON-ENTIDAD las TRES secciones lo llevan: hay una línea de entidad por hueco", () => {
  // El renglón estaba copiado en las tres secciones de `lineasPlan`, así que curar una y
  // olvidar otra era el modo de fallo natural (la lección del recibo 0188). Se CUENTA.
  const plan = planDeHuecos(estadosSinteticos());
  const lineas = lineasPlan(plan);
  const conEntidad = lineas.filter((l) => /^ {7}entidad: /.test(l));
  assert.equal(conEntidad.length, plan.huecos.length,
    `una línea de entidad por hueco: ${conEntidad.length} de ${plan.huecos.length}`);
  // Y las tres mitades del fixture están POBLADAS, o el conteo de arriba mide una sola.
  assert.ok(plan.senalables.length > 0 && plan.atestiguables.length > 0 && plan.tecleables.length > 0,
    "el fixture tiene que rendir huecos en las tres secciones");
});

test("§RENGLON-ENTIDAD la entidad va en su PROPIO renglón, y ese renglón entra en la terminal", () => {
  // POR QUÉ NO VA PEGADA AL RENGLÓN DE ARRIBA: su terminal mide ~56 columnas y ese renglón ya
  // llega a 59 en el peor caso del fixture (`prima_vacacional_pct` + `nunca-verificado`).
  // Pegarle ` · gasto_fijo` lo parte, y un renglón partido es la forma de no decir nada.
  //
  // ⚠ Y LA MEDICIÓN DICE ALGO MÁS, que se DECLARA y no se arregla acá: el plan YA emitía 9
  // líneas de más de 56 columnas (máximo 69, todas de `fuente: elegís (…)`) antes de este
  // cambio. Eso es una condición PREEXISTENTE de otra línea y de otro alcance; lo que este
  // test fija es que la línea NUEVA no se suma a esa lista y que el máximo no empeoró.
  const ANCHO = 56;
  for (const plan of [planDeHuecos(estadosGemelos()), planDeHuecos(estadosSinteticos())]) {
    const lineas = lineasPlan(plan);
    const entidades = lineas.filter((l) => /^ {7}entidad: /.test(l));
    assert.ok(entidades.length > 0, "el fixture tiene que emitir líneas de entidad");
    const largas = entidades.filter((l) => l.length > ANCHO);
    assert.deepEqual(largas, [], `la línea de entidad tiene que entrar en ${ANCHO} columnas: ${JSON.stringify(largas)}`);
    // Y no empeoró el máximo del plan: la línea más ancha sigue siendo una que ya existía.
    const max = Math.max(...lineas.map((l) => l.length));
    const maxSinEntidad = Math.max(...lineas.filter((l) => !/^ {7}entidad: /.test(l)).map((l) => l.length));
    assert.equal(max, maxSinEntidad, "la línea nueva no puede ser la más ancha del plan");
  }
});

test("§RENGLON-ENTIDAD la FUENTE no es una identidad: hoy ningún par de gemelos comparte tabla", () => {
  // MEDICIÓN, no promesa: es lo que hace honesto medir la cara SIN la línea de fuente. Si este
  // test se pone rojo, dos gemelos empezaron a compartir tabla y sus bloques COMPLETOS serían
  // idénticos sin la línea de entidad — o sea que la cura pasó de fail-closed a load-bearing.
  const donde = {};
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const c of Object.keys(campos)) (donde[c] ??= []).push(ent);
  }
  const compartidos = Object.entries(donde).filter(([, ents]) => ents.length > 1);
  assert.ok(compartidos.length >= 3, `hay campos que viven en varias entidades: ${compartidos.length}`);
  for (const [campo, ents] of compartidos) {
    const firmas = ents.map((e) => `${esSenalable(e, campo)}|${(fuentesDeCampo(e, campo) || []).join(",")}`);
    assert.equal(new Set(firmas).size, firmas.length,
      `dos entidades comparten firma de fuente para '${campo}': ${JSON.stringify(ents)}`);
  }
});

test("§RENGLON-ENTIDAD el plan NO rinde un valor: sólo entidades, etiquetas, campos y fuentes", () => {
  // La línea nueva es vocabulario del modelo, no un dato del capitán. Centinelas con forma de
  // número suelto (la lección del recibo 0185: «no es un monto» no es «no es un valor»).
  const texto = lineasPlan(planDeHuecos(estadosGemelos())).join("\n");
  for (const centinela of ["1111111", "2222222", "3333333", "4444444"]) {
    assert.ok(!texto.includes(centinela), `el plan no puede imprimir el valor guardado: ${centinela}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// (8) §RASTRO-PLAN · EL BLOQUE DICE DE CUÁNDO ES LA MARCA QUE AFIRMA (recibo 0196)
//
// DOS de los cuatro estados de `ESTADOS_DE_CAMPO` AFIRMAN que existe una marca: `vencido` («hubo
// marca y ya caducó») y `solo-declarado` («alguien lo dijo»). El `[motivo]` del bloque hace esa
// afirmación y el bloque se callaba de qué fuente y de cuándo — y `prestamo.plazo`, el único
// campo cuyo valor DECRECE SOLO, se callaba además su cuenta regresiva.
//
// MEDIDO el 2026-09-21 con el cableado real sobre un ledger con DOS `tarjeta.saldo` `⏰ vencido`
// marcados hace 52 y hace 613 días y DOS `prestamo.plazo` de 36 meses `~ sólo declarado` marcados
// hace 12 y hace 64 (uno AGOTADO):
//   · bloques con marca que decían su FECHA          →  0 de 4
//   · `cuenta regresiva` en los 3 244 bytes del plan →  0 veces (la terminal la imprime arriba)
//   · caras distintas de esos 4, sin el ORDINAL ni la ETIQUETA  →  2 de 4 (dos PARES byte a byte)
//
// Y ACÁ SE ELIGE: el `n` que el capitán pega lo decide mirando esta lista, y la sección B
// ATESTIGUA — escribe SÓLO la marca sobre el valor guardado. Con 35 días de ciclo, uno de esos dos
// `vencido` casi seguro sigue siendo el número de hoy y el otro tuvo veinte meses para dejar de
// serlo; lo barato es pegar el comando. Es el defecto que 0182/0183 cerraron en las dos pantallas
// y el 0192 para el contador, sobreviviendo en la SEXTA superficie del mismo motor.
// ─────────────────────────────────────────────────────────────────────────────

/** Un modelo con DOS marcas de la MISMA clase y EDADES muy distintas, más DOS contadores.
 *  Con una sola edad no se distingue «dice la fecha» de «dice algo» (lección del recibo 0182). */
function estadosConMarcasDeDosEdades() {
  const idx = indexar([
    { entidad: "tarjeta", etiqueta: "Reciente", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2026-07-15" },
    { entidad: "tarjeta", etiqueta: "Vieja", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2024-12-31" },
    { entidad: "prestamo", etiqueta: "Plazo Corrido", campo: "plazo", fuente: "declarado", verificado_en: "2021-05-01" },
    { entidad: "prestamo", etiqueta: "Plazo Fresco", campo: "plazo", fuente: "declarado", verificado_en: "2025-09-01" },
  ]);
  const filas = {
    tarjeta: [
      { etiqueta: "Reciente", saldo_centavos: 1111111, limite_centavos: null, tasa: null, corte: null, pago: null },
      { etiqueta: "Vieja", saldo_centavos: 1111111, limite_centavos: null, tasa: null, corte: null, pago: null },
    ],
    prestamo: [
      { etiqueta: "Plazo Corrido", monto_centavos: null, tasa: null, plazo: 36 },
      { etiqueta: "Plazo Fresco", monto_centavos: null, tasa: null, plazo: 36 },
    ],
  };
  return ENTIDADES_VERIFICABLES.flatMap((e) => estadoDeEntidad(e, filas[e] || [], idx, HOY));
}

/** La cara de un bloque SIN el ordinal (que no nombra nada), SIN la etiqueta y SIN la línea de
 *  fuente — la misma normalización de §RENGLON-ENTIDAD, más la etiqueta, porque acá los dos
 *  gemelos se llaman distinto a propósito y lo que se mide es si el RASTRO los separa. */
const caraSinNombre = (b, etiqueta) => b
  .filter((l) => !/^ {7}fuente: /.test(l))
  .map((l) => l.replace(/^ {2} *\d+ {2}/, "  N  ").replaceAll(etiqueta, "ETQ").replace(/verificar\.sh \d+/, "verificar.sh N"))
  .join("\n");

test("§RASTRO-PLAN EL PUNTO — dos marcas de la misma clase y edades distintas no salen iguales", () => {
  const estados = estadosConMarcasDeDosEdades();
  const plan = planDeHuecos(estados);
  const rastros = rastrosDeHuecos(plan.huecos, estados);
  const bloques = bloquesDelPlan(lineasPlan(plan, { rastros }));
  const de = (etq, campo) => {
    const h = plan.huecos.find((x) => x.etiqueta === etq && x.campo === campo);
    assert.ok(h, `el fixture tiene que rendir el hueco ${etq}.${campo}`);
    const b = bloques.find((x) => numeroDelBloque(x) === h.n);
    assert.ok(b, `el plan tiene que dibujar el bloque de ${etq}.${campo}`);
    return { h, b };
  };
  // (a) El fixture TIENE las dos edades y los dos estados, o el test no mide nada.
  const a = de("Reciente", "saldo"), z = de("Vieja", "saldo");
  assert.equal(a.h.motivo, "vencido");
  assert.equal(z.h.motivo, "vencido", "los DOS son vencido: lo único que cambia es la edad");
  // (b) Cada uno dice la FECHA de SU marca, y no la del otro.
  assert.match(a.b.join("\n"), /^ {7}marca actual — fuente: estado-de-cuenta · marcado el 2026-07-15 · hace \d+ día\(s\) · caduca a los 35$/m);
  assert.match(z.b.join("\n"), /^ {7}marca actual — fuente: estado-de-cuenta · marcado el 2024-12-31 · hace \d+ día\(s\) · caduca a los 35$/m);
  assert.ok(!a.b.join("\n").includes("2024-12-31"), "un bloque no puede llevar la fecha del vecino");
  // (c) Y las CARAS quedan distintas sin apoyarse en el ordinal ni en el nombre.
  assert.notEqual(caraSinNombre(a.b, "Reciente"), caraSinNombre(z.b, "Vieja"),
    "dos vencido de edades muy distintas siguen saliendo byte a byte iguales");
});

test("§RASTRO-PLAN el contador: un `plazo` AGOTADO no sale igual que uno que camina", () => {
  const estados = estadosConMarcasDeDosEdades();
  const plan = planDeHuecos(estados);
  const rastros = rastrosDeHuecos(plan.huecos, estados);
  const bloques = bloquesDelPlan(lineasPlan(plan, { rastros }));
  const bloqueDe = (etq) => {
    const h = plan.huecos.find((x) => x.etiqueta === etq && x.campo === "plazo");
    return bloques.find((x) => numeroDelBloque(x) === h.n).join("\n");
  };
  const corrido = bloqueDe("Plazo Corrido"), fresco = bloqueDe("Plazo Fresco");
  // La palabra la escribe `rastroDeContador`, la MISMA de la terminal y de las dos pantallas.
  assert.match(corrido, /^ {7}cuenta regresiva — AGOTADO \(/m, `el plazo consumido tiene que decirlo:\n${corrido}`);
  assert.match(fresco, /^ {7}cuenta regresiva — han corrido \d+ mes\(es\) desde la marca$/m);
  assert.ok(!fresco.includes("AGOTADO"), "el que camina no puede decir AGOTADO");
  // Y NO se imprime una cuenta regresiva: «le quedan 24 meses» sería el valor calculado en la cara.
  assert.ok(!/quedan/.test(corrido + fresco), "no se imprime el resto: la resta la hace quien mira");
  // El ORDEN de las dos frases en el TEXTO, sin CSS: `no caduca` es lo último que dice la marca.
  const iM = corrido.split("\n").findIndex((l) => l.includes("marca actual —"));
  const iC = corrido.split("\n").findIndex((l) => l.includes("cuenta regresiva —"));
  assert.ok(iM >= 0 && iC === iM + 1, `el contador va PEGADO debajo de la marca: ${iM} · ${iC}`);
});

test("§RASTRO-PLAN FAIL-CLOSED: un hueco sin marca y sin contador no estrena ninguna de las dos", () => {
  const estados = estadosConMarcasDeDosEdades();
  const plan = planDeHuecos(estados);
  const rastros = rastrosDeHuecos(plan.huecos, estados);
  // ⚠ EL FILTRO CAMBIÓ EL 2026-09-21 (recibo 0203) Y LA PROPIEDAD NO. Antes se buscaban huecos
  // AUSENTES del mapa; desde que el `porque` se compone ahí, todo hueco real tiene entrada —el
  // sostén sale de `CAMPOS`, que es de donde `slotsVerificables` saca los campos—. Lo que se mide
  // sigue siendo lo mismo: a un `nunca-verificado` no se le inventa un «sin marca».
  const sinMarca = plan.huecos.filter((h) => !rastros[claveDeHueco(h)]?.marca);
  assert.ok(sinMarca.length > 0, "el fixture tiene huecos `nunca-verificado`, que no tienen marca");
  const con = bloquesDelPlan(lineasPlan(plan, { rastros }));
  const sin = bloquesDelPlan(lineasPlan(plan));
  for (const h of sinMarca) {
    assert.equal(h.motivo, "nunca-verificado", "sólo un nunca-verificado puede no tener marca");
    const a = con.find((b) => numeroDelBloque(b) === h.n).join("\n");
    const b = sin.find((x) => numeroDelBloque(x) === h.n).join("\n");
    assert.ok(!a.includes("marca actual"), `a un nunca-verificado no se le inventa un «sin marca»: ${a}`);
    assert.ok(!a.includes("cuenta regresiva") || h.campo === "plazo", `ni un contador ajeno: ${a}`);
    // Y el bloque es el de antes MÁS los renglones que el mapa declara para ESE hueco: el del
    // sostén (0203) y —sólo si el campo arrastra otro— el del acompañante (0204). Nada más se
    // movió ni se reescribió, y el DELTA se enumera en vez de contarse: contar un número fijo es
    // lo que puso este test rojo la primera vez que llegó una quinta frase.
    const r = rastros[claveDeHueco(h)];
    const nuevos = a.split("\n").filter((l) => !b.includes(l));
    const esperados = [r.porque, r.acompanante].filter(Boolean).map((f) => `       ${f}`);
    assert.deepEqual(nuevos, esperados, `sólo entran los renglones del mapa: ${JSON.stringify(nuevos)}`);
  }
  // Y sin rastros el plan ENTERO es el de siempre: el segundo argumento es aditivo.
  assert.equal(lineasPlan(plan).join("\n"), lineasPlan(plan, {}).join("\n"));
});

test("§RASTRO-PLAN el rastro NO lleva ni un valor del modelo (centinelas)", () => {
  const estados = estadosConMarcasDeDosEdades();
  const plan = planDeHuecos(estados);
  const texto = lineasPlan(plan, { rastros: rastrosDeHuecos(plan.huecos, estados) }).join("\n");
  // `1111111` es el saldo guardado; `36` el plazo verificado; `24` lo que quedaría de restarlo.
  //
  // ⚠ `plazo restante` SALIÓ DE ESTA LISTA (recibo 0203) y no por debilidad: es `CAMPOS.prestamo.plazo`
  // palabra por palabra, o sea un LITERAL del código —el sostén declarado del campo, idéntico para
  // todo préstamo— y desde hoy el plan lo imprime. Un centinela sobre esa cadena medía la prosa del
  // repo, no una fuga. Lo que la reemplaza es una afirmación más fuerte: esa frase sólo puede salir
  // en el renglón del sostén, nunca en el del contador, y no depende de ningún valor del modelo.
  for (const c of ["1111111", "11111.11", "restantes"]) {
    assert.ok(!texto.includes(c), `el plan filtró ${c}`);
  }
  // `36` sí puede aparecer dentro de otra cosa, así que se mide el renglón del contador SOLO.
  for (const l of texto.split("\n").filter((x) => x.includes("cuenta regresiva"))) {
    assert.ok(!/\b36\b/.test(l), `el renglón del contador nombró el plazo guardado: ${l}`);
    assert.ok(!/\b24\b/.test(l), `el renglón del contador nombró lo derivado: ${l}`);
    assert.ok(!l.includes("plazo restante"), `el contador redactó el sostén: ${l}`);
  }
  // Y el sostén NO depende de la fila: los dos préstamos, con marcas de edades distintas, dibujan
  // la MISMA frase. Es lo que hace que sea un literal y no un valor.
  const sostenes = texto.split("\n").filter((l) => l.trim() === "plazo restante");
  assert.equal(sostenes.length, 2, `los dos plazos declaran su sostén: ${sostenes.length}`);
});

test("§RASTRO-PLAN el guard de columnas sigue mirando SÓLO los comandos pegables", () => {
  const estados = estadosConMarcasDeDosEdades();
  const plan = planDeHuecos(estados);
  const rastros = rastrosDeHuecos(plan.huecos, estados);
  // Las líneas nuevas son DISPLAY, no se pegan: `lineasQueExceden` juzga `comandosDePlan`, y eso
  // no cambió. Lo que sí se afirma es que el plan sigue siendo pegable.
  assert.deepEqual(lineasQueExceden(comandosDePlan(plan), LIMITE_COLUMNAS), []);
  const nuevas = lineasPlan(plan, { rastros }).filter((l) => /^ {7}(marca actual|cuenta regresiva) —/.test(l));
  assert.ok(nuevas.length >= 4, `el fixture tiene que producir renglones nuevos: ${nuevas.length}`);
  // Y ninguna de ellas entra en la lista de comandos: un display largo no puede abortar el plan.
  const comandos = new Set(comandosDePlan(plan));
  for (const l of nuevas) assert.ok(!comandos.has(l.trim()), `un renglón de display entró como comando: ${l}`);
});

test("§RASTRO-PLAN `claveDeHueco` es UNA definición: el productor y el consumidor la comparten", () => {
  // El defecto que caza: el mapa indexado con una plantilla y consultado con otra — el renglón
  // queda mudo y NADA falla, que es exactamente el antes de este cambio con otra causa.
  assert.equal(claveDeHueco({ entidad: "tarjeta", etiqueta: "A · B", campo: "saldo" }), "tarjeta|A · B|saldo");
  const fuente = readFileSync(join(HERE, "plan-verificacion.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.equal((fuente.match(/\$\{entidad\}\|\$\{etiqueta\}\|\$\{campo\}/g) || []).length, 1,
    "la plantilla de la llave se escribe UNA vez en este módulo");
  const estadoFuente = readFileSync(join(HERE, "huecos-estado.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.equal((estadoFuente.match(/\$\{[a-z]*\.?entidad\}\|\$/g) || []).length, 0,
    "`huecos-estado.mjs` pide la llave compartida en sus CUATRO índices, no la escribe");
  assert.ok(estadoFuente.includes("claveDeHueco(h)"), "y la piden por su nombre");
});
