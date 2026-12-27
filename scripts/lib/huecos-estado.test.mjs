// Tests de `huecos-estado` — la salida ESTRUCTURADA de `verificar listar`.
//
// Lo que estos tests defienden, y por qué cada uno puede ponerse rojo:
//  (1) el JSON dice lo MISMO que la terminal — si alguna vez se calcula aparte, se separa;
//  (2) no lleva NI UN valor del modelo (centinelas contra el CLI real, en disco);
//  (3) `listar --plan` sigue imprimiendo exactamente lo que imprimía — el canal viejo no se
//      toca al abrir el nuevo;
//  (4) los CUATRO estados salen nombrados, y la AUSENCIA cae en `nunca-verificado`.
//
// Fixtures SINTÉTICAS: un ledger temporal con cifras inventadas y reconocibles. Ningún test
// lee `data/`, `config/` ni `output/`.
//
// Correr: node --test scripts/lib/huecos-estado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  GLOSA_DE_CONTADOR, ROTULO_CONTADOR, contadorPublicable, estadoEstructurado, rastroDeContador, VERSION_ESTADO,
  FALTANTES_SIN_CLASE, GLOSA_DE_ESTADO, ROTULO_DE_ESTADO, rastroDeFaltantes, SOSTEN_NO_DECLARADO,
  TABLERO_SIN_TABLERO, GLOSA_SIN_TABLERO, sostenDeCampo,
} from "./huecos-estado.mjs";
import {
  CAMPOS, ESTADOS_DE_CAMPO, ESTADOS_DE_CONFIANZA, SIMBOLO_DE_ESTADO, confianzaDeSalida, estadoDeCampo,
  estadoDeConfianza, resumen,
} from "./verificacion.mjs";
import { planDeHuecos, slotsVerificables } from "./plan-verificacion.mjs";
import { RAIZ, HOY, paginaDeLaApp, modeloDePrueba, campoDe, ledgerSintetico, correr, conDir } from "../../tests/herramientas/huecos-estado-ayudas.mjs";

// ─────────────────────────────────────────────────────────────────────────────
// (1) LA FUNCIÓN PURA — compone, no recalcula
// ─────────────────────────────────────────────────────────────────────────────

test("los CUATRO estados salen nombrados, y la AUSENCIA cae en nunca-verificado", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });

  assert.equal(campoDe(est, "Sint", "limite").estado, "verificado");
  assert.equal(campoDe(est, "Sint", "saldo").estado, "vencido", "un saldo de hace un año no es el saldo");
  assert.equal(campoDe(est, "Sint", "tasa").estado, "solo-declarado");
  assert.equal(campoDe(est, "Sint", "corte").estado, "nunca-verificado",
    "un campo SIN registro no es un hueco neutro: es NO verificado");
  // Sin quinto valor para "no se sabe": todo campo cae en uno de los cuatro.
  for (const e of est.entidades) for (const c of e.campos) assert.ok(ESTADOS_DE_CAMPO.includes(c.estado), c.estado);
});

test("el símbolo NO se inventa en la pantalla: sale del mismo mapa que la terminal", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  for (const e of est.entidades) {
    for (const c of e.campos) assert.equal(c.simbolo, SIMBOLO_DE_ESTADO[c.estado]);
  }
  // Los cuatro glifos son DISTINTOS: si dos coinciden, dos estados se ven iguales en pantalla.
  const glifos = ESTADOS_DE_CAMPO.map((e) => SIMBOLO_DE_ESTADO[e]);
  assert.equal(new Set(glifos).size, ESTADOS_DE_CAMPO.length, glifos.join(" "));
});

test("el resumen y el plan del JSON son los de las funciones que ya existían (no se recalculan)", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  const r = resumen(todos);
  const plan = planDeHuecos(todos);
  assert.equal(est.resumen.total, r.total);
  assert.equal(est.resumen.verificados, r.verificados);
  assert.equal(est.resumen.vencidos, r.vencidos);
  assert.equal(est.resumen.declarados, r.declarados);
  assert.equal(est.resumen.huecos, r.faltantes.length);
  assert.equal(est.plan.total_slots, plan.total_slots);
  assert.deepEqual(est.plan.huecos.map((h) => h.n), plan.huecos.map((h) => h.n));
  assert.deepEqual(est.plan.huecos.map((h) => h.comando), plan.huecos.map((h) => h.comando));
  assert.equal(est.version, VERSION_ESTADO);
  assert.equal(est.hoy, HOY);
});

test("el número de un campo es el del PLAN, no una segunda numeración", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  const slots = slotsVerificables(todos);
  for (const s of slots) {
    assert.equal(campoDe(est, s.etiqueta, s.campo).n, s.n, `${s.entidad}.${s.campo}`);
  }
  // Y el hueco del plan apunta al MISMO número que su campo en la lista por entidad. Una
  // numeración propia acá cerraría el campo de al lado.
  for (const h of est.plan.huecos) assert.equal(campoDe(est, h.etiqueta, h.campo).n, h.n);
});

test("la vía de un hueco es la misma en las dos listas, y un campo verificado no tiene vía", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  for (const h of est.plan.huecos) assert.equal(campoDe(est, h.etiqueta, h.campo).via, h.via);
  assert.equal(campoDe(est, "Sint", "limite").via, null, "un campo verificado no es un hueco");
  assert.equal(campoDe(est, "Sint", "limite").hueco, false);
});

