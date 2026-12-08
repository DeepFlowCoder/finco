// Tests del PAGO MÍNIMO como campo del modelo (D3 de SPEC-tablero§14, PR 2b del plan de pagos y
// deuda; migración 0032). La promesa que se falsea: el mínimo entra al modelo por las MISMAS
// puertas que los demás campos de una tarjeta —con su validador, su fuente única, su caducidad y
// su lugar en el plan de huecos—, el formulario de nómina lo EXCLUYE con motivo, y la ficha de
// «Pagos y deuda» deja de rendirlo `sin-dato` cuando el modelo lo tiene.
// Material 100% SINTÉTICO: importes inventados, bases en `mkdtemp`. Ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { CAMPOS, CADUCA_DIAS, ENTIDADES_VERIFICABLES, estadoDeEntidad, indexar, motivoSinValor } from "./verificacion.mjs";
import { FUENTES_POR_CAMPO, planDeHuecos, esSenalable } from "./plan-verificacion.mjs";
import { LECTURA_POR_CAMPO, admiteTeclear } from "./campos-senalables.mjs";
import { CAMPOS_PERFIL, SEMANTICA_CAMPO } from "./perfiles.mjs";
import { banderaDeCampo, campoDeBandera } from "./perfil-laboral.mjs";
import { validarSlotFill, validarTarjeta } from "./onboarding-mantenimiento.mjs";
import { cruceDeCampos, EXCLUIDOS } from "./formulario-nomina.mjs";
import { CAMPOS_FUERA_DE_GUIA } from "./onboarding-proyeccion.mjs";
import { openLedger, leerTarjetas, leerVerificaciones } from "./ledger.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const HOY = "2026-10-06";
const ENV = { ...process.env, NODE_NO_WARNINGS: "1" };
const mant = (...args) => execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), ...args],
  { encoding: "utf8", cwd: RAIZ, stdio: "pipe", env: ENV });

