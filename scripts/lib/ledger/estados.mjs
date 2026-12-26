// @ts-check
// ledger/estados — bank statements: the statement row, its transactions and the movements outside its
// detail, lookups by hash, delete and retire, the side details read with a statement (card endings,
// transfer details), purchase tickets, and the month lock that guards a statement's writes.

import { lineHash } from "../ingesta.mjs";
import { sincronizarCasado } from "../casado-gastos-disco.mjs";
import { ticketItemHash } from "../tickets.mjs";
import { tablaExiste } from "./comun.mjs";

/**
 * Error del candado de mes congelado (SPEC-F1§C3). Lleva `codigo` para que los CLIs lo
 * distingan del UNIQUE de dedup y lo traduzcan a su mensaje con --descongelar.
 */
function errCongelado(institucion, periodo) {
  const e = /** @type {Error & {codigo?: string, institucion?: string, periodo?: string}} */ (new Error(`[mes-congelado] ${institucion} ${periodo}`));
  e.codigo = "mes-congelado";
  e.institucion = institucion;
  e.periodo = periodo;
  return e;
}

/**
 * Inserta la fila de provenance del estado. Devuelve su id.
 * SPEC-F1§C3: si (institucion, periodo) está congelado, LANZA `[mes-congelado]` salvo
 * `opts.congeladoOk`. El candado vive en la PUERTA ÚNICA, no en cada CLI (la lección del
 * segundo llamador, escrita en borrarEstado): un guard en el llamador se esquiva sin saberlo.
 */
export function insertEstado(db, meta, opts = {}) {
  if (!opts.congeladoOk && mesCongelado(db, meta.institucion, meta.periodo)) {
    throw errCongelado(meta.institucion, meta.periodo);
  }
  const info = db
    .prepare(
      `INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en, filas)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(meta.institucion, meta.periodo, meta.archivo, meta.origen_sha256, meta.formato, meta.ingerido_en);
  return Number(info.lastInsertRowid);
}

/**
 * Inserta las filas normalizadas bajo un estado. `INSERT OR IGNORE` + UNIQUE
 * (estado_id, linea_hash) hace la carga idempotente: re-ingerir el mismo estado
 * no duplica. Devuelve cuántas filas NUEVAS se insertaron.
 */
export function insertTransacciones(db, estadoId, filas, origenSha) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO transaccion
       (estado_id, fecha, descripcion, monto_centavos, moneda, saldo_centavos, ordinal, estado,
        reconstruida_importe_por, reconstruida_resto_por, adoptada_de, linea_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'liquidada', ?, ?, ?, ?)`,
  );
  let nuevas = 0;
  filas.forEach((f, i) => {
    const info = stmt.run(
      estadoId,
      f.fecha,
      f.descripcion,
      f.monto_centavos,
      f.moneda,
      f.saldo_centavos ?? null,
      i, // ordinal = índice del registro en el archivo (determinista)
      // §DL-R (migración 0021) — NULL = se LEYÓ, que es lo que fue todo hasta hoy. La marca es
      // la EXCEPCIÓN: un movimiento cuyo importe nadie leyó y que se dedujo del saldo corrido.
      // Van las DOS mitades por separado porque lo que vuelve legítima la reconstrucción es que
      // vengan de fuentes independientes, y un solo campo borraría esa propiedad.
      f.reconstruida_importe_por ?? null,
      f.reconstruida_resto_por ?? null,
      // SPEC-F2§H1 (migración 0029) — NULL = salió del desglose que el pie totaliza. La marca dice
      // de qué OTRA tabla del documento salió la fila (hoy `tabla-a-meses`), cuando el cuadre exacto
      // pidió adoptarla.
      f.adoptada_de ?? null,
      lineHash(origenSha, f, i),
    );
    nuevas += info.changes;
  });
  db.prepare("UPDATE estado_cuenta SET filas = (SELECT COUNT(*) FROM transaccion WHERE estado_id = ?) WHERE id = ?")
    .run(estadoId, estadoId);
  sincronizarCasado(db);
  return nuevas;
}

