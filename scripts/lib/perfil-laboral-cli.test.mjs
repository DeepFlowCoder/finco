// Tests de SPEC-PL§E3 — `set-ingreso` y `set-prestacion` por el carril auditado.
// INTEGRACIÓN: corre el CLI real `onboarding-mantenimiento.mjs` contra un store y un ledger
// TEMPORALES (mkdtemp), nunca los reales. Fixtures SINTÉTICAS e inventadas; ningún test lee
// data/, config/, output/ ni finanzas-datos/, y ningún dato de una persona real entra acá.
//
// Correr: node --test scripts/lib/perfil-laboral-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, leerIngresos, leerPrestaciones, leerVerificaciones, contarEntidad } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const CLI_VERIFICAR = join(ROOT, "scripts", "verificar.mjs");

const env = { ...process.env, NODE_NO_WARNINGS: "1" };
/** Corre el CLI y devuelve `{ok, code, salida}` — nunca lanza, para poder afirmar el rechazo. */
function correr(dir, cmd, args) {
  const full = [CLI, cmd, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    const salida = execFileSync("node", full, { cwd: ROOT, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, code: 0, salida };
  } catch (e) {
    return { ok: false, code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const abrir = (dir) => openLedger(join(dir, "l.sqlite"));
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "pl-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

// ── §E3 · el alta completa ───────────────────────────────────────────────────────────
test("§E3 · set-ingreso escribe TODOS sus campos y la fila vuelve tipada desde el ledger", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", [
      "--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00", "--bruto", "50000.00",
      "--dia-pago", "15", "--inicio", "2025-03-01", "--aguinaldo-dias", "30",
      "--dias-vacaciones", "12", "--prima-pct", "25", "--pct-destinado-aguinaldo", "60",
    ]);
    assert.equal(r.ok, true, r.salida);
    const fila = leerIngresos(abrir(dir)).find((x) => x.etiqueta === "pareja");
    assert.equal(fila.modalidad, "observado");
    assert.equal(fila.neto_centavos, 3900000);
    assert.equal(fila.bruto_centavos, 5000000, "el bruto modelo NO se borra al declarar el observado (§N2)");
    assert.equal(fila.dia_pago, 15);
    assert.equal(fila.inicio, "2025-03-01");
    assert.equal(fila.aguinaldo_dias, 30);
    assert.equal(fila.dias_vacaciones, 12);
    assert.equal(fila.prima_vacacional_pct, 25);
    assert.equal(fila.pct_destinado_aguinaldo, 60);
  });
});

test("§E3 · set-prestacion exige un titular EXISTENTE, y con él escribe sus campos", () => {
  conDir((dir) => {
    const huerfana = correr(dir, "set-prestacion", ["--etiqueta", "vales-pareja", "--titular", "pareja",
      "--tipo", "vales", "--clase-flujo", "reduce-vida", "--desde", "2026-10"]);
    assert.equal(huerfana.ok, false, "una prestación no puede colgar de un ingreso que no existe");
    assert.match(huerfana.salida, /titular-inexistente/);
    assert.equal(leerPrestaciones(abrir(dir)).length, 0, "el rechazo NO escribió nada");

    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"]);
    const r = correr(dir, "set-prestacion", ["--etiqueta", "vales-pareja", "--titular", "pareja",
      "--tipo", "vales", "--clase-flujo", "reduce-vida", "--desde", "2026-10", "--monto", "2000.00",
      "--cadencia", "mensual", "--disponibilidad", "martes y jueves"]);
    assert.equal(r.ok, true, r.salida);
    const p = leerPrestaciones(abrir(dir))[0];
    assert.equal(p.titular, "pareja");
    assert.equal(p.clase_flujo, "reduce-vida");
    assert.equal(p.desde, "2026-10");
    assert.equal(p.monto_centavos, 200000);
    assert.equal(p.disponibilidad, "martes y jueves");
    assert.match(r.salida, /baja-la-vida/, "la prestación aceptada CAMBIA la salida según su clase");
  });
});

// ── §E1 enmendada · la quincena, vista negarse EN DISCO ──────────────────────────────
// "Ningún guard sin sabotaje verificado EN DISCO" (regla transversal de SPEC-PL). Los cuatro
// rechazos del calendario corren contra el CLI real y se afirma que NO escribieron nada.

