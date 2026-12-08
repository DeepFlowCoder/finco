// Tests de verificacion — procedencia por campo. Etiquetas sintéticas.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAMPOS, CAMPOS_OPCIONALES, DEPENDENCIAS, indexar, estadoDeEntidad, resumen, confianzaDeSalida, validarMarcado,
  resumenDeTodo, ENTIDADES_VERIFICABLES, observacionDeSaldoDesdeEstado, fechaDeEstado,
  FUENTES, FUENTES_QUE_VERIFICAN,
  ESTADOS_DE_CONFIANZA, SIMBOLO_DE_CONFIANZA, estadoDeConfianza,
} from "./verificacion.mjs";

const TARJETAS = [{ etiqueta: "sint-A" }, { etiqueta: "sint-B" }];
const est = (verifs) => ({
  tarjeta: estadoDeEntidad("tarjeta", TARJETAS, indexar(verifs)),
  prestamo: estadoDeEntidad("prestamo", [], indexar(verifs)),
});

test("LA REGLA — un campo sin registro cuenta como NO verificado", () => {
  // La ausencia es el default INSEGURO a propósito: si el default fuera "verificado",
  // habría que acordarse de marcar lo dudoso, y eso es exactamente lo que falló.
  const e = est([]);
  assert.equal(e.tarjeta.length, 2);
  assert.ok(e.tarjeta[0].campos.every((c) => c.verificado === false));
  assert.equal(resumen([...e.tarjeta]).verificados, 0);
});

test("un campo marcado se refleja con su fuente y fecha", () => {
  const e = est([{ entidad: "tarjeta", etiqueta: "sint-A", campo: "tasa", fuente: "estado-de-cuenta", verificado_en: "2026-08-08" }]);
  const tasa = e.tarjeta.find((x) => x.etiqueta === "sint-A").campos.find((c) => c.campo === "tasa");
  assert.equal(tasa.verificado, true);
  assert.equal(tasa.fuente, "estado-de-cuenta");
  assert.equal(tasa.verificado_en, "2026-08-08");
});

test("identidad: una marca con ortografía NO-canónica cubre la fila canónica (regresión Terreno/terreno)", () => {
  // PR #74 fusiona 'Terreno'/'terreno' en UNA entidad. El set-evento que la unifica escribe
  // la marca con la etiqueta CRUDA que se tecleó (`terreno`) y la fila canónica queda
  // `Terreno`; con la clave en crudo la marca no casaba y el deadline recién unificado seguía
  // 'nunca verificado' — la ausencia de marca y una marca que no casa se ven iguales.
  const idx = indexar([{ entidad: "evento", etiqueta: "terreno", campo: "deadline", fuente: "contrato", verificado_en: "2026-09-21" }]);
  const e = estadoDeEntidad("evento", [{ etiqueta: "Terreno" }], idx)[0];
  const dl = e.campos.find((c) => c.campo === "deadline");
  assert.equal(dl.verificado, true);
  assert.equal(dl.fuente, "contrato");
});

test("la verificación es POR ENTIDAD: marcar una tarjeta no marca la otra", () => {
  const e = est([{ entidad: "tarjeta", etiqueta: "sint-A", campo: "tasa", fuente: "portal", verificado_en: "2026-08-08" }]);
  const b = e.tarjeta.find((x) => x.etiqueta === "sint-B").campos.find((c) => c.campo === "tasa");
  assert.equal(b.verificado, false);
});

test("EL PUNTO — avalancha y bola de nieve dependen de campos DISTINTOS", () => {
  // Verificar los saldos hace confiable la bola de nieve SIN hacer confiable la avalancha.
  // Un aviso único para toda la herramienta habría escondido justo esto.
  const soloSaldos = TARJETAS.map((t) => ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo: "saldo", fuente: "portal", verificado_en: "2026-08-08" }));
  const e = est(soloSaldos);
  assert.equal(confianzaDeSalida("estrategia-deuda:bola-de-nieve", e).confiable, true);
  assert.equal(confianzaDeSalida("estrategia-deuda:avalancha", e).confiable, false);
  assert.equal(confianzaDeSalida("estrategia-deuda:utilizacion", e).confiable, false, "utilización también necesita el límite");
});

test("utilización exige saldo Y límite: con uno solo NO es confiable", () => {
  const parcial = TARJETAS.map((t) => ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo: "saldo", fuente: "portal", verificado_en: "2026-08-08" }));
  assert.equal(confianzaDeSalida("estrategia-deuda:utilizacion", est(parcial)).confiable, false);
  const completo = [...parcial, ...TARJETAS.map((t) => ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo: "limite", fuente: "portal", verificado_en: "2026-08-08" }))];
  assert.equal(confianzaDeSalida("estrategia-deuda:utilizacion", est(completo)).confiable, true);
});

test("el calendario necesita corte Y pago de TODAS las tarjetas", () => {
  const casi = [
    { entidad: "tarjeta", etiqueta: "sint-A", campo: "corte", fuente: "estado-de-cuenta", verificado_en: "2026-08-08" },
    { entidad: "tarjeta", etiqueta: "sint-A", campo: "pago", fuente: "estado-de-cuenta", verificado_en: "2026-08-08" },
    { entidad: "tarjeta", etiqueta: "sint-B", campo: "corte", fuente: "estado-de-cuenta", verificado_en: "2026-08-08" },
  ];
  const c = confianzaDeSalida("calendario-pagos", est(casi));
  assert.equal(c.confiable, false, "falta el pago de sint-B");
  // La identidad del faltante tiene TRES partes (recibo 0180): `entidad` viaja con él desde que
  // `pagos:plan` mezcla tarjetas y préstamos que pueden llamarse igual.
  assert.deepEqual(c.faltan, [{ entidad: "tarjeta", etiqueta: "sint-B", campo: "pago", motivo: "nunca-verificado" }]);
});

test("una salida desconocida no se declara confiable por accidente", () => {
  const c = confianzaDeSalida("inventada", est([]));
  assert.equal(c.ok, false);
  assert.notEqual(c.confiable, true);
});

// --- SIN DATOS NO ES CONFIABLE ---------------------------------------------------------
//
// `confiable` es `faltan.length === 0`, así que una salida cuyas entidades NO EXISTEN sale
// verde por VACUIDAD: «todos los campos que necesito están verificados» es cierto del conjunto
// vacío. Medido el 2026-09-20 contra un ledger real de UN gasto fijo: diez de los once tableros
// decían CONFIABLE, incluido `deuda-total`. Es la distinción `ciego`/`vacía` de siempre, y el
// error iba en la dirección que tranquiliza.

test("EL PUNTO — una salida SIN entidades es `confiable` por vacuidad, y `n_evaluados` lo delata", () => {
  // `prestamo` está vacío en el arnés: la salida de préstamos no tiene NADA que medir.
  const c = confianzaDeSalida("tablero:prestamos", est([]));
  assert.equal(c.confiable, true, "el veredicto viejo no se toca: es correcto para lo que pregunta");
  assert.equal(c.n_evaluados, 0, "y ésta es la medición que dice que ese verde no midió nada");
  assert.equal(estadoDeConfianza(c), "sin-datos", "quien DIBUJA pregunta acá, no al booleano");
});

