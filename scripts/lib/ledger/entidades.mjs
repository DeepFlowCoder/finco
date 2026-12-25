// @ts-check
// ledger/entidades — the household's entities: a reader per entity, retire and reactivate, what removing
// a card touches, and the verification marks on their fields.

import { etiquetasEquivalentes } from "../identidad-entidad.mjs";
import { tablaExiste } from "./comun.mjs";

/** Inserta una tarjeta TIPADA (§mantenimiento, detalle diferido del onboarding). Devuelve id. */
export function insertTarjeta(db, t, sesionId) {
  const info = db
    .prepare(
      `INSERT INTO tarjeta (participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, msi, sesion_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(t.participante_id ?? null, t.saldo_centavos, t.limite_centavos, t.tasa ?? null, t.corte ?? null, t.pago ?? null, t.msi ?? null, sesionId ?? null);
  return Number(info.lastInsertRowid);
}

/** Actualiza target/deadline de una meta. Devuelve filas afectadas. */
export function updateMetaTarget(db, metaId, targetCentavos, deadline) {
  return db.prepare("UPDATE meta SET target_centavos = ?, deadline = ? WHERE id = ?")
    .run(targetCentavos ?? null, deadline ?? null, metaId).changes;
}

/** Lee `{id, saldo_centavos}` de las tarjetas (para el drift declarado↔observado). */
export function leerTarjetasSaldos(db) {
  return db.prepare("SELECT id, saldo_centavos FROM tarjeta ORDER BY id").all();
}

/** Etiquetas dadas de baja, por entidad. [] si la tabla aún no existe (migración 0009). */
export function leerRetiradas(db, entidad) {
  try {
    return db.prepare("SELECT etiqueta, motivo, retirada_en FROM entidad_retirada WHERE entidad = ?").all(entidad);
  } catch { return []; }
}

const sinRetiradas = (db, entidad, filas, opts = {}) => {
  if (opts.incluirRetiradas) return filas;
  const baja = new Set(leerRetiradas(db, entidad).map((r) => r.etiqueta));
  return filas.filter((f) => !baja.has(f.etiqueta));
};

/**
 * Tarjetas del modelo. Por default EXCLUYE las retiradas: una tarjeta dada de baja no
 * debe exigir verificación ni ensuciar los tableros. `incluirRetiradas` para auditar.
 */
export function leerTarjetas(db, opts = {}) {
  // Columna ausente ⇒ degradar a la forma vieja, sin explotar. Los lectores SÓLO-LECTURA
  // (verificar listar, calendario-pagos, estrategia-deuda) no migran, y una columna nueva no debe
  // romperlos. Se degrada DE A UNA ÉPOCA, de la más nueva a la más vieja: una base pre-0032 (sin
  // `pago_minimo_centavos`) conserva su `institucion` y su CAT, que caer de un salto a la forma
  // más vieja le tiraría en silencio.
  const BASE = "etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, msi, participante_id";
  const EPOCAS = [
    `${BASE}, institucion, cat, cat_supuesto, pago_minimo_centavos, titular`, // 0048+
    `${BASE}, institucion, cat, cat_supuesto, pago_minimo_centavos`,                    // 0032+
    `${BASE}, institucion, cat, cat_supuesto, NULL AS pago_minimo_centavos`,            // 0024–0031
    `${BASE}, NULL AS institucion, NULL AS cat, NULL AS cat_supuesto, NULL AS pago_minimo_centavos`, // pre-0016
  ];
  let filas, error;
  for (const cols of EPOCAS) {
    try { filas = db.prepare(`SELECT ${cols} FROM tarjeta ORDER BY etiqueta`).all(); break; }
    catch (e) { error = e; }
  }
  if (!filas) throw error;
  return sinRetiradas(db, "tarjeta", filas, opts);
}

/** Préstamos del modelo. Misma regla de retiro. */
export function leerPrestamos(db, opts = {}) {
  // Columnas ausentes (`prioritaria` pre-0026, `dia_pago` pre-0040, `pago_mensual_centavos`
  // pre-0042): degradar a la forma vieja, sin explotar. Mismo patrón degradable que leerTarjetas:
  // los lectores SÓLO-LECTURA (verificar listar, calendario-pagos, estrategia-deuda) no migran, y
  // una columna nueva no debe romperlos.
  const formas = [
    "prioritaria, dia_pago, pago_mensual_centavos, titular, institucion", // 0048+
    "prioritaria, dia_pago, pago_mensual_centavos",
    "prioritaria, dia_pago, NULL AS pago_mensual_centavos",
    "prioritaria, NULL AS dia_pago, NULL AS pago_mensual_centavos",
    "NULL AS prioritaria, NULL AS dia_pago, NULL AS pago_mensual_centavos",
  ];
  let filas, error;
  for (const cols of formas) {
    try {
      filas = db.prepare(`SELECT etiqueta, monto_centavos, plazo, tasa, participante_id, ${cols} FROM prestamo ORDER BY etiqueta`).all();
      break;
    } catch (e) { error = e; }
  }
  if (!filas) throw error;
  return sinRetiradas(db, "prestamo", filas, opts);
}

/**
 * Participantes del modelo, ordenados por id. Son las ETIQUETAS libres del onboarding
 * (p.ej. el nombre de cada quien), no cifras: las consume el constructor del tablero para
 * mapear `tarjeta.participante_id` → persona canónica (titular/pareja). [] si la tabla aún
 * no existe (mismo patrón degradable que leerCuentas).
 */
export function leerParticipantes(db) {
  try {
    return db.prepare("SELECT id, nombre FROM participante ORDER BY id").all();
  } catch {
    return [];
  }
}

/**
 * Gastos fijos del modelo. NO pasan por `sinRetiradas`: `retirar` sólo acepta tarjeta y
 * préstamo, así que filtrar acá insinuaría un retiro que no se puede hacer.
 */
export function leerGastosFijos(db) {
  try {
    // SPEC-FINANZAS§2 (0020): `clase_flujo`/`cuenta_destino` viajan TAL CUAL — NULL si la fila
    // no las declaró. Quien necesite saber qué le pasa a ese dinero lo pide por
    // `claseDeGastoFijo` (gasto-fijo.mjs), que NIEGA con motivo en vez de suponer `gasto-real`.
    // `dia_pago` (0040, D4) viaja igual: NULL = el día no se declaró.
    return db.prepare(
      "SELECT etiqueta, monto_centavos, clase_flujo, cuenta_destino, dia_pago, periodicidad, mes_de_pago FROM gasto_fijo ORDER BY etiqueta",
    ).all();
  } catch {
    // Columnas ausentes (pre-0040, pre-0020): degradá a la forma vieja, sin explotar — mismo
    // criterio que `leerCuentas` con `saldo_centavos`.
    for (const cols of ["clase_flujo, cuenta_destino, dia_pago", "clase_flujo, cuenta_destino, NULL AS dia_pago", "NULL AS clase_flujo, NULL AS cuenta_destino, NULL AS dia_pago"]) {
      try {
        return db.prepare(`SELECT etiqueta, monto_centavos, ${cols} FROM gasto_fijo ORDER BY etiqueta`).all();
      } catch { /* la forma siguiente, más vieja */ }
    }
    return [];
  }
}

/**
 * Cuentas del modelo (SPEC-F1§B1): etiqueta, institucion, saldo_centavos. NO pasan por
 * `sinRetiradas`: `entidad_retirada` no cubre cuenta y filtrar insinuaría un retiro
 * imposible — mismo criterio documentado en `leerGastosFijos`. `saldo_centavos` es NULL si
 * la columna aún no existe (pre-0012) o el slot no se llenó. [] si la tabla no existe.
 */
export function leerCuentas(db) {
  try {
    return db.prepare("SELECT etiqueta, institucion, saldo_centavos, de_gasto, titular FROM cuenta ORDER BY etiqueta").all();
  } catch {
    try { return db.prepare("SELECT etiqueta, institucion, saldo_centavos, de_gasto FROM cuenta ORDER BY etiqueta").all(); } catch { /* pre-0047 */ }
    try { return db.prepare("SELECT etiqueta, institucion, saldo_centavos FROM cuenta ORDER BY etiqueta").all(); } catch { /* pre-0012 */ }
    // Columna saldo_centavos ausente (pre-0012): degradá a la forma vieja, sin explotar.
    try {
      return db.prepare("SELECT etiqueta, institucion, NULL AS saldo_centavos FROM cuenta ORDER BY etiqueta").all();
    } catch {
      return [];
    }
  }
}

/**
 * Ingresos del modelo (SPEC-PL§E1). Devuelve los campos TAL CUAL están: un campo no
 * registrado vuelve `null`, jamás 0 — quien necesite el número lo pide por `montoDeIngreso`
 * (perfil-laboral.mjs), que devuelve un rechazo con motivo. NO pasa por `sinRetiradas`:
 * `entidad_retirada` no cubre `ingreso` y filtrar insinuaría un retiro imposible (mismo
 * criterio documentado en `leerGastosFijos`). [] si la tabla aún no existe (pre-0018), para
 * que una db sin migrar no rompa las lecturas.
 */
export function leerIngresos(db) {
  try {
    return db.prepare(
      `SELECT etiqueta, modalidad, bruto_centavos, neto_centavos, periodicidad_pago, dia_pago, dia_pago_2,
              inicio, aguinaldo_dias, dias_vacaciones, prima_vacacional_pct, pct_destinado_aguinaldo
         FROM ingreso ORDER BY etiqueta`,
    ).all();
  } catch { return []; }
}

/** Prestaciones del modelo (SPEC-PL§E2). Misma regla que `leerIngresos`. */
export function leerPrestaciones(db) {
  try {
    return db.prepare(
      `SELECT etiqueta, titular, tipo, clase_flujo, monto_centavos, pct_propia, pct_patronal,
              cadencia, desde, cuenta_destino, base_neto, dispone_en, disponibilidad
         FROM prestacion ORDER BY etiqueta`,
    ).all();
  } catch { return []; }
}

/** Seguros del modelo; prima por ocurrencia, sin mensualizar ni inferir vigencia. */
export function leerSeguros(db) {
  try {
    return db.prepare(
      `SELECT etiqueta, tipo, estado, aseguradora, participante_id, prima_centavos,
              periodicidad_pago, vigencia_desde, vigencia_hasta, suma_asegurada_centavos,
              deducible_centavos, coaseguro_pct, carpeta
         FROM seguro ORDER BY etiqueta`,
    ).all();
  } catch { return []; }
}

/** Eventos/proyectos con deadline (terreno, boda). El horizonte de un gasto fijo vive acá. */
export function leerEventos(db) {
  try {
    return db.prepare("SELECT etiqueta, descripcion, deadline FROM evento ORDER BY etiqueta").all();
  } catch { return []; }
}

/**
 * entidad → su lector. UNA sola tabla: un `if` por entidad repartido en varios sitios es
 * donde una entidad nueva queda cubierta en uno y muda en los otros.
 */
export const LECTOR_DE_ENTIDAD = {
  tarjeta: leerTarjetas, prestamo: leerPrestamos, cuenta: leerCuentas,
  gasto_fijo: leerGastosFijos, evento: leerEventos,
  ingreso: leerIngresos, prestacion: leerPrestaciones,
  seguro: leerSeguros,
};

/**
 * La FILA del ledger de una entidad por etiqueta, o `null`.
 *
 * Es lo que necesita TODO camino que pregunte por el VALOR (no por su marca): el guard de
 * `verificar marcar`, el texto que `mostrar-valor` manda a la pantalla, y —desde el recibo
 * 0200— el guard de la CUARTA puerta que escribe una marca (`set-*` con `--fuente`). Vive acá
 * y no en `verificar.mjs` porque éste es el módulo donde viven los siete lectores: dos copias
 * de este mapa son una entidad nueva cubierta de un lado y muda del otro.
 *
 * Sólo LECTURA; nada de lo que devuelve se imprime.
 */
export function filaDeEntidad(db, entidad, etiqueta) {
  const leer = LECTOR_DE_ENTIDAD[entidad];
  if (!leer) return null;
  return leer(db).find((f) => etiquetasEquivalentes(f.etiqueta, etiqueta)) ?? null;
}

/** Da de baja una entidad. NO borra: sobrevive a la re-proyección y es reversible. */
export function retirarEntidad(db, { entidad, etiqueta, motivo, retirada_en }) {
  db.prepare(
    `INSERT INTO entidad_retirada (entidad, etiqueta, motivo, retirada_en) VALUES (?, ?, ?, ?)
     ON CONFLICT(entidad, etiqueta) DO UPDATE SET motivo = excluded.motivo, retirada_en = excluded.retirada_en`,
  ).run(entidad, etiqueta, motivo ?? null, retirada_en);
}

/** Reactiva una entidad retirada. */
export function reactivarEntidad(db, { entidad, etiqueta }) {
  try {
    return db.prepare("DELETE FROM entidad_retirada WHERE entidad=? AND etiqueta=?").run(entidad, etiqueta).changes;
  } catch { return 0; }
}

/**
 * QUITAR UNA TARJETA (recibo 0252) — todo lo que el ledger tiene COLGADO de ella, para que el
 * plan (PURO, `quitar-entidad.mjs`) decida. SÓLO LECTURA y tolerante a una base vieja: una tabla
 * que no existe es una lista vacía, no un error (la simulación no migra).
 *
 * Por ETIQUETA EQUIVALENTE, no exacta: la proyección agrupa por la clave normalizada, así que
 * una marca escrita `Nombre-Corto` cuelga de la misma tarjeta que `nombre-corto`.
 * Los DOCUMENTOS se ligan por `institucion` (la carpeta), que es el único vínculo que el modelo
 * tiene con estados, aserciones y movimientos; una tarjeta sin institución no puede tener
 * ninguno. LEAK-SAFE: devuelve etiquetas, campos, fuentes y CONTEOS; ni un monto.
 */
export function insumosDeQuitarTarjeta(db, etiqueta) {
  const equiv = (e) => etiquetasEquivalentes(e, etiqueta);
  const todas = tablaExiste(db, "tarjeta") ? leerTarjetas(db, { incluirRetiradas: true }) : [];
  const mias = todas.filter((t) => equiv(t.etiqueta)).map((t) => ({ etiqueta: t.etiqueta, institucion: t.institucion ?? null }));
  const instituciones = [...new Set(mias.map((t) => t.institucion).filter((i) => i != null && String(i).trim() !== ""))];
  const contar = (tabla, sql, args) => (tablaExiste(db, tabla) ? db.prepare(sql).get(...args).n : 0);
  const documentos = { estados: 0, aserciones: 0, transacciones: 0 };
  for (const inst of instituciones) {
    documentos.estados += contar("estado_cuenta", "SELECT COUNT(*) n FROM estado_cuenta WHERE institucion = ?", [inst]);
    documentos.aserciones += contar("asercion_saldo", "SELECT COUNT(*) n FROM asercion_saldo WHERE institucion = ?", [inst]);
    documentos.transacciones += tablaExiste(db, "estado_cuenta")
      ? contar("transaccion", "SELECT COUNT(*) n FROM transaccion t JOIN estado_cuenta e ON e.id = t.estado_id WHERE e.institucion = ?", [inst])
      : 0;
  }
  const verificaciones = leerVerificaciones(db)
    .filter((v) => v.entidad === "tarjeta" && equiv(v.etiqueta))
    .map((v) => ({ etiqueta: v.etiqueta, campo: v.campo, fuente: v.fuente }));
  const retiradas = leerRetiradas(db, "tarjeta").filter((r) => equiv(r.etiqueta)).map((r) => r.etiqueta);
  const declaraciones = tablaExiste(db, "declaracion")
    ? db.prepare("SELECT sujeto FROM declaracion WHERE sujeto IS NOT NULL").all().filter((d) => equiv(d.sujeto)).length
    : 0;
  const snapshots = tablaExiste(db, "snapshot_deuda_hito")
    ? db.prepare("SELECT etiqueta FROM snapshot_deuda_hito WHERE tipo = 'tarjeta'").all().filter((h) => equiv(h.etiqueta)).length
    : 0;
  return { tarjetas: todas.map((t) => t.etiqueta), mias, instituciones, documentos, verificaciones, retiradas, declaraciones, snapshots };
}

/**
 * Borra lo que una entidad QUITADA deja colgando por su etiqueta: sus marcas de verificación y
 * su baja de `entidad_retirada`. Va por etiqueta EXACTA (las que el plan resolvió) y en UNA
 * transacción. Sin esto, una tarjeta nueva con la misma etiqueta nacería con la marca de
 * VERIFICADO de la vieja —la marca se indexa por etiqueta, no por fila— o nacería retirada.
 * Los SNAPSHOTS no se tocan: son historia append-only (migración 0025) y dicen lo que había.
 * @returns {{verificaciones:number, retiradas:number}}
 */
export function borrarRestosDeEntidad(db, { entidad, etiquetas }) {
  const r = { verificaciones: 0, retiradas: 0 };
  db.exec("BEGIN");
  try {
    for (const etiqueta of etiquetas) {
      if (tablaExiste(db, "verificacion")) r.verificaciones += db.prepare("DELETE FROM verificacion WHERE entidad=? AND etiqueta=?").run(entidad, etiqueta).changes;
      if (tablaExiste(db, "entidad_retirada")) r.retiradas += db.prepare("DELETE FROM entidad_retirada WHERE entidad=? AND etiqueta=?").run(entidad, etiqueta).changes;
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return r;
}

/** Registros de verificación. Devuelve [] si la tabla aún no existe (migración 0008). */
export function leerVerificaciones(db) {
  try {
    return db.prepare("SELECT entidad, etiqueta, campo, fuente, verificado_en, nota FROM verificacion").all();
  } catch {
    return [];
  }
}

/** Marca (o re-marca) un campo como verificado. UNIQUE ⇒ la última verificación gana. */
export function marcarVerificacion(db, v) {
  db.prepare(
    `INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en, nota)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(entidad, etiqueta, campo)
     DO UPDATE SET fuente = excluded.fuente, verificado_en = excluded.verificado_en, nota = excluded.nota`,
  ).run(v.entidad, v.etiqueta, v.campo, v.fuente, v.verificado_en, v.nota ?? null);
}

/** Pagos de la boda (FOTO: cuánto falta hoy). [] si la tabla aún no existe (migración 0010). */
export function leerBodaPagos(db) {
  if (!tablaExiste(db, "boda_pago")) return [];
  return db.prepare(
    "SELECT proveedor, restante_centavos, fecha_estimada, regla_fecha, importado_en FROM boda_pago ORDER BY fecha_estimada, proveedor",
  ).all();
}

/** Borra la verificación de un campo. Se usa cuando el VALOR cambia sin declarar fuente:
 *  una marca vieja no puede quedar pegada a un valor nuevo. */
export function borrarVerificacion(db, { entidad, etiqueta, campo }) {
  try {
    return db.prepare("DELETE FROM verificacion WHERE entidad=? AND etiqueta=? AND campo=?")
      .run(entidad, etiqueta, campo).changes;
  } catch { return 0; }
}
