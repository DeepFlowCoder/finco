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
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GLOSA_DE_CONTADOR, ROTULO_CONTADOR, contadorPublicable, estadoEstructurado, rastroDeContador,
  VERSION_ESTADO,
  FALTANTES_SIN_CLASE, GLOSA_DE_ESTADO, ROTULO_DE_ESTADO, rastroDeFaltantes,
  ROTULO_DESGLOSE_RESUMEN, desgloseDeClases, desgloseDeResumen,
  SOSTEN_NO_DECLARADO, TABLERO_SIN_TABLERO, GLOSA_SIN_TABLERO, sostenDeCampo,
  rastrosDeHuecos, rastroDeMarca,
} from "./huecos-estado.mjs";
import {
  CAMPOS, ESTADOS_DE_CAMPO, ESTADOS_DE_CONFIANZA, SIMBOLO_DE_ESTADO, FUENTES,
  DEPENDENCIAS as DEPENDENCIAS_DE_PRUEBA,
  confianzaDeSalida, estadoDeCampo, estadoDeConfianza, estadoDeEntidad, indexar, resumen,
} from "./verificacion.mjs";
import { planDeHuecos, slotsVerificables } from "./plan-verificacion.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-09-20";


/**
 * «Confirmar un dato» como lo dibuja la app local (recibo 0319, FIC-100): el paso de Tu registro, pedido al MISMO
 * despacho que usa el receptor. Es la única superficie de huecos que queda.
 */
async function paginaDeLaApp(ruta, store = null) {
  const { manejar } = await import("./app-local/app.mjs");
  const dir = dirname(ruta);
  const r = await manejar({ metodo: "GET", ruta: "/registro", consulta: {}, cuerpo: {}, ctx: {
    rutas: { db: ruta, sesiones: store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), estados: join(dir, "estados") },
    apagar() {},
  } });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  return r.cuerpo;
}

// ─────────────────────────────────────────────────────────────────────────────
// (1) LA FUNCIÓN PURA — compone, no recalcula
// ─────────────────────────────────────────────────────────────────────────────

/** Un modelo en memoria con las cuatro clases de campo: verificado, vencido, declarado, nada. */
function modeloDePrueba() {
  const tarjetas = [{ etiqueta: "Sint", saldo_centavos: 111111, limite_centavos: 222222, tasa: "33.3", corte: 5, pago: 20, cat: null, cat_supuesto: null }];
  const idx = indexar([
    // fresco ⇒ verificado
    { entidad: "tarjeta", etiqueta: "Sint", campo: "limite", fuente: "estado-de-cuenta", verificado_en: HOY },
    // `tarjeta.saldo` caduca a los 35 días: una marca de hace un año está VENCIDA
    { entidad: "tarjeta", etiqueta: "Sint", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2025-09-20" },
    // `declarado` se REGISTRA y no verifica
    { entidad: "tarjeta", etiqueta: "Sint", campo: "tasa", fuente: "declarado", verificado_en: HOY },
    // `corte` y `pago` no tienen marca: la ausencia es el default inseguro
  ]);
  const porEntidad = {
    tarjeta: estadoDeEntidad("tarjeta", tarjetas, idx, HOY),
    prestamo: [], cuenta: [], gasto_fijo: [], evento: [], ingreso: [], prestacion: [],
  };
  return { porEntidad, todos: Object.values(porEntidad).flat() };
}

const campoDe = (est, etiqueta, campo) =>
  est.entidades.find((e) => e.etiqueta === etiqueta).campos.find((c) => c.campo === campo);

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

/**
 * Ledger sintético con CENTINELAS: cada cifra es un dígito repetido, irrepetible y fácil de
 * buscar en un texto. Si alguna aparece en la salida del CLI, se filtró un valor del capitán.
 * Se evitan las corridas de 10+ dígitos a propósito (tienen forma de número de cuenta y el
 * gate de privacidad las bloquearía en un commit).
 */
async function ledgerSintetico(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Tarjeta Sintetica", 1, 444444, 555555, "66.66", 7, 8, "banco-sintetico", "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sintetico", 999999, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)").run("Gasto Sin Valor", null, "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)").run("Evento Sintetico", "x", "2026-12-01", "s1");
  db.close();
  return { ruta, centinelas: ["444444", "555555", "999999", "66.66", "4444.44", "5555.55", "9999.99"] };
}

const correr = (args, ruta) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ["scripts/verificar.mjs", ...args, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }), err: "" };
  } catch (e) { return { code: e.status, out: String(e.stdout || ""), err: String(e.stderr || "") }; }
};

const conDir = async (nombre, fn) => {
  const dir = mkdtempSync(join(tmpdir(), nombre));
  try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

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

// ─────────────────────────────────────────────────────────────────────────────
// §DESGLOSE — LA CABECERA DECÍA CUÁNTOS FALTAN Y NO DE QUÉ CLASE ERAN (recibo 0194)
//
// Es el defecto de 0187/0188/0189 sobre el OTRO contador de la misma página: `resumen()`, el
// que escribe el subtítulo. MEDIDO con tres ledgers idénticos salvo por POR QUÉ su único campo
// no está verificado: 1 cara de 3 en las dos pantallas.
// ─────────────────────────────────────────────────────────────────────────────

/** Un resumen con UN faltante de la clase pedida, de la forma que `resumen()` produce. */
const resumenDeUno = (motivo) => ({
  total: 1, verificados: 0, huecos: 1, por_motivo: { [motivo]: 1 },
});

test("§DESGLOSE EL PUNTO — el mismo conteo con tres clases da TRES frases distintas", () => {
  const caras = ["vencido", "solo-declarado", "nunca-verificado"].map((m) => desgloseDeResumen(resumenDeUno(m)));
  assert.equal(new Set(caras).size, 3, `un hueco caducado y uno que nadie miró no son el mismo hueco: ${caras}`);
  // Y cada una dice el glifo Y la palabra, como la leyenda de la pantalla y la terminal.
  for (const m of ["vencido", "solo-declarado", "nunca-verificado"]) {
    const f = desgloseDeResumen(resumenDeUno(m));
    assert.ok(f.includes(SIMBOLO_DE_ESTADO[m]), `${m} sin glifo: ${f}`);
    assert.ok(f.includes(ROTULO_DE_ESTADO[m]), `${m} sin palabra: ${f}`);
  }
  // El rótulo lleva el TOTAL: una composición que no dice de cuántos habla no se puede cruzar.
  assert.equal(desgloseDeResumen(resumenDeUno("vencido")),
    `${ROTULO_DESGLOSE_RESUMEN} (1): 1 ${SIMBOLO_DE_ESTADO.vencido} ${ROTULO_DE_ESTADO.vencido}`);
});

test("§DESGLOSE UNA SOLA REDACCIÓN: el tablero y el resumen comparten `desgloseDeClases`", () => {
  // `rastroDeFaltantes` es la compuerta de confianza MÁS esta frase; nada más. Sobre TODO
  // tablero `no-confiable` las dos tienen que decir exactamente lo mismo.
  const { porEntidad } = modeloDePrueba();
  const confs = Object.keys(DEPENDENCIAS_DE_PRUEBA).map((s) => confianzaDeSalida(s, porEntidad));
  const rojos = confs.filter((c) => estadoDeConfianza(c) === "no-confiable");
  assert.ok(rojos.length > 0, "el fixture depende de que algún tablero salga no-confiable");
  for (const c of rojos) {
    assert.equal(rastroDeFaltantes(c), desgloseDeClases(c),
      `si divergen, la zona 1 y la cabecera dicen dos cosas del mismo hecho (${c.salida})`);
  }
  // Y lo ÚNICO que `rastroDeFaltantes` agrega es la compuerta: con otro estado, calla.
  for (const c of confs.filter((x) => estadoDeConfianza(x) !== "no-confiable")) {
    assert.equal(rastroDeFaltantes(c), "", `${c.salida} no afirma que le falten campos`);
  }
  // Y el resumen la compone con el MISMO cuerpo, sólo con su propio rótulo delante.
  const r = resumenDeUno("vencido");
  assert.ok(desgloseDeResumen(r).endsWith(desgloseDeClases({ por_motivo: r.por_motivo, n_faltan: 1 })),
    "el cuerpo tiene que ser el mismo texto, no uno parecido");
});

test("§DESGLOSE LEE LAS DOS FORMAS del mismo número (contrato `huecos` · crudo `faltantes`)", () => {
  const por_motivo = { vencido: 1, "nunca-verificado": 2 };
  const contrato = desgloseDeResumen({ total: 5, verificados: 2, huecos: 3, por_motivo });
  const crudo = desgloseDeResumen({
    total: 5, verificados: 2, por_motivo,
    faltantes: [{ motivo: "vencido" }, { motivo: "nunca-verificado" }, { motivo: "nunca-verificado" }],
  });
  assert.equal(contrato, crudo, "`huecos` ES `faltantes.length`: leer los dos no es tener dos definiciones");
  assert.ok(contrato.includes("(3)"), contrato);
});

test("§DESGLOSE FAIL-CLOSED hacia lo DECLARADO sin `por_motivo`, y CALLADO con cero huecos", () => {
  // La cabecera ya AFIRMA que faltan N: callarse ahí dejaría la afirmación sin composición.
  assert.ok(desgloseDeResumen({ total: 3, verificados: 1, huecos: 2 }).includes(FALTANTES_SIN_CLASE));
  // Con CERO huecos no hay nada que componer y la frase de arriba ya lo dice.
  assert.equal(desgloseDeResumen({ total: 3, verificados: 3, huecos: 0, por_motivo: {} }), "");
  assert.equal(desgloseDeResumen(null), "");
  assert.equal(desgloseDeResumen({ total: 0, verificados: 0, huecos: 0, por_motivo: {} }), "");
});

test("§DESGLOSE un desglose que no cubre su propio total lo DICE", () => {
  const f = desgloseDeResumen({ total: 9, verificados: 4, huecos: 5, por_motivo: { vencido: 2 } });
  assert.ok(f.includes("3 sin clase declarada"), `media clasificación es la forma de no clasificar: ${f}`);
});

test("§DESGLOSE el contrato del paso 1 publica `resumen.por_motivo`, y cubre `huecos`", () => {
  const m = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad: m.porEntidad, todos: m.todos, hoy: HOY });
  const pm = est.resumen.por_motivo;
  assert.ok(pm && typeof pm === "object", "sin la clave la cara cae al camino fail-closed");
  const suma = Object.values(pm).reduce((a, b) => a + b, 0);
  assert.equal(suma, est.resumen.huecos, "el desglose tiene que cubrir exactamente su total");
  // El fixture tiene una marca CADUCADA y una SÓLO DECLARADA: las dos clases están vivas acá.
  assert.equal(pm["vencido"], 1);
  assert.equal(pm["solo-declarado"], 1);
});

test("§DESGLOSE NO se puede componer restando: `vencidos` y `declarados` SE SUPERPONEN", () => {
  // Una marca `declarado` que además CADUCÓ es vencida Y sólo-declarada: los dos conteos viejos
  // cuentan PROPIEDADES y `por_motivo` cuenta CLASES. Ésta es la medición que justifica no
  // re-derivarlos (y que `huecos − vencidos − declarados` puede dar un número NEGATIVO).
  const idx = indexar([
    { entidad: "tarjeta", etiqueta: "Sint", campo: "saldo", fuente: "declarado", verificado_en: "2025-09-20" },
  ]);
  const filas = estadoDeEntidad("tarjeta",
    [{ etiqueta: "Sint", saldo_centavos: 1, limite_centavos: 2, tasa: "3", corte: 4, pago: 5, cat: null, cat_supuesto: null }],
    idx, HOY);
  const c = filas[0].campos.find((x) => x.campo === "saldo");
  assert.ok(c.vencido && c.solo_declarado, "el fixture depende de que el campo sea las DOS cosas");
  const r = resumen(filas);
  assert.equal(estadoDeCampo(c), "vencido", "la cascada elige una clase, no dos");
  const suma = Object.values(r.por_motivo).reduce((a, b) => a + b, 0);
  assert.equal(suma, r.faltantes.length, "`por_motivo` cubre los faltantes exactamente una vez");
  assert.ok(r.vencidos + r.declarados > r.por_motivo["vencido"],
    "si dejaran de superponerse, la advertencia de la cabecera de `resumen` sobra");
});

