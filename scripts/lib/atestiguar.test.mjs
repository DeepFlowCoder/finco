// Tests de ATESTIGUAR — declarar de dónde salió un valor que ya es correcto, sin re-teclearlo.
//
// Las tres propiedades que este carril tiene que sostener, y que acá se FALSEAN:
//
//  (1) SE PUEDE ATESTIGUAR SIN RETECLEAR. El valor guardado no se toca: se escribe sólo la
//      marca. Se mide en disco, comparando la columna del valor antes y después.
//  (2) LA FUENTE SIGUE SIENDO OBLIGATORIA Y SIN DEFAULT. Confirmar en pantalla pesa lo mismo
//      que teclear; atestiguar es un atajo para no tocar el valor, no para saltarse la
//      procedencia.
//  (3) UN VALOR MOSTRADO NO SE FILTRA. El texto que el capitán ve en su terminal no puede
//      llegar a un log, a un archivo ni a un mensaje de estado. El falsador corre el CLI
//      DENTRO DE UNA PSEUDO-TERMINAL con stdout y stderr redirigidos a archivos: el valor
//      tiene que aparecer en la transcripción de la pantalla y NO en los archivos.
//
// Y el guard nuevo visto negarse EN DISCO: `verificar marcar` sobre un campo vacío no escribe
// una fila de verificación. Certificar la nada es peor que no certificar, porque después nadie
// vuelve a mirar ese campo.
//
// FIXTURES INVENTADAS. Ni un dato del capitán: ledgers vacíos en un tmpdir que se borran, y un
// monto sintético (`$1234.56`) que existe sólo para poder afirmar que NO aparece donde no debe.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, mkdirSync, symlinkSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { esCentavos, textoDeValor, planAtestiguar, ARREGLO_SIN_ATESTIGUAR } from "./atestiguar.mjs";
import { escribirEnPantalla, DESTINO } from "./pantalla.mjs";
import { CAMPOS, FUENTES, FUENTES_QUE_VERIFICAN, motivoSinValor, hayValor, columnaDeCampo } from "./verificacion.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-09-06";
const ENV = { ...process.env, NODE_NO_WARNINGS: "1" };

// El monto sintético y su texto. Existe para que el test pueda afirmar dónde NO aparece.
const CENTAVOS = 123456;
const TEXTO = "$1234.56";

// ─────────────────────────────────────────────────────────────────────────────
// (0) LA REGLA DE "¿HAY ALGO QUE ATESTIGUAR?" — una sola, para las tres puertas
// ─────────────────────────────────────────────────────────────────────────────

test("motivoSinValor nombra la rotura y NO devuelve el valor", () => {
  assert.equal(motivoSinValor("gasto_fijo", "monto", { monto_centavos: CENTAVOS }), null);
  assert.equal(motivoSinValor("gasto_fijo", "monto", { monto_centavos: null }), "campo-vacio");
  assert.equal(motivoSinValor("gasto_fijo", "monto", {}), "campo-vacio");
  assert.equal(motivoSinValor("evento", "deadline", { deadline: "   " }), "campo-vacio");
  // Cero NO es una línea de crédito: es el hueco sin llenar. Un `!= null` lo dejaría pasar.
  assert.equal(motivoSinValor("tarjeta", "limite", { limite_centavos: 0 }), "limite-en-cero");
  assert.equal(motivoSinValor("tarjeta", "limite", { limite_centavos: 1 }), null);
  // Y cero SÍ es un valor legítimo donde el cero significa algo (una tasa de MSI).
  assert.equal(motivoSinValor("tarjeta", "tasa", { tasa: "0" }), null);
  assert.equal(hayValor("gasto_fijo", "monto", { monto_centavos: CENTAVOS }), true);
});