test("`n_evaluados` cuenta los campos MIRADOS, verificados o no", () => {
  // Dos tarjetas × dos campos (corte, pago) = cuatro campos en el alcance del calendario.
  const c = confianzaDeSalida("calendario-pagos", est([]));
  assert.equal(c.n_evaluados, 4);
  assert.equal(c.n_faltan, 4, "ninguno verificado todavía");
  assert.equal(estadoDeConfianza(c), "no-confiable");

  const todo = TARJETAS.flatMap((t) => ["corte", "pago"].map((campo) => ({
    entidad: "tarjeta", etiqueta: t.etiqueta, campo, fuente: "estado-de-cuenta", verificado_en: "2026-08-08",
  })));
  const d = confianzaDeSalida("calendario-pagos", est(todo));
  assert.equal(d.n_evaluados, 4, "verificarlos no cambia CUÁNTOS se miraron");
  assert.equal(estadoDeConfianza(d), "confiable");
});

test("`n_evaluados` respeta el ALCANCE: una etiqueta fuera de él no se mira", () => {
  const c = confianzaDeSalida("calendario-pagos", est([]), { soloEtiquetas: ["sint-A"] });
  assert.equal(c.n_evaluados, 2, "sólo los dos campos de sint-A");
  // Y un alcance que no deja NADA dentro es indistinguible de no tener entidades: sin-datos.
  const vacio = confianzaDeSalida("calendario-pagos", est([]), { soloEtiquetas: ["no-existe"] });
  assert.equal(vacio.confiable, true, "vacuo otra vez");
  assert.equal(estadoDeConfianza(vacio), "sin-datos");
});

test("LA CASCADA NO ES AMBIGUA — un faltante implica que algo se evaluó", () => {
  // `faltan ⊆ evaluados`, así que `sin-datos` y `no-confiable` no pueden competir. Este test
  // existe para que nadie reordene la cascada «por simetría» creyendo que hay un empate.
  for (const nombre of Object.keys(DEPENDENCIAS)) {
    for (const e of [est([]), est(TARJETAS.map((t) => ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo: "saldo", fuente: "portal", verificado_en: "2026-08-08" })))]) {
      const c = confianzaDeSalida(nombre, e);
      if (c.n_faltan > 0) assert.ok(c.n_evaluados >= c.n_faltan, `${nombre}: faltan sin evaluar`);
      if (c.n_evaluados === 0) assert.equal(c.n_faltan, 0, `${nombre}: faltantes sin nada evaluado`);
    }
  }
});

test("el vocabulario de la confianza es CERRADO y cada estado tiene su glifo", () => {
  assert.deepEqual(ESTADOS_DE_CONFIANZA, ["confiable", "sin-datos", "no-confiable"]);
  for (const e of ESTADOS_DE_CONFIANZA) {
    assert.equal(typeof SIMBOLO_DE_CONFIANZA[e], "string", `${e} sin glifo`);
    assert.notEqual(SIMBOLO_DE_CONFIANZA[e], "", `${e} con glifo vacío`);
  }
  // Tres glifos DISTINTOS: un glifo repetido es un estado que no se distingue.
  assert.equal(new Set(Object.values(SIMBOLO_DE_CONFIANZA)).size, 3);
  // Y todo lo que devuelve el juez está en el vocabulario.
  for (const nombre of Object.keys(DEPENDENCIAS)) {
    assert.ok(ESTADOS_DE_CONFIANZA.includes(estadoDeConfianza(confianzaDeSalida(nombre, est([])))));
  }
});

test("`estadoDeConfianza` es fail-closed ante un objeto sin la medición", () => {
  // Una forma vieja (sin `n_evaluados`) NO se lee como confiable: eso reintroduciría el defecto
  // por la puerta de atrás el día que alguien serialice el panel y lo vuelva a leer.
  assert.equal(estadoDeConfianza({ confiable: true }), "sin-datos");
  assert.equal(estadoDeConfianza(null), "sin-datos");
  assert.equal(estadoDeConfianza({}), "sin-datos");
});

test("resumen cuenta el total real de campos y lista qué falta", () => {
  const e = est([{ entidad: "tarjeta", etiqueta: "sint-A", campo: "saldo", fuente: "portal", verificado_en: "2026-08-08" }]);
  const r = resumen(e.tarjeta);
  // El denominador se DERIVA de CAMPOS.tarjeta. Escrito a mano (10 = 2 × 5), agregar un campo
  // a la entidad ponía este test en rojo por el motivo equivocado y tapaba lo que sí afirma:
  // que el total es entidades × campos y que lo no marcado cae en `faltantes`, no en un limbo.
  const porTarjeta = Object.keys(CAMPOS.tarjeta).length;
  assert.equal(r.total, 2 * porTarjeta, "2 tarjetas × los campos de la entidad");
  assert.equal(r.verificados, 1);
  assert.equal(r.faltantes.length, 2 * porTarjeta - 1);
  assert.equal(Math.round(r.pct), Math.round((1 / (2 * porTarjeta)) * 100));
});

test("validarMarcado rechaza entidad, campo, fuente y fecha inválidos", () => {
  const base = { entidad: "tarjeta", etiqueta: "sint-A", campo: "tasa", fuente: "portal", fecha: "2026-08-08" };
  assert.equal(validarMarcado(base).ok, true);
  assert.deepEqual(validarMarcado({ ...base, entidad: "auto" }).errores, ["entidad-invalida"]);
  assert.deepEqual(validarMarcado({ ...base, campo: "color" }).errores, ["campo-invalido"]);
  assert.deepEqual(validarMarcado({ ...base, fuente: "me-suena" }).errores, ["fuente-invalida"]);
  assert.deepEqual(validarMarcado({ ...base, fecha: "ayer" }).errores, ["fecha-invalida"]);
  assert.deepEqual(validarMarcado({ ...base, etiqueta: "  " }).errores, ["etiqueta-ausente"]);
});