test("§DESGLOSE el ORDEN es el de `ESTADOS_DE_CAMPO` y lo desconocido sale DESPUÉS", () => {
  const f = desgloseDeResumen({
    total: 9, verificados: 0, huecos: 9,
    por_motivo: { "no-acordado": 1, "nunca-verificado": 3, vencido: 2, "solo-declarado": 3 },
  });
  const pos = (s) => f.indexOf(s);
  assert.ok(pos(ROTULO_DE_ESTADO.vencido) < pos(ROTULO_DE_ESTADO["solo-declarado"]), f);
  assert.ok(pos(ROTULO_DE_ESTADO["solo-declarado"]) < pos(ROTULO_DE_ESTADO["nunca-verificado"]), f);
  assert.ok(pos("no-acordado") > pos(ROTULO_DE_ESTADO["nunca-verificado"]),
    `el vocabulario abierto sale con su kebab, al final: ${f}`);
  assert.ok(!f.includes("sin clase declarada"), `cubre su total: ${f}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// §PLAN-ENTIDAD · EL PLAN DE LA TERMINAL DICE DE QUÉ ES CADA HUECO (recibo 0195)
//
// La ASIMETRÍA que lo encontró, contada: la identidad de un hueco tiene TRES partes y son SEIS
// las superficies que la nombran. Cinco lo hacían —`verificar listar` en su columna de entidad,
// `plan-item` en su segunda columna, `ops/verificar.sh` en su primer renglón, y las dos
// pantallas desde 0180/0181— y la SEXTA, `listar --plan`, dibujaba dos de las tres.
//
// Y es la superficie donde se ELIGE: el `n` que el capitán pega lo decide mirando esa lista.
// Cuando cinco superficies del mismo motor dicen un hecho y una no, la que no es la sospechosa.
// ─────────────────────────────────────────────────────────────────────────────

/** Los bloques del plan, por INDENTACIÓN (no por una ventana de N líneas: lección 0186). */
function bloquesDelTexto(texto) {
  const bloques = [];
  for (const l of texto.split("\n")) {
    if (/^ {2} *\d+ {2}/.test(l)) bloques.push([l]);
    else if (bloques.length && /^ {7}\S/.test(l)) bloques[bloques.length - 1].push(l);
  }
  return bloques;
}

test("CLI · §PLAN-ENTIDAD el plan nombra la entidad de CADA hueco, cruzado contra el contrato", async () => {
  await conDir("huecos-plan-ent-", async (dir) => {
    const { ruta, centinelas } = await ledgerSintetico(dir);
    const plan = correr(["listar", "--plan"], ruta);
    assert.equal(plan.code, 0, plan.err);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan.out);
    assert.equal(bloques.length, est.plan.huecos.length,
      `un bloque por hueco: ${bloques.length} de ${est.plan.huecos.length}`);
    // BLOQUE POR BLOQUE contra el CONTRATO, que es la otra salida del mismo motor: el número
    // que abre el bloque tiene que llevar la entidad de ESE hueco, no la del vecino.
    let vioEntidades = new Set();
    for (const b of bloques) {
      const n = Number(b[0].trim().split(/\s+/)[0]);
      const h = est.plan.huecos.find((x) => x.n === n);
      assert.ok(h, `el plan abre un bloque con un número que el contrato no tiene: ${n}`);
      assert.match(b.join("\n"), new RegExp(`entidad: ${h.entidad}$`, "m"),
        `el bloque #${n} tiene que decir su entidad (${h.entidad})`);
      vioEntidades.add(h.entidad);
    }
    assert.ok(vioEntidades.size >= 3,
      `el ledger sintético tiene que rendir huecos de varias entidades: ${[...vioEntidades]}`);
    // Y sigue sin rendir un valor: la línea nueva es vocabulario del modelo.
    for (const c of centinelas) assert.ok(!plan.out.includes(c), `el plan filtró un valor: ${c}`);
  });
});

test("§PLAN-ENTIDAD las SEIS superficies que nombran la identidad la nombran todas", () => {
  // Control por SINTAXIS sobre las cinco que no son el plan (el plan lo mide el test de arriba y
  // los de `plan-verificacion.test.mjs`). El defecto que caza: una superficie nueva —o una
  // reescritura de una vieja— que vuelva a callar la entidad sin que nada se ponga rojo.
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8");
  // (1) la terminal de `listar`: su columna de entidad.
  assert.match(leer("scripts/verificar.mjs"), /e\.entidad\.padEnd\(/);
  // (2) `plan-item`: la entidad es su segunda columna.
  assert.match(leer("scripts/verificar.mjs"), /plan-item[\s\S]*?\bentidad\b/);
  // (3) el guion que ESCRIBE: su primer renglón.
  assert.match(leer("ops/verificar.sh"), /hueco \$N: \$ENTIDAD/);
  // (4) y (5) la pantalla de la app (recibo 0319): el renglón y el grupo dicen la cosa con su NOMBRE.
  const app = leer("scripts/lib/app-local/pantallas/huecos.mjs");
  assert.match(app, /const sujeto = \(h\) => `\$\{h\.etiqueta\} · \$\{nombreDeEntidad\(h\.entidad\)\}`;/);
  assert.match(app, /<h3>\$\{esc\(g\.etiqueta\)\} <span class="meta">· \$\{esc\(nombreDeEntidad\(g\.entidad\)\)\}/);
  // (6) el plan: la línea vive UNA vez, en `renglonesDeHueco`, y las tres secciones la piden.
  const pv = leer("scripts/lib/plan-verificacion.mjs");
  assert.equal((pv.match(/^ *`       entidad: \$\{h\.entidad\}`,$/gm) || []).length, 1,
    "la línea de entidad se escribe UNA vez, no una por sección");
  assert.equal((pv.match(/renglonesDeHueco\(h, rastros\)/g) || []).length, 3,
    "las TRES secciones del plan piden el renglón compartido, con sus rastros");
});

// ─────────────────────────────────────────────────────────────────────────────
// §RASTRO-PLAN · EL BLOQUE DEL PLAN DICE DE CUÁNDO ES SU MARCA (recibo 0196)
//
// La asimetría que lo encontró, contada: `rastroDeMarca` tenía DOS superficies (las dos
// pantallas) mientras el hecho que afirma —«hubo marca»— lo afirman CUATRO. Y la que faltaba es la
// única donde el capitán ELIGE el número que va a pegar, con la sección B ATESTIGUANDO.
//
// Acá se mide EN VIVO, contra el cableado real, y cruzado contra `listar --json`: el contrato dice
// `verificado_en` de cada campo, y el bloque de su hueco tiene que decir ESA fecha y no la del
// vecino. Es el mismo instrumento de §PLAN-ENTIDAD, con otro hecho.
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con DOS marcas de la MISMA clase y EDADES muy distintas, más DOS contadores —
 *  uno AGOTADO. Con una sola edad no se distingue «dice la fecha» de «dice algo» (0182). */
async function ledgerConMarcasYContadores(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Reciente", 1, 111111, null, null, null, null, "b", "s1");
  t.run("Vieja", 1, 111111, null, null, null, null, "b", "s1");
  const p = db.prepare("INSERT INTO prestamo (etiqueta, monto_centavos, tasa, plazo, sesion_id) VALUES (?,?,?,?,?)");
  p.run("Plazo Corrido", null, null, 36, "s1");
  p.run("Plazo Fresco", null, null, 36, "s1");
  const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  v.run("tarjeta", "Reciente", "saldo", "estado-de-cuenta", "2026-07-15");   // vencido, ~2 meses
  v.run("tarjeta", "Vieja", "saldo", "estado-de-cuenta", "2024-12-31");      // vencido, ~20 meses
  v.run("prestamo", "Plazo Corrido", "plazo", "declarado", "2021-05-01");    // contador AGOTADO
  v.run("prestamo", "Plazo Fresco", "plazo", "declarado", "2025-09-01");     // contador que camina
  db.close();
  // ⚠ `plazo restante` SALIÓ DE ESTA LISTA EL 2026-09-21 (recibo 0203), y el motivo es exacto:
  // se eligió como proxy de «el contador no nombra el plazo guardado», pero resulta ser
  // **`CAMPOS.prestamo.plazo` palabra por palabra** — o sea el SOSTÉN declarado del campo, un
  // literal del código idéntico para todo préstamo del mundo. Desde que el plan y el guion lo
  // imprimen, un centinela global sobre esa cadena mide la prosa del repo, no una fuga. Lo que
  // queda son valores del MODELO (el saldo y la clave derivada), y la afirmación que reemplaza
  // al proxy es más fuerte y está en cada test: esa frase sólo puede aparecer en el renglón del
  // sostén, jamás en el del contador (`SOSTEN_DEL_PLAZO` abajo).
  return { ruta, centinelas: ["111111", "1111.11", "restantes"] };
}

/** La frase de `CAMPOS.prestamo.plazo`: un literal del código, NO un valor. Se mide dónde puede
 *  aparecer (el renglón del sostén) y dónde no (el del contador, que redacta `rastroDeContador`). */
const SOSTEN_DEL_PLAZO = "plazo restante";

/** La SECCIÓN del plan, recortada: `listar --plan` imprime primero el `listar` entero, y ahí ya
 *  vive el renglón del contador por campo — medir sobre la salida completa daría un verde por el
 *  vecino (la trampa de §MAPA-VACUO y de la zona 2b, del lado del texto). */
const seccionDelPlan = (salida) => salida.slice(salida.indexOf("\nplan: "));

test("CLI · §RASTRO-PLAN cada bloque dice la FECHA de SU marca, cruzado contra el contrato", async () => {
  await conDir("huecos-plan-rastro-", async (dir) => {
    const { ruta, centinelas } = await ledgerConMarcasYContadores(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = seccionDelPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    assert.equal(bloques.length, est.plan.huecos.length);
    // Los huecos cuyo campo YA TIENE marca: los únicos que pueden decir una fecha.
    const campoDe = (h) => est.entidades
      .find((e) => e.entidad === h.entidad && e.etiqueta === h.etiqueta)
      ?.campos.find((c) => c.campo === h.campo);
    const conMarca = est.plan.huecos.filter((h) => campoDe(h)?.marcado === true);
    assert.ok(conMarca.length >= 4, `el ledger tiene que rendir huecos CON marca: ${conMarca.length}`);
    for (const h of conMarca) {
      const c = campoDe(h);
      const b = bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n).join("\n");
      assert.match(b, new RegExp(`^ {7}marca actual — fuente: ${c.fuente} · marcado el ${c.verificado_en}\\b`, "m"),
        `el bloque #${h.n} (${h.entidad}.${h.campo}, ${h.motivo}) tiene que decir de cuándo es su marca:\n${b}`);
    }
    // Y DOS `vencido` de edades muy distintas dejan de salir iguales, quitando el ordinal y el nombre.
    const cara = (etq) => {
      const h = conMarca.find((x) => x.etiqueta === etq && x.campo === "saldo");
      return bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n)
        .map((l) => l.replace(/^ {2} *\d+ {2}/, "  N  ").replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/, "verificar.sh N"))
        .join("\n");
    };
    assert.notEqual(cara("Reciente"), cara("Vieja"),
      "dos `vencido` de dos meses y de veinte salen byte a byte iguales");
    // El contador AGOTADO se dice; el que camina, no.
    const bloqueDe = (etq) => {
      const h = est.plan.huecos.find((x) => x.etiqueta === etq && x.campo === "plazo");
      return bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n).join("\n");
    };
    assert.match(bloqueDe("Plazo Corrido"), /^ {7}cuenta regresiva — AGOTADO \(/m);
    assert.ok(!bloqueDe("Plazo Fresco").includes("AGOTADO"));
    // Y el plan sigue sin rendir un valor.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
    for (const l of plan.split("\n").filter((x) => x.includes("cuenta regresiva"))) {
      assert.ok(!/\b(36|24)\b/.test(l), `el renglón del contador nombró el plazo: ${l}`);
      assert.ok(!l.includes(SOSTEN_DEL_PLAZO), `el contador no redacta el sostén: ${l}`);
    }
  });
});

test("§RASTRO-PLAN las redacciones son UNA, y el CLI las pide en vez de escribirlas", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  // (1) El CLI compone por `rastrosDeHuecos` y no arma ni una de las dos frases a mano.
  const cli = leer("scripts/verificar.mjs");
  assert.match(cli, /rastrosDeHuecos\(plan\.huecos, todos\)/);
  // (la sección D de documentos sin leer viaja como OTRA opción del mismo objeto: los rastros siguen ahí)
  assert.match(cli, /lineasPlan\(plan, \{ rastros(, [^}]*)? \}\)/);
  assert.ok(!cli.includes("marca actual"), "el CLI no escribe el rótulo: lo escribe el plan");
  assert.ok(!cli.includes("rastroDeMarca("), "el CLI no redacta la marca: la redacta `rastrosDeHuecos`");
  // (2) `marca actual — ` se escribe en DOS sitios y los dos son un RENDER (la pantalla hermana y
  //     el plan): es un RÓTULO de alcance, no la frase, y la frase (`rastroDeMarca`) vive una vez.
  assert.ok(leer("scripts/lib/plan-verificacion.mjs").includes("marca actual —"), "el plan dibuja el rótulo");
  // (3) Y `rastroDeMarca` tiene UNA definición, acá, con las pantallas re-exportándola.
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function rastroDeMarca\(/g) || []).length, 1);
  for (const p of ["scripts/lib/cierre-de-huecos.mjs", "scripts/lib/acciones/huecos.mjs", "scripts/lib/app-local/pantallas/huecos.mjs"]) {
    assert.equal((leer(p).match(/function rastroDeMarca\(/g) || []).length, 0, `${p} no la define: la pide`);
  }
});