test("el mapa campo→columna cubre TODOS los campos verificables", () => {
  // El defecto que evita: `marcar-lote` llevaba su propia copia de este mapa. Un campo nuevo
  // cubierto de un lado y mudo del otro hace `f[undefined] === undefined` ⇒ el guard grita
  // "campo-vacio" sobre datos buenos, o calla sobre los malos. Una tabla, una regla.
  const COLUMNAS_ESPERADAS = {
    "tarjeta.saldo": "saldo_centavos", "tarjeta.limite": "limite_centavos",
    "prestamo.monto": "monto_centavos", "cuenta.saldo": "saldo_centavos",
    "gasto_fijo.monto": "monto_centavos", "ingreso.bruto": "bruto_centavos",
  };
  for (const [entidad, campos] of Object.entries(CAMPOS)) {
    for (const campo of Object.keys(campos)) {
      const col = columnaDeCampo(entidad, campo);
      assert.ok(typeof col === "string" && col.length > 0, `${entidad}.${campo} sin columna`);
      // Una fila con esa columna poblada tiene que dar "hay valor". Si el mapa apuntara a una
      // columna que no existe, esto sería `undefined` ⇒ campo-vacio, y el test cae.
      assert.equal(motivoSinValor(entidad, campo, { [col]: "1" }), null, `${entidad}.${campo}`);
    }
  }
  for (const [par, col] of Object.entries(COLUMNAS_ESPERADAS)) {
    const [e, c] = par.split(".");
    assert.equal(columnaDeCampo(e, c), col, par);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// (1) EL TEXTO DE PANTALLA — lo único que convierte un valor guardado en algo legible
// ─────────────────────────────────────────────────────────────────────────────

test("esCentavos sale del NOMBRE DE LA COLUMNA, no de una lista aparte", () => {
  assert.equal(esCentavos("gasto_fijo", "monto"), true);
  assert.equal(esCentavos("tarjeta", "saldo"), true);
  assert.equal(esCentavos("tarjeta", "tasa"), false);
  assert.equal(esCentavos("evento", "deadline"), false);
  // La propiedad de verdad: para TODO campo verificable, la respuesta coincide con el sufijo
  // de su columna. Una lista a mano se olvidaría de uno y ese se mostraría ×100 — el capitán
  // confirmaría un número que no es el que está guardado.
  for (const [entidad, campos] of Object.entries(CAMPOS)) {
    for (const campo of Object.keys(campos)) {
      assert.equal(esCentavos(entidad, campo), columnaDeCampo(entidad, campo).endsWith("_centavos"));
    }
  }
});

test("textoDeValor muestra el número guardado, y se niega donde no hay nada que mostrar", () => {
  assert.deepEqual(textoDeValor("gasto_fijo", "monto", { monto_centavos: CENTAVOS }), { ok: true, texto: TEXTO });
  assert.deepEqual(textoDeValor("tarjeta", "saldo", { saldo_centavos: -500 }), { ok: true, texto: "-$5.00" });
  // Los no-centavos salen TAL CUAL: pintarle un `%` a una tasa que quizá se guardó como
  // fracción sería pedirle al capitán que confirme una lectura nuestra, no su dato.
  assert.deepEqual(textoDeValor("tarjeta", "tasa", { tasa: "36.9" }), { ok: true, texto: "36.9" });
  assert.deepEqual(textoDeValor("evento", "deadline", { deadline: "2026-12-01" }), { ok: true, texto: "2026-12-01" });
  assert.deepEqual(textoDeValor("gasto_fijo", "monto", { monto_centavos: null }), { ok: false, motivo: "campo-vacio" });
  assert.deepEqual(textoDeValor("tarjeta", "limite", { limite_centavos: 0 }), { ok: false, motivo: "limite-en-cero" });
  // Un centavo no-entero no es un centavo: redondearlo escondería la rotura detrás de un
  // número que se ve bien, y el capitán confirmaría un dato corrupto.
  assert.deepEqual(textoDeValor("gasto_fijo", "monto", { monto_centavos: 1.5 }), { ok: false, motivo: "centavos-no-entero" });
});

test("cada motivo de rechazo tiene su ARREGLO escrito", () => {
  // Una compuerta que no dice por dónde se sale se termina esquivando.
  for (const m of ["campo-vacio", "limite-en-cero", "centavos-no-entero", "fuente-ausente",
                   "fuente-invalida", "confirmacion-ausente", "entidad-inexistente"]) {
    assert.ok(ARREGLO_SIN_ATESTIGUAR[m], `sin arreglo escrito: ${m}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// (2) LA DECISIÓN — confirmar es declarar: la fuente sigue siendo obligatoria
// ─────────────────────────────────────────────────────────────────────────────

const base = {
  entidad: "gasto_fijo", etiqueta: "Sintetico", campo: "monto",
  fila: { monto_centavos: CENTAVOS }, confirmado: true, fecha: HOY,
};

test("atestiguar con fuente y confirmación escribe SÓLO la marca", () => {
  const r = planAtestiguar({ ...base, fuente: "contrato" });
  assert.equal(r.ok, true);
  assert.equal(r.verifica, true);
  assert.deepEqual(r.marca, {
    entidad: "gasto_fijo", etiqueta: "Sintetico", campo: "monto",
    fuente: "contrato", verificado_en: HOY,
  });
  // Lo que NO está en la salida es el punto: no hay valor que escribir, porque el valor no
  // se toca. Un campo de valor acá sería la puerta de retecleo abierta desde adentro.
  assert.ok(!("valor" in r.marca), "la marca no puede llevar un valor");
  assert.ok(!JSON.stringify(r).includes(String(CENTAVOS)), "el valor no puede viajar en la decisión");
});

test("SIN FUENTE se niega: confirmar en pantalla pesa lo mismo que teclear", () => {
  for (const fuente of [undefined, null, "", "   "]) {
    const r = planAtestiguar({ ...base, fuente });
    assert.equal(r.ok, false, `fuente ${JSON.stringify(fuente)} pasó`);
    assert.equal(r.motivo, "fuente-ausente");
  }
  assert.equal(planAtestiguar({ ...base, fuente: "el-contrato-ese" }).motivo, "fuente-invalida");
});

test("NO HAY FUENTE POR DEFAULT: ninguna combinación válida sale sin haberla elegido", () => {
  // El control positivo del guard anterior. Si `planAtestiguar` rellenara una fuente cuando
  // falta —cualquiera, aun la más débil—, este test la vería aparecer.
  const r = planAtestiguar({ ...base });
  assert.equal(r.ok, false);
  assert.ok(!("marca" in r), "sin fuente no puede haber marca");
  for (const f of FUENTES) {
    assert.equal(planAtestiguar({ ...base, fuente: f }).ok, true, f);
  }
});

test("`declarado` atestigua pero NO verifica, y la salida lo dice", () => {
  // Se registra (alguien ya lo pensó) y no cuenta como verificado. Anunciarlo como verificado
  // sería el mismo lavado de procedencia que el plan hacía al sugerir la fuente fuerte.
  const r = planAtestiguar({ ...base, fuente: "declarado" });
  assert.equal(r.ok, true);
  assert.equal(r.verifica, false);
  assert.equal(FUENTES_QUE_VERIFICAN.has("declarado"), false);
});

test("SIN CONFIRMACIÓN EXPLÍCITA se niega: el default es NO", () => {
  for (const c of [undefined, false, null, "s", "si", 1]) {
    const r = planAtestiguar({ ...base, fuente: "contrato", confirmado: c });
    assert.equal(r.ok, false, `confirmado=${JSON.stringify(c)} pasó`);
    assert.equal(r.motivo, "confirmacion-ausente");
  }
});

test("sin valor que atestiguar se niega con el motivo NOMBRADO", () => {
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", fila: { monto_centavos: null } }).motivo, "campo-vacio");
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", fila: {} }).motivo, "campo-vacio");
  assert.equal(planAtestiguar({
    entidad: "tarjeta", etiqueta: "T", campo: "limite", fila: { limite_centavos: 0 },
    fuente: "estado-de-cuenta", confirmado: true, fecha: HOY,
  }).motivo, "limite-en-cero");
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", entidad: "inventada" }).motivo, "campo-invalido");
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", campo: "inventado" }).motivo, "campo-invalido");
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", etiqueta: "  " }).motivo, "etiqueta-ausente");
  assert.equal(planAtestiguar({ ...base, fuente: "contrato", fecha: "ayer" }).motivo, "fecha-invalida");
});

// ─────────────────────────────────────────────────────────────────────────────
// (3) EL CLI — el valor en la pantalla y en NINGÚN otro lado
// ─────────────────────────────────────────────────────────────────────────────

/** Ledger sintético en tmp: un gasto fijo CON monto y otro SIN. Cero datos del capitán. */
async function ledgerSintetico(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)")
    .run("Con Monto", CENTAVOS, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)")
    .run("Sin Monto", null, "s1");
  return { ruta, db };
}

/** El número de plan del hueco de una etiqueta. Sale del plan, no de una cuenta a mano. */
function numeroDelHueco(ruta, etiqueta) {
  const plan = execFileSync(process.execPath, ["scripts/verificar.mjs", "listar", "--plan", "--db", ruta],
    { cwd: RAIZ, encoding: "utf8", env: ENV });
  for (const n of [...plan.matchAll(/sh ops\/verificar\.sh (\d+)/g)].map((m) => m[1])) {
    const f = execFileSync(process.execPath, ["scripts/verificar.mjs", "plan-item", "--n", n, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV }).trimEnd().split("\t");
    if (f[2] === etiqueta) return { n, via: f[0] };
  }
  return null;
}

test("CLI · el hueco CON valor se resuelve como `atestiguar`; el que no lo tiene, como `teclear`", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atest-via-"));
  try {
    const { ruta } = await ledgerSintetico(dir);
    assert.equal(numeroDelHueco(ruta, "Con Monto").via, "atestiguar");
    assert.equal(numeroDelHueco(ruta, "Sin Monto").via, "teclear");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI · SIN TERMINAL, mostrar-valor se niega y el valor NO cae a stdout ni a stderr", async () => {
  // `detached: true` abre una SESIÓN NUEVA ⇒ el proceso no tiene terminal de control ⇒
  // `/dev/tty` no se puede abrir. Es el caso de un cron, de un `ssh -T`, de un pipeline. Un
  // fallback a stdout acá dejaría el monto en el primer archivo de log que alguien mire.
  const dir = mkdtempSync(join(tmpdir(), "atest-sintty-"));
  try {
    const { ruta } = await ledgerSintetico(dir);
    const { n } = numeroDelHueco(ruta, "Con Monto");
    const r = spawnSync(process.execPath, ["scripts/verificar.mjs", "mostrar-valor", "--n", n, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV, detached: true });
    assert.equal(r.status, 3);
    assert.match(r.stderr, /\[sin-terminal\]/);
    for (const chorro of [r.stdout, r.stderr]) {
      assert.ok(!chorro.includes(TEXTO), `el texto del valor salió por un chorro capturable:\n${chorro}`);
      assert.ok(!chorro.includes(String(CENTAVOS)), `los centavos salieron por un chorro capturable:\n${chorro}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** Corre `fn` con stdout y stderr INTERCEPTADOS. Es la simulación de lo que un `> archivo`,
 *  un `| tee`, un log o un mensaje de estado capturan: si el valor pasa por ahí, se ve acá. */
function conChorrosInterceptados(fn) {
  const capturado = { stdout: "", stderr: "" };
  const orig = [process.stdout.write, process.stderr.write];
  process.stdout.write = (c) => { capturado.stdout += String(c); return true; };
  process.stderr.write = (c) => { capturado.stderr += String(c); return true; };
  try { return { r: fn(), capturado }; }
  finally { [process.stdout.write, process.stderr.write] = orig; }
}

test("FALSADOR · el valor va a la PANTALLA y NO a stdout, stderr ni a un archivo capturable", () => {
  // El test que la tarea pide: un valor mostrado es un valor impreso, y no puede filtrarse a
  // ninguna salida que no sea esa pantalla.
  //
  // La pantalla real es `/dev/tty`, que un test no puede fabricar (macOS `script` exige que su
  // PROPIO stdin sea una terminal, así que bajo un runner no arranca — medido). Se inyecta
  // entonces la apertura, igual que `conRedEnvenenada` inyecta sus superficies: la pantalla
  // pasa a ser un archivo que el test SÍ puede leer, y la propiedad medida es la misma —
  // "el texto sale por el destino de pantalla y por ningún chorro capturable".
  //
  // CONTROL POSITIVO incluido: se EXIGE que el archivo-pantalla lo traiga. Sin eso, un
  // `escribirEnPantalla` que no escribiera nada pasaría el test por vago, y el capitán estaría
  // confirmando a ciegas un valor que nunca vio.
  const dir = mkdtempSync(join(tmpdir(), "atest-pantalla-"));
  try {
    const pantalla = join(dir, "pantalla.txt");
    const { r, capturado } = conChorrosInterceptados(() =>
      escribirEnPantalla(TEXTO, () => openSync(pantalla, "w")));
    assert.deepEqual(r, { ok: true });
    assert.equal(readFileSync(pantalla, "utf8"), `${TEXTO}\n`);
    for (const [nombre, chorro] of Object.entries(capturado)) {
      assert.ok(!chorro.includes(TEXTO), `el valor se filtró a ${nombre}: ${JSON.stringify(chorro)}`);
      assert.ok(!chorro.includes(String(CENTAVOS)), `los centavos se filtraron a ${nombre}`);
      assert.equal(chorro, "", `${nombre} tiene que quedar intacto: ${JSON.stringify(chorro)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("FALSADOR · sin pantalla no escribe NADA, ni siquiera para quejarse", () => {
  // El borde que hace peligroso a cualquier "mostrame el valor": el fallback. Si al no poder
  // abrir la pantalla cayera a stdout, la primera corrida bajo cron o con la salida redirigida
  // dejaría el monto en un archivo. Acá devuelve la negativa NOMBRADA y no escribe una letra.
  const { r, capturado } = conChorrosInterceptados(() =>
    escribirEnPantalla(TEXTO, () => { throw new Error("ENXIO"); }));
  assert.deepEqual(r, { ok: false, motivo: "sin-terminal" });
  assert.equal(capturado.stdout, "");
  assert.equal(capturado.stderr, "");
});

test("la pantalla es /dev/tty, y el CLI no le pasa otro destino", () => {
  // El parámetro inyectable existe para el test de arriba; que un camino de usuario pudiera
  // usarlo sería abrir la fuga desde adentro. Es una propiedad sintáctica: se lee.
  assert.equal(DESTINO, "/dev/tty");
  const cli = readFileSync(join(RAIZ, "scripts", "verificar.mjs"), "utf8");
  assert.match(cli, /escribirEnPantalla\(t\.texto\)/, "el CLI tiene que llamarla con UN argumento");
  assert.ok(!/escribirEnPantalla\([^)]*,/.test(cli), "el CLI no puede inyectar un destino");
  // Y el CLI no abre la pantalla por su cuenta: si lo hiciera, el guard de "sin terminal no se
  // escribe nada" viviría en dos sitios y uno de los dos se quedaría atrás. (Se mira el CÓDIGO,
  // no los comentarios: la cabecera del CLI nombra `/dev/tty` a propósito, para explicarlo.)
  const codigo = cli.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");
  assert.ok(!/openSync\s*\(/.test(codigo), "abrir la pantalla es trabajo de pantalla.mjs");
  assert.ok(!codigo.includes(DESTINO), "el destino se declara en pantalla.mjs, no en el CLI");
});

test("CLI · mostrar-valor se niega sobre un campo sin valor, y sobre uno ya verificado", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atest-nada-"));
  try {
    const { ruta, db } = await ledgerSintetico(dir);
    const sin = numeroDelHueco(ruta, "Sin Monto");
    const r = spawnSync(process.execPath, ["scripts/verificar.mjs", "mostrar-valor", "--n", sin.n, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV, detached: true });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\[campo-vacio\]/);
    // Se niega ANTES de tocar el tty: el motivo es una categoría y se puede decir en voz alta.
    assert.ok(!r.stderr.includes("sin-terminal"), "tiene que negarse por el dato, no por la pantalla");

    const con = numeroDelHueco(ruta, "Con Monto");
    db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)")
      .run("gasto_fijo", "Con Monto", "monto", "contrato", HOY);
    const ya = spawnSync(process.execPath, ["scripts/verificar.mjs", "mostrar-valor", "--n", con.n, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV, detached: true });
    assert.equal(ya.status, 1);
    assert.match(ya.stderr, /\[ya-verificado\]/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────
// (4) LA ESCRITURA — sólo la marca, y el guard nuevo negándose EN DISCO
// ─────────────────────────────────────────────────────────────────────────────

const marcas = (db) =>
  db.prepare("SELECT entidad, etiqueta, campo, fuente FROM verificacion ORDER BY id").all().map((f) => ({ ...f }));
const montoEnDisco = (db, etiqueta) =>
  db.prepare("SELECT monto_centavos FROM gasto_fijo WHERE etiqueta = ?").get(etiqueta)?.monto_centavos ?? null;

test("ATESTIGUAR ESCRIBE LA MARCA Y NO TOCA EL VALOR — medido en disco", async () => {
  // El criterio de aceptación entero: se puede atestiguar la procedencia de un valor correcto
  // sin reteclearlo. El camino viejo (`set-gasto-fijo --monto … --fuente …`) exigía volver a
  // escribir el número, y ahí es donde un dedazo cambia en silencio un dato que estaba bien.
  const dir = mkdtempSync(join(tmpdir(), "atest-marca-"));
  try {
    const { ruta, db } = await ledgerSintetico(dir);
    assert.equal(montoEnDisco(db, "Con Monto"), CENTAVOS);
    assert.deepEqual(marcas(db), []);

    const r = execFileSync(process.execPath, ["scripts/verificar.mjs", "marcar",
      "--entidad", "gasto_fijo", "--etiqueta", "Con Monto", "--campo", "monto",
      "--fuente", "contrato", "--fecha", HOY, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV });
    assert.match(r, /MARCADO/);
    assert.ok(!r.includes(TEXTO) && !r.includes(String(CENTAVOS)), `el valor se filtró a la salida:\n${r}`);

    assert.deepEqual(marcas(db), [{ entidad: "gasto_fijo", etiqueta: "Con Monto", campo: "monto", fuente: "contrato" }]);
    // EL VALOR NO SE MOVIÓ. Es la propiedad que hace seguro atestiguar.
    assert.equal(montoEnDisco(db, "Con Monto"), CENTAVOS);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("GUARD EN DISCO · marcar se NIEGA sobre un campo vacío y no deja fila", async () => {
  // `marcar-lote` tenía este guard desde siempre; `marcar` a secas NO. Un solo comando podía
  // certificar un hueco, y una verificación que verifica la nada es peor que no tenerla:
  // después nadie vuelve a mirar ese campo. Importa más ahora que atestiguar escribe por acá.
  const dir = mkdtempSync(join(tmpdir(), "atest-guard-"));
  try {
    const { ruta, db } = await ledgerSintetico(dir);
    const r = spawnSync(process.execPath, ["scripts/verificar.mjs", "marcar",
      "--entidad", "gasto_fijo", "--etiqueta", "Sin Monto", "--campo", "monto",
      "--fuente", "contrato", "--fecha", HOY, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\[campo-vacio\]/);
    assert.deepEqual(marcas(db), [], "se escribió una marca sobre un campo vacío");

    // Y una etiqueta que no existe tampoco puede quedar sellada: la marca colgaría de nada.
    const fantasma = spawnSync(process.execPath, ["scripts/verificar.mjs", "marcar",
      "--entidad", "gasto_fijo", "--etiqueta", "No Existe", "--campo", "monto",
      "--fuente", "contrato", "--fecha", HOY, "--db", ruta],
      { cwd: RAIZ, encoding: "utf8", env: ENV });
    assert.equal(fantasma.status, 1);
    assert.match(fantasma.stderr, /\[entidad-inexistente\]/);
    assert.deepEqual(marcas(db), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────
// (5) EL GUION DE OPS — el cableado, y su negativa sin pantalla
// ─────────────────────────────────────────────────────────────────────────────

const GUION = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8");

test("ops/verificar.sh · el camino de atestiguar escribe SÓLO la marca y exige la fuente", () => {
  // El cableado es texto y la propiedad es sintáctica: se lee, no se adivina.
  const bloque = GUION.slice(GUION.indexOf('if [ "$VIA" = "atestiguar" ]'), GUION.indexOf("# ── 2C."));
  assert.ok(bloque.length > 0, "no encontré el bloque de atestiguar");
  // Escribe por `verificar marcar` (sólo la marca), NUNCA por el carril que reescribe el valor.
  // La invocación pasa por la función `verificador`, que existe para poder apuntar el guion a
  // una base sintética (`FC_DB`) sin duplicar la línea: por eso se afirman las DOS mitades — que
  // el bloque llama a `verificador marcar`, y que `verificador` es `scripts/verificar.mjs`. Con
  // una sola, renombrar la función a cualquier otro CLI pasaría verde.
  assert.match(bloque, /\bverificador marcar\b/);
  assert.match(GUION, /^verificador\(\) \{[\s\S]*?node scripts\/verificar\.mjs "\$@"/m);
  assert.ok(!bloque.includes("onboarding-mantenimiento"), "atestiguar no puede reescribir el valor");
  assert.ok(!/\bmantenimiento "\$SUB"/.test(bloque), "ni por el atajo que lo invoca");
  assert.ok(!/--"\$BANDERA"/.test(bloque), "atestiguar no puede pasar un valor");
  // La fuente sigue siendo obligatoria y sin default: se elige con la MISMA función que el
  // camino de teclear. Una fuente escrita a mano acá sería la segunda copia que se separa.
  assert.match(bloque, /^\s*elegir_fuente\s*$/m);
  assert.ok(!/--fuente\s+(declarado|contrato|estado-de-cuenta|portal)\b/.test(bloque),
    "el guion no puede clavar una fuente: ninguna es el default");
  // Y el valor lo muestra el node por /dev/tty: el guion NO lo captura en una variable, que es
  // como volvería a su propia salida (y de ahí a un log).
  assert.ok(!/\$\([^)]*mostrar-valor/.test(GUION), "el guion no puede capturar el valor en una variable");
  assert.ok(!/echo[^\n]*mostrar-valor/.test(GUION), "el guion no puede reimprimir el valor");
});

test("ops/verificar.sh · pasar un valor sigue yendo al camino que lo reescribe", () => {
  // Atestiguar es para cuando el valor está bien. Si el capitán pasa uno, quiere CAMBIARLO, y
  // eso tiene que seguir invalidando la marca vieja (una marca no puede quedar pegada a un
  // valor nuevo). La condición del bloque lo dice: sólo cuando NO vino un valor.
  assert.match(GUION, /if \[ "\$VIA" = "atestiguar" \] && \[ -z "\$VALOR" \]; then/);
});

test("ops/verificar.sh · SIN PANTALLA no atestigua y no escribe NADA — medido en disco", async () => {
  // El guion corre en una sesión nueva (sin terminal de control) con las respuestas por una
  // tubería: `mostrar-valor` no puede abrir /dev/tty, así que el guion aborta. Confirmar un
  // valor que no se pudo ver no es confirmar, y un fallback a stdout sería la fuga.
  //
  // Corre en una RAÍZ FALSA (symlinks a scripts/ y ops/) para que el ledger por defecto del
  // guion —que no acepta --db a propósito— caiga en el tmpdir y jamás en `data/`.
  const dir = mkdtempSync(join(tmpdir(), "atest-ops-"));
  try {
    for (const d of ["scripts", "ops", "db"]) symlinkSync(join(RAIZ, d), join(dir, d));
    mkdirSync(join(dir, "data", "base_datos"), { recursive: true });
    const { openLedger, migrate } = await import("./ledger.mjs");
    const ruta = join(dir, "data", "base_datos", "ledger.sqlite");
    const db = openLedger(ruta); migrate(db, MIGRATIONS);
    db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)")
      .run("Con Monto", CENTAVOS, "s1");
    const { n, via } = numeroDelHueco(ruta, "Con Monto");
    assert.equal(via, "atestiguar");

    const r = spawnSync("sh", ["ops/verificar.sh", n], {
      cwd: dir, encoding: "utf8", env: ENV, detached: true, input: "s\n1\ns\n",
    });
    assert.notEqual(r.status, 0, `el guion atestiguó sin pantalla:\n${r.stdout}\n${r.stderr}`);
    assert.match(`${r.stdout}${r.stderr}`, /no se pudo mostrar el valor|sin-terminal/);
    for (const chorro of [r.stdout, r.stderr]) {
      assert.ok(!chorro.includes(TEXTO), `el valor salió por un chorro capturable:\n${chorro}`);
    }
    assert.deepEqual(marcas(db), [], "se escribió una marca sin que nadie viera el valor");
    assert.equal(montoEnDisco(db, "Con Monto"), CENTAVOS);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