/** Una base sintética de descarte; `fn` recibe sus rutas y se borra al final pase lo que pase. */
function conBase(prefijo, fn) {
  const dir = mkdtempSync(join(tmpdir(), `${prefijo}-`));
  try { return fn({ dir, db: join(dir, "ledger.sqlite"), store: join(dir, "store.jsonl") }); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

// ── la declaración: un campo verificable más de la tarjeta ─────────────────────────────────

test("el mínimo es VERIFICABLE, caduca a los 35 días y admite estado o app bancaria", () => {
  assert.ok(CAMPOS.tarjeta.pago_minimo, "CAMPOS.tarjeta.pago_minimo tiene que existir");
  assert.match(CAMPOS.tarjeta.pago_minimo, /paso de mínimos/);
  assert.equal(CADUCA_DIAS["tarjeta.pago_minimo"], 35, "es de UN corte: caduca como el saldo");
  // Se elige entre el estado y la app bancaria. `declarado` no está:
  // el mínimo de memoria es el de otro mes con cara del de hoy.
  assert.deepEqual(FUENTES_POR_CAMPO.tarjeta.pago_minimo, ["estado-de-cuenta", "portal"]);
});

test("se lee del estado: es SEÑALABLE, un IMPORTE de tarjeta, y el perfil aprende a leerlo", () => {
  assert.deepEqual(LECTURA_POR_CAMPO.pago_minimo && {
    tipo: LECTURA_POR_CAMPO.pago_minimo.tipo, entidad: LECTURA_POR_CAMPO.pago_minimo.entidad, flag: LECTURA_POR_CAMPO.pago_minimo.flag,
  }, { tipo: "IMPORTE", entidad: "tarjeta", flag: "--pago-minimo" });
  assert.equal(esSenalable("tarjeta", "pago_minimo"), true, "el plan lo deriva de campos-senalables, no de una lista a mano");
  assert.ok(CAMPOS_PERFIL.includes("pago_minimo"));
  assert.equal(SEMANTICA_CAMPO.pago_minimo, "variable", "el mínimo de este corte no es el del siguiente");
});

test("el CAMPO no es la BANDERA: `pago_minimo` se teclea `--pago-minimo`, y la vuelta también", () => {
  // Sin la entrada en BANDERA_DE_CAMPO, `set-tarjeta --pago-minimo X` escribía el slot
  // `.pago-minimo`, que no es ningún campo: el valor se perdía en silencio (la lección de 0143).
  assert.equal(banderaDeCampo("pago_minimo"), "pago-minimo");
  assert.equal(campoDeBandera("pago-minimo"), "pago_minimo");
});

// ── el validador: un importe ≥ 0 ───────────────────────────────────────────────────────────

test("validador: CERO es un hecho y se acepta; un negativo o un placeholder se RECHAZAN nombrados", () => {
  const slot = "tarjeta[Sint].pago_minimo";
  for (const v of ["0", "461", "461.00", "1,234.56"]) assert.equal(validarSlotFill(slot, v).ok, true, `debería aceptar ${v}`);
  for (const v of ["-1", "-461.00", "LA_QUE_VISTE", "n/d"]) {
    const r = validarSlotFill(slot, v);
    assert.equal(r.ok, false, `debería rechazar ${v}`);
    assert.deepEqual(r.errores, ["valor-invalido-para-pago_minimo"]);
  }
});

test("validarTarjeta: el mínimo es OPCIONAL (ausente ≠ cero), y si está es un entero de centavos ≥ 0", () => {
  const base = { saldo_centavos: 100000, limite_centavos: 500000 };
  assert.equal(validarTarjeta(base).ok, true, "una tarjeta sin mínimo declarado sigue siendo válida");
  assert.equal(validarTarjeta({ ...base, pago_minimo_centavos: 0 }).ok, true);
  assert.equal(validarTarjeta({ ...base, pago_minimo_centavos: 4610 }).ok, true);
  for (const m of [-1, 12.5, "4610"]) {
    assert.deepEqual(validarTarjeta({ ...base, pago_minimo_centavos: m }).errores, ["pago-minimo-invalido"], `mínimo=${JSON.stringify(m)}`);
  }
});

test("un mínimo en CERO tiene valor que atestiguar: no es el hueco sin llenar (a diferencia del límite)", () => {
  assert.equal(motivoSinValor("tarjeta", "pago_minimo", { pago_minimo_centavos: 0 }), null);
  assert.equal(motivoSinValor("tarjeta", "pago_minimo", { pago_minimo_centavos: null }), "campo-vacio");
});

// ── el formulario de nómina lo EXCLUYE, y el cruce sigue cerrando ──────────────────────────

test("cruce del formulario: preguntados ∪ excluidos sigue siendo la tarjeta ENTERA, con el mínimo EXCLUIDO con motivo", () => {
  const c = cruceDeCampos().tarjeta;
  assert.deepEqual(c.faltantes, [], `campos de tarjeta sin pregunta ni motivo: ${c.faltantes.join(", ")}`);
  assert.deepEqual(c.sobrantes, []);
  assert.ok(c.excluidos.includes("pago_minimo"), "el mínimo se EXCLUYE: el formulario escribe `declarado`");
  assert.equal(c.preguntados.includes("pago_minimo"), false, "y no se pregunta");
  assert.match(EXCLUIDOS.tarjeta.pago_minimo, /estado de cuenta/);
  // La entrevista tampoco: mismo motivo, misma granularidad de campo que el CAT.
  assert.ok(CAMPOS_FUERA_DE_GUIA.has("tarjeta.pago_minimo"));
});

// ── el plan de huecos pide elegir su fuente bancaria ──────────────────────────────────────

test("plan de huecos: una tarjeta sin mínimo lo lista y pide elegir la fuente", () => {
  const filas = { tarjeta: [{ etiqueta: "Sint", saldo_centavos: 100000, limite_centavos: 500000, tasa: "40", corte: 5, pago: 25, pago_minimo_centavos: null }] };
  const idx = indexar([]);
  const plan = planDeHuecos(ENTIDADES_VERIFICABLES.flatMap((e) => estadoDeEntidad(e, filas[e] || [], idx, HOY)));
  const h = plan.huecos.find((x) => x.entidad === "tarjeta" && x.campo === "pago_minimo");
  assert.ok(h, "el mínimo tiene que aparecer en el plan");
  assert.deepEqual(h.fuentes, ["estado-de-cuenta", "portal"]);
  assert.equal(h.elegir, true, "la fuente bancaria se elige");
  assert.equal(h.subcomando, "set-tarjeta");
  assert.equal(h.via, "señalar", "es señalable: se cierra apuntándolo en el estado");
});

test("plan de huecos por el CLI: `listar --plan` y `plan-item` lo nombran con su fuente y su bandera", () => {
  conBase("pmin-plan", ({ db, store }) => {
    mant("set-tarjeta", "--etiqueta", "Sint", "--institucion", "banco-inventado", "--saldo", "1000", "--db", db, "--store", store);
    const plan = execFileSync(process.execPath, [join(RAIZ, "scripts", "verificar.mjs"), "listar", "--plan", "--db", db],
      { encoding: "utf8", cwd: RAIZ, env: ENV });
    const lineas = plan.split("\n");
    const k = lineas.findIndex((l) => /^\s+\d+\s+Sint · pago_minimo\b/.test(l));
    assert.ok(k >= 0, "`listar --plan` tiene que nombrar el hueco del mínimo en su renglón numerado");
    const n = lineas[k].match(/^\s+(\d+)/)[1];
    // Cae en la sección de SEÑALAR (la fuente es el documento: no hay línea `fuente:` que elegir),
    // con su comando corto y el sostén del campo debajo.
    const seccion = lineas.slice(0, k).reverse().find((l) => /^[A-C] · /.test(l));
    assert.match(seccion, /^A · /, `el mínimo va en la sección de señalar, no en «${seccion}»`);
    const bloque = lineas.slice(k, k + 5).join("\n");
    assert.match(bloque, /sostiene el paso de mínimos/);
    assert.match(bloque, new RegExp(`sh ops/verificar\\.sh ${n}$`, "m"));
    const item = execFileSync(process.execPath, [join(RAIZ, "scripts", "verificar.mjs"), "plan-item", "--n", n, "--db", db],
      { encoding: "utf8", cwd: RAIZ, env: ENV }).trim().split("\t");
    assert.deepEqual([item[1], item[3], item[4], item[5], item[7]],
      ["tarjeta", "pago_minimo", "estado-de-cuenta,portal", "set-tarjeta", "pago-minimo"]);
  });
});

// ── set-tarjeta --pago-minimo: round-trip por el ledger, con su marca ──────────────────────

test("E2E: `set-tarjeta --pago-minimo` entra en centavos, vuelve del ledger y queda VERIFICADO por el estado", () => {
  conBase("pmin-e2e", ({ db, store }) => {
    mant("set-tarjeta", "--etiqueta", "Sint", "--institucion", "banco-inventado", "--saldo", "1000",
      "--pago-minimo", "461.25", "--fuente", "estado-de-cuenta", "--db", db, "--store", store);
    const l = openLedger(db);
    const t = leerTarjetas(l).find((x) => x.etiqueta === "Sint");
    assert.equal(t.pago_minimo_centavos, 46125, "el mínimo viaja en CENTAVOS enteros, como el saldo");
    const v = leerVerificaciones(l).find((x) => x.entidad === "tarjeta" && x.campo === "pago_minimo");
    assert.equal(v?.fuente, "estado-de-cuenta");
    const e = estadoDeEntidad("tarjeta", leerTarjetas(l), indexar(leerVerificaciones(l)), v.verificado_en);
    assert.equal(e[0].campos.find((c) => c.campo === "pago_minimo").verificado, true);
    // Re-proyectar por OTRO campo no borra el mínimo: viaja por el INSERT de la proyección.
    mant("set-tarjeta", "--etiqueta", "Sint", "--tasa", "40", "--db", db, "--store", store);
    assert.equal(leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "Sint").pago_minimo_centavos, 46125);
  });
});

test("E2E: el CLI RECHAZA un mínimo negativo nombrándolo, y no escribe nada", () => {
  conBase("pmin-rojo", ({ db, store }) => {
    mant("set-tarjeta", "--etiqueta", "Sint", "--institucion", "banco-inventado", "--saldo", "1000", "--db", db, "--store", store);
    const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"),
      "set-tarjeta", "--etiqueta", "Sint", "--pago-minimo", "-5", "--db", db, "--store", store],
    { encoding: "utf8", cwd: RAIZ, env: ENV });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /valor-invalido-para-pago_minimo/);
    assert.match(r.stderr, /No lleva signo/, "el rechazo nombra la salida");
    assert.equal(r.stderr.includes("-5"), false, "leak-safe: el rechazo no repite el valor");
    assert.equal(leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "Sint").pago_minimo_centavos, null);
  });
});

