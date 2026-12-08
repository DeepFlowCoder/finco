// Un HOGAR SINTÉTICO para el «Tablero del hogar»: el esquema REAL (las migraciones del repo) con
// datos INVENTADOS de punta a punta. Etiquetas, montos, fechas y personas son de prueba; ningún
// valor sale de `data/`. Lo usan `scripts/lib/tablero-hogar.test.mjs` y la medición en navegador
// (`tests/herramientas/tablero-hogar-sintetico.mjs`).
//
// Variantes (cada una existe para que UN hueco sea observable):
//   · completo   — tarjetas verificadas, préstamos (uno marcado prioritario), un ingreso quincenal,
//                  tres meses completos de gasto, actividad PROVISIONAL del mes en curso y fotos de
//                  la deuda (snapshots) en los meses anteriores.
//   · sin-ingreso      — igual, sin registro de ingreso: la línea de ingreso y lo que sobra son huecos.
//   · sin-actividad    — sin movimientos del mes en curso: el rango del día es un hueco con su razón.
//   · sin-snapshots    — sin fotos de la deuda: el cambio y la serie medida son huecos.
//   · vacio            — sólo el esquema con UN participante: todo lo que depende de datos es hueco.
//   · metas            — la completa más una cuenta de ahorro verificada y CINCO metas con la cadena
//                        (M1/M2): dos que comparten la cuenta en cascada y piden aporte, una sin
//                        objetivo, una en espera de otra y una pausada (`METAS_SINT`).
//   · falta-dato       — la de `metas` con un «falta dato» de cada cosa que «Tu registro» completa
//                        (recibo 0313): los préstamos sin día de pago (como en todas), la tarjeta
//                        `Beta sint` sin día de pago y la cuenta `Ahorro sint` sin saldo (sin marca).
//   · limites          — la de `categorias` con los cinco límites propios de `LIMITES_SINT` en octubre:
//                        dos pasados, dos cerca y uno dentro (los avisos del teléfono, FC-Entry 058).

import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** El día de los tests (el mismo «hoy» que ya usan las pruebas de pagos). */
export const HOY = "2026-10-06";

/**
 * Las metas de la variante `metas` (inventadas): `[etiqueta, objetivo, plazo, orden, depende_de,
 * estado, cuenta]`. La cuenta `Ahorro sint` (saldo de 3,000.00 verificado) llena en cascada a
 * `Colchon sint` (3,000 de 6,000) y deja 0 a `Viaje sint`; las dos piden aporte antes del mes libre.
 * `Depto sint` espera a quedar libre de deudas (M5, D7 = a): su fecha sale del abono que se libera.
 */
export const METAS_SINT = [
  ["Colchon sint", 600000, "2027-03", 1, null, "activa", "Ahorro sint"],
  ["Viaje sint", 300000, "2027-12", 2, null, "activa", "Ahorro sint"],
  ["Casa sint", null, null, 3, null, "activa", null],
  ["Auto sint", 200000, "2028-06", 4, "Viaje sint", "activa", null],
  ["Pausa sint", 100000, "2027-06", 5, null, "pausada", null],
  ["Depto sint", 76100000, null, 6, "libre-de-deudas", "activa", null],
];

/**
 * Los límites de la variante `limites` (inventados): `[categoría, centavos]`, vigentes desde octubre.
 * Contra lo gastado en octubre: viajes 2,600 de 2,000 y entretenimiento 600 de 500 (pasados),
 * restaurantes 900 de 1,000 y combustible 700 de 800 (cerca), compras 0 de 600 (dentro).
 */
export const LIMITES_SINT = [
  ["gasto.viajes", 200000], ["gasto.entretenimiento", 50000], ["gasto.restaurantes", 100000],
  ["gasto.combustible", 80000], ["gasto.compras", 60000],
];

/** Un texto que NO puede aparecer en ninguna página: si sale, algo dibujó la descripción cruda. */
export const CENTINELA_DESC = "DESCRIPCION CENTINELA QZW";