test("§RASTRO-PLAN la familia de la marca y del contador vive en UN módulo, y el acto la pide de ahí", async () => {
  const est = await import("./huecos-estado.mjs");
  for (const n of ["frescuraDeMarca", "rastroDeMarca", "marcaDeHueco", "marcasDeHuecos", "contadorDeHueco", "contadoresDeHuecos"]) {
    assert.equal(typeof est[n], "function", `${n} vive en huecos-estado.mjs`);
  }
  const acto = readFileSync(join(RAIZ, "scripts", "lib", "acciones", "huecos.mjs"), "utf8");
  assert.match(acto, /marcasDeHuecos, contadoresDeHuecos, TABLERO_SIN_TABLERO,\n\} from "\.\.\/huecos-estado\.mjs";/);
});

// ─────────────────────────────────────────────────────────────────────────────
// §RASTRO-OPS · LA SÉPTIMA Y ÚLTIMA SUPERFICIE: `ops/verificar.sh`, la que ESCRIBE
//
// El hueco que el recibo 0196 dejó DECLARADO SIN MEDIR: «que el renglón que `ops/verificar.sh`
// imprime alcance no está medido». Medido acá, y no alcanzaba.
//
// Ese guion imprime `hueco N: <entidad> / <etiqueta>` y `campo: <campo>` — las TRES partes de la
// identidad, que es lo que el recibo 0195 le reconoció— y NADA de la marca que el hueco afirma
// tener. Y su sección B ATESTIGUA: muestra el valor guardado y escribe SÓLO la marca encima. O
// sea que es la ÚLTIMA pantalla antes de escribir, y la única de las siete que seguía muda.
//
// MEDIDO el 2026-09-21 con el cableado real sobre dos `prestamo.plazo` de 36 marcados hace 12 y
// hace 64 meses (uno AGOTADO, con `compromisos.mjs` ya tirándole el horizonte): los dos bloques
// del guion salían IDÉNTICOS quitando el ordinal y la etiqueta, `cuenta regresiva` aparecía 0
// veces, y los dos ofrecían el mismo «¿ese valor es correcto TAL COMO ESTÁ?».
// ─────────────────────────────────────────────────────────────────────────────

/** `ops/verificar.sh` sobre un ledger sintético, sin escribir nada: stdin CERRADO (todo `read`
 *  trata el EOF como un NO explícito) y sin terminal, así que el carril de atestiguar se corta
 *  en `mostrar-valor`. Lo que se mide son las líneas que el guion imprime ANTES de eso. */
function correrOps(n, ruta) {
  const r = spawnSync("sh", ["ops/verificar.sh", String(n)], {
    cwd: RAIZ, encoding: "utf8", input: "",
    env: { ...process.env, NODE_NO_WARNINGS: "1", FC_DB: ruta, FC_STORE: join(dirname(ruta), "s.jsonl") },
  });
  return String(r.stdout || "");
}

/** La CARA de un bloque del guion: sin el ordinal y sin la etiqueta, que son lo que ya distingue
 *  a dos gemelos por accidente. Es el mismo recorte de §RASTRO-PLAN (0196). */
const caraOps = (salida, etq) => salida
  .replace(/^hueco \d+:/m, "hueco N:").replaceAll(etq, "ETQ")
  .replace(/verificar\.sh \d+/g, "verificar.sh N");