test("toda salida declarada en DEPENDENCIAS usa campos que existen en CAMPOS", () => {
  for (const [salida, dep] of Object.entries(DEPENDENCIAS)) {
    for (const [entidad, campos] of Object.entries(dep)) {
      assert.ok(CAMPOS[entidad], `${salida}: entidad ${entidad} desconocida`);
      for (const c of campos) assert.ok(c in CAMPOS[entidad], `${salida}: campo ${entidad}.${c} no existe`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CADUCIDAD — la verificación va atada al VALOR, y algunos valores cambian solos.
// ─────────────────────────────────────────────────────────────────────────────
import { CADUCA_DIAS } from "./verificacion.mjs";

const marca = (campo, fecha, entidad = "tarjeta", etiqueta = "sint-A") =>
  ({ entidad, etiqueta, campo, fuente: "estado-de-cuenta", verificado_en: fecha });

const conHoy = (verifs, hoy) => ({
  tarjeta: estadoDeEntidad("tarjeta", TARJETAS, indexar(verifs), hoy),
  prestamo: estadoDeEntidad("prestamo", [], indexar(verifs), hoy),
});

test("un SALDO verificado hace más de un ciclo YA NO cuenta como verificado", () => {
  const e = conHoy([marca("saldo", "2026-06-01")], "2026-08-08"); // 68 días
  const c = e.tarjeta[0].campos.find((x) => x.campo === "saldo");
  assert.equal(c.marcado, true, "la marca existió");
  assert.equal(c.vencido, true);
  assert.equal(c.verificado, false, "vencido NO puede leerse como verificado");
  assert.equal(c.dias_desde, 68);
});

test("un saldo verificado dentro del ciclo SÍ cuenta", () => {
  const c = conHoy([marca("saldo", "2026-08-01")], "2026-08-08").tarjeta[0].campos.find((x) => x.campo === "saldo");
  assert.equal(c.verificado, true);
  assert.equal(c.vencido, false);
});

test("los campos CONTRACTUALES no caducan — un día de corte de hace un año sigue valiendo", () => {
  // El día de corte, el de pago y el límite sí son contractuales: no se mueven solos.
  for (const campo of ["corte", "pago", "limite"]) {
    const c = conHoy([marca(campo, "2025-01-01")], "2026-08-08").tarjeta[0].campos.find((x) => x.campo === campo);
    assert.equal(c.caduca_dias, null, `${campo} no debe caducar`);
    assert.equal(c.verificado, true, `${campo} de hace un año sigue verificado`);
    assert.equal(c.vencido, false);
  }
  assert.equal(CADUCA_DIAS["tarjeta.saldo"], 35);
});

test("ROJO — LA TASA SÍ CADUCA: una tasa de hace un año NO sigue valiendo", () => {
  // Este test antes afirmaba lo contrario, y era FALSO. Medido 2026-08-09 sobre 8 estados
  // reales de Amex: 5 tasas distintas en 8 meses, monótonas a la baja (ciclo de recortes
  // de Banxico 2026). Una tasa variable envejece igual que un saldo, y el orden de la
  // avalancha se apoya justamente en ella.
  assert.equal(CADUCA_DIAS["tarjeta.tasa"], 95);
  assert.equal(CADUCA_DIAS["prestamo.tasa"], 95);
  const vieja = conHoy([marca("tasa", "2025-01-01")], "2026-08-08").tarjeta[0].campos.find((x) => x.campo === "tasa");
  assert.equal(vieja.vencido, true);
  assert.equal(vieja.verificado, false, "vencida NO cuenta como verificada");
  const fresca = conHoy([marca("tasa", "2026-07-01")], "2026-08-08").tarjeta[0].campos.find((x) => x.campo === "tasa");
  assert.equal(fresca.verificado, true, "dentro del trimestre sigue valiendo");
});

test("sin `hoy` no se evalúa caducidad — no se inventa una fecha de referencia", () => {
  const c = estadoDeEntidad("tarjeta", TARJETAS, indexar([marca("saldo", "2020-01-01")]))[0]
    .campos.find((x) => x.campo === "saldo");
  assert.equal(c.vencido, false);
  assert.equal(c.dias_desde, null);
});

test("una salida con un campo VENCIDO deja de ser confiable, y dice por qué", () => {
  const verifs = TARJETAS.flatMap((t) => [
    { ...marca("saldo", "2026-05-01", "tarjeta", t.etiqueta) },
  ]);
  const e = conHoy(verifs, "2026-08-08");
  const c = confianzaDeSalida("estrategia-deuda:bola-de-nieve", e);
  assert.equal(c.confiable, false);
  assert.equal(c.n_vencidos, 2, "los dos saldos vencieron");
  assert.ok(c.faltan.every((f) => f.motivo === "vencido"));
});

test("resumen distingue vencido de nunca-verificado", () => {
  // saldo caduca a 35 días y tasa a 95: al 2026-08-08, una marca del 2026-05-01 vence
  // el saldo (99 días) y también la tasa (99 > 95). Los dos cuentan como vencidos.
  const e = conHoy([marca("saldo", "2026-05-01"), marca("tasa", "2026-05-01")], "2026-08-08");
  const r = resumen(e.tarjeta);
  assert.equal(r.vencidos, 2, "saldo y tasa caducan; con distinto plazo, pero caducan");
  const motivos = r.faltantes.map((f) => f.motivo);
  assert.ok(motivos.includes("vencido"));
  assert.ok(motivos.includes("nunca-verificado"));
});

// ─────────────────────────────────────────────────────────────────────────────
// Guarda de volumen: sqlite no puede escribir en todos lados.
// ─────────────────────────────────────────────────────────────────────────────
import { openLedger, escrituraSegura } from "./ledger.mjs";

test("escrituraSegura acepta un volumen que SÍ soporta sqlite", () => {
  assert.deepEqual(escrituraSegura(openLedger(":memory:")), { ok: true });
});

test("LA SONDA NO TOCA LA BASE REAL — usa un archivo de descarte aparte", () => {
  // La primera versión escribía `PRAGMA user_version` en el ledger para averiguar si
  // podía escribir, y sobre un volumen malo eso mismo dejaba el journal caliente que el
  // guard existía para evitar. Un guard que causa el daño que previene no es un guard.
  const db = openLedger(":memory:");
  db.exec("PRAGMA user_version = 7");
  db.exec("CREATE TABLE marca(x)");
  escrituraSegura(db);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 7, "no tocó la cabecera");
  assert.ok(db.prepare("SELECT 1 ok FROM sqlite_master WHERE name='marca'").get(), "no tocó el schema");
});

test("escrituraSegura acepta tanto la ruta como la conexión abierta", () => {
  assert.deepEqual(escrituraSegura(":memory:"), { ok: true });
  assert.deepEqual(escrituraSegura(openLedger(":memory:")), { ok: true });
  assert.deepEqual(escrituraSegura(null), { ok: true }, "sin volumen que probar, no bloquea");
});

test("'declarado' se REGISTRA pero NO verifica", () => {
  // El agujero real: `--fuente declarado` daba el mismo ✓ que un dato copiado del estado
  // de cuenta. Un número dicho de memoria no se vuelve confiable por pasar por un comando.
  const e = est([{ entidad: "tarjeta", etiqueta: "sint-A", campo: "tasa", fuente: "declarado", verificado_en: "2026-08-08" }]);
  const c = e.tarjeta[0].campos.find((x) => x.campo === "tasa");
  assert.equal(c.marcado, true, "queda registrado: alguien ya lo pensó");
  assert.equal(c.solo_declarado, true);
  assert.equal(c.verificado, false, "pero NO cuenta como verificado");
});

test("las tres fuentes documentales SÍ verifican", () => {
  for (const fuente of ["estado-de-cuenta", "portal", "contrato"]) {
    const e = est([{ entidad: "tarjeta", etiqueta: "sint-A", campo: "tasa", fuente, verificado_en: "2026-08-08" }]);
    assert.equal(e.tarjeta[0].campos.find((x) => x.campo === "tasa").verificado, true, fuente);
  }
});

test("una salida que depende de un campo SÓLO DECLARADO no es confiable, y dice por qué", () => {
  const verifs = TARJETAS.map((t) => ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo: "saldo", fuente: "declarado", verificado_en: "2026-08-08" }));
  const c = confianzaDeSalida("estrategia-deuda:bola-de-nieve", est(verifs));
  assert.equal(c.confiable, false);
  assert.equal(c.n_solo_declarados, 2);
  assert.ok(c.faltan.every((f) => f.motivo === "solo-declarado"));
});

test("resumen separa los tres motivos: nunca / declarado / vencido", () => {
  const e = conHoy([
    marca("tasa", "2026-08-08"),                                  // estado-de-cuenta → verifica
    { ...marca("limite", "2026-08-08"), fuente: "declarado" },     // sólo declarado
    marca("saldo", "2026-05-01"),                                 // vencido
  ], "2026-08-08");
  const r = resumen(e.tarjeta);
  assert.equal(r.declarados, 1);
  assert.equal(r.vencidos, 1);
  const motivos = new Set(r.faltantes.map((f) => f.motivo));
  assert.ok(motivos.has("solo-declarado") && motivos.has("vencido") && motivos.has("nunca-verificado"));
});

// ─────────────────────────────────────────────────────────────────────────────
// Retiro de entidades: dar de baja sin borrar, y que sobreviva a la re-proyección.
// ─────────────────────────────────────────────────────────────────────────────
import { migrate, leerTarjetas, retirarEntidad, reactivarEntidad, leerRetiradas, insertEstado } from "./ledger.mjs";
import { dirname as dn, join as jn } from "node:path";
import { fileURLToPath as f2u } from "node:url";
import { readFileSync as readFileSyncD9 } from "node:fs";
const MIGS = jn(dn(f2u(import.meta.url)), "..", "..", "db", "migrations");

function dbConTarjetas(etiquetas) {
  const db = openLedger(":memory:");
  migrate(db, MIGS);
  for (const e of etiquetas) {
    db.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?)")
      .run(e, -1000, 10000, "50", 10, 28, "s1");
  }
  return db;
}

test("una tarjeta retirada desaparece de las lecturas, pero NO se borra", () => {
  const db = dbConTarjetas(["viva", "fantasma"]);
  assert.equal(leerTarjetas(db).length, 2);
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "fantasma", motivo: "registro a medio llenar", retirada_en: "2026-08-08" });
  assert.deepEqual(leerTarjetas(db).map((t) => t.etiqueta), ["viva"]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tarjeta").get().n, 2, "la fila sigue en el modelo");
  assert.equal(leerTarjetas(db, { incluirRetiradas: true }).length, 2, "auditable cuando se pide");
});

