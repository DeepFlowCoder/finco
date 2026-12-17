// @ts-check
// ledger — sink SQLite del ledger normalizado (SPEC-finanzas§ingesta).
//
// Motor: `node:sqlite` (built-in de Node, zero-dep, offline). Emite un ExperimentalWarning
// benigno. Decisión de diseño (receipts/0004): built-in por encima de `better-sqlite3` (npm +
// build nativo + node_modules) — cero red, cero dependencia; se revisa si la API churnea.
//
// El archivo `ledger.sqlite` vive en `data/base_datos/` (gitignored, clase
// raw-data): contiene descripciones y montos → NUNCA se trackea. El DDL y las
// migraciones sí (schema no sensible). Ver db/migrations/0001_ledger_init.sql.

import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { crearCarpetaPrivada, reservarArchivoPrivado } from "./permisos-hogar.mjs";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { exigirEsquemaCompatible, exigirEsquemaDeRuta } from "./guardia-esquema.mjs";
import { lineHash } from "./ingesta.mjs";
import { cubiertaPorCorte } from "./actividad-provisional.mjs";
import { casadoDisponible, sincronizarCasado } from "./casado-gastos-disco.mjs";
import { ticketItemHash } from "./tickets.mjs";
import { totalEntidades, evaluarMaterializacion } from "./onboarding-proyeccion.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";
import { citaDocumento } from "./documentos.mjs";
import { vaciamientosDelModelo, ErrorDeVaciamiento, MOTIVO_VACIAMIENTO } from "./vaciamiento-modelo.mjs";
import { resolverTodo, cortesDeFichas, proyeccionConResoluciones, marcaDeDato, claveDeAlcance, validarObservacion, observacionHistorica, canalDeFuente, evidenciaDeNota, CAMPOS_MIGRADOS, ACTOS_DE_RESOLUCION, LISTA_DE_ENTIDAD } from "./dato-resolucion.mjs";

/**
 * Abre (o crea) el ledger. `:memory:` para tests hermético. Crea el dir si falta.
 *
 * LA GUARDA VA PRIMERO, y ese orden es la decisión: `mkdirSync(…, {recursive:true})`
 * de abajo acuña un árbol de directorios DONDE SEA antes de que nadie mire nada, así
 * que juzgar después dejaría rastro en la copia ajena aunque la apertura se negara.
 * Ver `confinamiento.mjs` para el porqué entero (hallazgo 2 de la auditoría).
 */
export function openLedger(path) {
  if (path !== ":memory:") {
    exigirLibroDelArbol(path, "openLedger");
    exigirEsquemaDeRuta(path);
    crearCarpetaPrivada(dirname(path)); reservarArchivoPrivado(path); // 0700 / 0600 from the first byte (permisos-hogar.mjs)
  }
  return new DatabaseSync(path);
}

/**
 * Abre el ledger en SÓLO LECTURA. NO crea el fichero, NO migra, NO escribe nada.
 *
 * Existe por el hallazgo de la categorización (2026-10-06): `openLedger` abre en
 * lectura-escritura y `migrate` aplica los ALTER pendientes al abrir, así que un comando
 * de lectura (`categorizar --dry-run`) hacía crecer el libro en disco. Todo camino de
 * lectura abre por acá y JAMÁS por `openLedger`; `migrate` y `exigirEscrituraSegura` no
 * se llaman nunca desde un camino de lectura.
 *
 * La guarda de confinamiento va PRIMERO (misma razón que `openLedger`). Un libro ausente
 * se NIEGA con motivo nombrado: un camino de lectura no crea el fichero, y si necesita un
 * esquema que el libro no tiene, el mensaje dice qué comando de escritura lo migra.
 */
export function abrirLedgerLectura(path) {
  if (path !== ":memory:") {
    exigirLibroDelArbol(path, "abrirLedgerLectura");
    if (!existsSync(path)) {
      const e = /** @type {Error & {codigo?: string}} */ (new Error(
        `abrirLedgerLectura: RECHAZADO — [ledger-ausente] no hay ledger en ${path}.` +
          ` Un comando de lectura no crea el libro: corre el comando de escritura que lo produce` +
          ` (p. ej. 'node scripts/onboarding-modelo.mjs' o la ingesta de un estado).`,
      ));
      e.codigo = "ledger-ausente";
      throw e;
    }
    return new DatabaseSync(path, { readOnly: true });
  }
  return new DatabaseSync(path);
}

/** Aplica las migraciones `.sql` no aplicadas, en orden. Idempotente. */
/**
 * ¿Puede sqlite escribir con seguridad en este volumen?
 *
 * Existe por un incidente REAL, dos veces: sobre un sistema de archivos montado (puente
 * remoto, y por extensión cualquier carpeta sincronizada), sqlite no puede crear su
 * journal. La escritura falla A MITAD y deja un `-journal` caliente que rompe hasta las
 * LECTURAS posteriores. El costo de detectarlo antes es cero; el de no hacerlo fue tener
 * que recuperar la base a mano.
 *
 * Prueba una transacción de escritura real y la revierte. Fail-closed y ANTES de tocar
 * nada. Importa más allá del puente: `SPEC-finanzas§custodia-depositantes` quiere una
 * carpeta compartida entre dos dispositivos, y ahí este chequeo es la diferencia entre
 * un error claro y una base corrupta.
 */
export function escrituraSegura(dbOrPath) {
  // Acepta la ruta o la conexión abierta (`db.location()`), para no tocar los call sites.
  const dbPath = typeof dbOrPath === "string" ? dbOrPath : (dbOrPath?.location?.() ?? null);
  if (!dbPath || dbPath === ":memory:") return { ok: true };   // sin volumen que probar
  // La sonda de abajo ESCRIBE un fichero al lado del libro, con `DatabaseSync` en
  // crudo — no pasa por `openLedger`, así que su guarda no la ve. Sin esto, apuntar un
  // comando de escritura al árbol del capitán le deja un `.sqlite-escritura-probe` en
  // su `data/` ANTES de que la apertura se niegue: la guarda cumplida y el rastro
  // puesto igual. Se juzga con la misma función, una sola política.
  exigirLibroDelArbol(dbPath, "escrituraSegura");
  // LA SONDA NO TOCA LA BASE REAL. La primera versión escribía `PRAGMA user_version` en
  // el ledger para averiguar si podía escribir — y sobre un volumen malo eso mismo dejaba
  // el journal caliente que el guard existía para evitar. Un guard que causa el daño que
  // previene no es un guard.
  //
  // En su lugar: una base DE DESCARTE en el mismo directorio. Si sqlite no puede escribir
  // ahí, tampoco puede escribir el ledger — y si queda sucia, no importa.
  //
  // Operaciones MEDIDAS sobre el volumen que falla:
  //   BEGIN IMMEDIATE + ROLLBACK ......... pasa  (toma el lock, no toca disco)
  //   CREATE TABLE dentro de transacción . pasa  (no hace flush hasta el commit)
  //   CREATE TABLE en autocommit ......... FALLA  <- la sonda
  const sonda = join(dirname(dbPath), ".sqlite-escritura-probe");
  try {
    const d = new DatabaseSync(sonda);
    d.exec("CREATE TABLE IF NOT EXISTS probe(x)");   // autocommit: fuerza journal + flush
    d.exec("DROP TABLE IF EXISTS probe");
    d.close();
    return { ok: true };
  } catch (e) {
    return { ok: false, codigo: e?.code ?? "desconocido", errstr: e?.errstr ?? null };
  } finally {
    for (const f of [sonda, `${sonda}-journal`, `${sonda}-wal`, `${sonda}-shm`]) {
      try { if (existsSync(f)) rmSync(f); } catch { /* volumen sin permiso de borrado */ }
    }
  }
}



/** Aborta con un mensaje claro si el volumen no soporta escritura sqlite. */
export function exigirEscrituraSegura(dbOrPath, quien = "este comando") {
  if (typeof dbOrPath === "string") exigirEsquemaDeRuta(dbOrPath);
  else exigirEsquemaCompatible(dbOrPath);
  const r = escrituraSegura(dbOrPath);
  if (r.ok) return;
  console.error(`${quien}: ABORTA — [volumen-no-apto-para-sqlite] (${r.errstr || r.codigo})`);
  console.error("  sqlite no puede crear su journal acá. Escribir igual dejaría la base a medias.");
  console.error("  Pasa en carpetas montadas o sincronizadas (puentes remotos, Drive, iCloud).");
  console.error("  Corre este comando en la máquina donde vive el archivo, sobre disco local.");
  process.exit(5);
}

export function migrate(db, migrationsDir) {
  exigirEsquemaCompatible(db, migrationsDir); // antes de TODO DDL, incluso CREATE IF NOT EXISTS
  db.exec("CREATE TABLE IF NOT EXISTS _migraciones (nombre TEXT PRIMARY KEY, aplicada_en TEXT NOT NULL);");
  const aplicadas = new Set(db.prepare("SELECT nombre FROM _migraciones").all().map((r) => r.nombre));
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const now = new Date().toISOString();
  let n = 0;
  for (const f of files) {
    if (aplicadas.has(f)) continue;
    // CADA migración es ATÓMICA: su DDL y su fila en `_migraciones` van en UNA transacción. Si el
    // .sql falla a mitad, ROLLBACK deja el esquema EXACTAMENTE como estaba y el error sube. Sin
    // esto, un .sql que fallaba a mitad dejaba ALTERs aplicados y `_migraciones` sin la fila ⇒
    // re-correr daba "duplicate column" y atascaba los 20 CLIs, hasta las LECTURAS (ver el porqué
    // en :34). Precondiciones verificadas: SQLite hace DDL transaccional (medido con node:sqlite),
    // los 16 .sql son DDL puro (cero PRAGMA/VACUUM que no puedan ir en transacción), y migrate()
    // nunca se llama con una transacción ya abierta (los 20 call sites la abren DESPUÉS, si acaso).
    db.exec("BEGIN");
    try {
      db.exec(readFileSync(join(migrationsDir, f), "utf8"));
      db.prepare("INSERT INTO _migraciones (nombre, aplicada_en) VALUES (?, ?)").run(f, now);
      db.exec("COMMIT");
    } catch (e) {
      // Un error puede haber auto-abortado la transacción; si ROLLBACK no tiene nada que revertir,
      // ignorás SU error para no enmascarar el real (`e`), que es el que importa.
      try { db.exec("ROLLBACK"); } catch { /* transacción ya no activa */ }
      throw e;
    }
    n++;
  }
  return n;
}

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