test("CLI · §RASTRO-OPS `ops/verificar.sh` dice de cuándo es la marca y si el contador se AGOTÓ", async () => {
  await conDir("ops-rastro-", async (dir) => {
    const { ruta, centinelas } = await ledgerConMarcasYContadores(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const campoDe = (h) => est.entidades
      .find((e) => e.entidad === h.entidad && e.etiqueta === h.etiqueta)
      ?.campos.find((c) => c.campo === h.campo);

    // (1) EL PUNTO: los dos `prestamo.plazo` son gemelos salvo la EDAD de su marca, y uno está
    //     AGOTADO. El guion tiene que decirlo, y sus dos caras tienen que dejar de ser iguales.
    const plazos = est.plan.huecos.filter((h) => h.entidad === "prestamo" && h.campo === "plazo");
    assert.equal(plazos.length, 2, "el ledger tiene que rendir los dos plazos");
    const caras = plazos.map((h) => caraOps(correrOps(h.n, ruta), h.etiqueta));
    assert.notEqual(caras[0], caras[1],
      `dos plazos de edades muy distintas no pueden ofrecer la MISMA cara:\n${caras[0]}`);
    const agotado = plazos.find((h) => campoDe(h).contador?.motivo === "agotado");
    assert.ok(agotado, "uno de los dos plazos tiene que estar AGOTADO, o este test no mide nada");
    const salidaAgotada = correrOps(agotado.n, ruta);
    assert.match(salidaAgotada, new RegExp(`^ {2}${ROTULO_CONTADOR} — AGOTADO`, "m"), salidaAgotada);
    assert.ok(salidaAgotada.includes(GLOSA_DE_CONTADOR.agotado), "el motivo va GLOSADO");
    // …y la dice ANTES de preguntar si el valor está bien: después sería tarde.
    assert.ok(salidaAgotada.indexOf(ROTULO_CONTADOR) < salidaAgotada.indexOf("YA está registrado"),
      "el rastro va ARRIBA de la pregunta que atestigua");

    // (2) TODO hueco con marca dice de cuándo es la suya, cruzado contra el contrato — la marca
    //     del VECINO sería peor que el silencio (el join es por las TRES partes de la identidad).
    const conMarca = est.plan.huecos.filter((h) => campoDe(h)?.marcado === true);
    assert.ok(conMarca.length >= 4, `hacen falta huecos CON marca: ${conMarca.length}`);
    for (const h of conMarca) {
      const c = campoDe(h);
      assert.match(correrOps(h.n, ruta),
        new RegExp(`^ {2}marca actual — fuente: ${c.fuente} · marcado el ${c.verificado_en}\\b`, "m"),
        `el hueco #${h.n} (${h.entidad}.${h.campo}) tiene que decir de cuándo es SU marca`);
    }

    // (3) FAIL-CLOSED HACIA EL SILENCIO: a un hueco sin marca no se le inventa un «sin marca»
    //     —su `[motivo]` ya lo dice— ni un «este campo no decrece».
    const sinMarca = est.plan.huecos.find((h) => campoDe(h)?.marcado !== true);
    assert.ok(sinMarca, "el ledger tiene que rendir un hueco sin marca");
    const mudo = correrOps(sinMarca.n, ruta);
    assert.ok(!mudo.includes("marca actual"), `un hueco sin marca no afirma ninguna:\n${mudo}`);
    assert.ok(!mudo.includes(ROTULO_CONTADOR), `un campo que no es contador no dibuja contador:\n${mudo}`);

    // (4) NI UN VALOR DEL MODELO por este canal, que es el que el capitán puede redirigir.
    for (const h of est.plan.huecos) {
      const s = correrOps(h.n, ruta);
      for (const c of centinelas) assert.ok(!s.includes(c), `fuga de '${c}' en el hueco #${h.n}`);
      // La frase de `CAMPOS.prestamo.plazo` es un LITERAL del código, así que puede salir — pero
      // sólo en el renglón del sostén, jamás mezclada con la del contador.
      for (const l of s.split("\n").filter((x) => x.includes(ROTULO_CONTADOR))) {
        assert.ok(!l.includes(SOSTEN_DEL_PLAZO), `el contador redactó el sostén: ${l}`);
      }
    }
  });
});

test("CLI · §RASTRO-OPS `plan-item` emite los rastros YA redactados, sin una segunda frase", async () => {
  await conDir("ops-rastro-item-", async (dir) => {
    const { ruta } = await ledgerConMarcasYContadores(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    // La expectativa se arma con `rastrosDeHuecos` —la MISMA función que el plan consume— sobre
    // las entidades que el CONTRATO publica, y el CLI se corre de verdad: lo que se mide es que
    // las columnas 11 y 12 sean ESAS frases y no una segunda redacción escrita en el resolutor.
    const esperados = rastrosDeHuecos(est.plan.huecos, est.entidades);
    let conMarca = 0;
    let conContador = 0;
    for (const h of est.plan.huecos) {
      const r = correr(["plan-item", "--n", String(h.n)], ruta);
      assert.equal(r.code, 0, r.err);
      const cols = r.out.trimEnd().split("\t");
      assert.equal(cols.length, 16, `el hueco #${h.n} tiene que emitir 16 columnas`);
      for (const c of cols) assert.ok(c.length > 0, `columna vacía en el hueco #${h.n}`);
      // La identidad de las tres primeras no se movió: los rastros van AL FINAL justo para eso.
      assert.deepEqual(cols.slice(1, 4), [h.entidad, h.etiqueta, h.campo]);
      const e = esperados[`${h.entidad}|${h.etiqueta}|${h.campo}`] ?? {};
      assert.equal(cols[10], e.marca ?? "-", `columna 11 del hueco #${h.n}`);
      assert.equal(cols[11], e.contador ?? "-", `columna 12 del hueco #${h.n}`);
      assert.equal(cols[12], e.sin_valor ?? "-", `columna 13 del hueco #${h.n}`);
      // COLUMNA 14 — el SOSTÉN (recibo 0203). Se cruza contra la MISMA `rastrosDeHuecos`, y se
      // exige no vacía: todo hueco sale de una clave de `CAMPOS`, así que la frase existe siempre.
      assert.equal(cols[13], e.porque ?? "-", `columna 14 del hueco #${h.n}`);
      assert.notEqual(cols[13], "-", `el hueco #${h.n} tiene que declarar para qué sirve su campo`);
      // COLUMNA 15 — el ACOMPAÑANTE (recibo 0204). Se cruza contra la MISMA `rastrosDeHuecos`;
      // acá sí puede ser '-', porque la inmensa mayoría de los campos se escriben solos.
      assert.equal(cols[14], e.acompanante ?? "-", `columna 15 del hueco #${h.n}`);
      // COLUMNA 16 — señalable que admite teclear (PR 2b): sólo el pago mínimo.
      assert.equal(cols[15], h.campo === "pago_minimo" && h.entidad === "tarjeta" ? "teclear" : "-", `columna 16 del hueco #${h.n}`);
      if (e.marca) conMarca += 1;
      if (e.contador) conContador += 1;
    }
    assert.ok(conMarca >= 4, `el ledger tiene que ejercitar la columna de la marca: ${conMarca}`);
    assert.ok(conContador >= 2, `y la del contador: ${conContador}`);
  });
});

test("§RASTRO-OPS ninguna de las dos frases puede llevar un TAB: por eso no hace falta un guard", () => {
  // La `etiqueta` es texto LIBRE del capitán y por eso `plan-item` la RECHAZA con un separador.
  // Estas dos se componen de vocabulario CERRADO más fechas y números — se MIDE sobre todos sus
  // estados en vez de suponerlo, porque de eso depende que las diez columnas de la izquierda,
  // que son las que deciden la ESCRITURA, no se corran de lugar.
  const frases = [];
  for (const fuente of FUENTES) {
    frases.push(rastroDeMarca({ fuente, verificado_en: "2026-09-21", caduca_dias: 35, dias_desde: 629 }));
    frases.push(rastroDeMarca({ fuente, verificado_en: "2026-09-21", caduca_dias: null, dias_desde: null }));
  }
  frases.push(rastroDeMarca({}));
  frases.push(rastroDeContador({ es_contador: true, contador: null }));
  frases.push(rastroDeContador({ es_contador: true, contador: { ok: true, meses_transcurridos: 12 } }));
  for (const motivo of [...Object.keys(GLOSA_DE_CONTADOR), "motivo-que-no-existe-todavia"]) {
    frases.push(rastroDeContador({ es_contador: true, contador: { ok: false, motivo, meses_transcurridos: 64 } }));
  }
  assert.ok(frases.length > 10, "el barrido tiene que cubrir los estados de las dos frases");
  for (const f of frases) assert.ok(!/[\t\r\n]/.test(f), `una frase con separador rompería el TSV: ${JSON.stringify(f)}`);
});

test("§RASTRO-OPS el guion IMPRIME los rastros y no los redacta: la frase vive una sola vez", async () => {
  const { ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
  // Control por SINTAXIS, hermano del que fija el acompañante: el defecto que caza es que alguien
  // escriba «hace N días» en shell, que es el idioma que menos se testea.
  const sh = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8")
    .split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(sh, /R_MARCA=\$\(campo 11\)/, "el guion lee la marca del plan");
  assert.match(sh, /R_CONTADOR=\$\(campo 12\)/, "y el contador también");
  assert.match(sh, /\[ "\$R_MARCA" = "-" \] \|\| echo/, "el '-' no se imprime: es la ausencia");
  assert.match(sh, /\[ "\$R_CONTADOR" = "-" \] \|\| echo/);
  // La TERCERA frase (columna 13, recibo 0199) entra por la misma puerta y con la misma regla.
  assert.match(sh, /R_SIN_VALOR=\$\(campo 13\)/, "el guion lee qué hay guardado");
  assert.match(sh, /\[ "\$R_SIN_VALOR" = "-" \] \|\| echo/);
  // Y la CUARTA (columna 14, recibo 0203): para qué sirve el campo. El defecto que caza acá es
  // que alguien copie una entrada de `CAMPOS` al shell, que es la segunda definición de siempre.
  assert.match(sh, /R_PORQUE=\$\(campo 14\)/, "el guion lee para qué sirve el campo");
  assert.match(sh, /\[ "\$R_PORQUE" = "-" \] \|\| echo/);
  // Y la QUINTA (columna 15, recibo 0204): si el campo arrastra otro. Mismo control: el guion la
  // RECIBE redactada — un `if [ "$CAMPO" = cat ]` acá sería la regla escrita por segunda vez.
  assert.match(sh, /R_ACOMPANANTE=\$\(campo 15\)/, "el guion lee si el campo se escribe solo");
  assert.match(sh, /\[ "\$R_ACOMPANANTE" = "-" \] \|\| echo/);
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(!sh.includes(frase), `el guion copió el sostén de ${ent}.${c}: lo tiene que RECIBIR`);
    }
  }
  assert.ok(!sh.includes(ROTULO_CONTADOR), "el guion no escribe el rótulo del contador: lo recibe");
  assert.ok(!sh.includes(ROTULO_SIN_VALOR), "ni el de qué hay guardado: también lo recibe");
  assert.ok(!/hace .*d[ií]a|marcado el|caduca a los/.test(sh),
    "el guion no redacta ni un pedazo de la frescura de una marca");
  // Y el CLI tampoco redacta: compone por `rastrosDeHuecos`, la misma del plan.
  const cli = readFileSync(join(RAIZ, "scripts", "verificar.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.match(cli, /rastrosDeHuecos\(\[slot\], todos\)\[claveDeHueco\(slot\)\]/,
    "plan-item pide los rastros por la IDENTIDAD, no por el ordinal");
});

// ─────────────────────────────────────────────────────────────────────────────
// §ORIGEN · LA ÚNICA COLUMNA DE `verificacion` QUE NINGUNA DERIVACIÓN REENVIABA
//
// `leerVerificaciones` devuelve SEIS columnas y `estadoDeEntidad` reenviaba CINCO: la `nota` se
// tiraba en la primera derivación, así que llegaba a CERO de las siete superficies.
//
// Y adentro de esa columna vive un hecho que NO es prosa: la lectura de la ingesta —el único
// camino del repo que marca un campo sin que nadie teclee nada— escribe una nota con prefijo
// DECLARADO, tras exigir capa de TEXTO (no OCR), bloque verificable, CUADRE exacto, saldo del
// modelo IGUAL al del documento al centavo y el estado dentro de su vigencia. La del capitán
// pide una `s`.
//
// MEDIDO el 2026-09-21 sobre dos `tarjeta.saldo` con la MISMA fuente y la MISMA fecha, una de la
// ingesta y otra del capitán: el contrato rendía los dos campos byte a byte iguales salvo el
// ordinal, y las caras de `listar`, `listar --plan`, `ops/verificar.sh` y las dos pantallas
// también. `automática` aparecía 0 veces en los 24 195 bytes de «Los Huecos».
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con DOS `tarjeta.saldo` GEMELOS: misma fuente, misma fecha, mismo valor. Lo ÚNICO
 *  que los separa es quién escribió la marca. Con una sola no se distingue «lo dice» de «lo
 *  dice de todas» (la lección de las dos edades del 0182). */
async function ledgerConMarcaAutomatica(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const { notaDeMarcaAutomatica } = await import("./verificacion.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Maquina", 1, 111111, null, null, null, null, "b1", "s1");
  t.run("Capitan", 1, 111111, null, null, null, null, "b2", "s1");
  const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en, nota) VALUES (?,?,?,?,?,?)");
  v.run("tarjeta", "Maquina", "saldo", "estado-de-cuenta", "2026-07-15", notaDeMarcaAutomatica("2026-07"));
  v.run("tarjeta", "Capitan", "saldo", "estado-de-cuenta", "2026-07-15", null);
  // Y una nota del CAPITÁN, con un centinela adentro: es prosa LIBRE y puede llevar una cifra.
  v.run("tarjeta", "Capitan", "limite", "declarado", "2026-09-01", "lo vi en la app: 987654.32");
  db.close();
  // DOS listas, y la distinción es de ALCANCE: la pantalla hermana dibuja los VALORES a
  // propósito (su razón de ser, recibo 0112), así que el saldo no es una fuga allá. La NOTA no
  // se dibuja en NINGUNA de las siete: es prosa libre del capitán y puede llevar una cifra.
  return {
    ruta,
    centinelas: ["111111", "1111.11"],
    centinelasNota: ["987654.32", "lo vi en la app", "auto: estado de cuenta"],
  };
}

test("§ORIGEN `origenDeMarca` es fail-closed y NO republica prosa ajena", async () => {
  const { origenDeMarca, notaDeMarcaAutomatica, PREFIJO_NOTA_AUTOMATICA, ORIGENES_DE_MARCA } =
    await import("./verificacion.mjs");
  // (a) LA NUESTRA, con período de forma: sale la categoría Y el documento.
  assert.deepEqual(origenDeMarca(notaDeMarcaAutomatica("2026-07")),
    { origen: "automatica", periodo: "2026-07" });
  // (b) LA NUESTRA con un sufijo que NO tiene forma de período: la categoría sí, el sufijo NO.
  //     Es el guard que hace estructural la garantía: lo que se republica es un `AAAA-MM`, jamás
  //     un texto. Sin él, `--periodo "<lo que sea>"` viajaría a las siete superficies.
  assert.deepEqual(origenDeMarca(`${PREFIJO_NOTA_AUTOMATICA}saldo 1234.56`),
    { origen: "automatica", periodo: null });
  assert.deepEqual(origenDeMarca(`${PREFIJO_NOTA_AUTOMATICA}2026-7`), { origen: "automatica", periodo: null });
  // (c) FAIL-CLOSED: toda nota que no sea la NUESTRA es `no-declarado`, que NO dice «la escribió
  //     una persona» — dice que la marca no declara haber nacido de la ingesta.
  for (const n of [null, undefined, "", 7, {}, "auto: estado", "lo vi en la app: 987654.32",
    " auto: estado de cuenta 2026-07"]) {
    assert.deepEqual(origenDeMarca(n), { origen: "no-declarado", periodo: null }, String(n));
  }
  assert.deepEqual(ORIGENES_DE_MARCA, ["automatica", "documento", "no-declarado"], "el vocabulario es CERRADO");
});

test("§ORIGEN la marca de un DOCUMENTO: UNA plantilla con la huella entera, y la huella no viaja", async () => {
  const { origenDeMarca, notaDeDocumento, PREFIJO_NOTA_DOCUMENTO } = await import("./verificacion.mjs");
  const { rastroDeOrigen, ROTULO_ORIGEN_DOCUMENTO } = await import("./huecos-estado.mjs");
  const sha = "0f".repeat(32);
  assert.equal(notaDeDocumento(sha.toUpperCase()), `${PREFIJO_NOTA_DOCUMENTO}${sha}`);
  assert.deepEqual(origenDeMarca(notaDeDocumento(sha)), { origen: "documento", periodo: null });
  // FAIL-CLOSED: el prefijo sin la huella ENTERA (o con prosa detrás) NO es una marca de documento.
  for (const n of [PREFIJO_NOTA_DOCUMENTO, `${PREFIJO_NOTA_DOCUMENTO}${sha.slice(1)}`, `${PREFIJO_NOTA_DOCUMENTO}${sha} prima 123.45`]) {
    assert.deepEqual(origenDeMarca(n), { origen: "no-declarado", periodo: null }, n);
  }
  const r = rastroDeOrigen({ origen: "documento", origen_periodo: null });
  assert.ok(r.startsWith(ROTULO_ORIGEN_DOCUMENTO) && !r.includes(sha), r);
});

test("§ORIGEN UNA plantilla: la escribe la lectura de la ingesta (`marcaDeDato`) y la lee `origenDeMarca`", async () => {
  const { observacionDeSaldoDesdeEstado, origenDeMarca } = await import("./verificacion.mjs");
  const { resolverDato, marcaDeDato } = await import("./dato-resolucion.mjs");
  const r = observacionDeSaldoDesdeEstado({
    tarjetas: [{ etiqueta: "Oro", institucion: "bbva", saldo_centavos: 5000 }],
    institucion: "bbva", periodo: "2026-09",
    totales: { verificable: true, saldo_cierre: 5000 }, cuadre: { verificable: true, ok: true },
    lectura: "texto", hoy: "2026-09-20", cierreEs: "total",
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  const o = { ...r.observacion, id: 1, clave: "oro", capturado_en: "2026-09-20T10:00:00Z" };
  const marca = marcaDeDato({ entidad: "tarjeta", campo: "saldo", ...resolverDato({ observaciones: [o] }) });
  // El productor y el consumidor NO pueden escribir dos plantillas: indexar con una y consultar
  // con otra deja el renglón MUDO sin que nada falle (la lección de `claveDeHueco`, 0196).
  assert.deepEqual(origenDeMarca(marca.nota), { origen: "automatica", periodo: "2026-09" });
  // Y la plantilla vive UNA vez: el CLI de la ingesta no la escribe a mano.
  const fuente = readFileSync(join(RAIZ, "scripts", "lib", "verificacion.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.equal((fuente.match(/auto: estado de cuenta/g) || []).length, 1,
    "el prefijo de la nota automática se escribe en UN solo sitio");
});

test("§ORIGEN la frase vieja se conserva byte a byte y el silencio es el default", async () => {
  const { rastroDeOrigen, ROTULO_ORIGEN_AUTOMATICO } = await import("./huecos-estado.mjs");
  const base = { fuente: "estado-de-cuenta", verificado_en: "2026-07-15", caduca_dias: 35, dias_desde: 68 };
  const vieja = "fuente: estado-de-cuenta · marcado el 2026-07-15 · hace 68 día(s) · caduca a los 35";
  // SIN origen declarado la frase es EXACTAMENTE la de antes — seis superficies la tienen fijada.
  assert.equal(rastroDeMarca(base), vieja);
  assert.equal(rastroDeMarca({ ...base, origen: "no-declarado" }), vieja);
  assert.equal(rastroDeOrigen({ origen: "no-declarado" }), "");
  assert.equal(rastroDeOrigen({}), "");
  // CON origen declarado la vieja sigue siendo su PREFIJO: lo que se añade va DETRÁS de lo que ya
  // se lee (la decisión de las columnas 11/12 del 0197).
  const con = rastroDeMarca({ ...base, origen: "automatica", origen_periodo: "2026-07" });
  assert.ok(con.startsWith(`${vieja} · `), con);
  assert.ok(con.includes(ROTULO_ORIGEN_AUTOMATICO) && con.includes("2026-07"), con);
  // Sin período con forma se dice la categoría y NO se inventa un documento.
  const sinDoc = rastroDeOrigen({ origen: "automatica", origen_periodo: null });
  assert.ok(sinDoc.includes(ROTULO_ORIGEN_AUTOMATICO) && !/estado 20/.test(sinDoc), sinDoc);
});

test("CLI · §ORIGEN las SIETE superficies distinguen la marca de la ingesta de la del capitán", async () => {
  await conDir("huecos-origen-", async (dir) => {
    const { ruta, centinelas, centinelasNota } = await ledgerConMarcaAutomatica(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const campoDe = (etq, campo) => est.entidades
      .find((e) => e.entidad === "tarjeta" && e.etiqueta === etq)?.campos.find((c) => c.campo === campo);

    // (1) EL CONTRATO: los dos campos son gemelos salvo el ordinal, y ahora el ORIGEN los separa.
    const maq = campoDe("Maquina", "saldo"), cap = campoDe("Capitan", "saldo");
    assert.equal(maq.fuente, cap.fuente); assert.equal(maq.verificado_en, cap.verificado_en);
    assert.equal(maq.origen, "automatica"); assert.equal(maq.origen_periodo, "2026-07");
    assert.equal(cap.origen, "no-declarado"); assert.equal(cap.origen_periodo, null);
    const sinN = (c) => { const { n, ...r } = c; return JSON.stringify(r); };
    assert.notEqual(sinN(maq), sinN(cap), "el contrato los rendía BYTE A BYTE iguales");
    // Un campo SIN marca no declara origen: no se le inventa un «no-declarado» a quien no tiene marca.
    assert.equal(campoDe("Maquina", "tasa").origen, null);

    // (2) LA NOTA NO SALE. Ni la del capitán —prosa libre, con una cifra adentro— ni por el JSON.
    const crudo = correr(["listar", "--json"], ruta).out;
    for (const s of [...centinelas, ...centinelasNota]) assert.ok(!crudo.includes(s), `el JSON filtró «${s}»`);
    assert.ok(!/"nota"/.test(crudo), "la columna `nota` no es parte del contrato");

    // (3) LAS SIETE CARAS. `listar` · `listar --plan` · `ops/verificar.sh` · las dos pantallas.
    const listar = correr(["listar"], ruta).out;
    // Desde el recibo 0202 el origen NO pide su propia línea acá: viaja al FINAL de la frase de
    // la marca, que es donde `rastroDeMarca` lo compone para las otras seis superficies. La
    // redacción es la misma palabra por palabra; lo que cambió es que la terminal dejó de pedir
    // media frase por separado. El conteo de UNA sola aparición se conserva.
    assert.match(listar, /^ {6}saldo: fuente: estado-de-cuenta · marcado el .* · automática — la escribió la ingesta del estado 2026-07/m, listar);
    assert.equal((listar.match(/automática/g) || []).length, 1,
      "sólo la marca que lo DECLARA lo dice: el silencio es el default");

    const plan = correr(["listar", "--plan"], ruta).out;
    const secc = seccionDelPlan(plan);
    const bloques = bloquesDelTexto(secc);
    const hueco = (etq) => est.plan.huecos.find((h) => h.etiqueta === etq && h.campo === "saldo");
    const cara = (etq) => bloques.find((b) => Number(b[0].trim().split(/\s+/)[0]) === hueco(etq).n)
      .map((l) => l.replace(/^ *\d+ {2}/, "N  ").replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/, "verificar.sh N"))
      .join("\n");
    assert.notEqual(cara("Maquina"), cara("Capitan"), `el plan los rendía iguales:\n${cara("Maquina")}`);
    assert.match(cara("Maquina"), /automática — la escribió la ingesta del estado 2026-07/);

    const ops = (n) => spawnSync("sh", ["ops/verificar.sh", String(n)], {
      cwd: RAIZ, encoding: "utf8", input: "",
      env: { ...process.env, NODE_NO_WARNINGS: "1", FC_DB: ruta, FC_STORE: join(dir, "s.jsonl") },
    }).stdout || "";
    const caraOps = (etq) => ops(hueco(etq).n).replace(/^hueco \d+:/m, "hueco N:")
      .replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/g, "verificar.sh N");
    assert.notEqual(caraOps("Maquina"), caraOps("Capitan"),
      "la pantalla que ESCRIBE los rendía iguales, y su sección B atestigua");
    assert.match(caraOps("Maquina"), /automática — la escribió la ingesta del estado 2026-07/);
    for (const n of est.plan.huecos) for (const s of centinelasNota) {
      assert.ok(!ops(n.n).includes(s), `ops/verificar.sh filtró «${s}» en el hueco ${n.n}`);
    }

    // «Los Huecos» de la app (recibo 0319): la MISMA frase de origen, de la de la ingesta y de ninguna
    // otra, y sin la nota del capitán. (Los VALORES sí se dibujan en esa pantalla, a propósito: D2.)
    const html = await paginaDeLaApp(ruta);
    assert.equal((html.match(/automática/g) || []).length, 1, "lo dice de la de la ingesta y de ninguna otra");
    assert.match(html, /automática — la escribió la ingesta del estado 2026-07/);
    for (const s of centinelasNota) assert.ok(!html.includes(s), `«Los Huecos» filtró «${s}»`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §MARCA-LISTAR · LA PRIMERA SUPERFICIE ERA LA ÚLTIMA QUE NO DECÍA DE CUÁNDO ERA LA MARCA
//
// `⏰ vencido` significa literalmente «hubo marca y ya caducó» y `~ sólo declarado» «alguien lo
// dijo»: los dos AFIRMAN que existe una marca. El recibo 0182 cerró esa omisión en «Los
// Huecos», el 0183 en la pantalla hermana, el 0196 en `listar --plan` y el 0197 en
// `ops/verificar.sh` — y la lista que el capitán corre PRIMERO, `verificar listar`, dibujaba
// esos mismos glifos y se callaba la fuente y la fecha.
//
// MEDIDO el 2026-09-21 sobre DOS `tarjeta.saldo` marcados por la MISMA fuente con 630 días de
// diferencia (los dos `⏰ vencido`, etiquetas del mismo largo para que el padding no invente
// una diferencia):
//
//                                        ANTES            HOY
//   bloques con marca que dicen su FECHA  0 de 2           2 de 2
//   `marcado el` en la salida entera      0                2
//   caras de los gemelos                  1 de 2           2 de 2
//   bytes de `listar`                     3 991            4 194
//
// Y EL ORIGEN DEJA DE PEDIR MEDIA FRASE APARTE: `rastroDeMarca` ya lo compone al final desde el
// recibo 0198, así que esta lista pasa a llevar la frase ENTERA en vez de su calificativo solo.
// ─────────────────────────────────────────────────────────────────────────────

/** DOS `tarjeta.saldo` marcados por la MISMA fuente con 630 días de diferencia, más un `limite`
 *  en CERO marcado (para el orden marca → lo que hay guardado). Etiquetas del MISMO largo: con
 *  largos distintos el `padEnd(19)` del renglón inventa una diferencia que no es la que se mide. */
async function ledgerDeDosMarcas(dir) {
  const { openLedger, migrate, marcarVerificacion } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Alfa", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Beta", 1, 111111, 222222, "33.33", 7, 8, "banco-b", "s1");
  for (const [etq, fecha] of [["Alfa", "2024-12-31"], ["Beta", "2026-08-01"]]) {
    marcarVerificacion(db, { entidad: "tarjeta", etiqueta: etq, campo: "saldo", fuente: "estado-de-cuenta", verificado_en: fecha, nota: null });
  }
  // El `limite` en CERO, VERIFICADO: es el residuo del recibo 0200/0201 y el único campo donde
  // la frase de la marca y la de «lo que hay guardado» conviven en el mismo renglón.
  marcarVerificacion(db, { entidad: "tarjeta", etiqueta: "Alfa", campo: "limite", fuente: "estado-de-cuenta", verificado_en: "2026-09-20", nota: null });
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33"] };
}

test("§MARCA-LISTAR `marcaDeCampo` es la compuerta, y `marcaDeHueco` la COMPONE", async () => {
  const { marcaDeCampo, marcaDeHueco } = await import("./huecos-estado.mjs");
  const campo = {
    campo: "saldo", marcado: true, fuente: "estado-de-cuenta", verificado_en: "2026-08-01",
    caduca_dias: 35, dias_desde: 51, origen: "automatica", origen_periodo: "2026-07",
  };
  // (a) LA COMPUERTA: sin marca no se inventa una, y `marcado` tiene que ser EXACTAMENTE true.
  assert.equal(marcaDeCampo(null), null);
  assert.equal(marcaDeCampo({ campo: "saldo", marcado: false }), null);
  assert.equal(marcaDeCampo({ campo: "saldo", marcado: 1 }), null, "fail-closed: 1 no es true");
  // (b) LA PROYECCIÓN: exactamente las seis claves que `rastroDeMarca` lee, ni una más.
  assert.deepEqual(Object.keys(marcaDeCampo(campo)).sort(),
    ["caduca_dias", "dias_desde", "fuente", "origen", "origen_periodo", "verificado_en"]);
  // (c) UNA SOLA DEFINICIÓN: el join de arriba devuelve el MISMO objeto que la compuerta, así
  //     que la terminal y las pantallas no pueden discrepar sobre si un campo tiene marca.
  const entidades = [{ entidad: "tarjeta", etiqueta: "Alfa", campos: [campo] }];
  const h = { entidad: "tarjeta", etiqueta: "Alfa", campo: "saldo" };
  assert.deepEqual(marcaDeHueco(h, entidades), marcaDeCampo(campo));
  assert.equal(marcaDeHueco({ ...h, campo: "tasa" }, entidades), null);
  // (d) Y NO SE REDACTA NADA NUEVO: la frase por campo ES `rastroDeMarca` sobre esa proyección.
  const { rastroDeMarcaDeCampo } = await import("./huecos-estado.mjs");
  assert.equal(rastroDeMarcaDeCampo(campo), rastroDeMarca(marcaDeCampo(campo)));
  assert.equal(rastroDeMarcaDeCampo({ campo: "saldo", marcado: false }), "",
    "sin marca la terminal no dibuja nada: su glifo ya lo dice");
});

test("CLI · §MARCA-LISTAR dos marcas de edades opuestas dejan de tener la misma cara", async () => {
  await conDir("huecos-marca-listar-", async (dir) => {
    const { ruta, centinelas } = await ledgerDeDosMarcas(dir);
    const r = correr(["listar"], ruta);
    assert.equal(r.code, 0, r.err);
    // EL BLOQUE de una entidad = su renglón MÁS sus líneas indentadas (la lección del 0186: una
    // ventana de N líneas fijas se lleva el renglón del vecino y difiere por eso).
    const ls = r.out.split("\n");
    const bloque = (etq) => {
      const i = ls.findIndex((l) => l.includes(etq));
      assert.ok(i >= 0, `no salió el renglón de ${etq}`);
      let j = i + 1;
      while (j < ls.length && /^ {6}\S/.test(ls[j])) j += 1;
      return ls.slice(i, j).join("\n").replaceAll(etq, "ETQ");
    };
    const a = bloque("Alfa"); const b = bloque("Beta");
    // (1) EL PUNTO: los dos `saldo⏰` salían BYTE A BYTE iguales quitando la etiqueta.
    assert.notEqual(a, b, `seguían idénticos salvo la etiqueta:\n${a}`);
    assert.ok(a.includes("marcado el 2024-12-31") && b.includes("marcado el 2026-08-01"),
      "cada bloque dice la fecha de SU marca");
    // (2) LA REDACCIÓN ES LA MISMA que la de las pantallas y la del plan, sin rótulo porque acá
    //     `fuente:` no está tomada por nadie más (la colisión del 0183 no existe en esta lista).
    const { estadoDelModelo } = await import("./verificar-receptor.mjs");
    const m = estadoDelModelo(ruta);
    const saldos = m.todos.flatMap((e) => e.campos.map((c) => ({ etq: e.etiqueta, ...c })))
      .filter((c) => c.campo === "saldo");
    assert.equal(saldos.length, 2);
    for (const c of saldos) {
      const frase = rastroDeMarca(c);
      assert.ok(r.out.includes(`      saldo: ${frase}`), `la terminal no imprime: ${frase}`);
    }
    // (3) UN CAMPO SIN MARCA NO AFIRMA NINGUNA: `corte`/`pago` nunca se marcaron.
    for (const campo of ["corte", "pago", "cat"]) {
      assert.ok(!new RegExp(`^ {6}${campo}: fuente:`, "m").test(r.out),
        `${campo} nunca se marcó y la terminal le inventó una marca`);
    }
    // (4) EL ORDEN es el de las pantallas (marca → lo que hay guardado), medido en el TEXTO.
    const bloqueAlfa = a.split("\n");
    const iMarca = bloqueAlfa.findIndex((l) => /^ {6}limite: fuente:/.test(l));
    const iSinV = bloqueAlfa.findIndex((l) => /^ {6}limite: lo que hay guardado/.test(l));
    assert.ok(iMarca >= 0 && iSinV >= 0, `faltó una de las dos frases del limite:\n${a}`);
    assert.ok(iMarca < iSinV, "la marca va ANTES de lo que hay guardado, como en las pantallas");
    // (5) Y SIGUE SIN LEER UN SOLO VALOR: categorías, fuentes, fechas y conteos.
    for (const c of centinelas) {
      assert.ok(!new RegExp(`\\b${c.replace(".", "\\.")}\\b`).test(r.out), `la terminal filtró «${c}»`);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SIN-VALOR · «EL MODELO TODAVÍA NO LO TIENE» NO ES CIERTO DE TODOS LOS QUE LO DICEN
//
// El carril de TECLEAR lo decide `motivoSinValor`, que devuelve DOS categorías: `campo-vacio`
// —no hay nada guardado— y `limite-en-cero` —hay un número y NO sirve como línea de crédito—.
// Esa partición viajaba entera en el contrato del paso 1 (`sin_valor`, con los montos APAGADOS)
// y no la leía NI UNA superficie, mientras TRES literales afirmaban lo contrario de una de las
// dos: `C · TECLEANDO EL VALOR (el modelo todavía no lo tiene…)`, `falta el valor: escribilo` y
// `falta el valor: el modelo todavía no lo tiene y sólo vos lo sabés`.
//
// MEDIDO el 2026-09-21 con dos tarjetas idénticas salvo su `limite` (una en CERO, otra en NULL):
// los dos bloques del plan, los dos renglones de «Los Huecos» y los dos de la hermana salían
// BYTE A BYTE iguales quitando la etiqueta y el ordinal; `limite-en-cero` aparecía 0 veces en
// `listar`, 0 en el plan, 0 en los bytes de las dos pantallas — y 2 en el JSON del paso 1.
//
// Y EL LAZO, medido en vivo: si el capitán teclea el cero que ya está, `verificar marcar` lo
// rechaza `[limite-en-cero]` … «Tecleálo con `sh ops/verificar.sh <n> <valor>`» (exit 1), o sea
// le manda a hacer lo que acaba de hacer. La regla que rechaza es la MISMA que decide el carril.
// ─────────────────────────────────────────────────────────────────────────────

/** DOS tarjetas idénticas salvo su `limite`: una en CERO (hay número y no sirve) y otra en NULL
 *  (no hay nada). Con una sola no se distingue «lo dice» de «se lo dice a todos». */
async function ledgerConLimiteEnCero(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Cerocero", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Vaciavacia", 1, 222222, null, "44.44", 7, 8, "banco-b", "s1");
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33", "44.44"] };
}

test("§SIN-VALOR `rastroDeSinValor` habla sólo cuando HAY algo guardado", async () => {
  const { rastroDeSinValor, ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
  const { GLOSA_DE_SIN_VALOR } = await import("./verificacion.mjs");
  // (a) SILENCIO cuando hay valor (no es un hueco de este carril) y cuando no hay NADA guardado:
  //     `campo-vacio` es exactamente lo que la frase de al lado ya dice, así que repetirlo en
  //     cada renglón es el aviso que enseña a ignorar los avisos (la asimetría de `rastroDeOrigen`).
  assert.equal(rastroDeSinValor({}), "");
  assert.equal(rastroDeSinValor({ sin_valor: null }), "");
  assert.equal(rastroDeSinValor({ sin_valor: "campo-vacio" }), "");
  // (b) LA CATEGORÍA QUE CONTRADICE la frase de al lado: sale con rótulo, motivo y glosa.
  const f = rastroDeSinValor({ sin_valor: "limite-en-cero" });
  assert.ok(f.startsWith(`${ROTULO_SIN_VALOR} — LIMITE-EN-CERO`), f);
  assert.ok(f.includes(GLOSA_DE_SIN_VALOR["limite-en-cero"]), f);
  // (c) FAIL-CLOSED HACIA LO DICHO: una categoría futura sin glosa sale igual, con su kebab.
  //     La frase de al lado AFIRMA que no hay nada guardado; tragarse lo que no sabemos
  //     clasificar la dejaría afirmándolo. Es la decisión opuesta a `marcaDeHueco`, y el criterio
  //     es el mismo: allá el renglón no afirmaba nada.
  const g = rastroDeSinValor({ sin_valor: "algo-que-no-existe-todavia" });
  assert.ok(g.includes("ALGO-QUE-NO-EXISTE-TODAVIA"), g);
  // (d) NI UNA de sus salidas puede llevar un separador: viaja como columna 13 del TSV, y las
  //     DOCE de la izquierda son las que deciden la ESCRITURA.
  for (const m of [...Object.keys(GLOSA_DE_SIN_VALOR), "categoria-nueva"]) {
    assert.ok(!/[\t\r\n]/.test(rastroDeSinValor({ sin_valor: m })), m);
  }
});

test("§SIN-VALOR el SIGNIFICADO de cada categoría vive UNA sola vez, medido en el FUENTE", () => {
  // Comparar dos constantes de texto con `===` NO mide una sola definición: dos literales
  // idénticos son `===` (la lección del recibo 0191). Se cuenta en el FUENTE, sin comentarios.
  const sinComentarios = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  const fuentes = [
    "scripts/lib/verificacion.mjs", "scripts/lib/atestiguar.mjs",
    "scripts/lib/cierre-de-huecos.mjs", "scripts/lib/huecos-estado.mjs",
    "scripts/lib/huecos-lista.mjs", "scripts/lib/plan-verificacion.mjs",
    "scripts/lib/acciones/huecos.mjs", "scripts/lib/app-local/pantallas/huecos.mjs",
    "scripts/verificar.mjs",
  ];
  const frase = "un límite en cero no es una línea de crédito";
  const total = fuentes.reduce((n, p) => n + (sinComentarios(p).split(frase).length - 1), 0);
  assert.equal(total, 1, `la explicación está escrita ${total} veces; tiene que estar UNA`);
  // Y los tres consumidores la PIDEN en vez de escribirla.
  for (const p of ["scripts/lib/atestiguar.mjs", "scripts/lib/cierre-de-huecos.mjs", "scripts/lib/huecos-estado.mjs"]) {
    assert.match(sinComentarios(p), /GLOSA_DE_SIN_VALOR/, `${p} tiene que componerla`);
  }
});

test("CLI · §SIN-VALOR las CINCO superficies dicen qué hay guardado, y los gemelos dejan de ser iguales", async () => {
  await conDir("sinvalor-vivo-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const { rastroDeSinValor } = await import("./huecos-estado.mjs");
    const esperada = rastroDeSinValor({ sin_valor: "limite-en-cero" });

    // (1) EL CONTRATO ya lo sabía, y con los montos APAGADOS: es de donde salen las cinco caras.
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const limites = est.plan.huecos.filter((h) => h.campo === "limite");
    assert.equal(limites.length, 2, "el ledger tiene que tener los dos gemelos abiertos");
    assert.deepEqual(limites.map((h) => h.sin_valor).sort(), ["campo-vacio", "limite-en-cero"]);
    assert.ok(limites.every((h) => h.via === "teclear"), "los dos van al MISMO carril: por eso se confunden");

    // (2) LA TERMINAL — `listar` y `listar --plan`. Se recorta el `listar` de adelante: el plan
    //     lo imprime entero, y contar sobre el total mide al vecino (la trampa del 0196).
    const listar = correr(["listar"], ruta).out;
    const plan = correr(["listar", "--plan"], ruta).out;
    const soloPlan = plan.slice(plan.indexOf("\nplan: "));
    assert.equal((listar.match(/LIMITE-EN-CERO/g) || []).length, 1, "listar lo dice de UNO");
    assert.equal((soloPlan.match(/LIMITE-EN-CERO/g) || []).length, 1, "el plan lo dice de UNO");
    assert.ok(soloPlan.includes(esperada), "y con la MISMA frase, sin redactar una segunda");

    // (3) LOS DOS BLOQUES DEL PLAN DEJAN DE TENER LA MISMA CARA, quitando ordinal y etiqueta —
    //     que es lo que ya los distinguía por accidente.
    const bloque = (etq) => {
      const ls = soloPlan.split("\n");
      const i = ls.findIndex((l) => l.includes(`${etq} · limite`));
      assert.ok(i >= 0, `no encontré el bloque de ${etq}`);
      const out = [ls[i]];
      for (let k = i + 1; k < ls.length && /^ {7}\S/.test(ls[k]); k++) out.push(ls[k]);
      return out.join("\n").replace(/^\s*\d+\s+/, "").replaceAll(etq, "ETQ")
        .replace(/verificar\.sh \d+/g, "verificar.sh N");
    };
    assert.notEqual(bloque("Cerocero"), bloque("Vaciavacia"),
      "dos huecos con distinto `sin_valor` no pueden dibujar la misma cara");

    // (4) `ops/verificar.sh` — LA QUE ESCRIBE. Se resuelve el número desde el plan, por identidad.
    const nDe = (etq) => est.plan.huecos.find((h) => h.etiqueta === etq && h.campo === "limite").n;
    const opsCero = correrOps(nDe("Cerocero"), ruta);
    const opsVacia = correrOps(nDe("Vaciavacia"), ruta);
    assert.ok(opsCero.includes(esperada), `el guion tiene que imprimirlo:\n${opsCero}`);
    assert.ok(!opsVacia.includes("LIMITE-EN-CERO"), "y callarlo donde no hay nada guardado");
    assert.notEqual(caraOps(opsCero, "Cerocero"), caraOps(opsVacia, "Vaciavacia"));
    // VA ARRIBA de la pregunta que pide el valor: dicho después llega cuando ya se tecleó.
    const iFrase = opsCero.indexOf(esperada);
    const iPreg = opsCero.indexOf("valor de limite");
    assert.ok(iFrase >= 0 && iPreg >= 0 && iFrase < iPreg, "el hecho va ANTES de la pregunta");

    // (5) LA PANTALLA de la app (recibo 0319): lo dice de UNO, en el TEXTO y con la MISMA frase.
    const html = await paginaDeLaApp(ruta);
    assert.equal((html.match(/LIMITE-EN-CERO/g) || []).length, 1, "«Los Huecos» lo dice de UNO");
    assert.ok(html.replace(/<style[\s\S]*?<\/style>/g, "").includes(esperada), "en el texto, no en un color");

    // (6) NI LA TERMINAL NI EL GUION RINDEN UN VALOR: la promesa de `verificar.mjs` no se movió.
    for (const s of centinelas) {
      for (const [n, t] of [["listar", listar], ["plan", plan], ["ops", opsCero]]) {
        assert.ok(!t.includes(s), `${n} filtró «${s}»`);
      }
    }
  });
});

test("CLI · §SIN-VALOR el LAZO existe: teclear el cero que ya está vuelve a rechazarse", async () => {
  await conDir("sinvalor-lazo-", async (dir) => {
    const { ruta } = await ledgerConLimiteEnCero(dir);
    // Es lo que vuelve NO-cosmética la omisión: la MISMA regla que manda el hueco al carril de
    // teclear es la que rechaza la escritura, y hasta el recibo 0199 ninguna lista la decía.
    const r = correr(["marcar", "--entidad", "tarjeta", "--etiqueta", "Cerocero",
      "--campo", "limite", "--fuente", "estado-de-cuenta"], ruta);
    assert.equal(r.code, 1, "marcar un límite en cero tiene que RECHAZARSE");
    assert.match(r.out + r.err, /limite-en-cero/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SIN-VALOR-2B · UN `✓ VERIFICADO` SELLADO SOBRE «EL HUECO SIN LLENAR»
//
// El recibo 0200 cerró la CUARTA puerta (`set-* --fuente`) que producía el estado
// `verificado` + `sin_valor` no nulo, y dejó DECLARADO que **un ledger que ya tiene una marca
// de ésas no se limpia solo**: la fila sigue dibujándose `✓ verificado` hasta que alguien la
// toque. Ese hueco declarado nombraba la zona 2b de las dos pantallas como «residuo histórico».
//
// La zona 2 no puede cubrirlo POR CONSTRUCCIÓN —dibuja `plan.huecos`, y un campo verificado no
// es un hueco—, así que la zona 2b es el ÚNICO sitio donde ese campo aparece en una pantalla.
//
// MEDIDO el 2026-09-21 sobre dos tarjetas GEMELAS con el `limite` marcado por la MISMA fuente y
// el MISMO día, una en CERO y otra con una línea de verdad:
//
//                                       ANTES            HOY
//   claves de `camposVerificados`       12               13 (`sin_valor`)
//   «Los Huecos»                        0 / 22 613 B     1 / 22 757 B
//   la pantalla hermana                 0 / 16 711 B     1 / 16 860 B
//   caras de los gemelos en la zona 2b  1 de 2           2 de 2
//   `verificar listar`                  1                1  (no se movió)
//
// La clave se caía en la DERIVACIÓN, no en el contrato: el objeto del paso 1 se contradice a sí
// mismo en dos claves adyacentes (`estado:"verificado"` junto a `presente:false`) y ninguna de
// las dos zonas 2b lo recibía. Es la lección del recibo 0198 (contar claves desde el lector) con
// el borde una capa más arriba.
// ─────────────────────────────────────────────────────────────────────────────

/** EL RESIDUO HISTÓRICO, tal cual queda en un ledger sellado antes del recibo 0200: dos tarjetas
 *  GEMELAS con el `limite` VERIFICADO por la misma fuente y el mismo día, y la única diferencia
 *  es que una lo tiene en CERO. Con una sola no se distingue «lo dice» de «se lo dice a todos». */
async function ledgerConVerificadoSinValor(dir) {
  const { openLedger, migrate, marcarVerificacion } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Cerocero", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Buenabuena", 1, 222222, 999900, "44.44", 7, 8, "banco-b", "s1");
  for (const etq of ["Cerocero", "Buenabuena"]) {
    marcarVerificacion(db, { entidad: "tarjeta", etiqueta: etq, campo: "limite", fuente: "estado-de-cuenta", verificado_en: "2026-09-20", nota: null });
  }
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "999900", "9999.00", "33.33", "44.44"] };
}

/** El contrato, los verificados y la pantalla de la app, sobre el MISMO ledger. */
async function pantallasDe(ruta) {
  const { estadoDelModelo } = await import("./verificar-receptor.mjs");
  const { camposVerificados } = await import("./cierre-de-huecos.mjs");
  const m = estadoDelModelo(ruta);
  return { m, est: estadoEstructurado(m), verificados: camposVerificados(m.todos), app: await paginaDeLaApp(ruta) };
}

/** Las caras de lo ya verificado (los `<li>` del `<details>` plegado de la app), sin la etiqueta. */
function carasDeVerificados(html, campo) {
  const z = html.slice(html.indexOf("ya verificado(s)"));
  return [...z.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => x[1])
    .filter((s) => s.includes(campo))
    .map((s) => s.replace(/Cerocero|Buenabuena/g, "ETQ"));
}

test("§SIN-VALOR-2B `camposVerificados` lleva `sin_valor`: la clave se caía en la DERIVACIÓN", async () => {
  await conDir("sinvalor2b-clave-", async (dir) => {
    const { ruta } = await ledgerConVerificadoSinValor(dir);
    const { est, verificados } = await pantallasDe(ruta);
    // (a) EL CONTRATO SE CONTRADICE A SÍ MISMO EN DOS CLAVES ADYACENTES, y eso es el defecto.
    const enContrato = est.entidades.flatMap((e) => (e.campos ?? []).map((c) => ({ etiqueta: e.etiqueta, ...c })))
      .filter((c) => c.campo === "limite");
    const cero = enContrato.find((c) => c.etiqueta === "Cerocero");
    assert.equal(cero.estado, "verificado");
    assert.equal(cero.presente, false, "«verificado» y «no hay valor» en el mismo objeto");
    assert.equal(cero.sin_valor, "limite-en-cero");
    // (b) LA ZONA 2 NO PUEDE CUBRIRLO: un campo verificado no es un hueco, así que la 2b es el
    //     único sitio de una pantalla donde esa fila aparece.
    assert.equal(est.plan.huecos.filter((h) => h.campo === "limite").length, 0);
    // (c) Y LA CLAVE LLEGA, con la MISMA categoría que el contrato.
    const vs = verificados.filter((v) => v.campo === "limite");
    assert.equal(vs.length, 2);
    assert.deepEqual(vs.map((v) => v.sin_valor).sort(), ["limite-en-cero", null]);
  });
});

test("CLI · §SIN-VALOR-2B las DOS zonas 2b lo dicen, y los gemelos dejan de tener la misma cara", async () => {
  await conDir("sinvalor2b-vivo-", async (dir) => {
    const { ruta, centinelas } = await ledgerConVerificadoSinValor(dir);
    const { rastroDeSinValor } = await import("./huecos-estado.mjs");
    const esperada = rastroDeSinValor({ sin_valor: "limite-en-cero" });
    const { app } = await pantallasDe(ruta);

    for (const [nombre, html] of [["Los Huecos", app]]) {
      // (1) LO DICE, y de UNO solo: el gemelo sano sigue callado (la asimetría de `campo-vacio`).
      assert.equal((html.match(/LIMITE-EN-CERO/g) || []).length, 1, `${nombre} tiene que decirlo de UNO`);
      // (2) CON LA MISMA FRASE de la terminal y del plan: no se redacta una segunda.
      assert.ok(html.includes(esperada), `${nombre} tiene que usar la MISMA redacción`);
      // (3) EN EL TEXTO, no en un color: se le quita el `<style>` y tiene que seguir ahí.
      assert.ok(html.replace(/<style[\s\S]*?<\/style>/g, "").includes(esperada), nombre);
      // (4) LAS DOS CARAS DEJAN DE SER LA MISMA, quitando la etiqueta —que es lo único que las
      //     distinguía—. Es la aserción que se pone roja si la frase se dibuja en las dos o en
      //     ninguna.
      const caras = carasDeVerificados(html, "Límite");  // la app lo NOMBRA (recibo 0319)
      assert.equal(caras.length, 2, `${nombre}: la zona 2b tiene que traer los dos gemelos`);
      assert.notEqual(caras[0], caras[1], `${nombre}: dos campos con distinto \`sin_valor\` no pueden dibujar la misma cara`);
      // (5) EL ORDEN, en el TEXTO y sin CSS: marca → contador → lo que hay guardado, el MISMO de
      //     `verificar listar`. El calificativo que contradice la pastilla se lee AL FINAL.
      const cara = caras.find((c) => c.includes("LIMITE-EN-CERO"));
      assert.ok(cara.indexOf("marcado el") < cara.indexOf("LIMITE-EN-CERO"), `${nombre}: la marca va primero`);
      // (6) NO ESTRENA NINGUNA PUERTA DE ESCRITURA: no es un hueco, no hay nada que cerrar acá.
      assert.ok(!/name=/.test(cara), `${nombre}: la zona 2b no puede tener un control`);
      // (7) Y SIGUE SIN RENDIR UN VALOR: lo que se agregó es una CATEGORÍA.
      //     ⚠ DOS LISTAS DE CENTINELAS, y es por ALCANCE, no por laxitud (la lección del recibo
      //     0198): «Los Huecos» enmascara por default y no puede llevar NINGUNO, mientras la
      //     pantalla hermana dibuja los valores de sus huecos A PROPÓSITO (es la razón de ser del
      //     recibo 0112). Lo que ahí no puede aparecer es el valor del campo que este bloque
      //     toca — el `limite`—, que no es un hueco y por lo tanto nadie tiene que verlo.
      const suyos = centinelas.filter((s) => /^9999/.test(s));
      for (const s of suyos) assert.ok(!html.includes(s), `${nombre} filtró «${s}»`);
    }

    // (8) LA TERMINAL YA LO DECÍA Y NO SE MOVIÓ — es la asimetría que lo encontró: cuando dos
    //     superficies del mismo motor cubren conjuntos distintos, la que cubre menos es la
    //     sospechosa. Acá `verificar listar` lo imprime aunque el campo salga `✓`.
    const listar = correr(["listar"], ruta).out;
    assert.equal((listar.match(/LIMITE-EN-CERO/g) || []).length, 1, "la terminal lo dice de UNO");
    assert.ok(listar.includes(esperada), "y con la MISMA frase");
    assert.match(listar, /limite✓/, "el campo sigue saliendo VERIFICADO: el sello no se toca");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SOSTEN-PLAN — LA LISTA DONDE SE ELIGE NO DECÍA PARA QUÉ SIRVE NINGÚN CAMPO (recibo 0203)
//
// `CAMPOS` es la única prosa del repo que contesta «¿por qué me estás pidiendo esto?»: cada
// entrada es la CONSECUENCIA de que el campo sea falso. Las DOS pantallas la ponen en el renglón
// de cada hueco (recibo 0191) y el contrato del paso 1 la publica en `porque`. `verificar listar`
// la imprime ENTERA al final… y `--plan` sale por `process.exit(0)` ANTES de ese catálogo.
//
// MEDIDO el 2026-09-21 sobre una tarjeta con sus seis campos: frases de `CAMPOS` presentes en la
// sección del plan **0 de 24**, en `listar` a secas **24 de 24**. O sea que la lista ACCIONABLE
// —la que el propio `listar` señala con «para verlos con su comando corto y su fuente honesta»—
// era ESTRICTAMENTE MENOS INFORMATIVA que la que manda a usarla, en el único hecho que contesta
// por qué vale la pena cerrar ese hueco y no otro. Y ahí es donde se ELIGE el número (0195), con
// la sección B ATESTIGUANDO: una marca sobre el valor guardado, con la fuente que él eligió.
// ─────────────────────────────────────────────────────────────────────────────

/** La sección del plan, recortada — `listar --plan` imprime el `listar` entero antes, y ahí ya
 *  vive el catálogo de `CAMPOS`: medir sobre la salida completa daría un verde por el vecino. */
const soloElPlan = (salida) => salida.slice(salida.indexOf("\nplan: "));

test("CLI · §SOSTEN-PLAN EL PUNTO — cada bloque dice para qué sirve SU campo", async () => {
  await conDir("sosten-plan-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = soloElPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    assert.equal(bloques.length, est.plan.huecos.length, "un bloque por hueco");
    assert.ok(est.plan.huecos.length >= 10, `el fixture tiene que rendir huecos de sobra: ${est.plan.huecos.length}`);

    // (a) TODOS. No «alguno»: la omisión que se cierra era total, así que el numerador es N de N.
    for (const h of est.plan.huecos) {
      const b = bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);
      assert.ok(b, `el plan tiene que dibujar el bloque de ${h.entidad}.${h.campo}`);
      const frase = CAMPOS[h.entidad][h.campo];
      assert.ok(frase, `${h.entidad}.${h.campo} tiene que declarar su sostén en CAMPOS`);
      assert.ok(b.includes(`       ${frase}`),
        `el bloque de ${h.entidad}.${h.campo} no dice para qué sirve:\n${b.join("\n")}`);
      // Y es EL MISMO hecho que el contrato publica: una redacción, no dos.
      assert.equal(h.porque, frase, `el contrato y el plan tienen que decir lo mismo de ${h.campo}`);
    }

    // (b) `tarjeta.cat` es el ÚNICO campo del repo con `vistasDeSlot` vacío A PROPÓSITO
    //     (SPEC-finanzas§CAT-3), así que es justo el que una superficie organizada por tablero
    //     deja sin una palabra de su propósito. Tiene que estar, y con su frase entera.
    const cat = est.plan.huecos.find((h) => h.entidad === "tarjeta" && h.campo === "cat");
    assert.ok(cat, "el fixture tiene que rendir el hueco del CAT");
    assert.ok(plan.includes(CAMPOS.tarjeta.cat), "el CAT, que ningún tablero necesita, dice para qué sirve");

    // (c) UNA redacción: la frase del plan es, byte a byte, la que la terminal imprime en su
    //     catálogo. Dos prosas del mismo hecho se separan, y la que se queda atrás miente.
    const listar = correr(["listar"], ruta).out;
    for (const h of est.plan.huecos) assert.ok(listar.includes(CAMPOS[h.entidad][h.campo]));

    // (d) Y no rinde ni un valor: el sostén es un LITERAL del código, no una lectura de la fila.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
  });
});

test("CLI · §SOSTEN-PLAN el sostén va al FINAL del bloque y ANTES de lo que decide la escritura", async () => {
  await conDir("sosten-orden-", async (dir) => {
    const { ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
    const { ruta } = await ledgerConLimiteEnCero(dir);
    const plan = soloElPlan(correr(["listar", "--plan"], ruta).out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloqueDe = (ent, etq, campo) => {
      const h = est.plan.huecos.find((x) => x.entidad === ent && x.etiqueta === etq && x.campo === campo);
      assert.ok(h, `el fixture tiene que rendir ${ent}.${etq}.${campo}`);
      return bloquesDelTexto(plan).find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);
    };
    // El `limite` en CERO es el único hueco del fixture que dibuja las DOS frases: la de «lo que
    // hay guardado» (0199) y la del sostén. El orden es el de las dos pantallas.
    const b = bloqueDe("tarjeta", "Cerocero", "limite");
    const iSin = b.findIndex((l) => l.includes(ROTULO_SIN_VALOR));
    const iPor = b.findIndex((l) => l.trim() === CAMPOS.tarjeta.limite);
    assert.ok(iSin >= 0, `el fixture tiene que dibujar «lo que hay guardado»:\n${b.join("\n")}`);
    assert.ok(iPor === iSin + 1, `el sostén va PEGADO abajo de lo que hay guardado: ${iSin} · ${iPor}`);
    // Y las dos líneas que deciden la ESCRITURA quedan DESPUÉS: dicho después de elegir la
    // fuente y de leer el comando, el propósito llega cuando la decisión ya se tomó.
    const iCmd = b.findIndex((l) => l.includes("ops/verificar.sh"));
    assert.ok(iCmd > iPor, `el comando va después del sostén: ${iPor} · ${iCmd}`);
    for (const l of b.slice(iPor + 1)) {
      assert.ok(!l.includes("marca actual") && !l.includes("cuenta regresiva"),
        `los rastros de estado van ARRIBA del sostén: ${l}`);
    }
  });
});

test("CLI · §SOSTEN-OPS la pantalla que ESCRIBE lo declara, ARRIBA de toda pregunta", async () => {
  await conDir("sosten-ops-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    let vistos = 0;
    for (const h of est.plan.huecos) {
      const s = correrOps(h.n, ruta);
      const frase = CAMPOS[h.entidad][h.campo];
      assert.ok(s.includes(`  ${frase}`),
        `el guion no dice para qué sirve ${h.entidad}.${h.campo}:\n${s}`);
      // ARRIBA DE LA PREGUNTA: dicho después llega cuando la decisión ya se tomó. Toda pregunta
      // de este guion abre con `¿`, así que se mide contra la PRIMERA que aparezca.
      const iPregunta = s.indexOf("¿");
      if (iPregunta >= 0) assert.ok(s.indexOf(frase) < iPregunta, `el sostén llega tarde:\n${s}`);
      for (const c of centinelas) assert.ok(!s.includes(c), `fuga de '${c}' en el hueco #${h.n}`);
      vistos += 1;
    }
    assert.ok(vistos >= 10, `el barrido tiene que cubrir todos los huecos: ${vistos}`);
  });
});

test("§SOSTEN-PLAN una sola definición: ni el plan ni el CLI reescriben una frase de CAMPOS", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  // `plan-verificacion.mjs` NO puede importar `huecos-estado.mjs` (el ciclo va al revés), así que
  // la frase le llega YA redactada por `rastrosDeHuecos`. El defecto que esto caza es la copia.
  const planMjs = leer("scripts/lib/plan-verificacion.mjs");
  const cli = leer("scripts/verificar.mjs");
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(!planMjs.includes(frase), `el plan copió el sostén de ${ent}.${c}`);
      assert.ok(!cli.includes(frase), `el CLI copió el sostén de ${ent}.${c}`);
    }
  }
  // Y `sostenDeCampo` sigue teniendo UNA definición, acá.
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function sostenDeCampo\(/g) || []).length, 1);
  assert.match(est, /const porque = sostenDeCampo\(h\);/, "`rastrosDeHuecos` la PIDE, no la escribe");
  // TODA entrada de `CAMPOS` tiene frase: por eso la columna 14 nunca sale '-' para un hueco real
  // (`slotsVerificables` enumera justamente las claves de `CAMPOS`).
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(typeof frase === "string" && frase.trim().length > 0, `${ent}.${c} sin sostén`);
      assert.ok(!/[\t\r\n]/.test(frase), `el sostén de ${ent}.${c} rompería el TSV`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// §ACOMPANANTE-PLAN — LA LISTA DONDE SE ELIGE NO DECÍA CUÁNTO CUESTA CERRAR EL HUECO,
// Y EL CARRIL POR EL QUE ESE CAMPO SE CIERRA TAMPOCO (recibo 0204)
//
// `ACOMPANANTE_DE_CAMPO` declara los campos que NO SE PUEDEN ESCRIBIR SOLOS (hoy `tarjeta.cat`,
// SPEC-finanzas§CAT). Ese hecho lo publica el contrato del paso 1 (`acompanante`), lo ANUNCIA el
// renglón de «Los Huecos», lo PREGUNTA la pantalla hermana, y lo pide `ops/verificar.sh` en su
// carril de TECLEAR — que para `cat` es INALCANZABLE, porque `viaDeSlot` devuelve `señalar` para
// todo campo señalable antes de mirar `presente`.
//
// MEDIDO el 2026-09-21 sobre una tarjeta con sus seis campos: bloques del plan que nombran su
// acompañante **0 de 1**, con el bloque del `cat` saliendo byte a byte igual al de `tasa` quitando
// el ordinal, el nombre del campo y su sostén; y `sh ops/verificar.sh <n>` sobre ese hueco
// imprimiendo su campo, su sostén y su vía y entregando el proceso a `senalar-ocr.sh` sin nombrar
// el supuesto — que `señalar.mjs` recién pregunta DESPUÉS del OCR y de elegir el candidato.
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con UNA tarjeta: rinde el hueco del `cat` (el único con acompañante) y cinco que
 *  se escriben solos, que es lo que hace comparable la CARA de los dos. */
async function ledgerConCat(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Tarjeta", 1, 111111, 222222, "33.33", 7, 8, "banco-a", "s1");
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33"] };
}

test("§ACOMPANANTE `rastroDeAcompanante` nombra el CAMPO, no la bandera, y calla si se escribe solo", async () => {
  const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
  const { ACOMPANANTE_DE_CAMPO } = await import("./plan-verificacion.mjs");
  // (a) SILENCIO fail-closed: un campo que se escribe solo no estrena un «éste sí».
  assert.equal(rastroDeAcompanante({ entidad: "tarjeta", campo: "tasa" }), "");
  assert.equal(rastroDeAcompanante({ entidad: "no-existe", campo: "cat" }), "");
  assert.equal(rastroDeAcompanante(), "");
  // (b) TODA entrada de la tabla sale nombrada, con el CAMPO y jamás con la BANDERA: el repo es
  //     explícito en que `dia_pago` se escribe `--dia-pago` y que no son el mismo token.
  let vistas = 0;
  for (const [entidad, campos] of Object.entries(ACOMPANANTE_DE_CAMPO)) {
    for (const [campo, comp] of Object.entries(campos)) {
      const f = rastroDeAcompanante({ entidad, campo });
      assert.ok(f.startsWith(`${ROTULO_ACOMPANANTE} — `), `${entidad}.${campo}: ${f}`);
      assert.ok(f.includes(comp.campo), `${entidad}.${campo} no nombra su acompañante: ${f}`);
      if (comp.bandera !== comp.campo) {
        assert.ok(!f.includes(comp.bandera), `${entidad}.${campo} nombró la BANDERA en vez del campo: ${f}`);
      }
      // (c) Y NO HACE LA PREGUNTA: ésa mide 62 columnas y va donde se escribe, no donde se elige.
      assert.ok(!f.includes(comp.pregunta), `la pregunta entera no entra en el renglón: ${f}`);
      // (d) Ni un separador: viaja como columna 15 del TSV, y las catorce de la izquierda deciden.
      assert.ok(!/[\t\r\n]/.test(f), `una frase con separador rompería el TSV: ${JSON.stringify(f)}`);
      assert.ok(f.length <= 48, `el renglón del plan lleva 7 de sangría: ${f.length} + 7`);
      vistas += 1;
    }
  }
  assert.ok(vistas >= 1, "la tabla tiene que declarar al menos un acompañante, o esto no midió nada");
});

test("CLI · §ACOMPANANTE-PLAN EL PUNTO — el bloque del CAT deja de tener la cara de uno que se escribe solo", async () => {
  await conDir("acomp-plan-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta, centinelas } = await ledgerConCat(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = soloElPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    const bloqueDe = (h) => bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);

    // (a) N de N: todo hueco que el CONTRATO declara con acompañante lo NOMBRA en su bloque.
    const conComp = est.plan.huecos.filter((h) => h.acompanante);
    assert.ok(conComp.length >= 1, "el fixture tiene que rendir el hueco del CAT");
    for (const h of conComp) {
      const b = bloqueDe(h);
      assert.ok(b, `el plan tiene que dibujar el bloque de ${h.entidad}.${h.campo}`);
      assert.ok(b.some((l) => l.trim() === rastroDeAcompanante(h)),
        `el bloque de ${h.entidad}.${h.campo} no dice que arrastra otro campo:\n${b.join("\n")}`);
      // Y es EL MISMO hecho que el contrato publica: una declaración, no dos.
      assert.ok(b.join("\n").includes(h.acompanante.campo));
    }
    // (b) Y los que se escriben SOLOS no estrenan la línea: el silencio es fail-closed.
    for (const h of est.plan.huecos.filter((x) => !x.acompanante)) {
      assert.ok(!bloqueDe(h).some((l) => l.includes(ROTULO_ACOMPANANTE)),
        `${h.entidad}.${h.campo} se escribe solo y el plan dice que no`);
    }
    // (c) LA CARA. Quitando el ordinal, el nombre del campo y su sostén —lo que ya los distingue
    //     por otro motivo—, el bloque del CAT y el de `tasa` salían IDÉNTICOS: el único campo que
    //     necesita DOS hechos dibujaba la misma cara que uno que necesita uno.
    const cara = (h) => bloqueDe(h)
      .filter((l) => l.trim() !== h.porque)
      .map((l) => l.replace(/^ {2} *\d+ {2}/, "  N  ").replaceAll(h.campo, "<CAMPO>").replace(/verificar\.sh \d+/, "verificar.sh N"))
      .join("\n");
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    const tasa = est.plan.huecos.find((h) => h.campo === "tasa");
    assert.ok(cat && tasa, "el fixture necesita los dos señalables para que la cara sea comparable");
    assert.notEqual(cara(cat), cara(tasa),
      `el hueco que arrastra un segundo dato no puede salir igual que uno que no:\n${cara(cat)}`);

    // (d) Y no rinde ni un valor: el acompañante es un LITERAL de la tabla, no una lectura de fila.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
  });
});

test("CLI · §ACOMPANANTE-PLAN va ÚLTIMA de las factuales y ANTES de lo que decide la escritura", async () => {
  await conDir("acomp-orden-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta } = await ledgerConCat(dir);
    const plan = soloElPlan(correr(["listar", "--plan"], ruta).out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    const b = bloquesDelTexto(plan).find((x) => Number(x[0].trim().split(/\s+/)[0]) === cat.n);
    const iPor = b.findIndex((l) => l.trim() === cat.porque);
    const iComp = b.findIndex((l) => l.includes(ROTULO_ACOMPANANTE));
    const iCmd = b.findIndex((l) => l.includes("ops/verificar.sh"));
    assert.ok(iPor >= 0 && iComp >= 0 && iCmd >= 0, `el bloque tiene que tener las tres:\n${b.join("\n")}`);
    // El mismo orden que «Los Huecos»: el aviso va entre la cabecera del hueco y el formulario.
    assert.ok(iComp === iPor + 1, `el acompañante va PEGADO abajo del sostén: ${iPor} · ${iComp}`);
    assert.ok(iCmd > iComp, `el comando va después: ${iComp} · ${iCmd}`);
    // Y la línea entra en la terminal del capitán con su sangría de 7.
    for (const l of b) assert.ok(l.length <= 56 || !l.includes(ROTULO_ACOMPANANTE), `${l.length}: ${l}`);
  });
});

test("CLI · §ACOMPANANTE-OPS el guion lo dice en el carril que SÍ corre para ese campo", async () => {
  await conDir("acomp-ops-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta, centinelas } = await ledgerConCat(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    assert.equal(cat.via, "señalar",
      "si el CAT dejara de ser señalable, este test mide otra cosa: `viaDeSlot` decide el carril");
    const s = correrOps(cat.n, ruta);
    // (a) LA FRASE, la MISMA que el plan, y ARRIBA de la línea que entrega el proceso: dicha
    //     después llega cuando el capitán ya está mirando el OCR.
    const frase = rastroDeAcompanante(cat);
    assert.ok(s.includes(`  ${frase}`), `el guion no dice que el CAT arrastra su supuesto:\n${s}`);
    const iComp = s.indexOf(frase);
    const iVia = s.indexOf("se cierra SEÑALANDO");
    assert.ok(iVia > iComp, `el aviso va ANTES de entregar el proceso: ${iComp} · ${iVia}`);
    // (b) Y los que se escriben solos no lo llevan: el '-' es la ausencia, no un renglón.
    for (const h of est.plan.huecos.filter((x) => !x.acompanante)) {
      assert.ok(!correrOps(h.n, ruta).includes(ROTULO_ACOMPANANTE),
        `${h.entidad}.${h.campo} se escribe solo y el guion dice que no`);
    }
    // (c) Ni un valor del modelo en ninguna de las salidas.
    for (const c of centinelas) assert.ok(!s.includes(c), `el guion filtró ${c}`);
  });
});

test("§ACOMPANANTE una sola definición: ni el plan ni el CLI ni el shell deciden por el nombre `cat`", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*|#)/.test(l)).join("\n");
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function rastroDeAcompanante\(/g) || []).length, 1);
  assert.match(est, /const acompanante = rastroDeAcompanante\(h\);/, "`rastrosDeHuecos` la PIDE");
  // El plan la RECIBE ya redactada (no puede importar `huecos-estado.mjs`: el ciclo va al revés).
  const planMjs = leer("scripts/lib/plan-verificacion.mjs");
  assert.match(planMjs, /r\.acompanante/, "el renglón del plan consume el rastro");
  assert.ok(!planMjs.includes("no se escribe solo"), "el plan no escribe el rótulo: lo recibe");
  // Y NADIE decide por el nombre del campo: la tabla es la autoridad, en los tres idiomas.
  const sh = leer("ops/verificar.sh");
  assert.ok(!/=\s*"?cat"?\b/.test(sh), "un `if [ \"$CAMPO\" = cat ]` sería la regla escrita en shell");
  assert.ok(!sh.includes("no se escribe solo"), "el guion no redacta el aviso: lo imprime");
  const cli = leer("scripts/verificar.mjs");
  assert.ok(!cli.includes("no se escribe solo"), "el CLI tampoco lo redacta");
  assert.match(cli, /rastro\.acompanante \|\| "-"/, "la columna 15 sale del rastro compartido");
});