test("EL PUNTO — el retiro SOBREVIVE a la re-proyección del modelo", () => {
  // El modelo se reconstruye desde las sesiones en cada set-*. Una columna `retirada`
  // sobre `tarjeta` se borraría; en su propia tabla, no.
  const db = dbConTarjetas(["viva", "fantasma"]);
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "fantasma", retirada_en: "2026-08-08" });
  db.exec("DELETE FROM tarjeta");                                    // simula la re-proyección
  for (const e of ["viva", "fantasma"]) {
    db.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?)")
      .run(e, -1000, 10000, "50", 10, 28, "s2");
  }
  assert.deepEqual(leerTarjetas(db).map((t) => t.etiqueta), ["viva"], "sigue retirada tras re-proyectar");
});

test("el retiro es REVERSIBLE", () => {
  const db = dbConTarjetas(["a", "b"]);
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "b", retirada_en: "2026-08-08" });
  assert.equal(leerTarjetas(db).length, 1);
  assert.equal(reactivarEntidad(db, { entidad: "tarjeta", etiqueta: "b" }), 1);
  assert.equal(leerTarjetas(db).length, 2);
  assert.equal(reactivarEntidad(db, { entidad: "tarjeta", etiqueta: "b" }), 0, "reactivar dos veces no explota");
});

test("una retirada deja de exigir verificación — por eso el tablero puede llegar a verde", () => {
  const db = dbConTarjetas(["viva", "fantasma"]);
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "fantasma", retirada_en: "2026-08-08" });
  const vivas = leerTarjetas(db);
  const verifs = vivas.flatMap((t) => ["corte", "pago"].map((campo) =>
    ({ entidad: "tarjeta", etiqueta: t.etiqueta, campo, fuente: "estado-de-cuenta", verificado_en: "2026-08-08" })));
  const e = { tarjeta: estadoDeEntidad("tarjeta", vivas, indexar(verifs), "2026-08-08"), prestamo: [] };
  assert.equal(confianzaDeSalida("calendario-pagos", e).confiable, true);
});

test("el retiro se DECLARA: queda consultable con su motivo y fecha", () => {
  const db = dbConTarjetas(["x"]);
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "x", motivo: "duplicada", retirada_en: "2026-08-08" });
  // node:sqlite devuelve filas con prototipo nulo; se normalizan antes de comparar.
  const filas = leerRetiradas(db, "tarjeta").map((r) => ({ ...r }));
  assert.deepEqual(filas, [{ etiqueta: "x", motivo: "duplicada", retirada_en: "2026-08-08" }]);
  assert.deepEqual(leerRetiradas(db, "prestamo"), []);
});

// ─── SPEC-F1§B2 — el registro cubre cuenta, gasto_fijo y evento (extensión de datos) ───

test("§B2-1: validarMarcado acepta cuenta.saldo; cuenta.tasa ⇒ campo-invalido (el vocabulario no se afloja)", () => {
  assert.equal(validarMarcado({ entidad: "cuenta", campo: "saldo", etiqueta: "bbva", fuente: "estado-de-cuenta", fecha: "2026-08-10" }).ok, true);
  const mal = validarMarcado({ entidad: "cuenta", campo: "tasa", etiqueta: "bbva", fuente: "estado-de-cuenta", fecha: "2026-08-10" });
  assert.equal(mal.ok, false);
  assert.ok(mal.errores.includes("campo-invalido"));
});

