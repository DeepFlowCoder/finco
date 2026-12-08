// migraciones — la numeración de `db/migrations/NNNN_descripcion.sql`. Puro (sin `fs`).
//
// POR QUÉ EXISTE. `migrate` aplica las migraciones por NOMBRE de archivo en orden alfabético
// (`ledger.mjs`), no por el número: dos ramas que acuñen `0037_a.sql` y `0037_b.sql` fusionan
// LIMPIO — son nombres distintos, git no tiene nada que comparar — y se aplican las dos. El
// orden numérico deja de ser el cronológico (ya pasó: la 0031 llegó a `main` después de la
// 0032, recibo 0248) y la referencia «la migración 0037» en specs/recibos/AGENTS queda rota.
// Es la MISMA clase de choque silencioso que el recibo 0105 cerró para los recibos.
//
// LA DIFERENCIA CON LOS RECIBOS: acá no hay marcador por número, así que no existe capa 1 (el
// motor de merge de git no tiene dos rutas que hacer chocar). La capa 2 ES el test
// `migraciones.test.mjs` (corre en la suite y en el CI de cada PR), y `siguiente` es la mitad
// de PREVENCIÓN: el número se DERIVA, no se teclea mirando el último de `main`.
//
// LA DIRECCIÓN DEL ERROR NO ES SIMÉTRICA (la doctrina de `registro-recibos`): `siguiente` sale
// del MÁXIMO +1, no del conteo, así que un hueco en la secuencia no se reusa. Ver de más
// produce un hueco (gratis); ver de menos produce un duplicado (una reconciliación).
//
// LEAK-SAFE: sólo entran nombres de archivo de migración y números de secuencia.

/** La forma de una migración: `NNNN_<descripción>.sql`. Lo demás no es una migración numerada. */
export const RE_MIGRACION = /^(\d{4})_.+\.sql$/;

/** Agrupa por prefijo y devuelve sólo los que aparecen más de una vez. */
function duplicadosPorPrefijo(archivos) {
  const porPrefijo = new Map();
  for (const f of archivos ?? []) {
    const m = RE_MIGRACION.exec(f);
    if (!m) continue;
    const k = m[1];
    if (!porPrefijo.has(k)) porPrefijo.set(k, []);
    porPrefijo.get(k).push(f);
  }
  return [...porPrefijo.entries()]
    .filter(([, fs]) => fs.length > 1)
    .map(([prefijo, archivos]) => ({ prefijo, archivos: [...archivos].sort() }))
    .sort((a, b) => a.prefijo.localeCompare(b.prefijo));
}

/**
 * Audita la numeración de un directorio de migraciones. PURO: el `readdir` lo hace quien llama.
 *
 * @param {{archivos:string[]}} arg  `archivos` = `readdirSync("db/migrations")`.
 * @returns un motivo por clase de rotura y `ok` sólo si TODOS están vacíos.
 */
export function auditarMigraciones({ archivos }) {
  const aud = {
    total: (archivos ?? []).filter((f) => f.endsWith(".sql")).length,
    // Un `.sql` sin la forma `NNNN_…` rompe la referencia numérica: `migrate` lo aplicaría
    // igual (por nombre) pero `siguiente` no lo cuenta y «la migración NNNN» deja de nombrarlo.
    malformados: (archivos ?? []).filter((f) => f.endsWith(".sql") && !RE_MIGRACION.test(f)).sort(),
    duplicados: duplicadosPorPrefijo(archivos),
  };
  aud.ok = aud.malformados.length === 0 && aud.duplicados.length === 0;
  return aud;
}

/** Los motivos en texto, uno por clase rota. Vacío ⇔ `aud.ok`. */
export function motivosDeAlarma(aud) {
  const m = [];
  for (const f of aud.malformados) m.push(`migracion-malformada: ${f} (un .sql tiene que llevar prefijo NNNN_)`);
  for (const d of aud.duplicados) m.push(`prefijo-duplicado: ${d.prefijo} → ${d.archivos.join(" + ")}`);
  return m;
}

/** `7` → `"0007"`. Un solo lugar decide el ancho del número de migración. */
export function pad(numero) {
  return String(numero).padStart(4, "0");
}

/**
 * El siguiente número libre, DERIVADO de los archivos que ya existen. Nadie lo teclea.
 * Sale del máximo +1 y no del conteo: un hueco no se reusa (la doctrina de `siguienteNumero`
 * de los recibos).
 *
 * @param {Iterable<string>} archivos  nombres de archivo de `db/migrations/`.
 */
export function siguienteNumero(archivos) {
  let max = 0;
  for (const f of archivos ?? []) {
    const m = RE_MIGRACION.exec(f);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return pad(max + 1);
}