/**
 * SPEC-F2§D1 — guarda el CAJÓN APARTE de un estado: los renglones que el documento imprimió
 * DESPUÉS del pie que cierra su tabla, y que por tanto el pie NO totaliza.
 *
 * NO son transacciones y no entran a `transaccion`: el cuadre, los saldos y los reportes no los
 * ven, que es exactamente el punto. Lo que esta función garantiza es lo OTRO: que no se pierdan.
 *
 * `INSERT OR IGNORE` + UNIQUE(estado_id, ref) ⇒ re-ingerir el mismo estado no duplica el cajón,
 * misma propiedad que `insertTransacciones` con su `linea_hash`. Devuelve cuántas capturas NUEVAS
 * se guardaron.
 *
 * NADA ACÁ CLASIFICA. Se escribe lo que `capturaFueraDelDetalle` decidió (magnitud sin signo,
 * la clasificación que el DOCUMENTO declaró —o `no-establecida`— con su motivo, y de qué regla
 * salió la magnitud); esta función no toca ni completa un campo.
 */
export function insertMovimientosFueraDeDetalle(db, estadoId, capturas, capturadoEn) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO movimiento_fuera_de_detalle
       (estado_id, ref, pagina, y0, y1, texto, importe_centavos, importe_motivo, importe_via,
        motivo, clasificacion, clasificacion_motivo, capturado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let nuevas = 0;
  for (const c of capturas || []) {
    nuevas += stmt.run(
      estadoId, c.ref, c.pagina ?? null, c.y0 ?? null, c.y1 ?? null, c.texto,
      c.importe_centavos ?? null, c.importe_motivo ?? null, c.importe_via ?? null,
      c.motivo, c.clasificacion, c.clasificacion_motivo ?? null, capturadoEn,
    ).changes;
  }
  return nuevas;
}

/**
 * El cajón aparte, para quien lo necesite después. Sin `estadoId` devuelve el de TODOS los
 * estados, con su institución y periodo al lado — que es como se hace la pregunta real ("¿qué
 * renglones quedaron fuera del total del banco?"). Devuelve el texto y la magnitud: es una
 * lectura hacia el ledger, NO hacia stdout, igual que `leerTarjetas`.
 *
 * `[]` si la tabla aún no existe (migración 0022 sin aplicar), igual que `leerBodaPagos`: un
 * lector que corre sobre una base vieja no puede reventar — la ausencia de la tabla es "todavía
 * no hay cajón", no un error.
 */
export function movimientosFueraDeDetalle(db, estadoId = null) {
  if (!tablaExiste(db, "movimiento_fuera_de_detalle")) return [];
  const base = `SELECT f.*, e.institucion, e.periodo FROM movimiento_fuera_de_detalle f
                JOIN estado_cuenta e ON e.id = f.estado_id`;
  return estadoId == null
    ? db.prepare(`${base} ORDER BY e.institucion, e.periodo, f.ref`).all()
    : db.prepare(`${base} WHERE f.estado_id = ? ORDER BY f.ref`).all(estadoId);
}

/**
 * Las huellas (sha256) de los estados que SIGUEN en el ledger. Una aserción SOBREVIVE al retiro
 * de su estado (`retirar-estado` borra el estado y sus filas, no la aserción), así que quien elige
 * "la última medición" de una carpeta tiene que preguntar esto: un estado retirado ya no es una
 * medición. `Set` vacío si la tabla aún no existe (mismo patrón degradable que los demás lectores).
 */
export function shasDeEstadosVigentes(db) {
  try {
    return new Set(db.prepare("SELECT origen_sha256 FROM estado_cuenta").all().map((r) => r.origen_sha256));
  } catch {
    return new Set();
  }
}

/** Busca un estado por el hash del archivo. Devuelve `{id, filas}` o null (para --reingerir). */
export function estadoPorSha(db, origenSha) {
  return db.prepare("SELECT id, filas FROM estado_cuenta WHERE origen_sha256 = ?").get(origenSha) || null;
}

/**
 * El estado CARGADO cuyo archivo tiene esta huella: `{institucion, periodo}` o null. Es como se sabe de
 * qué mes es un PDF sin abrirlo (D4, recibo 0427: «búscalo en tu estado» fecha el mínimo con su estado).
 */