test("§E1 enm · el pago QUINCENAL entra entero y el CLI DICE el calendario que escribió", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado",
      "--neto", "39000.00", "--periodicidad-pago", "quincenal", "--dia-pago", "15", "--dia-pago-2", "30"]);
    assert.equal(r.ok, true, r.salida);
    const fila = leerIngresos(abrir(dir)).find((x) => x.etiqueta === "pareja");
    assert.equal(fila.periodicidad_pago, "quincenal");
    assert.equal(fila.dia_pago, 15);
    assert.equal(fila.dia_pago_2, 30, "el segundo día sobrevive el viaje entero hasta el ledger");
    assert.match(r.salida, /pago quincenal — 2 entrada\(s\) al mes, día\(s\) 15 y 30/);

    // y SOBREVIVE una re-proyección disparada por otra entidad (delete + re-insert)
    correr(dir, "set-tarjeta", ["--etiqueta", "oro", "--institucion", "banco-inventado", "--saldo", "500.00"]);
    assert.equal(leerIngresos(abrir(dir)).find((x) => x.etiqueta === "pareja").dia_pago_2, 30);
  });
});

test("§E1 enm SABOTAJE · las cuatro roturas del calendario se rechazan EN DISCO, sin escribir nada", () => {
  conDir((dir) => {
    const base = ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"];
    const casos = [
      [["--periodicidad-pago", "quincenal", "--dia-pago", "15"], /quincenal-sin-segundo-dia/],
      [["--periodicidad-pago", "quincenal", "--dia-pago", "15", "--dia-pago-2", "15"], /quincena-con-dias-iguales/],
      [["--periodicidad-pago", "mensual", "--dia-pago", "15", "--dia-pago-2", "30"], /segundo-dia-en-pago-mensual/],
      [["--dia-pago-2", "30"], /segundo-dia-sin-periodicidad/],
      // el vocabulario lo ataja el validador de slot, antes todavía
      [["--periodicidad-pago", "catorcenal"], /valor-invalido-para-periodicidad_pago/],
    ];
    for (const [extra, categoria] of casos) {
      const r = correr(dir, "set-ingreso", [...base, ...extra]);
      assert.equal(r.ok, false, `debió rechazar: ${extra.join(" ")}\n${r.salida}`);
      assert.match(r.salida, categoria, extra.join(" "));
      assert.equal(leerIngresos(abrir(dir)).length, 0, `${extra.join(" ")}: el rechazo escribió algo`);
    }
  });
});

test("§E1 enm SABOTAJE · la quincena a medias en DOS pasos también se ataja (fila RESULTANTE)", () => {
  conDir((dir) => {
    // Paso 1, coherente por sí solo: un día de pago y nada más.
    assert.equal(correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado",
      "--neto", "39000.00", "--dia-pago", "15"]).ok, true);
    // Paso 2, también "coherente" mirado solo: declarar la quincena. Juntos dejan la fila con
    // una quincena de un solo día — la única forma en que las filas incoherentes aparecen.
    const r = correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--periodicidad-pago", "quincenal"]);
    assert.equal(r.ok, false, r.salida);
    assert.match(r.salida, /quincenal-sin-segundo-dia/);
    assert.equal(leerIngresos(abrir(dir))[0].periodicidad_pago, null, "y la fila quedó como estaba");
  });
});

test("§E1 enm · un ingreso SIN periodicidad se escribe igual, y el CLI DECLARA que no hay calendario", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "titular", "--modalidad", "modelo",
      "--bruto", "50000.00", "--dia-pago", "1"]);
    assert.equal(r.ok, true, r.salida);
    assert.match(r.salida, /NO declara cada cuándo le pagan/);
    assert.match(r.salida, /no se supone mensual/, "el default silencioso es el defecto, y se nombra");
  });
});

test("§E2 enm SABOTAJE · `--dispone-en` acepta MM[,MM] y RECHAZA la frase", () => {
  conDir((dir) => {
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"]);
    correr(dir, "set-cuenta", ["--etiqueta", "fondo-sintetico", "--saldo", "1000.00"]);
    const args = ["--etiqueta", "fondo-pareja", "--titular", "pareja", "--tipo", "fondo_ahorro",
      "--clase-flujo", "transferencia-interna", "--cuenta-destino", "fondo-sintetico",
      "--base-neto", "neto-ya-descuenta-aporte", "--cadencia", "quincenal"];

    const frase = correr(dir, "set-prestacion", [...args, "--dispone-en", "en diciembre y enero"]);
    assert.equal(frase.ok, false, "una ventana con forma no puede entrar como texto libre");
    assert.match(frase.salida, /valor-invalido-para-dispone_en/);
    assert.equal(leerPrestaciones(abrir(dir)).length, 0, "el rechazo no escribió nada");

    const ok = correr(dir, "set-prestacion", [...args, "--dispone-en", "12,01"]);
    assert.equal(ok.ok, true, ok.salida);
    const p = leerPrestaciones(abrir(dir))[0];
    assert.equal(p.dispone_en, "12,01");
    assert.equal(p.cadencia, "quincenal", "el fondo se descuenta por quincena, y eso ya cabe");
    assert.match(ok.salida, /se dispone 2 veces al año \(meses 12,01\)/);

    // Un par NO consecutivo entra igual: `dispone_en` es un CONJUNTO de meses, no un rango.
    // Es lo que el capitán quiso decir con "2 veces al año", y lo que el formulario ahora deja
    // contestar. Si esto sólo aceptara pares seguidos, la corrección sería sólo de prosa.
    const suelto = correr(dir, "set-prestacion", [...args, "--dispone-en", "03,09"]);
    assert.equal(suelto.ok, true, suelto.salida);
    assert.equal(leerPrestaciones(abrir(dir))[0].dispone_en, "03,09");
    assert.match(suelto.salida, /se dispone 2 veces al año \(meses 03,09\)/);
  });
});