// ── el lector degrada por ÉPOCA: una base pre-0032 conserva su institución y su CAT ─────────

test("leerTarjetas sobre una base PRE-0032 no explota y no tira la institución ni el CAT", () => {
  conBase("pmin-vieja", ({ db }) => {
    const raw = new DatabaseSync(db);
    raw.exec(`CREATE TABLE tarjeta (id INTEGER PRIMARY KEY, etiqueta TEXT, participante_id INTEGER, saldo_centavos INTEGER,
      limite_centavos INTEGER, tasa TEXT, corte INTEGER, pago INTEGER, msi TEXT, institucion TEXT, cat TEXT, cat_supuesto TEXT, sesion_id TEXT)`);
    raw.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, institucion, cat, cat_supuesto) VALUES (?,?,?,?,?)")
      .run("Sint", 100, "banco-inventado", "45.6", "sin IVA");
    raw.close();
    const t = leerTarjetas(openLedger(db))[0];
    assert.equal(t.institucion, "banco-inventado", "degradar de un salto a la forma más vieja tiraba la institución");
    assert.equal(t.cat, "45.6");
    assert.equal(t.pago_minimo_centavos, null, "sin columna, el mínimo es NULL — no declarado, jamás cero");
  });
});

// ── pagos-disco / pagos-modelo: la ficha lo LEE ────────────────────────────────────────────