test("la fuente NO se regala: donde hay más de una, el JSON dice `elegir` y no elige", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  const conVarias = est.plan.huecos.filter((h) => h.fuentes && h.fuentes.length > 1);
  for (const h of conVarias) assert.equal(h.elegir, true, `${h.entidad}.${h.campo}`);
  // El CAT no se puede escribir solo: su acompañante viaja en el JSON, como en el plan.
  const cat = est.plan.huecos.find((h) => h.campo === "cat");
  assert.ok(cat, "la tarjeta sintética tiene el CAT abierto");
  assert.equal(cat.acompanante?.bandera, "cat-supuesto");
});

test("«¿en qué puedo confiar hoy?» viaja entero, y una dependencia vencida lo apaga", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  const uso = est.confianza.find((c) => c.salida === "estrategia-deuda:utilizacion");
  assert.ok(uso, "el panel de utilización se declara en DEPENDENCIAS");
  assert.equal(uso.confiable, false, "el saldo está vencido: la salida NO es confiable");
  assert.equal(uso.n_vencidos, 1);
  assert.ok(uso.faltan.some((f) => f.campo === "saldo" && f.motivo === "vencido"));
  // El panel no se ordena por mérito ni se recorta: salen TODAS las salidas declaradas.
  assert.ok(est.confianza.length >= 8, `vi ${est.confianza.length} salidas`);
});

test("EL PUNTO — el panel declara CUÁNTOS campos miró, así que un verde vacuo se ve", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  // El modelo de prueba tiene una tarjeta y CERO préstamos.
  const prest = est.confianza.find((c) => c.salida === "tablero:prestamos");
  assert.equal(prest.confiable, true, "vacuamente cierto: no hay préstamo que le falte nada");
  assert.equal(prest.n_evaluados, 0, "y no se miró ni un campo");
  assert.equal(prest.estado, "sin-datos", "un consumidor que lea `estado` no puede confundirse");

  // Contraste: una salida que SÍ se midió lleva su conteo.
  const uso = est.confianza.find((c) => c.salida === "estrategia-deuda:utilizacion");
  assert.ok(uso.n_evaluados > 0);
  assert.equal(uso.estado, "no-confiable");

  // Y el vocabulario es cerrado: toda fila del panel cae en uno de los tres.
  for (const c of est.confianza) assert.ok(ESTADOS_DE_CONFIANZA.includes(c.estado), `${c.salida}: ${c.estado}`);
});

test("el JSON no estrena una cascada propia: `estado` es lo que dice el juez", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  for (const c of est.confianza) {
    assert.equal(c.estado, estadoDeConfianza(confianzaDeSalida(c.salida, porEntidad)),
      `${c.salida}: el estado emitido no es el del juez`);
  }
});

test("una entidad retirada se DECLARA, no desaparece", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({
    porEntidad, todos, hoy: HOY,
    retiradas: [{ entidad: "tarjeta", etiqueta: "Vieja", motivo: "cerrada", retirada_en: "2026-01-01" }],
  });
  assert.deepEqual(est.retiradas, [{ entidad: "tarjeta", etiqueta: "Vieja", motivo: "cerrada", retirada_en: "2026-01-01" }]);
});

// ─────────────────────────────────────────────────────────────────────────────
// (2) EL CLI REAL — contra un ledger en disco, con centinelas
// ─────────────────────────────────────────────────────────────────────────────

test("CLI · `listar --json` emite JSON y NADA más (un saludo humano rompería el parse)", async () => {
  await conDir("huecos-json-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar", "--json"], ruta);
    assert.equal(r.code, 0, r.err);
    const est = JSON.parse(r.out);   // si hay una línea de cortesía, esto revienta
    assert.equal(est.version, VERSION_ESTADO);
    assert.match(est.hoy, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(est.plan.huecos.length > 0, "el ledger sintético tiene huecos abiertos");
    assert.ok(est.entidades.some((e) => e.etiqueta === "Tarjeta Sintetica"));
  });
});

test("CLI · el JSON no lleva NI UN valor del modelo (centinelas)", async () => {
  await conDir("huecos-fuga-", async (dir) => {
    const { ruta, centinelas } = await ledgerSintetico(dir);
    const r = correr(["listar", "--json"], ruta);
    assert.equal(r.code, 0, r.err);
    for (const c of centinelas) {
      assert.ok(!r.out.includes(c), `el JSON filtró el valor ${c}`);
      assert.ok(!r.err.includes(c), `stderr filtró el valor ${c}`);
    }
    // Y `presente` sigue contestando la pregunta que el valor contestaría, sin el valor:
    const est = JSON.parse(r.out);
    const conValor = est.plan.huecos.find((h) => h.etiqueta === "Gasto Sintetico" && h.campo === "monto");
    const sinValor = est.plan.huecos.find((h) => h.etiqueta === "Gasto Sin Valor" && h.campo === "monto");
    assert.equal(conValor.presente, true);
    assert.equal(conValor.via, "atestiguar", "el valor ya está: NO se re-teclea");
    assert.equal(sinValor.presente, false);
    assert.equal(sinValor.via, "teclear");
  });
});

test("CLI · el JSON dice lo MISMO que la terminal sobre los mismos huecos", async () => {
  await conDir("huecos-igual-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const plan = correr(["listar", "--plan"], ruta);
    assert.equal(plan.code, 0, plan.err);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    // LOS MISMOS NÚMEROS. Como CONJUNTO, no como lista: la terminal los agrupa por vía (A/B/C)
    // y el JSON los entrega en orden de slot — son dos MAQUETAS del mismo conjunto, y elegir
    // la maqueta es justo lo que la pantalla tiene derecho a hacer. Lo que no puede cambiar es
    // a qué campo apunta cada número, y eso lo fija el test de numeración de arriba.
    const deLaTerminal = [...plan.out.matchAll(/sh ops\/verificar\.sh (\d+)/g)].map((m) => Number(m[1]));
    const asc = (a, b) => a - b;
    assert.deepEqual([...est.plan.huecos.map((h) => h.n)].sort(asc), [...deLaTerminal].sort(asc));
    // Y el JSON va en orden de slot ASCENDENTE, que es el orden estable del modelo.
    assert.deepEqual(est.plan.huecos.map((h) => h.n), [...est.plan.huecos.map((h) => h.n)].sort(asc));
    // Y las MISMAS líneas cortas, palabra por palabra.
    for (const h of est.plan.huecos) assert.ok(plan.out.includes(h.comando), h.comando);
    // El conteo del encabezado del plan es el del JSON.
    assert.match(plan.out, new RegExp(`plan: ${est.plan.huecos.length} hueco`));
  });
});