// --- Actividad provisional intra-mes (plan de salida de deudas, PR-5) -----------------------

/**
 * El último CORTE ingerido de cada carpeta: la fecha del último movimiento de sus estados (la misma
 * derivación de `ultimasFechasDeEstados`). Es lo que el libro sabe que un estado CUBRE: todo lo que
 * el estado trae tiene fecha ≤ ese día. METADATO por institución, sin importes ni descripciones.
 * `{}` si las tablas aún no existen.
 */
export function cortesProvisionales(db) {
  try {
    const rows = db.prepare(
      `SELECT ec.institucion AS institucion, MAX(t.fecha) AS corte
         FROM estado_cuenta ec
         JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.institucion`,
    ).all();
    return Object.fromEntries(rows.map((r) => [r.institucion, r.corte]));
  } catch {
    return {};
  }
}

/**
 * Las carpetas que el libro conoce (estados ingeridos o `tarjeta.institucion` del modelo). Una
 * carpeta fuera de esta lista no tiene corte que la acote ni estado que la descarte: atarle filas
 * provisionales sería contarlas dos veces el día que su estado llegue con otro nombre.
 */
export function institucionesConocidas(db) {
  const conocidas = new Set();
  for (const sql of [
    "SELECT DISTINCT institucion AS i FROM estado_cuenta",
    "SELECT DISTINCT institucion AS i FROM tarjeta WHERE institucion IS NOT NULL",
  ]) {
    try { for (const r of db.prepare(sql).all()) conocidas.add(r.i); } catch { /* tabla ausente */ }
  }
  return conocidas;
}

/**
 * Reemplaza la foto provisional de las carpetas que trae `filas` (cada fila lleva su
 * `institucion`; sin ella vale `meta.institucion`). Vive fuera de `transaccion`: estas filas no son
 * un estado, no entran al cuadre y sólo las leen las superficies del presupuesto.
 *
 * VENTANA POR CORTE (decisión del capitán 2026-10-07): lo que el estado ya ingerido de esa carpeta
 * CUBRE (`cubiertaPorCorte`) no se escribe aunque venga en el export; lo posterior sí, aunque el
 * estado de ese mes ya esté en el libro. Así una carga tardía no resucita lo que el trigger de la
 * migración 0035 descartó y tampoco pierde los días posteriores al corte.
 *
 * El reemplazo es atómico y POR CARPETA: o quedan todas las filas del export nuevo, o permanece
 * intacta la foto anterior; una carpeta que el export no trae no se toca.
 */