test("§B2-2: cuenta.saldo con marca de hace 40 días ⇒ vencido (caducidad tipo saldo)", () => {
  const idx = indexar([{ entidad: "cuenta", etiqueta: "bbva", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2026-07-01" }]);
  const e = estadoDeEntidad("cuenta", [{ etiqueta: "bbva" }], idx, "2026-08-10"); // 40 días
  assert.equal(e[0].campos[0].vencido, true);
  assert.equal(e[0].campos[0].verificado, false, "un saldo vencido no cuenta como verificado");
});

test("§B2-3: evento.deadline con marca de hace 400 días ⇒ NO vencido (estable, sin caducidad)", () => {
  const idx = indexar([{ entidad: "evento", etiqueta: "terreno", campo: "deadline", fuente: "contrato", verificado_en: "2025-07-01" }]);
  const e = estadoDeEntidad("evento", [{ etiqueta: "terreno" }], idx, "2026-08-10"); // >400 días
  assert.equal(e[0].campos[0].vencido, false);
  assert.equal(e[0].campos[0].verificado, true, "una fecha pactada no envejece");
});

test("§B2-4: marca de cuenta con fuente=declarado ⇒ verificado:false, solo_declarado:true", () => {
  const idx = indexar([{ entidad: "cuenta", etiqueta: "bbva", campo: "saldo", fuente: "declarado", verificado_en: "2026-08-10" }]);
  const e = estadoDeEntidad("cuenta", [{ etiqueta: "bbva" }], idx, "2026-08-10");
  assert.equal(e[0].campos[0].verificado, false);
  assert.equal(e[0].campos[0].solo_declarado, true);
});

test("§B2-5: resumen sobre las cinco entidades cuenta los campos nuevos en el denominador", () => {
  const idx = indexar([]);
  const estados = [
    ...estadoDeEntidad("tarjeta", [{ etiqueta: "t" }], idx, "2026-08-10"),
    ...estadoDeEntidad("prestamo", [{ etiqueta: "p" }], idx, "2026-08-10"),
    ...estadoDeEntidad("cuenta", [{ etiqueta: "c" }], idx, "2026-08-10"),
    ...estadoDeEntidad("gasto_fijo", [{ etiqueta: "g" }], idx, "2026-08-10"),
    ...estadoDeEntidad("evento", [{ etiqueta: "ev" }], idx, "2026-08-10"),
  ];
  const r = resumen(estados);
  // El total se DERIVA de CAMPOS: una entidad por cada una, así que el denominador es la suma
  // de sus campos. Escrito a mano, un campo nuevo en cualquiera de las cinco rompía esto en vez
  // de romper el cruce que SÍ tiene que atajarlo (formulario-nomina, guía↔MAPEO).
  // Los OPCIONALES (`CAMPOS_OPCIONALES`, p. ej. la mensualidad del contrato) no cuentan en filas
  // que no los traen: sin papel no hay hueco.
  const esperado = ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento"]
    .reduce((a, ent) => a + Object.keys(CAMPOS[ent]).filter((c) => !CAMPOS_OPCIONALES.has(`${ent}.${c}`)).length, 0);
  assert.equal(r.total, esperado, "el denominador es la suma de los campos de las cinco entidades");
  assert.ok(r.faltantes.some((f) => f.entidad === "cuenta" && f.campo === "saldo"));
  assert.ok(r.faltantes.some((f) => f.entidad === "gasto_fijo" && f.campo === "monto"));
  assert.ok(r.faltantes.some((f) => f.entidad === "evento" && f.campo === "deadline"));
});

// ─── SPEC-F1§B3 — el item "no cubrible" se CIERRA con COBERTURA, no se maquilla ───

const V_FRESCA = "estado-de-cuenta";

test("§B3-1: 1 cuenta sin marca ⇒ su campo entra a faltantes (denominador crece), NO a un limbo", () => {
  const r = resumenDeTodo({ cuenta: [{ etiqueta: "bbva" }] }, indexar([]), "2026-08-10");
  assert.ok(r.faltantes.some((f) => f.entidad === "cuenta" && f.campo === "saldo"), "cuenta.saldo se cuenta como nunca-verificado");
  assert.ok(r.total >= 1, "el campo entra al denominador — es cobertura, no un aviso aparte");
});

test("§B3-2: gasto_fijo.monto y evento.deadline sin marca ⇒ ambos entran a faltantes", () => {
  const r = resumenDeTodo({ gasto_fijo: [{ etiqueta: "renta" }], evento: [{ etiqueta: "terreno" }] }, indexar([]), "2026-08-10");
  assert.ok(r.faltantes.some((f) => f.entidad === "gasto_fijo" && f.campo === "monto"));
  assert.ok(r.faltantes.some((f) => f.entidad === "evento" && f.campo === "deadline"));
});

test("§B3-3: TODO marcado con fuente que verifica y fecha fresca ⇒ verificados == total (denominador nuevo)", () => {
  const hoy = "2026-08-10";
  const marcas = [
    { entidad: "cuenta", etiqueta: "bbva", campo: "saldo", fuente: V_FRESCA, verificado_en: hoy },
    { entidad: "gasto_fijo", etiqueta: "renta", campo: "monto", fuente: "contrato", verificado_en: hoy },
    { entidad: "evento", etiqueta: "terreno", campo: "deadline", fuente: "contrato", verificado_en: hoy },
  ];
  const r = resumenDeTodo(
    { cuenta: [{ etiqueta: "bbva" }], gasto_fijo: [{ etiqueta: "renta" }], evento: [{ etiqueta: "terreno" }] },
    indexar(marcas), hoy,
  );
  assert.equal(r.total, 3);
  assert.equal(r.verificados, 3, "las tres entidades nuevas SON verificables — verde real");
});

test("SPEC-PL§E3 · un `ingreso` en modalidad `modelo` NO exige verificar el NETO (campo imposible, aviso imposible)", () => {
  const filas = [{ etiqueta: "titular", modalidad: "modelo", bruto_centavos: 5000000, neto_centavos: null,
    dia_pago: 15, inicio: null, aguinaldo_dias: null, dias_vacaciones: null, prima_vacacional_pct: null }];
  const est = estadoDeEntidad("ingreso", filas, indexar([]), "2026-09-05")[0];
  const campos = est.campos.map((c) => c.campo);
  assert.deepEqual(campos, ["bruto", "dia_pago"], `sólo los campos PRESENTES cuentan: ${campos.join(",")}`);
  assert.ok(!campos.includes("neto"), "una fila `modelo` jamás va a tener neto: exigirlo sería un aviso que nadie puede satisfacer");
  assert.equal(est.campos.every((c) => c.verificado === false), true, "presente y sin marca = NO verificado (la ausencia sigue siendo el default inseguro)");
});

test("SPEC-PL§E3 · `recibo-nomina` VERIFICA el campo presente; `declarado` sólo lo registra", () => {
  const filas = [{ etiqueta: "pareja", modalidad: "observado", neto_centavos: 3900000 }];
  const conRecibo = estadoDeEntidad("ingreso", filas, indexar([
    { entidad: "ingreso", etiqueta: "pareja", campo: "neto", fuente: "recibo-nomina", verificado_en: "2026-09-01" },
  ]), "2026-09-05")[0];
  assert.equal(conRecibo.campos.find((c) => c.campo === "neto").verificado, true);
  const conPalabra = estadoDeEntidad("ingreso", filas, indexar([
    { entidad: "ingreso", etiqueta: "pareja", campo: "neto", fuente: "declarado", verificado_en: "2026-09-01" },
  ]), "2026-09-05")[0];
  const neto = conPalabra.campos.find((c) => c.campo === "neto");
  assert.equal(neto.verificado, false, "el form de nómina es palabra de una persona, no documento");
  assert.equal(neto.solo_declarado, true);
});

test("§B3-4 + SPEC-PL§E3 + documentos: ENTIDADES_VERIFICABLES cubre las OCHO", () => {
  // El denominador crece con cada entidad que gana campos verificables. Recortar la lista
  // sube el % sin verificar nada: es el maquillaje que §B3 prohíbe.
  assert.deepEqual(ENTIDADES_VERIFICABLES, ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"]);
});

// ─── el saldo de un estado de cuenta entra como OBSERVACIÓN de su papel (I6, recibo 0401) ───
//
// La regla que manda sobre todas: UN PDF MAL LEÍDO NO ES UN ESTADO DE CUENTA. Si la
// extracción no está segura, el estado NO aporta su saldo — se queda pendiente. Cada test de
// abajo es un borde por el que un dato de confianza dudosa podría colarse con ✓ propio. Qué se
// usa y qué ✓ le toca ya no lo decide esta compuerta: lo decide el resolvedor (CIRCUITO, abajo).

// El caso feliz COMPLETO, en un solo lugar. Cada test rojo cambia UN campo: así el test
// nombra exactamente el borde que sostiene, y no hay forma de que pase por otra razón.
const ESTADO_OK = {
  tarjetas: [{ etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: 123456 }],
  institucion: "amex/Amex2",
  periodo: "2026-08",
  totales: { verificable: true, saldo_cierre: 123456 },
  cuadre: { verificable: true, ok: true, n: 42 },
  lectura: "texto",
  hoy: "2026-08-20",
  // D9 — lo que el PERFIL declara que es su cierre. Acá "total": el cierre ES la deuda, así que
  // la comparación es contra el cierre tal cual (los bordes de "pngi" tienen sus propios tests).
  cierreEs: "total",
};
const conEstado = (delta) => observacionDeSaldoDesdeEstado({ ...ESTADO_OK, ...delta });

test("auto-verificación: cierre verificable + cuadre verde + carpeta declarada ⇒ observación del papel", () => {
  const r = conEstado({});
  assert.equal(r.ok, true);
  assert.equal(r.etiqueta, "sint-A");
  assert.deepEqual(r.observacion, {
    entidad: "tarjeta", etiqueta: "sint-A", campo: "saldo", valor: "123456", canal: "documento",
    fuente: "estado-de-cuenta", efectivo_en: "2026-08-01", evidencia: null, origen: "lectura",
  });
});

test("auto-verificación: la observación es GUARDABLE y su ✓ es la marca automática de siempre", () => {
  const { observacion } = conEstado({});
  const o = { ...observacion, clave: "sint-a", autor: "titular:mac", capturado_en: "2026-08-20T10:00:00Z", id: 1 };
  assert.deepEqual(validarObservacion(o), { ok: true, errores: [] });
  const marca = marcaDeDato({ entidad: "tarjeta", campo: "saldo", ...resolverDato({ observaciones: [o] }) });
  assert.deepEqual(marca, { fuente: "estado-de-cuenta", verificado_en: "2026-08-01", nota: "auto: estado de cuenta 2026-08" });
  assert.deepEqual(validarMarcado({ entidad: "tarjeta", etiqueta: "sint-A", campo: "saldo", ...marca, fecha: marca.verificado_en }), { ok: true, errores: [] });
  assert.ok(FUENTES_QUE_VERIFICAN.has(marca.fuente), "la fuente de la marca automática tiene que VERIFICAR");
});

test("auto-verificación: la institución se compara sin caso ni espacios de más", () => {
  assert.equal(conEstado({
    tarjetas: [{ etiqueta: "sint-A", institucion: "AMEX/Amex2 ", saldo_centavos: 123456 }],
    institucion: " amex/amex2",
  }).ok, true);
});

// ── EL BORDE PELIGROSO: extracción de confianza dudosa NO verifica ──────────────────────

test("BORDE: el descuadre-explicable §B10 se INGIERE pero NO verifica — jamás verde liso", () => {
  // Este es el caso que de verdad ocurre: 4 de los 8 estados amex bendecidos NO cuadran por
  // diseño (MSI diferidos fuera de nuevos_cargos) y ENTRAN al ledger, tipificados. Entrar y
  // certificar son cosas distintas: un documento cuya lectura el propio repo declara
  // "TIPIFICADA, jamás verde liso" no puede poner un ✓ sobre el saldo del modelo.
  const r = conEstado({ cuadre: { verificable: true, ok: false, direccion: "sobra", n: 42 } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "extraccion-no-cuadra");
});

test("BORDE: cuadre NO-VERIFICABLE ⇒ no verifica (totales.verificable NO es evidencia de lectura)", () => {
  // `totales.verificable` sólo dice "encontré las etiquetas del bloque de totales". El juez
  // de si el PDF se leyó bien es el cuadre. Sin cuadre verde no hay certificación.
  const r = conEstado({ cuadre: { verificable: false, motivo: "sin-totales" } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "cuadre-ausente");
});

test("BORDE: sin cuadre en absoluto ⇒ fail-closed, no se asume verde", () => {
  const r = conEstado({ cuadre: undefined });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "cuadre-ausente");
});

test("un estado de IMAGEN que cuadra confirma el saldo igual que uno de texto (FIC-17 pieza 4, imagen=todo)", () => {
  const texto = conEstado({ lectura: "texto" });
  const imagen = conEstado({ lectura: "ocr" });
  assert.equal(imagen.ok, true, imagen.motivo);
  assert.deepEqual(imagen, texto);
});

test("BORDE: un estado de IMAGEN que NO cuadra no confirma nada — el juez es el cuadre, no la capa", () => {
  const r = conEstado({ lectura: "ocr", cuadre: { verificable: true, ok: false } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "extraccion-no-cuadra");
});

test("BORDE: sin declarar por dónde entró el documento ⇒ fail-closed", () => {
  const r = conEstado({ lectura: undefined });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "lectura-no-declarada");
});

test("auto-verificación: sin totales verificables NO hay marca — un PDF mal leído no es un estado", () => {
  const r = conEstado({ totales: { verificable: false, motivo: "totales-incompletos" } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "totales-no-verificables");
});

test("auto-verificación: sin saldo de cierre NO hay marca", () => {
  const r = conEstado({ totales: { verificable: true, saldo_cierre: null } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-saldo-cierre");
});

// ── el sello lleva la fecha del ESTADO, no la de la ingesta ─────────────────────────────

test("BORDE: el sello se fecha con el ESTADO — un backlog viejo no se sella con la frescura de hoy", () => {
  assert.equal(fechaDeEstado("2026-08"), "2026-08-01");
  assert.equal(fechaDeEstado("2026-8"), null);
  assert.equal(fechaDeEstado(null), null);
  assert.equal(conEstado({}).observacion.efectivo_en, "2026-08-01", "el papel NO puede llevar la fecha de la ingesta");
});

test("BORDE: un estado más viejo que la caducidad de tarjeta.saldo NO aporta nada", () => {
  // Su cierre ya no es el saldo de hoy: ingerir el estado de marzo no puede abrir una pregunta ni
  // llenar un hueco con el saldo de marzo. Un tablero abierto con el saldo de marzo es peor que
  // uno cerrado.
  const r = conEstado({ periodo: "2026-03", tarjetas: ESTADO_OK.tarjetas, hoy: "2026-08-20" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "estado-fuera-de-vigencia");
  assert.ok(CADUCA_DIAS["tarjeta.saldo"] > 0, "la vigencia sale de CADUCA_DIAS, no de un número suelto acá");
});

test("BORDE: el periodo del estado no puede ser posterior a hoy", () => {
  const r = conEstado({ periodo: "2026-12", hoy: "2026-08-20" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "estado-en-el-futuro");
});

test("auto-verificación: periodo mal formado ⇒ no hay con qué fechar el sello", () => {
  assert.equal(conEstado({ periodo: "agosto" }).motivo, "periodo-invalido");
});

test("auto-verificación: sin `hoy` usable ⇒ fail-closed (la función es pura, el reloj lo pone el llamador)", () => {
  assert.equal(conEstado({ hoy: undefined }).motivo, "hoy-invalido");
});

// ── a QUÉ tarjeta (la comparación con el modelo es del resolvedor, CIRCUITO abajo) ──────────

test("I6: la compuerta ya NO compara contra el modelo — observa lo que el papel dice y el resolvedor decide", () => {
  const r = conEstado({
    tarjetas: [{ etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: 100000 }],
    totales: { verificable: true, saldo_cierre: 99999 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.observacion.valor, "99999", "el valor es el del PAPEL, no el del modelo");
});

test("auto-verificación: sin tarjeta que declare la institución NO se adivina la etiqueta", () => {
  const r = conEstado({ tarjetas: [{ etiqueta: "sint-A", institucion: "bbva", saldo_centavos: 123456 }] });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-tarjeta-para-institucion");
});

test("auto-verificación: dos tarjetas para la misma carpeta ⇒ ambiguo, no se adivina", () => {
  const r = conEstado({
    tarjetas: [
      { etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: 123456 },
      { etiqueta: "sint-B", institucion: "amex/Amex2", saldo_centavos: 123456 },
    ],
  });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "institucion-ambigua");
});

test("I6: una tarjeta SIN saldo en el modelo recibe la observación (C01: sólo el papel decide)", () => {
  const r = conEstado({ tarjetas: [{ etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: null }] });
  assert.equal(r.ok, true);
  assert.equal(r.observacion.valor, "123456");
});

test("auto-verificación: sin institución no hay a quién atar la marca", () => {
  assert.equal(conEstado({ institucion: "  " }).motivo, "institucion-ausente");
});

// ── D9: `tarjeta.saldo` es la DEUDA TOTAL, y el cierre crudo NO siempre lo es ──────────────
//
// SPEC-finanzas§calendario-pagos (ENMIENDA 2026-10-06). En un perfil que cierra en «pago para no
// generar intereses» (`cierreEs: "pngi"`), el cierre es lo REVOLVENTE: comparar `tarjeta.saldo`
// contra él certificaba como deuda un número que no lo es, y la regla 1 le volvía a restar el
// diferido. La comparación es contra la deuda total que deriva `tresNumeros`.

test("D9: en un perfil `pngi` lo observado es cierre + a meses (la deuda total), jamás el cierre CRUDO", () => {
  const r = conEstado({
    cierreEs: "pngi",
    totales: { verificable: true, saldo_cierre: 123456, saldo_a_meses: 4000 },
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.observacion.valor, String(123456 + 4000), "el cierre crudo era lo revolvente");
});

test("D9: en un perfil `pngi` SIN el a meses medido no hay deuda total ⇒ NO marca (un NULL no es cero)", () => {
  const r = conEstado({ cierreEs: "pngi", totales: { verificable: true, saldo_cierre: 123456 } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "diferido-no-medido");
  assert.equal(r.etiqueta, "sint-A");
});

test("D9: en un perfil `total` el cierre ES la deuda — el a meses no hace falta y no se suma", () => {
  const r = conEstado({ cierreEs: "total", totales: { verificable: true, saldo_cierre: 123456, saldo_a_meses: 4000 } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.observacion.valor, "123456");
});

test("D9: sin `cierreEs` declarado ⇒ fail-closed, NO hay default (no se adivina qué es el cierre)", () => {
  for (const cierreEs of [undefined, null, "", "deuda", "PNGI"]) {
    const r = conEstado({ cierreEs });
    assert.equal(r.ok, false, String(cierreEs));
    assert.equal(r.motivo, "perfil-sin-cierre-declarado", String(cierreEs));
  }
});

test("D9: la ingesta le pasa `cierreEs` DESDE EL PERFIL, no una constante (sintaxis)", () => {
  const src = readFileSyncD9(jn(dn(f2u(import.meta.url)), "..", "ingesta-pdf.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  const i = src.indexOf("observacionDeSaldoDesdeEstado(");
  const llamada = src.slice(i, src.indexOf("});", i) + 3);
  assert.match(llamada, /\bcierreEs\s*:\s*perfil\.cierreEs\b/,
    "la ingesta tiene que pasar lo que el PERFIL declara; un literal certificaría lo revolvente como deuda en otro emisor");
});

test("LEAK-SAFE: una negativa no lleva monto, y en la positiva el único monto viaja DENTRO de la observación", () => {
  // La función VE el monto del cierre y el del modelo: el de modelo jamás sale, y el del papel sólo
  // dentro de `observacion.valor` (que va al libro); lo que la ingesta imprime es etiqueta,
  // motivo y estado resuelto.
  const negativas = [
    conEstado({ cuadre: { verificable: true, ok: false, direccion: "sobra", delta_centavos: 777777 } }),
    conEstado({ periodo: "2026-03" }),
    conEstado({ cierreEs: "pngi", totales: { verificable: true, saldo_cierre: 99999 } }),
  ];
  for (const r of negativas) {
    const txt = JSON.stringify(r);
    for (const monto of ["123456", "99999", "777777"]) assert.ok(!txt.includes(monto), `una negativa dejó escapar un monto: ${txt}`);
  }
  const { observacion, ...resto } = conEstado({ tarjetas: [{ etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: 100000 }] });
  assert.ok(!JSON.stringify(resto).includes("123456") && !JSON.stringify({ observacion, resto }).includes("100000"));
  assert.equal(observacion.valor, "123456");
});

// ── la compuerta de render NO se debilita: `declarado` sigue sin verificar ──────────────

test("las fuentes incluyen la póliza; `declarado` sigue SIN verificar", () => {
  // La ingesta de estados no agregó ninguna. Las dos nuevas las agrega SPEC-PL§E3 y son
  // DOCUMENTO (papel del patrón), así que verifican igual que un estado de cuenta.
  assert.deepEqual([...FUENTES].sort(), ["carta-oferta", "contrato", "declarado", "estado-de-cuenta", "poliza", "portal", "recibo-nomina"]);
  assert.deepEqual([...FUENTES_QUE_VERIFICAN].sort(), ["carta-oferta", "contrato", "estado-de-cuenta", "poliza", "portal", "recibo-nomina"]);
  assert.equal(FUENTES_QUE_VERIFICAN.has("declarado"), false, "`declarado` NO verifica — ratificado, y el form de nómina entra por ahí");
});

// ─────────────────────────────────────────────────────────────────────────────
// EL CIERRE DEL CIRCUITO: de la ingesta al panel del tablero, sobre un ledger real
// en :memory:. Las pruebas de arriba fijan la DECISIÓN; ésta fija que la decisión
// llegue hasta donde se ve — que la marca escrita sea la que `estadoDeEntidad`
// lee, y que un documento dudoso deje el campo pendiente de verdad.
// ─────────────────────────────────────────────────────────────────────────────
import { aplicarObservaciones, leerVerificaciones, leerObservacionesDato } from "./ledger.mjs";
import { resolverDato, marcaDeDato, validarObservacion } from "./dato-resolucion.mjs";

function ledgerConTarjeta({ institucion, saldo_centavos }) {
  const db = openLedger(":memory:");
  migrate(db, MIGS);
  db.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?)")
    .run("sint-A", saldo_centavos, 1000000, "43.7", 11, 16, institucion, "s1");
  return db;
}
// La ingesta, sin la ingesta: los tres pasos que el CLI encadena, y nada más.
function ingerir(db, delta) {
  const r = observacionDeSaldoDesdeEstado({
    tarjetas: leerTarjetas(db), institucion: "amex/Amex2", periodo: "2026-08",
    totales: { verificable: true, saldo_cierre: 123456 },
    cuadre: { verificable: true, ok: true, n: 42 }, lectura: "texto", hoy: "2026-08-20",
    cierreEs: "total",
    ...delta,
  });
  if (!r.ok) return r;
  const a = aplicarObservaciones(db, [{ ...r.observacion, autor: "titular:mac", capturado_en: `${delta.capturado ?? "2026-08-20T10:00:00"}Z` }]);
  return { ...r, estado: a.estado };
}
const saldoDe = (db, hoy) =>
  estadoDeEntidad("tarjeta", leerTarjetas(db), indexar(leerVerificaciones(db)), hoy)[0].campos.find((c) => c.campo === "saldo");

test("CIRCUITO: el saldo de un estado limpio NACE verificado y el panel lo ve verificado", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 123456 });
  assert.equal(saldoDe(db, "2026-08-20").verificado, false, "antes de ingerir, pendiente (fail-closed por ausencia)");
  assert.equal(ingerir(db, {}).ok, true);
  const c = saldoDe(db, "2026-08-20");
  assert.equal(c.verificado, true);
  assert.equal(c.fuente, "estado-de-cuenta");
  assert.equal(c.verificado_en, "2026-08-01", "la marca lleva la fecha del ESTADO");
  assert.equal(c.vencido, false);
  // Y el panel del tablero que depende de tarjeta.saldo deja de faltarle este campo.
  const estados = { tarjeta: estadoDeEntidad("tarjeta", leerTarjetas(db), indexar(leerVerificaciones(db)), "2026-08-20") };
  const conf = confianzaDeSalida("tablero:deuda-tarjetas", estados);
  assert.equal(conf.faltan.filter((f) => f.campo === "saldo").length, 0, "el saldo dejó de ser lo que cierra el panel");
});

test("CIRCUITO D1 (recibo 0423): lo que dices que debes hoy cuenta ya; el estado de antes no lo discute y el que lo cubre (por su CORTE) sí", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 500000 }); // corte 11
  const dicho = aplicarObservaciones(db, [{ entidad: "tarjeta", etiqueta: "sint-A", campo: "saldo", valor: "80000", canal: "usuario", fuente: "declarado",
    efectivo_en: "2026-08-05", evidencia: null, autor: "titular:mac", capturado_en: "2026-08-05T10:00:00Z", origen: "respuesta" }]);
  assert.equal(dicho.estado, "declarada");
  assert.equal(leerTarjetas(db)[0].saldo_centavos, 80000, "cuenta desde ya: es la cifra del modelo");
  assert.equal(saldoDe(db, "2026-08-05").fuente, "declarado", "sin ✓: tu palabra");
  // El estado de julio (cortó el 11 jul), cargado después: es de ANTES de lo que dijiste. No lo discute.
  const jul = ingerir(db, { periodo: "2026-07", hoy: "2026-08-04", totales: { verificable: true, saldo_cierre: 510000 }, capturado: "2026-08-06T10:00:00" });
  assert.equal(jul.estado, "ajuste");
  assert.equal(leerTarjetas(db)[0].saldo_centavos, 80000);
  // El de agosto se fecha con el día 1 de su periodo; con el corte de la tarjeta (11) es del 11 ago:
  // ya cubre lo que dijiste el 5 y dice otra cosa. Sin el corte, el 1 ago parecería de antes y callaría.
  const ago = ingerir(db, { periodo: "2026-08", hoy: "2026-08-20", totales: { verificable: true, saldo_cierre: 95000 }, capturado: "2026-08-20T10:00:00" });
  assert.equal(ago.estado, "diferencia");
  assert.equal(leerTarjetas(db)[0].saldo_centavos, 80000, "no cambia sin que elijas");
});

test("CIRCUITO: un estado que NO cuadra ingiere pero deja el saldo PENDIENTE — el panel sigue cerrado", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 123456 });
  const r = ingerir(db, { cuadre: { verificable: true, ok: false, direccion: "sobra", n: 42 } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "extraccion-no-cuadra");
  assert.deepEqual(leerVerificaciones(db), [], "no se escribió NADA en `verificacion`");
  assert.deepEqual(leerObservacionesDato(db), [], "ni una observación: un PDF que no cuadra no aporta su saldo");
  assert.equal(saldoDe(db, "2026-08-20").verificado, false, "el campo se queda pendiente, que es el punto entero");
});

test("CIRCUITO: un estado de backlog NO pisa una marca fresca con una muerta", () => {
  // `marcarVerificacion` es un upsert ciego: sin la guarda de vigencia, re-ingerir el estado
  // de marzo sobrescribiría el ✓ de agosto y el panel se cerraría solo. Peor todavía sin la
  // guarda de fecha: lo sobrescribiría con ✓ de HOY sobre el saldo de marzo.
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 123456 });
  ingerir(db, {});
  assert.equal(saldoDe(db, "2026-08-20").verificado_en, "2026-08-01");
  const viejo = ingerir(db, { periodo: "2026-03" });
  assert.equal(viejo.ok, false);
  assert.equal(viejo.motivo, "estado-fuera-de-vigencia");
  assert.equal(saldoDe(db, "2026-08-20").verificado_en, "2026-08-01", "la marca fresca sobrevivió al backlog");
});

test("CIRCUITO: una tarjeta sin `institucion` declarada no se auto-verifica, y no rompe nada", () => {
  const db = ledgerConTarjeta({ institucion: null, saldo_centavos: 123456 });
  assert.equal(ingerir(db, {}).motivo, "sin-tarjeta-para-institucion");
  assert.equal(saldoDe(db, "2026-08-20").verificado, false);
});

// ── I6 (recibo 0401): la lectura aceptada pasa por la MISMA puerta que todo lo demás ─────────────
const saldoDelModelo = (db) => leerTarjetas(db)[0].saldo_centavos;
const estadosDeObs = (db) => leerObservacionesDato(db).map((o) => `${o.canal}|${o.origen}|${o.efectivo_en ?? "-"}`);

test("CIRCUITO I6: lo de antes SIN procedencia no es tu respuesta ⇒ el papel decide y lo de antes queda como historia", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 100000 });
  const r = ingerir(db, {});
  assert.equal(r.estado, "documento", "no se fabrica que el valor viejo fuera una respuesta tuya");
  assert.equal(saldoDelModelo(db), 123456, "la ficha queda al día al cargar el estado");
  assert.equal(saldoDe(db, "2026-08-20").verificado_en, "2026-08-01");
  assert.deepEqual(estadosDeObs(db), ["no-documentado|historico|-", "documento|lectura|2026-08-01"], "lo de antes entra con su procedencia real");
});

test("CIRCUITO I6: el papel contradice TU respuesta ⇒ diferencia (D1 = a), el saldo NO cambia y no hay ✓", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 100000 });
  db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en, nota) VALUES ('tarjeta','sint-A','saldo','declarado','2026-08-10',NULL)").run();
  const r = ingerir(db, {});
  assert.equal(r.estado, "diferencia", "tu palabra no se pisa en silencio: se pregunta");
  assert.equal(saldoDelModelo(db), 100000);
  assert.equal(saldoDe(db, "2026-08-20").verificado, false, "una diferencia cierra la confianza");
  assert.deepEqual(leerVerificaciones(db), [], "ni el ✓ del papel ni el `declarado`: la diferencia queda sin marca");
});