test("CLI · `--json --plan` se RECHAZA nombrado (dos formatos a la vez no se resuelven en silencio)", async () => {
  await conDir("huecos-ambos-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar", "--json", "--plan"], ruta);
    assert.equal(r.code, 2);
    assert.match(r.err, /json-y-plan/);
    assert.equal(r.out, "", "un rechazo no imprime medio JSON");
  });
});

test("CLI · una bandera desconocida sigue rechazada: --json no abrió la lista blanca", async () => {
  await conDir("huecos-blanca-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar", "--jsonn"], ruta);
    assert.equal(r.code, 2);
    assert.match(r.err, /jsonn/);
  });
});

test("CLI · `listar --plan` sigue imprimiendo lo de siempre (el canal viejo no se tocó)", async () => {
  await conDir("huecos-regre-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    // Las tres mitades, sus títulos y la advertencia que sostiene el carril de atestiguar.
    assert.match(r.out, /A · SEÑALANDO EL DATO EN TU PDF/);
    assert.match(r.out, /B · ATESTIGUANDO EL VALOR QUE YA ESTÁ/);
    assert.match(r.out, /C · TECLEANDO EL VALOR/);
    assert.match(r.out, /NO se re-teclea/);
    assert.match(r.out, /sh ops\/verificar\.sh \d+ <valor>/, "el tecleable lleva <valor>");
    // Y el atestiguable NO lo lleva: un placeholder ahí es la trampa de retecleo.
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    for (const h of est.plan.huecos.filter((x) => x.via !== "teclear")) {
      assert.ok(!h.comando.includes("<valor>"), h.comando);
    }
  });
});

test("CLI · `listar` a secas sigue pintando los cuatro glifos que declara el mapa", async () => {
  await conDir("huecos-glifos-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar"], ruta);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /campos verificados/);
    assert.ok(r.out.includes(SIMBOLO_DE_ESTADO["nunca-verificado"]), "el ledger sintético tiene campos sin marca");
    assert.match(r.out, /la ausencia es el default inseguro/i);
  });
});

test("CLI · la terminal tampoco dice CONFIABLE de un tablero que no midió nada", async () => {
  // El ledger sintético tiene tarjeta, gastos y un evento, pero CERO préstamos: antes del
  // 2026-09-20 `tablero:prestamos` salía CONFIABLE ahí, por vacuidad.
  await conDir("huecos-vacuo-", async (dir) => {
    const { ruta } = await ledgerSintetico(dir);
    const r = correr(["listar"], ruta);
    assert.equal(r.code, 0, r.err);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const vacios = est.confianza.filter((c) => c.estado === "sin-datos");
    assert.ok(vacios.length > 0, "sin préstamos tiene que haber al menos una salida sin datos");

    // Renglón por renglón: la terminal y el JSON dicen lo MISMO de cada salida.
    for (const c of est.confianza) {
      const linea = r.out.split("\n").find((l) => l.trim().startsWith(c.salida));
      assert.ok(linea, `la terminal no imprimió ${c.salida}`);
      if (c.estado === "sin-datos") {
        assert.match(linea, /SIN DATOS/, `${c.salida} salió verde sin haber medido nada`);
        assert.ok(!/CONFIABLE/.test(linea), `${c.salida} dice CONFIABLE y no midió nada`);
      } else if (c.estado === "confiable") {
        assert.match(linea, /CONFIABLE/, `${c.salida} se midió y está bien: tiene que decirlo`);
      } else {
        assert.match(linea, new RegExp(`faltan ${c.n_faltan} campo`), `${c.salida} perdió su conteo`);
      }
    }
    // Y la terminal EXPLICA la palabra nueva: un rótulo sin glosa enseña a ignorar la línea.
    assert.match(r.out, /no es un visto bueno/);
  });
});