const INS = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
const minimoDe = (ins, etq) => construirModeloPagos(ins, { hoy: ins._hoy }).fichas.find((f) => f.etiqueta === etq).tres_numeros.minimo;
const copia = (o) => JSON.parse(JSON.stringify(o));

test("la ficha: sin mínimo en el modelo es `sin-dato` (`minimo-no-declarado`), jamás estimado", () => {
  const ins = copia(INS);
  for (const t of ins.tarjetas) t.pago_minimo_centavos = null;
  const m = construirModeloPagos(ins, { hoy: ins._hoy });
  assert.equal(validarModeloPagos(m).ok, true);
  for (const f of m.fichas) assert.deepEqual([f.tres_numeros.minimo.centavos, f.tres_numeros.minimo.motivo], [null, "minimo-no-declarado"]);
});

test("la ficha: con mínimo y SIN marca es `declarado`; con la marca del estado vigente es `medido` — el juez de `tarjeta.saldo`", () => {
  const etq = INS.tarjetas[0].etiqueta;
  const sin = copia(INS);
  sin.verificaciones = sin.verificaciones.filter((v) => !(v.entidad === "tarjeta" && v.campo === "pago_minimo"));
  const a = minimoDe(sin, etq);
  assert.deepEqual([a.centavos, a.estado], [INS.tarjetas[0].pago_minimo_centavos, "declarado"]);

  const con = copia(sin);
  con.verificaciones.push({ entidad: "tarjeta", etiqueta: etq, campo: "pago_minimo", fuente: "estado-de-cuenta", verificado_en: "2026-09-20" });
  const b = minimoDe(con, etq);
  assert.deepEqual([b.centavos, b.estado, b.fuente], [INS.tarjetas[0].pago_minimo_centavos, "medido", "modelo"]);
  assert.equal(validarModeloPagos(construirModeloPagos(con, { hoy: con._hoy })).ok, true);

  // Una marca de hace más de 35 días ya no es la de este corte: vuelve a `declarado`.
  const vieja = copia(sin);
  vieja.verificaciones.push({ entidad: "tarjeta", etiqueta: etq, campo: "pago_minimo", fuente: "estado-de-cuenta", verificado_en: "2026-08-01" });
  assert.equal(minimoDe(vieja, etq).estado, "declarado");
});

test("pagos-disco lee la columna: el mínimo viaja del ledger a los insumos", () => {
  // Por SINTAXIS: `insumosDePagos` arma cada tarjeta campo por campo, y un campo que no se
  // copie ahí llega `undefined` al constructor — que lo rinde `minimo-no-declarado` sin error.
  const src = readFileSync(join(HERE, "pagos-disco.mjs"), "utf8");
  assert.match(src, /pago_minimo_centavos:\s*t\.pago_minimo_centavos/);
});

// ── la vía de TECLEAR: sólo para el pago mínimo (decisión de firstmate sobre el PR 2b) ──────

