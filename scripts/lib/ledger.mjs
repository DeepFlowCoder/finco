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
//
// This file keeps the doors to the ledger (openLedger, abrirLedgerLectura), the write check, migrate
// and desfaseDelModelo, which opens an in-memory ledger through openLedger and migrates it. Every other
// function lives in ledger/ by topic and is re-exported here by name, so callers keep importing from
// this file and the confinement test keeps one place to read the doors from.

import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { crearCarpetaPrivada, reservarArchivoPrivado } from "./permisos-hogar.mjs";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { exigirEsquemaCompatible, exigirEsquemaDeRuta } from "./guardia-esquema.mjs";
import { tablaExiste } from "./ledger/comun.mjs";
import { TABLAS_MODELO, persistirModelo } from "./ledger/modelo.mjs";

export {
  tablaExiste,
} from "./ledger/comun.mjs";
export {
  insertEstado, insertTransacciones, insertMovimientosFueraDeDetalle, movimientosFueraDeDetalle,
  shasDeEstadosVigentes, estadoPorSha, estadoCargadoPorSha, estadosMismoPeriodo, borrarEstado, retirarEstado,
  leerEstadosRetirados, contarTransacciones, insertTerminaciones, insertDetallesDeTransferencia,
  estadosParaDetalleDeTransferencia, movimientosDelEstado, leerTerminaciones, leerDetallesDeTransferencia,
  estadosParaTerminaciones, movimientosParaAtarCuentas, insertTicket, insertTicketItems, contarTicketItems,
  mesCongelado, congelarMes, descongelarMes,
} from "./ledger/estados.mjs";
export { marcarSinCuadrar, leerSinCuadrar, MOTIVO_MINIMO } from "./ledger/sin-cuadrar.mjs";
export {
  cortesProvisionales, institucionesConocidas, reemplazarActividadProvisional, leerActividadProvisional,
} from "./ledger/provisional.mjs";
export {
  leerTransacciones, leerMovimientosParaEstructura, convencionesPorInstitucion, insertCategorizacion,
} from "./ledger/categorizacion.mjs";
export {
  leerLedgerCategorizado, rangoDeFechas, insertSnapshot, insertSnapshotLineas, contarSnapshots, leerMetas,
  leerMetasModelo, leerPerfil, insertSnapshotCompleto, leerTrayectoriaDeuda, leerHistorialHitosDeuda, leerMovimientosParaCostoTarjetas,
} from "./ledger/reconciliacion.mjs";
export {
  insertTarjeta, updateMetaTarget, leerTarjetasSaldos, leerRetiradas, leerTarjetas, leerPrestamos,
  leerParticipantes, leerGastosFijos, leerCuentas, leerIngresos, leerPrestaciones, leerSeguros, leerEventos,
  LECTOR_DE_ENTIDAD, filaDeEntidad, retirarEntidad, reactivarEntidad, insumosDeQuitarTarjeta,
  borrarRestosDeEntidad, leerVerificaciones, marcarVerificacion, leerBodaPagos, borrarVerificacion,
} from "./ledger/entidades.mjs";
export {
  TABLAS_MODELO, persistirModelo, contarEntidad, totalEntidadesDB, materializarConGuarda,
  leerModeloMaterializado, leerObservacionesDato, leerResolucionesDato, leerSolicitudesDato,
  datosDeResolucion, proyeccionResuelta, aplicarObservaciones, atestiguarDato,
} from "./ledger/modelo.mjs";
export {
  upsertAsercion, rellenarAlcanceDeAsercion, actualizarVeredictoAsercion, leerAserciones,
  movimientosPorEstado, ultimasFechasDeEstados, estadosConSaldoUltimo,
} from "./ledger/aserciones-de-saldo.mjs";
export {
  leerDeclaraciones, guardarDeclaracion, leerPagosHechos, guardarPagoHecho, pagoHechoVivoIdentico,
  retirarPagoHecho, evidenciaDePagosHechos,
} from "./ledger/declaraciones-del-capitan.mjs";
export {
  insertAprendizajeIngesta, leerAprendizajeIngesta, insertarIngestaManualCompleta,
} from "./ledger/aprendizaje.mjs";
export {
  leerDocumentos, leerDocumentosRetirados, insertDocumento, fijarVigenciaDeDocumento, retirarDocumento,
} from "./ledger/registro-de-documentos.mjs";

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
export function exigirEscrituraSegura(dbOrPath, quien = "este comando", { rechazar = false } = {}) {
  if (typeof dbOrPath === "string") exigirEsquemaDeRuta(dbOrPath);
  else exigirEsquemaCompatible(dbOrPath);
  const r = escrituraSegura(dbOrPath);
  if (r.ok) return;
  // A caller that holds write locks asks for a refusal it can release them after; ending the process would leave them taken.
  if (rechazar) throw Object.assign(new Error("volumen-no-apto"), { motivo: "volumen-no-apto" });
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