export function estadoCargadoPorSha(db, origenSha) {
  return db.prepare("SELECT institucion, periodo FROM estado_cuenta WHERE origen_sha256 = ? ORDER BY periodo DESC").get(origenSha) || null;
}

/**
 * Estados con la MISMA (institucion, periodo) y sha DISTINTO, con sus filas (fecha,
 * monto_centavos) — el insumo del dedup difuso nivel 2 (SPEC-F2§B2). Devuelve sólo lo que la
 * comparación necesita: nunca descripciones. Vacío ⇒ no hay contra qué comparar (mes nuevo).
 */
export function estadosMismoPeriodo(db, institucion, periodo, shaExcluir) {
  const filaStmt = db.prepare("SELECT fecha, monto_centavos FROM transaccion WHERE estado_id = ?");
  return db
    .prepare("SELECT id, origen_sha256 FROM estado_cuenta WHERE institucion = ? AND periodo = ? AND origen_sha256 <> ?")
    .all(institucion, periodo, shaExcluir)
    .map((r) => ({ id: r.id, origen_sha256: r.origen_sha256, filas: filaStmt.all(r.id) }));
}

/**
 * DESTRUCTIVO: borra un estado, TODAS sus transacciones y la CAPA DERIVADA que cuelga de
 * ellas, en una sola transacción. Devuelve cuántas transacciones borró.
 *
 * POR QUÉ BORRA TAMBIÉN LA CAPA DERIVADA — y por qué antes no lo hacía:
 * esta función se escribió para `--reingerir`, que corre INMEDIATAMENTE después de
 * ingerir y ANTES de categorizar. En ese momento del ciclo ninguna transacción tiene
 * categorización, así que la FK de `categorizacion → transaccion` nunca se tocaba. El
 * supuesto no estaba escrito en ninguna parte: estaba horneado en QUIÉN la llamaba.
 *
 * El día que apareció un segundo llamador (`--retirar`, para sacar un estado viejo que
 * otro reemplaza) el supuesto dejó de valer y sqlite tiró `FOREIGN KEY constraint failed`
 * sobre un ledger real y categorizado. El ROLLBACK salvó la base — pero el guard que
 * evitó el desastre no es el que faltaba: faltaba borrar lo derivado.
 *
 * Lección, otra vez la misma: **una función que sólo se llamó en un momento del ciclo
 * tiene ese momento horneado adentro.** Ninguna suite atrapa un supuesto que nadie
 * escribió; lo atrapa el segundo llamador.
 */