test("la vía de teclear de un campo SEÑALABLE existe SÓLO para `tarjeta.pago_minimo` — ni el CAT ni ningún otro", () => {
  const conTeclear = Object.entries(LECTURA_POR_CAMPO).filter(([, cfg]) => cfg.tecleable === true).map(([c]) => c);
  assert.deepEqual(conTeclear, ["pago_minimo"], "no se generaliza: un campo nuevo que la quiera es su propia decisión");
  for (const campo of Object.keys(LECTURA_POR_CAMPO)) {
    const entidad = LECTURA_POR_CAMPO[campo].entidad;
    assert.equal(admiteTeclear(entidad, campo), campo === "pago_minimo", `${entidad}.${campo}`);
  }
  // Fail-closed: la entidad tiene que coincidir, y lo que no está en la tabla no lo admite.
  assert.equal(admiteTeclear("cuenta", "pago_minimo"), false);
  assert.equal(admiteTeclear("tarjeta", "saldo"), false);
});

test("`ops/verificar.sh` no escribe la regla: lee la columna 16 y no nombra el campo", () => {
  const guion = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8");
  const codigo = guion.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(codigo, /TECLEABLE=\$\(campo 16\)/);
  assert.equal(/pago_minimo|pago-minimo/.test(codigo), false, "un `if` sobre el nombre del campo sería la regla escrita dos veces");
});

/** Un ledger sintético con UNA tarjeta, y el número de plan de su campo `campo`. */
function conTarjeta(fn) {
  return conBase("pmin-ops", ({ db, store }) => {
    mant("set-tarjeta", "--etiqueta", "Sint", "--institucion", "banco-inventado", "--saldo", "1000", "--db", db, "--store", store);
    const plan = execFileSync(process.execPath, [join(RAIZ, "scripts", "verificar.mjs"), "listar", "--plan", "--db", db],
      { encoding: "utf8", cwd: RAIZ, env: ENV });
    const numero = (campo) => plan.split("\n").map((l) => l.match(new RegExp(`^\\s+(\\d+)\\s+Sint · ${campo}\\b`))).find(Boolean)?.[1];
    const ops = (args, entrada) => spawnSync("sh", ["ops/verificar.sh", ...args],
      { encoding: "utf8", cwd: RAIZ, input: entrada, env: { ...ENV, FC_DB: db, FC_STORE: store } });
    return fn({ db, numero, ops });
  });
}

test("E2E: `ops/verificar.sh <n>` ESCRIBE el mínimo por stdin y con su fuente elegida", () => {
  conTarjeta(({ db, numero, ops }) => {
    const n = numero("pago_minimo");
    assert.ok(n);
    // t = teclear · el valor · 1 = estado de cuenta · s = confirmar.
    const r = ops([n], "t\n461.25\n1\ns\n");
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /¿señalar \[s\] o teclear \[t\]\?/);
    assert.match(r.stdout, /¿de dónde salió el valor\? \(ninguna es el default\)/);
    const l = openLedger(db);
    assert.equal(leerTarjetas(l).find((x) => x.etiqueta === "Sint").pago_minimo_centavos, 46125);
    const v = leerVerificaciones(l).find((x) => x.entidad === "tarjeta" && x.campo === "pago_minimo");
    assert.equal(v?.fuente, "estado-de-cuenta", "queda verificado por el estado del que se leyó");
  });
});

test("E2E: el importe en la LÍNEA se niega, sin respuesta no hay default, y un negativo no se escribe", () => {
  conTarjeta(({ db, numero, ops }) => {
    const n = numero("pago_minimo");
    const leer = () => leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "Sint").pago_minimo_centavos;
    const enLinea = ops([n, "461.25"], "");
    assert.equal(enLinea.status, 2);
    assert.match(enLinea.stderr, /no va en la línea/);
    const sinElegir = ops([n], "\n");
    assert.equal(sinElegir.status, 2, "Enter no elige: ni señalar ni teclear por default");
    const negativo = ops([n], "t\n-5\n1\n");
    assert.equal(negativo.status, 2);
    assert.match(negativo.stderr, /no lleva signo/);
    assert.equal(leer(), null, "ninguna de las tres escribió");
  });
});

test("E2E: otro campo señalable (la tasa) NO ofrece teclear — sigue directo a señalar", () => {
  conTarjeta(({ numero, ops }) => {
    const r = ops([numero("tasa")], "");
    // Sin `data/estados_cuenta` de prueba, `senalar-ocr.sh` se niega: lo que se mide es que la
    // pregunta de teclear NUNCA apareció antes de entregar el proceso a señalar.
    assert.equal(/teclear \[t\]/.test(r.stdout), false);
    assert.match(r.stdout, /se cierra SEÑALANDO/);
  });
});