// ── §E3 SABOTAJES · los rechazos, con su categoría ───────────────────────────────────
test("§E3 SABOTAJE · `--modalidad modelo --neto X` sin bruto ⇒ RECHAZO con categoría, cero escrituras", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "titular", "--modalidad", "modelo", "--neto", "39000.00"]);
    assert.equal(r.ok, false);
    assert.equal(r.code, 1);
    assert.match(r.salida, /\[modelo-sin-bruto\]/);
    assert.match(r.salida, /--bruto/, "el rechazo nombra el arreglo, no sólo el problema");
    assert.equal(leerIngresos(abrir(dir)).length, 0, "nada se escribió");
  });
});

test("§E3 SABOTAJE · un ingreso SIN modalidad se rechaza (un número sin modalidad no dice si es bruto o neto)", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "titular", "--dia-pago", "15"]);
    assert.equal(r.ok, false);
    assert.match(r.salida, /\[modalidad-requerida\]/);
    assert.equal(leerIngresos(abrir(dir)).length, 0);
  });
});

test("§E3 SABOTAJE · el validador de VOCABULARIO ataja en la puerta: `--modalidad` y `--clase-flujo` fuera de lista", () => {
  conDir((dir) => {
    const m = correr(dir, "set-ingreso", ["--etiqueta", "titular", "--modalidad", "aproximado", "--bruto", "50000.00"]);
    assert.equal(m.ok, false);
    assert.match(m.salida, /valor-invalido-para-modalidad/);

    correr(dir, "set-ingreso", ["--etiqueta", "titular", "--modalidad", "modelo", "--bruto", "50000.00"]);
    const c = correr(dir, "set-prestacion", ["--etiqueta", "bono-x", "--titular", "titular",
      "--tipo", "bono", "--clase-flujo", "transferencia_interna"]); // guión bajo: NO es del vocabulario
    assert.equal(c.ok, false);
    assert.match(c.salida, /valor-invalido-para-clase_flujo/);
    assert.equal(leerPrestaciones(abrir(dir)).length, 0);
  });
});

test("§E2 SABOTAJE · `transferencia-interna` hacia una cuenta INEXISTENTE ⇒ rechazo; con la cuenta creada, procede", () => {
  conDir((dir) => {
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"]);
    const args = ["--etiqueta", "fondo-pareja", "--titular", "pareja", "--tipo", "fondo_ahorro",
      "--clase-flujo", "transferencia-interna", "--cuenta-destino", "banco-sintetico",
      "--base-neto", "neto-ya-descuenta-aporte", "--pct-propia", "6.5"];
    const sinCuenta = correr(dir, "set-prestacion", args);
    assert.equal(sinCuenta.ok, false, "acumular en una cuenta inventada crea un activo paralelo");
    assert.match(sinCuenta.salida, /cuenta-destino-inexistente/);

    correr(dir, "set-cuenta", ["--etiqueta", "banco-sintetico", "--saldo", "1000.00"]);
    const conCuenta = correr(dir, "set-prestacion", args);
    assert.equal(conCuenta.ok, true, conCuenta.salida);
    const p = leerPrestaciones(abrir(dir))[0];
    assert.equal(p.cuenta_destino, "banco-sintetico");
    assert.equal(p.pct_propia, 6.5, "el porcentaje decimal sobrevive el viaje entero");
    assert.match(conCuenta.salida, /acumula-en-cuenta/);
  });
});

