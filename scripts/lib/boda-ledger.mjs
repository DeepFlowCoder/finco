// boda-ledger — cómo se LIGAN el ledger (`gasto.boda`) y el control de la boda (`boda_pago`) sin
// contar el mismo pago dos veces.
//
// SON DOS PREGUNTAS DISTINTAS Y NO SE SUMAN NUNCA:
//   · `boda_pago` (la tabla del capitán, una FOTO) dice cuánto FALTA pagarle a cada proveedor HOY.
//     Incluye lo que se paga en efectivo, que el banco jamás ve. La lee `compromisos` como lo que
//     todavía va a salir.
//   · el ledger dice cuánto dinero YA SALIÓ de sus cuentas para la boda: una transferencia a la
//     pareja, un retiro para pagar en efectivo, la tarjeta en el comercio de un proveedor. Es
//     pasado, y lo lee `reconciliar` como gasto del mes en que salió.
// Sumar las dos cuenta dos veces cada pago ya hecho; restarlas tampoco da nada (un mismo pago
// puede ser un retiro en el ledger y dos proveedores en la tabla). Por eso NINGÚN consumidor las
// combina en una cifra.
//
// DÓNDE SÍ SE TOCAN, Y POR QUÉ ESTE MÓDULO EXISTE: la tabla es una foto que el capitán re-exporta a
// mano. Entre que paga y que re-exporta, el MISMO pago está en el ledger como gasto y en la foto
// como pendiente — y `compromisos` lo arrastra al mes siguiente como atrasado. Ésa es la doble
// cuenta real, y la única señal que la delata es un pago marcado `gasto.boda` con fecha EN o
// DESPUÉS del día de la foto. Este módulo la mide; no corrige nada (la cura es re-exportar el CSV).
//
// QUÉ FILAS SON `gasto.boda`: las que tienen un override de `linea_hash` hacia esa categoría. Es
// EXACTO, no una aproximación, porque `gasto.boda` es `solo_override` (sin reglas de texto, y
// `categorizacion-local` rechaza una regla hacia ella), y el override gana a toda otra capa. Si un
// día la categoría gana reglas, esa equivalencia se cae: por eso se NIEGA (`categoria-no-solo-override`)
// en vez de contar de menos en silencio.
//
// PURO. LEAK-SAFE en su salida: conteos y estados; el único monto es la suma que el CLI imprime
// sólo con `--montos`.

export const CATEGORIA_BODA = "gasto.boda";
export const ESTADOS_DE_FOTO = ["sin-foto", "sin-pagos-marcados", "sin-pagos-posteriores", "posiblemente-vieja"];

/**
 * Los movimientos del ledger marcados `gasto.boda`.
 * @param tax          la taxonomía
 * @param store        el store de `reclasificaciones.json` ({overrides:[…]}) o null
 * @param movimientos  [{fecha, linea_hash, monto_centavos}]
 * @returns {{ok:boolean, motivo:(string|null), pagos:Array<{fecha,monto_centavos}>, contradichos:number}}
 *   `contradichos` = overrides a la boda sobre un ABONO (el contrato de lado: no son pagos y no se
 *   cuentan; se dicen).
 */
export function pagosDeBodaEnLedger({ tax, store, movimientos }) {
  const cat = (tax?.categorias || []).find((c) => c.id === CATEGORIA_BODA);
  if (!cat) return { ok: false, motivo: "sin-categoria-boda", pagos: [], contradichos: 0 };
  if (cat.solo_override !== true || (Array.isArray(cat.reglas) && cat.reglas.length > 0)) {
    return { ok: false, motivo: "categoria-no-solo-override", pagos: [], contradichos: 0 };
  }
  const hashes = new Set(
    (Array.isArray(store?.overrides) ? store.overrides : [])
      .filter((o) => o && o.categoria === CATEGORIA_BODA && typeof o.linea_hash === "string")
      .map((o) => o.linea_hash),
  );
  const pagos = [];
  let contradichos = 0;
  for (const m of movimientos || []) {
    if (!hashes.has(m.linea_hash)) continue;
    if (!(m.monto_centavos < 0)) { contradichos += 1; continue; }
    pagos.push({ fecha: String(m.fecha), monto_centavos: m.monto_centavos });
  }
  return { ok: true, motivo: null, pagos, contradichos };
}

/**
 * ¿La foto de la boda puede estar contando como pendiente algo que ya salió del banco?
 * Un pago marcado del MISMO día de la foto cuenta como posterior: no se sabe si la foto ya lo
 * incluía, y la dirección del error no es simétrica (avisar de más cuesta un re-export; callar
 * deja un pago contado dos veces).
 *
 * `sin-pagos-posteriores` NO dice «la foto está al día»: un pago en efectivo no deja rastro en el
 * banco. Dice que el ledger no la contradice.
 *
 * @param importadoEn  'AAAA-MM-DD' de la foto, o null si no hay foto cargada
 * @param pagos        salida de `pagosDeBodaEnLedger(...).pagos`
 * @returns {{estado:string, marcados:number, posteriores:number, salido_centavos:number, posteriores_centavos:number}}
 */
export function estadoDeLaFoto({ importadoEn, pagos }) {
  const lista = Array.isArray(pagos) ? pagos : [];
  const salido = lista.reduce((s, p) => s - p.monto_centavos, 0);
  const post = lista.filter((p) => importadoEn != null && p.fecha.slice(0, 10) >= importadoEn);
  const postCent = post.reduce((s, p) => s - p.monto_centavos, 0);
  const base = { marcados: lista.length, posteriores: post.length, salido_centavos: salido, posteriores_centavos: postCent };
  if (!importadoEn || !/^\d{4}-\d{2}-\d{2}$/.test(importadoEn)) return { estado: "sin-foto", ...base, posteriores: 0, posteriores_centavos: 0 };
  if (lista.length === 0) return { estado: "sin-pagos-marcados", ...base };
  if (post.length === 0) return { estado: "sin-pagos-posteriores", ...base };
  return { estado: "posiblemente-vieja", ...base };
}

/**
 * Las líneas que imprimen `boda --estado` y `compromisos` (UNA redacción, dos superficies).
 * Sin montos: los CLIs agregan la cifra con `--montos`.
 */
export function lineasDeLaFoto(e, { motivo = null } = {}) {
  if (motivo) return [`ledger: no se pudo medir lo pagado por el banco [${motivo}]`];
  switch (e.estado) {
    case "sin-foto": return [`ledger: ${e.marcados} pago(s) marcados ${CATEGORIA_BODA}, pero no hay foto de la boda contra qué compararlos`];
    case "sin-pagos-marcados": return [`ledger: ningún movimiento marcado ${CATEGORIA_BODA} (márcalos con: sh ops/categorias.sh boda)`];
    case "sin-pagos-posteriores": return [`ledger: ${e.marcados} pago(s) marcados ${CATEGORIA_BODA}, ninguno en o después del día de la foto`];
    case "posiblemente-vieja": return [
      `⚠ ledger: ${e.posteriores} de ${e.marcados} pago(s) ${CATEGORIA_BODA} son del día de la foto o posteriores:`,
      "  la foto puede contar como PENDIENTE algo que ya pagaste (el mismo pago dos veces).",
      "  re-exporta el CSV y corre: ops/actualizar-boda.sh",
    ];
    default: return [`ledger: estado desconocido [${e.estado}]`];
  }
}