export function reemplazarActividadProvisional(db, meta, filas = []) {
  if (!tablaExiste(db, "actividad_provisional")) throw new Error("actividad-provisional-sin-migracion");
  const cortes = cortesProvisionales(db);
  const grupos = new Map();
  for (const f of filas) {
    const inst = f.institucion ?? meta.institucion;
    if (!inst) throw new Error("actividad-provisional-sin-institucion");
    if (!grupos.has(inst)) grupos.set(inst, []);
    grupos.get(inst).push(f);
  }

  db.exec("BEGIN");
  try {
    const borrar = db.prepare("DELETE FROM actividad_provisional WHERE institucion = ?");
    const insertar = db.prepare(
      `INSERT INTO actividad_provisional
         (institucion, periodo, fecha, descripcion, monto_centavos, moneda, archivo,
          origen_sha256, linea_hash, ordinal, ingerido_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let reemplazadas = 0;
    let insertadas = 0;
    let cubiertas = 0;
    const porInstitucion = [];
    for (const [inst, delGrupo] of grupos) {
      reemplazadas += borrar.run(inst).changes;
      let n = 0;
      delGrupo.forEach((f, ordinal) => {
        if (!casadoDisponible(db) && cubiertaPorCorte(f.fecha, cortes[inst] ?? null)) { cubiertas += 1; return; }
        n += insertar.run(
          inst, String(f.fecha).slice(0, 7), f.fecha, f.descripcion, f.monto_centavos,
          f.moneda ?? "MXN", meta.archivo, meta.origen_sha256,
          lineHash(meta.origen_sha256, f, ordinal), ordinal, meta.ingerido_en,
        ).changes;
      });
      insertadas += n;
      porInstitucion.push({ institucion: inst, insertadas: n, corte: cortes[inst] != null });
    }
    sincronizarCasado(db);
    db.exec("COMMIT");
    return { ok: true, reemplazadas, insertadas, cubiertas, por_institucion: porInstitucion };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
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

/**
 * Lee la actividad provisional como las DOS vistas que espera `categorizarLedger`. Los ids llevan
 * prefijo `p:` para no colisionar con un id real; las descripciones y montos siguen en memoria.
 * Un ledger anterior a la migración devuelve una foto vacía, no falla una superficie de lectura.
 */
export function leerActividadProvisional(db, { periodo = null } = {}) {
  if (!tablaExiste(db, "actividad_provisional")) return { texto: [], movimientos: [], base: [], n: 0 };
  const where = periodo == null ? "" : "WHERE periodo = ?";
  const rows = db.prepare(
    `SELECT id, institucion, periodo, fecha, descripcion, monto_centavos, linea_hash
       FROM actividad_provisional ${where}
      ORDER BY fecha, institucion, ordinal`,
  ).all(...(periodo == null ? [] : [periodo]));
  const texto = rows.map((r) => ({
    id: `p:${r.id}`, descripcion: r.descripcion,
    lado: r.monto_centavos < 0 ? "cargo" : r.monto_centavos > 0 ? "abono" : null,
    institucion: r.institucion,
  }));
  const movimientos = rows.map((r) => ({
    id: `p:${r.id}`, linea_hash: r.linea_hash, fecha: r.fecha,
    monto_centavos: r.monto_centavos, institucion: r.institucion, periodo: r.periodo,
    provisional: true,
  }));
  const porId = new Map(movimientos.map((m) => [m.id, m]));
  return { texto, movimientos, base: texto.map((t) => ({ ...porId.get(t.id), ...t })), n: rows.length };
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

// --- Categorización (SPEC-finanzas§categorización) ---------------------------

/**
 * Lee `{id, descripcion, lado, institucion}` de las transacciones: lo que ve la mitad de TEXTO de
 * la categorización. SIN MONTOS, y eso no cambió: `lado` es el SIGNO (`cargo`/`abono`, `null` para
 * un importe cero) calculado ACÁ, en SQL, para que el categorizador de texto no reciba un monto ni
 * por accidente. Es el contrato de lado (recibo 0236): sin él la regla `spei` de
 * `ingreso.transferencia` gana sobre todo SPEI de SALIDA.
 */
export function leerTransacciones(db) {
  return db.prepare(
    `SELECT t.id, t.descripcion,
            CASE WHEN t.monto_centavos < 0 THEN 'cargo' WHEN t.monto_centavos > 0 THEN 'abono' ELSE NULL END AS lado,
            e.institucion
     FROM transaccion t LEFT JOIN estado_cuenta e ON e.id = t.estado_id
     ORDER BY t.id`,
  ).all();
}

/**
 * Lo que ve la mitad de ESTRUCTURA (`emparejar.mjs`: par de traspasos y ligadura MSI) y las
 * reglas locales con importe: fecha, periodo, institución, monto y `linea_hash`. SIN descripción.
 * Va aparte de `leerTransacciones` a propósito: las dos mitades leen dos vistas distintas de la
 * misma fila, y las junta por `id` quien las compone (`categorizacion-ledger.mjs`).
 */
export function leerMovimientosParaEstructura(db) {
  return db.prepare(
    `SELECT t.id, t.linea_hash, t.fecha, t.monto_centavos, e.institucion, e.periodo
     FROM transaccion t LEFT JOIN estado_cuenta e ON e.id = t.estado_id
     ORDER BY t.id`,
  ).all();
}

/**
 * `institucion → convencion` (`deuda`|`activo`) desde `asercion_saldo`, la misma fuente que usa el
 * puente a beancount. Una institución con DOS convenciones declaradas vale `"ambigua"`: el par de
 * traspasos no puede juzgar su lado y se niega. Sin la tabla, mapa vacío (fail-closed: sin
 * convención no hay par).
 */
export function convencionesPorInstitucion(db) {
  const m = new Map();
  if (!tablaExiste(db, "asercion_saldo")) return m;
  for (const r of db.prepare("SELECT DISTINCT institucion, convencion FROM asercion_saldo WHERE convencion IS NOT NULL").all()) {
    m.set(r.institucion, m.has(r.institucion) && m.get(r.institucion) !== r.convencion ? "ambigua" : r.convencion);
  }
  return m;
}

/** Escribe/actualiza la categorización de una transacción (capa derivada, re-ejecutable). */
export function insertCategorizacion(db, transaccionId, cat) {
  db.prepare(
    `INSERT OR REPLACE INTO categorizacion (transaccion_id, categoria, meta, regla)
     VALUES (?, ?, ?, ?)`,
  ).run(transaccionId, cat.categoria, cat.meta ?? null, cat.regla ?? null);
}

/** Conteo de categorizaciones (global o de una categoría). Nunca devuelve valores. */
export function contarCategorizaciones(db, categoria) {
  return categoria
    ? db.prepare("SELECT COUNT(*) c FROM categorizacion WHERE categoria = ?").get(categoria).c
    : db.prepare("SELECT COUNT(*) c FROM categorizacion").get().c;
}

// --- Reconciliación / snapshot (SPEC-finanzas§reconciliación) -----------------

/** Lee las transacciones con su categoría (join transaccion + categorizacion). */
export function leerLedgerCategorizado(db, ventana = null) {
  // VENTANA TEMPORAL (A6): sin ella, esta función devuelve TODA la historia y quien la
  // compare contra un presupuesto MENSUAL obtiene "SOBRE" en todo, siempre. El filtro es
  // por `t.fecha` (fecha del movimiento), NO por el periodo del estado: un export de
  // actividad puede traer 7 meses declarados bajo un solo periodo de ingesta.
  const cond = [];
  const args = [];
  if (ventana && ventana.desde) { cond.push("t.fecha >= ?"); args.push(ventana.desde); }
  if (ventana && ventana.hasta) { cond.push("t.fecha <= ?"); args.push(ventana.hasta); }
  const where = cond.length ? `WHERE ${cond.join(" AND ")}` : "";
  return db
    .prepare(
      `SELECT t.id, t.fecha, t.monto_centavos, t.saldo_centavos,
              COALESCE(c.categoria, 'sin-categoria') AS categoria, c.meta
       FROM transaccion t LEFT JOIN categorizacion c ON c.transaccion_id = t.id
       ${where}
       ORDER BY t.id`,
    )
    .all(...args);
}

/** Rango real de fechas del ledger (para declarar la ventana por default). AGREGADO, no filas. */
export function rangoDeFechas(db) {
  const r = db.prepare("SELECT MIN(fecha) desde, MAX(fecha) hasta, COUNT(*) n FROM transaccion").get();
  return { desde: r.desde || null, hasta: r.hasta || null, n: r.n || 0 };
}

/** Inserta un snapshot (append-only, inmutable). Devuelve su id. */
export function insertSnapshot(db, snap) {
  const info = db
    .prepare(
      `INSERT INTO snapshot (fecha, generado_en, neto_centavos, ingreso_centavos, gasto_centavos, recuperable_centavos, n_transacciones)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(snap.fecha, snap.generado_en, snap.neto_centavos, snap.ingreso_centavos, snap.gasto_centavos, snap.recuperable_centavos, snap.n_transacciones);
  return Number(info.lastInsertRowid);
}

/** Inserta las líneas por-categoría de un snapshot. */
export function insertSnapshotLineas(db, snapshotId, porCategoria) {
  const stmt = db.prepare(
    `INSERT INTO snapshot_linea (snapshot_id, categoria, tipo, total_centavos, presupuesto_centavos, variance_centavos)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (const [categoria, info] of Object.entries(porCategoria)) {
    stmt.run(snapshotId, categoria, info.tipo ?? "sin-categoria", info.total_centavos, info.presupuesto_centavos ?? null, info.variance_centavos ?? null);
    n++;
  }
  return n;
}

/** Conteo de snapshots (append-only). Nunca devuelve valores. */
export function contarSnapshots(db) {
  return db.prepare("SELECT COUNT(*) c FROM snapshot").get().c;
}

/** Metas vigentes del modelo, tal cual están declaradas; NULL nunca se convierte en cero. */
export function leerMetas(db) {
  try {
    return db.prepare(
      "SELECT etiqueta, target_centavos, deadline FROM meta ORDER BY etiqueta",
    ).all();
  } catch {
    return [];
  }
}

/**
 * Las metas ENTERAS —con la cadena de la migración 0039 (`orden`, `depende_de`, `estado`, `cuenta`)
 * y la `descripcion`—, para la puerta `set-meta` y `ops/metas.sh ver`. `leerMetas` sigue siendo la
 * forma corta que leen la reconciliación y el asesor, sin cambios.
 *
 * Un libro anterior a la 0039 se lee SIN explotar: `SELECT *` trae lo que haya y lo que falta sale
 * `null` (no declarado), nunca un valor por omisión. Sin tabla, `[]`.
 */
export function leerMetasModelo(db) {
  if (!tablaExiste(db, "meta")) return [];
  // El orden se aplica ACÁ y no en SQL: un `ORDER BY orden` revienta en un libro sin la columna.
  return db.prepare("SELECT * FROM meta").all().map((m) => ({
    etiqueta: m.etiqueta ?? null, descripcion: m.descripcion ?? null,
    target_centavos: m.target_centavos ?? null, deadline: m.deadline ?? null,
    orden: m.orden ?? null, depende_de: m.depende_de ?? null, estado: m.estado ?? null, cuenta: m.cuenta ?? null,
  })).sort((a, b) => Number(a.orden == null) - Number(b.orden == null) || (a.orden ?? 0) - (b.orden ?? 0)
    || String(a.etiqueta).localeCompare(String(b.etiqueta)));
}

/**
 * Los escalares del perfil del hogar que la entrevista del asesor pregunta (`dependientes`,
 * `caja_chica`), tal cual están: NULL nunca se vuelve cero. `null` si no hay fila (o tabla).
 * El modelo materializa UNA fila; si hubiera más, manda la última.
 */
export function leerPerfil(db) {
  if (!tablaExiste(db, "perfil")) return null;
  return db.prepare("SELECT dependientes, caja_chica FROM perfil ORDER BY id DESC LIMIT 1").get() ?? null;
}

/**
 * Inserta el snapshot entero (núcleo + deuda + metas) en UNA transacción.
 * Si falla cualquier satélite no queda una cabecera con apariencia de foto completa.
 */
export function insertSnapshotCompleto(db, { fecha, generado_en, core, deuda, metas = [] }) {
  db.exec("BEGIN");
  try {
    const snapshotId = insertSnapshot(db, { fecha, generado_en, ...core });
    insertSnapshotLineas(db, snapshotId, core.porCategoria);
    db.prepare(
      `INSERT INTO snapshot_deuda_resumen
         (snapshot_id, metodo, politica, completo, deuda_centavos, a_favor_centavos,
          n_deudas, n_listos, n_sin_dato)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      snapshotId, deuda.metodo, deuda.politica, deuda.completo ? 1 : 0,
      deuda.deuda_centavos, deuda.a_favor_centavos, deuda.n_deudas,
      deuda.n_listos, deuda.n_sin_dato,
    );
    const hitoStmt = db.prepare(
      `INSERT INTO snapshot_deuda_hito
         (snapshot_id, etiqueta, tipo, estado, posicion, precedida_por, motivo, saldo_centavos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const h of deuda.trayectoria) {
      hitoStmt.run(
        snapshotId, h.etiqueta, h.tipo, h.estado, h.posicion ?? null,
        h.precedida_por ?? null, h.motivo ?? null, h.saldo_centavos ?? null,
      );
    }
    const metaStmt = db.prepare(
      `INSERT INTO snapshot_meta
         (snapshot_id, etiqueta, declarado, motivo, target_centavos, acumulado_centavos,
          brecha_centavos, progreso_pct, deadline, estado, n_movimientos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const m of metas) {
      metaStmt.run(
        snapshotId, m.etiqueta, m.declarado ? 1 : 0, m.motivo ?? null,
        m.target_centavos ?? null, m.acumulado_centavos ?? null, m.brecha_centavos ?? null,
        m.progreso_pct ?? null, m.deadline ?? null, m.estado, m.n_movimientos,
      );
    }
    db.exec("COMMIT");
    return snapshotId;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
}

/** Serie de deuda total por snapshot; la salida al usuario decide si muestra los valores. */
export function leerTrayectoriaDeuda(db) {
  try {
    return db.prepare(
      `SELECT d.snapshot_id, s.fecha, d.deuda_centavos, d.completo
         FROM snapshot_deuda_resumen d JOIN snapshot s ON s.id = d.snapshot_id
        ORDER BY d.snapshot_id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Estados y sus movimientos para reportar intereses/IVA por tarjeta y periodo.
 * LEFT JOIN conserva un estado sin cargos explícitos: ése es un cero medido, distinto de
 * no haber ingerido el periodo. No devuelve archivo, hash ni ninguna credencial.
 */
export function leerMovimientosParaCostoTarjetas(db, { periodo = null } = {}) {
  try {
    const where = periodo ? "WHERE e.periodo = ?" : "";
    return db.prepare(
      `SELECT e.id AS estado_id, e.institucion, e.periodo,
              t.descripcion, t.monto_centavos
         FROM estado_cuenta e
         LEFT JOIN transaccion t ON t.estado_id = e.id
         ${where}
        ORDER BY e.institucion, e.periodo, e.id, t.ordinal`,
    ).all(...(periodo ? [periodo] : []));
  } catch {
    return [];
  }
}

// --- Modelo del hogar / onboarding (SPEC-onboarding§modelo, cierra SPEC-finanzas§2) ---

// Tablas del modelo del hogar (materialización reconstruible de estadoVigente). El ORDEN es el
// del DELETE: toda tabla con FK a `participante` (tarjeta, prestamo, seguro) va ANTES que él.
export const TABLAS_MODELO = ["tarjeta", "prestamo", "meta", "cuenta", "gasto_fijo", "evento", "seguro", "participante", "perfil", "ingreso", "prestacion"];

/**
 * MATERIALIZA el modelo del hogar desde una proyección de entidades (SPEC-onboarding§proyeccion-
 * derivada). RECONSTRUYE en TRANSACCIÓN: delete + re-insert de todas las tablas del modelo →
 * idempotente por construcción (re-proyectar el mismo vigente no duplica). La ETIQUETA es la
 * clave natural; los ids de fila NO son estables. `titular` (etiqueta de participante o
 * "mancomunada"/desconocido → NULL) se resuelve DENTRO de la transacción. Devuelve conteos.
 *
 * NO VACÍA UN VALOR EN SILENCIO (recibo 0260). Antes del primer DELETE compara el modelo que hay
 * contra la proyección (`vaciamientosDelModelo`): si una columna con valor quedaría vacía, LANZA
 * `ErrorDeVaciamiento` sin tocar un byte. Así se perdió el ingreso del hogar el 2026-09-06: el
 * slot se retiró en el código y la siguiente re-proyección —de otra entidad— lo dejó en NULL con
 * exit 0. La guarda vive ACÁ, en la única puerta que escribe el modelo, y no en cada llamador:
 * un llamador nuevo que la olvide no puede existir. `opts.aceptarVaciado` es la salida
 * INTENCIONAL y la usa un solo sitio (`materializarConGuarda` con `--force`).
 */
export function persistirModelo(db, proy, proyectadoDesde, opts = {}) {
  // I5 (recibo 0400): los campos migrados salen de SU resolución, también al re-proyectar. Las
  // observaciones nuevas de esta escritura se resuelven junto a las del libro y entran en la MISMA
  // transacción que el modelo: o queda todo, o nada.
  const datos = datosDeResolucion(opts.fuenteDeDatos ?? db, opts.nuevas);
  proy = proyeccionConResoluciones(proy, datos.porAlcance);
  if (!opts.aceptarVaciado) {
    const vaciamientos = vaciamientosDelModelo(leerModeloMaterializado(db), proy);
    if (vaciamientos.length) throw new ErrorDeVaciamiento(vaciamientos);
  }
  db.exec("BEGIN");
  try {
    if (opts.nuevas) insertarDatosNuevos(db, opts.nuevas);
    for (const t of TABLAS_MODELO) db.exec(`DELETE FROM ${t}`);

    const pStmt = db.prepare("INSERT INTO participante (nombre, laboral, sesion_id) VALUES (?, ?, ?)");
    const idPorEtiqueta = {};
    for (const p of proy.participantes) {
      const info = pStmt.run(p.etiqueta, p.laboral ?? null, proyectadoDesde);
      idPorEtiqueta[p.etiqueta] = Number(info.lastInsertRowid);
    }
    const titId = (t) => (t != null && idPorEtiqueta[t] != null ? idPorEtiqueta[t] : null); // mancomunada/desconocido → NULL

    const tStmt = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, msi, institucion, cat, cat_supuesto, pago_minimo_centavos, titular, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    for (const t of proy.tarjetas) tStmt.run(t.etiqueta, titId(t.titular), t.saldo_centavos ?? null, t.limite_centavos ?? null, t.tasa ?? null, t.corte ?? null, t.pago ?? null, t.msi ?? null, t.institucion ?? null, t.cat ?? null, t.cat_supuesto ?? null, t.pago_minimo_centavos ?? null, t.titular ?? null, proyectadoDesde);

    const prStmt = db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, dia_pago, pago_mensual_centavos, titular, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    for (const p of proy.prestamos) prStmt.run(p.etiqueta, titId(p.titular), p.monto_centavos ?? null, p.plazo ?? null, p.tasa ?? null, p.prioritaria ?? null, p.dia_pago ?? null, p.pago_mensual_centavos ?? null, p.titular ?? null, p.institucion ?? null, proyectadoDesde);

    // SPEC-finanzas§horizontes-H2 (migración 0039) — la cadena entra por la PROYECCIÓN. `?? null`,
    // jamás un default: una meta que no declaró su estado no es `activa` por omisión.
    const mStmt = db.prepare("INSERT INTO meta (etiqueta, descripcion, target_centavos, deadline, orden, depende_de, estado, cuenta, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
    for (const m of proy.metas) {
      mStmt.run(m.etiqueta, m.descripcion ?? null, m.target_centavos ?? null, m.deadline ?? null,
        m.orden ?? null, m.depende_de ?? null, m.estado ?? null, m.cuenta ?? null, proyectadoDesde);
    }

    // SPEC-F1§B1: el saldo del activo entra POR LA PROYECCIÓN (este INSERT), no por UPDATE —
    // un UPDATE moriría en la próxima re-proyección (delete+re-insert de TABLAS_MODELO).
    const cStmt = db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, de_gasto, titular, sesion_id) VALUES (?,?,?,?,?,?)");
    for (const c of proy.cuentas) cStmt.run(c.etiqueta, c.institucion ?? null, c.saldo_centavos ?? null, c.de_gasto ?? null, c.titular ?? null, proyectadoDesde);

    // `?? null` en las dos columnas nuevas, JAMÁS un default: una fila que no declaró su clase
    // se guarda SIN clase, y el lector la declara ausente. Un `?? "gasto-real"` acá afirmaría
    // "este dinero se consume" sobre una fila que no lo dijo (SPEC-FINANZAS§2, migración 0020).
    const gStmt = db.prepare(
      "INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, cuenta_destino, dia_pago, periodicidad, mes_de_pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
    );
    for (const g of proy.gastosFijos) {
      gStmt.run(g.etiqueta, g.monto_centavos ?? null, g.clase_flujo ?? null, g.cuenta_destino ?? null, g.dia_pago ?? null, g.periodicidad ?? null, g.mes_de_pago ?? null, proyectadoDesde);
    }

    const eStmt = db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)");
    for (const ev of proy.eventos) eStmt.run(ev.etiqueta, ev.descripcion ?? null, ev.deadline ?? null, proyectadoDesde);

    // SPEC-PL§E1/§E2 — el lado del ingreso entra por la PROYECCIÓN, como todo lo demás.
    // `?? null` en cada campo, NUNCA `?? 0`: un insumo ausente se guarda ausente y el lector
    // lo declara (perfil-laboral.mjs). Un 0 acá se sumaría sin quejarse.
    const iStmt = db.prepare(
      `INSERT INTO ingreso (etiqueta, modalidad, bruto_centavos, neto_centavos, periodicidad_pago, dia_pago,
                            dia_pago_2, inicio, aguinaldo_dias, dias_vacaciones, prima_vacacional_pct,
                            pct_destinado_aguinaldo, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const g of proy.ingresos || []) {
      iStmt.run(g.etiqueta, g.modalidad ?? null, g.bruto_centavos ?? null, g.neto_centavos ?? null,
        g.periodicidad_pago ?? null, g.dia_pago ?? null, g.dia_pago_2 ?? null,
        g.inicio ?? null, g.aguinaldo_dias ?? null, g.dias_vacaciones ?? null, g.prima_vacacional_pct ?? null,
        g.pct_destinado_aguinaldo ?? null, proyectadoDesde);
    }

    const bStmt = db.prepare(
      `INSERT INTO prestacion (etiqueta, titular, tipo, clase_flujo, monto_centavos, pct_propia, pct_patronal,
                               cadencia, desde, cuenta_destino, base_neto, dispone_en, disponibilidad, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const b of proy.prestaciones || []) {
      bStmt.run(b.etiqueta, b.titular ?? null, b.tipo ?? null, b.clase_flujo ?? null, b.monto_centavos ?? null,
        b.pct_propia ?? null, b.pct_patronal ?? null, b.cadencia ?? null, b.desde ?? null, b.cuenta_destino ?? null,
        b.base_neto ?? null, b.dispone_en ?? null, b.disponibilidad ?? null, proyectadoDesde);
    }

    const sStmt = db.prepare(
      `INSERT INTO seguro (etiqueta, tipo, estado, aseguradora, participante_id, prima_centavos,
                           periodicidad_pago, vigencia_desde, vigencia_hasta,
                           suma_asegurada_centavos, deducible_centavos, coaseguro_pct, carpeta, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const s of proy.seguros || []) {
      sStmt.run(s.etiqueta, s.tipo ?? null, s.estado, s.aseguradora ?? null, titId(s.participante_id),
        s.prima_centavos ?? null, s.periodicidad_pago ?? null, s.vigencia_desde ?? null,
        s.vigencia_hasta ?? null, s.suma_asegurada_centavos ?? null, s.deducible_centavos ?? null,
        s.coaseguro_pct ?? null, s.carpeta ?? null, proyectadoDesde);
    }

    const pf = proy.perfil || {};
    db.prepare(
      `INSERT INTO perfil (sesion_id, dependientes, ingreso_fijo, ingreso_variable, ingreso_variable_cadencia, caja_chica)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(proyectadoDesde, pf.dependientes ?? null, pf.ingreso_fijo ?? null, pf.ingreso_variable ?? null, pf.ingreso_variable_cadencia ?? null, pf.caja_chica ?? null);

    // El ✓ de un campo migrado también es SALIDA de su resolución (no en la base de `desfase`).
    if (!opts.fuenteDeDatos) materializarMarcasDeDatos(db, proy, datos);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return {
    participantes: proy.participantes.length, tarjetas: proy.tarjetas.length, prestamos: proy.prestamos.length,
    metas: proy.metas.length, cuentas: proy.cuentas.length, gastos_fijos: proy.gastosFijos.length,
    eventos: proy.eventos.length, ingresos: (proy.ingresos || []).length,
    prestaciones: (proy.prestaciones || []).length, seguros: (proy.seguros || []).length,
    deprecados_ignorados: proy.deprecadosIgnorados,
  };
}

/** Conteo de una entidad del modelo. Nunca devuelve valores. */
export function contarEntidad(db, tabla) {
  const permitidas = new Set(["participante", "perfil", "meta", "tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"]);
  if (!permitidas.has(tabla)) throw new Error(`tabla no permitida: ${tabla}`);
  return db.prepare(`SELECT COUNT(*) c FROM ${tabla}`).get().c;
}

/** Suma de instancias de entidad ya materializadas en la base (para la guarda). No cuenta perfil. */
export function totalEntidadesDB(db) {
  let n = 0;
  // Tiene que espejar EXACTAMENTE a `totalEntidades(proy)`: la guarda compara este número
  // contra aquél, y una entidad que cuente de un lado y no del otro convierte una caída real
  // en un crecimiento aparente — la guarda diría OK justo cuando iba a borrar.
  for (const t of ["participante", "tarjeta", "prestamo", "meta", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"]) n += contarEntidad(db, t);
  return n;
}

/**
 * MATERIALIZA con GUARDA (FC-029/Parte A): antes de reconstruir, compara el modelo ACTUAL con la
 * proyección NUEVA y ABORTA si materializar borraría datos en silencio (proyección vacía sobre
 * modelo poblado, caída ≥ umbral, o slots no-mapeados) — salvo `force`. Devuelve el veredicto sin
 * tocar la base cuando aborta. LEAK-SAFE: conteos + motivos, nunca valores.
 * @returns {{ok:boolean, motivo:(string|null), alarma?:boolean, actual:number, nuevo:number, noMapeados:string[], vaciamientos:object[], counts?:Object}}
 */
export function materializarConGuarda(db, proy, proyectadoDesde, opts = {}) {
  const actual = totalEntidadesDB(db);
  const nuevo = totalEntidades(proy);
  const noMapeados = proy.noMapeados || [];
  // La guarda de FILAS (conteo) y la de COLUMNAS (vaciamiento) son dos preguntas: la primera no
  // ve una columna que se vacía, y por eso el ingreso del hogar se fue sin mover ningún número.
  const vaciamientos = vaciamientosDelModelo(leerModeloMaterializado(db), proyeccionResuelta(db, proy));
  const g = evaluarMaterializacion({ actual, nuevo, noMapeados: noMapeados.length, force: !!opts.force });
  if (!g.ok) return { ok: false, motivo: g.motivo, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos };
  if (vaciamientos.length && !opts.force) {
    return { ok: false, motivo: MOTIVO_VACIAMIENTO, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos };
  }
  const counts = persistirModelo(db, proy, proyectadoDesde, { aceptarVaciado: !!opts.force });
  return { ok: true, motivo: null, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos, counts };
}

/**
 * Las filas del modelo materializado, por tabla (`SELECT *`), para `vaciamientosDelModelo`. Una
 * tabla que no existe (base sin migrar) se omite: no hay nada en ella que se pueda vaciar.
 */
export function leerModeloMaterializado(db) {
  const out = {};
  for (const t of TABLAS_MODELO) if (tablaExiste(db, t)) out[t] = db.prepare(`SELECT * FROM ${t}`).all();
  return out;
}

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
 * ¿El modelo materializado es el que el store proyecta HOY? (recibo 0252). Materializa `proy` en
 * una base EN MEMORIA con `persistirModelo` —la MISMA definición que escribe el ledger, no una
 * copia— y compara tabla por tabla contra `db`, por clave natural (etiqueta; `nombre` en
 * `participante`; una sola fila en `perfil`) y sin `id`/`sesion_id` (no son estables). Un
 * `participante_id` se compara por el NOMBRE al que apunta.
 *
 * Existe porque re-proyectar aplica TODO lo que el store tenga pendiente, no sólo lo que el
 * comando de hoy agregó: un slot escrito sin re-proyectar (`slot-set` sin `--db`) queda en el
 * store esperando a la próxima. Un comando que promete tocar UNA entidad tiene que saber si
 * re-proyectar movería otras. Una columna que una de las dos bases no tiene (base sin migrar) no
 * se compara. LEAK-SAFE: tabla, clave y NOMBRES de columna; jamás un valor.
 * @returns {{tabla:string, clave:string, tipo:"falta"|"sobra"|"difiere", columnas?:string[]}[]}
 */
export function desfaseDelModelo(db, proy, migrationsDir) {
  const mem = openLedger(":memory:");
  migrate(mem, migrationsDir);
  persistirModelo(mem, proy, "desfase", { fuenteDeDatos: db });
  const filas = (base, tabla, comunes) => {
    if (!tablaExiste(base, tabla)) return new Map();
    const nombres = tablaExiste(base, "participante")
      ? new Map(base.prepare("SELECT id, nombre FROM participante").all().map((r) => [r.id, r.nombre]))
      : new Map();
    const out = new Map();
    for (const r of base.prepare(`SELECT * FROM ${tabla}`).all()) {
      const clave = tabla === "perfil" ? "perfil" : String(tabla === "participante" ? r.nombre : r.etiqueta);
      const fila = {};
      for (const c of comunes) fila[c] = c === "participante_id" ? (nombres.get(r[c]) ?? null) : r[c];
      out.set(clave, fila);
    }
    return out;
  };
  const columnas = (base, tabla) => (tablaExiste(base, tabla)
    ? base.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all().map((r) => r.name) : []);
  const desfase = [];
  for (const tabla of TABLAS_MODELO) {
    const enDb = new Set(columnas(db, tabla));
    const comunes = columnas(mem, tabla).filter((c) => enDb.has(c) && c !== "id" && c !== "sesion_id");
    const actual = filas(db, tabla, comunes);
    const proyectado = filas(mem, tabla, comunes);
    for (const [clave, fila] of proyectado) {
      if (!actual.has(clave)) { desfase.push({ tabla, clave, tipo: "falta" }); continue; }
      const otra = actual.get(clave);
      const difieren = comunes.filter((c) => (fila[c] ?? null) !== (otra[c] ?? null));
      if (difieren.length) desfase.push({ tabla, clave, tipo: "difiere", columnas: difieren });
    }
    for (const clave of actual.keys()) if (!proyectado.has(clave)) desfase.push({ tabla, clave, tipo: "sobra" });
  }
  mem.close();
  return desfase;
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

// --- Un dato entre dos fuentes (I5, recibo 0400; migración 0050) ---------------------------

const COLUMNAS_OBSERVACION = "id, entidad, etiqueta, clave, campo, valor, canal, fuente, efectivo_en, evidencia, autor, capturado_en, origen";
/** Las observaciones de datos, en orden de captura. Sin la tabla (libro sin migrar): []. */
export function leerObservacionesDato(db) {
  return tablaExiste(db, "observacion_dato") ? db.prepare(`SELECT ${COLUMNAS_OBSERVACION} FROM observacion_dato ORDER BY id`).all() : [];
}
export function leerResolucionesDato(db) {
  return tablaExiste(db, "resolucion_dato") ? db.prepare("SELECT id, entidad, clave, campo, acto, observacion_id, autor, resuelto_en FROM resolucion_dato ORDER BY id").all() : [];
}
export function leerSolicitudesDato(db) {
  return tablaExiste(db, "solicitud_dato") ? db.prepare("SELECT id, entidad, clave, campo, autor, pedido_en FROM solicitud_dato ORDER BY id").all() : [];
}

/**
 * Lo que el libro sabe de los datos migrados MÁS lo que esta escritura trae (`nuevas`), resuelto
 * por alcance. Las nuevas reciben el id que tendrán al insertarse en orden (la tabla es append-only:
 * ningún hueco por borrado), así una resolución nueva puede nombrar a una observación nueva.
 */
export function datosDeResolucion(db, nuevas = null) {
  const observaciones = leerObservacionesDato(db);
  const resoluciones = leerResolucionesDato(db);
  let siguiente = observaciones.reduce((m, o) => Math.max(m, o.id), 0);
  const obsNuevas = (nuevas?.observaciones ?? []).map((o) => ({ ...o, id: ++siguiente }));
  let sigRes = resoluciones.reduce((m, r) => Math.max(m, r.id), 0);
  const resNuevas = (nuevas?.resoluciones ?? []).map((r) => ({ ...r, id: ++sigRes }));
  const todas = [...observaciones, ...obsNuevas];
  const retirados = new Set(tablaExiste(db, "documento_retirado") ? db.prepare("SELECT origen_sha256 FROM documento_retirado").all().map((r) => String(r.origen_sha256).toLowerCase()) : []);
  // D1 (recibo 0423): la lectura de un estado se fecha con el corte de su tarjeta (`fechaDelHecho`).
  const cortes = cortesDeFichas(tablaExiste(db, "tarjeta") ? db.prepare("SELECT etiqueta, corte FROM tarjeta").all() : []);
  return { observaciones: todas, resoluciones: [...resoluciones, ...resNuevas], obsNuevas, resNuevas, retirados,
    porAlcance: resolverTodo({ observaciones: todas, resoluciones: [...resoluciones, ...resNuevas], cortes }) };
}

/** La proyección con los campos migrados resueltos (para la guarda de vaciamiento de un llamador). */
export function proyeccionResuelta(db, proy, nuevas = null) {
  return proyeccionConResoluciones(proy, datosDeResolucion(db, nuevas).porAlcance);
}

/** Inserta, en la transacción del llamador, lo nuevo de una escritura. Juzga la forma otra vez. */
function insertarDatosNuevos(db, nuevas) {
  const oStmt = db.prepare(`INSERT INTO observacion_dato (entidad, etiqueta, clave, campo, valor, canal, fuente, efectivo_en, evidencia, autor, capturado_en, origen)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const o of nuevas.observaciones ?? []) {
    const v = validarObservacion(o);
    if (!v.ok) throw new Error(`observacion-invalida: ${v.errores.join(",")}`);
    oStmt.run(o.entidad, o.etiqueta, o.clave, o.campo, String(o.valor), o.canal, o.fuente ?? null, o.efectivo_en ?? null, o.evidencia ?? null, o.autor ?? null, o.capturado_en, o.origen);
  }
  const rStmt = db.prepare("INSERT INTO resolucion_dato (entidad, clave, campo, acto, observacion_id, autor, resuelto_en) VALUES (?,?,?,?,?,?,?)");
  for (const r of nuevas.resoluciones ?? []) {
    if (!ACTOS_DE_RESOLUCION.includes(r.acto)) throw new Error("resolucion-invalida");
    rStmt.run(r.entidad, r.clave, r.campo, r.acto, r.observacion_id, r.autor ?? null, r.resuelto_en);
  }
  const sStmt = db.prepare("INSERT INTO solicitud_dato (entidad, clave, campo, autor, pedido_en) VALUES (?,?,?,?,?)");
  for (const x of nuevas.solicitudes ?? []) sStmt.run(x.entidad, x.clave, x.campo, x.autor ?? null, x.pedido_en);
}

/**
 * El ✓ de cada campo migrado con observaciones, como lo dice `marcaDeDato`: se escribe sólo si
 * cambia (fuente, fecha o documento citado) y se borra si la resolución no da marca. Las marcas
 * de campos sin observaciones no se tocan. La etiqueta es la de la fila del modelo.
 */
function materializarMarcasDeDatos(db, proy, datos) {
  if (!tablaExiste(db, "verificacion")) return;
  const marcas = leerVerificaciones(db);
  for (const r of datos.porAlcance.values()) {
    const fila = (proy[LISTA_DE_ENTIDAD[r.entidad]] ?? []).find((f) => claveDeAlcance(r.entidad, f.etiqueta, r.campo) === `${r.entidad}|${r.clave}|${r.campo}`);
    if (!fila) continue;
    const quiere = marcaDeDato(r, { retirados: datos.retirados });
    const hay = marcas.filter((m) => m.entidad === r.entidad && m.campo === r.campo && etiquetasEquivalentes(m.etiqueta, fila.etiqueta));
    const igual = quiere && hay.length === 1 && hay[0].etiqueta === fila.etiqueta && hay[0].fuente === quiere.fuente
      && hay[0].verificado_en === quiere.verificado_en && (quiere.nota == null || hay[0].nota === quiere.nota);
    if (igual) continue;
    for (const m of hay) borrarVerificacion(db, m);
    if (quiere) marcarVerificacion(db, { entidad: r.entidad, etiqueta: fila.etiqueta, campo: r.campo, ...quiere });
  }
}

/**
 * LA PUERTA DE UNA OBSERVACIÓN QUE NO RE-PROYECTA (I6, recibo 0401): atestiguar un valor (`verificar
 * marcar`) y la lectura que una ingesta de estado aceptó llegan por acá. No es un UPDATE suelto: se
 * insertan las observaciones (y, si su alcance no tenía ninguna, primero lo de antes con su
 * procedencia real), se resuelven con lo del libro y la fila se MATERIALIZA con el mismo
 * `proyeccionConResoluciones` que compone toda re-proyección —así la siguiente reconstrucción da lo
 * mismo— junto con su ✓, en UNA transacción. Cada observación nombra su fila por `entidad`+`etiqueta`
 * (tarjeta y préstamo homónimos son dos alcances). Devuelve el estado resuelto de cada una.
 */
export function aplicarObservaciones(db, observaciones) {
  const previos = datosDeResolucion(db);
  const marcas = leerVerificaciones(db);
  const nuevas = [];
  const filas = new Map();
  const alcances = [];
  for (const o of observaciones) {
    const fila = filaDeEntidad(db, o.entidad, o.etiqueta);
    if (!fila) return { ok: false, motivo: "entidad-inexistente" };
    const k = claveDeAlcance(o.entidad, fila.etiqueta, o.campo);
    if (!previos.porAlcance.has(k) && !alcances.includes(k)) {
      const marca = marcas.find((m) => m.entidad === o.entidad && m.campo === o.campo && etiquetasEquivalentes(m.etiqueta, fila.etiqueta)) ?? null;
      const h = observacionHistorica({ entidad: o.entidad, etiqueta: fila.etiqueta, campo: o.campo, valor: fila[CAMPOS_MIGRADOS_COLUMNA(o.entidad, o.campo)], marca, capturado_en: o.capturado_en });
      if (h) nuevas.push(h);
    }
    nuevas.push({ ...o, etiqueta: fila.etiqueta, clave: k.split("|")[1], valor: String(o.valor) });
    filas.set(`${o.entidad}|${k.split("|")[1]}`, { entidad: o.entidad, fila });
    if (!alcances.includes(k)) alcances.push(k);
  }
  const datos = datosDeResolucion(db, { observaciones: nuevas });
  const porAlcance = new Map(alcances.map((k) => [k, datos.porAlcance.get(k)]));
  const proy = {};
  for (const { entidad, fila } of filas.values()) (proy[LISTA_DE_ENTIDAD[entidad]] ??= []).push(fila);
  const resuelta = proyeccionConResoluciones(proy, porAlcance);
  db.exec("BEGIN");
  try {
    insertarDatosNuevos(db, { observaciones: nuevas });
    for (const [entidad, lista] of Object.entries(LISTA_DE_ENTIDAD)) {
      for (const fila of resuelta[lista] ?? []) {
        const antes = proy[lista].find((f) => f.etiqueta === fila.etiqueta);
        for (const def of Object.values(CAMPOS_MIGRADOS[entidad])) {
          if (fila[def.columna] === antes[def.columna]) continue;
          db.prepare(`UPDATE ${entidad} SET ${def.columna} = ? WHERE etiqueta = ?`).run(fila[def.columna], fila.etiqueta);
        }
      }
    }
    materializarMarcasDeDatos(db, resuelta, { ...datos, porAlcance });
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* ya abortó */ }
    throw e;
  }
  return { ok: true, estados: alcances.map((k) => ({ alcance: k, estado: porAlcance.get(k).estado })), estado: porAlcance.get(alcances.at(-1))?.estado };
}

/**
 * ATESTIGUAR un campo migrado (I5): «este valor lo dice este papel, de esta fecha». Ya no es un
 * sello suelto: es una observación del MISMO valor que el modelo tiene (documento si la fuente
 * verifica; respuesta si es `declarado`), y el ✓ sale de la resolución. El valor no cambia —se
 * atestigua lo que ya está—: entra por `aplicarObservaciones`.
 */
export function atestiguarDato(db, { entidad, etiqueta, campo, fuente, fecha, nota = null, autor = null, capturado_en }) {
  const fila = filaDeEntidad(db, entidad, etiqueta);
  if (!fila) return { ok: false, motivo: "entidad-inexistente" };
  const canal = canalDeFuente(fuente);
  const evidencia = canal === "documento" ? evidenciaDeNota(nota) : null;
  return aplicarObservaciones(db, [{ entidad, etiqueta: fila.etiqueta, campo, valor: String(fila[CAMPOS_MIGRADOS_COLUMNA(entidad, campo)]),
    canal, fuente, efectivo_en: fecha, evidencia, autor, capturado_en, origen: evidencia ? "lectura" : "respuesta" }]);
}
const CAMPOS_MIGRADOS_COLUMNA = (entidad, campo) => CAMPOS_MIGRADOS[entidad][campo].columna;

/** Marca (o re-marca) un campo como verificado. UNIQUE ⇒ la última verificación gana. */
export function marcarVerificacion(db, v) {
  db.prepare(
    `INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en, nota)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(entidad, etiqueta, campo)
     DO UPDATE SET fuente = excluded.fuente, verificado_en = excluded.verificado_en, nota = excluded.nota`,
  ).run(v.entidad, v.etiqueta, v.campo, v.fuente, v.verificado_en, v.nota ?? null);
}

// --- Aserciones de saldo (SPEC-F1§A1: balance assertions fechadas) ------------

/**
 * Inserta/reemplaza una aserción de saldo por su clave natural (institucion, periodo).
 * ON CONFLICT REPLACE: la nueva gana — un documento re-ingerido reemplaza su aserción,
 * el documento manda siempre (misma semántica que marcarVerificacion).
 * NO valida `convencion` acá el DDL; el guard fail-closed vive en la lib de §A3 y en el
 * llamador. Devuelve el id de la fila resultante.
 */
export function upsertAsercion(db, a) {
  // SPEC-F2§B10 — el veredicto (tipo/dirección/residual) viaja con la aserción. NULL por default.
  // SPEC-F2§D1/§H1 (migración 0030) — y el término de alcance pie↔resumen: una re-ingesta lo
  // REEMPLAZA como a los saldos, porque es un hecho del MISMO documento.
  const info = db.prepare(
    `INSERT INTO asercion_saldo
       (institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en,
        veredicto_tipo, veredicto_direccion, residual_centavos, saldo_a_meses_centavos, alcance_pie_resumen_centavos)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(institucion, periodo) DO UPDATE SET
       convencion = excluded.convencion,
       saldo_anterior_centavos = excluded.saldo_anterior_centavos,
       saldo_cierre_centavos = excluded.saldo_cierre_centavos,
       origen_sha256 = excluded.origen_sha256,
       fuente = excluded.fuente,
       creada_en = excluded.creada_en,
       veredicto_tipo = excluded.veredicto_tipo,
       veredicto_direccion = excluded.veredicto_direccion,
       residual_centavos = excluded.residual_centavos,
       saldo_a_meses_centavos = excluded.saldo_a_meses_centavos,
       alcance_pie_resumen_centavos = excluded.alcance_pie_resumen_centavos`,
  ).run(
    a.institucion, a.periodo, a.convencion,
    a.saldo_anterior_centavos ?? null, a.saldo_cierre_centavos,
    a.origen_sha256, a.fuente, a.creada_en,
    a.veredicto_tipo ?? null, a.veredicto_direccion ?? null, a.residual_centavos ?? null,
    a.saldo_a_meses_centavos ?? null, a.alcance_pie_resumen_centavos ?? null,
  );
  return Number(info.lastInsertRowid);
}

/**
 * SPEC-F2§D1/§H1 (migración 0030) — el RELLENO del término de alcance de UNA aserción ya
 * persistida. Escribe SÓLO ese campo, y SÓLO donde hoy es NULL y la huella coincide con la del
 * documento que se releyó: un relleno jamás pisa un valor, jamás toca un saldo y jamás escribe
 * sobre la aserción de otro documento. El `WHERE` es la garantía, no el llamador.
 *
 * Devuelve las filas afectadas: 0 ⇒ no había una aserción con esa huella y el campo en NULL (el
 * caller lo dice, no inventa éxito).
 */
export function rellenarAlcanceDeAsercion(db, { institucion, periodo, origen_sha256, alcance_pie_resumen_centavos }) {
  if (!Number.isInteger(alcance_pie_resumen_centavos)) throw new Error("rellenarAlcanceDeAsercion: el término tiene que ser un entero de centavos");
  const info = db.prepare(
    `UPDATE asercion_saldo SET alcance_pie_resumen_centavos = ?
       WHERE institucion = ? AND periodo = ? AND origen_sha256 = ? AND alcance_pie_resumen_centavos IS NULL`,
  ).run(alcance_pie_resumen_centavos, institucion, periodo, origen_sha256);
  return info.changes;
}

/**
 * SPEC-F2§B10 (fork A1 live) — `re-veredicto`: actualiza SÓLO las columnas de veredicto de una
 * aserción YA existente (tipo/dirección/residual), JAMÁS los saldos ni los movimientos. Es la
 * contraparte no-destructiva de la re-ingesta: cuando cambia la LÓGICA de veredicto (p. ej. A1) pero
 * el extract es idéntico al bendecido, el mes se re-etiqueta sin borrar/reinsertar nada. `ok` ⇒ las
 * tres columnas a NULL (curado); `descuadre-explicable` ⇒ sus valores. Devuelve filas afectadas:
 * 0 ⇒ no había aserción (el caller rechaza — re-veredicto no CREA aserciones).
 */
export function actualizarVeredictoAsercion(db, { institucion, periodo, veredicto_tipo = null, veredicto_direccion = null, residual_centavos = null }) {
  const info = db.prepare(
    `UPDATE asercion_saldo SET veredicto_tipo = ?, veredicto_direccion = ?, residual_centavos = ?
       WHERE institucion = ? AND periodo = ?`,
  ).run(veredicto_tipo, veredicto_direccion, residual_centavos, institucion, periodo);
  return info.changes;
}

/**
 * Todas las aserciones de saldo (filas completas — las consume la lib de §A3, nunca un
 * CLI directo). Devuelve [] si la tabla aún no existe (migración 0011): mismo patrón
 * degradable que leerRetiradas / leerVerificaciones.
 */
export function leerAserciones(db) {
  try {
    // Degradación GRACEFUL a un esquema más viejo: si la columna de deuda a-meses (0017) aún no
    // existe, se selecciona NULL en su lugar — así `verificar saldos` (sólo-lectura, no migra)
    // sigue leyendo las aserciones de un ledger sin esa migración en vez de devolver [] por error.
    const cols = db.prepare("PRAGMA table_info(asercion_saldo)").all().map((c) => c.name);
    const aMeses = cols.includes("saldo_a_meses_centavos") ? "saldo_a_meses_centavos" : "NULL AS saldo_a_meses_centavos";
    // Misma degradación para el término de alcance (0030): un ledger sin migrar se lee con NULL,
    // que es exactamente "este documento no declaró el término" y E1/E2 se evalúan como siempre.
    const alcance = cols.includes("alcance_pie_resumen_centavos") ? "alcance_pie_resumen_centavos" : "NULL AS alcance_pie_resumen_centavos";
    return db.prepare(
      `SELECT institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en,
              veredicto_tipo, veredicto_direccion, residual_centavos, ${aMeses}, ${alcance}
         FROM asercion_saldo ORDER BY institucion, periodo`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Suma AGREGADA de movimientos por (institucion, periodo) del estado que los contiene.
 * La aserción de §A1 se juzga contra esta suma (§A3). Devuelve conteo `n` para distinguir
 * "sin transacciones" (aserción huérfana) de "suma cero". Un estado sin transacciones
 * igual aparece (LEFT JOIN) con n=0 y suma=0. AGREGADO, jamás filas ni descripciones.
 */
export function movimientosPorEstado(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo,
              COALESCE(SUM(t.monto_centavos), 0) AS suma_centavos,
              COUNT(t.id) AS n
         FROM estado_cuenta ec
         LEFT JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.institucion, ec.periodo`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Por cada estado_cuenta con movimientos: su etiqueta y la fecha de su ÚLTIMO movimiento. Es lo
 * que MIDE la convención de etiqueta de una cuenta (`desfaseDeEtiqueta`, `lib/cobertura.mjs`):
 * dónde cae el cierre del periodo respecto del mes que lo nombra. METADATO: ni un importe, ni una
 * descripción. Un estado sin movimientos no aparece (no dice nada de dónde cierra). [] si la
 * tabla aún no existe.
 */
export function ultimasFechasDeEstados(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo, MAX(t.fecha) AS ultima
         FROM estado_cuenta ec
         JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Por cada estado_cuenta: el `saldo_centavos` de su transacción de MAYOR ordinal (el cierre
 * DERIVABLE del backfill §A4 — el ordinal es determinista por construcción, la fecha no
 * ordena dentro de un ciclo) y el conteo de transacciones. `saldo_ultima` NULL ⇒ no-derivable.
 * AGREGADO por estado; jamás filas ni descripciones. [] si la tabla aún no existe.
 */
export function estadosConSaldoUltimo(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo, ec.origen_sha256 AS origen_sha256,
              (SELECT t.saldo_centavos FROM transaccion t WHERE t.estado_id = ec.id ORDER BY t.ordinal DESC LIMIT 1) AS saldo_ultima,
              (SELECT COUNT(*) FROM transaccion t WHERE t.estado_id = ec.id) AS n
         FROM estado_cuenta ec
        ORDER BY ec.institucion, ec.periodo`,
    ).all();
  } catch {
    return [];
  }
}

// --- Meses congelados (SPEC-F1§C1: cleared→locked, con historial de descongelo) ----

/**
 * ¿Está congelado (I, P) HOY? Se DERIVA: existe fila vigente (descongelado_en IS NULL).
 * `false` si la tabla aún no existe (migración 0013): patrón degradable de leerRetiradas —
 * un candado que aún no existe no puede bloquear nada.
 */
export function mesCongelado(db, institucion, periodo) {
  try {
    return Boolean(
      db.prepare("SELECT 1 ok FROM mes_congelado WHERE institucion=? AND periodo=? AND descongelado_en IS NULL").get(institucion, periodo),
    );
  } catch {
    return false;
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

/** ¿Existe la tabla? Para que una vista de sólo lectura no explote sobre una db sin migrar. */
export function tablaExiste(db, nombre) {
  return Boolean(
    db.prepare("SELECT 1 ok FROM sqlite_master WHERE type='table' AND name=?").get(nombre),
  );
}

/** Pagos de la boda (FOTO: cuánto falta hoy). [] si la tabla aún no existe (migración 0010). */
export function leerBodaPagos(db) {
  if (!tablaExiste(db, "boda_pago")) return [];
  return db.prepare(
    "SELECT proveedor, restante_centavos, fecha_estimada, regla_fecha, importado_en FROM boda_pago ORDER BY fecha_estimada, proveedor",
  ).all();
}

// --- Declaraciones del capitán (SPEC-tablero§14-H, D2; migración 0031) -----------------------

/**
 * Las declaraciones guardadas (disponible del mes, abono extra, diferido, parcialidad), con su
 * fecha. [] si la tabla aún no existe: un libro sin la 0031 no tiene ninguna, y eso es ausencia,
 * no error. Qué declaración VALE hoy lo decide `declaracionesVigentes` (lib/declaraciones.mjs).
 */
export function leerDeclaraciones(db) {
  if (!tablaExiste(db, "declaracion")) return [];
  // Un libro sin la 0033 no tiene la columna `pct` (ni ninguna declaración de porcentaje): se lee
  // como NULL en vez de fallar — los lectores de este módulo degradan, jamás migran.
  const conPct = db.prepare("PRAGMA table_info(declaracion)").all().some((c) => c.name === "pct");
  return db.prepare(
    `SELECT clase, sujeto, mes, centavos, ${conPct ? "pct" : "NULL AS pct"}, fuente, declarado_en FROM declaracion ORDER BY clase, sujeto, mes`,
  ).all();
}

/**
 * Guarda (o reemplaza) UNA declaración por su clave (clase, sujeto, mes): la última palabra gana
 * y se re-fecha, como `marcarVerificacion`. Borrar e insertar en UNA transacción porque la clave
 * única cubre los NULL con COALESCE (en SQLite dos NULL no chocan), y un `ON CONFLICT` no puede
 * apuntar a esa expresión. La forma y el vocabulario los juzga `erroresDeDeclaracion` antes; el
 * CHECK de la migración los vuelve a exigir acá. Devuelve si ya había una (reemplazo).
 */
export function guardarDeclaracion(db, d) {
  const sujeto = d.sujeto ?? null;
  const mes = d.mes ?? null;
  db.exec("BEGIN");
  try {
    const previa = db.prepare(
      "DELETE FROM declaracion WHERE clase = ? AND COALESCE(sujeto, '') = COALESCE(?, '') AND COALESCE(mes, '') = COALESCE(?, '')",
    ).run(d.clase, sujeto, mes).changes;
    // Una clase de dinero lleva `centavos`; una de porcentaje lleva `pct` (migración 0033). El CHECK
    // de la base exige que la otra columna vaya en NULL.
    db.prepare(
      "INSERT INTO declaracion (clase, sujeto, mes, centavos, pct, fuente, declarado_en) VALUES (?, ?, ?, ?, ?, 'declarado', ?)",
    ).run(d.clase, sujeto, mes, d.centavos ?? null, d.pct ?? null, d.declarado_en);
    db.exec("COMMIT");
    return { reemplazo: previa > 0 };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// --- «Ya lo pagué» (SPEC-finanzas§pago-hecho, migración 0037) -------------------------------

/**
 * Las marcas de pago, vivas y retiradas, en orden de fecha. [] si la tabla aún no existe: un libro
 * sin la 0037 no tiene ninguna, y eso es ausencia, no error. El ESTADO de cada una no está acá: lo
 * deriva `evaluarPagosHechos` (lib/pago-hecho.mjs) contra `evidenciaDePagosHechos`.
 */
export function leerPagosHechos(db) {
  if (!tablaExiste(db, "pago_hecho")) return [];
  // `traspaso_de` (0051, recibo 0402): un libro de lectura sin migrar no la tiene, y entonces ninguna
  // marca es un traspaso (NULL), que es exactamente lo que ese libro decía.
  const conTraspaso = db.prepare("PRAGMA table_info(pago_hecho)").all().some((c) => c.name === "traspaso_de");
  return db.prepare(
    `SELECT id, entidad, etiqueta, fecha, centavos, tipo, fuente, declarado_en, retirado_en, retiro_motivo,
            ${conTraspaso ? "traspaso_de" : "NULL AS traspaso_de"}
       FROM pago_hecho ORDER BY fecha, id`,
  ).all();
}

/**
 * Escribe UNA marca. La forma la juzga `erroresDePagoHecho` antes y los CHECK de la 0037 la vuelven
 * a exigir acá; una marca viva idéntica la niega el índice único (quien llama la busca antes con
 * `pagoHechoVivoIdentico` para decirlo con palabras). Devuelve el `id`.
 */
export function guardarPagoHecho(db, m) {
  const r = db.prepare(
    "INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, fuente, declarado_en, traspaso_de) VALUES (?, ?, ?, ?, ?, 'declarado', ?, ?)",
  ).run(m.entidad, m.etiqueta, m.fecha, m.centavos, m.tipo, m.declarado_en, m.traspaso_de ?? null);
  return Number(r.lastInsertRowid);
}

/** ¿Ya hay una marca VIVA con la misma (entidad, etiqueta, fecha, centavos)? Devuelve su id o null. */
export function pagoHechoVivoIdentico(db, m) {
  if (!tablaExiste(db, "pago_hecho")) return null;
  const r = db.prepare(
    "SELECT id FROM pago_hecho WHERE entidad = ? AND etiqueta = ? AND fecha = ? AND centavos = ? AND retirado_en IS NULL",
  ).get(m.entidad, m.etiqueta, m.fecha, m.centavos);
  return r ? r.id : null;
}

/** Retira UNA marca viva (no se borra: queda como historia). Devuelve cuántas filas cambió (0 ó 1). */
export function retirarPagoHecho(db, { id, motivo, fecha }) {
  return db.prepare(
    "UPDATE pago_hecho SET retirado_en = ?, retiro_motivo = ? WHERE id = ? AND retirado_en IS NULL",
  ).run(fecha, motivo, id).changes;
}

/**
 * LA EVIDENCIA contra la que se confirma una marca (§pago-hecho-3), en SÓLO LECTURA:
 *   · cada estado de cuenta VIGENTE (los que siguen en `estado_cuenta`) con su CORTE —el último
 *     movimiento que el libro conoce de él, la derivación de `ultimasFechasDeEstados`— y sus
 *     movimientos que BAJAN una deuda (monto positivo, convención `deuda`);
 *   · la actividad provisional, también sólo lo que baja una deuda.
 * Sólo fecha, monto e id: ni una descripción (la categoría no es evidencia, y el texto no se lee).
 */
export function evidenciaDePagosHechos(db) {
  const estados = [];
  if (tablaExiste(db, "estado_cuenta") && tablaExiste(db, "transaccion")) {
    const filas = db.prepare(
      `SELECT ec.id AS estado_id, ec.institucion, ec.periodo, ec.origen_sha256 AS sha,
              (SELECT MAX(t2.fecha) FROM transaccion t2 WHERE t2.estado_id = ec.id) AS corte
         FROM estado_cuenta ec ORDER BY ec.institucion, ec.periodo, ec.id`,
    ).all();
    const movs = db.prepare("SELECT id, fecha, monto_centavos FROM transaccion WHERE estado_id = ? AND monto_centavos > 0 ORDER BY fecha, id");
    for (const e of filas) {
      estados.push({ sha: e.sha, institucion: e.institucion, periodo: e.periodo, corte: e.corte ?? null, movimientos: movs.all(e.estado_id) });
    }
  }
  const actividad = leerActividadProvisional(db).movimientos
    .filter((m) => Number.isInteger(m.monto_centavos) && m.monto_centavos > 0)
    .map((m) => ({ id: m.id, institucion: m.institucion, fecha: m.fecha, monto_centavos: m.monto_centavos }));
  return { estados, actividad };
}

/** Borra la verificación de un campo. Se usa cuando el VALOR cambia sin declarar fuente:
 *  una marca vieja no puede quedar pegada a un valor nuevo. */
export function borrarVerificacion(db, { entidad, etiqueta, campo }) {
  try {
    return db.prepare("DELETE FROM verificacion WHERE entidad=? AND etiqueta=? AND campo=?")
      .run(entidad, etiqueta, campo).changes;
  } catch { return 0; }
}

// --- Aprendizaje del carril manual (SPEC: reporte «Carril manual de ingesta») --------------

/**
 * Inserta los eventos de aprendizaje del carril manual. APPEND-ONLY: no hay UPDATE ni DELETE
 * desde las superficies de producto. La fila ya viene validada por `aprendizaje-ingesta.mjs`;
 * acá se escribe tal cual. Devuelve cuántas filas se insertaron.
 *
 * PRIVACIDAD: `delta_glifos` y `campos_provistos` viajan como JSON; jamás un importe, una
 * descripción, una fecha financiera, un token ni un motivo libre — el esquema NO tiene esas
 * columnas (migración 0027). `ancla_de_clase` (migración 0028) es UN bit de la forma de una
 * dirección mal leída, jamás la clase ni el texto que matcheó.
 */
export function insertAprendizajeIngesta(db, eventos = []) {
  const stmt = db.prepare(
    `INSERT INTO aprendizaje_ingesta
       (creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion,
        delta_glifos, n_cambios_glifo, campos_provistos, ancla_de_clase, fuente_estado,
        decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (const e of eventos) {
    n += stmt.run(
      e.creado_en, e.estado_id, e.perfil, e.fila_ref ?? null, e.modo_fallo, e.operacion,
      e.direccion ?? null, e.campo_asercion ?? null, e.delta_glifos ?? "[]", e.n_cambios_glifo ?? 0,
      e.campos_provistos ?? null, e.ancla_de_clase ?? null, e.fuente_estado, e.decidido_por_capitan,
      e.asercion_posible, e.cuadre_exacto, e.composicion_cierra,
    ).changes;
  }
  return n;
}

/**
 * Lee los eventos de aprendizaje (sólo lectura; los consume el CLI de `resumen`). Devuelve las
 * filas tal cual están, sin el `estado_id` hacia afuera más que como llave: `perfil`, `modo_fallo`,
 * `direccion`, `campo_asercion`, `delta_glifos` y las tres postcondiciones. Devuelve [] si la tabla
 * aún no existe (migración 0027 sin aplicar): mismo patrón degradable que `leerVerificaciones`.
 * Sin la 0028, `ancla_de_clase` sale NULL (no se aprendió esa forma), jamás «sin-datos».
 */
export function leerAprendizajeIngesta(db) {
  try {
    // El lector de `resumen` abre la base en SÓLO LECTURA y no migra: un ledger que todavía no
    // corrió la 0028 no tiene `ancla_de_clase`. Pedirla a ciegas haría fallar el SELECT y el
    // `catch` devolvería [] — o sea «sin-datos» sobre una base CON correcciones, la mentira
    // tranquilizadora que el resumen existe para no decir. Se mira el esquema y se degrada a NULL.
    const columnas = new Set(db.prepare("PRAGMA table_info(aprendizaje_ingesta)").all().map((c) => c.name));
    if (!columnas.size) return [];
    const ancla = columnas.has("ancla_de_clase") ? "ancla_de_clase" : "NULL AS ancla_de_clase";
    return db.prepare(
      `SELECT id, creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion,
              campo_asercion, delta_glifos, n_cambios_glifo, campos_provistos, ${ancla},
              fuente_estado, decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra
         FROM aprendizaje_ingesta ORDER BY id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * LA TRANSACCIÓN DEL CARRIL MANUAL: ingesta, aserción y aprendizaje como UN acto.
 *
 * Un JSONL escrito después del ledger perdería el aprendizaje en un corte; escrito antes,
 * registraría una corrección que nunca entró. Por eso los TRES viven en la MISMA transacción
 * SQLite: un fallo en cualquier punto revierte las dos partes (lo prueba el falsador
 * `tests/herramientas/falsar-correccion-manual.sh`).
 *
 * @param {object} o
 * @param {object} o.estado         lo que `insertEstado` necesita (meta del estado).
 * @param {Array}  o.filas          las filas CORREGIDAS (van a `transaccion`).
 * @param {Array}  o.fueraDelDetalle lo que va al cajón de §D1.
 * @param {object|null} o.asercion  el PAYLOAD de `payloadDeAsercionDeIngesta` (o null si no hay).
 * @param {Array}  o.aprendizaje    eventos YA construidos (sin `estado_id`, se llena acá).
 * @param {string} o.ahora          instante del acto (para el cajón y el aprendizaje).
 * @returns {{estadoId, nuevas, cajon, asercionId, aprendizaje}}
 */
export function insertarIngestaManualCompleta(db, { estado, filas = [], fueraDelDetalle = [], asercion = null, aprendizaje = [], ahora }) {
  db.exec("BEGIN");
  try {
    const estadoId = insertEstado(db, estado);
    const nuevas = insertTransacciones(db, estadoId, filas, estado.origen_sha256);
    const cajon = insertMovimientosFueraDeDetalle(db, estadoId, fueraDelDetalle, ahora);
    let asercionId = null;
    if (asercion) asercionId = upsertAsercion(db, asercion);
    const conEstado = (aprendizaje || []).map((e) => ({ ...e, estado_id: estadoId }));
    const nAprendizaje = insertAprendizajeIngesta(db, conEstado);
    db.exec("COMMIT");
    return { estadoId, nuevas, cajon, asercionId, aprendizaje: nAprendizaje };
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
}

// --- El REGISTRO de documentos (SPEC-finanzas§documentos-2, migración 0041) -----------------

/** Los documentos registrados. [] si la tabla aún no existe. `archivo` jamás sale de `/dev/tty`. */
export function leerDocumentos(db) {
  if (!tablaExiste(db, "documento")) return [];
  return db.prepare(
    `SELECT id, tipo, sujeto_entidad, sujeto_etiqueta, archivo, origen_sha256, legible, paginas,
            vigencia_desde, vigencia_hasta, registrado_en
       FROM documento ORDER BY id`,
  ).all();
}

/** La huella append-only de los retiros. [] si la tabla aún no existe. */
export function leerDocumentosRetirados(db) {
  if (!tablaExiste(db, "documento_retirado")) return [];
  return db.prepare(
    `SELECT origen_sha256, tipo, sujeto_entidad, sujeto_etiqueta, marcas_borradas, motivo, retirado_en
       FROM documento_retirado ORDER BY id`,
  ).all();
}

/** Registra un documento. La huella es UNIQUE: un duplicado LANZA (el CLI lo atrapa y lo dice). */
export function insertDocumento(db, d) {
  return Number(db.prepare(
    `INSERT INTO documento (tipo, sujeto_entidad, sujeto_etiqueta, archivo, origen_sha256, legible, paginas, registrado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(d.tipo, d.sujeto_entidad, d.sujeto_etiqueta, d.archivo, d.origen_sha256, d.legible, d.paginas ?? null, d.registrado_en)
    .lastInsertRowid);
}

/**
 * La VIGENCIA que la LECTURA leyó de un documento (SPEC-finanzas§documentos-2: «las llena la
 * lectura»). Escribe SÓLO las que llegan (un `undefined` no pisa lo que había) y por `id`: el
 * registro no es tabla del modelo, así que esto no es un UPDATE suelto sobre una proyección.
 * Devuelve cuántas filas cambió (0 = el documento ya no está).
 */
export function fijarVigenciaDeDocumento(db, { id, vigencia_desde, vigencia_hasta }) {
  const sets = [];
  const vals = [];
  if (vigencia_desde !== undefined) { sets.push("vigencia_desde = ?"); vals.push(vigencia_desde); }
  if (vigencia_hasta !== undefined) { sets.push("vigencia_hasta = ?"); vals.push(vigencia_hasta); }
  if (!sets.length) return 0;
  return Number(db.prepare(`UPDATE documento SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id).changes);
}

/**
 * RETIRA un documento: borra su fila, BORRA las marcas de verificación que lo citan (una marca que
 * sobrevive a su documento es un sello sin papel) y deja la HUELLA en `documento_retirado`, todo en
 * UNA transacción. El archivo NO se toca: retirar del registro no es borrar del disco. Devuelve
 * conteos y el sujeto; nunca el nombre del archivo.
 */
export function retirarDocumento(db, { id, motivo, retirado_en }) {
  const doc = db.prepare("SELECT id, tipo, sujeto_entidad, sujeto_etiqueta, origen_sha256 FROM documento WHERE id = ?").get(id);
  if (!doc) return { ok: false, motivo: "no-encontrado" };
  const citan = leerVerificaciones(db).filter((v) => citaDocumento(v.nota, doc.origen_sha256));
  db.exec("BEGIN");
  try {
    for (const v of citan) borrarVerificacion(db, v);
    db.prepare("DELETE FROM documento WHERE id = ?").run(id);
    db.prepare(
      `INSERT INTO documento_retirado (origen_sha256, tipo, sujeto_entidad, sujeto_etiqueta, marcas_borradas, motivo, retirado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(doc.origen_sha256, doc.tipo, doc.sujeto_entidad, doc.sujeto_etiqueta, citan.length, motivo, retirado_en);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
  return { ok: true, id: doc.id, tipo: doc.tipo, sujeto_entidad: doc.sujeto_entidad, sujeto_etiqueta: doc.sujeto_etiqueta, marcas_borradas: citan.length };
}