export async function sembrarHogar(ruta, { raiz, variante = "completo" } = {}) {
  const L = await import(pathToFileURL(join(raiz, "scripts", "lib", "ledger.mjs")).href);
  const db = L.openLedger(ruta);
  L.migrate(db, join(raiz, "db", "migrations"));
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  if (variante === "vacio") { db.close(); return ruta; }
  const conCategorias = variante === "categorias" || variante === "limites";

  const tarjeta = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, pago_minimo_centavos, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?)");
  tarjeta.run("Alfa sint", 1, 900000, 3000000, "48", 5, 9, "bbva", 45000, "s1");
  tarjeta.run("Beta sint", 1, 400000, 2000000, "36", 20, 11, "santander/Beta", 20000, "s1");
  const prestamo = db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)");
  prestamo.run("Familiar sint", 1, 1200000, "24", "0", 1, "s1");
  prestamo.run("Nomina sint", 1, 2400000, "30", "14", 0, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, sesion_id) VALUES (?,?,?,?)").run("Renta sint", 1100000, "gasto-real", "s1");
  if (variante === "metas" || variante === "falta-dato") {
    db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)").run("Ahorro sint", "banco-sint", 300000, "s1");
    db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)").run("cuenta", "Ahorro sint", "saldo", "estado-de-cuenta", "2026-10-01");
    const meta = db.prepare("INSERT INTO meta (etiqueta, descripcion, target_centavos, deadline, orden, depende_de, estado, cuenta, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
    for (const [etq, target, plazo, orden, dep, estado, cuenta] of METAS_SINT) meta.run(etq, null, target, plazo, orden, dep, estado, cuenta, "s1");
  }
  if (variante !== "sin-ingreso") {
    db.prepare("INSERT INTO ingreso (etiqueta, modalidad, neto_centavos, periodicidad_pago, dia_pago, dia_pago_2, sesion_id) VALUES (?,?,?,?,?,?,?)")
      .run("Uno", "observado", 6000000, "quincenal", 10, 25, "s1");
  }

  // Marcas de verificación: todo lo de las tarjetas y los préstamos, fresco (la compuerta abre).
  const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  for (const etq of ["Alfa sint", "Beta sint"]) {
    for (const campo of ["saldo", "tasa"]) marca.run("tarjeta", etq, campo, "estado-de-cuenta", "2026-10-01");
    for (const campo of ["corte", "pago", "limite"]) marca.run("tarjeta", etq, campo, "contrato", "2026-09-01");
  }
  for (const etq of ["Familiar sint", "Nomina sint"]) for (const campo of ["monto", "plazo", "tasa"]) marca.run("prestamo", etq, campo, "contrato", HOY);

  // Tres meses COMPLETOS de gasto en una tarjeta, y su aserción con el diferido medido.
  const meses = ["2026-07", "2026-08", "2026-09"];
  meses.forEach((periodo, k) => {
    const sha = `${"abc"[k]}`.repeat(64);
    const e = L.insertEstado(db, { institucion: "bbva", periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    const filas = [
      ["OXXO GAS sint", -150000, "03"], ["FARMACIA sint", -80000, "06"], ["RENTA sint", -1100000, "01"],
      ["CINEPOLIS sint", -120000, "12"], ["UBER EATS sint", -180000, "15"], ["AMAZON sint", -90000, "18"],
      [CENTINELA_DESC, -30000, "21"], ["INTERES sint", -25000, "28"],
      // `categorias`: más categorías libres (para el renglón plegado) y más gasto sin categoría.
      ...(conCategorias ? [
        ["VOLARIS sint", -210000, "08"], ["NETFLIX sint", -29900, "09"], ["HOME DEPOT sint", -64000, "10"],
        ["PETCO sint", -38000, "16"], ["BARBERIA sint", -25000, "19"], ["TIENDITA QX sint", -47000, "22"],
      ] : []),
    ];
    L.insertTransacciones(db, e, filas.map(([descripcion, monto_centavos, dia]) => ({ fecha: `${periodo}-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
    L.upsertAsercion(db, {
      institucion: "bbva", periodo, convencion: "deuda", saldo_anterior_centavos: 950000, saldo_cierre_centavos: 900000,
      origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: 100000,
    });
  });
  {
    const sha = "d".repeat(64);
    L.insertEstado(db, { institucion: "santander/Beta", periodo: "2026-09", archivo: "b.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    L.upsertAsercion(db, {
      institucion: "santander/Beta", periodo: "2026-09", convencion: "deuda", saldo_anterior_centavos: 410000, saldo_cierre_centavos: 400000,
      origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: 0,
    });
  }

  // Lo del mes en curso: la actividad PROVISIONAL (export de la tarjeta, posterior a su último corte).
  if (variante !== "sin-actividad") {
    L.reemplazarActividadProvisional(db, { archivo: "export.csv", origen_sha256: "e".repeat(64), ingerido_en: `${HOY}T08:00:00Z`, institucion: "bbva" }, [
      { fecha: "2026-10-02", descripcion: "CINEPOLIS sint", monto_centavos: -60000 },
      { fecha: "2026-10-04", descripcion: "UBER EATS sint", monto_centavos: -90000 },
      { fecha: "2026-10-05", descripcion: "OXXO GAS sint", monto_centavos: -70000 },
      ...(conCategorias ? [
        { fecha: "2026-10-03", descripcion: "VOLARIS sint", monto_centavos: -260000 },
        { fecha: "2026-10-05", descripcion: "TIENDITA QX sint", monto_centavos: -15000 },
      ] : []),
    ]);
  }

  // Las fotos de la deuda (lo que `reconciliar` guarda): una por mes, con la deuda bajando.
  if (variante !== "sin-snapshots") {
    [["2026-05-28", 5600000], ["2026-06-28", 5400000], ["2026-07-28", 5300000], ["2026-08-28", 5150000], ["2026-09-28", 5000000]].forEach(([fecha, deuda]) => {
      L.insertSnapshotCompleto(db, {
        fecha, generado_en: `${fecha}T12:00:00Z`,
        core: { neto_centavos: 0, ingreso_centavos: 0, gasto_centavos: 0, recuperable_centavos: 0, n_transacciones: 0, porCategoria: {} },
        deuda: { metodo: "avalancha", politica: "avalancha+prioritaria", completo: true, deuda_centavos: deuda, a_favor_centavos: 0, n_deudas: 4, n_listos: 0, n_sin_dato: 0, trayectoria: [] },
      });
    });
  }
  if (variante === "falta-dato") {
    db.prepare("UPDATE tarjeta SET pago = NULL WHERE etiqueta = ?").run("Beta sint");
    db.prepare("UPDATE cuenta SET saldo_centavos = NULL WHERE etiqueta = ?").run("Ahorro sint");
    db.prepare("DELETE FROM verificacion WHERE (entidad = 'cuenta' AND etiqueta = ?) OR (entidad = 'tarjeta' AND etiqueta = ? AND campo = 'pago')").run("Ahorro sint", "Beta sint");
    // Un «ya lo pagué» marcado (recibo 0320): el teléfono lo mide a 360 px con su renglón «pagado el…».
    db.prepare("INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, declarado_en) VALUES (?,?,?,?,?,?)").run("tarjeta", "Alfa sint", HOY, 400000, "otro", HOY);
  }
  if (variante === "limites") {
    for (const [sujeto, centavos] of LIMITES_SINT) L.guardarDeclaracion(db, { clase: "limite-categoria", sujeto, mes: "2026-10", centavos, declarado_en: HOY });
  }
  if (variante === "sin-minimo") {
    // Recibo 0324: una tarjeta con fecha límite en los próximos 7 días y SIN pago mínimo. Su renglón
    // lleva el hueco «— sin dato» con su glosa larga: era lo que aplastaba el concepto a una letra.
    db.prepare("UPDATE tarjeta SET pago_minimo_centavos = NULL WHERE etiqueta = ?").run("Alfa sint");
  }
  db.close();
  return ruta;
}
