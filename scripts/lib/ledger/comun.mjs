// @ts-check
// ledger/comun — the table check every ledger module shares, so a read-only view can run on a ledger
// that is not migrated yet.

/** ¿Existe la tabla? Para que una vista de sólo lectura no explote sobre una db sin migrar. */
export function tablaExiste(db, nombre) {
  return Boolean(
    db.prepare("SELECT 1 ok FROM sqlite_master WHERE type='table' AND name=?").get(nombre),
  );
}