// ── §E1 SABOTAJE · idempotencia de la re-proyección ──────────────────────────────────
test("§E1 SABOTAJE · el ingreso se re-proyecta idempotente y SOBREVIVE al set de otra entidad", () => {
  conDir((dir) => {
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"]);
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--dia-pago", "15"]);
    assert.equal(contarEntidad(abrir(dir), "ingreso"), 1, "dos set del mismo ingreso NO duplican la fila");
    // un set-tarjeta re-proyecta TODO (delete + re-insert de las tablas del modelo)
    const t = correr(dir, "set-tarjeta", ["--etiqueta", "oro", "--institucion", "banco-inventado", "--saldo", "500.00"]);
    assert.equal(t.ok, true, t.salida);
    const fila = leerIngresos(abrir(dir)).find((x) => x.etiqueta === "pareja");
    assert.equal(fila.dia_pago, 15, "SEGUNDA MITAD: el ingreso sigue entero tras la re-proyección");
    assert.equal(fila.neto_centavos, 3900000);
    assert.equal(contarEntidad(abrir(dir), "ingreso"), 1);
  });
});

// ── §E3 · la verificación va atada al VALOR (heredada del carril) ────────────────────
test("§E3 SABOTAJE · con `--fuente recibo-nomina` el campo queda verificado; sin `--fuente`, la marca previa se BORRA", () => {
  conDir((dir) => {
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00",
      "--fuente", "recibo-nomina"]);
    let v = leerVerificaciones(abrir(dir)).find((x) => x.entidad === "ingreso" && x.campo === "neto");
    assert.ok(v, "con --fuente queda verificado en el acto");
    assert.equal(v.fuente, "recibo-nomina");

    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--neto", "41000.00"]);
    v = leerVerificaciones(abrir(dir)).find((x) => x.entidad === "ingreso" && x.campo === "neto");
    assert.equal(v, undefined, "una marca vieja no puede quedar pegada a un valor nuevo");
  });
});

test("§E3 · `--fuente` fuera del vocabulario de FUENTES se rechaza", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado",
      "--neto", "39000.00", "--fuente", "me-lo-dijo-alguien"]);
    assert.equal(r.ok, false);
    assert.match(r.salida, /fuente-invalida/);
  });
});

// ── §E1 · lo que falta se DICE ───────────────────────────────────────────────────────
test("§E1 · la salida del alta NOMBRA los campos ausentes (y los llama huecos, no ceros)", () => {
  conDir((dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "39000.00"]);
    assert.equal(r.ok, true, r.salida);
    assert.match(r.salida, /AUSENTES/);
    assert.match(r.salida, /aguinaldo_dias/, "el campo que falta se nombra");
    assert.match(r.salida, /no son cero/);
  });
});

// ── leak-safety adversarial ──────────────────────────────────────────────────────────
test("LEAK-SAFE · ninguna salida del carril imprime el monto que acaba de recibir", () => {
  conDir((dir) => {
    // Monto CENTINELA sintético: si alguno de sus dígitos aparece en la salida, hay fuga.
    const salidas = [
      correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado", "--neto", "43871.29",
        "--fuente", "recibo-nomina"]).salida,
      correr(dir, "set-cuenta", ["--etiqueta", "banco-sintetico", "--saldo", "1000.00"]).salida,
      correr(dir, "set-prestacion", ["--etiqueta", "fondo-pareja", "--titular", "pareja", "--tipo", "fondo_ahorro",
        "--clase-flujo", "transferencia-interna", "--cuenta-destino", "banco-sintetico",
        "--base-neto", "neto-ya-descuenta-aporte", "--monto", "26543.17"]).salida,
    ].join("\n");
    for (const centinela of ["43871", "4387129", "26543", "2654317", "43,871", "26,543"]) {
      assert.ok(!salidas.includes(centinela), `se filtró un monto (${centinela}) en la salida del carril`);
    }
    // y lo que SÍ sale son etiquetas, campos y clases
    assert.match(salidas, /etiqueta=pareja/);
    assert.match(salidas, /acumula-en-cuenta/);
  });
});