// El control de que `estadoDeCampo` es la ÚNICA cascada: si alguien la reescribe en otro
// sitio, este test no lo caza — pero sí caza que las tres consumidoras coincidan.
test("las tres consumidoras de la cascada coinciden campo por campo", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const r = resumen(todos);
  const slots = slotsVerificables(todos);
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  for (const e of porEntidad.tarjeta) {
    for (const c of e.campos) {
      const esperado = estadoDeCampo(c);
      assert.equal(campoDe(est, e.etiqueta, c.campo).estado, esperado);
      assert.equal(slots.find((s) => s.etiqueta === e.etiqueta && s.campo === c.campo).estado, esperado);
      const falta = r.faltantes.find((f) => f.etiqueta === e.etiqueta && f.campo === c.campo);
      if (falta) assert.equal(falta.motivo, esperado);
      else assert.equal(esperado, "verificado");
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// (5) §CONTADOR — el único valor del modelo que se le colaba a este contrato
//
// `contadorHoy` mezcla CUATRO clases de dato en un objeto y este módulo lo copiaba entero:
// `ok`/`motivo` son categorías, `meses_transcurridos` es una resta de fechas, y `verificado`
// ES el `prestamo.plazo` guardado — con `restantes` al lado, que lo reconstruye exacto.
//
// MEDIDO el 2026-09-21 sobre UNA sola respuesta de `/api/estado` con los montos APAGADOS: el
// `plazo` de un préstamo SIN marca salía omitido (`valor_visible:false`, por `valores`) y el de
// uno MARCADO salía entero dentro de `contador`. El mismo campo, la misma petición, dos
// políticas opuestas. Y el ledger de centinelas de arriba no lo cazaba porque NO TIENE NI UN
// PRÉSTAMO — la clase de defecto sólo existe donde hay un campo contador, así que una fixture
// sin préstamos la hace invisible (hermano del fixture imposible del recibo 0176).
// ─────────────────────────────────────────────────────────────────────────────

/** Un contador vivo, tal como lo devuelve `contadorHoy` cuando hay ancla y quedan meses. */
const CONTADOR_VIVO = { ok: true, restantes: 65, meses_transcurridos: 12, verificado: 77 };

/** Y uno AGOTADO: `ok:false` con motivo — la mitad categórica que la máscara debe conservar. */
const CONTADOR_AGOTADO = { ok: false, motivo: "agotado", meses_transcurridos: 52, verificado: 36 };

test("§CONTADOR · sin permiso NO viaja el valor guardado NI el derivado que lo reconstruye", () => {
  const m = contadorPublicable(CONTADOR_VIVO);
  assert.equal("verificado" in m, false, "`verificado` ES el plazo guardado");
  assert.equal("restantes" in m, false, "`restantes` + `meses_transcurridos` lo reconstruye EXACTO");
  // Media máscara es la forma de no tener máscara: se comprueba que no quede forma de rearmarlo.
  const numeros = Object.values(m).filter((v) => typeof v === "number");
  assert.ok(!numeros.some((n) => n === CONTADOR_VIVO.verificado || n === CONTADOR_VIVO.restantes));
  assert.equal(m.valor_visible, false, "«hay valor y no lo estás viendo» ≠ «no hay valor»");
});

test("§CONTADOR · lo CATEGÓRICO sobrevive a la máscara (una cara puede decir `agotado` sin permisos)", () => {
  const m = contadorPublicable(CONTADOR_AGOTADO);
  assert.equal(m.ok, false);
  assert.equal(m.motivo, "agotado");
  assert.equal(m.meses_transcurridos, 52, "una resta de fechas es de la clase de `dias_desde`");
  assert.equal("verificado" in m, false);
});

test("§CONTADOR · con el permiso viaja entero, y lo DICE", () => {
  const m = contadorPublicable(CONTADOR_VIVO, { montos: true });
  assert.equal(m.restantes, 65);
  assert.equal(m.verificado, 77);
  assert.equal(m.valor_visible, true);
});

test("§CONTADOR · fail-closed: sin opciones enmascara, y un contador ausente sigue siendo `null`", () => {
  assert.equal("verificado" in contadorPublicable(CONTADOR_VIVO, {}), false);
  assert.equal(contadorPublicable(null), null);
  assert.equal(contadorPublicable(undefined), null);
});

test("§CONTADOR · el contrato SUBIÓ de versión: una clave que se va no se calla", () => {
  assert.ok(VERSION_ESTADO >= 2, "`restantes`/`verificado` dejaron de viajar por default");
});

/** Un ledger con UN préstamo cuyo `plazo` es un centinela y YA está marcado (el caso que fuga). */
async function ledgerConContador(dir) {
  const ruta = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const cli = (script, ...args) => execFileSync(process.execPath, [join(RAIZ, "scripts", script), ...args],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  // PLAZO CENTINELA: 77 meses. No es una cifra financiera y aun así es un valor del modelo —
  // por eso se busca como número suelto y no como monto.
  cli("onboarding-mantenimiento.mjs", "set-prestamo", "--etiqueta", "ConContador",
    "--monto", "1234.00", "--plazo", "77", "--db", ruta, "--store", store);
  cli("onboarding-mantenimiento.mjs", "set-prestamo", "--etiqueta", "SinMarca",
    "--monto", "1234.00", "--plazo", "88", "--db", ruta, "--store", store);
  cli("verificar.mjs", "marcar", "--entidad", "prestamo", "--etiqueta", "ConContador",
    "--campo", "plazo", "--fuente", "contrato", "--fecha", "2025-09-21", "--db", ruta);
  return { ruta, store, marcado: "77", sinMarca: "88" };
}

test("§CONTADOR · CLI · `listar --json` tampoco lleva el plazo de un contador MARCADO", async () => {
  await conDir("huecos-contador-", async (dir) => {
    const { ruta, marcado, sinMarca } = await ledgerConContador(dir);
    const r = correr(["listar", "--json"], ruta);
    assert.equal(r.code, 0, r.err);
    // El ANTES medido: con el contrato v1 esta aserción fallaba por `contador.verificado`.
    assert.ok(!new RegExp(`\\b${marcado}\\b`).test(r.out), "el JSON filtró el plazo guardado");
    assert.ok(!new RegExp(`\\b${sinMarca}\\b`).test(r.out), "ni el del que todavía es hueco");
    // Y sigue contestando lo que el valor contestaría: el campo es un contador, y hay uno sin ancla.
    const est = JSON.parse(r.out);
    const contadores = est.entidades.flatMap((e) => e.campos).filter((c) => c.es_contador);
    assert.ok(contadores.length >= 2, "el ledger tiene dos préstamos con plazo");
    assert.ok(contadores.every((c) => c.contador === null || c.contador.valor_visible === false));
    assert.ok(contadores.some((c) => c.contador?.motivo === "sin-ancla"), "sin marca no hay ancla, y se DICE");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (6) §REGRESIVA — ninguna cara decía que un campo DECRECE (hueco declarado del 0185)
//
// `prestamo.plazo` es la única clase de campo cuyo valor cambia solo. No está en `CADUCA_DIAS`
// —no hay nada que ir a re-mirar— así que `caduca_dias` es `null` y las dos superficies
// imprimían `✓ verificado` + `no caduca` sobre un campo que el contrato declara AGOTADO.
// Medido con DOS préstamos marcados hace 12 y hace 52 meses: la terminal daba `plazo✓` en los
// dos y la zona 2b renglones idénticos salvo la fecha cruda.
// ─────────────────────────────────────────────────────────────────────────────

/** El primero del mes de hace `n` meses: día 1 ⇒ `mesesTranscurridos` da EXACTAMENTE `n`. */
function haceMeses(n) {
  const h = new Date();
  return new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - n, 1)).toISOString().slice(0, 10);
}

/**
 * DOS préstamos con la MISMA cara de verificación y contadores OPUESTOS: uno vivo, uno agotado.
 * Hacen falta dos EDADES — con una sola no se distingue «dice el estado del contador» de «dice
 * algo», la misma lección que el recibo 0182 dejó escrita para las marcas.
 */
async function ledgerDeDosEdades(dir) {
  const ruta = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const cli = (script, ...args) => execFileSync(process.execPath, [join(RAIZ, "scripts", script), ...args],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  // Plazos CENTINELA: 77 (vivo, le quedan 65) y 41 (agotado hace rato). Ninguno es un monto y
  // los dos son valores del modelo — «no es un monto» no es «no es un valor» (recibo 0185).
  cli("onboarding-mantenimiento.mjs", "set-prestamo", "--etiqueta", "Reciente",
    "--monto", "1234.00", "--plazo", "77", "--db", ruta, "--store", store);
  cli("onboarding-mantenimiento.mjs", "set-prestamo", "--etiqueta", "Viejo",
    "--monto", "1234.00", "--plazo", "41", "--db", ruta, "--store", store);
  cli("verificar.mjs", "marcar", "--entidad", "prestamo", "--etiqueta", "Reciente",
    "--campo", "plazo", "--fuente", "contrato", "--fecha", haceMeses(12), "--db", ruta);
  cli("verificar.mjs", "marcar", "--entidad", "prestamo", "--etiqueta", "Viejo",
    "--campo", "plazo", "--fuente", "contrato", "--fecha", haceMeses(52), "--db", ruta);
  return { ruta, store, centinelas: ["77", "41", "65"] };
}

const CONT_VIVO = { es_contador: true, contador: { ok: true, restantes: 65, meses_transcurridos: 12, verificado: 77 } };

const CONT_AGOTADO = { es_contador: true, contador: { ok: false, motivo: "agotado", meses_transcurridos: 52, verificado: 41 } };

test("§REGRESIVA · EL PUNTO: dos contadores de edades opuestas no pueden decir lo mismo", () => {
  const vivo = rastroDeContador(CONT_VIVO);
  const agotado = rastroDeContador(CONT_AGOTADO);
  assert.notEqual(vivo, agotado);
  assert.ok(agotado.includes("AGOTADO"), "el estado que ninguna superficie dibujaba");
  assert.ok(!vivo.includes("AGOTADO"), "el que todavía camina no se rotula como terminado");
  for (const [t, m] of [[vivo, 12], [agotado, 52]]) {
    assert.ok(t.includes(`${m} mes(es)`), "los meses corridos son una resta de fechas, no un valor");
  }
});

test("§REGRESIVA · LEAK-SAFE POR CONSTRUCCIÓN: se le da el objeto CRUDO y no nombra el valor", () => {
  // La terminal le entrega lo que devuelve `estadoDeEntidad`, que lleva `verificado`/`restantes`
  // adentro: la garantía no puede depender de quién llama, tiene que ser de estas líneas.
  for (const c of [CONT_VIVO, CONT_AGOTADO]) {
    const t = rastroDeContador(c);
    assert.ok(!/\b77\b/.test(t) && !/\b65\b/.test(t) && !/\b41\b/.test(t), `fuga en: ${t}`);
  }
});

test("§REGRESIVA · el motivo va NOMBRADO y GLOSADO; uno sin glosa sale igual, con su kebab", () => {
  assert.ok(rastroDeContador(CONT_AGOTADO).includes(GLOSA_DE_CONTADOR.agotado));
  const raro = rastroDeContador({ es_contador: true, contador: { ok: false, motivo: "motivo-nuevo", meses_transcurridos: 3 } });
  assert.ok(raro.includes("MOTIVO-NUEVO"), "un motivo sin entrada no desaparece del renglón");
  assert.ok(!raro.includes("undefined"));
});

test("§REGRESIVA · fail-closed hacia el SILENCIO en un campo normal, y hacia lo DICHO sin medición", () => {
  assert.equal(rastroDeContador({ es_contador: false, contador: null }), "", "no se inventa un «éste no decrece»");
  assert.equal(rastroDeContador({}), "");
  // `contador: null` sobre un campo que SÍ es contador es ceguera, no ausencia: se dice.
  assert.match(rastroDeContador({ es_contador: true, contador: null }), /no se pudo medir/);
  assert.ok(rastroDeContador({ es_contador: true, contador: { ok: false, motivo: "sin-ancla" } })
    .includes("no se sabe cuánto tiempo corrió"), "sin meses corridos no se inventa un cero");
});

test("§REGRESIVA · CLI · la terminal separa los dos préstamos, y sigue sin leer un valor", async () => {
  await conDir("huecos-regresiva-cli-", async (dir) => {
    const { ruta, centinelas } = await ledgerDeDosEdades(dir);
    const r = correr(["listar"], ruta);
    assert.equal(r.code, 0, r.err);
    // EL BLOQUE de un préstamo = su renglón MÁS sus líneas indentadas. Una ventana de N líneas
    // fijas sería VACUA: sobre el árbol sin curar se llevaría el renglón del vecino y los dos
    // «bloques» diferirían por eso, no por lo que se está midiendo.
    const bloque = (etq) => {
      const ls = r.out.split("\n");
      const i = ls.findIndex((l) => l.includes(etq));
      assert.ok(i >= 0, `no salió el renglón de ${etq}`);
      let j = i + 1;
      while (j < ls.length && /^ {6}\S/.test(ls[j])) j += 1;
      return ls.slice(i, j).join("\n");
    };
    const a = bloque("Reciente"); const b = bloque("Viejo");
    assert.notEqual(a.replace("Reciente", ""), b.replace("Viejo", ""), "seguían idénticos salvo la etiqueta");
    assert.ok(b.includes("AGOTADO") && !a.includes("AGOTADO"));
    assert.ok(a.includes(ROTULO_CONTADOR) && b.includes(ROTULO_CONTADOR));
    for (const c of centinelas) {
      assert.ok(!new RegExp(`\\b${c}\\b`).test(r.out), `el plazo ${c} salió a la terminal`);
    }
  });
});

test("§REGRESIVA · CLI · `listar --json` tampoco estrena un valor al ganar el rótulo", async () => {
  await conDir("huecos-regresiva-json-", async (dir) => {
    const { ruta, centinelas } = await ledgerDeDosEdades(dir);
    const r = correr(["listar", "--json"], ruta);
    assert.equal(r.code, 0, r.err);
    const est = JSON.parse(r.out);
    const conts = est.entidades.flatMap((e) => e.campos).filter((c) => c.es_contador).map((c) => c.contador);
    assert.equal(conts.length, 2);
    assert.ok(conts.some((c) => c.ok === true) && conts.some((c) => c.motivo === "agotado"));
    for (const c of centinelas) assert.ok(!new RegExp(`\\b${c}\\b`).test(r.out), `fuga de ${c}`);
  });
});

test("§REGRESIVA · terminal y pantalla dicen la MISMA frase, porque es la MISMA función", async () => {
  await conDir("huecos-regresiva-cruce-", async (dir) => {
    const { ruta } = await ledgerDeDosEdades(dir);
    const { leerEstado } = await import("./acciones/huecos.mjs");
    const { camposVerificados } = await import("./cierre-de-huecos.mjs");
    const estado = leerEstado({ dbPath: ruta });
    const html = await paginaDeLaApp(ruta);
    const term = correr(["listar"], ruta).out;
    const vs = camposVerificados(estado.entidades);
    assert.equal(vs.length, 2, "los dos plazos están verificados");
    for (const v of vs) {
      const frase = rastroDeContador(v);
      assert.ok(frase, `${v.etiqueta} perdió su rótulo al pasar por camposVerificados`);
      assert.ok(html.includes(frase.replace(/&/g, "&amp;")), `la pantalla no dibuja: ${frase}`);
      assert.ok(term.includes(frase), `la terminal no imprime: ${frase}`);
    }
    assert.notEqual(rastroDeContador(vs[0]), rastroDeContador(vs[1]));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §CLASE — «NO CONFIABLE» NO ES UNA SOLA COSA (recibo 0187)
//
// `confianzaDeSalida` ya sabía de qué clase es cada faltante (`faltan[].motivo`, y los conteos
// `n_vencidos`/`n_solo_declarados` derivados de él) y NINGUNA superficie lo leía: medido el
// 2026-09-21, sólo dos tests. Así que el panel que contesta «¿en qué puedo confiar hoy?»
// rendía `faltan N` sobre un campo que CADUCÓ y sobre uno que nadie miró JAMÁS — dos cantidades
// de duda distintas, dibujadas byte a byte iguales, con el peor leyéndose como el mejor.
// ─────────────────────────────────────────────────────────────────────────────

/** Un `conf` con la forma que emite `confianzaDeSalida`, armado a mano para el caso puro. */
const confDeClases = (porMotivo, extra = {}) => ({
  ok: true, salida: "tablero:x", confiable: false,
  faltan: Object.entries(porMotivo).flatMap(([m, n]) => Array.from({ length: n }, () => ({ motivo: m }))),
  n_faltan: Object.values(porMotivo).reduce((a, b) => a + b, 0),
  n_evaluados: 9, por_motivo: porMotivo, ...extra,
});

test("§CLASE · EL PUNTO: un faltante VENCIDO y uno NUNCA VERIFICADO no dicen lo mismo", () => {
  const vencido = rastroDeFaltantes(confDeClases({ vencido: 1 }));
  const nunca = rastroDeFaltantes(confDeClases({ "nunca-verificado": 1 }));
  const declarado = rastroDeFaltantes(confDeClases({ "solo-declarado": 1 }));
  assert.equal(new Set([vencido, nunca, declarado]).size, 3, "los tres colapsaban en «faltan 1»");
  for (const [frase, estado] of [[vencido, "vencido"], [nunca, "nunca-verificado"], [declarado, "solo-declarado"]]) {
    // GLIFO Y PALABRA, el MISMO vocabulario que la lista de abajo usa campo por campo.
    assert.ok(frase.includes(SIMBOLO_DE_ESTADO[estado]), `${estado} sin su glifo: ${frase}`);
    assert.ok(frase.includes(ROTULO_DE_ESTADO[estado]), `${estado} sin su palabra: ${frase}`);
  }
});

test("§CLASE · sólo habla del `no-confiable`: un verde o un vacío no tienen faltantes que clasificar", () => {
  assert.equal(rastroDeFaltantes({ confiable: true, n_evaluados: 3, faltan: [], n_faltan: 0, por_motivo: {} }), "");
  assert.equal(rastroDeFaltantes({ confiable: true, n_evaluados: 0, faltan: [], n_faltan: 0, por_motivo: {} }), "");
  assert.equal(rastroDeFaltantes(null), "");
  assert.equal(rastroDeFaltantes(undefined), "");
});

test("§CLASE · FAIL-CLOSED HACIA LO DECLARADO: sin `por_motivo` se dice, no se calla", () => {
  // Acá el renglón EXISTE y ya AFIRMA «faltan N»: callarse dejaría esa afirmación sin alcance.
  // Es la decisión opuesta a `marcaDeHueco`, donde la pastilla del estado ya dice la ausencia.
  const sin = { ok: true, confiable: false, n_evaluados: 4, n_faltan: 2, faltan: [{ motivo: "vencido" }, { motivo: "vencido" }] };
  assert.equal(rastroDeFaltantes(sin), FALTANTES_SIN_CLASE);
  assert.equal(rastroDeFaltantes({ ...sin, por_motivo: "no-es-un-mapa" }), FALTANTES_SIN_CLASE);
  assert.equal(rastroDeFaltantes({ ...sin, por_motivo: {} }), FALTANTES_SIN_CLASE);
});

test("§CLASE · el ORDEN es el de `ESTADOS_DE_CAMPO`, y `verificado` no puede aparecer", () => {
  const frase = rastroDeFaltantes(confDeClases({ "nunca-verificado": 3, "solo-declarado": 2, vencido: 1 }));
  const orden = ESTADOS_DE_CAMPO.filter((e) => e !== "verificado").map((e) => frase.indexOf(ROTULO_DE_ESTADO[e]));
  assert.deepEqual([...orden].sort((a, b) => a - b), orden, `el orden no es el declarado: ${frase}`);
  assert.ok(orden.every((i) => i >= 0), frase);
  assert.match(frase, /1 ⏰ vencido/); assert.match(frase, /2 ~ sólo declarado/); assert.match(frase, /3 · nunca verificado/);
  // `verificado` NO está en `faltan` por construcción; pedirlo igual no puede inventarlo. Los 5
  // no desaparecen —eso sería el resto mudo— pero SALEN como no clasificados, no como verdes.
  const imposible = rastroDeFaltantes(confDeClases({ vencido: 1, verificado: 5 }));
  assert.ok(!imposible.includes(ROTULO_DE_ESTADO["verificado"]),
    `un motivo imposible se dibujó como si fuera un faltante: ${imposible}`);
  assert.match(imposible, /5 sin clase declarada/);
});

test("§CLASE · un motivo FUERA del vocabulario sale con su kebab, jamás en un resto mudo", () => {
  // `confianzaDelRango` (§5 del tablero) emite `no-acordado`, que no es un campo del ledger.
  const frase = rastroDeFaltantes(confDeClases({ "no-acordado": 1 }));
  assert.match(frase, /1 no-acordado/);
  // Y con uno conocido al lado, el conocido va PRIMERO y el desconocido no lo tapa.
  const mixta = rastroDeFaltantes(confDeClases({ "no-acordado": 2, vencido: 1 }));
  assert.ok(mixta.indexOf("vencido") < mixta.indexOf("no-acordado"), mixta);
});

test("§CLASE · un desglose que no cubre su propio total lo DICE", () => {
  // Un mapa que suma menos que `n_faltan` se leería como el total entero: media clasificación
  // es la forma de no clasificar (mismo argumento que media máscara en `contadorPublicable`).
  const frase = rastroDeFaltantes(confDeClases({ vencido: 1 }, { n_faltan: 4 }));
  assert.match(frase, /3 sin clase declarada/);
});

test("§CLASE · `confianzaDeSalida` emite `por_motivo` y los conteos viejos SALEN de él", () => {
  const { porEntidad } = modeloDePrueba();
  const c = confianzaDeSalida("tablero:tabla-tarjetas", porEntidad);
  assert.equal(c.estado ?? estadoDeConfianza(c), "no-confiable");
  // UNA definición: los dos conteos que ya existían tienen que concordar con el mapa nuevo.
  assert.equal(c.n_vencidos, c.por_motivo["vencido"] ?? 0);
  assert.equal(c.n_solo_declarados, c.por_motivo["solo-declarado"] ?? 0);
  // Y el mapa CUBRE la lista: si no, el renglón afirma más faltantes de los que clasifica.
  assert.equal(Object.values(c.por_motivo).reduce((a, b) => a + b, 0), c.n_faltan);
  for (const f of c.faltan) assert.ok(c.por_motivo[f.motivo] > 0, `${f.motivo} no está en el mapa`);
});

test("§CLASE · el contrato del paso 1 lo publica, y sigue sin llevar una cifra", () => {
  const { porEntidad, todos } = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad, todos, hoy: HOY });
  for (const c of est.confianza) {
    assert.ok(c.por_motivo && typeof c.por_motivo === "object", `${c.salida} sin por_motivo`);
    const suma = Object.values(c.por_motivo).reduce((a, b) => a + b, 0);
    assert.equal(suma, c.n_faltan, `${c.salida}: el mapa no cubre su total`);
  }
  // `por_motivo` son CONTEOS por categoría: los valores del modelo de `modeloDePrueba` no están.
  const texto = JSON.stringify(est.confianza);
  for (const cifra of ["111111", "222222", "33.3"]) {
    assert.ok(!texto.includes(cifra), `${cifra} llegó al panel de confianza`);
  }
});

test("§CLASE · la PALABRA de cada estado es la MISMA en la terminal y en la pantalla de la app", async () => {
  // Bajó acá porque la TERMINAL también la necesita; la pantalla de la app la recibe por el acto
  // (`CARA_DE_ESTADO`), armada con ESTAS tablas: dos vocabularios del mismo estado se separan.
  const { CARA_DE_ESTADO } = await import("./acciones/huecos.mjs");
  for (const e of ESTADOS_DE_CAMPO) {
    assert.ok(ROTULO_DE_ESTADO[e], `${e} sin palabra`);
    assert.ok(GLOSA_DE_ESTADO[e], `${e} sin glosa`);
    assert.equal(CARA_DE_ESTADO[e].rotulo, ROTULO_DE_ESTADO[e]);
    assert.equal(CARA_DE_ESTADO[e].glosa, GLOSA_DE_ESTADO[e]);
  }
});

test("§CLASE · la TERMINAL imprime la misma frase que la pantalla, sobre un ledger de verdad", async () => {
  await conDir("huecos-clase-", async (dir) => {
    const ruta = join(dir, "ledger.sqlite");
    const store = join(dir, "sesiones.jsonl");
    const cli = (script, ...args) => execFileSync(process.execPath, [join(RAIZ, "scripts", script), ...args],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    const marcar = (e, et, c, f, fecha) => cli("verificar.mjs", "marcar", "--entidad", e, "--etiqueta", et,
      "--campo", c, "--fuente", f, "--fecha", fecha, "--db", ruta);
    // Un faltante de CADA clase, uno por tablero, para que las tres caras se puedan comparar.
    cli("onboarding-mantenimiento.mjs", "set-cuenta", "--etiqueta", "Corriente", "--saldo", "800.00", "--db", ruta, "--store", store);
    marcar("cuenta", "Corriente", "saldo", "estado-de-cuenta", "2024-03-04");           // ⏰ vencido
    cli("onboarding-mantenimiento.mjs", "set-gasto-fijo", "--etiqueta", "Renta", "--monto", "500.00", "--db", ruta, "--store", store);
    marcar("gasto_fijo", "Renta", "monto", "declarado", "2026-09-01");                  // ~ sólo declarado
    cli("onboarding-mantenimiento.mjs", "set-prestamo", "--etiqueta", "Coche", "--monto", "1000.00", "--tasa", "12.00", "--db", ruta, "--store", store);
    marcar("prestamo", "Coche", "tasa", "contrato", "2026-09-15");                      // deja monto en · nunca

    const { leerEstado } = await import("./acciones/huecos.mjs");
    const estado = leerEstado({ dbPath: ruta });
    const html = await paginaDeLaApp(ruta, store);
    const term = correr(["listar"], ruta).out;

    const frase = (salida) => rastroDeFaltantes(estado.confianza.find((c) => c.salida === salida));
    const vencido = frase("tablero:patrimonio");
    const declarado = frase("tablero:vida");
    const nunca = frase("tablero:prestamos");
    assert.equal(new Set([vencido, declarado, nunca]).size, 3, "las tres clases están en el mismo ledger");
    for (const f of [vencido, declarado, nunca]) {
      assert.ok(f, "un tablero no-confiable tiene que declarar la clase de sus faltantes");
      assert.ok(html.includes(f), `la pantalla no dibuja: ${f}`);
      assert.ok(term.includes(f), `la terminal no imprime: ${f}`);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// §SOSTEN — la única lectura de `CAMPOS`, y la palabra con la que se declara un blanco (0191)
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§SOSTEN `sostenDeCampo` devuelve la frase de `CAMPOS`, sin reescribirla", async () => {
  const { CAMPOS } = await import("./verificacion.mjs");
  for (const [entidad, campos] of Object.entries(CAMPOS)) {
    for (const [campo, prosa] of Object.entries(campos)) {
      assert.equal(sostenDeCampo({ entidad, campo }), prosa, `${entidad}.${campo}`);
    }
  }
});

test("§SOSTEN fail-closed HACIA EL SILENCIO: no se inventa un «no se declaró»", () => {
  assert.equal(sostenDeCampo({ entidad: "tarjeta", campo: "inventado" }), SOSTEN_NO_DECLARADO);
  assert.equal(sostenDeCampo({ entidad: "no-existe", campo: "saldo" }), SOSTEN_NO_DECLARADO);
  assert.equal(sostenDeCampo(), SOSTEN_NO_DECLARADO);
  assert.equal(SOSTEN_NO_DECLARADO, "", "el silencio es la cadena vacía: el renglón no lleva la frase");
});

test("§SOSTEN TODO hueco tiene su frase: `slotsVerificables` enumera las claves de `CAMPOS`", () => {
  const plan = planDeHuecos(modeloDePrueba().todos);
  assert.ok(plan.huecos.length > 0, "el fixture tiene huecos");
  for (const h of plan.huecos) {
    assert.notEqual(sostenDeCampo(h), SOSTEN_NO_DECLARADO, `${h.entidad}.${h.campo} sin sostén`);
  }
});

test("§SOSTEN `(sin tablero)` NO puede chocar con una clave de `DEPENDENCIAS`", async () => {
  const { DEPENDENCIAS } = await import("./verificacion.mjs");
  assert.ok(!Object.keys(DEPENDENCIAS).includes(TABLERO_SIN_TABLERO),
    "la forma con paréntesis y espacio es lo que garantiza que no colisione");
  assert.ok(GLOSA_SIN_TABLERO.length > 0, "el blanco se declara con palabras, no sólo con un token");
});