export function borrarEstado(db, estadoId, opts = {}) {
  // SPEC-F1§C3: el candado vive ACÁ, no en el CLId — resuelve institucion/periodo de su
  // estadoId y bloquea si el mes está congelado. Es el guard que el "segundo llamador" esquivaría
  // si viviera en el CLI. Fail-closed ANTES de abrir la transacción: cero escrituras en el rechazo.
  if (!opts.congeladoOk) {
    const meta = db.prepare("SELECT institucion, periodo FROM estado_cuenta WHERE id = ?").get(estadoId);
    if (meta && mesCongelado(db, meta.institucion, meta.periodo)) throw errCongelado(meta.institucion, meta.periodo);
  }
  db.exec("BEGIN");
  try {
    const n = db.prepare("SELECT COUNT(*) c FROM transaccion WHERE estado_id = ?").get(estadoId).c;
    // Primero lo derivado, después lo que lo sostiene. Al revés es la FK.
    db.prepare(
      "DELETE FROM categorizacion WHERE transaccion_id IN (SELECT id FROM transaccion WHERE estado_id = ?)",
    ).run(estadoId);
    // 0043 — el detalle de las transferencias cuelga de SUS movimientos (FK a transaccion): va
    // antes que ellos, por la misma lección (no depender de que la base tenga las FK encendidas).
    if (tablaExiste(db, "transferencia_detalle")) {
      db.prepare("DELETE FROM transferencia_detalle WHERE estado_id = ?").run(estadoId);
    }
    db.prepare("DELETE FROM transaccion WHERE estado_id = ?").run(estadoId);
    // §D1 — y el CAJÓN APARTE, que cuelga del estado igual que las transacciones. Es la misma
    // lección del docstring, aplicada ANTES de que la enseñe el segundo llamador: una tabla nueva
    // con FK a `estado_cuenta` que nadie borre acá convierte el próximo `--retirar` en un
    // `FOREIGN KEY constraint failed` sobre un ledger real.
    db.prepare("DELETE FROM movimiento_fuera_de_detalle WHERE estado_id = ?").run(estadoId);
    // 0036 — las terminaciones que el estado imprime cuelgan de él igual (ON DELETE CASCADE, y
    // explícito acá por la misma lección: no depender de que la base tenga las FK encendidas).
    if (tablaExiste(db, "terminacion_de_estado")) {
      db.prepare("DELETE FROM terminacion_de_estado WHERE estado_id = ?").run(estadoId);
    }
    // 0054 — la marca «sin cuadrar» cuelga del estado y se va con él; la huella del retiro queda en estado_retirado.
    if (tablaExiste(db, "estado_sin_cuadrar")) {
      db.prepare("DELETE FROM estado_sin_cuadrar WHERE estado_id = ?").run(estadoId);
    }
    db.prepare("DELETE FROM estado_cuenta WHERE id = ?").run(estadoId);
    db.exec("COMMIT");
    return n;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Retira un estado ingerido por su (institucion, periodo) o su sha completo y deja HUELLA append-only
 * (SPEC-F2§C2 enmienda 2026-08-13). Envuelve `borrarEstado` — hereda su candado F1§C3
 * (mes congelado ⇒ LANZA `[mes-congelado]` fail-closed, ANTES de tocar nada) y su borrado
 * atómico de la capa derivada. Lo que agrega es la PUERTA por mes o sha —
 * jamás un id numérico pelado — y la huella en `estado_retirado`.
 *
 * Recibe el mes, o el `sha` completo cuando un mes guarda dos documentos: el sistema resuelve. Si
 * (institucion, periodo) no existe ⇒ `{ok:false, motivo:"no-encontrado"}`. Si resuelve a
 * MÁS de un estado (dos sha bajo el mismo mes) ⇒ `{ok:false, motivo:"ambiguo", shas}`: no
 * se adivina cuál, se planta (mismo criterio que el `--retirar` por prefijo ambiguo).
 *
 * ORDEN: cuenta la capa derivada ANTES de borrar (después ya no existe), delega el borrado
 * al candado, y sólo con el borrado hecho escribe la huella. Un mes congelado LANZA en
 * `borrarEstado` ⇒ ni se borra ni se firma huella (la huella nunca miente sobre un borrado
 * que no ocurrió). Devuelve conteos + sha; NUNCA un monto.
 */
export function retirarEstado(db, { institucion, periodo, sha, motivo, retirado_en }, opts = {}) {
  const estados = db
    .prepare("SELECT id, origen_sha256, institucion, periodo FROM estado_cuenta WHERE (institucion = ? AND periodo = ?) OR origen_sha256 = ?")
    .all(institucion ?? null, periodo ?? null, sha ?? null);
  if (estados.length === 0) return { ok: false, motivo: "no-encontrado" };
  if (estados.length > 1) return { ok: false, motivo: "ambiguo", shas: estados.map((e) => e.origen_sha256) };

  const { id, origen_sha256, institucion: inst, periodo: per } = estados[0];
  // La capa derivada se cuenta ANTES del borrado: borrarEstado la elimina en su transacción.
  const categorizaciones = db
    .prepare("SELECT COUNT(*) c FROM categorizacion WHERE transaccion_id IN (SELECT id FROM transaccion WHERE estado_id = ?)")
    .get(id).c;
  // Candado ADENTRO: si el mes está congelado, esto LANZA antes de escribir nada — la huella
  // no se firma porque el borrado no ocurrió.
  const transacciones = borrarEstado(db, id, opts);
  db.prepare(
    `INSERT INTO estado_retirado (institucion, periodo, origen_sha256, transacciones, categorizaciones, motivo, retirado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(inst, per, origen_sha256, transacciones, categorizaciones, motivo, retirado_en);
  return { ok: true, id, origen_sha256, transacciones, categorizaciones };
}

/** Huella append-only de estados retirados. [] si la tabla aún no existe (migración 0015). */
export function leerEstadosRetirados(db) {
  try {
    return db
      .prepare("SELECT institucion, periodo, origen_sha256, transacciones, categorizaciones, motivo, retirado_en FROM estado_retirado ORDER BY id")
      .all();
  } catch { return []; }
}

/** Conteo de transacciones (global o de un estado). Nunca devuelve valores. */
export function contarTransacciones(db, estadoId) {
  return estadoId
    ? db.prepare("SELECT COUNT(*) c FROM transaccion WHERE estado_id = ?").get(estadoId).c
    : db.prepare("SELECT COUNT(*) c FROM transaccion").get().c;
}

/**
 * Guarda las tarjetas que imprime un estado (migración 0036): SÓLO la terminación y su rol. El
 * CHECK de la tabla rechaza (LANZA) cualquier cosa que no sea una cola de 4-5 dígitos. Idempotente
 * (UNIQUE estado_id+terminacion). Devuelve cuántas filas NUEVAS escribió; 0 sobre un libro sin la tabla.
 */
export function insertTerminaciones(db, estadoId, terminaciones = [], fuente = "ingesta") {
  if (!tablaExiste(db, "terminacion_de_estado")) return 0;
  const stmt = db.prepare(
    // ON CONFLICT y NO `OR IGNORE`: éste también se traga una violación del CHECK, y un número
    // completo tiene que fallar RUIDOSO, no desaparecer en silencio.
    `INSERT INTO terminacion_de_estado (estado_id, terminacion, rol, fuente) VALUES (?, ?, ?, ?)
     ON CONFLICT (estado_id, terminacion) DO NOTHING`,
  );
  let n = 0;
  for (const t of terminaciones) n += stmt.run(estadoId, t.terminacion, t.rol, fuente).changes;
  return n;
}

/**
 * Guarda el DETALLE de las transferencias de un estado (migración 0043, recibo 0327; la ENTRADA y su
 * `lado`, 0044 y recibo 0332): banco, terminación de 4 dígitos, beneficiario, concepto y si había
 * clave de rastreo. En una ENTRADA `beneficiario` ES el remitente (quien manda) y `lado` lo dice:
 * la columna nombra a la persona de la cola, `lado` desambigua. Cada detalle
 * cuelga de SU movimiento por `linea_hash`, y sólo se escribe si ese movimiento existe en el estado.
 * Los CHECK de la tabla LANZAN ante una cuenta que no sea una terminación de 4 dígitos, un `lado`
 * fuera de la clase cerrada o un detalle sin ningún dato. Idempotente: no duplica y no pisa lo que
 * ya estaba. Devuelve cuántas filas NUEVAS escribió; 0 sobre un libro sin la tabla. NO toca
 * `transaccion`.
 */
export function insertDetallesDeTransferencia(db, estadoId, detalles = [], { fuente, lectura } = /** @type {{fuente?: string, lectura?: string}} */ ({})) {
  if (!tablaExiste(db, "transferencia_detalle")) return 0;
  const stmt = db.prepare(
    // ON CONFLICT y NO `OR IGNORE`: éste también se traga una violación del CHECK, y un número de
    // cuenta entero tiene que fallar RUIDOSO, no desaparecer en silencio (la lección de 0036).
    `INSERT INTO transferencia_detalle
       (estado_id, linea_hash, banco, terminacion, beneficiario, concepto, con_rastreo, lectura, fuente, lado)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM transaccion WHERE estado_id = ? AND linea_hash = ?)
     ON CONFLICT (estado_id, linea_hash) DO NOTHING`,
  );
  let n = 0;
  for (const d of detalles) {
    n += stmt.run(estadoId, d.linea_hash, d.banco ?? null, d.terminacion ?? null, d.beneficiario ?? null,
      d.concepto ?? null, d.con_rastreo ? 1 : 0, lectura, fuente, d.lado ?? "salida", estadoId, d.linea_hash).changes;
  }
  return n;
}

/** Estados ingeridos con su huella y cuántos detalles de transferencia tienen ya (para el relleno). */
export function estadosParaDetalleDeTransferencia(db) {
  const conTabla = tablaExiste(db, "transferencia_detalle");
  return db.prepare(
    `SELECT e.id AS id, e.institucion AS institucion, e.periodo AS periodo, e.origen_sha256 AS origen_sha256,
            ${conTabla ? "(SELECT COUNT(*) FROM transferencia_detalle d WHERE d.estado_id = e.id)" : "0"} AS detalles
       FROM estado_cuenta e ORDER BY e.institucion, e.periodo`,
  ).all().map((r) => ({ ...r }));
}

/**
 * Los movimientos de UN estado con la llave del casamiento del relleno: fecha, descripción, importe y
 * `linea_hash`. Sólo en memoria del llamador: ninguna superficie los imprime.
 */
export function movimientosDelEstado(db, estadoId) {
  return db.prepare(
    "SELECT fecha, descripcion, monto_centavos, linea_hash FROM transaccion WHERE estado_id = ? ORDER BY ordinal",
  ).all(estadoId).map((r) => ({ ...r }));
}

/**
 * Las terminaciones que el libro conoce, con la carpeta del estado que las imprime. Sólo en
 * memoria del llamador: ninguna superficie las imprime. `[]` si la tabla aún no existe.
 */
export function leerTerminaciones(db) {
  if (!tablaExiste(db, "terminacion_de_estado")) return [];
  return db.prepare(
    `SELECT DISTINCT e.institucion AS institucion, t.terminacion AS terminacion, t.rol AS rol
       FROM terminacion_de_estado t JOIN estado_cuenta e ON e.id = t.estado_id
      ORDER BY e.institucion, t.terminacion`,
  ).all().map((r) => ({ ...r }));
}

/**
 * El detalle de cada transferencia (recibo 0327; la ENTRADA con su `lado`, recibo 0332), atado al
 * `id` de SU movimiento: lo que la capa de ESTRUCTURA de la categorización necesita para decidir A
 * DÓNDE fue una salida o DE QUIÉN vino una entrada (recibo 0328). Sólo en memoria del llamador: el
 * beneficiario y el concepto jamás salen a una superficie de texto. `[]` si la tabla aún no existe
 * (un libro sin migrar categoriza como siempre); un libro con la tabla pero sin la columna `lado`
 * (pre-0044) lee sus filas como lo que son: todas salidas.
 */
export function leerDetallesDeTransferencia(db) {
  if (!tablaExiste(db, "transferencia_detalle")) return [];
  const conLado = db.prepare("PRAGMA table_info(transferencia_detalle)").all().some((c) => c.name === "lado");
  return db.prepare(
    `SELECT t.id AS id, d.terminacion AS terminacion, d.beneficiario AS beneficiario, d.concepto AS concepto, d.lectura AS lectura,
            ${conLado ? "d.lado" : "'salida'"} AS lado
       FROM transferencia_detalle d JOIN transaccion t ON t.estado_id = d.estado_id AND t.linea_hash = d.linea_hash
      ORDER BY t.id`,
  ).all().map((r) => ({ ...r }));
}

/** Estados ingeridos con su huella y cuántas terminaciones tienen ya (para el relleno). */
export function estadosParaTerminaciones(db) {
  const conTabla = tablaExiste(db, "terminacion_de_estado");
  return db.prepare(
    `SELECT e.id AS id, e.institucion AS institucion, e.periodo AS periodo, e.origen_sha256 AS origen_sha256,
            ${conTabla ? "(SELECT COUNT(*) FROM terminacion_de_estado t WHERE t.estado_id = e.id)" : "0"} AS terminaciones
       FROM estado_cuenta e ORDER BY e.institucion, e.periodo`,
  ).all().map((r) => ({ ...r }));
}

/**
 * Fecha e importe de cada movimiento ingerido con su carpeta: la llave del cruce por HISTORIAL de
 * `atarCuentas`. Los importes viven sólo en memoria del llamador. `[]` sin las tablas.
 */
export function movimientosParaAtarCuentas(db) {
  try {
    return db.prepare(
      `SELECT e.institucion AS institucion, t.fecha AS fecha, t.monto_centavos AS monto_centavos
         FROM transaccion t JOIN estado_cuenta e ON e.id = t.estado_id`,
    ).all();
  } catch {
    return [];
  }
}

// --- Tickets (SPEC-finanzas§ingesta-tickets) ---------------------------------

/** Inserta la fila de provenance del ticket. Devuelve su id. Lanza si ticket_hash dup. */
export function insertTicket(db, meta) {
  const info = db
    .prepare(
      `INSERT INTO ticket (comercio, fecha, origen_sha256, ticket_hash, formato, ingerido_en, items)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(meta.comercio, meta.fecha, meta.origen_sha256, meta.ticket_hash, meta.formato, meta.ingerido_en);
  return Number(info.lastInsertRowid);
}

/**
 * Inserta las líneas de ítem bajo un ticket. `INSERT OR IGNORE` + UNIQUE
 * (ticket_id, linea_hash) hace la carga idempotente. Devuelve cuántas ítems nuevas.
 */
export function insertTicketItems(db, ticketId, items, origenSha) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO ticket_item
       (ticket_id, descripcion, cantidad, importe_centavos, moneda, linea_hash)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  let nuevas = 0;
  for (const it of items) {
    const info = stmt.run(ticketId, it.descripcion, it.cantidad, it.importe_centavos, it.moneda, ticketItemHash(origenSha, it));
    nuevas += info.changes;
  }
  db.prepare("UPDATE ticket SET items = (SELECT COUNT(*) FROM ticket_item WHERE ticket_id = ?) WHERE id = ?")
    .run(ticketId, ticketId);
  return nuevas;
}

/** Conteo de ítems de ticket (global o de un ticket). Nunca devuelve valores. */
export function contarTicketItems(db, ticketId) {
  return ticketId
    ? db.prepare("SELECT COUNT(*) c FROM ticket_item WHERE ticket_id = ?").get(ticketId).c
    : db.prepare("SELECT COUNT(*) c FROM ticket_item").get().c;
}

// --- Meses congelados (SPEC-F1§C1: cleared→locked, con historial de descongelo) ----

/**
 * Is (I, P) frozen TODAY? A current row exists (descongelado_en IS NULL). `false` ONLY when the table is missing (migration 0013);
 * every other failure (busy database, disk) is RETHROWN: answering «not frozen» after a failure would let through what the lock refuses.
 */
export function mesCongelado(db, institucion, periodo) {
  try {
    return Boolean(
      db.prepare("SELECT 1 ok FROM mes_congelado WHERE institucion=? AND periodo=? AND descongelado_en IS NULL").get(institucion, periodo),
    );
  } catch (e) {
    if (/no such table: mes_congelado/i.test(String(e?.message))) return false;
    throw e;
  }
}

/** Congela (I, P): fila nueva vigente. El índice parcial rechaza un segundo congelamiento vigente. */
export function congelarMes(db, { institucion, periodo, motivo, congelado_en }) {
  db.prepare(
    "INSERT INTO mes_congelado (institucion, periodo, congelado_en, motivo) VALUES (?, ?, ?, ?)",
  ).run(institucion, periodo, congelado_en, motivo ?? null);
}

/**
 * Descongela la fila VIGENTE de (I, P): UPDATE con fecha y motivo (NO borra — deja huella).
 * Devuelve filas afectadas: 0 ⇒ no estaba congelado (lo dice el caller, no inventa éxito).
 */
export function descongelarMes(db, { institucion, periodo, motivo, descongelado_en }) {
  try {
    return db.prepare(
      "UPDATE mes_congelado SET descongelado_en=?, motivo_descongelo=? WHERE institucion=? AND periodo=? AND descongelado_en IS NULL",
    ).run(descongelado_en, motivo, institucion, periodo).changes;
  } catch {
    return 0;
  }
}