// ── §E3 · el plan de `verificar` imprime un comando que el carril ACEPTA ──────────────
// El plan dejó de imprimir la invocación entera de `onboarding-mantenimiento` (125–188
// caracteres contra una terminal de ~56 columnas: se pegaba partida y zsh corría dos comandos).
// Hoy imprime `sh ops/verificar.sh <n>` y el número lo resuelve `verificar plan-item`, que es
// donde ahora viven la BANDERA y las FUENTES. Las tres afirmaciones de este test son las
// mismas —bandera real, documento real, y que el comando propuesto CORRA—, medidas donde el
// dato salió a vivir. La única que cambia de forma es la fuente: ya no es una por ENTIDAD sino
// la lista de documentos que pueden confirmar ESE campo, y el capitán elige.
test("§E3 · el plan resuelve el hueco del ingreso con la BANDERA real y el documento real", () => {
  conDir((dir) => {
    correr(dir, "set-ingreso", ["--etiqueta", "pareja", "--modalidad", "observado",
      "--neto", "39000.00", "--prima-pct", "25"]);
    const db = join(dir, "l.sqlite");
    const plan = execFileSync("node", [CLI_VERIFICAR, "listar", "--plan", "--db", db],
      { cwd: ROOT, encoding: "utf8", env });
    const numeros = [...plan.matchAll(/sh ops\/verificar\.sh (\d+)/g)].map((m) => m[1]);
    assert.ok(numeros.length, `el plan no propone ninguna línea corta:\n${plan}`);

    // El hueco de `prima_vacacional_pct`: el campo cuya bandera NO es su nombre.
    const items = numeros.map((n) => execFileSync("node", [CLI_VERIFICAR, "plan-item", "--n", n, "--db", db],
      { cwd: ROOT, encoding: "utf8", env }).trimEnd().split("\t"));
    const prima = items.find((f) => f[1] === "ingreso" && f[3] === "prima_vacacional_pct");
    assert.ok(prima, `el plan no propone el ingreso:\n${plan}`);
    const [, , etiqueta, , fuentes, sub, , bandera] = prima;
    assert.equal(sub, "set-ingreso");
    assert.equal(bandera, "prima-pct", `bandera mal derivada: ${bandera}`);
    assert.notEqual(bandera, "prima_vacacional_pct",
      "una bandera con guión bajo la rechaza la lista blanca: el plan estaría proponiendo un comando inválido");
    assert.ok(fuentes.split(",").includes("recibo-nomina"), `el papel de nómina tiene que estar: ${fuentes}`);
    assert.ok(!fuentes.split(",").includes("estado-de-cuenta"),
      "a un sueldo no lo respalda un estado de cuenta; proponerlo es proponer un papel que no existe");

    // y el comando que el guion arma con eso CORRE tal cual.
    const r = correr(dir, sub, ["--etiqueta", etiqueta, `--${bandera}`, "25", "--fuente", "recibo-nomina"]);
    assert.equal(r.ok, true, `el comando del plan NO corre: ${r.salida}`);
  });
});

// ── el atajo del capitán: se PRUEBA corriéndolo, contra archivos de descarte ──────────
test("ops/perfil.sh · el formulario del capitán llega entero al carril (y no toca su base ni su store)", () => {
  conDir((dir) => {
    const guion = join(ROOT, "ops", "perfil.sh");
    const db = join(dir, "l.sqlite");
    const store = join(dir, "s.jsonl");
    execFileSync(guion, ["migrar", db, store], { cwd: ROOT, encoding: "utf8", env });
    // Respuestas SINTÉTICAS, en el orden en que el guion pregunta. Las vacías = "no lo declaro".
    //          etiqueta  modalidad    bruto neto        periodicidad  d1    d2    inicio agdias vacdias prima destpct fuente
    const respuestas = ["pareja", "observado", "", "39000.00", "quincenal", "15", "30", "", "15", "12", "25", "", "recibo-nomina"];
    const salida = execFileSync(guion, ["ingreso", db, store],
      { cwd: ROOT, encoding: "utf8", env, input: `${respuestas.join("\n")}\n` });
    const fila = leerIngresos(openLedger(db)).find((x) => x.etiqueta === "pareja");
    assert.ok(fila, `el formulario no llegó al carril:\n${salida}`);
    assert.equal(fila.modalidad, "observado");
    assert.equal(fila.neto_centavos, 3900000);
    assert.equal(fila.dias_vacaciones, 12);
    assert.equal(fila.bruto_centavos, null, "un Enter vacío deja el campo AUSENTE, no en cero");
    assert.equal(fila.inicio, null);
    // el orden de las preguntas y el de las banderas NO se pueden desalinear en silencio.
    // La quincena es donde más duele: dos días seguidos, y cruzarlos deja el calendario al revés.
    assert.equal(fila.periodicidad_pago, "quincenal", "la respuesta 5 tiene que ser la periodicidad");
    assert.equal(fila.dia_pago, 15, "la respuesta 6 tiene que ser el primer día de pago");
    assert.equal(fila.dia_pago_2, 30, "la respuesta 7 tiene que ser el segundo día de pago");
    assert.equal(fila.aguinaldo_dias, 15);
    assert.equal(fila.prima_vacacional_pct, 25);
    assert.match(salida, /pago quincenal — 2 entrada\(s\) al mes, día\(s\) 15 y 30/,
      "el guion tiene que DECIR el calendario que acaba de escribir");
  });
});