test("CIRCUITO I6: un estado MÁS RECIENTE avanza el saldo (la ficha queda al día al cargarlo); reingerirlo no cambia nada", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 123456 });
  assert.equal(ingerir(db, {}).estado, "confirmada", "coincide con lo de antes: lo confirma, con el ✓ del papel");
  const sep = { periodo: "2026-09", hoy: "2026-09-20", totales: { verificable: true, saldo_cierre: 150000 }, capturado: "2026-09-20T10:00:00" };
  assert.equal(ingerir(db, sep).estado, "documento");
  assert.equal(saldoDelModelo(db), 150000, "el papel más reciente por la fecha del HECHO avanza (C10)");
  assert.equal(saldoDe(db, "2026-09-20").verificado_en, "2026-09-01");
  const antes = { obs: leerObservacionesDato(db).length, marcas: leerVerificaciones(db) };
  assert.equal(ingerir(db, { ...sep, capturado: "2026-09-21T10:00:00" }).estado, "documento", "reingerir el mismo estado no reabre nada");
  assert.equal(saldoDelModelo(db), 150000);
  assert.deepEqual(leerVerificaciones(db), antes.marcas, "idempotente: misma marca");
  assert.equal(leerObservacionesDato(db).length, antes.obs + 1, "la repetición queda como historia, append-only");
});

test("CIRCUITO I6: el backfill tardío (un estado más viejo, aún vigente) NO pisa el dato reciente", () => {
  const db = ledgerConTarjeta({ institucion: "amex/Amex2", saldo_centavos: 150000 });
  ingerir(db, { periodo: "2026-09", hoy: "2026-09-20", totales: { verificable: true, saldo_cierre: 150000 } });
  const r = ingerir(db, { periodo: "2026-08", hoy: "2026-09-02", totales: { verificable: true, saldo_cierre: 123456 }, capturado: "2026-09-21T10:00:00" });
  assert.equal(r.ok, true, "agosto sigue vigente el 2 de septiembre: entra como observación");
  assert.equal(r.estado, "confirmada", "queda como historia (C09): el estado y la selección siguen siendo los de septiembre");
  assert.equal(leerObservacionesDato(db).at(-1).efectivo_en, "2026-08-01", "agosto quedó guardado, como historia");
  assert.equal(saldoDelModelo(db), 150000);
  assert.equal(saldoDe(db, "2026-09-20").verificado_en, "2026-09-01", "la carga tardía no rejuvenece ni re-fecha el ✓");
});
